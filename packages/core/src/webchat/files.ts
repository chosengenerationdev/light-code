import { promises as fs } from 'node:fs'
import path from 'node:path'

import { contentTypeFor } from '../atlassian/uploads.js'
import { extractDocument } from '../documents/extract.js'
import { resolveToolPath } from '../tools/paths.js'
import type { ToolExecutionContext } from '../tools/types.js'
import type { WebChatFile } from './attach.js'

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
function fenced(name: string, text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`{3,}/g)].map((run) => run[0].length))
  const fence = '`'.repeat(longest + 1)
  return `File: ${name}\n${fence}\n${text.replace(/\s+$/, '')}\n${fence}`
}

/** Throws a sentence naming the file that cannot go, before anything is sent. */
export async function prepareQuestion(
  params: { question: string; files?: string[] | undefined; filesAs?: 'attach' | 'text' | undefined },
  context: ToolExecutionContext,
): Promise<PreparedQuestion> {
  const files: WebChatFile[] = []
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
    const document = extractDocument(resolved.realPath, bytes)
    if (document.kind === 'text' && bytes.subarray(0, 8192).includes(0)) throw new Error(`${name} has no text to write into the question. Attach it as a file instead (filesAs "attach").`)
    texts.push(fenced(name, document.text))
    listed.push(`${name} (${document.text.length.toLocaleString('en-US')} characters of text) from ${requested}`)
  }
  const question = [params.question, ...texts].join('\n\n')
  if (question.length > Math.max(MAX_TEXT, params.question.length)) {
    throw new Error(`The question with the files' text is ${question.length.toLocaleString('en-US')} characters; at most ${MAX_TEXT.toLocaleString('en-US')} fit. Attach them as files, or send the parts that matter.`)
  }
  return { question, files, listed }
}

/** For a picture the user attached in Light Code, saved so that `ask_web_chat` can be given it. */
export function webChatImagesNote(paths: string[]): string {
  return `(The attached image(s) are also saved: ${paths.join(', ')}. ask_web_chat can attach them, if the user wants the web chat to see them.)`
}
