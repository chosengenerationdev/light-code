import type { DecisionQuestion } from '../decision/decide.js'
import type { ChatMessage } from '../providers/types.js'

/**
 * A feed's monitoring agent (Fire Code; asked for: "an option to enable agentic monitoring, where user can assign an
 * agent (with related system prompt) ... default can be dismiss information and success messages with agentic comment
 * on why it took that decision"; then "if there is an alert which was failing and new alert says that issue is no
 * longer there ... decide on dismissing", and "based on history if it is normal to see the alert around this time ...
 * snooze them for a while").
 *
 * The user's prompt says what to decide; the reply format below is always appended, so editing the prompt cannot break
 * reading the answer. The agent only *proposes*: Fire Code applies a decision only to an alert it sent, only an action
 * that alert allows, and a recovery only for an earlier alert it listed. With a decision model set up, a recovery and a
 * snooze are confirmed by it first (`resolvedQuestion`, `usualQuestion`).
 */

export type AlertDecisionKind = 'dismiss' | 'acknowledge' | 'snooze' | 'keep'

export interface AlertDecision {
  key: string
  action: AlertDecisionKind
  /** Why, in a sentence - shown beside the alert and recorded with the action. */
  comment: string
  /** For a snooze: how long, 5 minutes to a day. */
  minutes?: number
  /** Earlier problem alerts this one says are fixed - each one of the `earlier` sent with it. */
  resolves?: string[]
}

export interface EarlierAlert {
  key: string
  title: string
  severity: string
  source: string
  /** When it came, in words. */
  at: string
  /** What it said, an excerpt - so a recovery can be judged against the problem it claims to end. */
  text?: string
}

/** How often the same alert came around this time of day before, from the feed's index. */
export interface UsualTime {
  /** Days, of the last `of`, on which it came within an hour of this time of day. */
  days: number
  of: number
  /** Times it came before in those days, all told. */
  times: number
  /** When it came near this time of day, newest first (up to 10, ISO UTC) - the evidence itself, not only the count. */
  recent: string[]
  /** Every earlier time in the window, all told (also outside this hour). */
  inWindow: number
}

export interface AgentAlert {
  key: string
  title: string
  severity: string
  /** What the severity means in Fire Code's colours (information, all clear, warning ...). */
  level: string
  source: string
  /** When it happened, in words. */
  at: string
  /** Epoch ms, for looking at what came before. */
  atMs?: number
  text: string
  /** What may be done with it: a problem outside the levels the agent decides for may only be snoozed or kept. */
  allowed?: AlertDecisionKind[]
  /** Problems still open from the same source before it - a recovery message may say they are fixed. */
  earlier?: EarlierAlert[]
  /** A check the user asked for: alerts about the same thing that came after it. */
  later?: EarlierAlert[]
  /** A check the user asked for: what Fire Code recorded about how the agent treated it (`alerts.rs` `agent_facts`). */
  facts?: string[]
  /** Filled by the executor from the feed's index when a snooze is allowed. */
  usual?: UsualTime
  /** The alert's document id in the feed's index - what the alert tools take as `doc`. */
  doc?: string
  /** The feed's same-alert key, when it maps one. */
  sameKey?: string
  /** The AutoSys job it is about and how that stands, when Fire Code has looked it up (`jobCheck.ts`). */
  job?: string
  /** Filled by the executor: the alert's own past, so the basics need no tool call (`alertHistoryBrief`). */
  history?: AlertHistoryBrief
}

/** What the agent is told of an alert's past without asking: exact counts, what people did, the same problem reworded. */
export interface AlertHistoryBrief {
  /** Earlier occurrences of the same alert (exact identity), and when. */
  sameBefore: number
  first?: string | undefined
  last?: string | undefined
  /** What people (and agents) did before with the same alert: counts, and the latest few with comments. */
  people?: string | undefined
  /** Times a person reversed an agent's decision on this alert - follow the people. */
  overridden?: number | undefined
  /** Alike alerts the decision model judged to be the same problem, worded differently or from elsewhere. */
  sameProblem?: { title: string; source: string; count: number; probability: number }[] | undefined
}

