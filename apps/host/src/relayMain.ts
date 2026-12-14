/**
 * `dist/relay.cjs`: OpenCode's MCP relay on its own, so each relay process loads a small file rather than the whole
 * host (docs/fire-open-code.md, "Memory"). Same arguments as `light-code --opencode-mcp`, which still works.
 *
 * `--mcp-keeper <pipe>`: the window's MCP server keeper (core `mcp/broker.ts`), one per Fire Code window, sharing each
 * stdio MCP server between every chat and codebase. The token is read from the environment, never the command line.
 */
import { MCP_BROKER_TOKEN_ENV, serveMcpBroker } from '@light-code/core/relay'
import { runOpenCodeRelay } from './opencodeRelay.js'

const args = process.argv.slice(2)
const keeper = args.indexOf('--mcp-keeper')
if (keeper >= 0) {
  const pipe = args[keeper + 1] ?? ''
  const token = process.env[MCP_BROKER_TOKEN_ENV] ?? ''
  delete process.env[MCP_BROKER_TOKEN_ENV]
  if (pipe.length === 0 || token.length < 16) {
    process.stderr.write(`relay --mcp-keeper: a pipe name and ${MCP_BROKER_TOKEN_ENV} (16+ characters) are needed. Fire Code starts this itself.\n`)
    process.exit(2)
  }
  serveMcpBroker({ pipe, token }).then(
    () => process.stdout.write('keeper ready\n'),
    (error: unknown) => {
      process.stderr.write(`The MCP server keeper could not start on ${pipe}: ${error instanceof Error ? error.message : String(error)}\n`)
      process.exit(1)
    },
  )
} else {
  const at = args.indexOf('--mcp-server')
  void runOpenCodeRelay(at >= 0 ? args[at + 1] : undefined)
}
