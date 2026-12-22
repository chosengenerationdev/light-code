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

  /*
   * Reported: "export and import buttons are not working under provider tab and also under new decision model section".
   * This host has no Save or Open dialog - it answered "cancelled" to both, so nothing happened. Now it says so
   * (filesInPage), hands the export to the page to save, and imports the text the page read.
   */
  it('hands the export to the page and imports the text the page read, where there is no dialog', async () => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-seat-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-seat-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    const d3 = { id: 'd3', label: 'D3', wireFormat: 'openai', baseUrl: 'http://127.0.0.1:9/v1', auth: { type: 'none' }, model: 'vllm-sr-d3' }
    await fs.writeFile(configFile, JSON.stringify({ profiles: [d3], activeProfileId: 'd3', decisionModel: { profileId: 'd3', model: 'vllm-sr-d3', routeThreshold: 0.6 } }))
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

    const settings = await ask({ type: 'requestSettings' }, (m) => m.type === 'settings')
    expect(settings['filesInPage']).toBe(true)

    const exported = await ask({ type: 'exportConfig', sections: ['decisionModel'], only: ['decisionModel'] }, (m) => m.type === 'exportFile')
    expect(exported['fileName']).toBe('light-code-decisionModel.json')
    expect(exported['only']).toEqual(['decisionModel'])
    const file = JSON.parse(String(exported['content'])) as { decisionModel?: { routeThreshold?: number; profile?: { baseUrl?: string } } }
    expect(file.decisionModel?.routeThreshold).toBe(0.6)
    expect(file.decisionModel?.profile?.baseUrl).toBe('http://127.0.0.1:9/v1')
    expect(String(exported['note'])).toContain('Exported 1 section(s)')

    // A colleague's file, as the page read it: previewed, then imported - no dialog anywhere.
    const theirs = JSON.stringify({ decisionModel: { ...file.decisionModel, routeThreshold: 0.9 } })
    const preview = await ask({ type: 'previewImport', only: ['decisionModel'], content: theirs, fileName: 'theirs.json' }, (m) => m.type === 'shareSections')
    expect(preview['error']).toBeUndefined()
    expect(preview['path']).toBe('theirs.json')
    expect((preview['sections'] as { id: string; present: boolean }[]).find((section) => section.id === 'decisionModel')?.present).toBe(true)
    await ask({ type: 'importConfig', path: 'theirs.json', content: theirs, sections: ['decisionModel'] }, (m) => m.type === 'settings')
    const saved = JSON.parse(await fs.readFile(configFile, 'utf8')) as { decisionModel?: { routeThreshold?: number } }
    expect(saved.decisionModel?.routeThreshold).toBe(0.9)
  }, 60_000)
})
