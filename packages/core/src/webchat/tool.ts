import { z } from 'zod'

import type { Tool, ToolExecutionContext, ToolPreview, ToolResult } from '../tools/types.js'
import { writeToFileTool } from '../tools/writeToFile.js'
import { answerHeading, codeBlocks, describeAnswer, type WebChatAnswers } from './answers.js'
import type { WebChatFile } from './attach.js'
import { WebChatStillAnswering } from './chrome.js'
import { earlierExchanges, limitInAnswer, WebChatFull } from './limit.js'
import type { FileInWords, FileWords } from './describe.js'
import { fenced, MAX_WEB_CHAT_FILES, prepareQuestion, type PreparedQuestion } from './files.js'

/**
 * `ask_web_chat`: consult the model behind the office's web chat (Gemini, at the time it was asked for) through the
 * user's own Chrome - see `setup.ts` for how, and `guard.ts` for the rules that keep it inside the organisation. Offered only
 * while a Chrome DevTools MCP server is connected (asked for: "should be available only when chrome mcp is setup").
 *
 * The approval shows the literal text and the approved backend address it goes to (invariant 8); nothing else is sent.
 *
 * `read_web_chat` reads an answer that came after the wait ended, sending nothing; `save_web_chat_answer` puts an
 * answer, or one block of it, into a file as written.
 */

const schema = z.object({
  question: z
    .string()
    .min(1)
    .max(60_000)
    .describe(
      'The whole question, with the code, error or output it is about pasted in: the model behind the web chat cannot see this workspace or chat. The user approves this exact text before it is sent.',
    ),
  files: z.array(z.string().min(1)).max(MAX_WEB_CHAT_FILES).optional().describe('Paths of files to send with it: documents, images, code.'),
  filesAs: z.enum(['attach', 'text']).optional().describe('attach (default): uploaded as files. text: their text written into the question, a picture described in words by the vision model. Leave it out unless asked: a file the web chat does not take is sent that way by itself.'),
})

export type AskWebChatParams = z.infer<typeof schema>

export interface WebChatAnswered {
  text: string
  /** How it was got, when that matters (read off the screen, sent through the window). */
  note?: string
}

export interface AskWebChatDeps {
  /** Where it goes, once set up: the approved backend address, and the model it names. Undefined: not set up. */
  destination(): Promise<{ backend: string; method?: 'replay' | 'window'; model?: string | undefined } | undefined>
  /** Every rule in `guard.ts`, checked now; the sentence saying what is wrong, or undefined. */
  problem(): Promise<string | undefined>
  ask(question: string, options: { signal?: AbortSignal; waitMs?: number; files?: WebChatFile[]; handoff?: string }): Promise<WebChatAnswered>
  /** A file the page would not take, put into words here (`describe.ts`). */
  words?(file: WebChatFile, request: string, signal?: AbortSignal): Promise<FileInWords>
  /** Kept whole for `save_web_chat_answer`. */
  answers?: WebChatAnswers
  /** Less than the setting, where the caller itself gives up sooner (OpenCode). */
  maxWaitMs?: number
}

/** What the assistant is told when the answer is not finished: read it later, never ask again. */
function stillAnswering(error: WebChatStillAnswering): ToolResult {
  return {
    content:
      `${error.message} The question was sent and the web chat is carrying on, so do NOT ask it again. ` +
      'Tell the user it is still thinking, then call read_web_chat to get the answer - now, or when the user says it has finished.' +
      (error.partial !== undefined ? `\n\nWhat it has written so far:\n\n${error.partial}` : ''),
  }
}

