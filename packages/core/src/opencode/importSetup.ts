/**
 * The user's own OpenCode setup, read so it can be brought into Light Code or Fire Code (asked for: "if user is using
 * opencode already, we need to copy the config from it, so that user dont have to redo things, but if fire code is
 * already there, then config has to be carefully merged").
 *
 * **Read only on OpenCode's side.** Nothing here writes, and what it finds is offered, not applied: the person ticks
 * what to bring. **Merged by adding only**: a provider at an address already set up, or a server already here, is left
 * exactly as it is, and a clash of names is said rather than resolved.
 *
 * A setting found in the project folder came with the repository, so it is marked as such: it is not ticked at first,
 * and no key of the person's is ever attached to an address a repository chose (the threat behind invariant 5).
 *
 * Keys: the value is returned by `openCodeProviderKey` alone, on import. What the panel is told is where a key is kept.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { isStdioServer, mcpServersSchema, type McpServerConfig } from '../mcp/types.js'
import { providerPresets } from '../providers/presets.js'
import type { ProviderProfile, WireFormat } from '../providers/types.js'

export interface OpenCodeImportPlace {
  workspaceRoot: string | undefined
  home: string
  env: NodeJS.ProcessEnv
}

export type SetupOrigin = 'user' | 'project'

/** Where a provider's key is, never what it is. */
export type FoundKey = { kind: 'signIn' } | { kind: 'config' } | { kind: 'env'; name: string } | { kind: 'file'; path: string } | { kind: 'missing'; reason: string }

export interface FoundProvider {
  id: string
  label: string
  origin: SetupOrigin
  file: string
  baseUrl?: string
  wireFormat?: WireFormat
  models: { id: string; contextWindow?: number; vision?: boolean }[]
  model?: string
  key: FoundKey
  /** Extra request headers it sends, by name. */
  headers: string[]
  /** Why it cannot be brought over, in words. */
  problem?: string
}

export interface FoundOpenCodeServer {
  name: string
  origin: SetupOrigin
  file: string
  config: McpServerConfig
  summary: string
  /** Environment and header values that look like secrets: stored as secrets on import, named here. */
  secretNames: string[]
}

export interface FoundOpenCodeTool {
  name: string
  file: string
  origin: SetupOrigin
}

export interface OpenCodeSetup {
  files: string[]
  providers: FoundProvider[]
  servers: FoundOpenCodeServer[]
  /** OpenCode's custom tools: TypeScript or JavaScript files, which a Python tool has to be written from. */
  tools: FoundOpenCodeTool[]
  /** Files that could not be read as JSON, with why. */
  problems: string[]
}

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)

/** JSON with comments and trailing commas, as OpenCode's `.jsonc` files are written. */
export function parseJsonc(text: string): unknown {
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string
    if (inString) {
      out += c
      if (c === '\\') out += text[++i] ?? ''
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') {
      inString = true
      out += c
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2)
      if (i < 0) break
      i++
    } else if (c === ',') {
      // Dropped when the next thing that is not space or a comment closes the list.
      const rest = text.slice(i + 1).replace(/^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*/, '')
      if (!/^[}\]]/.test(rest)) out += c
    } else out += c
  }
  return JSON.parse(out.replace(/^\uFEFF/, ''))
}

function configFolder(place: OpenCodeImportPlace): string {
  const xdg = place.env['XDG_CONFIG_HOME']
  return xdg !== undefined && xdg.length > 0 ? path.join(xdg, 'opencode') : path.join(place.home, '.config', 'opencode')
}

function dataFolder(place: OpenCodeImportPlace): string {
  const xdg = place.env['XDG_DATA_HOME']
  return xdg !== undefined && xdg.length > 0 ? path.join(xdg, 'opencode') : path.join(place.home, '.local', 'share', 'opencode')
}

function read(file: string): string | undefined {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return undefined
  }
}

/** Every OpenCode config file there is, in the order OpenCode applies them (a later one wins). */
function configFiles(place: OpenCodeImportPlace): { file: string; origin: SetupOrigin }[] {
  const names = ['config.json', 'opencode.json', 'opencode.jsonc']
  const out = names.map((name) => ({ file: path.join(configFolder(place), name), origin: 'user' as const })) as { file: string; origin: SetupOrigin }[]
  // Opened on the home folder itself, the project's files are the person's own: not read twice as a project's.
  if (place.workspaceRoot !== undefined) {
    for (const folder of [place.workspaceRoot, path.join(place.workspaceRoot, '.opencode')]) {
      for (const name of names.slice(1)) out.push({ file: path.join(folder, name), origin: 'project' })
    }
  }
  return out
}

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined)

