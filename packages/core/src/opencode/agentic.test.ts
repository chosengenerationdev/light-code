import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The agentic workspace in Fire Open Code (asked for: "make sure to implement agentic workspace too"). The work is
 * OpenCode's, so each of these is a decision that has to reach the bridge's OpenCode path; no test of the agentic
 * module alone could see one missing.
 */
const bridge = readFileSync(path.join(import.meta.dirname, '..', 'host', 'bridge.ts'), 'utf8')

describe('the agentic workspace over OpenCode', () => {
  it('counts OpenCode replying as the chat being busy, so an issue is never assessed mid-reply', () => {
    const busy = bridge.slice(bridge.indexOf('function agenticBusy(): boolean {'), bridge.indexOf('function flushAgenticInbox'))
    expect(busy).toContain("openCodeLink?.session?.status === 'busy'")
  })

  it('sends the workspace instructions with every agentic message given to OpenCode, after its prefix', () => {
    const deliver = bridge.slice(bridge.indexOf('async function deliverToOpenCode('), bridge.indexOf('async function conversationForAnswer('))
    expect(deliver).toContain('link.deliver(withAgenticGuidanceForOpenCode(text))')
    const guidance = bridge.slice(bridge.indexOf('function withAgenticGuidanceForOpenCode('), bridge.indexOf('async function deliverToOpenCode('))
    expect(guidance).toContain('isAgenticMessage(text)')
    expect(guidance.indexOf('text,')).toBeLessThan(guidance.indexOf('agenticGuidance(agenticContext)'))
  })

  it("counts OpenCode's tokens for the issue the chat works on", () => {
    const link = bridge.slice(bridge.indexOf('new OpenCodeLink('), bridge.indexOf('/** Fire Code\'s bundled Qdrant'))
    expect(link).toContain("recordWork('OpenCode', usage.model, counted)")
  })
})