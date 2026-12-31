/**
 * Fire Open Code's own `opencode.json` - the layer OpenCode reads through `OPENCODE_CONFIG`, on top of the user's own
 * OpenCode config, which is never written (docs/fire-open-code.md, the user's first decision).
 *
 * Measured on OpenCode 1.19.6: a file named by `OPENCODE_CONFIG` is merged after the user's global config; MCP servers
 * in it start at once; a configured plugin costs a silent two-minute wait at every start, so nothing here uses one;
 * `skills.paths` adds skill folders natively; `compaction.auto` switches OpenCode's own compaction.
 *
 * **No secret is ever written here.** A `${secret:NAME}` in an MCP server's environment or headers becomes OpenCode's
 * `{env:VAR}` reference, and the value is put only into the environment of the OpenCode process we start
 * (`secretEnvironment`), the way Fire Code hands secrets to its hosts.
 */
import { plainBaseUrl } from '../providers/endpoints.js'
import { isWebChatProfile, NO_HOST_MODELS } from '../providers/hostModels.js'
import { resolveModelCapabilities } from '../providers/models.js'
import type { TlsFileSettings } from '../platform/connectionTls.js'
import { needsHost, OPENCODE_MODELS_PATH } from './modelGateway.js'
import { protectedFolderRules, readableFolderRules } from './skillFolders.js'
import { createHash } from 'node:crypto'
import { SECRET_EXTENSIONS, SECRET_FILE_NAMES, SECRET_FOLDERS, SYSTEM_FOLDERS } from '../fs/reach.js'
import { isStdioServer, stdioCommandLine, type McpServersConfig } from '../mcp/types.js'
import type { ProviderProfile } from '../providers/types.js'
import { ADVERTISED_TO_OPENCODE, openCodeToolName } from './surface.js'

import { OPENCODE_MCP_HTTP_PATH, OPENCODE_SERVER_NAME, openCodeFolder, TOOLS_TOKEN_ENV, TOOLS_URL_ENV } from './relayNames.js'

export { OPENCODE_MCP_HTTP_PATH, OPENCODE_SERVER_NAME, openCodeFolder, TOOLS_TOKEN_ENV, TOOLS_URL_ENV }

const SECRET_PATTERN = /\$\{secret:([^}]+)\}/g
const ENV_PATTERN = /\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g

export interface OpenCodeLayerInput {
  /**
   * The relay program (node, `relay.cjs`, `--opencode-mcp`). Unused since Fire Open Code 0.3.17: OpenCode reaches the
   * host over HTTP. Kept so older callers still type-check.
   */
  relayCommand?: string[]
  /** The instructions file telling OpenCode to search our tools first. */
  instructionsPath: string
  /** Our skill folders (team, personal, project), added to OpenCode's own as native skills. */
  skillPaths: string[]
  /** The MCP servers added in Fire Open Code's MCP tab. */
  mcpServers?: McpServersConfig
  /** Automatic handoff on: OpenCode's own auto-compaction would fire first and dilute the chat, so it is turned off here. */
  autoHandoff?: boolean
  /** Fire Open Code's provider profiles, given to OpenCode as its own providers (`toOpenCodeProviders`). */
  profiles?: readonly ProviderProfile[]
  /** OpenCode's default model, as `<provider>/<model>`; absent leaves the user's own choice. */
  model?: string
  /** Models each profile's provider lists, by profile id (`toOpenCodeProviders`). */
  listedModels?: Readonly<Record<string, readonly string[]>>
  /** What decides which providers go through the host, and what it can serve (`OpenCodeProviderOptions`). */
  providerOptions?: OpenCodeProviderOptions
  /** The Chrome server kept for the web chat: Light Code's own, never the model's (`webchat/guard.ts`, rule 6). */
  webChatServer?: string
  /** Fire Code's "reach anywhere": read every drive and share freely, ask before writing outside (`fileReachPermissions`). */
  reachAnywhere?: boolean
  /** Light Code's MCP allowance in seconds (`tools.timeoutSeconds`), for servers that name none. */
  mcpTimeoutSeconds?: number
  /** Folders skills load from: OpenCode may read them (`readableFolderRules`), as Light Code may. */
  skillFolders?: readonly string[]
  /** Skill and Python tool folders OpenCode may not write into (`protectedFolderRules`). */
  protectedFolders?: readonly string[]
  /** The project, for naming a protected folder inside it as OpenCode names files there. */
  workspaceRoot?: string
}

