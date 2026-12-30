import { randomBytes } from 'node:crypto'

import type { HostLanguageModels } from '../providers/hostModels.js'
import type { ChatMessage, StreamChunk, ToolCall, ToolDefinition } from '../providers/types.js'
import { conversationIds } from './fresh.js'
import type { FreshId, WebChatSetup } from './setup.js'

/**
 * "Test as a coding assistant" (Settings → Agents → Web chat): whether this web chat can drive a chat (`driver.ts`), asked
 * of it rather than assumed - does it call a tool and use the result, does each question start clean, and does a
 * message as long as real work makes one arrive whole.
 */

export interface CodingCheck {
  way: 'tools' | 'memory' | 'long'
  ok: boolean
  text: string
  ms: number
}

const LIST_FILES: ToolDefinition = {
  name: 'list_files',
  description: 'List the files in a folder of the workspace.',
  parameters: { type: 'object', properties: { path: { type: 'string', description: 'The folder.' } }, required: ['path'] },
}

/** About what an hour of work sends: instructions, tools and a few files. */
const LONG_CHARS = [120_000, 60_000, 30_000] as const

const code = (): string => `LC-${randomBytes(3).toString('hex')}`
const clip = (text: string): string => (text.length > 200 ? `${text.slice(0, 200)}…` : text)

async function reply(models: HostLanguageModels, messages: ChatMessage[], tools: ToolDefinition[]): Promise<{ text: string; call?: ToolCall }> {
  let text = ''
  let call: ToolCall | undefined
  for await (const chunk of models.chat({ model: 'web-chat', messages, tools }) as AsyncIterable<StreamChunk>) {
    if (chunk.type === 'text') text += chunk.text
    else if (chunk.type === 'toolCall') call ??= chunk.toolCall
    else if (chunk.type === 'error') throw new Error(chunk.error)
  }
  return { text: text.trim(), ...(call !== undefined ? { call } : {}) }
}

export interface CodingTestDeps {
  models: HostLanguageModels
  ask(question: string): Promise<string>
  setup(): Promise<WebChatSetup | undefined>
  /** Keeps the ids to renew at every question; undefined puts them back as captured. */
  saveFreshIds(ids: FreshId[] | undefined): Promise<void>
  /** Keeps the longest message that arrives whole; undefined: no limit was found. */
  saveMaxChars(chars: number | undefined): Promise<void>
  onResult(results: CodingCheck[], running?: CodingCheck['way']): void
}

export async function testCoding(deps: CodingTestDeps): Promise<CodingCheck[]> {
  const results: CodingCheck[] = []
  const check = async (way: CodingCheck['way'], run: () => Promise<{ ok: boolean; text: string }>): Promise<void> => {
    deps.onResult([...results], way)
    const at = Date.now()
    const outcome = await run().catch((error: unknown) => ({ ok: false, text: error instanceof Error ? error.message : String(error) }))
    results.push({ way, ...outcome, ms: Date.now() - at })
  }

  // First, so the other checks already ask in a conversation of their own.
  await check('memory', async () => {
    const remembers = async (): Promise<boolean> => {
      const secret = code()
      await deps.ask(`My locker code is ${secret}. Reply with the single word: noted`)
      return (await deps.ask('What is my locker code? Reply with the code only, or with the word unknown if I have not told you in this conversation.')).includes(secret)
    }
    const before = (await deps.setup())?.freshIds
    if (!(await remembers())) return { ok: true, text: 'Each question starts clean, as it should.' }
    const paths = conversationIds((await deps.setup())?.request.body ?? '')
    for (const as of paths.length > 0 ? (['uuid', 'null'] as const) : []) {
      await deps.saveFreshIds(paths.map((path) => ({ path, as })))
      // An id it does not accept is an error here, and the next way is tried.
      if (!(await remembers().catch(() => true))) return { ok: true, text: 'Every question used to land in one conversation; each now starts its own.' }
    }
    await deps.saveFreshIds(before)
    return {
      ok: false,
      text: 'Every question lands in one conversation, which a long piece of work will fill. It can still be used; to avoid it, press Capture again and send the phrase in a brand-new chat.',
    }
  })

  await check('tools', async () => {
    const file = `${code().toLowerCase()}.txt`
    const messages: ChatMessage[] = [
      { role: 'system', content: "You are a coding assistant working in the user's workspace. Look before answering." },
      { role: 'user', content: 'What is the name of the one file in the folder src?' },
    ]
    const first = await reply(deps.models, messages, [LIST_FILES])
    if (first.call?.name !== 'list_files') return { ok: false, text: `It did not call the tool it was offered, and answered: ${clip(first.text)}` }
    messages.push({ role: 'assistant', content: first.text, toolCalls: [first.call] }, { role: 'tool', toolCallId: first.call.id, content: `src/${file}` })
    const second = await reply(deps.models, messages, [LIST_FILES])
    return second.text.includes(file)
      ? { ok: true, text: 'It called a tool and used its result.' }
      : { ok: false, text: `It called the tool, but did not use the result: ${second.call !== undefined ? `it called ${second.call.name} again` : clip(second.text)}` }
  })

  await check('long', async () => {
    const line = 'This line is here only to make the message as long as real work makes one.\n'
    let first = ''
    for (const chars of LONG_CHARS) {
      const [start, end] = [code(), code()]
      const answer = await deps
        .ask(`The first code is ${start}.\n${line.repeat(Math.ceil(chars / line.length))}The second code is ${end}.\n\nReply with the first code and the second code, and nothing else.`)
        .catch((error: unknown) => (error instanceof Error ? error.message : String(error)))
      if (answer.includes(start) && answer.includes(end)) {
        await deps.saveMaxChars(chars === LONG_CHARS[0] ? undefined : chars)
        return chars === LONG_CHARS[0]
          ? { ok: true, text: 'A message of 120,000 characters arrived whole.' }
          : {
              ok: false,
              text: `Only messages up to about ${chars.toLocaleString('en')} characters arrive whole, so a chat here fills up quickly: suitable for small tasks. Tick "Hand off automatically" under the message box. (At 120,000 it answered: ${clip(first)})`,
            }
      }
      first = first.length > 0 ? first : answer
    }
    return { ok: false, text: `Not even a message of 30,000 characters arrived whole, which is too little to work with. At 120,000 it answered: ${clip(first)}` }
  })
  deps.onResult(results)
  return results
}
