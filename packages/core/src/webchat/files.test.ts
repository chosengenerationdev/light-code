import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { PathDenylist } from '../fs/denylist.js'
import { startWebChatRelay, webChatRelayCall, type WebChatRelayServer } from '../platform/node/webChatRelay.js'
import type { ChatMessage } from '../providers/types.js'
import type { ToolExecutionContext } from '../tools/types.js'
import { webChatExchange } from './answers.js'
import type { WebChatFile } from './attach.js'
import { FileReader } from './describe.js'
import { filesForStep, prepareQuestion } from './files.js'
import type { ChatProvider } from '../providers/types.js'
import { createAskWebChatTool, type AskWebChatParams } from './tool.js'

/** Asked for: "Provide ways to attach files to web chat too". What is approved, and what then goes. The page: chromeReal.test.ts. */

const dirs: string[] = []
const servers: WebChatRelayServer[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.dispose()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function workspace(files: Record<string, string | Uint8Array>): ToolExecutionContext {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lc-webchat-files-'))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) writeFileSync(path.join(dir, name), content)
  return { workspaceRoot: dir, denylist: new PathDenylist() } as unknown as ToolExecutionContext
}

describe('files with a web chat question', () => {
  it('attaches a file whole, listing it in the approval, and sends what was approved', async () => {
    const context = workspace({ 'trades.csv': 'id,amount\n1,20\n' })
    const sent: { question: string; files?: WebChatFile[] }[] = []
    const tool = createAskWebChatTool({
      destination: async () => ({ backend: 'https://ai.example.internal/api' }),
      problem: async () => undefined,
      ask: async (question, options) => {
        sent.push({ question, ...(options.files !== undefined ? { files: options.files } : {}) })
        return { text: 'Seen.' }
      },
    })
    const params: AskWebChatParams = { question: 'Summarise it.', files: ['trades.csv'] }
    const preview = await tool.preview?.(params, context)
    expect(preview).toMatchObject({ kind: 'text' })
    const text = (preview as { text: string }).text
    expect(text).toContain('- trades.csv (15 bytes) from trades.csv')
    expect(text).toContain('Summarise it.')
    // Changed after the approval: the approved bytes go, not these.
    writeFileSync(path.join(context.workspaceRoot, 'trades.csv'), 'something else')
    expect((await tool.execute(params, context)).isError).toBeUndefined()
    expect(sent[0]?.question).toBe('Summarise it.')
    expect(new TextDecoder().decode(sent[0]?.files?.[0]?.bytes)).toBe('id,amount\n1,20\n')
    expect(sent[0]?.files?.[0]).toMatchObject({ name: 'trades.csv', mediaType: 'text/csv' })
  })

  it('puts what the page does not take into words: a document as its text, a picture described, once each', async () => {
    const context = workspace({ 'notes.txt': 'Ship on Friday.', 'chart.png': new Uint8Array([0x89, 0x50, 0]), 'data.bin': new Uint8Array([1, 0, 2]) })
    const seen: string[] = []
    const provider = {
      async *streamChat(messages: ChatMessage[]) {
        seen.push(String(messages[1]?.content))
        yield { type: 'text' as const, text: 'A bar chart: Q4 is lowest.' }
      },
    } as unknown as ChatProvider
    const reader = new FileReader(async () => ({ label: 'Local · vl', provider: () => provider }))
    const sent: { question: string; files: number }[] = []
    let refuse = 'Nothing was sent. The web chat has no way to attach.'
    const tool = createAskWebChatTool({
      destination: async () => ({ backend: 'https://ai.example.internal/api' }),
      problem: async () => undefined,
      words: (file, request, signal) => reader.read(file, request, signal),
      ask: async (question, options) => {
        sent.push({ question, files: options.files?.length ?? 0 })
        if (options.files !== undefined) throw new Error(refuse)
        return { text: 'Yes.' }
      },
    })
    const params: AskWebChatParams = { question: 'Are we late?', files: ['notes.txt', 'chart.png', 'data.bin'] }
    expect((await tool.preview?.(params, context) as { text: string }).text).toContain('it goes in words instead')
    const result = await tool.execute(params, context)
    expect(result.isError).toBeUndefined()
    expect(result.content).toContain('chart.png was sent as a description (described by Local · vl)')
    expect(sent.map((entry) => entry.files)).toEqual([3, 0])
    expect(sent[1]!.question).toContain('Ship on Friday.')
    expect(sent[1]!.question).toContain('Q4 is lowest.')
    expect(sent[1]!.question).toContain('data.bin: it holds no text')
    expect(seen[0]).toContain('Are we late?')
    await tool.execute(params, context)
    expect(seen).toHaveLength(1)
    // Asked for as text from the start: the picture is described after the approval.
    const asText = await tool.execute({ ...params, files: ['chart.png'], filesAs: 'text' }, context)
    expect(asText.isError).toBeUndefined()
    expect(sent.at(-1)!.question).toContain('Q4 is lowest.')
    // Once the question may have gone, it is never asked again; and nothing to say in words means nothing is sent.
    refuse = 'The page went away.'
    sent.length = 0
    expect((await tool.execute(params, context)).isError).toBe(true)
    refuse = 'Nothing was sent.'
    expect((await tool.execute({ question: 'q', files: ['data.bin'] }, context)).content).toContain('could not be sent in words either')
    expect(sent).toHaveLength(2)
    const blind = await new FileReader(async () => undefined).read({ name: 'a.png', mediaType: 'image/png', bytes: new Uint8Array([1]) }, '')
    expect(blind).toMatchObject({ problem: expect.stringContaining('Vision model') as string })
  })

  it('writes the text into the question instead, in a fence the file cannot close', async () => {
    const context = workspace({ 'notes.md': 'Before\n```js\nx\n```\nAfter\n' })
    const prepared = await prepareQuestion({ question: 'Review.', files: ['notes.md'], filesAs: 'text' }, context)
    expect(prepared.files).toEqual([])
    expect(prepared.question).toBe('Review.\n\nFile: notes.md\n````\nBefore\n```js\nx\n```\nAfter\n````')
  })

  it('sends nothing when a file cannot go: missing, empty, a folder, or with no text', async () => {
    const context = workspace({ 'empty.txt': '', 'raw.bin': new Uint8Array([1, 0, 2, 0]) })
    await expect(prepareQuestion({ question: 'q', files: ['nope.txt'] }, context)).rejects.toThrow('nope.txt was not found')
    await expect(prepareQuestion({ question: 'q', files: ['empty.txt'] }, context)).rejects.toThrow('empty')
    await expect(prepareQuestion({ question: 'q', files: ['.'] }, context)).rejects.toThrow('folder')
    await expect(prepareQuestion({ question: 'q', files: ['raw.bin'], filesAs: 'text' }, context)).rejects.toThrow('no text')
    await expect(prepareQuestion({ question: 'q', files: ['../outside.txt'] }, context)).rejects.toThrow()
  })

  it("carries files whole through another chat's session", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'lc-webchat-files-relay-'))
    dirs.push(dir)
    const bytes = Uint8Array.from({ length: 6_000_000 }, (_, i) => (i * 31) % 256)
    let got: WebChatFile[] | undefined
    servers.push(startWebChatRelay(async (question, _signal, options) => { got = options.files; return `Got ${question}` }, { dir }))
    for (let i = 0; i < 100 && readdirSync(dir).length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 20))
    const answer = await webChatRelayCall({ op: 'ask', question: 'it', files: [{ name: 'chart.png', mediaType: 'image/png', bytes }] }, { dir })
    expect(answer.text).toBe('Got it')
    expect(got?.[0]).toMatchObject({ name: 'chart.png', mediaType: 'image/png' })
    expect(Buffer.from(got![0]!.bytes).equals(Buffer.from(bytes))).toBe(true)
    // Without files it is the request an older chat knows.
    await webChatRelayCall({ op: 'ask', question: 'plain' }, { dir })
    expect(got).toBeUndefined()
  })

  it('names the files beside the question in the chat', () => {
    expect(webChatExchange('ask_web_chat', { question: 'q', files: ['docs\\a.pdf', 'src/b.ts'] }, undefined)).toEqual({ question: 'q', files: ['a.pdf', 'b.ts'] })
  })
})

