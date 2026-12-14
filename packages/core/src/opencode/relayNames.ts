/**
 * Names the relay (`apps/host` `--opencode-mcp`, `dist/relay.cjs`) shares with the layer that starts it. Kept in a module
 * of their own so the relay's bundle can take them without the layer's imports (docs/fire-open-code.md, "Memory").
 */

/** The name our tool server has in OpenCode. Its tools appear as `firecode_<tool>`. */
export const OPENCODE_SERVER_NAME = 'firecode'
/** Environment the relay reads to reach the codebase's host (`apps/host` `--opencode-mcp`). */
export const TOOLS_URL_ENV = 'LIGHTCODE_TOOLS_URL'
export const TOOLS_TOKEN_ENV = 'LIGHTCODE_TOOLS_TOKEN'
/**
 * Where the chat's host answers OpenCode's MCP over HTTP (apps/host `opencodeMcpHttp.ts`): `firecode` at this path, each
 * of the codebase's MCP servers at `<path>/<name>`. The layer writes it into OpenCode's `remote` entries.
 */
export const OPENCODE_MCP_HTTP_PATH = '/api/opencode/mcp-http'

/**
 * The folder as OpenCode is given it: a Windows drive letter in capitals (Fire Code's Rust `opencode_folder` does the
 * same). OpenCode keys a project by the folder's text, so `d:\\x` from the host and `D:\\x` from OpenCode's own working
 * folder opened the project twice in one server - two of every MCP connection, file watcher and language server
 * (measured, Fire Open Code 0.3.16).
 */
export function openCodeFolder(folder: string): string {
  return /^[a-z]:/.test(folder) ? folder.charAt(0).toUpperCase() + folder.slice(1) : folder
}
