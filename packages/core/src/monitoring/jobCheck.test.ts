import { describe, expect, it } from 'vitest'

import type { AutosysRun } from '../atlassian/autosys.js'
import { checkJobs, jobCandidates, recovered, type JobCheckAlert } from './jobCheck.js'

const at = new Date(2026, 11, 30, 2, 0, 0).getTime()
const later = at + 3_600_000
const run = (name: string, status: string, end = '12/30/2026 02:30:00', runNum = '7'): AutosysRun => ({ name, status, lastStart: '12/30/2026 02:20:00', lastEnd: end, runNum })
const alert = (extra: Partial<JobCheckAlert> = {}): JobCheckAlert => ({ key: 'k', title: 'Job LOAD_TRADES failed', source: 'scheduler', text: 'exit 1', level: 'Failure', atMs: at, ...extra })

function autosys(runs: Record<string, AutosysRun>, yes = true) {
  const asked: string[] = []
  const confirmed: string[] = []
  return {
    asked,
    confirmed,
    options: {
      now: later,
      status: async (job: string) => (asked.push(job), runs[job]),
      confirm: async (_: JobCheckAlert, state: string) => (confirmed.push(state), yes),
    },
  }
}

describe('finding the job in an alert', () => {
  it('takes names from job fields, the title and the message, and skips ordinary words', () => {
    expect(jobCandidates(alert())).toEqual({ said: ['LOAD_TRADES'], mentioned: [] })
    expect(jobCandidates(alert({ title: 'Batch problem', fields: { jobName: 'nightly.load', host: 'srv01' } })).said).toEqual(['nightly.load'])
    expect(jobCandidates(alert({ title: 'Disk is full', source: 'disk', text: 'Found by CHECK_DISK.' }))).toEqual({ said: [], mentioned: ['CHECK_DISK'] })
    expect(jobCandidates(alert({ title: 'FAILED: ERROR', text: '' }))).toEqual({ said: [], mentioned: [] })
  })
})

describe('whether it ran since', () => {
  it('reads the clock only the first time, and never believes a time in the future', () => {
    expect(recovered(run('J', 'SUCCESS'), undefined, at, later)).toBe(true)
    expect(recovered(run('J', 'SUCCESS', '12/30/2026 01:00:00'), undefined, at, later)).toBe(false)
    expect(recovered(run('J', 'SUCCESS', '12/30/2026 09:00:00'), undefined, at, later)).toBe(false)
    expect(recovered(run('J', 'FAILURE'), 'other', at, later)).toBe(false)
  })
})

describe('clearing', () => {
  it('leaves a job that still fails, then clears it once a new run succeeds', async () => {
    const first = autosys({ LOAD_TRADES: run('LOAD_TRADES', 'FAILURE', '12/30/2026 01:59:00', '6') })
    const [failing] = await checkJobs([alert()], first.options)
    expect(failing).toMatchObject({ jobs: ['LOAD_TRADES'], over: false })
    expect(first.confirmed).toEqual([])
    const second = autosys({ LOAD_TRADES: run('LOAD_TRADES', 'SUCCESS') })
    const [done] = await checkJobs([alert({ jobs: failing!.jobs, seen: failing!.seen })], second.options)
    expect(done).toMatchObject({ over: true })
    expect(done!.comment).toContain('ran successfully after this alert')
    expect(done!.comment).toContain('02:30:00')
  })

  it('does not take the successful run from before the alert for a recovery, however often it looks', async () => {
    const old = autosys({ LOAD_TRADES: run('LOAD_TRADES', 'SUCCESS', '12/29/2026 02:30:00') })
    const [seen] = await checkJobs([alert()], old.options)
    const [again] = await checkJobs([alert({ jobs: seen!.jobs, seen: seen!.seen })], old.options)
    expect([seen!.over, again!.over]).toEqual([false, false])
  })

  it('waits for every job named, whichever recovers first', async () => {
    const both = alert({ title: 'LOAD_A and LOAD_B failed' })
    const [one] = await checkJobs([both], autosys({ LOAD_A: run('LOAD_A', 'SUCCESS'), LOAD_B: run('LOAD_B', 'FAILURE') }).options)
    expect(one!.over).toBe(false)
    const [two] = await checkJobs([{ ...both, jobs: one!.jobs, seen: one!.seen }], autosys({ LOAD_A: run('LOAD_A', 'SUCCESS'), LOAD_B: run('LOAD_B', 'SUCCESS', undefined, '8') }).options)
    expect(two!.over).toBe(true)
  })

  it('keeps the alert when the model says it is about something else, and does not ask it again for the same run', async () => {
    const no = autosys({ CHECK_DISK: run('CHECK_DISK', 'SUCCESS') }, false)
    const disk = alert({ title: 'Disk is full', source: 'disk', text: 'Found by CHECK_DISK.' })
    const [kept] = await checkJobs([disk], no.options)
    await checkJobs([{ ...disk, jobs: kept!.jobs, seen: kept!.seen }], no.options)
    expect(kept!.over).toBe(false)
    expect(no.confirmed).toHaveLength(1)
  })

  it('reports an alert about no AutoSys job as such, and asks once per job', async () => {
    const none = autosys({})
    expect((await checkJobs([alert(), alert({ key: 'k2' })], none.options)).map((r) => r.jobs)).toEqual([[], []])
    expect(none.asked).toEqual(['LOAD_TRADES'])
  })
})
