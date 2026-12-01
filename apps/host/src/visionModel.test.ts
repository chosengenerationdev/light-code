import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { solidColourPng } from '@light-code/core'

import { startServer, type RunningServer } from './server.js'

/**
 * The vision model, end to end, on a running host - asked for: GLM writes the code and sees no images, Qwen sees them,
 * so GLM should be able to act on an image the user attaches.
 *
 * One stand-in serves both models on loopback. `glm-5.3` (text-only by the capability table) is scripted: given the
 * saved path it calls look_at_image, then answers with what it was told. `qwen-vl` reads images: it answers "E1042"
 * when asked a question, and WRONG when asked to check an answer (so the Anti Hallucinator's check finds a fault).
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
type Body = { model: string; messages: { role: string; content: unknown; tool_calls?: unknown }[]; tools?: { function: { name: string } }[] }

function sse(response: import('node:http').ServerResponse, chunks: object[]): void {
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`)
  response.end('data: [DONE]\n\n')
}

const text = (content: unknown): string =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? '').join('') : ''

async function standIn(): Promise<{ baseUrl: string; chat: Body[]; vision: Body[] }> {
  const chat: Body[] = []
  const vision: Body[] = []
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (!(request.url ?? '').endsWith('/chat/completions')) {
        response.writeHead(404).end()
        return
      }
      const body = JSON.parse(raw) as Body
      if (body.model === 'qwen-vl') {
        vision.push(body)
        const asked = text(body.messages.at(-1)?.content)
        const reply = asked.includes('Is every detail in the answer correct?') ? 'WRONG\nThe red box says E1024.' : 'The red box says E1042.'
        sse(response, [{ choices: [{ delta: { content: reply } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }])
        return
      }
      chat.push(body)
      const last = body.messages.at(-1)
      // gpt-4o is a main model that sees images: it hands the saved path to the tester.
      if (body.model === 'gpt-4o') {
        if (last?.role === 'user') {
          const saved = /(\S+\.png)/.exec(text(last.content))?.[1]?.replace(/[.,)]+$/, '') ?? 'missing.png'
          sse(response, [
            { choices: [{ delta: { tool_calls: [{ index: 0, id: 'ask1', type: 'function', function: { name: 'ask_agent', arguments: JSON.stringify({ role: 'tester', question: `What error code is shown in ${saved}?` }) } }] } }] },
            { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
          ])
          return
        }
        sse(response, [{ choices: [{ delta: { content: 'Done.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }])
        return
      }
      if (last?.role === 'user') {
        const saved = /^- (.+\.png)$/m.exec(text(last.content))?.[1] ?? /(\S+\.png)/.exec(text(last.content))?.[1]?.replace(/[.,)?]+$/, '') ?? 'missing.png'
        sse(response, [
          { choices: [{ delta: { tool_calls: [{ index: 0, id: 'look1', type: 'function', function: { name: 'look_at_image', arguments: JSON.stringify({ path: saved, question: 'Transcribe the error code in the red box exactly.' }) } }] } }] },
          { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        ])
        return
      }
      sse(response, [{ choices: [{ delta: { content: 'The error is E1042.' } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] }])
    })
  })
  await new Promise<void>((resolve) => model?.listen(0, '127.0.0.1', () => resolve()))
  return { baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, chat, vision }
}

async function host(extra: Record<string, unknown> | ((workspace: string) => Record<string, unknown>), baseUrl: string): Promise<{ post: (m: object) => Promise<void>; until: (match: (m: Message) => boolean) => Promise<Message>; inbox: Message[] }> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-vision-data-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-vision-ws-'))
  folders.push(dataDir, workspace)
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(
    configFile,
    JSON.stringify({
      profiles: [
        { id: 'glm', label: 'GLM', wireFormat: 'openai', baseUrl, model: 'glm-5.3', auth: { type: 'none' } },
        { id: 'qwen', label: 'Qwen', wireFormat: 'openai', baseUrl, model: 'qwen-vl', auth: { type: 'none' } },
        { id: 'gpt', label: 'GPT', wireFormat: 'openai', baseUrl, model: 'gpt-4o', auth: { type: 'none' } },
      ],
      activeProfileId: 'glm',
      ...(typeof extra === 'function' ? extra(workspace) : extra),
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
  const until = async (match: (message: Message) => boolean): Promise<Message> => {
    const deadline = Date.now() + 30_000
    for (;;) {
      const found = inbox.find(match)
      if (found !== undefined) return found
      if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => m.type).join(', ')}`)
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  return { post, until, inbox }
}

const screenshot = { mediaType: 'image/png', data: solidColourPng([220, 30, 30], 8).toString('base64'), name: 'error.png' }

describe('the vision model', () => {
  it('lets a text-only chat model act on an attached image through look_at_image', async () => {
    const { baseUrl, chat, vision } = await standIn()
    const { post, until } = await host({ visionModel: { profileId: 'qwen' } }, baseUrl)
    await post({ type: 'requestProfiles' })
    // Attaching is offered although GLM cannot see images.
    expect((await until((m) => m.type === 'capabilities'))['supportsVision']).toBe(true)

    await post({ type: 'sendMessage', text: 'Fix the error shown in this screenshot.', images: [screenshot] })
    const approval = await until((m) => m.type === 'approvalRequest')
    expect(approval['toolName']).toBe('look_at_image')
    await post({ type: 'approvalResponse', id: approval['id'], decision: 'approve' })
    await until((m) => m.type === 'done')

    // GLM never received the picture: it was told where it is saved, and offered look_at_image.
    const first = chat[0]!
    const userText = text(first.messages.find((m) => m.role === 'user')?.content)
    expect(JSON.stringify(first.messages)).not.toContain('image_url')
    expect(userText).toContain('The user attached 1 image(s)')
    expect(userText).toContain('look_at_image')
    expect(first.tools?.some((tool) => tool.function.name === 'look_at_image')).toBe(true)
    const saved = /^- (.+\.png)$/m.exec(userText)?.[1]
    expect(saved).toBeDefined()
    expect(await fs.readFile(saved!)).toEqual(Buffer.from(screenshot.data, 'base64'))

    // Qwen was shown the picture with GLM's question, and its words went back to GLM as the tool result.
    expect(JSON.stringify(vision[0]?.messages)).toContain('image_url')
    expect(text(vision[0]?.messages.at(-1)?.content)).toContain('Transcribe the error code')
    const toolResult = chat[1]?.messages.find((m) => m.role === 'tool')
    expect(text(toolResult?.content)).toContain('The red box says E1042.')
  })

  it('offers nothing new without a vision model', async () => {
    const { baseUrl, chat, vision } = await standIn()
    const { post, until } = await host({}, baseUrl)
    await post({ type: 'requestProfiles' })
    expect((await until((m) => m.type === 'capabilities'))['supportsVision']).toBe(false)
    await post({ type: 'sendMessage', text: 'Hello' })
    await until((m) => m.type === 'done')
    expect(chat[0]?.tools?.some((tool) => tool.function.name === 'look_at_image')).toBe(false)
    expect(vision).toEqual([])
  })

  it('Test vision model shows it a coloured square', async () => {
    const { baseUrl, vision } = await standIn()
    const { post, until } = await host({ visionModel: { profileId: 'qwen' } }, baseUrl)
    await post({ type: 'requestVisionModel' })
    const panel = await until((m) => m.type === 'visionModel')
    expect(panel['label']).toBe('Qwen')
    expect(panel['chatSeesImages']).toBe(false)
    await post({ type: 'testVisionModel' })
    const result = (await until((m) => m.type === 'visionModelTest'))['result'] as { ok: boolean; sawIt: boolean }
    expect(result.ok).toBe(true)
    // The stand-in answers about a red box whatever it is shown; whether that matches depends on the colour drawn.
    expect(typeof result.sawIt).toBe('boolean')
    expect(JSON.stringify(vision[0]?.messages)).toContain('data:image/png;base64,')
  })

  it('lets a text-only specialist read an image the main model could see', async () => {
    const { baseUrl, chat, vision } = await standIn()
    const { post, until } = await host(
      (workspace) => ({
        activeProfileId: 'gpt',
        visionModel: { profileId: 'qwen' },
        agents: { roles: { tester: { kind: 'profile', profileId: 'glm' } } },
        approvals: { [workspace]: { autoApprove: { read: true } } },
      }),
      baseUrl,
    )
    await post({ type: 'sendMessage', text: 'What does this error mean?', images: [screenshot] })
    await until((m) => m.type === 'done')

    // The main model saw the picture, and was given its saved path for specialists.
    const main = chat.find((body) => body.model === 'gpt-4o')!
    const mainUser = main.messages.find((m) => m.role === 'user')
    expect(JSON.stringify(mainUser?.content)).toContain('image_url')
    expect(JSON.stringify(mainUser?.content)).toContain('also saved, for specialists')

    // The tester (GLM, no images) had look_at_image, used it on that path, and Qwen read the picture.
    const tester = chat.find((body) => body.model === 'glm-5.3')!
    expect(tester.tools?.some((tool) => tool.function.name === 'look_at_image')).toBe(true)
    expect(vision.length).toBeGreaterThan(0)
    expect(JSON.stringify(vision[0]?.messages)).toContain('image_url')
    const testerAfter = chat.filter((body) => body.model === 'glm-5.3').find((body) => body.messages.some((m) => m.role === 'tool'))
    expect(text(testerAfter?.messages.find((m) => m.role === 'tool')?.content)).toContain('The red box says E1042.')
  })
})
