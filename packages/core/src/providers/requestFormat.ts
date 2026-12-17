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
 *
 * A list is shaped item by item, because servers that follow no common standard want their own item shape (reported:
 * a decision model wanting choices as [{"value", "description"}] and score levels as [{"label", "description"}]):
 *
 *   {"$each": "choices", "as": {"value": "{{key}}", "description": "{{description}}"}}  -> a list, one per item
 *   {"$object": "choices", "key": "{{key}}", "value": "{{description}}"}               -> an object, one key per item
 *
 * Inside `as`, `key` and `value`, an item's own fields are placeholders, with {{item}} (the item itself) and {{index}}
 * (0, 1, ...); everything outside is still offered. Data only: nothing in a format runs code.
 */

/**
 * What a body may use: each name maps to the fields of its items when it is a list that `$each`/`$object` can walk
 * (an empty list of fields for a list of plain values), or to null when it is a single value.
 */
export type TemplateScope = Readonly<Record<string, readonly string[] | null>>

const NAME = /\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The list a `$each` or `$object` node walks, or undefined when the node is neither. */
function listNode(node: Record<string, unknown>): { kind: '$each' | '$object'; name: unknown } | undefined {
  if ('$each' in node) return { kind: '$each', name: node['$each'] }
  if ('$object' in node) return { kind: '$object', name: node['$object'] }
  return undefined
}

/**
 * Whether a body can be filled from a scope, and which of the scope's names it uses (lists walked included). The
 * problem names the first placeholder or list node that cannot work, and what is offered there.
 */
export function checkTemplate(template: unknown, scope: TemplateScope): { problem?: string; used: string[] } {
  const used: string[] = []
  let problem: string | undefined
  const offered = (names: readonly string[]): string => names.map((n) => `{{${n}}}`).join(', ')
  const walk = (node: unknown, inner: readonly string[] | undefined): void => {
    if (problem !== undefined) return
    if (typeof node === 'string') {
      for (const match of node.matchAll(NAME)) {
        const name = match[1] ?? ''
        if (inner?.includes(name) === true) continue
        if (!(name in scope)) {
          problem = inner !== undefined
            ? `{{${name}}} is not offered inside this item. Offered there: ${offered(inner)}, and outside: ${offered(Object.keys(scope))}.`
            : `The body uses {{${name}}}, which is not offered. Offered: ${offered(Object.keys(scope))}.`
          return
        }
        if (!used.includes(name)) used.push(name)
      }
      return
    }
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, inner))
      return
    }
    if (!isRecord(node)) return
    const list = listNode(node)
    if (list === undefined) {
      Object.values(node).forEach((child) => walk(child, inner))
      return
    }
    const lists = Object.entries(scope).filter(([, fields]) => fields !== null).map(([n]) => n)
    const fields = typeof list.name === 'string' ? scope[list.name] : undefined
    if (typeof list.name !== 'string' || fields === undefined || fields === null) {
      problem = `"${list.kind}" names a list to walk: one of ${lists.join(', ') || '(none)'}.`
      return
    }
    if (!used.includes(list.name)) used.push(list.name)
    const allowed = list.kind === '$each' ? ['$each', 'as'] : ['$object', 'key', 'value']
    const extra = Object.keys(node).filter((k) => !allowed.includes(k))
    if (extra.length > 0) {
      problem = `A "${list.kind}" node holds only ${allowed.map((k) => `"${k}"`).join(', ')}; it also has ${extra.map((k) => `"${k}"`).join(', ')}.`
      return
    }
    const here = [...fields, 'item', 'index']
    if (list.kind === '$each') {
      if (!('as' in node)) problem = '"$each" needs "as": the shape of one item, e.g. {"$each": "choices", "as": {"value": "{{key}}"}}.'
      else walk(node['as'], here)
    } else {
      if (typeof node['key'] !== 'string') problem = '"$object" needs "key": a text such as "{{key}}", the key of each entry.'
      else if (!('value' in node)) problem = '"$object" needs "value": what each entry holds, e.g. "{{description}}".'
      else {
        walk(node['key'], here)
        walk(node['value'], here)
      }
    }
  }
  walk(template, undefined)
  return problem !== undefined ? { problem, used } : { used }
}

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

/** The body with every placeholder filled, lists shaped item by item. Throws naming what cannot be filled. */
export function fillTemplate(template: unknown, values: Readonly<Record<string, unknown>>): unknown {
  const fill = (node: unknown, scope: Readonly<Record<string, unknown>>): unknown => {
    const value = (name: string): unknown => {
      if (!Object.prototype.hasOwnProperty.call(scope, name)) throw new Error(`The body uses {{${name}}}, which is not one of: ${Object.keys(scope).join(', ')}.`)
      return scope[name]
    }
    if (typeof node === 'string') {
      const whole = /^\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}$/i.exec(node)
      if (whole?.[1] !== undefined) return value(whole[1])
      return node.replace(NAME, (_all, name: string) => {
        const v = value(name)
        return typeof v === 'string' ? v : JSON.stringify(v)
      })
    }
    if (Array.isArray(node)) return node.map((child) => fill(child, scope))
    if (!isRecord(node)) return node
    const list = listNode(node)
    if (list !== undefined) {
      const items = typeof list.name === 'string' ? value(list.name) : undefined
      if (!Array.isArray(items)) throw new Error(`"${list.kind}" names ${JSON.stringify(list.name)}, which is not a list.`)
      const itemScope = (item: unknown, index: number): Record<string, unknown> => ({ ...scope, ...(isRecord(item) ? item : {}), item, index })
      if (list.kind === '$each') return items.map((item, index) => fill(node['as'], itemScope(item, index)))
      const out: Record<string, unknown> = {}
      items.forEach((item, index) => {
        const inner = itemScope(item, index)
        const key = fill(node['key'], inner)
        out[typeof key === 'string' ? key : JSON.stringify(key)] = fill(node['value'], inner)
      })
      return out
    }
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(node)) out[key] = fill(child, scope)
    return out
  }
  return fill(template, values)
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