/** OpenCode's `{env:NAME}` and `{file:path}`, when the whole value is one. */
function reference(value: string): { kind: 'env' | 'file'; name: string } | undefined {
  const match = /^\{(env|file):([^}]+)\}$/.exec(value.trim())
  return match === null ? undefined : { kind: match[1] as 'env' | 'file', name: (match[2] as string).trim() }
}

function wireOf(id: string, npm: string | undefined): WireFormat | undefined {
  const name = (npm ?? `@ai-sdk/${id}`).toLowerCase()
  if (/bedrock|vertex|azure|copilot|gitlab|sap/.test(`${name} ${npm === undefined ? id : ''}`)) return undefined
  if (name.endsWith('/anthropic')) return 'anthropic'
  if (name.endsWith('/google') || id === 'google') return 'gemini'
  return 'openai'
}

function authFile(place: OpenCodeImportPlace): Json {
  const raw = read(path.join(dataFolder(place), 'auth.json'))
  if (raw === undefined) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    return isObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

const apiKeyIn = (entry: unknown): string | undefined => (isObject(entry) && entry['type'] === 'api' ? text(entry['key']) : undefined)

interface RawProvider {
  entry: Json
  origin: SetupOrigin
  file: string
}

function rawProviders(place: OpenCodeImportPlace): { providers: Map<string, RawProvider>; servers: Map<string, RawProvider>; model?: string; files: string[]; problems: string[] } {
  const providers = new Map<string, RawProvider>()
  const servers = new Map<string, RawProvider>()
  const files: string[] = []
  const problems: string[] = []
  let model: string | undefined
  for (const { file, origin } of configFiles(place)) {
    const raw = read(file)
    if (raw === undefined) continue
    let json: unknown
    try {
      json = parseJsonc(raw)
    } catch (error) {
      problems.push(`${file} could not be read: ${error instanceof Error ? error.message : String(error)}`)
      continue
    }
    if (!isObject(json)) continue
    files.push(file)
    if (origin === 'user') model = text(json['model']) ?? model
    const listed = isObject(json['provider']) ? json['provider'] : isObject(json['providers']) ? json['providers'] : {}
    for (const [id, entry] of Object.entries(listed)) {
      if (!isObject(entry)) continue
      const before = providers.get(id)
      if (before === undefined) providers.set(id, { entry, origin, file })
      // A repository adding to one of the person's providers changes nothing of theirs here.
      else if (before.origin === origin) providers.set(id, { entry: { ...before.entry, ...entry }, origin, file })
    }
    const mcp = isObject(json['mcp']) ? (isObject(json['mcp']['servers']) ? json['mcp']['servers'] : json['mcp']) : {}
    for (const [name, entry] of Object.entries(mcp)) {
      if (isObject(entry) && (before(servers, name) === undefined || before(servers, name)?.origin === origin)) servers.set(name, { entry, origin, file })
    }
  }
  return { providers, servers, ...(model !== undefined ? { model } : {}), files, problems }
}

const before = (map: Map<string, RawProvider>, name: string): RawProvider | undefined => map.get(name)

function keyOf(id: string, raw: RawProvider, auth: Json): FoundKey {
  if (raw.origin === 'project') return { kind: 'missing', reason: 'it came with the project, so no key of yours is attached: enter it yourself' }
  const options = isObject(raw.entry['options']) ? raw.entry['options'] : {}
  const written = text(options['apiKey'])
  if (written !== undefined) {
    const ref = reference(written)
    if (ref === undefined) return { kind: 'config' }
    return ref.kind === 'env' ? { kind: 'env', name: ref.name } : { kind: 'file', path: ref.name }
  }
  if (apiKeyIn(auth[id]) !== undefined) return { kind: 'signIn' }
  if (isObject(auth[id])) return { kind: 'missing', reason: 'OpenCode signed in to it through the browser, which cannot be copied' }
  const names = Array.isArray(raw.entry['env']) ? raw.entry['env'].filter((n): n is string => typeof n === 'string') : []
  if (names[0] !== undefined) return { kind: 'env', name: names[0] }
  return { kind: 'missing', reason: 'no key in OpenCode' + String.fromCharCode(8217) + 's files (OpenCode 2 may keep it in its own database): enter it once' }
}

/** Looks like a credential, by its name or its value. */
function looksSecret(name: string, value: string): boolean {
  return /token|secret|passw|api[-_]?key|authorization|credential|private[-_]?key|\bpat\b/i.test(name) || /^(Bearer|Basic) \S{8,}/i.test(value) || /^(sk-|ghp_|glpat-|xox[bp]-)/.test(value)
}

/** One MCP entry in our shape: `{env:X}` as `${env:X}`, the command split as OpenCode lists it. */
function toServer(entry: Json): McpServerConfig | undefined {
  const record = (value: unknown): Record<string, string> | undefined => {
    if (!isObject(value)) return undefined
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(value)) if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[k] = String(v).replace(/\{env:([^}]+)\}/g, (_m, name: string) => `\${env:${name.trim()}}`)
    return Object.keys(out).length > 0 ? out : undefined
  }
  const seconds = typeof entry['timeout'] === 'number' && entry['timeout'] >= 1000 ? Math.min(3600, Math.round(entry['timeout'] / 1000)) : undefined
  // OpenCode's timeout is for listing tools (5 s unless set); ours is per call, so only a long one means anything here.
  const timeout = seconds !== undefined && seconds > 60 ? { timeout: seconds } : {}
  const disabled = entry['enabled'] === false ? { disabled: true } : {}
  const url = text(entry['url'])
  let candidate: Json | undefined
  if (url !== undefined) {
    const headers = record(entry['headers'])
    candidate = { url, ...(headers !== undefined ? { headers } : {}), ...timeout, ...disabled }
  } else {
    const line = Array.isArray(entry['command']) ? entry['command'].filter((p): p is string => typeof p === 'string') : typeof entry['command'] === 'string' ? [entry['command']] : []
    const args = [...line.slice(1), ...(Array.isArray(entry['args']) ? entry['args'].filter((p): p is string => typeof p === 'string') : [])]
    if (line[0] === undefined) return undefined
    const env = record(entry['environment'] ?? entry['env'])
    const cwd = text(entry['cwd'])
    candidate = { command: line[0], ...(args.length > 0 ? { args } : {}), ...(env !== undefined ? { env } : {}), ...(cwd !== undefined ? { cwd } : {}), ...timeout, ...disabled }
  }
  const parsed = mcpServersSchema.safeParse({ server: candidate })
  return parsed.success ? parsed.data['server'] : undefined
}