export interface OpenCodeLayer {
  config: Record<string, unknown>
  /** `${secret:NAME}` references found, by the environment variable that will carry each. Resolved at launch. */
  secretEnvironment: Record<string, string>
  /** Profiles OpenCode could not be given, with why. */
  skippedProviders: { label: string; reason: string }[]
}

/** The environment variable that carries one stored secret into OpenCode, named from the secret so it is stable. */
export function secretVariable(secretName: string): string {
  return `LC_OC_SECRET_${createHash('sha256').update(secretName).digest('hex').slice(0, 12).toUpperCase()}`
}

/** A value with our `${secret:…}` and `${env:…}` references in OpenCode's `{env:…}` form. */
function translateValue(value: string, secrets: Record<string, string>): string {
  return value
    .replace(SECRET_PATTERN, (_match, name: string) => {
      const variable = secretVariable(name)
      secrets[variable] = name
      return `{env:${variable}}`
    })
    .replace(ENV_PATTERN, (_match, name: string) => `{env:${name}}`)
}

function translateRecord(record: Record<string, string> | undefined, secrets: Record<string, string>): Record<string, string> | undefined {
  if (record === undefined || Object.keys(record).length === 0) return undefined
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, translateValue(value, secrets)]))
}

/**
 * Our MCP servers in OpenCode's shape. Add-on servers are left out: they run from where they are installed with this
 * host's runtime, which OpenCode would not reproduce. A server named like ours would replace ours, so it is renamed.
 */
export interface OpenCodeMcpOptions {
  /**
   * How to start a program in a working folder: our host (`node light-code.cjs`), given `--mcp-run <folder> -- ...`.
   * OpenCode 1.x has no working folder for an MCP server; without this a server set up with one starts in the project.
   */
  launcher?: readonly string[]
  /** Light Code's own allowance for a server, in seconds, when the server names none (`tools.timeoutSeconds`). */
  timeoutSeconds?: number
}

/** Light Code waits this long for an MCP server unless told otherwise; OpenCode's own default is 5 seconds. */
export const OPENCODE_MCP_TIMEOUT_SECONDS = 60

/**
 * Our MCP servers in OpenCode's shape, started exactly as Light Code starts them, so a server that connects in the MCP
 * tab connects in OpenCode too: arguments split as `stdioCommandLine` splits them, its working folder honoured, and
 * Light Code's allowance rather than OpenCode's 5 seconds - a Python FastMCP server importing its libraries on Windows
 * takes longer than that, and OpenCode then reports it failed while the MCP tab shows it connected.
 * Add-on servers are left out: they run from where they are installed with this host's runtime, which OpenCode would
 * not reproduce. A server named like ours would replace ours, so it is renamed.
 */
export function toOpenCodeMcp(servers: McpServersConfig, secrets: Record<string, string>, options: OpenCodeMcpOptions = {}): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  const timeout = (own: number | undefined): number => Math.round((own ?? options.timeoutSeconds ?? OPENCODE_MCP_TIMEOUT_SECONDS) * 1000)
  for (const [rawName, server] of Object.entries(servers)) {
    const name = rawName === OPENCODE_SERVER_NAME ? `${rawName}-server` : rawName
    if (isStdioServer(server)) {
      if (server.addon !== undefined) continue
      const environment = translateRecord(server.env, secrets)
      const line = stdioCommandLine(server)
      const program = [line.command, ...line.args]
      const inFolder = server.cwd !== undefined && server.cwd.length > 0 && options.launcher !== undefined && options.launcher.length > 0
      out[name] = {
        type: 'local',
        command: inFolder ? [...(options.launcher ?? []), '--mcp-run', server.cwd as string, '--', ...program] : program,
        ...(environment !== undefined ? { environment } : {}),
        enabled: server.disabled !== true,
        timeout: timeout(server.timeout),
      }
    } else {
      const headers = translateRecord(server.headers, secrets)
      out[name] = {
        type: 'remote',
        url: server.url,
        ...(headers !== undefined ? { headers } : {}),
        enabled: server.disabled !== true,
        timeout: timeout(server.timeout),
      }
    }
  }
  return out
}

/** OpenCode's allowance for a relayed server: the relay waits up to 110 s for Light Code to start it, then answers. */
export const RELAYED_MCP_TIMEOUT_MS = 120_000

/**
 * One MCP entry OpenCode reaches over HTTP at the chat's host - no program started. The address and token are OpenCode's
 * own environment (`{env:}`), never written into the file. OAuth discovery is off: the host is ours and takes a token.
 */
