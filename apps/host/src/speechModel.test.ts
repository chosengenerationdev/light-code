import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { silentWav } from '@light-code/core'

import { startServer, type RunningServer } from './server.js'

/**
 * Speech to text, on a running host. Asked for: a microphone button under the message box that turns what is said into
 * the prompt, with a speech model set under Agents.
 *
 * One stand-in serves an audio model with no /audio/transcriptions (as vLLM serves Gemma 4 E4B: chat completions with an
 * input_audio part) and the chat model that tidies. Checked: the button is offered once a speech model is set; a
 * recording comes back as text; with Tidy on, the chat model's rewrite comes back instead; the page may use the
 * microphone, and only its own.
 */

let running: RunningServer | undefined
let model: Server | undefined
const folders: string[] = []

afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (model === undefined ? resolve() : model.close(() => resolve())))
  model = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

async function standIn(): Promise<{ baseUrl: string; audio: unknown[] }> {
  const audio: unknown[] = []
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      const url = request.url ?? ''
      if (url.endsWith('/audio/transcriptions')) {
        response.writeHead(404).end('no transcription endpoint')
        return
      }
      if (!url.endsWith('/chat/completions')) {
        response.writeHead(404).end()
        return
      }
      const body = JSON.parse(raw) as { model: string; stream?: boolean; messages: { content: unknown }[] }
      if (body.model === 'gemma-4-e4b') {
        audio.push(body.messages[0]?.content)
        response.writeHead(200, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ choices: [{ message: { content: 'um so the date test in billing fails can you fix it' } }] }))
        return
      }
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Fix the failing date test in billing.' } }] })}\n\n`)
      response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
  return { baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, audio }
}

async function host(baseUrl: string, speech: Record<string, unknown> | undefined) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-speech-data-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-speech-ws-'))
  folders.push(dataDir, workspace)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      profiles: [
        { id: 'glm', label: 'GLM', wireFormat: 'openai', baseUrl, model: 'glm-5.3', auth: { type: 'none' } },
        { id: 'e4b', label: 'Gemma E4B', wireFormat: 'openai', baseUrl, model: 'gemma-4-e4b', auth: { type: 'none' } },
      ],
      activeProfileId: 'glm',
      ...(speech !== undefined ? { speechModel: speech } : {}),
    }),
  )
  running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  const url = running.url
  const inbox: Message[] = []
  const poll = async (): Promise<void> => {
    inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
  }
  await poll()
  const post = async (message: object): Promise<void> => {
    const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
    expect(response.status).toBe(202)
  }
  const until = async (match: (m: Message) => boolean): Promise<Message> => {
    const deadline = Date.now() + 30_000
    for (;;) {
      const found = inbox.find(match)
      if (found !== undefined) return found
      if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => m.type).join(', ')}`)
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  return { url, post, until }
}

const recording = Buffer.from(silentWav(2)).toString('base64')

describe('speech to text', () => {
  it('turns a recording into text for the message box', async () => {
    const { baseUrl, audio } = await standIn()
    const { post, until } = await host(baseUrl, { profileId: 'e4b' })
    await post({ type: 'requestProfiles' })
    expect((await until((m) => m.type === 'capabilities'))['speechReady']).toBe(true)

    await post({ type: 'transcribeAudio', id: 'r1', data: recording })
    const answer = await until((m) => m.type === 'transcription' && m['id'] === 'r1')
    expect(answer['text']).toBe('um so the date test in billing fails can you fix it')
    expect(answer['tidied']).toBeUndefined()
    expect(JSON.stringify(audio[0])).toContain('"input_audio"')
  })

  it('tidies it into a request with the chat model when asked', async () => {
    const { baseUrl } = await standIn()
    const { post, until } = await host(baseUrl, { profileId: 'e4b', tidy: true })
    await post({ type: 'transcribeAudio', id: 'r2', data: recording })
    const answer = await until((m) => m.type === 'transcription' && m['id'] === 'r2')
    expect(answer).toMatchObject({ text: 'Fix the failing date test in billing.', tidied: true })
  })

  it('offers nothing without a speech model, and says why if asked', async () => {
    const { baseUrl } = await standIn()
    const { post, until } = await host(baseUrl, undefined)
    await post({ type: 'requestProfiles' })
    expect((await until((m) => m.type === 'capabilities'))['speechReady']).toBe(false)
    await post({ type: 'transcribeAudio', id: 'r3', data: recording })
    expect(String((await until((m) => m.type === 'transcription' && m['id'] === 'r3'))['error'])).toContain('No speech model')
  })

  it('lets its own page use the microphone, and nothing else', async () => {
    const { baseUrl } = await standIn()
    const { url } = await host(baseUrl, undefined)
    const response = await fetch(`${url}/`, { headers: { Origin: url } })
    expect(response.headers.get('permissions-policy')).toContain('microphone=(self)')
    expect(response.headers.get('permissions-policy')).toContain('camera=()')
  })
})
