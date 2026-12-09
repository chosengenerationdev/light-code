/**
 * Speech to text: what the user says into the microphone becomes text in the message box (Settings → Agents →
 * Speech model).
 *
 * Asked for: "detect the microphone connected and use the voice input to prepare the prompt, or a model can listen to
 * complete voice from user and prepare a proper prompt out of it". The panel records (16 kHz mono WAV - every speech
 * server reads it) and the host asks the speech model, through the one HttpClient to the profile the user chose
 * (invariants 2 and 3), in one of the two shapes OpenAI-compatible servers offer:
 *
 * - `/audio/transcriptions` (Whisper's shape; vLLM serves it for its speech models), multipart with the file;
 * - chat completions with the audio as an `input_audio` part (vLLM for Gemma 4 E2B/E4B, Qwen Omni and other audio
 *   models), asked to write down exactly what was said.
 *
 * Automatic tries the first and, when the server has no such endpoint, the second - remembered per base URL. The text is
 * put in the message box for the user to read: it is never sent on its own, because a misheard word must not become an
 * action. Optionally the chat model tidies it into a clear prompt first (`tidyPrompt`).
 */
import { multipartBody } from '../atlassian/uploads.js'
import type { HttpClient } from '../platform/http.js'
import type { AuthStrategy, ChatProvider, ProviderProfile } from '../providers/types.js'

export type SpeechEndpoint = 'auto' | 'transcriptions' | 'chat'

export interface SpeechModel {
  profile: ProviderProfile
  http: HttpClient
  auth: AuthStrategy
  /** "Profile · model", for messages. */
  label: string
  endpoint?: SpeechEndpoint | undefined
  /** A language hint for the transcription ("en", "de"), when the user set one. */
  language?: string | undefined
}

export interface Transcription {
  ok: boolean
  text: string
  error?: string
  /** Which shape answered. */
  via?: 'transcriptions' | 'chat'
  ms: number
}

/** Longest recording accepted: five minutes of 16 kHz mono 16-bit WAV is about 9.6 MB. */
export const MAX_SPEECH_SECONDS = 300
export const MAX_SPEECH_BYTES = 12 * 1024 * 1024

/** Servers with no `/audio/transcriptions`: asked through chat completions from then on. */
const CHAT_ONLY = new Set<string>()

const TRANSCRIBE_INSTRUCTION =
  'Transcribe this recording exactly as spoken, in the language spoken. Write only the words - no introduction, no ' +
  'notes, no quotation marks. Leave out filler sounds such as "um". If nothing intelligible is said, reply with nothing.'

function baseOf(profile: ProviderProfile): string {
  return profile.baseUrl.replace(/\/+$/, '')
}

/** A thinking model's reasoning, when its server leaves it in the text. */
function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^[\s\S]*?<\/think>/i, '').trim()
}

/** The words from an answer of either shape. */
export function readTranscript(text: string): string | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const record = parsed as Record<string, unknown>
  if (typeof record['text'] === 'string') return record['text'].trim()
  const choice = (record['choices'] as { message?: { content?: unknown } }[] | undefined)?.[0]?.message?.content
  if (typeof choice === 'string') return stripThinking(choice)
  if (Array.isArray(choice)) {
    return stripThinking(choice.map((part: { text?: unknown }) => (typeof part.text === 'string' ? part.text : '')).join(''))
  }
  return undefined
}

