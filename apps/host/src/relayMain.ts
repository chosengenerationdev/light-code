/**
 * `dist/relay.cjs`: OpenCode's MCP relay on its own, so each relay process loads a small file rather than the whole
 * host (docs/fire-open-code.md, "Memory"). Same arguments as `light-code --opencode-mcp`, which still works.
 */
import { runOpenCodeRelay } from './opencodeRelay.js'

const args = process.argv.slice(2)
const at = args.indexOf('--mcp-server')
void runOpenCodeRelay(at >= 0 ? args[at + 1] : undefined)
