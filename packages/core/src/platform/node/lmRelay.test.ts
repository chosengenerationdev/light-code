import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { HostModelProvider, listHostModels, testHostModels, type HostLanguageModels } from '../../providers/hostModels.js'
import type { StreamChunk } from '../../providers/types.js'
import { createRelayDebugEvaluator, createRelayDebugReader, createRelayLanguageModels, NO_VSCODE_DEBUG, NO_VSCODE_WINDOW, startLmRelay } from './lmRelay.js'

/**
 * GitHub Copilot from Fire Code and the Node host, through a VS Code window. Driven over a real pipe:
 * every claim here is about two processes and a socket, which no fake of the socket would test.
 */

const fakeVsCode = (seen: unknown[] = []): HostLanguageModels => ({
  label: 'VS Code',
  async listModels() {
    return [
      { id: 'gpt-4.1', name: 'GPT-4.1', vendor: 'copilot', maxInputTokens: 111_000 },
      { id: 'claude-sonnet-4', name: 'Claude Sonnet 4', vendor: 'copilot', maxInputTokens: 80_000 },
      { id: 'local', name: 'A local model', vendor: 'ollama' },
    ]
  },
  async *chat(request) {
    seen.push(request)
    yield { type: 'text', text: 'Hello ' }
    yield { type: 'text', text: 'there' }
    if (request.tools !== undefined) yield { type: 'toolCall', toolCall: { id: 'c1', name: 'read_file', arguments: '{"path":"a.ts"}' } }
  },
})

const disposers: (() => void)[] = []
afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
})

function serve(models: HostLanguageModels): { dir: string; pipe: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
  const relay = startLmRelay(models, { dir })
  disposers.push(() => relay.dispose())
  return { dir, pipe: relay.pipe }
}

async function waitForFile(dir: string): Promise<void> {
  for (let i = 0; i < 100 && readdirSync(dir).length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 10))
}

describe('the Copilot relay', () => {
  it('lists VS Code models and streams a chat, tool calls included, over the pipe', async () => {
    const seen: unknown[] = []
    const { dir } = serve(fakeVsCode(seen))
    await waitForFile(dir)
    const relayed = createRelayLanguageModels({ dir })

    const listed = await listHostModels(relayed)
    expect(listed.ids).toEqual(['claude-sonnet-4', 'gpt-4.1', 'local'])
    expect(listed.windows).toEqual({ 'gpt-4.1': 111_000, 'claude-sonnet-4': 80_000 })

    const chunks: StreamChunk[] = []
    const provider = new HostModelProvider(relayed, 'gpt-4.1')
    for await (const chunk of provider.streamChat([{ role: 'user', content: 'hi' }], { tools: [{ name: 'read_file', description: 'Read', parameters: {} }] })) {
      chunks.push(chunk)
    }
    expect(chunks).toEqual([
      { type: 'text', text: 'Hello ' },
      { type: 'text', text: 'there' },
      { type: 'toolCall', toolCall: { id: 'c1', name: 'read_file', arguments: '{"path":"a.ts"}' } },
      { type: 'done' },
    ])
    expect(seen[0]).toMatchObject({ model: 'gpt-4.1', messages: [{ role: 'user', content: 'hi' }] })
  })

  it('answers nothing to a caller without the token', async () => {
    const { dir, pipe } = serve(fakeVsCode())
    await waitForFile(dir)
    const reply = await new Promise<string>((resolve) => {
      let text = ''
      const socket = connect(pipe, () => socket.write(`${JSON.stringify({ token: 'guess', op: 'list' })}\n`))
      socket.setEncoding('utf8')
      socket.on('data', (chunk: string) => (text += chunk))
      socket.on('close', () => resolve(text))
      socket.on('error', () => resolve(text))
    })
    expect(reply).toBe('')
  })

  it('records the pipe and token only in the user-private file, and removes it on close', async () => {
    const { dir } = serve(fakeVsCode())
    await waitForFile(dir)
    const [file] = readdirSync(dir)
    expect(JSON.parse(readFileSync(path.join(dir, file!), 'utf8'))).toMatchObject({ pipe: expect.any(String), token: expect.stringMatching(/^[0-9a-f]{64}$/) })
    disposers.pop()?.()
    expect(readdirSync(dir)).toEqual([])
  })

  it('says to open VS Code when no window is serving, and clears a dead window left behind', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    writeFileSync(path.join(dir, '99999.json'), JSON.stringify({ pipe: process.platform === 'win32' ? '\\\\.\\pipe\\light-code-lm-gone' : path.join(dir, 'gone.sock'), token: 'x', pid: 99999, startedAt: 0 }))
    const relayed = createRelayLanguageModels({ dir })
    expect(await listHostModels(relayed)).toMatchObject({ ids: [], warning: NO_VSCODE_WINDOW })
    expect(readdirSync(dir)).toEqual([])
  })

  it('carries an error from VS Code, such as consent being refused, as the chat error', async () => {
    const { dir } = serve({
      ...fakeVsCode(),
      // eslint-disable-next-line require-yield
      async *chat() {
        throw new Error('Light Code may not use GitHub Copilot: the permission was refused in VS Code.')
      },
    })
    await waitForFile(dir)
    const chunks: StreamChunk[] = []
    for await (const chunk of new HostModelProvider(createRelayLanguageModels({ dir }), 'gpt-4.1').streamChat([{ role: 'user', content: 'hi' }])) chunks.push(chunk)
    expect(chunks).toEqual([{ type: 'error', error: expect.stringContaining('permission was refused') }])
  })
})

