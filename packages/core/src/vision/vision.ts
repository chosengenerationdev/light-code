/**
 * The vision model: a provider profile that reads images for a chat model that cannot (Settings → Agents → Vision model).
 *
 * Asked for: GLM is the better programmer and sees no images; Qwen sees them. So when the chat model does not accept
 * images and a vision model is set, an attached or tool-fetched image is **saved** (the session's drops folder, a read
 * root, never the workspace) and the chat model is told its path; `look_at_image(path, question)` asks the vision model
 * and returns the answer as text. A question per need rather than one description up front: a description misses
 * whatever detail the task later turns on, and the chat model knows what it needs to know.
 *
 * The chat model only ever reads the vision model's words, so the tool tells it to ask for exact transcriptions when it
 * will act on text or numbers. The Anti Hallucinator may check such an answer against the picture with a question of its
 * own (`checkImageAnswer`), because comparing the vision model's words with the chat model's actions cannot catch the
 * vision model misreading.
 *
 * Every call goes through the profile's own provider adapter, so any wire format with images works, and through the one
 * HttpClient (invariant 2) to a gateway the user configured (invariant 3).
 */
import { promises as fs } from 'node:fs'
import { deflateSync } from 'node:zlib'
import path from 'node:path'
import { z } from 'zod'
import type { ChatMessage, ChatProvider, ImageAttachment } from '../providers/types.js'
import { resolveToolPath } from '../tools/paths.js'
import type { Tool, ToolExecutionContext, ToolResult } from '../tools/types.js'

export interface VisionModel {
  /** "Profile · model", for messages and the audit. */
  label: string
  provider: () => ChatProvider
}

export interface VisionAnswer {
  ok: boolean
  text: string
  error?: string
  ms: number
}

/** Largest image sent: a gateway refuses a larger request, and a screenshot is far below it. */
export const MAX_VISION_IMAGE_BYTES = 15 * 1024 * 1024

const MEDIA_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
}

export function imageMediaType(file: string): string | undefined {
  return MEDIA_TYPES[path.extname(file).toLowerCase()]
}

export function imageExtension(mediaType: string): string {
  const found = Object.entries(MEDIA_TYPES).find(([, type]) => type === mediaType.toLowerCase())
  return found?.[0] ?? '.png'
}

const SYSTEM =
  'You read images for another assistant that cannot see them. Answer the question about the image precisely and ' +
  'only from what is visible. Copy text, numbers, codes and names character for character. Say plainly when something ' +
  'is unreadable, cut off or not in the image - never guess.'

/** One question about one or more images. Never throws. */
export async function askVision(
  model: VisionModel,
  images: ImageAttachment[],
  question: string,
  options: { signal?: AbortSignal; timeoutMs?: number; system?: string } = {},
): Promise<VisionAnswer> {
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort('timeout'), options.timeoutMs ?? 90_000)
  const onAbort = (): void => controller.abort('cancelled')
  options.signal?.addEventListener('abort', onAbort, { once: true })
  let text = ''
  try {
    const messages: ChatMessage[] = [
      { role: 'system', content: options.system ?? SYSTEM },
      { role: 'user', content: question, images },
    ]
    for await (const chunk of model.provider().streamChat(messages, { signal: controller.signal })) {
      if (chunk.type === 'text') text += chunk.text
      if (chunk.type === 'error') return { ok: false, text, error: chunk.error, ms: Date.now() - started }
    }
    const answer = stripThinking(text).trim()
    if (answer.length === 0) return { ok: false, text: '', error: `${model.label} gave an empty answer.`, ms: Date.now() - started }
    return { ok: true, text: answer, ms: Date.now() - started }
  } catch (error) {
    const reason = controller.signal.reason === 'timeout' ? `${model.label} did not answer in time.` : error instanceof Error ? error.message : String(error)
    return { ok: false, text, error: reason, ms: Date.now() - started }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

/** A thinking model's reasoning, when its server puts it in the text rather than apart. */
function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '')
}

