import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { PolicyApprovalGate } from '../approval/policy.js'
import type { ApprovalGate, ApprovalRequest } from '../approval/types.js'
import { AGENTIC_PRE_APPROVED } from './workspace.js'

/**
 * Asked for: in agentic work, plan updates and opening an Outlook draft go ahead without an approval prompt - the user
 * said yes to the work on its start form, and a draft still waits for them to press Send.
 */
describe('what agentic work does unasked', () => {
  const request = (toolName: string, group: ApprovalRequest['group'] = 'edit'): ApprovalRequest => ({ id: '1', toolName, group, preview: { kind: 'text', text: '' } })
  const asked: string[] = []
  const user: ApprovalGate = { requestApproval: async (r) => (asked.push(r.toolName), 'deny') }

  it('approves the plan and Outlook drafts in an agentic chat, and still asks for everything else', async () => {
    let agentic = true
    const gate = new PolicyApprovalGate(user, () => undefined, undefined, undefined, () => (agentic ? AGENTIC_PRE_APPROVED : undefined))
    await expect(gate.requestApproval(request('update_plan'))).resolves.toBe('approve')
    await expect(gate.requestApproval(request('outlook_create_draft', 'command'))).resolves.toBe('approve')
    await expect(gate.requestApproval(request('jira_write_issue'))).resolves.toBe('deny')
    await expect(gate.requestApproval(request('write_to_file'))).resolves.toBe('deny')
    expect(asked).toEqual(['jira_write_issue', 'write_to_file'])
    // An ordinary chat asks as before.
    agentic = false
    await expect(gate.requestApproval(request('update_plan'))).resolves.toBe('deny')
  })

  it('is exactly the plan and the Outlook draft, and the bridge gives it only to an agentic chat', () => {
    expect([...AGENTIC_PRE_APPROVED].sort()).toEqual(['open_email', 'outlook_create_draft', 'plan_progress', 'set_strategy_contracts', 'update_plan'])
    const bridge = fs.readFileSync(path.join(__dirname, '../host/bridge.ts'), 'utf8')
    // `alwaysPreApproved` is set only for the OpenCode tool gate (discovery tools); a chat's gate passes none.
    expect(bridge).toContain('() => alwaysPreApproved ?? (agenticContext !== undefined && services.agentic !== undefined ? AGENTIC_PRE_APPROVED : undefined),')
  })
})
