import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AGENTIC_REQUEST_OPS, type MonitorRequest } from '@light-code/core'

import { StdioControl } from './controlChannel.js'

/**
 * Fire Code asks this host - its monitoring executor - to change a monitor that is a copy from the team's bucket
 * or repository, because Fire Code itself has no network (reported: the team's monitors could not be edited or
 * deleted from the dashboard at all).
 */
describe('Fire Code asking for a team monitor to be changed', () => {
  it('reaches the executor as a skill request, and the answer goes back under its id', async () => {
    const written: string[] = []
    const control = new StdioControl((line) => void written.push(line))
    const asked: MonitorRequest[] = []
    control.executor().serve(async (request) => {
      asked.push(request)
      return { ok: true, data: 'Saved and uploaded to the bucket team-skills.' }
    })
    control.feed(`${JSON.stringify({ type: 'monitorRequest', id: 'm7', kind: 'skill', op: 'write', name: 'batch', file: 'C:/m/batch.md', content: 'new text' })}\n`)
    control.feed(`${JSON.stringify({ type: 'monitorRequest', id: 'm8', kind: 'skill', op: 'delete', name: 'batch', file: 'C:/m/batch.md' })}\n`)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(asked).toEqual([
      { kind: 'skill', id: 'm7', op: 'write', name: 'batch', file: 'C:/m/batch.md', content: 'new text' },
      { kind: 'skill', id: 'm8', op: 'delete', name: 'batch', file: 'C:/m/batch.md' },
    ])
    const answers = written.filter((line) => line.includes('"answer"')).map((line) => JSON.parse(line.replace('light-code-monitor: ', '')) as Record<string, unknown>)
    expect(answers[0]).toEqual({ type: 'answer', id: 'm7', ok: true, data: 'Saved and uploaded to the bucket team-skills.' })
  })

  it('asks whether a monitor\'s tool can run here before this computer claims its run, by the lookup a check uses', async () => {
    const written: string[] = []
    const control = new StdioControl((line) => void written.push(line))
    const asked: MonitorRequest[] = []
    control.executor().serve(async (request) => {
      asked.push(request)
      return { ok: true, data: { ready: false, reason: 'py__jobs is waiting for approval here' } }
    })
    control.feed(`${JSON.stringify({ type: 'monitorRequest', id: 'p1', kind: 'probe', tool: 'py__jobs' })}\n`)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(asked).toEqual([{ kind: 'probe', id: 'p1', tool: 'py__jobs' }])
    const bridge = fs.readFileSync(path.join(__dirname, '../../../packages/core/src/host/bridge.ts'), 'utf8')
    // A probe and a real check share one lookup, so "ready" never says yes to what a check would refuse.
    expect(bridge).toMatch(/case 'probe': \{\s*const here = await monitorToolHere\(request\.tool\)/)
    expect(bridge).toMatch(/async function executeForMonitor[\s\S]{0,200}const here = await monitorToolHere\(name\)/)
  })

  // Every kind Fire Code sends must be one this host parses: the dashboard's Refresh ("sync") was refused
  // when it was added to Rust and the bridge but not here.
  it('passes on every kind of request the bridge answers', async () => {
    const control = new StdioControl(() => undefined)
    const asked: MonitorRequest[] = []
    control.executor().serve(async (request) => {
      asked.push(request)
      return { ok: true, data: null }
    })
    control.feed(`${JSON.stringify({ type: 'monitorRequest', id: 's1', kind: 'sync' })}\n`)
    control.feed(`${JSON.stringify({ type: 'monitorRequest', id: 'h1', kind: 'history', file: 'C:/x/disks.md' })}\n`)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(asked).toEqual([{ kind: 'sync', id: 's1' }, { kind: 'history', id: 'h1', file: 'C:/x/disks.md' }])
    const bridge = fs.readFileSync(path.join(__dirname, '../../../packages/core/src/host/bridge.ts'), 'utf8')
    const answered = [...bridge.matchAll(/^\s{8}case '([a-z]+)':/gm)].map((m) => m[1])
    for (const kind of ['fetch', 'store', 'explain', 'probe', 'sync', 'history', 'skill']) expect(answered).toContain(kind)
  })

  it('is answered with the same delete everywhere the Skills tab uses, and a write held to the team folders', () => {
    // Read from the source: one deletion path for both, so the dashboard cannot delete a different way.
    const bridge = fs.readFileSync(path.join(__dirname, '../../../packages/core/src/host/bridge.ts'), 'utf8')
    expect(bridge).toContain("await deleteEverywhere(await planDeleteEverywhere('skill', request.name))")
    expect(bridge).toMatch(/async function handleDeleteEverywhere[\s\S]{0,200}const result = await deleteEverywhere\(requested\)/)
    const writer = bridge.slice(bridge.indexOf('async function writeTeamMonitorSkill'), bridge.indexOf('/** The team repository, as the approval prompt names it'))
    expect(writer).toContain('for (const dir of mirroredSkillsDirs)')
    expect(writer).toContain('team.dirs.skills')
    expect(writer).toContain('is not in a bucket folder or the team repository')
  })
})

/**
 * The agentic workspace (`agentic.rs`, core's `agentic/tools.ts`): Fire Code asks a chat's host to read Jira and start
 * turns, and the host tells Fire Code when work starts. Both ride this line; nothing new listens anywhere.
 */
describe('the agentic workspace on the control line', () => {
  it('keeps a request that arrives before the session is ready, and answers it under its id', async () => {
    const written: string[] = []
    const control = new StdioControl((line) => void written.push(line))
    const channel = control.agentic()
    control.feed(`${JSON.stringify({ type: 'agentic', id: 'w1', op: 'poll', args: { config: { jiraProject: 'PAY' } } })}\n`)
    control.feed(`${JSON.stringify({ type: 'agentic', id: 'w2', op: 'format-disk', args: {} })}\n`)
    const seen: string[] = []
    channel.onRequest(async (op, args) => {
      seen.push(`${op}:${String((args['config'] as { jiraProject?: string } | undefined)?.jiraProject)}`)
      return { issues: [] }
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toEqual(['poll:PAY'])
    const answers = written.map((line) => JSON.parse(line.replace('light-code-monitor: ', '')) as Record<string, unknown>)
    expect(answers).toContainEqual({ type: 'agenticAnswer', id: 'w1', ok: true, data: { issues: [] } })
    // Only the operations the bridge answers reach it.
    expect(answers).toContainEqual({ type: 'agenticAnswer', id: 'w2', ok: false, error: '"format-disk" is not something this host answers.' })
  })

  it('passes every operation core answers - the settings window skill search was once refused here', async () => {
    const written: string[] = []
    const control = new StdioControl((line) => void written.push(line))
    const seen: string[] = []
    control.agentic().onRequest(async (op) => {
      seen.push(op)
      return {}
    })
    AGENTIC_REQUEST_OPS.forEach((op, index) => control.feed(`${JSON.stringify({ type: 'agentic', id: `x${String(index)}`, op, args: {} })}\n`))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toEqual([...AGENTIC_REQUEST_OPS])
    expect(seen).toEqual(expect.arrayContaining(['skills', 'openStrategy', 'verify', 'message']))
  })

  it('sends what the session tells Fire Code, and resolves with Fire Code\u2019s reply', async () => {
    const written: string[] = []
    const control = new StdioControl((line) => void written.push(line))
    const reply = control.agentic().ask('start', { kind: 'bug' })
    const asked = JSON.parse(written[0]!.replace('light-code-monitor: ', '')) as { type: string; id: string; op: string }
    expect(asked).toMatchObject({ type: 'agenticAsk', op: 'start' })
    control.feed(`${JSON.stringify({ type: 'agenticReply', id: asked.id, ok: true, data: { chat: 'PAY-9 · Refund' } })}\n`)
    await expect(reply).resolves.toEqual({ chat: 'PAY-9 · Refund' })
    const refused = control.agentic().ask('report', {})
    const second = JSON.parse(written[1]!.replace('light-code-monitor: ', '')) as { id: string }
    control.feed(`${JSON.stringify({ type: 'agenticReply', id: second.id, ok: false, error: 'The agentic workspace is switched off for this codebase.' })}\n`)
    await expect(refused).rejects.toThrow('switched off')
  })
})