/** Saves images (base64) into `dir` under new names; returns the paths in order. */
export async function saveImages(dir: string, images: { mediaType: string; data: string }[], stem: string): Promise<string[]> {
  await fs.mkdir(dir, { recursive: true })
  const safeStem = stem.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'image'
  const saved: string[] = []
  for (const [index, image] of images.entries()) {
    const ext = imageExtension(image.mediaType)
    for (let attempt = 0; attempt < 1000; attempt++) {
      const name = `${safeStem}-${String(index + 1)}${attempt === 0 ? '' : `-${String(attempt + 1)}`}${ext}`
      const candidate = path.join(dir, name)
      try {
        await fs.writeFile(candidate, Buffer.from(image.data, 'base64'), { flag: 'wx' })
        saved.push(candidate)
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      }
    }
  }
  return saved
}

/** What the chat model is told about images it cannot see. `specialists`: there are specialists to pass a path to. */
export function savedImagesNote(paths: string[], source: 'user' | string, visionLabel: string, specialists = false): string {
  const list = paths.map((file) => `- ${file}`).join('\n')
  const who = source === 'user' ? 'The user attached' : `${source} returned`
  return (
    `${who} ${String(paths.length)} image(s). You cannot see images; they are saved here:\n${list}\n` +
    `Use look_at_image with a path and a specific question to have ${visionLabel} read one. Ask as often as you need; ` +
    `ask for exact transcriptions of any text or numbers you will act on.` +
    (specialists ? ' When you consult a specialist about an image, put its path in the question - they can read it with look_at_image.' : '')
  )
}

/**
 * For a chat model that sees the images itself: their saved paths, so it can hand them to a specialist, who is never
 * given the picture and reads it with look_at_image.
 */
export function pathsForSpecialistsNote(paths: string[]): string {
  return `(The attached image(s) are also saved, for specialists who cannot be shown them: ${paths.join(', ')}. When you consult a specialist about an image, put its path in the question.)`
}

const schema = z.object({
  path: z.string().min(1).describe('The image file: a path given in the conversation, or any image in the workspace.'),
  question: z
    .string()
    .min(1)
    .max(4000)
    .describe(
      'What you need to know, specifically - e.g. "Transcribe the error message in the red box exactly" or "List every column heading in the table, left to right". A precise question gets a precise answer.',
    ),
})

export type LookAtImageParams = z.infer<typeof schema>

export interface LookAtImageDeps {
  /** The vision model now, or undefined when none is set (read every call, so a change applies at once). */
  vision: () => Promise<VisionModel | undefined>
  /** Each answer, for the audit record and the Anti Hallucinator's check. */
  onAnswer?: (record: { path: string; question: string; answer: VisionAnswer; image: ImageAttachment; model: string }) => void
}

export function createLookAtImageTool(deps: LookAtImageDeps): Tool<LookAtImageParams> {
  return {
    name: 'look_at_image',
    group: 'read',
    description:
      'Have the vision model read an image you cannot see (a screenshot, photo, diagram or chart) and answer a question ' +
      'about it. You only ever get its words, so ask for exact transcriptions of text, numbers, codes and names before ' +
      'acting on them, and ask follow-up questions rather than guessing. PNG, JPEG, GIF, WebP or BMP.',
    parametersSchema: schema,
    async preview(params) {
      return { kind: 'text' as const, text: `Ask the vision model about ${params.path}:\n${params.question}` }
    },
    async execute(params, context: ToolExecutionContext): Promise<ToolResult> {
      const vision = await deps.vision()
      if (vision === undefined) return { content: 'No vision model is set (Settings → Agents → Vision model).', isError: true }
      const resolved = await resolveToolPath(context, params.path)
      if (!resolved.ok) return { content: resolved.message, isError: true }
      const mediaType = imageMediaType(resolved.realPath)
      if (mediaType === undefined) return { content: `${params.path} is not a PNG, JPEG, GIF, WebP or BMP image.`, isError: true }
      let bytes: Buffer
      try {
        bytes = await fs.readFile(resolved.realPath)
      } catch (error) {
        return { content: `Could not read ${params.path}: ${error instanceof Error ? error.message : String(error)}`, isError: true }
      }
      if (bytes.length > MAX_VISION_IMAGE_BYTES) return { content: `${params.path} is larger than 15 MB; crop or resize it first.`, isError: true }
      const image = { mediaType, data: bytes.toString('base64') }
      const answer = await askVision(vision, [image], params.question, context.signal !== undefined ? { signal: context.signal } : {})
      deps.onAnswer?.({ path: resolved.realPath, question: params.question, answer, image, model: vision.label })
      if (!answer.ok) return { content: `${vision.label} could not read the image: ${answer.error ?? 'no answer'}`, isError: true }
      return { content: `${vision.label} reads ${path.basename(resolved.realPath)}:\n\n${answer.text}` }
    },
  }
}