// Asked for: "Can you make it possible to accept image as attachment in web chat? It should accept any attachment".
describe('what goes with a step when the web chat drives the chat', () => {
  const picture = { mediaType: 'image/jpeg', data: Buffer.from('jpg').toString('base64') }
  const call = (name: string): ChatMessage => ({ role: 'assistant', content: '', toolCalls: [{ id: name, name, arguments: '{}' }] })
  const result = (id: string): ChatMessage => ({ role: 'tool', toolCallId: id, content: 'ok' })

  it('sends the pictures and dropped files of the work in hand, at every step of it', async () => {
    const drops = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-drops-'))
    try {
      const zip = path.join(drops, 'data.zip')
      await fs.writeFile(zip, Buffer.from([0x50, 0x4b, 0]))
      const outside = path.join(path.dirname(drops), 'secret.txt')
      const messages: ChatMessage[] = [
        { role: 'system', content: 's' },
        { role: 'user', content: 'An earlier matter.', images: [picture] },
        call('attempt_completion'),
        result('attempt_completion'),
        { role: 'user', content: `Look.\n(saved at ${zip})\nzip\n(saved at ${outside})`, images: [picture, picture] },
        call('read_file'),
        result('read_file'),
        { role: 'user', content: '[Images returned by look]', images: [picture] },
        { role: 'user', content: 'And hurry.' },
      ]
      const { files, left } = await filesForStep(messages, drops, [zip, path.join(drops, 'gone.pdf')])
      expect(files.map((file) => file.name).sort()).toEqual(['data.zip', 'picture (2).jpg', 'picture (3).jpg', 'picture.jpg'])
      expect(files.find((file) => file.name === 'data.zip')?.mediaType).toMatch(/zip|octet-stream/)
      expect(left).toEqual(['gone.pdf (no longer there)'])
      // The next request starts without them.
      expect((await filesForStep([...messages, { role: 'assistant', content: 'Done.' }, { role: 'user', content: 'Next.' }], drops, [])).files).toEqual([])
    } finally {
      await fs.rm(drops, { recursive: true, force: true })
    }
  })

  it('keeps the newest ten', async () => {
    const { files, left } = await filesForStep([{ role: 'user', content: '', images: Array.from({ length: 12 }, () => picture) }], os.tmpdir(), [])
    expect(files).toHaveLength(10)
    expect(left).toHaveLength(2)
  })
})