/** One recording to text. Never throws. */
export async function transcribe(
  model: SpeechModel,
  wav: Uint8Array,
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Transcription> {
  const started = Date.now()
  if (wav.length > MAX_SPEECH_BYTES) {
    return { ok: false, text: '', error: `The recording is too long (over ${String(MAX_SPEECH_SECONDS / 60)} minutes).`, ms: 0 }
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort('timeout'), options.timeoutMs ?? 120_000)
  const onAbort = (): void => controller.abort('cancelled')
  options.signal?.addEventListener('abort', onAbort, { once: true })
  const base = baseOf(model.profile)
  const endpoint = model.endpoint ?? 'auto'

  const send = async (url: string, init: { headers: Record<string, string>; body?: string; bodyBytes?: Uint8Array }): Promise<{ status: number; text: string }> => {
    const once = async (): Promise<{ status: number; text: string }> => {
      const headers = await model.auth.resolveHeaders()
      const tls = await model.auth.tls?.()
      const response = await model.http.request(url, {
        method: 'POST',
        headers: { ...headers, ...model.profile.headers, ...init.headers },
        ...(init.bodyBytes !== undefined ? { bodyBytes: init.bodyBytes } : {}),
        ...(init.body !== undefined ? { body: init.body } : {}),
        signal: controller.signal,
        ...(tls !== undefined ? { tls } : {}),
      })
      return { status: response.status, text: await response.text() }
    }
    let answer = await once()
    if (answer.status === 401 && model.auth.onUnauthorized !== undefined && (await model.auth.onUnauthorized())) answer = await once()
    return answer
  }

  const viaTranscriptions = async (): Promise<{ status: number; text: string }> => {
    const form = multipartBody(
      { name: 'speech.wav', bytes: wav, contentType: 'audio/wav' },
      { model: model.profile.model, response_format: 'json', ...(model.language !== undefined && model.language !== '' ? { language: model.language } : {}) },
    )
    return send(`${base}/audio/transcriptions`, { headers: { 'Content-Type': form.contentType }, bodyBytes: form.bytes })
  }
  const viaChat = async (): Promise<{ status: number; text: string }> => {
    const body = {
      model: model.profile.model,
      stream: false,
      temperature: 0,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'input_audio', input_audio: { data: Buffer.from(wav).toString('base64'), format: 'wav' } },
            { type: 'text', text: model.language !== undefined && model.language !== '' ? `${TRANSCRIBE_INSTRUCTION} The language is "${model.language}".` : TRANSCRIBE_INSTRUCTION },
          ],
        },
      ],
    }
    return send(`${base}/chat/completions`, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  }

  const finish = (answer: { status: number; text: string }, via: 'transcriptions' | 'chat', url: string): Transcription => {
    if (answer.status >= 400) {
      return { ok: false, text: '', via, error: `${model.label} at ${url} answered HTTP ${String(answer.status)}: ${answer.text.slice(0, 400)}`, ms: Date.now() - started }
    }
    const words = readTranscript(answer.text)
    if (words === undefined) return { ok: false, text: '', via, error: `${model.label} answered, but not with text Light Code could read: ${answer.text.slice(0, 300)}`, ms: Date.now() - started }
    return { ok: true, text: words, via, ms: Date.now() - started }
  }

  try {
    if (endpoint === 'chat' || (endpoint === 'auto' && CHAT_ONLY.has(base))) return finish(await viaChat(), 'chat', `${base}/chat/completions`)
    const first = await viaTranscriptions()
    // Automatic only: a server with no transcription endpoint (or one refusing it for this model) is asked through chat.
    if (endpoint === 'auto' && (first.status === 404 || first.status === 405 || first.status === 400 || first.status === 422 || first.status === 501)) {
      const second = await viaChat()
      if (second.status < 400) CHAT_ONLY.add(base)
      if (second.status >= 400) {
        return {
          ok: false,
          text: '',
          error:
            `${model.label} could not transcribe: ${base}/audio/transcriptions answered HTTP ${String(first.status)}, and chat completions with the ` +
            `audio answered HTTP ${String(second.status)}: ${second.text.slice(0, 300)}. Is this a model that understands speech ` +
            '(Whisper, Gemma 4 E2B/E4B, a Qwen Omni or Audio model)?',
          ms: Date.now() - started,
        }
      }
      return finish(second, 'chat', `${base}/chat/completions`)
    }
    return finish(first, 'transcriptions', `${base}/audio/transcriptions`)
  } catch (error) {
    const reason = controller.signal.reason === 'timeout' ? `${model.label} did not answer in time.` : error instanceof Error ? error.message : String(error)
    return { ok: false, text: '', error: reason, ms: Date.now() - started }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}

const TIDY_SYSTEM =
  'You turn what someone said aloud into a clear written request for a coding assistant. Keep every fact, name, file, ' +
  'number and requirement they gave; drop filler, repetition and false starts; follow their corrections ("no, the other ' +
  'one"). Write it as they would have typed it, in the first person, as a request - not an answer. Reply with the ' +
  'request alone.'

/** The transcript tidied into a written request by the chat model, or the transcript unchanged if that fails. */
export async function tidyPrompt(provider: ChatProvider, transcript: string, signal?: AbortSignal): Promise<{ text: string; tidied: boolean; error?: string }> {
  let text = ''
  try {
    for await (const chunk of provider.streamChat(
      [
        { role: 'system', content: TIDY_SYSTEM },
        { role: 'user', content: transcript },
      ],
      signal !== undefined ? { signal } : {},
    )) {
      if (chunk.type === 'text') text += chunk.text
      if (chunk.type === 'error') return { text: transcript, tidied: false, error: chunk.error }
    }
  } catch (error) {
    return { text: transcript, tidied: false, error: error instanceof Error ? error.message : String(error) }
  }
  const cleaned = stripThinking(text)
  return cleaned.length > 0 ? { text: cleaned, tidied: true } : { text: transcript, tidied: false }
}

/** A short silent WAV, for Test speech model: proves the endpoint accepts audio without needing anyone to speak. */
export function silentWav(seconds = 1, sampleRate = 16_000): Uint8Array {
  const samples = Math.round(seconds * sampleRate)
  const buffer = new Uint8Array(44 + samples * 2)
  const view = new DataView(buffer.buffer)
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples * 2, true)
  return buffer
}
