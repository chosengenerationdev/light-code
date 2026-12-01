import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { inflateSync } from 'node:zlib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PathDenylist } from '../fs/denylist.js'
import type { ChatMessage, ChatProvider, StreamChunk } from '../providers/types.js'
import type { ToolExecutionContext } from '../tools/types.js'
import {
  askVision,
  checkImageAnswer,
  createLookAtImageTool,
  readCheck,
  saveImages,
  savedImagesNote,
  solidColourPng,
  testVisionModel,
  worthChecking,
  type VisionModel,
} from './vision.js'

/** A vision model that answers from a script and records what it was sent. */
function fakeVision(answer: (messages: ChatMessage[]) => string | StreamChunk[]): VisionModel & { sent: ChatMessage[][] } {
  const sent: ChatMessage[][] = []
  return {
    label: 'Qwen · qwen3.8-vl',
    sent,
    provider: (): ChatProvider => ({
      async *streamChat(messages) {
        sent.push(messages)
        const reply = answer(messages)
        if (typeof reply === 'string') {
          yield { type: 'text', text: reply.slice(0, 5) } as StreamChunk
          yield { type: 'text', text: reply.slice(5) } as StreamChunk
        } else {
          for (const chunk of reply) yield chunk
        }
      },
    }),
  }
}

const PIXEL = { mediaType: 'image/png', data: solidColourPng([200, 0, 0], 2).toString('base64') }

describe('askVision', () => {
  it('sends the image with the question and joins the streamed answer', async () => {
    const model = fakeVision(() => 'The error reads E1042.')
    const answer = await askVision(model, [PIXEL], 'What does the error say?')
    expect(answer).toMatchObject({ ok: true, text: 'The error reads E1042.' })
    const user = model.sent[0]?.find((m) => m.role === 'user')
    expect(user).toMatchObject({ content: 'What does the error say?', images: [PIXEL] })
    expect(model.sent[0]?.[0]?.role).toBe('system')
  })

  it('reports a provider error and an empty answer, never throws', async () => {
    expect(await askVision(fakeVision(() => [{ type: 'error', error: 'HTTP 404' } as StreamChunk]), [PIXEL], 'q')).toMatchObject({ ok: false, error: 'HTTP 404' })
    expect((await askVision(fakeVision(() => '   '), [PIXEL], 'q')).ok).toBe(false)
  })

  it('drops a thinking block a server left in the text', async () => {
    expect((await askVision(fakeVision(() => '<think>hmm, red?</think>Red.'), [PIXEL], 'q')).text).toBe('Red.')
  })
})

describe('the test picture', () => {
  it('is a valid PNG of one colour', () => {
    const png = solidColourPng([30, 70, 220], 4)
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const idatAt = png.indexOf('IDAT')
    const length = png.readUInt32BE(idatAt - 4)
    const raw = inflateSync(png.subarray(idatAt + 4, idatAt + 4 + length))
    expect(raw.length).toBe(4 * (1 + 4 * 3))
    expect([...raw.subarray(1, 4)]).toEqual([30, 70, 220])
  })

  it('says whether the model named the colour drawn', async () => {
    expect((await testVisionModel(fakeVision(() => 'Blue'), 2)).sawIt).toBe(true)
    expect((await testVisionModel(fakeVision(() => 'I cannot see images.'), 2)).sawIt).toBe(false)
  })
})