function hostMcpEntry(pathSuffix: string, enabled: boolean, timeout: number): Record<string, unknown> {
  return {
    type: 'remote',
    url: `{env:${TOOLS_URL_ENV}}${OPENCODE_MCP_HTTP_PATH}${pathSuffix}`,
    headers: { 'x-lightcode-tools-token': `{env:${TOOLS_TOKEN_ENV}}` },
    oauth: false,
    enabled,
    timeout,
  }
}

/**
 * Our MCP servers for OpenCode, each answered by Light Code's own connection to it rather than started a second time.
 * Light Code runs the only copy, so:
 *  - a server that holds a file, port or lock, or a Python server in a virtual environment, no longer fails under
 *    OpenCode while the MCP tab shows it connected (two copies fought over it);
 *  - OpenCode's state for it is Light Code's - started, failed with the same reason, or switched off;
 *  - add-on servers reach OpenCode too, since nothing has to reproduce how they start.
 * Since Fire Open Code 0.3.17 OpenCode reaches them over HTTP at the chat's host (`type: "remote"`). Before, it started a
 * relay program for each (`--opencode-mcp --mcp-server <name>`), and OpenCode 2 starts every one twice: ~57 MB each,
 * six programs a chat for two servers. A server named like ours is renamed.
 */
export function relayedOpenCodeMcp(servers: McpServersConfig): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [rawName, server] of Object.entries(servers)) {
    const name = rawName === OPENCODE_SERVER_NAME ? `${rawName}-server` : rawName
    out[name] = hostMcpEntry(`/${encodeURIComponent(rawName)}`, server.disabled !== true, Math.max(RELAYED_MCP_TIMEOUT_MS, Math.round((server.timeout ?? 0) * 1000)))
  }
  return out
}

/** The npm package OpenCode uses for each of our wire formats (bundled in OpenCode, so nothing is fetched). */
const PROVIDER_PACKAGES: Partial<Record<ProviderProfile['wireFormat'], string>> = {
  openai: '@ai-sdk/openai-compatible',
  anthropic: '@ai-sdk/anthropic',
  gemini: '@ai-sdk/google',
}

/** A reference (`env:NAME` or a secret-store key) as OpenCode's `{env:VAR}`, the secret recorded for launch. */
function referenceToEnv(reference: string, secrets: Record<string, string>): string {
  if (reference.startsWith('env:')) return `{env:${reference.slice(4)}}`
  const variable = secretVariable(reference)
  secrets[variable] = reference
  return `{env:${variable}}`
}

/** At most this many listed models per provider: a gateway's catalogue can run to hundreds. */
export const MAX_LISTED_MODELS = 300

/** OpenCode's id for one of our profiles: stable, and never one of OpenCode's own provider ids. */
export function openCodeProviderId(profile: Pick<ProviderProfile, 'id'>): string {
  return `firecode-${profile.id.replace(/[^A-Za-z0-9_-]+/g, '-').toLowerCase()}`
}

export interface OpenCodeProviderOptions {
  /** Settings → Network: with certificates there, OpenCode cannot connect by itself. */
  globalTls?: TlsFileSettings
  /** Copilot through VS Code can be reached from this host. */
  copilot?: boolean
  /** What a model takes, for those the host serves (the web chat, Copilot). */
  window?: (profile: ProviderProfile, model: string) => number | undefined
  /** What a model turned out to take (`providers/modelLimits.ts`), so OpenCode shortens in time instead of being refused. */
  learned?: (profile: ProviderProfile, model: string) => number | undefined
}

export interface OpenCodeProviders {
  providers: Record<string, Record<string, unknown>>
  /** Profiles that could not be given to OpenCode, each with why. */
  skipped: { label: string; reason: string }[]
}

/**
 * Fire Open Code's provider profiles as OpenCode `provider` entries, so their models show in OpenCode's own model
 * picker beside the user's own providers. Credentials stay references: an API key or header becomes `{env:VAR}` and
 * its value is given only to the OpenCode process. A provider OpenCode cannot reach itself (a client certificate, a
 * gateway token, a token command, certificates of the organisation's own, the web chat, Copilot) is given with this host's
 * own address instead, which answers for it (`modelGateway.ts`).
 */