// ─── The Anti Hallucinator's check ────────────────────────────────────────────────────────────

export interface ImageCheck {
  ok: boolean
  /** True when the answer matched the image; false when a detail was wrong; undefined when it could not be checked. */
  correct?: boolean
  /** The wrong details, in the checker's words. */
  problems?: string
  error?: string
}

const CHECK_SYSTEM =
  'You check another reader\'s answer about an image against the image itself. Compare every concrete detail - text, ' +
  'numbers, codes, names, colours, which item is selected or highlighted. Reply with exactly CORRECT on the first line if ' +
  'every detail is right, or WRONG on the first line followed by each wrong detail and what the image actually shows. ' +
  'Missing detail that was not asked for is not wrong.'

/** Whether a stated answer matches the picture. Never throws. */
export async function checkImageAnswer(
  model: VisionModel,
  image: ImageAttachment,
  question: string,
  answer: string,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<ImageCheck> {
  const asked = `Question that was asked about this image:\n${question}\n\nAnswer that was given:\n${answer.slice(0, 6000)}\n\nIs every detail in the answer correct?`
  const result = await askVision(model, [image], asked, { ...options, system: CHECK_SYSTEM, timeoutMs: options.timeoutMs ?? 60_000 })
  if (!result.ok) return { ok: false, ...(result.error !== undefined ? { error: result.error } : {}) }
  return { ok: true, ...readCheck(result.text) }
}

export function readCheck(text: string): { correct?: boolean; problems?: string } {
  const trimmed = text.trim()
  const first = trimmed.split('\n', 1)[0]?.trim().toUpperCase() ?? ''
  if (/^\**CORRECT\b/.test(first)) return { correct: true }
  if (/^\**WRONG\b/.test(first)) {
    const rest = trimmed.slice(trimmed.indexOf('\n') + 1).trim()
    return { correct: false, problems: trimmed.includes('\n') && rest.length > 0 ? rest : trimmed.replace(/^\**WRONG\**[:\s-]*/i, '') }
  }
  return {}
}

/** Whether an answer has something worth checking: text, numbers or codes the agent may act on. */
export function worthChecking(question: string, answer: string): boolean {
  if (answer.length < 12) return false
  return /\d|["'`]|[A-Z]{2,}[-_]?\d|\b(error|code|id|value|exact|transcri|number|amount|total|name|status)\b/i.test(`${question}\n${answer}`)
}

// ─── Test vision model ────────────────────────────────────────────────────────────────────────

/** A plain square in one colour, as a PNG - drawn here, so the test needs no file and proves the model saw the picture. */
export function solidColourPng(rgb: [number, number, number], size = 64): Buffer {
  const row = Buffer.alloc(1 + size * 3)
  for (let x = 0; x < size; x++) row.set(rgb, 1 + x * 3)
  const raw = Buffer.concat(Array.from({ length: size }, () => row))
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // RGB
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

const TEST_COLOURS: { name: string; rgb: [number, number, number] }[] = [
  { name: 'red', rgb: [220, 30, 30] },
  { name: 'green', rgb: [30, 170, 60] },
  { name: 'blue', rgb: [30, 70, 220] },
  { name: 'yellow', rgb: [240, 220, 30] },
]

/** One plain picture in a colour picked at random; `sawIt` when the answer names it. */
export async function testVisionModel(model: VisionModel, pick = Math.floor(Math.random() * TEST_COLOURS.length)): Promise<{ ok: boolean; answer?: string; error?: string; ms: number; sawIt?: boolean }> {
  const colour = TEST_COLOURS[pick % TEST_COLOURS.length]!
  const image = { mediaType: 'image/png', data: solidColourPng(colour.rgb).toString('base64') }
  const result = await askVision(model, [image], 'What single colour fills this whole image? Answer with one word.', { timeoutMs: 60_000 })
  if (!result.ok) return { ok: false, ms: result.ms, ...(result.error !== undefined ? { error: result.error } : {}) }
  return { ok: true, answer: result.text.slice(0, 300), ms: result.ms, sawIt: new RegExp(`\\b${colour.name}\\b`, 'i').test(result.text) }
}
