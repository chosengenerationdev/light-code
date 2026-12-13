import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isOpenCodePlanNote, OPENCODE_PLAN_PREFIX, OPENCODE_STRATEGY_PREFIX, openCodePlanNote, openCodeStrategyNote } from '../agent/plan.js'
import { openCodeInstructions } from './surface.js'

/**
 * Fire Open Code: OpenCode never sees Light Code's system prompt, so the chat's plan and strategy reach its session as
 * silent messages (asked: "will agent plan here? and set and update plans accordingly here?").
 */
describe("the chat's plan and strategy, for OpenCode", () => {
  it('gives the plan with its numbered steps and how to report on them, through firecode_call_tool', () => {
    const note = openCodePlanNote('1. Read the export\n2. Add CSV\n3. Test it')
    expect(note.startsWith(OPENCODE_PLAN_PREFIX)).toBe(true)
    expect(note).toContain('2. Add CSV')
    expect(note).toContain('`plan_progress` (through `firecode_call_tool`)')
    expect(note).toContain('`update_plan` (through `firecode_call_tool`)')
    expect(note).not.toContain('attempt_completion')
  })

  it('says so when the plan is cleared', () => {
    expect(openCodePlanNote('')).toMatch(/cleared the plan/)
    expect(openCodePlanNote(undefined).startsWith(OPENCODE_PLAN_PREFIX)).toBe(true)
  })

  it('gives the strategy, or says it stopped', () => {
    const note = openCodeStrategyNote('Ask the programmer, then the tester.')
    expect(note.startsWith(OPENCODE_STRATEGY_PREFIX)).toBe(true)
    expect(note).toContain('Ask the programmer, then the tester.')
    expect(note).toContain('firecode_call_tool')
    expect(openCodeStrategyNote(undefined)).toMatch(/stopped using a strategy/)
  })

  it('never counts either as the person\'s words', () => {
    expect(isOpenCodePlanNote(openCodePlanNote('1. a'))).toBe(true)
    expect(isOpenCodePlanNote(openCodeStrategyNote('x'))).toBe(true)
    expect(isOpenCodePlanNote('please fetch https://example.test')).toBe(false)
  })

  it('tells OpenCode how to plan and that these messages are not requests', () => {
    const text = openCodeInstructions()
    expect(text).toContain('`update_plan`')
    expect(text).toContain('`[Fire Code plan`')
    expect(text).toContain('`[Fire Code strategy`')
    expect(text).toMatch(/do not answer them/)
  })
})

/** Read from the bridge, because the defect is a decision that never reaches OpenCode, which no test of the parts can see. */
describe('the bridge, for Fire Open Code', () => {
  const bridge = readFileSync(path.join(__dirname, '..', 'host', 'bridge.ts'), 'utf8')
  const slice = (start: string): string => bridge.slice(bridge.indexOf(start), bridge.indexOf('\n  }\n', bridge.indexOf(start)))

  it("shows the Anti Hallucinator's notes in the panel as well as giving them to OpenCode", () => {
    const flush = slice('async function flushOpenCodeNotes')
    expect(flush).toContain("post({ type: 'observerNote'")
    expect(flush).toContain('noteForAgent(notes), { noReply: true }')
  })

  it('gives OpenCode the plan whenever it changes, and the strategy when one is put to use', () => {
    expect(slice('async function applyPlan')).toContain('giveOpenCodeThePlan()')
    expect(slice('async function useStrategy')).toContain('giveOpenCodeTheStrategy()')
    expect(slice('async function handleOpenCodeNewSession')).toContain('giveOpenCodeThePlan()')
  })
  it("never opens another chat's conversation: no 'latest' fallback, and a conversation another chat owns is skipped", () => {
    for (const name of ['async function ownOpenCodeConversation', 'async function openCodeTerminalArgs']) {
      const body = slice(name)
      expect(body).not.toContain('openCodeLink?.session?.id')
      expect(body).toContain('mayKeep(claims, kept)')
    }
    expect(slice('function mayKeep')).toContain('!firstChatHere && owner.first')
  })

  it('names the new conversation to the window as soon as a session opens, before OpenCode restarts', () => {
    const at = bridge.indexOf('onSessionOpened: (sessionId) =>')
    const body = bridge.slice(at, at + 600)
    expect(body.indexOf('openCodeConversationListeners')).toBeGreaterThan(0)
    expect(body.indexOf('openCodeConversationListeners')).toBeLessThan(body.indexOf('openCodeRestartWanted = true'))
    const cli = readFileSync(path.join(__dirname, '..', '..', '..', '..', 'apps', 'host', 'src', 'cli.ts'), 'utf8')
    expect(cli).toContain('onConversationChange(sendWebPath)')
  })
})