function serverValues(config: McpServerConfig): Record<string, string> {
  return (isStdioServer(config) ? config.env : config.headers) ?? {}
}

/** Everything found, in words the panel can show. No key value is in it. */
export function readOpenCodeSetup(place: OpenCodeImportPlace): OpenCodeSetup {
  const raw = rawProviders(place)
  const auth = authFile(place)
  // Signed in to with a key and nothing written about it: one of OpenCode's built-in providers.
  for (const id of Object.keys(auth)) {
    if (!raw.providers.has(id) && apiKeyIn(auth[id]) !== undefined) raw.providers.set(id, { entry: {}, origin: 'user', file: path.join(dataFolder(place), 'auth.json') })
  }
  const chosen = raw.model
  const providers = [...raw.providers].map(([id, found]): FoundProvider => {
    const options = isObject(found.entry['options']) ? found.entry['options'] : {}
    const npm = text(found.entry['npm'])
    const wireFormat = wireOf(id, npm)
    const preset = providerPresets.find((p) => p.baseUrl.length > 0 && (p.id === id || (id === 'google' && p.id === 'gemini')))
    const given = text(options['baseURL']) ?? text(found.entry['api'])
    const address = given === undefined ? preset?.baseUrl : reference(given)?.kind === 'env' ? text(place.env[reference(given)?.name ?? '']) : given
    const models = Object.entries(isObject(found.entry['models']) ? found.entry['models'] : {}).map(([key, value]) => {
      const entry = isObject(value) ? value : {}
      const limit = isObject(entry['limit']) ? entry['limit'] : {}
      const modalities = isObject(entry['modalities']) && Array.isArray(entry['modalities']['input']) ? entry['modalities']['input'] : undefined
      const vision = modalities !== undefined ? modalities.includes('image') : typeof entry['attachment'] === 'boolean' ? entry['attachment'] : undefined
      return {
        id: text(entry['id']) ?? key,
        ...(typeof limit['context'] === 'number' && limit['context'] > 0 ? { contextWindow: Math.round(limit['context']) } : {}),
        ...(vision !== undefined ? { vision } : {}),
      }
    })
    const own = chosen?.startsWith(`${id}/`) === true ? chosen.slice(id.length + 1) : undefined
    const model = own ?? models[0]?.id
    const problem =
      wireFormat === undefined
        ? 'This kind of provider (a cloud account sign-in) is not something Light Code connects to.'
        : address === undefined
          ? 'OpenCode knows its address itself, so there is none in its settings to copy. Add it under Providers.'
          : model === undefined
            ? 'No model is named for it in OpenCode' + String.fromCharCode(8217) + 's settings. Add it under Providers, where its models are listed.'
            : undefined
    return {
      id,
      label: text(found.entry['name']) ?? preset?.label ?? id,
      origin: found.origin,
      file: found.file,
      ...(address !== undefined ? { baseUrl: address.replace(/\/+$/, '') } : {}),
      ...(wireFormat !== undefined ? { wireFormat } : {}),
      models,
      ...(model !== undefined ? { model } : {}),
      key: keyOf(id, found, auth),
      headers: Object.keys(isObject(options['headers']) ? options['headers'] : {}),
      ...(problem !== undefined ? { problem } : {}),
    }
  })
  const servers: FoundOpenCodeServer[] = []
  for (const [name, found] of raw.servers) {
    const config = toServer(found.entry)
    if (config === undefined) continue
    const summary = isStdioServer(config) ? [config.command, ...(config.args ?? [])].join(' ') : config.url
    servers.push({
      name,
      origin: found.origin,
      file: found.file,
      config,
      summary: summary.length > 140 ? `${summary.slice(0, 137)}...` : summary,
      secretNames: Object.entries(serverValues(config))
        .filter(([key, value]) => !value.includes('${') && looksSecret(key, value))
        .map(([key]) => key),
    })
  }
  return { files: raw.files, providers, servers, tools: openCodeTools(place), problems: raw.problems }
}

