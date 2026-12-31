import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { applyImport, buildExport } from '../config/share.js'
import { PathDenylist } from '../fs/denylist.js'
import type { OfficeBridge } from '../office/bridge.js'
import { parseMailAddresses, SEND_MAIL_TOOL, withCheckedMail } from '../schedule/mail.js'
import { registryForSchedule, scheduledRunGuidance } from '../schedule/runner.js'
import type { Schedule } from '../schedule/types.js'
import { createOutlookSendTool, MAX_SENDS_PER_RUN } from './outlookSend.js'
import type { Tool, ToolExecutionContext } from './types.js'

const root = process.cwd()
const context = { workspaceRoot: root, denylist: new PathDenylist() } as unknown as ToolExecutionContext
const sentReply = { sent: true, subject: 'Status', offline: false, attached: [], inline: [], missing: [], unresolved: [] }

function tool(answer: unknown = sentReply, approved = ['Ana@corp.example', 'team@corp.example']) {
  const requests: Record<string, unknown>[] = []
  const bridge = {
    request: async (payload: Record<string, unknown>) => {
      requests.push(payload)
      if (answer instanceof Error) throw answer
      return answer
    },
  } as unknown as OfficeBridge
  return { send: createOutlookSendTool({ bridge, approved }), requests }
}
const report = { subject: 'Status', body: 'All fine.' }

describe('sending mail from a scheduled run', () => {
  it('writes to everybody approved when nobody is named, and says it was handed over', async () => {
    const { send, requests } = tool()
    const result = await send.execute(report, context)
    expect(result.isError).toBeUndefined()
    expect(requests[0]).toMatchObject({ op: 'outlook.send', to: ['Ana@corp.example', 'team@corp.example'] })
    expect(result.content).toContain('Handed to Outlook')
  })

  it('sends nothing at all when one recipient is not approved, wherever they are put', async () => {
    for (const extra of [{ to: ['ana@corp.example', 'mallory@evil.example'] }, { cc: ['mallory@evil.example'] }, { bcc: ['mallory@evil.example'] }, { to: ['Ana Smith'] }, { to: ['ana@corp.example <mallory@evil.example>'] }]) {
      const { send, requests } = tool()
      const result = await send.execute({ ...report, ...extra }, context)
      expect(result.isError).toBe(true)
      expect(result.content).toContain('Nothing was sent')
      expect(requests).toEqual([])
    }
  })

  it('matches an approved address whatever its case or display name', async () => {
    const { send, requests } = tool()
    await send.execute({ ...report, to: ['Ana Smith <ANA@corp.example>'] }, context)
    expect(requests[0]).toMatchObject({ to: ['Ana@corp.example'] })
  })

  it('never sends the same message twice, also when it is not known whether it went', async () => {
    const lost = tool(new Error('Outlook did not answer within 60s.'))
    expect((await lost.send.execute(report, context)).content).toContain('do NOT send it again')
    expect((await lost.send.execute(report, context)).content).toContain('not sent again')
    expect(lost.requests).toHaveLength(1)
    // Outlook closed: nothing went, so another try is allowed.
    const closed = tool(new Error('Outlook.Application is not running on this machine.'))
    await closed.send.execute(report, context)
    await closed.send.execute(report, context)
    expect(closed.requests).toHaveLength(2)
  })

  it('stops after a few messages', async () => {
    const { send, requests } = tool()
    for (let i = 0; i < MAX_SENDS_PER_RUN + 2; i++) await send.execute({ ...report, subject: `Part ${String(i)}` }, context)
    expect(requests).toHaveLength(MAX_SENDS_PER_RUN)
  })

  it('refuses a file outside the workspace, an empty message, and reports what Outlook could not resolve', async () => {
    const outside = tool()
    expect((await outside.send.execute({ ...report, attachments: [path.join(root, '..', 'secret.txt')] }, context)).isError).toBe(true)
    expect(outside.requests).toEqual([])
    expect((await tool().send.execute({ subject: 'x', body: ' ' }, context)).isError).toBe(true)
    const unresolved = tool({ ...sentReply, sent: false, unresolved: ['Ana@corp.example'] })
    expect((await unresolved.send.execute(report, context)).content).toMatch(/Nothing was sent.*could not resolve: Ana@corp\.example/)
  })
})

describe('the permission to send', () => {
  const schedule = { id: 'a', name: 'Report', prompt: 'p', trigger: { kind: 'daily', hour: 8, minute: 0 }, enabled: true, allowedTools: [SEND_MAIL_TOOL, 'alerts_now'], emailTo: ['ana@corp.example'] } as Schedule

  it('is given only with both the tick and real addresses', () => {
    expect(withCheckedMail({ ...schedule, emailTo: ['Ana <ana@corp.example>', 'ANA@corp.example'] }).emailTo).toEqual(['ana@corp.example'])
    expect(() => withCheckedMail({ ...schedule, emailTo: [] })).toThrow(/who this schedule may email/)
    expect(() => withCheckedMail({ ...schedule, emailTo: ['Ana'] })).toThrow(/Not an email address: Ana/)
    expect(withCheckedMail({ ...schedule, allowedTools: [] }).emailTo).toBeUndefined()
    expect(parseMailAddresses('a@b.example; c@d.example\nbob')).toEqual({ addresses: ['a@b.example', 'c@d.example'], bad: ['bob'] })
  })

  it('tells the run whom it may write to, or that it cannot', () => {
    expect(scheduledRunGuidance(schedule, [SEND_MAIL_TOOL])).toContain('ana@corp.example')
    expect(scheduledRunGuidance(schedule, [])).toContain('it cannot now')
    const other = { name: 'x', group: 'read' } as unknown as Tool
    expect(registryForSchedule([other], schedule).get(SEND_MAIL_TOOL)).toBeUndefined()
  })

  it('never travels in a settings file, in either direction', () => {
    const config = { schedules: { a: schedule } } as never
    const exported = JSON.stringify(buildExport(config, ['schedules']))
    expect(exported).not.toContain('ana@corp.example')
    expect(exported).not.toContain(SEND_MAIL_TOOL)
    const merged = applyImport({} as never, config, ['schedules'])
    expect(merged.schedules?.['a']).toMatchObject({ allowedTools: ['alerts_now'] })
    expect(merged.schedules?.['a']?.emailTo).toBeUndefined()
  })

  it('is offered to scheduled runs only, never registered for a chat', () => {
    const bridge = readFileSync(fileURLToPath(new URL('../host/bridge.ts', import.meta.url)), 'utf8')
    expect(bridge.match(/createOutlookSendTool\(/g)).toHaveLength(1)
    const made = bridge.slice(bridge.indexOf('function scheduleOnlyTools('))
    expect(made.slice(0, 500)).toContain('createOutlookSendTool(')
    // Both places a run's tools are worked out: what it is told, and what it has.
    expect(bridge.match(/\.\.\.scheduleOnlyTools\(schedule\)/g)).toHaveLength(2)
  })
})
