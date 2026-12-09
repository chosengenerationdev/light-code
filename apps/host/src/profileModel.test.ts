import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/** The model dropdown under the message box changes the profile's model, as Settings -> Providers does. */

let running: RunningServer | undefined
const folders: string[] = []

afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

describe('choosing the model under the message box', () => {
  it("changes the active profile's model and nothing else", async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', model: 'qwen3-32b', auth: { type: 'none' }, headers: { 'x-team': 'pricing' } }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [profile], activeProfileId: 'gw', ui: { fontSize: 15 } }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
    }
    await poll()
    const response = await fetch(`${url}/api/message`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: url },
      body: JSON.stringify({ type: 'setProfileModel', id: 'gw', model: 'gemini-4-pro' }),
    })
    expect(response.status).toBe(202)
    const deadline = Date.now() + 20_000
    let saved: { profiles: Record<string, unknown>[]; ui?: Record<string, unknown> } | undefined
    while (Date.now() < deadline) {
      saved = JSON.parse(await fs.readFile(configFile, 'utf8')) as typeof saved
      if (saved?.profiles[0]?.['model'] === 'gemini-4-pro') break
      await poll()
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    expect(saved?.profiles[0]).toEqual({ ...profile, model: 'gemini-4-pro' })
    // The appearance block is untouched by a profile change.
    expect(saved?.ui?.['fontSize']).toBe(15)
  }, 60_000)

  /*
   * Asked for: image support per model, not per provider - "some models under same providers may not support images".
   * The Images box beside the model picker sets it for the model that is selected, and it follows that model.
   */
  it('keeps the Images box per model, across switching models and back', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', model: 'qwen3.8-32b', auth: { type: 'none' } }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [profile], activeProfileId: 'gw' }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
    }
    const send = async (message: object): Promise<void> => {
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
    }
    /** The next capabilities message after now. */
    const capabilities = async (): Promise<Message> => {
      const from = inbox.length
      const deadline = Date.now() + 20_000
      for (;;) {
        const found = inbox.slice(from).find((m) => m.type === 'capabilities')
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error('no capabilities message')
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    await poll()

    // Qwen 3.8 reads images by the table; this deployment does not, so the box is unticked for it.
    void send({ type: 'requestProfiles' })
    expect(await capabilities()).toMatchObject({ modelSeesImages: true, imagesSetHere: false })
    void send({ type: 'setModelImages', value: false })
    expect(await capabilities()).toMatchObject({ modelSeesImages: false, imagesSetHere: true })

    // Another model on the same provider is not affected.
    void send({ type: 'setProfileModel', id: 'gw', model: 'qwen3.8-vl' })
    expect(await capabilities()).toMatchObject({ modelSeesImages: true, imagesSetHere: false })

    // Back to the first: its own setting is found again.
    void send({ type: 'setProfileModel', id: 'gw', model: 'qwen3.8-32b' })
    expect(await capabilities()).toMatchObject({ modelSeesImages: false, imagesSetHere: true })

    // Ticking it back to what the table says stores nothing.
    void send({ type: 'setModelImages', value: true })
    expect(await capabilities()).toMatchObject({ modelSeesImages: true, imagesSetHere: false })
    const saved = JSON.parse(await fs.readFile(configFile, 'utf8')) as { profiles: Record<string, unknown>[] }
    expect(saved.profiles[0]?.['modelCapabilities']).toBeUndefined()
    expect(saved.profiles[0]?.['modelOverrides']).toBeUndefined()
  }, 60_000)

  /*
   * Asked for: a Thinking slider beside the model picker, hidden for models with nothing to adjust, kept per model.
   */
  it('offers the Thinking slider by model, and keeps its level per model', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', model: 'glm-5.3', auth: { type: 'none' } }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [profile], activeProfileId: 'gw' }))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
    }
    const send = async (message: object): Promise<void> => {
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
    }
    const capabilities = async (): Promise<Message> => {
      const from = inbox.length
      const deadline = Date.now() + 20_000
      for (;;) {
        const found = inbox.slice(from).find((m) => m.type === 'capabilities')
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error('no capabilities message')
        await poll()
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    await poll()

    // GLM 5.3 always thinks, at Low, High or Max (Z.ai's levels); nothing is set yet.
    void send({ type: 'requestProfiles' })
    const first = await capabilities()
    expect(first['thinkingControl']).toBe('levels')
    expect(first['thinkingSteps']).toEqual(['low', 'high', 'max'])
    expect(first['thinkingLevel']).toBeUndefined()

    void send({ type: 'setModelThinking', level: 'max' })
    expect(await capabilities()).toMatchObject({ thinkingControl: 'levels', thinkingLevel: 'max' })
    // Only a level there is.
    void send({ type: 'setModelThinking', level: 'extreme' })

    // A model nothing knows still gets On or Off (asked for).
    void send({ type: 'setProfileModel', id: 'gw', model: 'gpt-4o' })
    expect(await capabilities()).toMatchObject({ thinkingControl: 'onoff', thinkingSteps: ['off', 'high'] })
    // One with nothing to adjust: the slider is hidden.
    void send({ type: 'setProfileModel', id: 'gw', model: 'deepseek-reasoner' })
    expect(await capabilities()).toMatchObject({ thinkingControl: 'none', thinkingSteps: [] })

    // A model with depths gets its own level; back on GLM its own is found again.
    void send({ type: 'setProfileModel', id: 'gw', model: 'gpt-5' })
    expect((await capabilities())['thinkingControl']).toBe('levels')
    void send({ type: 'setModelThinking', level: 'medium' })
    expect(await capabilities()).toMatchObject({ thinkingLevel: 'medium' })
    void send({ type: 'setProfileModel', id: 'gw', model: 'glm-5.3' })
    expect(await capabilities()).toMatchObject({ thinkingControl: 'levels', thinkingLevel: 'max' })

    // Model default sends nothing again.
    void send({ type: 'setModelThinking', level: null })
    expect((await capabilities())['thinkingLevel']).toBeUndefined()
    const saved = JSON.parse(await fs.readFile(configFile, 'utf8')) as { profiles: Record<string, unknown>[] }
    expect(saved.profiles[0]?.['thinking']).toBeUndefined()
    expect((saved.profiles[0]?.['modelThinking'] as Record<string, unknown>)['gpt-5']).toEqual({ level: 'medium' })
  }, 60_000)
  /*
   * Asked for: "remember it ... so that user dont have to reselect it ... at provider + selected model level". Two
   * codebases with their own config files (Fire Code's Copy/New) share one Windows user: a choice made in one is found
   * when the same provider and model is selected in the other.
   */
  it('remembers Images and Thinking for a provider and model across separate configs', async () => {
    const personalDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-personal-'))
    folders.push(personalDir)
    const profile = { id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', model: 'qwen3-32b', auth: { type: 'none' } }
    const start = async (configProfile: object) => {
      const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-data-'))
      const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-model-ws-'))
      folders.push(dataDir, workspace)
      const configFile = path.join(dataDir, 'config.json')
      await fs.writeFile(configFile, JSON.stringify({ profiles: [configProfile], activeProfileId: 'gw' }))
      const server = await startServer({ workspaceRoot: workspace, dataDir, configFile, personalDir, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
      const url = server.url
      const inbox: Message[] = []
      const poll = async (): Promise<void> => {
        inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
      }
      const send = async (message: object): Promise<void> => {
        const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
        expect(response.status).toBe(202)
      }
      const capabilities = async (): Promise<Message> => {
        const from = inbox.length
        const deadline = Date.now() + 20_000
        for (;;) {
          const found = inbox.slice(from).find((m) => m.type === 'capabilities')
          if (found !== undefined) return found
          if (Date.now() > deadline) throw new Error('no capabilities message')
          await poll()
          await new Promise((resolve) => setTimeout(resolve, 50))
        }
      }
      await poll()
      return { server, send, capabilities }
    }

    // First codebase: on qwen3-32b (text only by the table), the user ticks Images and picks High.
    const first = await start(profile)
    void first.send({ type: 'requestProfiles' })
    expect(await first.capabilities()).toMatchObject({ modelSeesImages: false })
    void first.send({ type: 'setModelImages', value: true })
    expect(await first.capabilities()).toMatchObject({ modelSeesImages: true, imagesSetHere: true })
    void first.send({ type: 'setModelThinking', level: 'high' })
    expect(await first.capabilities()).toMatchObject({ thinkingLevel: 'high' })
    await first.server.close()

    // Second codebase, its own config on another model of the same provider: selecting qwen3-32b finds both choices.
    const second = await start({ ...profile, model: 'glm-5.3' })
    running = second.server
    void second.send({ type: 'requestProfiles' })
    expect((await second.capabilities())['thinkingLevel']).toBeUndefined()
    void second.send({ type: 'setProfileModel', id: 'gw', model: 'qwen3-32b' })
    expect(await second.capabilities()).toMatchObject({ modelSeesImages: true, imagesSetHere: true, thinkingLevel: 'high' })
  }, 60_000)
})
