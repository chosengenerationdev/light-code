import { promises as fs } from 'node:fs'
import path from 'node:path'

import { contentTypeFor } from '../atlassian/uploads.js'
import { extractDocument } from '../documents/extract.js'
import { isWithinRoot } from '../fs/confine.js'
import type { ChatMessage } from '../providers/types.js'
import { resolveToolPath } from '../tools/paths.js'
import type { ToolExecutionContext } from '../tools/types.js'
import type { WebChatFile } from './attach.js'
import { isPicture } from './describe.js'

/** The files of one `ask_web_chat`, read once: what the approval lists is what is sent. */

export const MAX_WEB_CHAT_FILES = 10
const MAX_FILE_BYTES = 25 * 1024 * 1024
export const MAX_TOTAL_BYTES = 50 * 1024 * 1024
/** A question with files written into it; beyond this a web chat's box or backend refuses it. */
const MAX_TEXT = 200_000

export interface PreparedQuestion {
  /** What is typed or sent: the question, with the files' text after it when they go as text. */
  question: string
  /** Put into the page as files. */
  files: WebChatFile[]
  /** Pictures to be described in words, once approved (`filesAs: "text"`). */
  describe: WebChatFile[]
  /** One line per file, for the approval. */
  listed: string[]
}

function size(bytes: number): string {
  return bytes < 1024 ? `${String(bytes)} bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Text types a page tells apart by more than `application/octet-stream`; everything else as uploads name it. */
function mediaTypeOf(name: string, bytes: Uint8Array): string {
  const known = contentTypeFor(name)
  if (known !== 'application/octet-stream') return known
  return bytes.subarray(0, 8192).includes(0) ? known : 'text/plain'
}

/** A fence longer than any in the text, so the file cannot close it. */
export function fenced(name: string, text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((run) => run[0].length))
  const fence = '`'.repeat(longest + 1)
  return `File: ${name}\n${fence}\n${text.replace(/\s+$/, '')}\n${fence}`
}

const PICTURE_EXTENSIONS: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/bmp': '.bmp' }

/** Where the work in hand starts: the message the user sent when the assistant was not working. */
function startOfWork(messages: readonly ChatMessage[]): number {
  for (let at = messages.length - 1; at > 0; at -= 1) {
    if (messages[at]?.role !== 'user') continue
    const before = messages[at - 1]
    if (before === undefined || before.role === 'system') return at
    if (before.role === 'assistant' && (before.toolCalls ?? []).length === 0) return at
    if (before.role === 'tool') {
      const asked = messages.slice(0, at).filter((message) => message.role === 'assistant').at(-1)
      const ended = asked?.role === 'assistant' && (asked.toolCalls ?? []).some((call) => call.name === 'attempt_completion' || call.name === 'ask_followup_question')
      if (ended) return at
    }
  }
  return 0
}

/** The dropped files the work in hand came with, by the line the message box writes above each one's text. */
export function droppedInWork(messages: readonly ChatMessage[], dropsDir: string): string[] {
  const paths = new Set<string>()
  for (const message of messages.slice(startOfWork(messages))) {
    if (message.role !== 'user') continue
    for (const [, saved] of message.content.matchAll(/^\(saved at (.+)\)$/gm)) {
      if (saved !== undefined && isWithinRoot(path.resolve(saved), path.resolve(dropsDir))) paths.add(path.resolve(saved))
    }
  }
  return [...paths]
}

/** The pictures sent with it. */
export function picturesInWork(messages: readonly ChatMessage[]): { mediaType: string; data: string }[] {
  return messages.slice(startOfWork(messages)).flatMap((message) => (message.role === 'user' ? (message.images ?? []) : []))
}

/**
 * What goes with a step when the web chat drives the chat (`driver.ts`; asked for: "It should accept any attachment"): the
 * pictures and dropped files of the work in hand, and those the model asked for. Each step is a conversation of its own, so
 * they go with every step of it - and no longer, or a picture from the morning would be uploaded all day.
 *
 * A dropped file is known by the line the message box writes above its text, and is taken only from `dropsDir`.
 */
