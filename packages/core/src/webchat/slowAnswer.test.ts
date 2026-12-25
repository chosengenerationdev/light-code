import vm from 'node:vm'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { codeBlocks, WebChatAnswers, webChatExchange } from './answers.js'
import { afterQuestion, askThroughWindow, askWebChat, readWebChatAnswer, WebChatNotDelivered, WebChatStillAnswering, type ChromeAccess, type WebChatProgress } from './chrome.js'
import type { WebChatSetup } from './setup.js'
import { createAskWebChatTool, createSaveWebChatAnswerTool } from './tool.js'

/**
 * Reported: "where model is a high thinking model, it takes time to respond, but local agent is giving up so soon ... when
 * I tell it that web chat already responded, it is not able read the response later". The whole answer was waited for
 * inside one browser call, cut off after 60 seconds - and the question was then sent a second time.
 *
 * A stand-in Chrome running the real page scripts in a sandbox, against a backend that answers in its own time.
 */

const ORIGIN = 'https://ai-chat.example.internal'
const setup: WebChatSetup = {
  version: 1,
  pageUrl: `${ORIGIN}/chat`,
  request: { path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' }, fromPage: [], body: '{"q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
  response: { kind: 'sse', path: ['delta'], mode: 'delta' },
  capturedAt: '2026-12-25T00:00:00Z',
}
const event = (delta: string): string => `data: ${JSON.stringify({ delta })}\n\n`
const quick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 2))

/** One backend request: the test writes the reply and ends it when it likes. */
interface Asked {
  body: string
  write(text: string): void
  end(): void
}

function chromeWith(options: { status?: number; beforeReply?: () => Promise<void> } = {}): { chrome: ChromeAccess; asked: Asked[]; reload(): void; longestCall(): number } {
  const asked: Asked[] = []
  let longest = 0
  const fresh = (): vm.Context => {
    class XMLHttpRequest {
      open(): void {}
      send(): void {}
      setRequestHeader(): void {}
    }
    class WebSocket {
      send(): void {}
    }
    const fetch = async (_url: string, init: { body: string }): Promise<Response> => {
      let controller!: ReadableStreamDefaultController<Uint8Array>
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) })
      asked.push({ body: init.body, write: (text) => controller.enqueue(new TextEncoder().encode(text)), end: () => controller.close() })
      await options.beforeReply?.()
      return new Response(body, { status: options.status ?? 200, headers: { 'content-type': 'text/event-stream' } })
    }
    const sandbox: Record<string, unknown> = { location: { origin: ORIGIN, href: `${ORIGIN}/chat` }, URL, Headers, Request, TextDecoder, XMLHttpRequest, WebSocket, Date, setTimeout, fetch }
    sandbox['window'] = sandbox
    return vm.createContext(sandbox)
  }
  let page = fresh()
  const chrome: ChromeAccess = {
    server: 'chrome-webchat',
    schema: (tool) => (tool === 'evaluate_script' ? { properties: { function: {}, pageId: {} } } : {}),
    call: async (tool, args) => {
      if (tool !== 'evaluate_script') return { text: `## Pages\n1: Chat (${ORIGIN}/chat) [selected]`, isError: false }
      const started = Date.now()
      const value = await (vm.runInContext(`(${String(args['function'])})`, page) as () => Promise<unknown>)()
      longest = Math.max(longest, Date.now() - started)
      return { text: '```json\n' + JSON.stringify(value) + '\n```', isError: false }
    },
  }
  return { chrome, asked, reload: () => (page = fresh()), longestCall: () => longest }
}

const until = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 500 && !check(); i += 1) await quick()
  expect(check()).toBe(true)
}

afterEach(() => vi.useRealTimers())