export function createAskWebChatTool(deps: AskWebChatDeps): Tool<AskWebChatParams> {
  // The files as the approval read them: what was approved is what is sent, though the file changes in between.
  let approved: { key: string; prepared: PreparedQuestion } | undefined
  return {
    name: 'ask_web_chat',
    group: 'mcp',
    description:
      "Consult the model behind the organisation's internal web chat (set up in Settings → Agents → Web chat) for a second opinion or a hard problem. It sees only the question - put the relevant code, error and context in it, and leave out anything the user would not paste into that chat. Every consultation is approved by the user, showing the exact text. Use it when the user asks for the web chat or Gemini, or when a second model's view is worth an approval. It waits while the model thinks, many minutes if need be. For documents or files, ask for each in its own fenced block with the file name on the fence line and save it with save_web_chat_answer, never by copying it out.",
    parametersSchema: schema,
    async preview(params, context): Promise<ToolPreview> {
      const destination = await deps.destination()
      approved = undefined
      let prepared: PreparedQuestion
      try {
        prepared = await prepareQuestion(params, context)
      } catch (error) {
        return { kind: 'text', text: `Nothing will be sent. ${error instanceof Error ? error.message : String(error)}` }
      }
      if ((params.files ?? []).length > 0) approved = { key: JSON.stringify(params), prepared }
      const where = destination === undefined ? 'the web chat (not set up yet)' : `${destination.backend}${destination.model !== undefined ? ` (model ${destination.model})` : ''}`
      const carries = earlierExchanges(deps.answers) === undefined ? '' : "\n\nIf the web chat's conversation is full, a new one is started, and what this chat already asked it and was told goes before the question there."
      return {
        kind: 'text',
        text:
          (prepared.files.length > 0
            ? `Attached in the web chat window in your Chrome, with the question typed in and sent, as you would. The files go where the chat page uploads them - its own site, the approved backend's, or one you allowed, and no other:\n${where}\n\nFiles sent, whole:\n${prepared.listed.map((file) => `- ${file}`).join('\n')}\n\nIf the web chat does not take one, it goes in words instead, written after the question: a document's text, or your vision model's description of a picture.\n\nThe exact text typed:\n\n${prepared.question}`
            : prepared.describe.length > 0
            ? `Sent to the web chat's approved backend address only:\n${where}\n\nWritten after the question, in words:\n${prepared.listed.map((file) => `- ${file}`).join('\n')}\n\nThe exact text sent before them:\n\n${prepared.question}`
            : destination?.method === 'window'
            ? `Typed into the web chat window in your Chrome and sent, as you would; the answer is read from its reply from the approved backend address only:\n${where}\n\nThe exact text typed:\n\n${prepared.question}`
            : `Sent through your Chrome, signed in as you, to the web chat's approved backend address only:\n${where}\n\nThe exact text sent:\n\n${prepared.question}`) + carries,
      }
    },
    async execute(params, context: ToolExecutionContext): Promise<ToolResult> {
      const destination = await deps.destination()
      if (destination === undefined) return { content: 'The web chat is not set up: Settings → Agents → Web chat (capture it once there).', isError: true }
      const problem = await deps.problem()
      if (problem !== undefined) return { content: `Nothing was sent. ${problem}`, isError: true }
      try {
        const prepared = approved?.key === JSON.stringify(params) ? approved.prepared : await prepareQuestion(params, context)
        approved = undefined
        const handoff = earlierExchanges(deps.answers)
        const ask = async (question: string, files: WebChatFile[]): Promise<WebChatAnswered> => {
          const answer = await deps.ask(question, {
            ...(handoff !== undefined ? { handoff } : {}),
            ...(files.length > 0 ? { files } : {}),
            ...(context.signal !== undefined ? { signal: context.signal } : {}),
            ...(deps.maxWaitMs !== undefined ? { waitMs: deps.maxWaitMs } : {}),
          })
          // Said in place of an answer, by a chat on this computer too old to start a new conversation itself.
          if (limitInAnswer(answer.text)) throw new WebChatFull(answer.text)
          return answer
        }
        /** The question with these files in words after it; undefined when not one of them could be. */
        const inWords = async (files: WebChatFile[]): Promise<{ question: string; said: string } | { missing: string }> => {
          const read = await Promise.all(files.map(async (file): Promise<FileInWords> => (await deps.words?.(file, params.question, context.signal)) ?? { name: file.name, problem: 'it cannot be put into words here' }))
          const got = read.filter((entry): entry is FileWords => 'text' in entry)
          const missing = read.flatMap((entry) => ('problem' in entry ? [`${entry.name}: ${entry.problem}`] : []))
          if (got.length === 0) return { missing: missing.join('; ') }
          return {
            question: [prepared.question, ...got.map((entry) => `(${entry.name} could not be attached, so this is ${entry.how}.)\n${fenced(entry.name, entry.text)}`), ...(missing.length > 0 ? [`(Not included, so do not guess what is in them: ${missing.join('; ')})`] : [])].join('\n\n'),
            said: `${got.map((entry) => `${entry.name} was sent as ${entry.how.startsWith('described') ? `a description (${entry.how})` : entry.how}`).join('; ')}${missing.length > 0 ? `. Not sent: ${missing.join('; ')}` : ''}`,
          }
        }
        let answer: WebChatAnswered
        if (prepared.describe.length > 0) {
          const words = await inWords(prepared.describe)
          if ('missing' in words) return { content: `Nothing was sent. ${words.missing}`, isError: true }
          answer = await ask(words.question, [])
          answer = { ...answer, note: [answer.note, `${words.said}.`].filter(Boolean).join(' ') }
        } else {
          try {
            answer = await ask(prepared.question, prepared.files)
          } catch (error) {
            // Turned down before anything was typed, so asking once more in words does not ask twice.
            const why = error instanceof Error ? error.message : String(error)
            if (prepared.files.length === 0 || context.signal?.aborted === true || !/nothing was sent/i.test(why)) throw error
            const words = await inWords(prepared.files)
            if ('missing' in words) throw new Error(`${why} It could not be sent in words either: ${words.missing}`, { cause: error })
            answer = await ask(words.question, [])
            answer = { ...answer, note: [answer.note, `The web chat did not take the files (${why.replace(/^nothing was sent\.\s*/i, '').split(' Its text can go in')[0] ?? ''}). ${words.said}.`].filter(Boolean).join(' ') }
          }
        }
        deps.answers?.add({ question: params.question, text: answer.text })
        return { content: `${answerHeading(destination.model, answer.text, answer.note)}\n\n${answer.text}` }
      } catch (error) {
        if (error instanceof WebChatStillAnswering) return stillAnswering(error)
        if (error instanceof WebChatFull) {
          return { content: `${error.message}\n\nThe question is too long for the web chat, even in a new conversation. Ask it again with less: only the code, error or part of the file it is about.`, isError: true }
        }
        return {
          content: `No answer from the web chat: ${error instanceof Error ? error.message : String(error)}\n\nIf the user can see an answer in the web chat tab, read it with read_web_chat rather than asking again.`,
          isError: true,
        }
      }
    },
  }
}

