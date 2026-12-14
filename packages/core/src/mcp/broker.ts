/**
 * One running copy of each stdio MCP server, shared by every chat and codebase of a Fire Code window (Fire Code 0.142.0,
 * Fire Open Code 0.3.17; docs/fire-open-code.md "Lighter").
 *
 * Every chat's host used to start its own copy of every server: with two servers and three chats, six servers (an `npx`
 * server is two Node processes). The keeper (`platform/node/mcpBrokerPipe.ts`, started once by the window) starts a
 * server the first time any host asks for it and lets every host that asks for the same server share it. "The same" is
 * the exact program, arguments, folder and environment after secrets are filled in (`specKey`) - a server set up
 * differently for another codebase gets its own copy.
 *
 * MCP is one conversation per connection, so the keeper speaks it on each host's behalf:
 *  - `initialize` is sent to the server once; every later host gets the same answer. `notifications/initialized` once.
 *  - Request ids are renumbered on the way in and put back on the way out, so two hosts both sending id 1 never meet.
 *    A cancellation is renumbered the same way. Progress goes to the host whose request asked for it.
 *  - A host's request still running when that host goes is cancelled at the server.
 *  - `ping` and `roots/list` from the server are answered here (Light Code offers no roots); any other request from the
 *    server goes to the host that was last active. Other notifications (tools changed, logging) go to every host.
 *  - The server's stderr goes to every host, the last lines replayed to one that joins, so each MCP tab shows its log.
 * A server nobody uses is stopped after `idleMs`. A server that exits takes every host's connection with it, and each
 * host shows it stopped. Restart from one host restarts it for all, and the others reconnect at once.
 *
 * Nothing here decides what a call may do: every host still applies its own approvals, Never and deny rules before it
 * sends a call. The keeper only carries it.
 */
import { createHash } from 'node:crypto'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js'

/** A stdio server exactly as it is started: what makes two hosts' servers the same server. */
export interface StdioServerSpec {
  command: string
  args: string[]
  cwd?: string
  env: Record<string, string>
}

/** The spec's identity. A hash, so the keeper holds no table of secret values keyed by themselves. */
export function specKey(spec: StdioServerSpec): string {
  const env = Object.keys(spec.env)
    .sort()
    .map((name) => [name, spec.env[name]])
  return createHash('sha256').update(JSON.stringify([spec.command, spec.args, spec.cwd ?? '', env])).digest('hex')
}

/** What the keeper says to a host outside MCP (its own lines on the same connection). */
export type KeeperNotice = { lightcode: 'stderr'; line: string } | { lightcode: 'restarted' } | { lightcode: 'exited'; reason: string }

/** One host's connection, as the keeper sees it. */
export interface BrokerPeer {
  send(message: JSONRPCMessage | KeeperNotice): void
  close(): void
}

type Id = string | number

interface Entry {
  key: string
  transport: Transport
  peers: Set<BrokerPeer>
  /** The host that last sent something: where a request from the server goes. */
  lastPeer: BrokerPeer | undefined
  initResult: unknown
  initError: unknown
  /** Hosts waiting for the first `initialize`, with the id each used. */
  initWaiters: { peer: BrokerPeer; id: Id }[]
  initId: number | undefined
  initializedSent: boolean
  nextId: number
  /** Keeper id -> the host and its own id. */
  pending: Map<number, { peer: BrokerPeer; id: Id; progressToken?: Id }>
  /** Progress token -> the host that asked. */
  progress: Map<Id, BrokerPeer>
  /** Keeper id given to a host for a request from the server -> the server's own id. */
  serverRequests: Map<string, Id>
  nextServerRequest: number
  stderr: string[]
  idleTimer: ReturnType<typeof setTimeout> | undefined
  closing: boolean
}

const STDERR_REPLAY = 50

function isRequest(message: JSONRPCMessage): message is JSONRPCMessage & { id: Id; method: string; params?: Record<string, unknown> } {
  return 'method' in message && 'id' in message
}
function isNotification(message: JSONRPCMessage): message is JSONRPCMessage & { method: string; params?: Record<string, unknown> } {
  return 'method' in message && !('id' in message)
}
function isResponse(message: JSONRPCMessage): message is JSONRPCMessage & { id: Id } {
  return !('method' in message) && 'id' in message
}

export interface StartedServer {
  transport: Transport
  /** The server's stderr, line by line, when it has one. */
  onStderr?: (listener: (line: string) => void) => void
}