describe('a web chat that thinks for a long time', () => {
  it('waits for the answer in short looks, showing it as it is written, and asks once', async () => {
    const { chrome, asked, longestCall } = chromeWith()
    const seen: WebChatProgress[] = []
    const answer = askWebChat(chrome, setup, 'Think hard.', { sleep: quick, onProgress: (progress) => seen.push(progress) })
    await until(() => seen.length > 3)
    expect(seen.at(-1)?.phase).toBe('thinking')
    asked[0]!.write(event('The answer '))
    await until(() => seen.at(-1)?.text === 'The answer ')
    expect(seen.at(-1)?.phase).toBe('answering')
    asked[0]!.write(event('is 42.'))
    asked[0]!.end()
    expect(await answer).toBe('The answer is 42.')
    expect(asked).toHaveLength(1)
    // No single browser call lasts as long as the answer: that is what the 60-second cut-off used to end.
    expect(longestCall()).toBeLessThan(1000)
  })

  it('carries a long answer over whole, characters of more than one byte split across parts included', async () => {
    const { chrome, asked } = chromeWith()
    const long = 'é'.repeat(300_000)
    const answer = askWebChat(chrome, { ...setup, response: { kind: 'text' } }, 'Write a lot.', { sleep: quick })
    await until(() => asked.length === 1)
    asked[0]!.write(long)
    asked[0]!.end()
    expect((await answer) === long).toBe(true)
  })

  it('when the wait runs out, the answer can still be read later - without asking again', async () => {
    const { chrome, asked } = chromeWith()
    const gaveUp = await askWebChat(chrome, setup, 'Think hard.', { sleep: quick, waitMs: 0, jobId: 'job1' }).catch((error: unknown) => error)
    expect(gaveUp).toBeInstanceOf(WebChatStillAnswering)
    asked[0]!.write(event('Finished at last.'))
    asked[0]!.end()
    expect(await readWebChatAnswer(chrome, setup, { question: 'Think hard.', jobId: 'job1' }, { sleep: quick })).toEqual({ answer: 'Finished at last.', from: 'reply' })
    expect(asked).toHaveLength(1)
  })

  it('goes on to the chat window only when the request was turned away at once, never after a slow failure', async () => {
    const refused = await askWebChat(chromeWithRefusal(0).chrome, setup, 'q', { sleep: quick }).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(WebChatNotDelivered)
    const slow = await askWebChat(chromeWithRefusal(60_000).chrome, setup, 'q', { sleep: quick }).catch((error: unknown) => error)
    expect(slow).toBeInstanceOf(Error)
    expect(slow).not.toBeInstanceOf(WebChatNotDelivered)
    expect(String(slow)).toContain('HTTP 504')
  })

  /** A gateway answering 504 after this long, on a clock the page shares. */
  function chromeWithRefusal(afterMs: number): ReturnType<typeof chromeWith> {
    vi.useFakeTimers({ toFake: ['Date'] })
    const made = chromeWith({
      status: 504,
      beforeReply: async () => {
        vi.setSystemTime(Date.now() + afterMs)
        setTimeout(() => made.asked[0]!.end(), 5)
      },
    })
    return made
  }

  it('says the tab was reloaded rather than waiting for ever', async () => {
    const { chrome, asked, reload } = chromeWith()
    const answer = askWebChat(chrome, setup, 'q', { sleep: quick }).catch((error: unknown) => error)
    await until(() => asked.length === 1)
    reload()
    expect(String(await answer)).toContain('reloaded or closed')
  })
})

/** A page whose text is scripted, one entry per look - a chat that answers over a WebSocket. */
function screenChrome(looks: { text: string; busy?: boolean }[], replies: { status: number; response: string }[] = []): ChromeAccess {
  let at = 0
  return {
    server: 's',
    schema: () => ({ properties: { function: {} } }),
    call: async (tool, args) => {
      const source = String(args['function'] ?? '')
      const value = !source.includes('=>')
        ? undefined
        : source.includes('innerText).slice') || source.includes('document.body.innerText')
          ? { ok: true, busy: false, ...looks[Math.min(at++, looks.length - 1)] }
          : source.includes('state.wsSent === true')
            ? { ok: true, replies, pending: 0 }
            : { ok: true }
      return { text: tool === 'evaluate_script' ? JSON.stringify(value) : `1: ${ORIGIN}/chat [selected]`, isError: false }
    },
  }
}

