import fs from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * A provider and model for one chat only. Asked for: "when I choose a provider and model, it reflects in all the chats
 * in fire code, is it possible if I want to use a certain model and provider only in a certain chat".
 *
 * Two running hosts on one config file, each with its own data folder - what two Fire Code chats are.
 */

const running = new Set<RunningServer>()
let model: Server | undefined
const folders: string[] = []

afterEach(async () => {
  for (const each of running) await each.close()
  running.clear()
  await new Promise<void>((resolve) => (model === undefined ? resolve() : model.close(() => resolve())))
  model = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

async function folder(name: string): Promise<string> {
  const made = await fs.mkdtemp(path.join(os.tmpdir(), `lc-chatmodel-${name}-`))
  folders.push(made)
  return made
}

/** Answers every message, remembering the address and model each chat request was sent to. */
async function standInModel(): Promise<{ origin: string; asked: string[] }> {
  const asked: string[] = []
  model = createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk: Buffer) => (raw += chunk.toString('utf8')))
    request.on('end', () => {
      if (request.url?.endsWith('/chat/completions') !== true) {
        response.writeHead(404).end()
        return
      }
      asked.push(`${request.url.split('/')[1] ?? ''} ${String((JSON.parse(raw) as { model: string }).model)}`)
      response.writeHead(200, { 'Content-Type': 'text/event-stream' })
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Noted.' } }] })}\n\n`)
      response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`)
      response.end('data: [DONE]\n\n')
    })
  })
  await new Promise<void>((resolve) => model!.listen(0, '127.0.0.1', () => resolve()))
  return { origin: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}`, asked }
}

async function start(dataDir: string, workspace: string, configFile: string) {
  const server = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  running.add(server)
  const url = server.url
  const inbox: Message[] = []
  const poll = async (): Promise<void> => {
    inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
  }
  /** The first matching message from `from` on. */
  const until = async (match: (message: Message) => boolean, from = 0): Promise<Message> => {
    const deadline = Date.now() + 20_000
    for (;;) {
      const found = inbox.slice(from).find(match)
      if (found !== undefined) return found
      if (Date.now() > deadline) throw new Error(`timed out; saw ${inbox.map((m) => m.type).join(', ')}`)
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 40))
    }
  }
  const post = async (message: object): Promise<number> => {
    const from = inbox.length
    const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
    expect(response.status).toBe(202)
    return from
  }
  await until((m) => m.type === 'taskRestored')
  return {
    post,
    until,
    /** Sends a message and waits for the reply to end. */
    async say(text: string): Promise<void> {
      await until((m) => m.type === 'done', await post({ type: 'sendMessage', text }))
    },
    async close(): Promise<void> {
      running.delete(server)
      await server.close()
    },
  }
}

describe('a provider and model for one chat only', () => {
  it('is used by that chat alone, through restarts and new conversations, and never written to the shared settings', async () => {
    const { origin, asked } = await standInModel()
    const [one, two, workspace, settings] = [await folder('one'), await folder('two'), await folder('ws'), await folder('cfg')]
    const configFile = path.join(settings, 'config.json')
    const profiles = [
      { id: 'a', label: 'A', wireFormat: 'openai', baseUrl: `${origin}/a/v1`, model: 'shared', auth: { type: 'none' } },
      { id: 'b', label: 'B', wireFormat: 'openai', baseUrl: `${origin}/b/v1`, model: 'b-own', auth: { type: 'none' } },
    ]
    await fs.writeFile(configFile, JSON.stringify({ profiles, activeProfileId: 'a', modeId: 'ask' }))
    const saved = async (): Promise<{ profiles: unknown; activeProfileId: string }> => JSON.parse(await fs.readFile(configFile, 'utf8')) as never

    let first = await start(one, workspace, configFile)
    const second = await start(two, workspace, configFile)

    // Chosen before anything is sent; the saved profiles are reported as they are, for Settings.
    const from = await first.post({ type: 'setChatModel', value: { profileId: 'b', model: 'special' } })
    expect(await first.until((m) => m.type === 'profiles' && m['chatModel'] !== undefined, from)).toMatchObject({ activeProfileId: 'a', chatModel: { profileId: 'b', model: 'special' }, profiles: [{ model: 'shared' }, { model: 'b-own' }] })

    // A restart before the first message keeps it.
    await first.close()
    first = await start(one, workspace, configFile)
    await first.until((m) => m.type === 'profiles' && m['chatModel'] !== undefined)
    await first.say('One.')
    expect(asked.at(-1)).toBe('b special')
    await second.say('Two.')
    expect(asked.at(-1)).toBe('a shared')

    // The other chat changing the shared model does not reach this one.
    await second.until((m) => m.type === 'capabilities', await second.post({ type: 'setProfileModel', id: 'a', model: 'shared-2' }))
    await second.say('Three.')
    expect(asked.at(-1)).toBe('a shared-2')
    await first.say('Four.')
    expect(asked.at(-1)).toBe('b special')

    // Images and Thinking set here are this model's; the shared profile is not touched.
    const thinking = await first.post({ type: 'setModelThinking', level: 'high' })
    expect(await first.until((m) => m.type === 'capabilities' && m['thinkingLevel'] !== undefined, thinking)).toMatchObject({ thinkingLevel: 'high' })
    expect(await saved()).toMatchObject({ activeProfileId: 'a', profiles: [{ ...profiles[0], model: 'shared-2' }, profiles[1]] })
    expect(((await saved()).profiles as object[])[1]).toEqual(profiles[1])

    // A new conversation in the chat keeps it, and so does a restart after a message.
    await first.until((m) => m.type === 'taskRestored', await first.post({ type: 'newTask' }))
    await first.say('Five.')
    expect(asked.at(-1)).toBe('b special')
    await first.close()
    first = await start(one, workspace, configFile)
    await first.say('Six.')
    expect(asked.at(-1)).toBe('b special')

    // Unticked: the shared choice again, as it is now.
    const off = await first.post({ type: 'setChatModel', value: null })
    await first.until((m) => m.type === 'profiles' && m['chatModel'] === undefined, off)
    await first.until((m) => m.type === 'capabilities', off)
    await first.say('Seven.')
    expect(asked.at(-1)).toBe('a shared-2')
  }, 90_000)
})