export class McpBroker {
  private readonly entries = new Map<string, Entry>()
  /** Servers being started, so two hosts asking at once share one start. */
  private readonly launching = new Map<string, Promise<Entry>>()

  constructor(
    /** Starts a server's process and returns its transport, not yet started (the keeper calls `start`). */
    private readonly startServer: (spec: StdioServerSpec) => StartedServer,
    private readonly idleMs = 10 * 60_000,
  ) {}

  /** How many servers are running, for tests and the keeper's own idle exit. */
  get running(): number {
    return this.entries.size
  }

  /**
   * A host joins a server, starting it if nobody has. With `restart`, a running copy is stopped first and the other
   * hosts are told to reconnect. Returns what the host's connection should do with each line it sends, and on close.
   */
  async attach(peer: BrokerPeer, spec: StdioServerSpec, restart = false): Promise<{ receive: (message: JSONRPCMessage) => void; detach: () => void }> {
    const key = specKey(spec)
    let entry = this.entries.get(key)
    if (entry !== undefined && restart) {
      this.stop(entry, { lightcode: 'restarted' })
      entry = undefined
    }
    if (entry === undefined) {
      let starting = this.launching.get(key)
      if (starting === undefined) {
        starting = this.launch(key, spec).finally(() => this.launching.delete(key))
        this.launching.set(key, starting)
      }
      entry = await starting
    }
    const joined = entry
    if (joined.idleTimer !== undefined) {
      clearTimeout(joined.idleTimer)
      joined.idleTimer = undefined
    }
    joined.peers.add(peer)
    for (const line of joined.stderr) peer.send({ lightcode: 'stderr', line })
    return {
      receive: (message) => this.fromPeer(joined, peer, message),
      detach: () => this.detach(joined, peer),
    }
  }

  /** Stops every server: the keeper is closing. */
  closeAll(): void {
    for (const entry of [...this.entries.values()]) this.stop(entry, { lightcode: 'exited', reason: 'Fire Code is closing.' })
  }

  private async launch(key: string, spec: StdioServerSpec): Promise<Entry> {
    const started = this.startServer(spec)
    const entry: Entry = {
      key,
      transport: started.transport,
      peers: new Set(),
      lastPeer: undefined,
      initResult: undefined,
      initError: undefined,
      initWaiters: [],
      initId: undefined,
      initializedSent: false,
      nextId: 1,
      pending: new Map(),
      progress: new Map(),
      serverRequests: new Map(),
      nextServerRequest: 1,
      stderr: [],
      idleTimer: undefined,
      closing: false,
    }
    this.entries.set(key, entry)
    started.onStderr?.((line) => {
      entry.stderr.push(line)
      if (entry.stderr.length > STDERR_REPLAY) entry.stderr.shift()
      for (const peer of entry.peers) peer.send({ lightcode: 'stderr', line })
    })
    entry.transport.onmessage = (message) => this.fromServer(entry, message)
    entry.transport.onclose = () => {
      if (entry.closing) return
      this.stop(entry, { lightcode: 'exited', reason: 'The server stopped.' })
    }
    entry.transport.onerror = (error) => {
      const line = `Server error: ${error.message}`
      for (const peer of entry.peers) peer.send({ lightcode: 'stderr', line })
    }
    try {
      await entry.transport.start()
    } catch (error) {
      this.entries.delete(key)
      throw error
    }
    return entry
  }