describe('reading the answer off the screen', () => {
  const page = 'Chat\nYou: Is it safe?\n'
  it('does not take a "Thinking…" that sits still for the answer, nor text while a Stop button shows', async () => {
    const thinking = { text: `${page}Thinking…` }
    const partial = { text: `${page}Yes, but`, busy: true }
    const done = { text: `${page}Yes, but check the lock.` }
    // The job reply is not the answer, so the screen is read from the first look.
    const chrome = screenChrome([{ text: 'Chat\n' }, ...Array<typeof thinking>(20).fill(thinking), ...Array<typeof partial>(20).fill(partial), done], [{ status: 200, response: '{"accepted":true}' }])
    expect(await askThroughWindow(chrome, setup, 'Is it safe?', { sleep: quick, quietMs: 5 })).toEqual({ answer: 'Yes, but check the lock.', from: 'screen' })
  })

  it('reads an answer the user can already see, when nothing else has it', async () => {
    const chrome = screenChrome([{ text: `${page}Yes, but check the lock.` }])
    expect(await readWebChatAnswer(chrome, setup, { question: 'Is it safe?' }, { sleep: quick })).toEqual({ answer: 'Yes, but check the lock.', from: 'screen' })
  })

  it('starts after the question however the page laid it out', () => {
    expect(afterQuestion('old\nReview this function please\n\nfoo()\nIs it right here?\nIt is.', 'Review this function please\nfoo()\nIs it right here?')).toBe('It is.')
    expect(afterQuestion('something else', 'A question not on the page')).toBe('something else')
  })
})

const ANSWER = ['Here are the files.', '', '```python report.py', 'print("hi")', '```', '', '````markdown', '# Guide', '```sh', 'run', '```', '````'].join('\n')

describe('what the web chat wrote, put into files', () => {
  it('finds the blocks, one inside another left alone', () => {
    expect(codeBlocks(ANSWER)).toEqual([
      { language: 'python', file: 'report.py', content: 'print("hi")\n' },
      { language: 'markdown', content: '# Guide\n```sh\nrun\n```\n' },
    ])
  })

  it('tells the assistant which blocks there are, and saves one exactly as written, as an edit', async () => {
    const answers = new WebChatAnswers()
    const ask = createAskWebChatTool({
      destination: async () => ({ backend: `${ORIGIN}/api/chat`, model: 'gemini' }),
      problem: async () => undefined,
      ask: async () => ({ text: ANSWER, note: 'Read off the screen.' }),
      answers,
    })
    const result = await ask.execute({ question: 'Write them.' }, {} as never)
    expect(result.content.split('\n')[0]).toMatch(/2 code blocks - 1: report\.py, python, 1 lines; 2: markdown, 4 lines\. Read off the screen\./)
    expect(webChatExchange('ask_web_chat', { question: 'Write them.' }, result.content)).toEqual({ question: 'Write them.', answer: ANSWER })
    expect(webChatExchange('ask_agent', { role: 'expert', question: 'Plan it' }, `${result.content}\n\n---\n\nThat is the expert's advice.`)).toEqual({ question: 'Plan it', answer: ANSWER })
    expect(webChatExchange('ask_agent', { role: 'expert', question: 'Plan it' }, 'Some advice')).toBeUndefined()

    const save = createSaveWebChatAnswerTool(answers)
    expect(save.group).toBe('edit')
    expect((await save.execute({ path: 'x.txt', block: 3 }, {} as never)).content).toContain('has no block 3')
  })

  it('never tells the assistant to ask again when the answer is still coming', async () => {
    const tool = createAskWebChatTool({
      destination: async () => ({ backend: ORIGIN }),
      problem: async () => undefined,
      ask: async () => {
        throw new WebChatStillAnswering(600_000, 'So far')
      },
    })
    const result = await tool.execute({ question: 'q' }, {} as never)
    expect(result.isError).toBeUndefined()
    expect(result.content).toContain('after 10 minutes')
    expect(result.content).toContain('do NOT ask it again')
    expect(result.content).toContain('read_web_chat')
    expect(result.content).toContain('So far')
  })
})
