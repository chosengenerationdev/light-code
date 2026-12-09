/**
 * MCP servers already set up elsewhere on this machine, offered to Fire Open Code in one click (asked for: "provide
 * ways to existing mcp servers in fire code or light code and to seamlessly onboard them").
 *
 * Read only. A server chosen is copied into this codebase's own settings (`mcpServers`), from where it goes into our
 * OpenCode layer like any other - never into the user's own OpenCode config. Secrets stay references: a
 * `${secret:NAME}` copied from a Fire Code codebase resolves from the vault Fire Open Code shares with Fire Code; one
 * from VS Code's own secret storage cannot be read here and is reported as needing a value.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { mcpServersSchema, type McpServerConfig } from '../mcp/types.js'

export interface McpSource {
  /** Where it was found, in words: "Light Code in VS Code", "Fire Code - payments". */
  label: string
  file: string
  /** How the file names its servers. */
  shape: 'lightcode' | 'vscode' | 'claude'
}

const VS_CODE_PRODUCTS = ['Code', 'Code - Insiders', 'VSCodium', 'Cursor', 'Windsurf']
const EXTENSION_FOLDER = 'chosengeneration.light-code-vscode'

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown
  } catch {
    return undefined
  }
}

function same(a: string, b: string): boolean {
  const norm = (value: string): string => (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value))
  return norm(a) === norm(b)
}

/** Every place on this machine that may hold MCP servers, except `exclude` (this codebase's own file). */
export function findMcpSources(env: NodeJS.ProcessEnv = process.env, exclude?: string): McpSource[] {
  const found: McpSource[] = []
  const add = (source: McpSource): void => {
    if (!existsSync(source.file)) return
    if (exclude !== undefined && same(source.file, exclude)) return
    if (found.some((each) => same(each.file, source.file))) return
    found.push(source)
  }
  const appData = env.APPDATA
  const local = env.LOCALAPPDATA
  if (appData !== undefined) {
    for (const product of VS_CODE_PRODUCTS) {
      add({ label: product === 'Code' ? 'Light Code in VS Code' : `Light Code in ${product}`, file: path.join(appData, product, 'User', 'globalStorage', EXTENSION_FOLDER, 'config.json'), shape: 'lightcode' })
      add({ label: product === 'Code' ? 'VS Code (mcp.json)' : `${product} (mcp.json)`, file: path.join(appData, product, 'User', 'mcp.json'), shape: 'vscode' })
    }
    add({ label: 'Claude Desktop', file: path.join(appData, 'Claude', 'claude_desktop_config.json'), shape: 'claude' })
  }
  if (local !== undefined) {
    // Fire Code and Fire Open Code: each codebase's settings file, by the codebase's name.
    for (const [app, folder] of [
      ['Fire Code', 'fire-code'],
      ['Fire Open Code', 'fire-open-code'],
    ] as const) {
      const state = readJson(path.join(local, folder, 'state.json')) as { projects?: { name?: string; configFile?: string }[] } | undefined
      for (const project of state?.projects ?? []) {
        if (typeof project.configFile === 'string') add({ label: `${app} - ${project.name ?? 'codebase'}`, file: project.configFile, shape: 'lightcode' })
      }
    }
    // Light Code's Node host and the JetBrains plugin: one settings file per user.
    const users = path.join(local, 'light-code', 'Data', 'users')
    try {
      for (const user of readdirSync(users)) add({ label: 'Light Code (Node host / JetBrains)', file: path.join(users, user, 'config.json'), shape: 'lightcode' })
    } catch {
      // Not installed.
    }
  }
  return found
}

/** One server as found, and whether it can come across as it is. */
export interface FoundServer {
  name: string
  config: McpServerConfig
  /** The command or address, for the person to recognise it. */
  summary: string
  /** References this machine cannot resolve as written (VS Code's `${input:…}`), by placeholder. */
  unresolvable: string[]
}

/** The servers a source holds, in Light Code's shape. Entries that do not fit the shape are left out. */
export function readMcpSource(source: McpSource): FoundServer[] {
  const json = readJson(source.file) as Record<string, unknown> | undefined
  if (json === undefined) return []
  const raw = (source.shape === 'vscode' ? json['servers'] : json['mcpServers']) as Record<string, Record<string, unknown>> | undefined
  if (raw === undefined || typeof raw !== 'object') return []
  const out: FoundServer[] = []
  for (const [name, entry] of Object.entries(raw)) {
    if (entry === null || typeof entry !== 'object') continue
    // VS Code's mcp.json says `type: "stdio" | "http" | "sse"`; ours infers the transport from command or url.
    const { type: _type, inputs: _inputs, ...rest } = entry as Record<string, unknown>
    void _type
    void _inputs
    const parsed = mcpServersSchema.safeParse({ [name]: rest })
    const config = parsed.success ? parsed.data[name] : undefined
    if (config === undefined) continue
    const text = JSON.stringify(config)
    const unresolvable = [...new Set([...text.matchAll(/\$\{(input|command|config):[^}]+\}/g)].map((m) => m[0]))]
    const summary = 'command' in config ? [config.command, ...(config.args ?? [])].join(' ') : config.url
    out.push({ name, config, summary: summary.length > 140 ? `${summary.slice(0, 137)}...` : summary, unresolvable })
  }
  return out
}