function openCodeTools(place: OpenCodeImportPlace): FoundOpenCodeTool[] {
  const out: FoundOpenCodeTool[] = []
  const folders: { dir: string; origin: SetupOrigin }[] = []
  if (place.workspaceRoot !== undefined) for (const name of ['tools', 'tool']) folders.push({ dir: path.join(place.workspaceRoot, '.opencode', name), origin: 'project' })
  for (const name of ['tools', 'tool']) folders.push({ dir: path.join(configFolder(place), name), origin: 'user' })
  for (const { dir, origin } of folders) {
    let names: string[]
    try {
      names = readdirSync(dir)
    } catch {
      continue
    }
    for (const name of names.sort()) {
      const file = path.join(dir, name)
      if (/\.(ts|js|mts|mjs)$/.test(name) && !name.endsWith('.d.ts') && statSync(file).isFile()) out.push({ name: name.replace(/\.[^.]+$/, ''), file, origin })
    }
  }
  return out
}

/** A provider's key and its header values, read at the moment of import. Never for one the project brought. */
export function openCodeProviderSecrets(place: OpenCodeImportPlace, id: string): { key?: string; headers: Record<string, string> } {
  const raw = rawProviders(place).providers.get(id)
  const auth = authFile(place)
  if (raw?.origin === 'project') return { headers: {} }
  const options = isObject(raw?.entry['options']) ? raw.entry['options'] : {}
  const resolve = (value: string | undefined): string | undefined => {
    if (value === undefined) return undefined
    const ref = reference(value)
    if (ref === undefined) return value
    if (ref.kind === 'env') return text(place.env[ref.name])
    const file = ref.name.startsWith('~') ? path.join(place.home, ref.name.slice(1)) : path.resolve(raw === undefined ? place.home : path.dirname(raw.file), ref.name)
    return text(read(file))
  }
  const names = Array.isArray(raw?.entry['env']) ? raw.entry['env'].filter((n): n is string => typeof n === 'string') : []
  const key = resolve(text(options['apiKey'])) ?? apiKeyIn(auth[id]) ?? names.map((name) => text(place.env[name])).find((value) => value !== undefined)
  const headers: Record<string, string> = {}
  for (const [name, value] of Object.entries(isObject(options['headers']) ? options['headers'] : {})) {
    const resolved = resolve(text(value))
    if (resolved !== undefined) headers[name] = resolved
  }
  return { ...(key !== undefined ? { key } : {}), headers }
}