export async function filesForStep(messages: readonly ChatMessage[], dropsDir: string, asked: readonly string[]): Promise<{ files: WebChatFile[]; left: string[] }> {
  const found: WebChatFile[] = []
  const left: string[] = []
  const paths = new Set<string>()
  for (const file of droppedInWork(messages, dropsDir)) paths.add(file)
  for (const message of messages.slice(startOfWork(messages))) {
    if (message.role !== 'user') continue
    for (const image of message.images ?? []) {
      found.push({ name: `picture${PICTURE_EXTENSIONS[image.mediaType.toLowerCase()] ?? '.png'}`, mediaType: image.mediaType, bytes: new Uint8Array(Buffer.from(image.data, 'base64')) })
    }
  }
  for (const file of asked) paths.add(file)
  for (const file of paths) {
    try {
      const bytes = await fs.readFile(file)
      if (bytes.length > 0) found.push({ name: path.basename(file), mediaType: mediaTypeOf(file, bytes), bytes: new Uint8Array(bytes) })
    } catch {
      left.push(`${path.basename(file)} (no longer there)`)
    }
  }
  // The newest are the ones being talked about.
  const files: WebChatFile[] = []
  let total = 0
  for (const file of found.reverse()) {
    if (files.length >= MAX_WEB_CHAT_FILES || file.bytes.length > MAX_FILE_BYTES || total + file.bytes.length > MAX_TOTAL_BYTES) {
      left.push(`${file.name} (${size(file.bytes.length)}: over the limit of ${String(MAX_WEB_CHAT_FILES)} files, ${size(MAX_TOTAL_BYTES)} together)`)
      continue
    }
    total += file.bytes.length
    files.unshift(file)
  }
  // Each by a name of its own, so the model and the page can tell them apart.
  const names = new Set<string>()
  for (const file of files) {
    const { name, ext } = path.parse(file.name)
    for (let n = 2; names.has(file.name.toLowerCase()); n += 1) file.name = `${name} (${String(n)})${ext}`
    names.add(file.name.toLowerCase())
  }
  return { files, left }
}

/** Throws a sentence naming the file that cannot go, before anything is sent. */
export async function prepareQuestion(
  params: { question: string; files?: string[] | undefined; filesAs?: 'attach' | 'text' | undefined },
  context: ToolExecutionContext,
): Promise<PreparedQuestion> {
  const files: WebChatFile[] = []
  const describe: WebChatFile[] = []
  const listed: string[] = []
  const texts: string[] = []
  let total = 0
  for (const requested of params.files ?? []) {
    const resolved = await resolveToolPath(context, requested)
    if (!resolved.ok) throw new Error(resolved.message)
    const stat = await fs.stat(resolved.realPath).catch(() => undefined)
    if (stat === undefined) throw new Error(`${requested} was not found.`)
    if (!stat.isFile()) throw new Error(`${requested} is a folder. Name its files, or zip it first.`)
    if (stat.size === 0) throw new Error(`${requested} is empty.`)
    total += stat.size
    if (stat.size > MAX_FILE_BYTES || total > MAX_TOTAL_BYTES) {
      throw new Error(`${requested} is too large: a file may be ${size(MAX_FILE_BYTES)} at most, and all of them ${size(MAX_TOTAL_BYTES)}.`)
    }
    const bytes = await fs.readFile(resolved.realPath)
    const name = path.basename(resolved.realPath)
    if (params.filesAs !== 'text') {
      // Two files of one name would show, and may be kept, as one.
      const taken = files.filter((file) => file.name.toLowerCase() === name.toLowerCase()).length
      const shown = taken === 0 ? name : `${path.parse(name).name} (${String(taken + 1)})${path.extname(name)}`
      files.push({ name: shown, mediaType: mediaTypeOf(name, bytes), bytes: new Uint8Array(bytes) })
      listed.push(`${shown} (${size(bytes.length)}) from ${requested}`)
      continue
    }
    const picture = { name, mediaType: mediaTypeOf(name, bytes), bytes: new Uint8Array(bytes) }
    if (isPicture(picture)) {
      describe.push(picture)
      listed.push(`${name} (a picture: described in words by your vision model) from ${requested}`)
      continue
    }
    const document = extractDocument(resolved.realPath, bytes)
    if (document.kind === 'text' && bytes.subarray(0, 8192).includes(0)) throw new Error(`${name} has no text to write into the question. Attach it as a file instead (filesAs "attach").`)
    texts.push(fenced(name, document.text))
    listed.push(`${name} (${document.text.length.toLocaleString('en-US')} characters of text) from ${requested}`)
  }
  const question = [params.question, ...texts].join('\n\n')
  if (question.length > Math.max(MAX_TEXT, params.question.length)) {
    throw new Error(`The question with the files' text is ${question.length.toLocaleString('en-US')} characters; at most ${MAX_TEXT.toLocaleString('en-US')} fit. Attach them as files, or send the parts that matter.`)
  }
  return { question, files, describe, listed }
}

/** The work in hand's own request: what a description of a picture has to serve. */
export function requestOfWork(messages: readonly ChatMessage[]): string {
  const message = messages[startOfWork(messages)]
  return message?.role === 'user' ? message.content : ''
}

/** For a picture the user attached in Light Code, saved so that `ask_web_chat` can be given it. */
export function webChatImagesNote(paths: string[]): string {
  return `(The attached image(s) are also saved: ${paths.join(', ')}. ask_web_chat can attach them, if the user wants the web chat to see them.)`
}

/** The same, while the web chat itself drives the chat. */
export function drivingImagesNote(paths: string[]): string {
  return `(The attached image(s) go to you with this message. They are also saved, for later: ${paths.join(', ')}. If one could not be attached, look_at_image - where you have it - answers questions about it.)`
}
