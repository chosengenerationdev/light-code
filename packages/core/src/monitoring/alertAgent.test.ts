import { describe, expect, it } from 'vitest'

import { alertAgentMessages, alertAgentToolNote, alertReviewFrom, parseAlertDecisions, scheduledJobTools, resolvedQuestion, usualAtThisTime, usualQuestion, type AgentAlert } from './alertAgent.js'

const alert = (key: string, extra: Partial<AgentAlert> = {}): AgentAlert => ({ key, title: `${key} title`, severity: 'info', level: 'Information', source: 'db1', at: 'now', text: `${key} text`, ...extra })

describe("a feed's monitoring agent", () => {
  it("tells the model the user's instructions, then how to answer - so editing them cannot break the reply", () => {
    const [system, user] = alertAgentMessages('Dismiss success messages.', 'Ops', [alert('k1', { text: 'x'.repeat(5000), atMs: 5 })])
    expect(system?.content).toMatch(/^Dismiss success messages\.\n\nReply with JSON only/)
    expect(system?.content).toContain('"snooze"')
    expect(system?.content).toContain('"resolves"')
    expect(user?.content).toContain('"key": "k1"')
    expect(user?.content).not.toContain('atMs')
    expect(String(user?.content).length).toBeLessThan(2500)
  })

  it("gives it the feed's skill after the instructions and before how to answer", () => {
    const [system] = alertAgentMessages('Dismiss success messages.', 'Ops', [alert('k1')], { name: 'alert-basics', text: 'Disk alerts under 90% are noise.\n' })
    const content = String(system?.content)
    expect(content).toContain('<skill name="alert-basics">\nDisk alerts under 90% are noise.\n</skill>')
    expect(content.indexOf('Dismiss success messages.')).toBeLessThan(content.indexOf('<skill'))
    expect(content.indexOf('</skill>')).toBeLessThan(content.indexOf('Reply with JSON only'))
  })

  it("starts from the tools this person's scheduled jobs may use, and is told to hand its decisions in through attempt_completion", () => {
    expect(scheduledJobTools({ a: { allowedTools: ['jira_get_issue', 'autosys_status'] }, b: { allowedTools: ['autosys_status'] }, c: {} })).toEqual(['autosys_status', 'jira_get_issue'])
    expect(scheduledJobTools(undefined)).toEqual([])
    const [system] = alertAgentMessages('Dismiss success messages.', 'Ops', [alert('k1')], undefined, alertAgentToolNote(['autosys_status']))
    const content = String(system?.content)
    expect(content).toContain('You may use these tools to look things up before deciding: autosys_status.')
    expect(content).toContain('call attempt_completion with the JSON list')
    expect(content.indexOf('attempt_completion')).toBeLessThan(content.indexOf('Reply with JSON only'))
  })

  it('reads only decisions about the alerts it was sent, each once, with an action the alert allows', () => {
    const reply =
      'Here you go:\n```json\n[{"key":"k1","action":"dismiss","comment":"  Backup  finished. "},{"key":"k1","action":"keep"},{"key":"k9","action":"dismiss"},{"key":"k2","action":"delete"},{"key":"k3","action":"dismiss"},{"key":"k4","action":"snooze","minutes":100000,"comment":"Nightly."}]\n```'
    const sent = [alert('k1'), alert('k2'), alert('k3', { allowed: ['snooze', 'keep'] }), alert('k4', { allowed: ['snooze', 'keep'] })]
    expect(parseAlertDecisions(reply, sent)).toEqual([
      { key: 'k1', action: 'dismiss', comment: 'Backup finished.' },
      // A problem outside its levels may only be snoozed or kept: a dismissal of it is read as "keep".
      { key: 'k3', action: 'keep', comment: 'No reason given.' },
      { key: 'k4', action: 'snooze', comment: 'Nightly.', minutes: 1440 },
    ])
    expect(() => parseAlertDecisions('I would dismiss it.', sent)).toThrow('did not answer with a list')
    expect(() => parseAlertDecisions('[{"key": oops}]', sent)).toThrow('not valid JSON')
  })

  it('takes a recovery only for earlier problems sent with the alert that says they are over', () => {
    const earlier = [{ key: 'e1', title: 'Disk full', severity: 'critical', source: 'db1', at: 'an hour ago', text: 'Disk is 99% full' }]
    const reply = '[{"key":"k1","action":"dismiss","comment":"Disk is back to normal.","resolves":["e1","e1","other"]}]'
    expect(parseAlertDecisions(reply, [alert('k1', { earlier })])).toEqual([{ key: 'k1', action: 'dismiss', comment: 'Disk is back to normal.', resolves: ['e1'] }])
  })

  it('counts the days the same alert came within an hour of this time of day, around midnight too', () => {
    const at = Date.parse('2026-12-18T00:10:00Z')
    const day = 86_400_000
    const times = [at - day - 30 * 60_000, at - 2 * day + 40 * 60_000, at - 2 * day + 45 * 60_000, at - 3 * day + 5 * 3_600_000, at - 20 * day, at + 1000]
    const usual = usualAtThisTime(times, at, 14)
    expect(usual).toMatchObject({ days: 2, of: 14, times: 3, inWindow: 4 })
    expect(usual.recent[0]).toBe(new Date(at - day - 30 * 60_000).toISOString())
  })

  it('gives the decision model both alerts, the history, and what the agent proposes and why', () => {
    const later = alert('k1', { title: 'Disk back to normal', text: 'db1 disk now at 40%' })
    const earlier = { key: 'e1', title: 'Disk full', severity: 'critical', source: 'db1', at: 'an hour ago', text: 'db1 disk is 99% full' }
    const recovery = JSON.stringify(resolvedQuestion(later, earlier, { key: 'k1', action: 'dismiss', comment: 'Disk recovered.', resolves: ['e1'] }))
    for (const fact of ['db1 disk is 99% full', 'db1 disk now at 40%', 'Disk recovered.', 'critical']) expect(recovery).toContain(fact)

    const usual = { days: 9, of: 14, times: 11, inWindow: 12, recent: ['2026-12-17T02:05:00.000Z'] }
    const snooze = usualQuestion(alert('k2', { severity: 'warning', usual }), { key: 'k2', action: 'snooze', minutes: 30, comment: 'The batch runs at 2am.' })
    expect(snooze.question).toContain('30 minutes')
    const said = JSON.stringify(snooze.inputs)
    for (const fact of ['9 of the last 14 days', '2026-12-17T02:05:00.000Z', 'The batch runs at 2am.', 'warning']) expect(said).toContain(fact)
  })
})

