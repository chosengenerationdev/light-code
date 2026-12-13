import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Fire Open Code's Strategy window is a second page on the chat's session. It must not take the chat page's stream
 * (the side panel would go quiet), and both must hear the same replies. Driven against a running server.
 */
let running: RunningServer | undefined
let dataDir = ''

afterEach(async () => {
  await running?.close()
  running = undefined
  await fs.rm(dataDir, { recursive: true, force: true }).catch(() => undefined)
})

async function start(): Promise<string> {
  dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-strategy-window-'))
  running = await startServer({ workspaceRoot: undefined, dataDir, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  return running.url
}

async function openStream(url: string, query = ''): Promise<{ abort: () => void; text: () => string }> {
  const controller = new AbortController()
  const response = await fetch(`${url}/api/events${query}`, { headers: { Origin: url }, signal: controller.signal })
  let received = ''
  void (async () => {
    const reader = response.body?.getReader()
    if (reader === undefined) return
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return
        received += decoder.decode(value, { stream: true })
      }
    } catch {
      // Aborted: the test closing the stream.
    }
  })()
  return { abort: () => controller.abort(), text: () => received }
}

async function until(predicate: () => boolean, ms = 6000): Promise<boolean> {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return predicate()
}

describe("the Strategy window's page beside the chat page", () => {
  it('joins the session as an extra viewer: both pages hear the replies', async () => {
    const url = await start()
    const chat = await openStream(url)
    expect(await until(() => chat.text().includes('"settings"'))).toBe(true)
    const strategy = await openStream(url, '?viewer=extra')
    await until(() => strategy.text().length > 0)

    const before = chat.text().split('"type":"strategies"').length
    const posted = await fetch(`${url}/api/message`, { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'requestStrategies' }) })
    expect(posted.ok).toBe(true)

    // The window asked; both the window and the chat page are told - the chat page's stream was not taken over.
    expect(await until(() => strategy.text().includes('"type":"strategies"'))).toBe(true)
    expect(await until(() => chat.text().split('"type":"strategies"').length > before)).toBe(true)
    chat.abort()
    strategy.abort()
  }, 30_000)

  it('leaves the chat page as it was when the window closes', async () => {
    const url = await start()
    const chat = await openStream(url)
    expect(await until(() => chat.text().includes('"settings"'))).toBe(true)
    const strategy = await openStream(url, '?viewer=extra')
    await until(() => strategy.text().length > 0)
    strategy.abort()
    await until(() => false, 200)

    const before = chat.text().split('"type":"strategies"').length
    await fetch(`${url}/api/message`, { method: 'POST', headers: { Origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'requestStrategies' }) })
    expect(await until(() => chat.text().split('"type":"strategies"').length > before)).toBe(true)
    chat.abort()
  }, 30_000)
})