  private stop(entry: Entry, notice: KeeperNotice): void {
    if (entry.closing) return
    entry.closing = true
    if (entry.idleTimer !== undefined) clearTimeout(entry.idleTimer)
    if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key)
    for (const peer of entry.peers) {
      peer.send(notice)
      peer.close()
    }
    entry.peers.clear()
    void entry.transport.close().catch(() => undefined)
  }

  private detach(entry: Entry, peer: BrokerPeer): void {
    if (!entry.peers.delete(peer)) return
    if (entry.lastPeer === peer) entry.lastPeer = [...entry.peers].at(-1)
    // Its calls still running are of no use to anybody now.
    for (const [keeperId, owner] of [...entry.pending]) {
      if (owner.peer !== peer) continue
      entry.pending.delete(keeperId)
      if (owner.progressToken !== undefined) entry.progress.delete(owner.progressToken)
      this.toServer(entry, { jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: keeperId, reason: 'The chat that asked has gone.' } })
    }
    entry.initWaiters = entry.initWaiters.filter((waiter) => waiter.peer !== peer)
    if (entry.peers.size === 0 && !entry.closing) {
      entry.idleTimer = setTimeout(() => this.stop(entry, { lightcode: 'exited', reason: 'Not used.' }), this.idleMs)
      entry.idleTimer.unref?.()
    }
  }

  private toServer(entry: Entry, message: JSONRPCMessage): void {
    void entry.transport.send(message).catch((error: unknown) => {
      const line = `Could not reach the server: ${error instanceof Error ? error.message : String(error)}`
      for (const peer of entry.peers) peer.send({ lightcode: 'stderr', line })
    })
  }

  private fromPeer(entry: Entry, peer: BrokerPeer, message: JSONRPCMessage): void {
    if (entry.closing) return
    entry.lastPeer = peer
    if (isRequest(message)) {
      if (message.method === 'initialize') {
        if (entry.initResult !== undefined) {
          peer.send({ jsonrpc: '2.0', id: message.id, result: entry.initResult as Record<string, unknown> })
          return
        }
        if (entry.initError !== undefined) {
          peer.send({ jsonrpc: '2.0', id: message.id, error: entry.initError as { code: number; message: string } })
          return
        }
        entry.initWaiters.push({ peer, id: message.id })
        if (entry.initId === undefined) {
          entry.initId = entry.nextId++
          this.toServer(entry, { ...message, id: entry.initId })
        }
        return
      }
      const keeperId = entry.nextId++
      const meta = message.params?.['_meta'] as { progressToken?: Id } | undefined
      const progressToken = meta?.progressToken
      entry.pending.set(keeperId, { peer, id: message.id, ...(progressToken !== undefined ? { progressToken } : {}) })
      if (progressToken !== undefined) entry.progress.set(progressToken, peer)
      this.toServer(entry, { ...message, id: keeperId })
      return
    }
    if (isNotification(message)) {
      if (message.method === 'notifications/initialized') {
        if (entry.initializedSent) return
        entry.initializedSent = true
        this.toServer(entry, message)
        return
      }
      if (message.method === 'notifications/cancelled') {
        const requestId = message.params?.['requestId'] as Id | undefined
        for (const [keeperId, owner] of entry.pending) {
          if (owner.peer === peer && owner.id === requestId) {
            this.toServer(entry, { ...message, params: { ...message.params, requestId: keeperId } })
            return
          }
        }
        return
      }
      this.toServer(entry, message)
      return
    }
    if (isResponse(message)) {
      // A host answering a request the server made of it.
      const original = entry.serverRequests.get(String(message.id))
      if (original === undefined) return
      entry.serverRequests.delete(String(message.id))
      this.toServer(entry, { ...message, id: original })
    }
  }

  private fromServer(entry: Entry, message: JSONRPCMessage): void {
    if (isResponse(message)) {
      if (entry.initId !== undefined && message.id === entry.initId) {
        if ('result' in message) entry.initResult = message.result
        else if ('error' in message) entry.initError = message.error
        const waiters = entry.initWaiters
        entry.initWaiters = []
        for (const waiter of waiters) waiter.peer.send({ ...message, id: waiter.id })
        return
      }
      const owner = typeof message.id === 'number' ? entry.pending.get(message.id) : undefined
      if (owner === undefined) return
      entry.pending.delete(message.id as number)
      if (owner.progressToken !== undefined) entry.progress.delete(owner.progressToken)
      owner.peer.send({ ...message, id: owner.id })
      return
    }
    if (isRequest(message)) {
      if (message.method === 'ping') {
        this.toServer(entry, { jsonrpc: '2.0', id: message.id, result: {} })
        return
      }
      if (message.method === 'roots/list') {
        this.toServer(entry, { jsonrpc: '2.0', id: message.id, result: { roots: [] } })
        return
      }
      const peer = entry.lastPeer ?? [...entry.peers].at(-1)
      if (peer === undefined) {
        this.toServer(entry, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'No client is connected.' } })
        return
      }
      const keeperId = `k${String(entry.nextServerRequest++)}`
      entry.serverRequests.set(keeperId, message.id)
      peer.send({ ...message, id: keeperId })
      return
    }
    if (isNotification(message)) {
      if (message.method === 'notifications/progress') {
        const token = message.params?.['progressToken'] as Id | undefined
        const peer = token !== undefined ? entry.progress.get(token) : undefined
        peer?.send(message)
        return
      }
      for (const peer of entry.peers) peer.send(message)
    }
  }
}
