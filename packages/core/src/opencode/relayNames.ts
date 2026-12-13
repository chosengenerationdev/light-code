/**
 * Names the relay (`apps/host` `--opencode-mcp`, `dist/relay.cjs`) shares with the layer that starts it. Kept in a module
 * of their own so the relay's bundle can take them without the layer's imports (docs/fire-open-code.md, "Memory").
 */

/** The name our tool server has in OpenCode. Its tools appear as `firecode_<tool>`. */
export const OPENCODE_SERVER_NAME = 'firecode'
/** Environment the relay reads to reach the codebase's host (`apps/host` `--opencode-mcp`). */
export const TOOLS_URL_ENV = 'LIGHTCODE_TOOLS_URL'
export const TOOLS_TOKEN_ENV = 'LIGHTCODE_TOOLS_TOKEN'
