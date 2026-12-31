/**
 * Looking a failed job up in AutoSys again, for a feed's monitoring agent (asked for: "if it knows that certain job failure
 * is an autosys job, if autosys is enabled, it should be able to recheck the job status using autosys tools to auto clear it").
 *
 * The agent sees an alert once, when it arrives, and many jobs send no alert when they are run again and succeed. So Fire
 * Code asks this again now and then for each open problem. Which job it is comes from AutoSys, not from a model: names that
 * could be a job are taken from the alert, and one counts only when AutoSys knows it. The scheduler also says whether it ran
 * since; the last question - is this alert about that run? - goes to a model (`confirm`), and only when a job has recovered.
 */

import { isAutosysName, type AutosysRun } from '../atlassian/autosys.js'
import { parseAutosysTime } from '../atlassian/autosysSchedule.js'
import type { DecisionQuestion } from '../decision/decide.js'

export interface JobCheckAlert {
  key: string
  title: string
  source: string
  text: string
  level: string
  atMs: number
  sameKey?: string | undefined
  fields?: Record<string, string> | undefined
  /** From an earlier check: its jobs, and each one's run as last seen. */
  jobs?: string[] | undefined
  seen?: Record<string, string> | undefined
}

export interface JobCheckResult {
  key: string
  /** The AutoSys jobs it is about; none: not an AutoSys job, and not asked about again. */
  jobs: string[]
  seen: Record<string, string>
  /** How the jobs stand, in words. */
  state: string
  /** The problem is over: every job ran successfully since. */
  over: boolean
  comment?: string
}

/** Names tried per alert: each is a request to AutoSys. */
const MAX_NAMES = 8
const NOT_NAMES = new Set(['FAILED', 'FAILURE', 'ERROR', 'ALERT', 'WARNING', 'CRITICAL', 'STATUS', 'NAME', 'AUTOSYS', 'PROD', 'UTC'])