describe('a Copilot profile where VS Code cannot be reached', () => {
  it('fails with a sentence saying where Copilot comes from, in chat and in Test Connection', async () => {
    const chunks: StreamChunk[] = []
    for await (const chunk of new HostModelProvider(undefined, 'gpt-4.1').streamChat([{ role: 'user', content: 'hi' }])) chunks.push(chunk)
    expect(chunks[0]).toMatchObject({ type: 'error', error: expect.stringContaining('through VS Code') })
    const test = await testHostModels(undefined, 'gpt-4.1')
    expect(test.ok).toBe(false)
  })

  it('Test Connection names a model VS Code does not offer', async () => {
    const test = await testHostModels(fakeVsCode(), 'gpt-9')
    expect(test.ok).toBe(false)
    expect(test.steps.at(-1)?.detail).toContain('not "gpt-9"')
    expect((await testHostModels(fakeVsCode(), 'gpt-4.1')).ok).toBe(true)
  })
})

describe('a VS Code debug session, from Fire Code', () => {
  const paused = {
    sessionName: 'Python: app.py',
    sessionType: 'python',
    stopped: { reason: 'breakpoint', frames: [{ name: 'total', source: 'invoice.py', line: 42, scopes: [] }] },
    recentOutput: ['starting'],
  }

  it('is served by a window with no language models at all, and read by the host', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const relay = startLmRelay(undefined, { dir, debug: async () => paused as never })
    disposers.push(() => relay.dispose())
    await waitForFile(dir)
    expect(await createRelayDebugReader({ dir, ideDir: dir })()).toMatchObject({ sessionName: 'Python: app.py', stopped: { reason: 'breakpoint' } })
  })

  it('asks every window, and prefers the one paused at a breakpoint', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const running = { sessionName: 'Node: server', sessionType: 'node', recentOutput: [] }
    for (const session of [running, paused, undefined]) {
      const relay = startLmRelay(undefined, { dir, debug: async () => session as never })
      disposers.push(() => relay.dispose())
    }
    // Three windows, three files.
    for (let i = 0; i < 100 && readdirSync(dir).length < 3; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    expect(readdirSync(dir)).toHaveLength(3)
    // The paused one wins over the merely running one, whichever window is newest.
    expect(await createRelayDebugReader({ dir, ideDir: dir })()).toMatchObject({ sessionName: 'Python: app.py' })
  })

  it('says to open VS Code when no window is serving', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    await expect(createRelayDebugReader({ dir, ideDir: dir })()).rejects.toThrow(NO_VSCODE_DEBUG)
  })

  it('answers "no session" from a window that is not debugging', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const relay = startLmRelay(fakeVsCode(), { dir, debug: async () => undefined })
    disposers.push(() => relay.dispose())
    await waitForFile(dir)
    expect(await createRelayDebugReader({ dir, ideDir: dir })()).toBeUndefined()
  })
})