/**
 * The user asked the agent about alerts it has already seen, or never got (asked for: "question it on why it didn't take
 * certain action", "a button to ask agent to redo the full check again"): `check` decides again, `why` answers a question
 * and changes nothing.
 */
export interface AlertReview {
  mode: 'check' | 'why'
  question?: string
  /** Earlier questions and answers about the same alert, oldest first. */
  thread?: { who: 'you' | 'agent'; text: string }[]
}

/** The review part of a request, as Fire Code sent it; undefined for the agent's ordinary work. */
export function alertReviewFrom(value: unknown): AlertReview | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const { mode, question, thread } = value as Record<string, unknown>
  if (mode !== 'check' && mode !== 'why') return undefined
  const turns = (Array.isArray(thread) ? (thread as unknown[]) : [])
    .filter((t): t is { who: 'you' | 'agent'; text: string } => t !== null && typeof t === 'object' && ['you', 'agent'].includes(String((t as { who?: unknown }).who)) && typeof (t as { text?: unknown }).text === 'string')
    .slice(-8)
    .map((t) => ({ who: t.who, text: t.text.slice(0, 3000) }))
  return { mode, ...(typeof question === 'string' && question.trim().length > 0 ? { question: question.trim() } : {}), ...(turns.length > 0 ? { thread: turns } : {}) }
}

const REVIEW_FIELDS = '"later" are alerts about the same thing that came after it. "facts" is what Fire Code recorded: when it was sent to you, what you decided, and what this feed\'s settings let you do. "earlier" are problems before it that are still open.'

const CHECK_AGAIN = [
  'A person asked you to check the alerts below again from the start. Whatever was decided before does not bind you.',
  REVIEW_FIELDS,
  'For a problem, find out whether it is over: read the later alerts, and use your tools to look at the job or system itself when you have one that can.',
  'Dismiss a problem only when a later alert or a tool shows that this same thing works again, and name that evidence, with its time, in the comment. A job that ran successfully after it failed is over. If nothing shows it, "keep" and say what you looked at and what is missing.',
].join('\n')

const ANSWER_WHY = [
  'A person asks you about the alert below: why you did or did not do something with it. Answer them. Nothing is changed by this answer.',
  REVIEW_FIELDS,
  'You keep no memory between runs, so take what happened from "facts" and from your recorded comments; never invent a reason. Say plainly which of them was the cause. If the cause is a setting, name it. If the facts do not show the cause, say so.',
  'You may use your tools to see how things are now. If the problem looks over, say so and tell them to press "Check again", which lets you act on it.',
  'Answer in plain words, in at most 150 words, without JSON. Times are UTC: say so when you give one.',
].join('\n')

export const DECISION_KINDS: readonly AlertDecisionKind[] = ['dismiss', 'acknowledge', 'snooze', 'keep']

const REPLY_FORMAT = [
  'Reply with JSON only: an array with one object per alert, in this shape:',
  '[{"key": "<the alert\'s key>", "action": "dismiss" | "acknowledge" | "snooze" | "keep", "comment": "<one sentence: why>", "minutes": <for a snooze: 5 to 1440>, "resolves": ["<key of an earlier alert this one says is fixed>"]}]',
  '"dismiss": nobody needs to look at it. "acknowledge": noted, nothing to do now. "snooze": usual at this time, look again after "minutes". "keep": leave it for a person.',
  'Use only an action listed in the alert\'s "allowed". Put in "resolves" only keys from the alert\'s own "earlier" list, and only when this alert plainly says that problem is over.',
  '"usual" says on how many of the last days the same alert came within an hour of this time of day.',
  '"history" is the alert\'s past: "sameBefore" occurrences of the same alert, "people" what colleagues (and agents) did with it before and why, "overridden" how often a person reversed an agent here, "sameProblem" alerts worded differently that the decision model judged to be the same problem. What people did before is the strongest guide: follow it, and never repeat a decision people reversed.',
  'Decide each alert from what it says. When unsure, "keep". Every comment says why, in plain words a colleague would understand.',
].join('\n')