/** Written like a job: an underscore, or letters with digits, or a word in capitals. */
function nameLike(word: string): boolean {
  if (word.length < 4 || !isAutosysName(word) || !/[A-Za-z]{2}/.test(word) || NOT_NAMES.has(word.toUpperCase())) return false
  return word.includes('_') || (/\d/.test(word) && /[A-Za-z]{3}/.test(word)) || /^[A-Z][A-Z0-9.#-]{3,}$/.test(word)
}

const words = (text: string): string[] => (text.match(/[A-Za-z0-9._#-]+/g) ?? []).map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))

/**
 * Names that could be the alert's job, the likeliest first: what a field, the key or the title says, then the message.
 * Kept apart because a job merely mentioned in the message ("found by CHECK_DISK") counts only when nothing better does.
 */
export function jobCandidates(alert: Pick<JobCheckAlert, 'title' | 'source' | 'text' | 'sameKey' | 'fields'>): { said: string[]; mentioned: string[] } {
  const said: string[] = []
  const mentioned: string[] = []
  const add = (list: string[], name: string): void => {
    if (!said.includes(name) && !mentioned.includes(name) && said.length + mentioned.length < MAX_NAMES) list.push(name)
  }
  for (const [field, value] of Object.entries(alert.fields ?? {})) {
    const name = value.trim()
    if (/job/i.test(field) && name.length >= 2 && isAutosysName(name) && /[A-Za-z]/.test(name)) add(said, name)
  }
  for (const text of [alert.title, alert.sameKey ?? '', alert.source]) for (const word of words(text)) if (nameLike(word)) add(said, word)
  for (const match of alert.text.matchAll(/\bjob(?:[ _]?name)?\b\s*[:=]?\s*["']?([A-Za-z0-9._#-]+)/gi)) {
    const word = (match[1] ?? '').replace(/[.-]+$/, '')
    if (nameLike(word)) add(mentioned, word)
  }
  for (const word of words(alert.text)) if (nameLike(word)) add(mentioned, word)
  return { said, mentioned }
}

const succeeded = (run: AutosysRun): boolean => /^(SU|SUCCESS)$/i.test(run.status.trim())
/** One run of a job as reported: another start, end, number or status is another moment. */
const identity = (run: AutosysRun): string => [run.status, run.runNum, run.lastStart, run.lastEnd].map((part) => part ?? '').join('|')

/**
 * Whether a job ran successfully after the alert. Once a run has been seen, only a *different* one counts, which needs no
 * clock. The first time there is nothing to compare with, so its end must lie between the alert and now - AutoSys gives
 * times without a zone, and one that reads as the future is in another zone and proves nothing.
 */
export function recovered(run: AutosysRun, before: string | undefined, alertAt: number, now: number): boolean {
  if (!succeeded(run)) return false
  if (before !== undefined) return before !== identity(run)
  const ended = parseAutosysTime(run.lastEnd)
  return ended !== undefined && ended > alertAt && ended <= now + 5 * 60_000
}

const describe = (run: AutosysRun): string =>
  `${run.name}: ${run.status}${run.lastStart !== undefined ? `, started ${run.lastStart}` : ''}${run.lastEnd !== undefined ? `, ended ${run.lastEnd}` : ''}`

export async function checkJobs(
  alerts: readonly JobCheckAlert[],
  options: {
    /** The job's latest run; undefined when AutoSys has no such job. Throws when it cannot be asked. */
    status: (job: string) => Promise<AutosysRun | undefined>
    /** A model's answer: does this successful run end what the alert reports? */
    confirm: (alert: JobCheckAlert, state: string) => Promise<boolean>
    now?: number
  },
): Promise<JobCheckResult[]> {
  const now = options.now ?? Date.now()
  // One request per job, however many alerts are about it.
  const asked = new Map<string, Promise<AutosysRun | undefined>>()
  const status = (job: string): Promise<AutosysRun | undefined> => {
    const known = asked.get(job)
    if (known !== undefined) return known
    const request = options.status(job)
    asked.set(job, request)
    return request
  }
  const runsOf = async (names: readonly string[]): Promise<AutosysRun[]> => {
    const runs: AutosysRun[] = []
    for (const name of names) {
      const run = await status(name)
      if (run !== undefined) runs.push({ ...run, name })
    }
    return runs
  }

  const results: JobCheckResult[] = []
  for (const alert of alerts) {
    let runs: AutosysRun[]
    if (alert.jobs !== undefined && alert.jobs.length > 0) runs = await runsOf(alert.jobs)
    else {
      const { said, mentioned } = jobCandidates(alert)
      runs = await runsOf(said)
      if (runs.length === 0) runs = await runsOf(mentioned)
    }
    const state = runs.map(describe).join('; ')
    const seen = Object.fromEntries(runs.map((run) => [run.name, identity(run)]))
    const result: JobCheckResult = { key: alert.key, jobs: runs.map((run) => run.name), seen, state, over: false }
    results.push(result)
    if (runs.length === 0) {
      // A job that was found before and is not now (deleted, or AutoSys answering oddly) is still that job.
      if (alert.jobs !== undefined && alert.jobs.length > 0) Object.assign(result, { jobs: alert.jobs, seen: alert.seen ?? {}, state: 'AutoSys did not report it this time.' })
      continue
    }
    if (!runs.every((run) => recovered(run, alert.seen?.[run.name], alert.atMs, now))) {
      // Several jobs: one that has recovered stays as it was seen, or it would count as unchanged once the last one follows.
      for (const run of runs) {
        const before = alert.seen?.[run.name]
        if (recovered(run, before, alert.atMs, now)) seen[run.name] = before ?? ''
      }
      continue
    }
    if (await options.confirm(alert, state)) {
      result.over = true
      result.comment = `AutoSys says it ran successfully after this alert. ${state}.`
    }
  }
  return results
}

/** Put to the decision model, or in words to the feed's own model. */
export function jobOverQuestion(alert: JobCheckAlert, state: string): DecisionQuestion {
  return {
    kind: 'yesno',
    question:
      'This alert reports a problem. AutoSys, the job scheduler, says the job named in it has since run successfully. Is the alert about that job not running properly (failed, late, stuck, missed), so that the successful run ends the problem and nobody needs to look at it any more?',
    inputs: { json: { alert: { title: alert.title, level: alert.level, source: alert.source, text: alert.text.slice(0, 1500) }, autosysNow: state } },
  }
}