export function toOpenCodeProviders(
  profiles: readonly ProviderProfile[],
  secrets: Record<string, string>,
  /** Models each profile's provider lists (its `/models`), by profile id, so OpenCode's picker offers all of them. */
  listedModels: Readonly<Record<string, readonly string[]>> = {},
  given: OpenCodeProviderOptions = {},
): OpenCodeProviders {
  const providers: Record<string, Record<string, unknown>> = {}
  const skipped: { label: string; reason: string }[] = []
  for (const profile of profiles) {
    // What the host serves for a model that is no HTTP server is OpenAI's format.
    const npm = PROVIDER_PACKAGES[profile.wireFormat] ?? '@ai-sdk/openai-compatible'
    const hostModel = profile.wireFormat === 'vscode-lm'
    if (hostModel && !isWebChatProfile(profile) && given.copilot !== true) {
      skipped.push({ label: profile.label, reason: NO_HOST_MODELS })
      continue
    }
    const headers: Record<string, string> = {}
    const options: Record<string, unknown> = {}
    const auth = profile.auth
    const viaHost = needsHost(profile, given.globalTls)
    if (viaHost) {
      options['baseURL'] = `{env:${TOOLS_URL_ENV}}${OPENCODE_MODELS_PATH}/${encodeURIComponent(profile.id)}`
      // The host's own per-start token, where every client puts a key. The real sign-in stays in the host.
      options['apiKey'] = `{env:${TOOLS_TOKEN_ENV}}`
      // OpenCode gives a request five minutes; a web chat model that thinks first, behind another question, can need more.
      if (hostModel) options['timeout'] = false
    } else {
      options['baseURL'] = plainBaseUrl(profile)
      for (const [name, value] of Object.entries(profile.headers ?? {})) headers[name] = translateValue(value, secrets)
    }
    if (viaHost) {
      // Signed in by the host.
    } else if (auth.type === 'apiKey') options['apiKey'] = referenceToEnv(auth.apiKeyRef, secrets)
    else if (auth.type === 'header') {
      for (const header of auth.headers) headers[header.name] = `${header.prefix ?? ''}${referenceToEnv(header.valueRef, secrets)}`
    }
    if (Object.keys(headers).length > 0) options['headers'] = headers
    const ids = new Set([
      profile.model,
      ...Object.keys(profile.modelOverrides ?? {}),
      ...Object.keys(profile.modelThinking ?? {}),
      ...(listedModels[profile.id] ?? []).slice(0, MAX_LISTED_MODELS),
    ])
    const models: Record<string, Record<string, unknown>> = {}
    for (const id of ids) {
      const capabilities = id === profile.model ? profile.modelCapabilities : profile.modelOverrides?.[id]
      const window = given.learned?.(profile, id) ?? capabilities?.contextWindow ?? (hostModel ? given.window?.(profile, id) : undefined)
      // The web chat takes pictures whatever model it is on: they go in through its own page.
      const sees = hostModel ? (isWebChatProfile(profile) ? true : resolveModelCapabilities(id, capabilities).supportsVision) : capabilities?.supportsVision
      models[id] = {
        name: id,
        ...(window !== undefined ? { limit: { context: window, output: Math.min(32_000, Math.floor(window / 4)) } } : {}),
        ...(sees !== undefined ? { attachment: sees } : {}),
        // Without this OpenCode 1.x takes a model it does not know for one that reads text alone.
        ...(hostModel && sees === true ? { modalities: { input: ['text', 'image'], output: ['text'] } } : {}),
      }
    }
    providers[openCodeProviderId(profile)] = { npm, name: `${profile.label} (Fire Open Code)`, options, models }
  }
  return { providers, skipped }
}
/**
 * Fire Code's reach (`fs/reach.ts`) as OpenCode permission rules: read any drive or Windows share without a folder
 * prompt, and ask before writing outside the project - never reading or writing where keys, passwords and session
 * tokens live, never writing Windows or installed programs.
 *
 * Measured on OpenCode 2.5.1: `external_directory` covers reads and writes alike, so it is allowed, and the asking moves
 * to `edit`, whose rules see a file inside the project by its relative path and anything else by its full path
 * (`C:/...` or `//server/share/...`). OpenCode 1.14.19 (read from its source; its free test models had run out) names
 * an edited file relative to the project instead, so a neighbouring folder arrives as `../...`, and names a read file
 * in full. So rules on full and `..` paths only touch files outside the project, and the user's own rules for the
 * project are left as they are. OpenCode takes the last rule that matches: asks first, refusals after.
 */
