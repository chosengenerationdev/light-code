import { createHash } from 'node:crypto'

import { extractDocument } from '../documents/extract.js'
import { askVision, imageExtension, imageMediaType, MAX_VISION_IMAGE_BYTES, type VisionModel } from '../vision/vision.js'
import type { WebChatFile } from './attach.js'

/**
 * A file the web chat would not take, put into words on this machine (asked for: "if not able to give files to web chat as
 * attachment, then we should make use of local agents to do the work for web chat and describe the attachment ... same for
 * image too, need to make use of vision model in that case"). A document goes as its text, a picture as a model's
 * description of it. A file that can be neither is said to be missing, never guessed at.
 */

export interface FileWords {
  name: string
  text: string
  /** "its text", "described by Local · qwen-vl": said to the user and to the web chat, since a description is a model's. */
  how: string
}

export type FileInWords = FileWords | { name: string; problem: string }

/** What a file may take of the message; the rest is left out and said to be. */
export const MAX_WORDS = 60_000

export function isPicture(file: Pick<WebChatFile, 'name' | 'mediaType'>): boolean {
  return pictureType(file) !== undefined
}
function pictureType(file: Pick<WebChatFile, 'name' | 'mediaType'>): string | undefined {
  // By what it says it is, else by its name; an SVG is text.
  return imageMediaType(`x${imageExtension(file.mediaType)}`) === file.mediaType.toLowerCase() ? file.mediaType.toLowerCase() : imageMediaType(file.name)
}

const DESCRIBE = [
  'The reader of your answer cannot see this image and has to work from your words alone. Write down everything in it:',
  '- what it is (screenshot, chart, diagram, photo, scanned page) and what it shows;',
  '- all text, word for word, in reading order; a table as a Markdown table;',
  '- a chart: its axes, units, every series and the values you can read; a diagram: every box and what is connected to what, and in which direction;',
  '- a screen: which program, what is selected, filled in, disabled or marked as an error.',
  'Say which parts you cannot read. No opinions and no advice.',
].join('\n')

/** Reads files into words, each once for one request: every step of a piece of work needs them again. */
export class FileReader {
  private readonly done = new Map<string, FileInWords>()

  constructor(private readonly describer: () => Promise<VisionModel | undefined>) {}

  async read(file: WebChatFile, request: string, signal?: AbortSignal): Promise<FileInWords> {
    const picture = pictureType(file)
    const key = createHash('sha256').update(file.bytes).update(picture === undefined ? '' : request).digest('hex')
    const known = this.done.get(key)
    if (known !== undefined) return { ...known, name: file.name }
    const words = picture === undefined ? textOf(file) : await this.describe(file, picture, request, signal)
    // A model that did not answer may answer next time; a file with no text will not grow one.
    if ('text' in words || picture === undefined) {
      if (this.done.size >= 40) this.done.clear()
      this.done.set(key, words)
    }
    return words
  }

  private async describe(file: WebChatFile, mediaType: string, request: string, signal?: AbortSignal): Promise<FileInWords> {
    const model = await this.describer()
    if (model === undefined) return { name: file.name, problem: 'no model here can look at pictures to describe it (Settings → Agents → Vision model)' }
    if (file.bytes.length > MAX_VISION_IMAGE_BYTES) return { name: file.name, problem: 'the picture is too large to describe' }
    const about = request.trim().length > 0 ? `\n\nWhat the reader is asked to do with it, so you know which details matter most:\n${request.trim().slice(0, 2000)}` : ''
    const answer = await askVision(model, [{ mediaType, data: Buffer.from(file.bytes).toString('base64') }], `${DESCRIBE}${about}`, { timeoutMs: 180_000, ...(signal !== undefined ? { signal } : {}) })
    if (!answer.ok) return { name: file.name, problem: `${model.label} could not describe it: ${answer.error ?? 'no answer'}` }
    return { name: file.name, text: answer.text.slice(0, MAX_WORDS), how: `described by ${model.label}` }
  }
}

function textOf(file: WebChatFile): FileInWords {
  let text: string
  try {
    const bytes = Buffer.from(file.bytes)
    const document = extractDocument(file.name, bytes)
    if (document.kind === 'text' && bytes.subarray(0, 8192).includes(0)) return { name: file.name, problem: 'it holds no text that could be sent instead' }
    text = document.text.trim()
  } catch (error) {
    return { name: file.name, problem: `its text could not be read: ${error instanceof Error ? error.message : String(error)}` }
  }
  if (text.length === 0) return { name: file.name, problem: 'it holds no text that could be sent instead' }
  if (text.length <= MAX_WORDS) return { name: file.name, text, how: 'its text' }
  return { name: file.name, text: text.slice(0, MAX_WORDS), how: `the first ${MAX_WORDS.toLocaleString('en-US')} of ${text.length.toLocaleString('en-US')} characters of its text` }
}