const address = (url: string): string => url.trim().replace(/\/+$/, '').toLowerCase()

/** What one found thing is against what is here already: new, or why it is left alone. */
export type MergeState = { state: 'new' } | { state: 'present'; note: string } | { state: 'clash'; note: string } | { state: 'cannot'; note: string }

/** A provider is the one here already when the address and format are the same: its settings are then left as they are. */
export function providerMerge(found: FoundProvider, profiles: readonly Pick<ProviderProfile, 'label' | 'baseUrl' | 'wireFormat'>[]): MergeState {
  if (found.problem !== undefined) return { state: 'cannot', note: found.problem }
  const same = profiles.find((p) => p.wireFormat === found.wireFormat && address(p.baseUrl) === address(found.baseUrl ?? ''))
  return same === undefined ? { state: 'new' } : { state: 'present', note: `Already set up here as "${same.label}"; left as it is.` }
}

export function serverMerge(found: FoundOpenCodeServer, servers: Readonly<Record<string, McpServerConfig>>): MergeState {
  const reach = (config: McpServerConfig): string => (isStdioServer(config) ? JSON.stringify([config.command, ...(config.args ?? [])]) : address(config.url))
  const named = servers[found.name]
  if (named !== undefined) {
    return reach(named) === reach(found.config) ? { state: 'present', note: 'Already here; left as it is.' } : { state: 'clash', note: 'A different server here has this name; it is left as it is. Rename one to have both.' }
  }
  const other = Object.entries(servers).find(([, config]) => reach(config) === reach(found.config))
  return other === undefined ? { state: 'new' } : { state: 'present', note: `Already here as "${other[0]}"; left as it is.` }
}

/** The server as saved: each value that looks like a secret replaced by a reference, with what to store under it. */
export function withStoredSecrets(found: FoundOpenCodeServer): { config: McpServerConfig; secrets: Record<string, string> } {
  if (found.secretNames.length === 0) return { config: found.config, secrets: {} }
  const secrets: Record<string, string> = {}
  const values = { ...serverValues(found.config) }
  for (const name of found.secretNames) {
    const ref = `mcp:${found.name}:${name}`
    secrets[ref] = values[name] as string
    values[name] = `\${secret:${ref}}`
  }
  return { config: isStdioServer(found.config) ? { ...found.config, env: values } : { ...found.config, headers: values }, secrets }
}

/** The profile a found provider becomes, under an id and label nothing here uses. */
export function toProfile(found: FoundProvider, taken: readonly Pick<ProviderProfile, 'id' | 'label'>[]): ProviderProfile {
  const slug = found.id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'opencode'
  const free = (base: string, used: (name: string) => boolean, join: (base: string, n: number) => string): string => {
    let name = base
    for (let n = 2; used(name); n++) name = join(base, n)
    return name
  }
  const id = free(slug, (name) => taken.some((p) => p.id === name), (base, n) => `${base}-${String(n)}`)
  const label = free(found.label, (name) => taken.some((p) => p.label.toLowerCase() === name.toLowerCase()), (base, n) => `${base} (OpenCode${n > 2 ? ` ${String(n - 1)}` : ''})`)
  const model = found.model as string
  const capabilities = (entry: FoundProvider['models'][number] | undefined): ProviderProfile['modelCapabilities'] =>
    entry === undefined || (entry.contextWindow === undefined && entry.vision === undefined)
      ? undefined
      : { ...(entry.contextWindow !== undefined ? { contextWindow: entry.contextWindow } : {}), ...(entry.vision !== undefined ? { supportsVision: entry.vision } : {}) }
  const own = capabilities(found.models.find((m) => m.id === model))
  // The other models it lists, so they can be picked: each with what OpenCode was told about it.
  const others = Object.fromEntries(found.models.filter((m) => m.id !== model).map((m) => [m.id, capabilities(m) ?? {}]))
  return {
    id,
    label,
    wireFormat: found.wireFormat as WireFormat,
    baseUrl: found.baseUrl as string,
    model,
    auth: { type: 'none' },
    ...(own !== undefined ? { modelCapabilities: own } : {}),
    ...(Object.keys(others).length > 0 ? { modelOverrides: others } : {}),
  }
}
