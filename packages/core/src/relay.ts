/**
 * What OpenCode's MCP relay needs, and nothing else (`@light-code/core/relay`). The relay runs once per MCP server per
 * chat, so it is built as its own small bundle (`apps/host` `dist/relay.cjs`) rather than loading the whole host: measured,
 * each relay held about 97 MB when it was the host bundle. Do not add anything here that pulls in the bridge.
 */
export { OPENCODE_MCP_HTTP_PATH, OPENCODE_SERVER_NAME, openCodeFolder, TOOLS_TOKEN_ENV, TOOLS_URL_ENV } from './opencode/relayNames.js'
export { openCodeToolName, toolNameFromOpenCode } from './opencode/surface.js'
export { FetchHttpClient } from './platform/http.js'
export { MCP_BROKER_TOKEN_ENV, serveMcpBroker } from './platform/node/mcpBrokerPipe.js'
export type { HttpClient } from './platform/http.js'
