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
import { ADVERTISED_TO_OPENCODE } from './surface.js'

/** The name our tool server has in OpenCode. Its tools appear as `lightcode_<tool>`. */
export const OPENCODE_SERVER_NAME = 'lightcode'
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
  /** Providers and models Fire Open Code configured (phase 3); passed through as OpenCode `provider` entries. */
  providers?: Record<string, unknown>
  model?: string
}

export interface OpenCodeLayer {
  config: Record<string, unknown>
  /** `${secret:NAME}` references found, by the environment variable that will carry each. Resolved at launch. */
  secretEnvironment: Record<string, string>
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
   * OpenCode would ask before every MCP call under one name - `lightcode_call_tool` - so a single "always" there would
   * cover every tool behind it. Our host asks per inner tool instead, with Light Code's rules (never-auto-approved tools,
   * risky commands, per-tool "always allow"), so OpenCode is told to let our few tools through. Only ours: the user's
   * own permission settings are untouched.
   */
  const permission = Object.fromEntries([...ADVERTISED_TO_OPENCODE].map((tool) => [`${OPENCODE_SERVER_NAME}_${tool}`, 'allow']))
  const config: Record<string, unknown> = {
    $schema: 'https://opencode.ai/config.json',
    instructions: [input.instructionsPath],
    mcp,
    permission,
    ...(input.skillPaths.length > 0 ? { skills: { paths: input.skillPaths } } : {}),
    ...(input.autoHandoff === true ? { compaction: { auto: false } } : {}),
    ...(input.providers !== undefined && Object.keys(input.providers).length > 0 ? { provider: input.providers } : {}),
    ...(input.model !== undefined ? { model: input.model } : {}),
  }
  return { config, secretEnvironment: secrets }
}
