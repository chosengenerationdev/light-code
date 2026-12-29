import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/*
 * The Auditor and the Anti Hallucinator review on the Rust helper's `watch`. The host's main helper is Fire Code's
 * when Fire Code is installed, and an older Fire Code's lacks `watch` - while the copy this package carries has it.
 * Reported as: auditing should work in Light Code whatever Fire Code is installed. The older helper is stood in for
 * by Node itself, which answers the capabilities question with nothing, as a helper that cannot do it does.
 */

const carried = [
  path.resolve(import.meta.dirname, '../../sun/native/target/slim/release/fire-fs.exe'),
  path.resolve(import.meta.dirname, '../../sun/native/target/slim/debug/fire-fs.exe'),
  path.resolve(import.meta.dirname, '../../vscode/dist/bin/fire-fs.exe'),
].find((p) => existsSync(p))

let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
})

async function reviewerAvailable(helpers: { fastFs?: string; windowsHelper?: string }): Promise<boolean> {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-observer-helper-'))
  const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-observer-ws-'))
  folders.push(dataDir, workspace)
  running = await startServer({
    workspaceRoot: workspace,
    dataDir,
    clientAssets: {},
    ripgrepPath: () => undefined,
    noToken: true,
    logSink: () => undefined,
    ...helpers,
  })
  const url = running.url
  await fetch(`${url}/api/poll`, { headers: { Origin: url } })
  const response = await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ type: 'requestObservers' }) })
  expect(response.status).toBe(202)
  const deadline = Date.now() + 20_000
  for (;;) {
    const poll = await fetch(`${url}/api/poll`, { headers: { Origin: url } })
    const found = ((await poll.json()) as { messages: { type: string; helper?: boolean }[] }).messages.find((m) => m.type === 'observers')
    if (found !== undefined) return found.helper === true
    if (Date.now() > deadline) throw new Error('no observers message')
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
}

describe.skipIf(process.platform !== 'win32' || carried === undefined)('the Auditor with an older Fire Code installed', () => {
  it('reviews on the helper this package carries when the main helper has no "watch"', async () => {
    expect(await reviewerAvailable({ fastFs: process.execPath, windowsHelper: carried as string })).toBe(true)
  })

  it('still says reviewing is unavailable when no helper here has "watch"', async () => {
    expect(await reviewerAvailable({ fastFs: process.execPath })).toBe(false)
  })

  it('uses the carried helper when there is no other', async () => {
    expect(await reviewerAvailable({ windowsHelper: carried as string })).toBe(true)
  })
})