export function fileReachPermissions(): { external_directory: string; read: Record<string, string>; edit: Record<string, string> } {
  /*
   * `?:` is a drive, `/` a Unix path or a share (`//server/share`; both versions turn `\` into `/` before matching),
   * `..` a neighbouring folder: OpenCode 1.x names an edited file relative to the project even when it is outside
   * (`path.relative(worktree, file)`, read in 1.14.19), so `..\other\file` must be caught too. 2.x names it in full.
   */
  const roots = ['?:', '/', '..']
  const secret: string[] = []
  for (const root of roots) {
    for (const folder of SECRET_FOLDERS) secret.push(`${root}*${folder}*`)
    for (const name of SECRET_FILE_NAMES) secret.push(`${root}*/${name}`)
    for (const ext of SECRET_EXTENSIONS) secret.push(`${root}*${ext}`)
  }
  const system = SYSTEM_FOLDERS.map((folder) => `?:${folder}*`)
  const read: Record<string, string> = {}
  for (const pattern of secret) read[pattern] = 'deny'
  const edit: Record<string, string> = { '?:/*': 'ask', '/*': 'ask', '../*': 'ask' }
  for (const pattern of [...secret, ...system]) edit[pattern] = 'deny'
  return { external_directory: 'allow', read, edit }
}

export function buildOpenCodeLayer(input: OpenCodeLayerInput): OpenCodeLayer {
  const secrets: Record<string, string> = {}
  const mcp: Record<string, Record<string, unknown>> = {
    /*
     * Not the web chat's Chrome server: with its tools, OpenCode's model opened Chrome itself - on a blank page - instead
     * of asking through ask_web_chat (reported: "Ask web chat opens blank chrome"), and could have taken it anywhere.
     */
    ...relayedOpenCodeMcp(Object.fromEntries(Object.entries(input.mcpServers ?? {}).filter(([name]) => name !== input.webChatServer))),
    /*
     * The host's first tool list waits for its start-up - on a machine with a virus scanner that often ran past OpenCode's
     * few seconds, so firecode failed until a retry (reported). Hence the long allowance.
     */
    [OPENCODE_SERVER_NAME]: hostMcpEntry('', true, RELAYED_MCP_TIMEOUT_MS),
  }
  /*
   * OpenCode would ask before every MCP call under one name - `firecode_call_tool` - so a single "always" there would
   * cover every tool behind it. Our host asks per inner tool instead, with Light Code's rules (never-auto-approved tools,
   * risky commands, per-tool "always allow"), so OpenCode is told to let our few tools through. Only ours: the user's
   * own permission settings are untouched.
   */
  const { providers, skipped } = toOpenCodeProviders(input.profiles ?? [], secrets, input.listedModels, input.providerOptions)
  const permission: Record<string, unknown> = Object.fromEntries([...ADVERTISED_TO_OPENCODE].map((tool) => [`${OPENCODE_SERVER_NAME}_${openCodeToolName(tool)}`, 'allow']))
  if (input.reachAnywhere === true) Object.assign(permission, fileReachPermissions())
  /*
   * Skills the Light Code way: found with firecode_search_docs and read with `read` when needed, never all listed in
   * OpenCode's prompt - its `skill` tool lists every skill it can see in its own description, so it is switched off
   * under Fire Open Code. The user's OpenCode skills are still there: indexed as read-only skills, found the same way.
   * Skill and Python tool folders refuse OpenCode's own writes, so new ones go through write_skill and
   * create_python_tool (approval, labels, sharing). Only this layer changes; OpenCode run on its own is as it was.
   */
  permission['skill'] = 'deny'
  if (input.protectedFolders !== undefined && input.protectedFolders.length > 0) {
    const existing = permission['edit']
    const edit: Record<string, string> = typeof existing === 'object' && existing !== null ? { ...(existing as Record<string, string>) } : typeof existing === 'string' ? { '*': existing } : {}
    permission['edit'] = { ...edit, ...protectedFolderRules(input.protectedFolders, input.workspaceRoot) }
  }
  if (input.skillFolders !== undefined && input.skillFolders.length > 0) {
    const readable = readableFolderRules(input.skillFolders, input.workspaceRoot)
    const read = permission['read']
    permission['read'] = { ...(typeof read === 'object' && read !== null ? (read as Record<string, string>) : typeof read === 'string' ? { '*': read } : {}), ...readable }
    const outside = permission['external_directory']
    // 'allow' already reaches everything; otherwise OpenCode's default (ask) stays for the rest.
    if (outside !== 'allow') permission['external_directory'] = { ...(typeof outside === 'object' && outside !== null ? (outside as Record<string, string>) : { '*': 'ask' }), ...readable }
  }
  const config: Record<string, unknown> = {
    // No `$schema` link: it only helps an editor validate the file, and the bundle carries no outside address (invariant 4).
    instructions: [input.instructionsPath],
    mcp,
    permission,
    ...(input.autoHandoff === true ? { compaction: { auto: false } } : {}),
    ...(Object.keys(providers).length > 0 ? { provider: providers } : {}),
    ...(input.model !== undefined ? { model: input.model } : {}),
  }
  return { config, secretEnvironment: secrets, skippedProviders: skipped }
}
