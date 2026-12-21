import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Asked for: export and import in the decision model's and the reranker's own sections. The panel asks for `only` its
 * section; the host answers with that section alone, tagged so the Providers tab's chooser does not show it.
 */
let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

type Message = { type: string } & Record<string, unknown>

describe("a seat's own export", () => {
  it('describes only the section asked for, and everything when nothing or nothing known is asked for', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-seat-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-seat-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        profiles: [{ id: 'd3', label: 'D3', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', auth: { type: 'none' }, model: 'vllm-sr-d3' }],
        activeProfileId: 'd3',
        decisionModel: { profileId: 'd3', model: 'vllm-sr-d3' },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const poll = async (): Promise<void> => {
      const response = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
      inbox.push(...((await response.json()) as { messages: Message[] }).messages)
    }
    const ask = async (message: object): Promise<Message> => {
      inbox.length = 0
      await poll()
      inbox.length = 0
      const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
      expect(response.status).toBe(202)
      const deadline = Date.now() + 20_000
      for (;;) {
        await poll()
        const found = inbox.find((m) => m.type === 'shareSections')
        if (found !== undefined) return found
        if (Date.now() > deadline) throw new Error('no shareSections')
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }

    const seat = await ask({ type: 'requestShareSections', only: ['decisionModel'] })
    expect(seat['only']).toEqual(['decisionModel'])
    expect((seat['sections'] as { id: string }[]).map((s) => s.id)).toEqual(['decisionModel'])
    // Ticked, since there is a decision model to send.
    expect(seat['selected']).toEqual(['decisionModel'])

    const all = await ask({ type: 'requestShareSections' })
    expect(all['only']).toBeUndefined()
    expect((all['sections'] as { id: string }[]).length).toBeGreaterThan(5)

    // A section that does not exist does not narrow it to nothing.
    const unknown = await ask({ type: 'requestShareSections', only: ['nonsense'] })
    expect(unknown['only']).toBeUndefined()
    expect((unknown['sections'] as unknown[]).length).toBe((all['sections'] as unknown[]).length)
  }, 60_000)
})