describe('saving images for the vision model', () => {
  let dir: string
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-vision-'))
  })
  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('writes each image under a new name and never replaces one', async () => {
    const first = await saveImages(dir, [PIXEL, { mediaType: 'image/jpeg', data: PIXEL.data }], 'attached')
    const second = await saveImages(dir, [PIXEL], 'attached')
    expect(first.map((p) => path.basename(p))).toEqual(['attached-1.png', 'attached-2.jpg'])
    expect(path.basename(second[0] ?? '')).toBe('attached-1-2.png')
    expect(await fs.readFile(first[0] ?? '')).toEqual(Buffer.from(PIXEL.data, 'base64'))
  })

  it('tells the chat model where they are and how to ask', () => {
    const note = savedImagesNote(['C:/x/a.png'], 'user', 'Qwen')
    expect(note).toContain('The user attached 1 image(s)')
    expect(note).toContain('C:/x/a.png')
    expect(note).toContain('look_at_image')
    expect(savedImagesNote(['b.png'], 'confluence_read_page', 'Qwen')).toContain('confluence_read_page returned')
  })
})

describe('look_at_image', () => {
  let dir: string
  let context: ToolExecutionContext
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-look-'))
    await fs.writeFile(path.join(dir, 'shot.png'), solidColourPng([0, 200, 0], 2))
    await fs.writeFile(path.join(dir, 'notes.txt'), 'hello')
    context = { workspaceRoot: dir, denylist: new PathDenylist(), readFiles: new Set() } as unknown as ToolExecutionContext
  })
  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  it('asks the vision model about the file and returns its words', async () => {
    const model = fakeVision(() => 'A green square.')
    const records: unknown[] = []
    const tool = createLookAtImageTool({ vision: async () => model, onAnswer: (r) => records.push(r) })
    expect(tool.group).toBe('read')
    const result = await tool.execute({ path: 'shot.png', question: 'What is it?' }, context)
    expect(result.isError).toBeUndefined()
    expect(result.content).toContain('A green square.')
    expect(result.content).toContain('Qwen')
    const sent = model.sent[0]?.find((m) => m.role === 'user')
    expect(sent?.role === 'user' && sent.images?.[0]?.mediaType).toBe('image/png')
    expect(records).toHaveLength(1)
  })

  it('refuses a file that is not an image, a path outside the workspace, and no vision model', async () => {
    const tool = createLookAtImageTool({ vision: async () => fakeVision(() => 'x') })
    expect((await tool.execute({ path: 'notes.txt', question: 'q' }, context)).isError).toBe(true)
    expect((await tool.execute({ path: path.join(os.tmpdir(), '..', 'elsewhere.png'), question: 'q' }, context)).isError).toBe(true)
    const none = createLookAtImageTool({ vision: async () => undefined })
    expect((await none.execute({ path: 'shot.png', question: 'q' }, context)).content).toContain('No vision model')
  })
})

describe("the Anti Hallucinator's check", () => {
  it('reads CORRECT and WRONG with the wrong details', () => {
    expect(readCheck('CORRECT')).toEqual({ correct: true })
    expect(readCheck('**CORRECT**\nall fine')).toEqual({ correct: true })
    expect(readCheck('WRONG\n- the code is E1024, not E1042')).toEqual({ correct: false, problems: '- the code is E1024, not E1042' })
    expect(readCheck('WRONG: the total is 40')).toEqual({ correct: false, problems: 'the total is 40' })
    expect(readCheck('It looks about right.')).toEqual({})
  })

  it('sends the picture with the question and the answer to check', async () => {
    const model = fakeVision(() => 'WRONG\nThe box says E1024.')
    const check = await checkImageAnswer(model, PIXEL, 'Transcribe the error', 'E1042')
    expect(check).toEqual({ ok: true, correct: false, problems: 'The box says E1024.' })
    const user = model.sent[0]?.find((m) => m.role === 'user')
    expect(user?.content).toContain('Transcribe the error')
    expect(user?.content).toContain('E1042')
    expect(user?.role === 'user' && user.images).toEqual([PIXEL])
  })

  it('checks readings with text or numbers, not a passing description', () => {
    expect(worthChecking('Transcribe the error', 'Connection refused on port 8080')).toBe(true)
    expect(worthChecking('What is in the picture?', 'A cat sitting on a sofa near a window.')).toBe(false)
    expect(worthChecking('q', 'ok')).toBe(false)
  })
})
