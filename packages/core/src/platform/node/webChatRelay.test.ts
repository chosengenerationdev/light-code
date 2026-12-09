import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { askThroughWebChatRelay, NO_WEB_CHAT_SESSION, startWebChatRelay, webChatRelayOffered, type WebChatRelayServer } from './webChatRelay.js'

/**
 * One web chat session for every chat on this machine (asked for: "all the chats, even the light code should be able to
 * [use] one opened session"). The real pipe, in a temporary folder.
 */

const servers: WebChatRelayServer[] = []
const dirs: string[] = []
afterEach(() => {
  for (const server of servers.splice(0)) server.dispose()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function folder(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'lc-webchat-relay-'))
  dirs.push(dir)
  return dir
}

async function listening(dir: string): Promise<void> {
  for (let i = 0; i < 100 && readdirSync(dir).length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 20))
}

describe('sharing one web chat session', () => {
  it('answers another chat\'s question through the chat that holds the session', async () => {
    const dir = folder()
    servers.push(startWebChatRelay(async (question) => `Answer to: ${question}`, { dir }))
    await listening(dir)
    expect(webChatRelayOffered({ dir })).toBe(true)
    expect(await askThroughWebChatRelay('What does E1042 mean?', { dir })).toBe('Answer to: What does E1042 mean?')
  })

  it('passes on the owner\'s refusal as the reason', async () => {
    const dir = folder()
    servers.push(startWebChatRelay(async () => { throw new Error('The web chat says to sign in again.') }, { dir }))
    await listening(dir)
    await expect(askThroughWebChatRelay('q', { dir })).rejects.toThrow('sign in again')
  })

  it('never asks itself, and says so when nobody else holds the session', async () => {
    const dir = folder()
    const own = startWebChatRelay(async () => 'mine', { dir })
    servers.push(own)
    await listening(dir)
    expect(webChatRelayOffered({ dir, except: own.pipe })).toBe(false)
    await expect(askThroughWebChatRelay('q', { dir, except: own.pipe })).rejects.toThrow(NO_WEB_CHAT_SESSION)
  })

  it('answers two chats one at a time, never both at once', async () => {
    const dir = folder()
    let running = 0
    let most = 0
    servers.push(
      startWebChatRelay(
        async (question) => {
          running += 1
          most = Math.max(most, running)
          await new Promise((resolve) => setTimeout(resolve, 80))
          running -= 1
          return question
        },
        { dir },
      ),
    )
    await listening(dir)
    const answers = await Promise.all([askThroughWebChatRelay('one', { dir }), askThroughWebChatRelay('two', { dir })])
    expect(answers.sort()).toEqual(['one', 'two'])
    expect(most).toBe(1)
  })

  it('removes the file of a chat that closed without tidying up, and tries the next', async () => {
    const dir = folder()
    servers.push(startWebChatRelay(async () => 'live', { dir }))
    await listening(dir)
    // Newer than the live one, so it is tried first.
    await new Promise((resolve) => setTimeout(resolve, 30))
    writeFileSync(path.join(dir, '999-deadbeef.json'), JSON.stringify({ pipe: process.platform === 'win32' ? '\\\\.\\pipe\\light-code-webchat-gone' : path.join(dir, 'gone.sock'), token: 'x', pid: 999, startedAt: 0 }))
    expect(await askThroughWebChatRelay('q', { dir })).toBe('live')
    expect(readdirSync(dir)).not.toContain('999-deadbeef.json')
  })

  it('refuses a request without the token', async () => {
    const dir = folder()
    let asked = false
    servers.push(startWebChatRelay(async () => { asked = true; return 'x' }, { dir }))
    await listening(dir)
    const entry = JSON.parse(readFileSync(path.join(dir, readdirSync(dir)[0] ?? ''), 'utf8')) as { pipe: string }
    const reply = await new Promise<string>((resolve) => {
      let text = ''
      const socket = connect(entry.pipe)
      socket.once('connect', () => socket.write(`${JSON.stringify({ op: 'ask', question: 'q', token: 'wrong' })}\n`))
      socket.on('data', (chunk) => (text += String(chunk)))
      socket.once('close', () => resolve(text))
      socket.once('error', () => resolve(text))
    })
    expect(reply).toBe('')
    expect(asked).toBe(false)
  })
})