/** What it is told when it has tools: check before deciding, and hand the decisions in through attempt_completion. */
export function alertAgentToolNote(toolNames: readonly string[], answering = false): string {
  const jobTools = toolNames.filter((name) => name.startsWith('autosys_'))
  return [
    `You may use these tools to look things up before deciding: ${toolNames.join(', ')}.`,
    'The alert tools (investigate_alert, alert_history, alert_stats, alert_context, alert_incidents, alert_search) take the feed\'s name and an alert\'s "doc". Use them when an alert is not plain from what it says and its "history" - for a problem you are unsure of, a storm of alerts, or something that may share a cause with other feeds - not for every alert.',
    ...(jobTools.length > 0
      ? ['AutoSys, the job scheduler, is connected. When a problem is about one of its jobs, look the job up (autosys_status, autosys_runs; autosys_job_log for why it failed) instead of judging from the alert alone. A job that has run successfully since is over: say when it ran in your comment.']
      : []),
    'Nobody is watching and nobody can answer a question - do not ask one. Use a tool only when it helps decide.',
    answering ? 'When you know the answer, call attempt_completion with it as the result.' : 'When you have decided, call attempt_completion with the JSON list of decisions (described below) as its result.',
  ].join('\n')
}

/** Every tool the scheduled jobs in these settings may use - what the feed dialog ticks to begin with. */
export function scheduledJobTools(schedules: Readonly<Record<string, { allowedTools?: readonly string[] | undefined }>> | undefined): string[] {
  const all = new Set<string>()
  for (const schedule of Object.values(schedules ?? {})) for (const t of schedule.allowedTools ?? []) all.add(t)
  return [...all].sort()
}

/** An alert as the model sees it: the epoch time is for Fire Code's own arithmetic only. */
function withoutAtMs(alert: AgentAlert): Omit<AgentAlert, 'atMs'> {
  const copy: Partial<AgentAlert> = { ...alert }
  delete copy.atMs
  return copy as Omit<AgentAlert, 'atMs'>
}

