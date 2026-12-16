/**
 * A request shape described as data, for servers whose API is their own: the decision model and the reranker.
 * Asked for so the assistant can set either up from a team's internal documentation ("this is the payload our gateway
 * expects") instead of Light Code guessing - the setup tools (tools/modelSetup.ts) write a format, test it live and
 * save it on approval.
 *
 * A body is JSON with placeholders. A string that is exactly `{{name}}` becomes that value whatever its type (an
 * object, a list, a number); `{{name}}` inside a longer string is replaced by the value as text. A name that is not
 * offered is an error, never silently left in. A response field is a dotted path (`answers.q.probabilities`,
 * `data.0.score`, `results`).
 */

/** Placeholders in a body, in order of first appearance. */
export function placeholdersIn(template: unknown): string[] {
  const found: string[] = []
  const walk = (value: unknown): void => {
    if (typeof value === 'string') {
      for (const match of value.matchAll(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi)) if (match[1] !== undefined && !found.includes(match[1])) found.push(match[1])
    } else if (Array.isArray(value)) value.forEach(walk)
    else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk)
  }
  walk(template)
  return found
}

/** The body with every placeholder filled. Throws naming a placeholder that has no value. */
export function fillTemplate(template: unknown, values: Readonly<Record<string, unknown>>): unknown {
  const value = (name: string): unknown => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) throw new Error(`The body uses {{${name}}}, which is not one of: ${Object.keys(values).join(', ')}.`)
    return values[name]
  }
  const fill = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const whole = /^\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}$/i.exec(node)
      if (whole?.[1] !== undefined) return value(whole[1])
      return node.replace(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi, (_all, name: string) => {
        const v = value(name)
        return typeof v === 'string' ? v : JSON.stringify(v)
      })
    }
    if (Array.isArray(node)) return node.map(fill)
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {}
      for (const [key, child] of Object.entries(node)) out[key] = fill(child)
      return out
    }
    return node
  }
  return fill(template)
}

/** The value at a dotted path, or undefined. A gateway's `data`/`result` wrapper is tried when the path misses. */
export function pickPath(body: unknown, path: string): unknown {
  const parts = path.split('.').map((part) => part.trim()).filter((part) => part.length > 0)
  const walk = (from: unknown): unknown => {
    let node = from
    for (const part of parts) {
      if (Array.isArray(node) && /^\d+$/.test(part)) node = node[Number(part)]
      else if (node !== null && typeof node === 'object' && !Array.isArray(node)) node = (node as Record<string, unknown>)[part]
      else return undefined
    }
    return node
  }
  const direct = walk(body)
  if (direct !== undefined || body === null || typeof body !== 'object') return direct
  for (const wrapper of ['data', 'result']) {
    const inner = (body as Record<string, unknown>)[wrapper]
    if (inner !== undefined) {
      const found = walk(inner)
      if (found !== undefined) return found
    }
  }
  return undefined
}

/** Why a path setting cannot be used, or undefined: a path on the profile's base URL ('' is the base URL itself). */
export function formatPathProblem(path: string): string | undefined {
  if (path === '') return undefined
  if (!path.startsWith('/')) return 'The path is added to the base URL of the provider: start it with /, or leave it empty for the base URL itself.'
  if (/:\/\/|\.\.|\s|\\|#/.test(path)) return 'The path may not hold "://", "..", spaces, a backslash or "#".'
  return undefined
}

/** Why a response path cannot be used, or undefined. */
export function responsePathProblem(path: string | undefined, what: string): string | undefined {
  if (path === undefined || path === '') return undefined
  if (path.length > 200 || !/^[A-Za-z0-9_$@-]+(\.[A-Za-z0-9_$@-]+)*$/.test(path)) return `${what} is a dotted path such as answers.q.probabilities or data.0.score.`
  return undefined
}

/** The server's own words from an error body, short: what to show beside an HTTP status. */
export function serverSays(text: string): string {
  const trimmed = text.trim()
  if (trimmed === '') return ''
  try {
    const parsed = JSON.parse(trimmed) as unknown
    const pick = (node: unknown): string | undefined => {
      if (typeof node === 'string') return node
      if (Array.isArray(node)) return node.map(pick).filter((part) => part !== undefined).join('; ') || undefined
      if (node !== null && typeof node === 'object') {
        const record = node as Record<string, unknown>
        for (const key of ['message', 'detail', 'error', 'msg', 'reason', 'question_error']) {
          const said = pick(record[key])
          if (said !== undefined && said.length > 0) {
            const where = Array.isArray(record['loc']) ? ` (${(record['loc'] as unknown[]).join('.')})` : ''
            const reason = key === 'message' && typeof record['reason'] === 'string' ? ` - ${record['reason']}` : ''
            return `${said}${where}${reason}`
          }
        }
      }
      return undefined
    }
    const said = pick(parsed)
    if (said !== undefined) return said.slice(0, 400)
  } catch {
    // Not JSON: the text itself.
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 400)
}
