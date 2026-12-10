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
import { createHash } from 'node:crypto'
import { isStdioServer, type McpServersConfig } from '../mcp/types.js'
import type { ProviderProfile } from '../providers/types.js'
import { ADVERTISED_TO_OPENCODE, openCodeToolName } from './surface.js'

/** The name our tool server has in OpenCode. Its tools appear as `firecode_<tool>`. */
export const OPENCODE_SERVER_NAME = 'firecode'
/** Environment the relay reads to reach the codebase's host (`apps/host` `--opencode-mcp`). */
export const TOOLS_URL_ENV = 'LIGHTCODE_TOOLS_URL'
export const TOOLS_TOKEN_ENV = 'LIGHTCODE_TOOLS_TOKEN'

const SECRET_PATTERN = /\$\{secret:([^}]+)\}/g
const ENV_PATTERN = /\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g

export interface OpenCodeLayerInput {
  /** The program and arguments that start our relay: node, the host bundle, `--opencode-mcp`. */
  relayCommand: string[]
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
export function toOpenCodeMcp(servers: McpServersConfig, secrets: Record<string, string>): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [rawName, server] of Object.entries(servers)) {
    const name = rawName === OPENCODE_SERVER_NAME ? `${rawName}-server` : rawName
    if (isStdioServer(server)) {
      if (server.addon !== undefined) continue
      const environment = translateRecord(server.env, secrets)
      out[name] = {
        type: 'local',
        command: [server.command, ...(server.args ?? [])],
        ...(server.cwd !== undefined ? { cwd: server.cwd } : {}),
        ...(environment !== undefined ? { environment } : {}),
        enabled: server.disabled !== true,
        ...(server.timeout !== undefined ? { timeout: Math.round(server.timeout * 1000) } : {}),
      }
    } else {
      const headers = translateRecord(server.headers, secrets)
      out[name] = {
        type: 'remote',
        url: server.url,
        ...(headers !== undefined ? { headers } : {}),
        enabled: server.disabled !== true,
        ...(server.timeout !== undefined ? { timeout: Math.round(server.timeout * 1000) } : {}),
      }
    }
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

export interface OpenCodeProviders {
  providers: Record<string, Record<string, unknown>>
  /** Profiles that could not be given to OpenCode, each with why. */
  skipped: { label: string; reason: string }[]
}

/**
 * Fire Open Code's provider profiles as OpenCode `provider` entries, so their models show in OpenCode's own model
 * picker beside the user's own providers. Credentials stay references: an API key or header becomes `{env:VAR}` and
 * its value is given only to the OpenCode process. Sign-ins OpenCode cannot do itself (a token command, Apigee with a
 * client certificate, Copilot through VS Code) are skipped and said so.
 */
export function toOpenCodeProviders(
  profiles: readonly ProviderProfile[],
  secrets: Record<string, string>,
  /** Models each profile's provider lists (its `/models`), by profile id, so OpenCode's picker offers all of them. */
  listedModels: Readonly<Record<string, readonly string[]>> = {},
): OpenCodeProviders {
  const providers: Record<string, Record<string, unknown>> = {}
  const skipped: { label: string; reason: string }[] = []
  for (const profile of profiles) {
    const npm = PROVIDER_PACKAGES[profile.wireFormat]
    if (npm === undefined) {
      skipped.push({ label: profile.label, reason: 'Copilot through VS Code exists only inside VS Code.' })
      continue
    }
    const headers: Record<string, string> = {}
    for (const [name, value] of Object.entries(profile.headers ?? {})) headers[name] = translateValue(value, secrets)
    const options: Record<string, unknown> = { baseURL: profile.baseUrl }
    const auth = profile.auth
    if (auth.type === 'apiKey') options['apiKey'] = referenceToEnv(auth.apiKeyRef, secrets)
    else if (auth.type === 'header') {
      for (const header of auth.headers) headers[header.name] = `${header.prefix ?? ''}${referenceToEnv(header.valueRef, secrets)}`
    } else if (auth.type !== 'none') {
      skipped.push({
        label: profile.label,
        reason: auth.type === 'apigeeMtls' ? 'OpenCode cannot present a client certificate or fetch a gateway token.' : 'OpenCode cannot run a command to get a token.',
      })
      continue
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
      models[id] = {
        name: id,
        ...(capabilities?.contextWindow !== undefined ? { limit: { context: capabilities.contextWindow, output: Math.min(32_000, Math.floor(capabilities.contextWindow / 4)) } } : {}),
        ...(capabilities?.supportsVision !== undefined ? { attachment: capabilities.supportsVision } : {}),
      }
    }
    providers[openCodeProviderId(profile)] = { npm, name: `${profile.label} (Fire Open Code)`, options, models }
  }
  return { providers, skipped }
}
export function buildOpenCodeLayer(input: OpenCodeLayerInput): OpenCodeLayer {
  const secrets: Record<string, string> = {}
  const mcp: Record<string, Record<string, unknown>> = {
    ...toOpenCodeMcp(input.mcpServers ?? {}, secrets),
    [OPENCODE_SERVER_NAME]: {
      type: 'local',
      command: input.relayCommand,
      environment: { [TOOLS_URL_ENV]: `{env:${TOOLS_URL_ENV}}`, [TOOLS_TOKEN_ENV]: `{env:${TOOLS_TOKEN_ENV}}` },
      enabled: true,
    },
  }
  /*
   * OpenCode would ask before every MCP call under one name - `firecode_call_tool` - so a single "always" there would
   * cover every tool behind it. Our host asks per inner tool instead, with Light Code's rules (never-auto-approved tools,
   * risky commands, per-tool "always allow"), so OpenCode is told to let our few tools through. Only ours: the user's
   * own permission settings are untouched.
   */
  const { providers, skipped } = toOpenCodeProviders(input.profiles ?? [], secrets, input.listedModels)
  const permission = Object.fromEntries([...ADVERTISED_TO_OPENCODE].map((tool) => [`${OPENCODE_SERVER_NAME}_${openCodeToolName(tool)}`, 'allow']))
  const config: Record<string, unknown> = {
    $schema: 'https://opencode.ai/config.json',
    instructions: [input.instructionsPath],
    mcp,
    permission,
    ...(input.skillPaths.length > 0 ? { skills: { paths: input.skillPaths } } : {}),
    ...(input.autoHandoff === true ? { compaction: { auto: false } } : {}),
    ...(Object.keys(providers).length > 0 ? { provider: providers } : {}),
    ...(input.model !== undefined ? { model: input.model } : {}),
  }
  return { config, secretEnvironment: secrets, skippedProviders: skipped }
}