// Asked for: "while debug sessions provide way to read dataframe data too or complex python objects".
describe('reading inside a paused program, from Fire Code', () => {
  const paused = { sessionName: 'Python: app.py', sessionType: 'python', stopped: { reason: 'breakpoint', frames: [] }, recentOutput: [] }
  const running = { sessionName: 'Node: server', sessionType: 'node', recentOutput: [] }

  it('passes what to open up to the window', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const asked: unknown[] = []
    const relay = startLmRelay(undefined, { dir, debug: async (request) => (asked.push(request), paused as never) })
    disposers.push(() => relay.dispose())
    await waitForFile(dir)
    await createRelayDebugReader({ dir, ideDir: dir })({ expand: 'df', frame: 1 })
    expect(asked).toContainEqual({ expand: 'df', frame: 1 })
  })

  it('evaluates in the paused window only - never twice', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const evaluated: string[] = []
    for (const [name, session] of [['running', running], ['paused', paused]] as const) {
      const relay = startLmRelay(undefined, {
        dir,
        debug: async () => session as never,
        evaluate: async (request) => (evaluated.push(`${name}: ${request.expression}`), { ok: true, result: '   a  b\n0  1  2', type: 'str' }),
      })
      disposers.push(() => relay.dispose())
    }
    for (let i = 0; i < 100 && readdirSync(dir).length < 2; i++) await new Promise((resolve) => setTimeout(resolve, 10))
    const answer = await createRelayDebugEvaluator({ dir, ideDir: dir })({ expression: 'df.head().to_string()' })
    expect(answer).toMatchObject({ ok: true, result: '   a  b\n0  1  2' })
    expect(evaluated).toEqual(['paused: df.head().to_string()'])
  })

  it('evaluates nothing when no window is paused', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const evaluated: string[] = []
    const relay = startLmRelay(undefined, { dir, debug: async () => running as never, evaluate: async (request) => (evaluated.push(request.expression), { ok: true }) })
    disposers.push(() => relay.dispose())
    await waitForFile(dir)
    expect(await createRelayDebugEvaluator({ dir, ideDir: dir })({ expression: 'x' })).toBeUndefined()
    expect(evaluated).toEqual([])
  })
})

// Asked for: Fire Code reading an IntelliJ or PyCharm debug session. The plugin's JVM serves a loopback port, not a pipe.
describe('a JetBrains debug session, from Fire Code', () => {
  function fakeIde(ideDir: string, token: string, answer: (request: Record<string, unknown>) => unknown): Promise<void> {
    return new Promise((resolve) => {
      const server = createServer((socket) => {
        socket.setEncoding('utf8')
        let buffered = ''
        socket.on('data', (chunk: string) => {
          buffered += chunk
          const newline = buffered.indexOf('\n')
          if (newline < 0) return
          const request = JSON.parse(buffered.slice(0, newline)) as Record<string, unknown>
          if (request['token'] !== token) return void socket.destroy()
          socket.end(`${JSON.stringify(answer(request))}\n`)
        })
      })
      disposers.push(() => server.close())
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        const port = typeof address === 'object' && address !== null ? address.port : 0
        writeFileSync(path.join(ideDir, 'pycharm.json'), JSON.stringify({ port, token, pid: 1, startedAt: Date.now() }))
        resolve()
      })
    })
  }

  it('is read from the port the IDE recorded, and preferred when it is the one paused', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const ideDir = mkdtempSync(path.join(os.tmpdir(), 'ide-debug-'))
    const relay = startLmRelay(undefined, { dir, debug: async () => ({ sessionName: 'Node: server', sessionType: 'node', recentOutput: [] }) })
    disposers.push(() => relay.dispose())
    await waitForFile(dir)
    const asked: unknown[] = []
    await fakeIde(ideDir, 'secret', (request) => {
      asked.push(request['request'])
      return { debug: { sessionName: 'PyCharm: app', sessionType: 'python', stopped: { reason: 'breakpoint', frames: [] }, recentOutput: [] } }
    })
    expect(await createRelayDebugReader({ dir, ideDir })({ expand: 'df' })).toMatchObject({ sessionName: 'PyCharm: app' })
    expect(asked).toContainEqual({ expand: 'df' })
  })

  it('evaluates in the paused IDE only', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    const ideDir = mkdtempSync(path.join(os.tmpdir(), 'ide-debug-'))
    await fakeIde(ideDir, 't', (request) =>
      request['op'] === 'debugEvaluate'
        ? { evaluation: { ok: true, result: String(request['expression']) } }
        : { debug: { sessionName: 'IntelliJ', sessionType: 'java', stopped: { reason: 'breakpoint', frames: [] }, recentOutput: [] } },
    )
    expect(await createRelayDebugEvaluator({ dir, ideDir })({ expression: 'list.size()' })).toEqual({ ok: true, result: 'list.size()' })
  })

  it('never offers an IDE a model request', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lm-relay-'))
    writeFileSync(path.join(dir, 'ide.json'), JSON.stringify({ port: 1, token: 'x', pid: 1, startedAt: Date.now() }))
    await expect(createRelayLanguageModels({ dir }).listModels()).rejects.toThrow(NO_VSCODE_WINDOW)
  })
})