export function alertAgentMessages(prompt: string, feed: string, alerts: AgentAlert[], skill?: { name: string; text: string }, toolNote?: string, review?: AlertReview): ChatMessage[] {
  // The feed's skill follows the instructions and comes before the reply format, so it can say what to do without being
  // able to change how to answer.
  const guide = skill === undefined ? '' : `\n\nFollow the skill "${skill.name}" below where it applies.\n\n<skill name="${skill.name}">\n${skill.text.trim()}\n</skill>`
  const system = `${prompt.trim()}${guide}${toolNote !== undefined ? `\n\n${toolNote}` : ''}\n\n${review === undefined ? REPLY_FORMAT : review.mode === 'why' ? ANSWER_WHY : `${CHECK_AGAIN}\n\n${REPLY_FORMAT}`}`
  const said = (review?.thread ?? []).map((t) => `${t.who === 'you' ? 'They asked' : 'You answered'}: ${t.text}`).join('\n\n')
  const asked = review?.mode === 'why' ? `\n\n${said.length > 0 ? `${said}\n\n` : ''}Their question: ${review.question ?? 'Why did you not act on this alert?'}` : ''
  const user = `${review === undefined ? 'Alerts that just arrived' : 'From the alerts'} in the feed "${feed}":\n\n${JSON.stringify(
    alerts.map((full) => ({ ...withoutAtMs(full), text: full.text.slice(0, 1500), ...(full.earlier !== undefined ? { earlier: full.earlier.slice(0, 10) } : {}) })),
    null,
    1,
  )}${asked}`
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

/**
 * The decisions in a reply, for the alerts that were sent only, each an action that alert allows; a recovery names only
 * earlier alerts sent with it. Anything else in the reply is ignored.
 */
export function parseAlertDecisions(reply: string, sent: readonly Pick<AgentAlert, 'key' | 'allowed' | 'earlier'>[]): AlertDecision[] {
  const start = reply.indexOf('[')
  const end = reply.lastIndexOf(']')
  if (start < 0 || end <= start) throw new Error('The monitoring agent did not answer with a list of decisions.')
  let parsed: unknown
  try {
    parsed = JSON.parse(reply.slice(start, end + 1))
  } catch {
    throw new Error("The monitoring agent's answer was not valid JSON.")
  }
  if (!Array.isArray(parsed)) throw new Error('The monitoring agent did not answer with a list of decisions.')
  const byKey = new Map(sent.map((a) => [a.key, a]))
  const seen = new Set<string>()
  const decisions: AlertDecision[] = []
  for (const item of parsed) {
    if (item === null || typeof item !== 'object') continue
    const { key, action, comment, minutes, resolves } = item as Record<string, unknown>
    if (typeof key !== 'string' || seen.has(key)) continue
    const alert = byKey.get(key)
    if (alert === undefined || typeof action !== 'string' || !DECISION_KINDS.includes(action as AlertDecisionKind)) continue
    const allowed = alert.allowed ?? ['dismiss', 'acknowledge', 'keep']
    // An action the alert does not allow is read as "keep": the agent's comment still says what it thought.
    const kind = allowed.includes(action as AlertDecisionKind) ? (action as AlertDecisionKind) : 'keep'
    seen.add(key)
    const said = typeof comment === 'string' ? comment.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
    const earlier = new Set((alert.earlier ?? []).map((e) => e.key))
    const fixed = Array.isArray(resolves) ? [...new Set(resolves.filter((k): k is string => typeof k === 'string' && earlier.has(k)))] : []
    decisions.push({
      key,
      action: kind,
      comment: said.length > 0 ? said : 'No reason given.',
      ...(kind === 'snooze' ? { minutes: Math.min(1440, Math.max(5, Math.round(typeof minutes === 'number' && Number.isFinite(minutes) ? minutes : 60))) } : {}),
      ...(fixed.length > 0 ? { resolves: fixed } : {}),
    })
  }
  return decisions
}

/**
 * On how many of the last `days` days the same alert came within an hour of this time of day (UTC clock, so a day
 * boundary in any zone does not split an hour), from the times it came before.
 */
export function usualAtThisTime(times: readonly number[], at: number, days = 14): UsualTime {
  const minuteOf = (ms: number): number => Math.floor((((ms % 86_400_000) + 86_400_000) % 86_400_000) / 60_000)
  const here = minuteOf(at)
  const since = at - days * 86_400_000
  const hit = new Set<number>()
  const recent: number[] = []
  let count = 0
  let inWindow = 0
  for (const t of times) {
    if (t >= at || t < since) continue
    inWindow += 1
    const gap = Math.abs(minuteOf(t) - here)
    if (Math.min(gap, 1440 - gap) > 60) continue
    count += 1
    recent.push(t)
    hit.add(Math.floor((at - t + 3_600_000) / 86_400_000))
  }
  recent.sort((x, y) => y - x)
  return { days: hit.size, of: days, times: count, recent: recent.slice(0, 10).map((t) => new Date(t).toISOString()), inWindow }
}

/**
 * The decision model's check before an earlier problem is dismissed as fixed by a later alert (asked for: "agent should
 * give sufficient info to decision model to make decision"): both alerts in full - title, severity, source, time and
 * text - and what the agent proposes and why.
 */
export function resolvedQuestion(later: AgentAlert, earlier: EarlierAlert, proposal: AlertDecision): DecisionQuestion {
  return {
    kind: 'yesno',
    question: 'An earlier alert reported a problem. Does the later alert, from the same source, say that this same problem is now fixed or no longer happening - so the earlier alert needs nobody any more?',
    inputs: {
      json: {
        earlier: { title: earlier.title, severity: earlier.severity, source: earlier.source, at: earlier.at, text: (earlier.text ?? '').slice(0, 1500) },
        later: { title: later.title, severity: later.severity, level: later.level, source: later.source, at: later.at, text: later.text.slice(0, 1500) },
        proposedBy: 'the monitoring agent',
        proposal: { action: 'dismiss the earlier alert as fixed', reason: proposal.comment },
      },
    },
  }
}

/**
 * The decision model's check before any alert is dismissed or acknowledged - left for nobody to look at (asked for: "make
 * sure agent uses decision model if configured for all the decisions"): the alert in full, its past (what people did with
 * it before, how often it came), and what the agent proposes and why. A problem is asked as a problem; information and
 * all-clear are asked whether they really need nobody.
 */
export function leaveAlertQuestion(alert: AgentAlert, proposal: AlertDecision, problem: boolean): DecisionQuestion {
  const doing = proposal.action === 'dismiss' ? 'dismiss it' : 'acknowledge it and do nothing'
  return {
    kind: 'yesno',
    question: problem
      ? `This alert reports a problem (${alert.level}). Is it safe that nobody looks at it now - the monitoring agent proposes to ${doing}?`
      : `This alert is ${alert.level} (severity "${alert.severity}"). Is it really only information that needs nobody - the monitoring agent proposes to ${doing}?`,
    inputs: {
      json: {
        alert: { title: alert.title, severity: alert.severity, level: alert.level, source: alert.source, at: alert.at, text: alert.text.slice(0, 1500) },
        history: alert.history ?? 'none known',
        usual: alert.usual ?? 'not asked',
        ...(alert.later !== undefined && alert.later.length > 0 ? { laterAlertsAboutTheSameThing: alert.later.slice(0, 5).map((l) => ({ ...l, text: (l.text ?? '').slice(0, 600) })) } : {}),
        proposedBy: 'the monitoring agent',
        proposal: { action: proposal.action, reason: proposal.comment },
      },
    },
  }
}

/** The decision model's judgement of whether an alike alert - worded differently, or from elsewhere - is the same problem. */
export function sameProblemQuestion(alert: { title: string; source: string; severity: string; text: string }, other: { title: string; source: string; severity: string }): DecisionQuestion {
  return {
    kind: 'yesno',
    question: 'Do these two alerts report the same underlying problem (the same thing broken in the same place), even if worded differently?',
    inputs: {
      json: {
        alert: { title: alert.title, source: alert.source, severity: alert.severity, text: alert.text.slice(0, 1200) },
        other: { title: other.title, source: other.source, severity: other.severity },
      },
    },
  }
}

/**
 * The decision model's check before an alert is snoozed as usual at this time: the alert in full, how often and exactly
 * when the same alert came around this time of day before, and what the agent proposes and why.
 */
export function usualQuestion(alert: AgentAlert, proposal: AlertDecision): DecisionQuestion {
  const minutes = proposal.minutes ?? 60
  return {
    kind: 'yesno',
    question: `Judging by when the same alert came before, is this alert normal at this time of day, so that it is safe to look at it again in ${minutes} minutes rather than now?`,
    inputs: {
      json: {
        alert: { title: alert.title, severity: alert.severity, level: alert.level, source: alert.source, at: alert.at, text: alert.text.slice(0, 1500) },
        history: alert.usual
          ? {
              summary: `came within an hour of this time of day on ${alert.usual.days} of the last ${alert.usual.of} days (${alert.usual.times} times), and ${alert.usual.inWindow} times in those days in all`,
              timesNearThisHour: alert.usual.recent,
            }
          : 'no history could be read',
        proposedBy: 'the monitoring agent',
        proposal: { action: `snooze for ${minutes} minutes`, reason: proposal.comment },
      },
    },
  }
}