const readSchema = z.object({
  waitSeconds: z.number().int().min(0).max(900).optional().describe('How long to wait if it is still writing. Default 120.'),
})

export interface ReadWebChatDeps {
  destination: AskWebChatDeps['destination']
  problem: AskWebChatDeps['problem']
  /** The last question asked from this chat, if any. */
  lastQuestion(): string | undefined
  read(options: { signal?: AbortSignal; waitMs: number }): Promise<WebChatAnswered>
  answers?: WebChatAnswers
  maxWaitMs?: number
}

export function createReadWebChatTool(deps: ReadWebChatDeps): Tool<z.infer<typeof readSchema>> {
  return {
    name: 'read_web_chat',
    group: 'mcp',
    description:
      'Read the web chat\'s answer to the last question without sending anything: when ask_web_chat stopped waiting or failed, or the user says the web chat has answered. It takes the reply to that question if it has arrived, else what the web chat tab shows. Never ask the same question again before trying this.',
    parametersSchema: readSchema,
    async preview(): Promise<ToolPreview> {
      const destination = await deps.destination()
      const question = deps.lastQuestion()
      return {
        kind: 'text',
        text:
          `Reads the web chat's latest answer from its tab in your Chrome${destination !== undefined ? ` (${destination.backend})` : ''}. Nothing is sent.` +
          (question !== undefined ? `\n\nThe question it answers:\n\n${question}` : '\n\nNo question was asked from this chat, so what the tab shows is read.'),
      }
    },
    async execute(params, context: ToolExecutionContext): Promise<ToolResult> {
      const destination = await deps.destination()
      if (destination === undefined) return { content: 'The web chat is not set up: Settings → Agents → Web chat (capture it once there).', isError: true }
      const problem = await deps.problem()
      if (problem !== undefined) return { content: problem, isError: true }
      try {
        const answer = await deps.read({
          ...(context.signal !== undefined ? { signal: context.signal } : {}),
          waitMs: Math.min((params.waitSeconds ?? 120) * 1000, deps.maxWaitMs ?? Infinity),
        })
        deps.answers?.add({ question: deps.lastQuestion() ?? '', text: answer.text })
        return { content: `${answerHeading(destination.model, answer.text, answer.note)}\n\n${answer.text}` }
      } catch (error) {
        if (error instanceof WebChatStillAnswering) return stillAnswering(error)
        return { content: `The web chat could not be read: ${error instanceof Error ? error.message : String(error)}`, isError: true }
      }
    },
  }
}

