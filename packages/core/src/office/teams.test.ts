import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import { NEVER_AVAILABLE_TO_SCHEDULES } from '../schedule/runner.js'
import type { ToolExecutionContext } from '../tools/types.js'
import { createTeamsOpenChatTool, pressEnterInTeams, teamsChatLink } from './teams.js'

/** The helper as built by `cargo build -p fire-fs --no-default-features --target-dir target/slim`. */
const BUILT_HELPER = fileURLToPath(new URL('../../../../apps/sun/native/target/slim/release/fire-fs.exe', import.meta.url))

const NO_CONTEXT = {} as unknown as ToolExecutionContext

describe('teams_open_chat', () => {
  it('builds a Teams link with the people and the message, spaces as %20', () => {
    const built = teamsChatLink({ to: ['alice@corp.test'], message: 'PR #12 Add retry: https://git.test/pr/12' })
    expect('link' in built).toBe(true)
    if (!('link' in built)) return
    expect(built.link.startsWith('msteams:/l/chat/0/0?')).toBe(true)
    const query = new URLSearchParams(built.link.slice(built.link.indexOf('?') + 1))
    expect(query.get('users')).toBe('alice@corp.test')
    expect(query.get('message')).toBe('PR #12 Add retry: https://git.test/pr/12')
    expect(built.link).not.toContain('+')
  })

  it('names a group chat only when there is a group', () => {
    const one = teamsChatLink({ to: ['a@corp.test'], message: 'hi', topic: 'Release' })
    const two = teamsChatLink({ to: ['a@corp.test', 'b@corp.test'], message: 'hi', topic: 'Release' })
    expect('link' in one && one.link.includes('topicName')).toBe(false)
    expect('link' in two && two.link.includes('topicName=Release')).toBe(true)
  })

  it('refuses something that is not an email address, and a message too long for a link', () => {
    expect(teamsChatLink({ to: ['Alice Smith'], message: 'hi' })).toMatchObject({ problem: expect.stringContaining('Not an email') })
    expect(teamsChatLink({ to: ['a@corp.test'], message: 'x'.repeat(3000) })).toMatchObject({ problem: expect.stringContaining('too long') })
  })

  it('opens the link and says the user sends it, never that it was sent', async () => {
    const opened: string[] = []
    const tool = createTeamsOpenChatTool({ open: async (link) => void opened.push(link) })
    const result = await tool.execute({ to: ['a@corp.test'], message: 'Please review PR #12' }, NO_CONTEXT)
    expect(opened).toHaveLength(1)
    expect(result.content).toContain('do not say it was sent')
    const preview = await tool.preview?.({ to: ['a@corp.test'], message: 'Please review PR #12' }, NO_CONTEXT)
    expect(JSON.stringify(preview)).toContain('Please review PR #12')
  })

  it('presses Enter only when asked to send, and says so in the approval', async () => {
    let pressed = 0
    const tool = createTeamsOpenChatTool({ open: async () => undefined, pressEnter: async () => (pressed++, { outcome: 'sent' }) })
    await tool.execute({ to: ['a@corp.test'], message: 'hi' }, NO_CONTEXT)
    expect(pressed).toBe(0)
    const preview = await tool.preview?.({ to: ['a@corp.test'], message: 'hi', send: true }, NO_CONTEXT)
    expect(JSON.stringify(preview)).toContain('AND SEND IT')
    const sent = await tool.execute({ to: ['a@corp.test'], message: 'hi', send: true }, NO_CONTEXT)
    expect(pressed).toBe(1)
    expect(sent.content).toContain('pressed Enter')
  })

  it('tells the model that "message someone" means send, and a draft means not', () => {
    const tool = createTeamsOpenChatTool()
    expect(tool.description).toMatch(/message, send, tell, ping or inform someone, set send: true/)
    expect(tool.description).toMatch(/only when the user asked for a draft/)
  })

  it('reports NOT sent when Teams never came to the front or lost focus', async () => {
    for (const outcome of ['not-foreground', 'lost-focus', 'failed'] as const) {
      const tool = createTeamsOpenChatTool({ open: async () => undefined, pressEnter: async () => ({ outcome, detail: 'code' }) })
      const result = await tool.execute({ to: ['a@corp.test'], message: 'hi', send: true }, NO_CONTEXT)
      expect(result.isError).toBe(true)
      expect(result.content).toContain('NOT sent')
    }
  })

  /*
   * The keypress is made by the Rust helper (teams_keys.rs) since PowerShell was removed. The last check of
   * the foreground window comes immediately before the key goes down, and nothing the model wrote reaches it.
   */
  it('checks the foreground window before the key goes down, with no model text in the request', () => {
    const rust = readFileSync(new URL('../../../../apps/sun/native/src/teams_keys.rs', import.meta.url), 'utf8')
    const lastCheck = rust.lastIndexOf('GetForegroundWindow()')
    const keyDown = rust.indexOf('keybd_event(VK_RETURN as u8, 0, 0, 0)')
    expect(lastCheck).toBeGreaterThan(0)
    expect(keyDown).toBeGreaterThan(lastCheck)
    const source = readFileSync(new URL('./teams.ts', import.meta.url), 'utf8')
    expect(source).toContain("JSON.stringify({ op: 'teamsEnter', ...(options.dry === true")
    expect(source).not.toMatch(/spawn\(\s*['"]powershell/i)
  })

  it('says so when there is no helper, rather than pretending to send', async () => {
    expect(await pressEnterInTeams(undefined)).toMatchObject({ outcome: 'failed' })
  })

  /* A dry run through the built helper: VS Code (or the test runner) is in front, not Teams, so nothing is pressed. */
  it.runIf(process.platform === 'win32' && existsSync(BUILT_HELPER))('presses nothing when Teams is not in front', async () => {
    const result = await pressEnterInTeams(BUILT_HELPER, { dry: true, waitSeconds: 1 })
    expect(result.outcome).toBe('not-foreground')
  }, 30_000)

  it('always asks, never runs unattended, and never goes through a shell', () => {
    expect(ALWAYS_ASK_TOOLS.has('teams_open_chat')).toBe(true)
    expect(NEVER_AVAILABLE_TO_SCHEDULES.includes('teams_open_chat')).toBe(true)
    const source = readFileSync(new URL('./teams.ts', import.meta.url), 'utf8')
    // The link goes to explorer.exe as an argument; a shell would let message text become a command.
    expect(source).not.toMatch(/shell:\s*true/)
    // A blind SendKeys types into whatever has focus; the keypress here is gated on Teams being in front.
    expect(source).not.toMatch(/SendKeys/i)
  })
})
