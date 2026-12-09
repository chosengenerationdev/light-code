import { describe, expect, it } from 'vitest'
import type { HttpClient, HttpRequestOptions, HttpResponse } from '../platform/http.js'
import { NoAuthStrategy } from '../providers/auth/apiKey.js'
import type { ChatProvider, ProviderProfile, StreamChunk } from '../providers/types.js'
import { readTranscript, silentWav, tidyPrompt, transcribe, type SpeechModel } from './speech.js'

const profile = (baseUrl: string): ProviderProfile => ({ id: 's', label: 'Speech', wireFormat: 'openai', baseUrl, model: 'gemma-4-e4b', auth: { type: 'none' } })

function server(answer: (url: string, options: HttpRequestOptions) => { status: number; body: unknown }): { http: HttpClient; calls: { url: string; options: HttpRequestOptions }[] } {
  const calls: { url: string; options: HttpRequestOptions }[] = []
  const http: HttpClient = {
    async request(url: string, options: HttpRequestOptions = {}): Promise<HttpResponse> {
      calls.push({ url, options })
      const reply = answer(url, options)
      const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body)
      return { status: reply.status, headers: {}, text: async () => text, json: async <T>() => JSON.parse(text) as T, body: null }
    },
  }
  return { http, calls }
}

const model = (http: HttpClient, baseUrl: string, extra: Partial<SpeechModel> = {}): SpeechModel => ({
  profile: profile(baseUrl),
  http,
  auth: new NoAuthStrategy(),
  label: 'Speech',
  ...extra,
})

describe('transcribing a recording', () => {
  it('asks /audio/transcriptions with the WAV as a file and the model named', async () => {
    const { http, calls } = server(() => ({ status: 200, body: { text: ' Fix the failing test ' } }))
    const heard = await transcribe(model(http, 'https://a.example/v1'), silentWav(1))
    expect(heard).toMatchObject({ ok: true, text: 'Fix the failing test', via: 'transcriptions' })
    expect(calls[0]?.url).toBe('https://a.example/v1/audio/transcriptions')
    expect(String(calls[0]?.options.headers?.['Content-Type'])).toMatch(/^multipart\/form-data; boundary=/)
    const body = new TextDecoder().decode(calls[0]?.options.bodyBytes)
    expect(body).toContain('filename="speech.wav"')
    expect(body).toContain('name="model"\r\n\r\ngemma-4-e4b')
    expect(body).toContain('RIFF')
  })

  it('falls back to chat completions with the audio when there is no transcription endpoint, and remembers', async () => {
    const { http, calls } = server((url) =>
      url.endsWith('/audio/transcriptions') ? { status: 404, body: 'not found' } : { status: 200, body: { choices: [{ message: { content: 'Open the pricing report' } }] } },
    )
    const first = await transcribe(model(http, 'https://b.example/v1', { language: 'en' }), silentWav(1))
    expect(first).toMatchObject({ ok: true, text: 'Open the pricing report', via: 'chat' })
    const chat = JSON.parse(String(calls[1]?.options.body)) as { messages: { content: { type: string; input_audio?: { format: string; data: string } }[] }[] }
    const audio = chat.messages[0]?.content.find((part) => part.type === 'input_audio')
    expect(audio?.input_audio?.format).toBe('wav')
    expect(Buffer.from(audio?.input_audio?.data ?? '', 'base64').subarray(0, 4).toString()).toBe('RIFF')
    expect(JSON.stringify(chat)).toContain('The language is \\"en\\"')
    // Remembered: the next goes straight to chat.
    await transcribe(model(http, 'https://b.example/v1'), silentWav(1))
    expect(calls.slice(2).map((call) => call.url)).toEqual(['https://b.example/v1/chat/completions'])
  })

  it('says plainly when the model does not understand speech at all', async () => {
    const { http } = server(() => ({ status: 400, body: 'audio input is not supported for this model' }))
    const heard = await transcribe(model(http, 'https://c.example/v1'), silentWav(1))
    expect(heard.ok).toBe(false)
    expect(heard.error).toContain('Is this a model that understands speech')
    expect(heard.error).toContain('audio input is not supported')
  })

  it('uses only the chosen shape when one is set', async () => {
    const { http, calls } = server(() => ({ status: 404, body: 'nope' }))
    const heard = await transcribe(model(http, 'https://d.example/v1', { endpoint: 'transcriptions' }), silentWav(1))
    expect(heard.ok).toBe(false)
    expect(calls).toHaveLength(1)
  })

  it('refuses a recording past the limit without sending it', async () => {
    const { http, calls } = server(() => ({ status: 200, body: { text: 'x' } }))
    const heard = await transcribe(model(http, 'https://e.example/v1'), new Uint8Array(13 * 1024 * 1024))
    expect(heard.ok).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('reads the words from either shape, without a thinking block', () => {
    expect(readTranscript('{"text":"hello"}')).toBe('hello')
    expect(readTranscript('{"choices":[{"message":{"content":"<think>hm</think>hello there"}}]}')).toBe('hello there')
    expect(readTranscript('{"choices":[{"message":{"content":[{"type":"text","text":"a"},{"type":"text","text":"b"}]}}]}')).toBe('ab')
    expect(readTranscript('not json')).toBeUndefined()
  })
})

describe('tidying what was said into a request', () => {
  const provider = (reply: StreamChunk[]): ChatProvider => ({
    async *streamChat() {
      for (const chunk of reply) yield chunk
    },
  })
  it('returns the chat model\'s request', async () => {
    const tidied = await tidyPrompt(provider([{ type: 'text', text: 'Fix the failing date test in billing.' }]), 'um so the uh date test in billing fails can you fix it')
    expect(tidied).toEqual({ text: 'Fix the failing date test in billing.', tidied: true })
  })
  it('keeps the words as spoken when the chat model fails', async () => {
    const tidied = await tidyPrompt(provider([{ type: 'error', error: 'HTTP 500' }]), 'the words')
    expect(tidied).toMatchObject({ text: 'the words', tidied: false, error: 'HTTP 500' })
  })
})
