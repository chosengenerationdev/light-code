/**
 * The MCP server keeper's pipe (`mcp/broker.ts`): the keeper serves it, each chat's host connects to it.
 *
 * A named pipe on this machine, one JSON message per line. The first line from a host is its hello: the token the window
 * gave both sides (environment only, never a command line or a file), the server as it is started, and whether this is a
 * restart. Nothing else is read before the token matches, compared in constant time - another Windows user can see a
 * pipe's name, never the token. After that the connection carries MCP both ways, plus the keeper's own lines
 * (`KeeperNotice`). Loopback only by construction: a pipe is not a network socket, so invariant 2 is untouched.
 */
import net from 'node:net'
import { timingSafeEqual } from 'node:crypto'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'
import { McpBroker, type BrokerPeer, type KeeperNotice, type StartedServer, type StdioServerSpec } from '../../mcp/broker.js'

/** Environment naming the window's keeper for a host: the pipe, and the token every hello must carry. */
export const MCP_BROKER_PIPE_ENV = 'LIGHT_CODE_MCP_BROKER'
export const MCP_BROKER_TOKEN_ENV = 'LIGHT_CODE_MCP_BROKER_TOKEN'

interface Hello {
  token: string
  spec: StdioServerSpec
  restart?: boolean
}

/** Splits a stream into lines, calling `onLine` for each complete one. */
function lineReader(onLine: (line: string) => void): (chunk: Buffer | string) => void {
  let buffered = ''
  return (chunk) => {
    buffered += chunk.toString()
    let index = buffered.indexOf('\n')
    while (index >= 0) {
      const line = buffered.slice(0, index).replace(/\r$/, '')
      buffered = buffered.slice(index + 1)
      if (line.trim().length > 0) onLine(line)
      index = buffered.indexOf('\n')
    }
  }
}

function sameToken(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && b.length > 0 && timingSafeEqual(a, b)
}

/** Starts a server's process the way every host does (`mcp/client.ts`): the SDK's stdio transport, stderr drained. */
export function startStdioServer(spec: StdioServerSpec): StartedServer {
  const transport = new StdioClientTransport({
    command: spec.command,
    ...(spec.args.length > 0 ? { args: spec.args } : {}),
    ...(spec.cwd !== undefined ? { cwd: spec.cwd } : {}),
    env: spec.env,
    stderr: 'pipe',
  })
  return {
    transport,
    onStderr: (listener) => {
      transport.stderr?.on('data', lineReader(listener))
    },
  }
}

export interface RunningKeeper {
  broker: McpBroker
  close(): Promise<void>
}