const saveSchema = z.object({
  path: z.string().min(1).describe('The file to write, relative to the workspace root.'),
  block: z.number().int().min(1).optional().describe('One code block of the answer, by its number in the answer\'s first line. Omit for the whole answer.'),
  answer: z.number().int().min(1).max(20).optional().describe('Which answer: 1 is the latest (default), 2 the one before.'),
})

/**
 * An answer into a file, exactly as written: the assistant names what goes where and never copies the text, so a long
 * document is neither shortened nor changed on the way. Everything else is `write_to_file`'s own - the diff the user
 * approves, the read-before-overwrite rule, confinement, the checkpoint.
 */
export function createSaveWebChatAnswerTool(answers: WebChatAnswers): Tool<z.infer<typeof saveSchema>> {
  const content = (params: z.infer<typeof saveSchema>): { ok: true; content: string } | { ok: false; message: string } => {
    const answer = answers.recent(params.answer ?? 1)
    if (answer === undefined) {
      return { ok: false, message: answers.count === 0 ? 'The web chat has not answered anything since this chat was opened. Ask it, or read its answer with read_web_chat, first.' : `Only ${String(answers.count)} answer(s) are kept.` }
    }
    if (params.block === undefined) return { ok: true, content: answer.text.endsWith('\n') ? answer.text : `${answer.text}\n` }
    const block = codeBlocks(answer.text)[params.block - 1]
    return block === undefined ? { ok: false, message: `That answer has no block ${String(params.block)}: ${describeAnswer(answer.text)}.` } : { ok: true, content: block.content }
  }
  return {
    name: 'save_web_chat_answer',
    group: 'edit',
    description:
      'Write the web chat\'s answer, or one of its code blocks, to a file in the workspace exactly as it was written - for documents, code and data the web chat produced. Use it instead of copying the text into write_to_file. An existing file must have been read first.',
    parametersSchema: saveSchema,
    async preview(params, context): Promise<ToolPreview> {
      const found = content(params)
      if (!found.ok) return { kind: 'text', text: found.message }
      return (await writeToFileTool.preview?.({ path: params.path, content: found.content }, context)) ?? { kind: 'text', text: found.content }
    },
    async execute(params, context): Promise<ToolResult> {
      const found = content(params)
      if (!found.ok) return { content: found.message, isError: true }
      return writeToFileTool.execute({ path: params.path, content: found.content }, context)
    },
  }
}