describe('the user asking the agent about an alert', () => {
  const a: AgentAlert = { key: 'k1', title: 'LOAD_EOD failed', severity: 'critical', level: 'Failure', source: 's', at: 'x', text: 't', facts: ['No tools are ticked.'], later: [{ key: 'k2', title: 'LOAD_EOD ok', severity: 'ok', source: 's', at: 'y' }] }
  it('checks again as decisions, and answers a question in words with what was said before', () => {
    const check = alertAgentMessages('Rules.', 'Ops', [a], undefined, undefined, alertReviewFrom({ mode: 'check' }))
    expect(check[0]!.content).toContain('check the alerts below again')
    expect(check[0]!.content).toContain('Reply with JSON only')
    expect(check[1]!.content).toContain('LOAD_EOD ok')
    const why = alertAgentMessages('Rules.', 'Ops', [a], undefined, undefined, alertReviewFrom({ mode: 'why', question: 'Why open?', thread: [{ who: 'you', text: 'Hi' }, { who: 'agent', text: 'Yes' }, { who: 'x', text: 'no' }] }))
    expect(why[0]!.content).not.toContain('Reply with JSON only')
    expect(why[1]!.content).toContain('No tools are ticked.')
    expect(String(why[1]!.content).endsWith('They asked: Hi\n\nYou answered: Yes\n\nTheir question: Why open?')).toBe(true)
    expect(alertReviewFrom({ mode: 'delete' })).toBeUndefined()
  })
})