/** Serves the keeper on `pipe` until closed. */
export async function serveMcpBroker(options: { pipe: string; token: string; idleMs?: number; startServer?: (spec: StdioServerSpec) => StartedServer }): Promise<RunningKeeper> {
  const broker = new McpBroker(options.startServer ?? startStdioServer, options.idleMs)
  const sockets = new Set<net.Socket>()
  const server = net.createServer((socket) => {
    sockets.add(socket)
    socket.setEncoding('utf8')
    let link: { receive: (message: JSONRPCMessage) => void; detach: () => void } | undefined
    let greeted = false
    const pending: JSONRPCMessage[] = []
    const peer: BrokerPeer = {
      send: (message) => {
        if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`)
      },
      close: () => socket.end(),
    }
    socket.on(
      'data',
      lineReader((line) => {
        let message: unknown
        try {
          message = JSON.parse(line)
        } catch {
          socket.destroy()
          return
        }
        if (!greeted) {
          greeted = true
          const hello = message as Partial<Hello>
          if (!sameToken(hello.token, options.token) || typeof hello.spec?.command !== 'string') {
            socket.end(`${JSON.stringify({ lightcode: 'refused', reason: 'Not authenticated.' })}\n`)
            return
          }
          const spec: StdioServerSpec = {
            command: hello.spec.command,
            args: Array.isArray(hello.spec.args) ? hello.spec.args.map(String) : [],
            ...(typeof hello.spec.cwd === 'string' ? { cwd: hello.spec.cwd } : {}),
            env: typeof hello.spec.env === 'object' && hello.spec.env !== null ? Object.fromEntries(Object.entries(hello.spec.env).map(([k, v]) => [k, String(v)])) : {},
          }
          broker.attach(peer, spec, hello.restart === true).then(
            (attached) => {
              if (socket.destroyed) {
                attached.detach()
                return
              }
              link = attached
              socket.write(`${JSON.stringify({ lightcode: 'attached' })}\n`)
              for (const queued of pending.splice(0)) attached.receive(queued)
            },
            (error: unknown) => {
              socket.end(`${JSON.stringify({ lightcode: 'refused', reason: `Could not start the server: ${error instanceof Error ? error.message : String(error)}` })}\n`)
            },
          )
          return
        }
        if (link === undefined) pending.push(message as JSONRPCMessage)
        else link.receive(message as JSONRPCMessage)
      }),
    )
    socket.on('close', () => {
      sockets.delete(socket)
      link?.detach()
    })
    socket.on('error', () => undefined)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.pipe, () => {
      server.off('error', reject)
      resolve()
    })
  })
  return {
    broker,
    close: async () => {
      broker.closeAll()
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}

/**
 * A host's connection to one server through the keeper: an ordinary MCP transport, so `McpConnection` and the SDK's
 * Client need nothing else. The keeper's own lines become `onStderrLine` and `closeReason`.
 */
export class BrokerClientTransport implements Transport {
  onclose?: () => void
  onerror?: (error: Error) => void
  onmessage?: (message: JSONRPCMessage) => void
  /** The server's stderr, as the keeper forwards it. */
  onStderrLine?: (line: string) => void
  /** Why the keeper ended the connection: `restarted` (reconnect at once) or the server's exit. */
  closeReason: string | undefined = undefined
  private socket: net.Socket | undefined

  constructor(private readonly options: { pipe: string; token: string; spec: StdioServerSpec; restart?: boolean; connectTimeoutMs?: number }) {}

  async start(): Promise<void> {
    const socket = net.connect(this.options.pipe)
    this.socket = socket
    socket.setEncoding('utf8')
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error('The MCP server keeper did not answer.'))
      }, this.options.connectTimeoutMs ?? 120_000)
      let attached = false
      socket.on(
        'data',
        lineReader((line) => {
          let message: (JSONRPCMessage & Partial<{ lightcode: string }>) | KeeperNotice | { lightcode: 'attached' } | { lightcode: 'refused'; reason: string }
          try {
            message = JSON.parse(line)
          } catch {
            return
          }
          if ('lightcode' in message && typeof message.lightcode === 'string') {
            switch (message.lightcode) {
              case 'attached':
                attached = true
                clearTimeout(timer)
                resolve()
                return
              case 'refused':
                clearTimeout(timer)
                this.closeReason = (message as { reason: string }).reason
                reject(new Error((message as { reason: string }).reason))
                return
              case 'stderr':
                this.onStderrLine?.((message as { line: string }).line)
                return
              case 'restarted':
                this.closeReason = 'restarted'
                return
              case 'exited':
                this.closeReason = (message as { reason: string }).reason
                return
            }
            return
          }
          this.onmessage?.(message as JSONRPCMessage)
        }),
      )
      socket.once('error', (error) => {
        if (!attached) {
          clearTimeout(timer)
          reject(error)
        } else this.onerror?.(error)
      })
      socket.on('close', () => {
        clearTimeout(timer)
        if (!attached) reject(new Error(this.closeReason ?? 'The MCP server keeper closed the connection.'))
        this.onclose?.()
      })
      socket.write(`${JSON.stringify({ token: this.options.token, spec: this.options.spec, restart: this.options.restart === true })}\n`)
    })
  }

  async send(message: JSONRPCMessage): Promise<void> {
    const socket = this.socket
    if (socket === undefined || socket.destroyed) throw new Error('Not connected to the MCP server keeper.')
    socket.write(`${JSON.stringify(message)}\n`)
  }

  async close(): Promise<void> {
    this.socket?.end()
  }
}
