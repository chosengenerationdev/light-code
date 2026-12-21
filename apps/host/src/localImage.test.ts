import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Asked for: pictures in the chat ("when a screen is captured if it wants to show it to me, it should be able to
 * display it in the chat") and in skills. The page asks the host for a picture on disk; the host reads it under
 * read_file's rules and answers with a data URI, or says why not.
 */
let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

describe('pictures read for the page', () => {
  it("reads a workspace picture and a skill's picture, and refuses one outside every folder", async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-img-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-img-ws-'))
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-img-out-'))
    folders.push(dataDir, workspace, outside)
    await fs.mkdir(path.join(workspace, 'shots'))
    await fs.writeFile(path.join(workspace, 'shots', 'one.png'), PNG)
    await fs.writeFile(path.join(outside, 'secret.png'), PNG)
    const skillDir = path.join(workspace, '.lightcode', 'skills', 'tour')
    await fs.mkdir(path.join(skillDir, 'images'), { recursive: true })
    await fs.writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: tour\ndescription: The tour\n---\n\n![Step](images/s.png)\n')
    await fs.writeFile(path.join(skillDir, 'images', 's.png'), PNG)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(configFile, JSON.stringify({}))
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      const response = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
      inbox.push(...((await response.json()) as { messages: Message[] }).messages)
    }
    const ask = async (message: object, wanted: (m: Message) => boolean): Promise<Message> => {
      inbox.length = 0
      await poll()
      inbox.length = 0
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
      const deadline = Date.now() + 20_000
      for (;;) {
        await poll()
        const found = inbox.find(wanted)
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error(`no answer to ${JSON.stringify(message)}`)
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    const inside = await ask({ type: 'requestLocalImage', src: 'shots/one.png' }, (m) => m.type === 'localImage')
    expect(inside['dataUri']).toBe(`data:image/png;base64,${PNG.toString('base64')}`)

    const refused = await ask({ type: 'requestLocalImage', src: path.join(outside, 'secret.png') }, (m) => m.type === 'localImage')
    expect(refused['dataUri']).toBeUndefined()
    expect(String(refused['problem'])).not.toBe('')

    // Skills load on the first settings read; the preview's text, then its picture by the skill's folder.
    await ask({ type: 'requestSkills' }, (m) => m.type === 'skills')
    const body = await ask({ type: 'requestSkillBody', skill: 'tour' }, (m) => m.type === 'skillBody')
    expect(body['body']).toContain('![Step](images/s.png)')
    const fromSkill = await ask({ type: 'requestLocalImage', src: 'images/s.png', skill: 'tour' }, (m) => m.type === 'localImage')
    expect(fromSkill['dataUri']).toMatch(/^data:image\/png;base64,/)
    const escape = await ask({ type: 'requestLocalImage', src: '../../../../shots/one.png', skill: 'tour' }, (m) => m.type === 'localImage')
    expect(escape['dataUri']).toBeUndefined()
  }, 60_000)
})
