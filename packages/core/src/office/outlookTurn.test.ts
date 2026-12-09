import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { withOutlookTurn } from './outlookTurn.js'

/**
 * Reported from Fire Code: Outlook "not good" and folders not found with many chats open - each chat's helper asked
 * Outlook at the same time. They now take turns through one lock file per Windows user.
 */

const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true })
})
const dir = async (): Promise<string> => {
  const made = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-outlook-turn-'))
  folders.push(made)
  return made
}

describe('Outlook requests from several chats', () => {
  it('run one at a time, in turn', async () => {
    const shared = await dir()
    let inside = 0
    let most = 0
    const order: string[] = []
    const ask = (name: string) =>
      withOutlookTurn(shared, name, { waitMs: 10_000, staleMs: 60_000 }, async () => {
        inside += 1
        most = Math.max(most, inside)
        order.push(name)
        await new Promise((resolve) => setTimeout(resolve, 40))
        inside -= 1
        return name
      })
    await expect(Promise.all([ask('a'), ask('b'), ask('c'), ask('d')])).resolves.toEqual(['a', 'b', 'c', 'd'])
    expect(most).toBe(1)
    expect(order.sort()).toEqual(['a', 'b', 'c', 'd'])
    // Nothing left behind for the next request.
    await expect(fs.readdir(shared)).resolves.toEqual([])
  })

  it('takes over a turn whose chat has gone, or that is older than any request may take', async () => {
    const shared = await dir()
    await fs.writeFile(path.join(shared, 'outlook-turn.lock'), `999999 ${String(Date.now())} x\noutlook.folders\n`)
    await expect(withOutlookTurn(shared, 'mine', { waitMs: 2_000, staleMs: 60_000, alive: () => false }, async () => 'ran')).resolves.toBe('ran')
    await fs.writeFile(path.join(shared, 'outlook-turn.lock'), `${String(process.pid)} ${String(Date.now() - 120_000)} x\noutlook.search\n`)
    await expect(withOutlookTurn(shared, 'mine', { waitMs: 2_000, staleMs: 60_000 }, async () => 'ran')).resolves.toBe('ran')
  })

  it('says another chat is using Outlook when its turn does not come', async () => {
    const shared = await dir()
    await fs.writeFile(path.join(shared, 'outlook-turn.lock'), `${String(process.pid)} ${String(Date.now())} x\noutlook.folders\n`)
    await expect(withOutlookTurn(shared, 'mine', { waitMs: 300, staleMs: 60_000 }, async () => 'ran')).rejects.toThrow(/still using Outlook \(outlook\.folders\)/)
  })

  it('is wired: every Outlook request takes its turn, the folder tree and the mail index are shared', async () => {
    const bridge = await fs.readFile(path.join(__dirname, '../host/bridge.ts'), 'utf8')
    const office = await fs.readFile(path.join(__dirname, 'bridge.ts'), 'utf8')
    expect(office).toContain("if (dir === undefined || !request.op.startsWith('outlook.')) return this.requestNow<T>(request)")
    expect(bridge).toContain('turnDir: outlookSharedDir,')
    expect(bridge).toContain("const outlookFoldersCache = path.join(outlookSharedDir, 'outlook-folders.json')")
    expect(bridge).toContain('const mailStore = new MailStore(mailDir)')
    expect(bridge).toMatch(/const lease = await claimMailSync\(\)\s+if \(lease === undefined\)/)
  })
})
