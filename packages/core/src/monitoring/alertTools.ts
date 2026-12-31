/**
 * The smart alert tools (asked for: "smart tools so that agent can do smart agentic monitoring or investigation").
 * Read only except `alert_action`, which always asks. The same tools serve the feed's monitoring agent and a chat
 * investigating an alert; `alertAnalysis.ts` does the work, `AlertAccess` says where the feeds and connections come from.
 */

import { localAlertTime } from './localTime.js'
import { z } from 'zod'

import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import {
  alertContext,
  alertPast,
  alertPrecedents,
  alertStats,
  feedIncidents,
  investigateAlert,
  resolveAlert,
  type AlertAccess,
  type Investigation,
  type Precedents,
} from './alertAnalysis.js'
import { searchAlertFeed, type PastAlerts } from './alertFeed.js'
import { feedNamed } from './alertAnalysis.js'

/** A time as the model may give it: epoch ms or a date-time it can write. */
const when = z.union([z.number(), z.string()]).optional()
function timeOf(value: number | string | undefined): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'number') return value < 10_000_000_000 ? value * 1000 : value
  const parsed = Date.parse(value)
  if (Number.isNaN(parsed)) throw new Error(`"${value}" is not a time (write it like 2026-12-19T03:00:00Z).`)
  return parsed
}
/** UTC, which every tool here takes back, with this computer's local time beside it - the one to quote to the person. */
const iso = (ms: number | undefined): string => (ms === undefined || ms === 0 ? '-' : `${new Date(ms).toISOString().replace('.000Z', 'Z')} (${localAlertTime(ms)})`)
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const alertRef = {
  feed: z.string().describe('The alert feed, by name.'),
  doc: z.string().optional().describe("The alert's document id in the feed's index (best: the alert exactly as recorded)."),
  title: z.string().optional().describe("The alert's title, when no document id is known."),
  source: z.string().optional().describe("The alert's source, with the title."),
  at: when.describe('When the alert came (ISO time or epoch ms); now when absent.'),
}

function renderPast(past: PastAlerts): string[] {
  const lines = [`The same alert before: ${past.same}${past.more ? '+' : ''} time(s)${past.same > 0 ? `, first ${iso(past.first)}, last ${iso(past.last)}` : ''}.`]
  if (past.kinds.length === 0) lines.push('Alike alerts: none found.')
  else {
    lines.push('Alike alerts (not the same alert):')
    for (const k of past.kinds.slice(0, 10)) {
      const how = k.by === 'meaning' ? `by meaning${k.score !== undefined ? ` ${k.score.toFixed(2)}` : ''}` : 'by words'
      const same = k.sameProblem !== undefined ? ` · decision model: same problem ${(k.sameProblem * 100).toFixed(0)}%` : ''
      lines.push(`- "${k.title}" (${k.source || 'no source'}, ${k.severity || '?'}) - ${k.count > 0 ? `${k.count}×, last ${iso(k.last)}` : 'kept in the meanings cache'} · ${how}${same}`)
    }
  }
  return lines
}

function renderPrecedents(p: Precedents | undefined): string[] {
  if (p === undefined) return ['What people did before: unknown (no team history set up).']
  if (p.total === 0) return ['What people did before: nothing recorded for this alert.']
  const counts = Object.entries(p.byAction).map(([action, n]) => `${action} ${n.people} by people${n.agents > 0 ? `, ${n.agents} by agents` : ''}`)
  const lines = [`What people did before (${p.total}): ${counts.join('; ')}.`]
  for (const r of p.recent) lines.push(`- ${iso(r.at * 1000)} ${r.action}${r.until !== undefined ? ` until ${iso(r.until * 1000)}` : ''} by ${r.by}${r.comment ? `: "${r.comment}"` : ''}`)
  for (const o of p.overridden) lines.push(`- Overridden: an agent's ${o.agentAction}${o.agentComment ? ` ("${o.agentComment}")` : ''} was reversed (${o.reversal}) by ${o.reversedBy} at ${iso(o.at * 1000)}.`)
  return lines
}

export function renderInvestigation(found: Investigation): string {
  const a = found.alert
  const lines = [
    `Alert in "${a.feed}": "${a.title}" · source ${a.source || '-'} · severity ${a.severity || '-'} · ${iso(a.at)}${a.id ? ` · doc ${a.id}` : ''}`,
    ...(a.text ? [`Message: ${a.text.slice(0, 1500)}`] : []),
    '',
    ...renderPast(found.past),
    '',
    ...renderPrecedents(found.precedents),
    '',
    `Around this time of day: came within an hour of it on ${found.usual.days} of the last ${found.usual.of} days (${found.usual.times} times).`,
    '',
    found.around.length === 0 ? 'Nothing else alerted within 30 minutes.' : 'Also alerting within 30 minutes (earliest first):',
    ...found.around.slice(0, 20).map((k) => `- ${iso(k.first)} [${k.feed}] "${k.title}" (${k.source || '-'}, ${k.severity || '?'}) ${k.count}×`),
  ]
  return lines.join('\n')
}

const investigateSchema = z.object(alertRef)
export function createInvestigateAlertTool(access: AlertAccess): Tool<z.infer<typeof investigateSchema>> {
  return {
    name: 'investigate_alert',
    group: 'read',
    description:
      'Everything to look at first about an alert, in one call: the alert, how often the same alert came before, alike alerts (by words and meaning, ' +
      'with the decision model judging whether they are the same problem), what people and agents did before with it (and where people reversed an ' +
      "agent), whether it is usual at this time of day, and what else alerted around it in every feed. Start an alert investigation here.",
    parametersSchema: investigateSchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        return { content: renderInvestigation(await investigateAlert(access, { ...params, at: timeOf(params.at) }, context.signal)) }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const historySchema = z.object(alertRef)
export function createAlertHistoryTool(access: AlertAccess): Tool<z.infer<typeof historySchema>> {
  return {
    name: 'alert_history',
    group: 'read',
    description:
      "An alert's past: the same alert before (exactly - by the feed's key, or source and title with numbers and ids ignored), alike alerts by kind " +
      '(the decision model says which are the same problem), and what people and agents did with it before, with their comments.',
    parametersSchema: historySchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        const alert = await resolveAlert(access, { ...params, at: timeOf(params.at) }, context.signal)
        const [past, precedents] = await Promise.all([alertPast(access, alert, context.signal), alertPrecedents(access, alert).catch(() => undefined)])
        return { content: [...renderPast(past), '', ...renderPrecedents(precedents)].join('\n') }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const statsSchema = z.object({
  feed: z.string().describe('The alert feed, by name.'),
  from: when.describe('Start (ISO time or epoch ms); 7 days ago when absent.'),
  until: when.describe('End; now when absent.'),
  interval: z.enum(['hour', 'day']).optional().describe('Bucket size; by the range when absent.'),
  by: z.enum(['source', 'severity']).optional().describe('Also count by source or severity.'),
  words: z.string().optional().describe('Only alerts with these words (simple query syntax).'),
  sources: z.array(z.string()).optional().describe('Only these sources.'),
  severities: z.array(z.string()).optional().describe('Only these severity words.'),
  sameAsDoc: z.string().optional().describe('Only occurrences of the same alert as this document.'),
  sameAsTitle: z.string().optional().describe('Only occurrences of the same alert as this title (with sameAsSource).'),
  sameAsSource: z.string().optional().describe('With sameAs: the alert\'s source, when it is not looked up by document id.'),
})
export function createAlertStatsTool(access: AlertAccess): Tool<z.infer<typeof statsSchema>> {
  return {
    name: 'alert_stats',
    group: 'read',
    description:
      "Counts of a feed's alerts over time, from the index's own aggregations: per hour or day, optionally by source or severity, narrowed by words, " +
      'sources, severities or to occurrences of one alert; with the last 24 hours against the daily average of the 7 days before. For "is this ' +
      'unusual", "when did it start", "is it getting worse".',
    parametersSchema: statsSchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        const sameAs = params.sameAsDoc !== undefined || params.sameAsTitle !== undefined ? { feed: params.feed, doc: params.sameAsDoc, title: params.sameAsTitle, source: params.sameAsSource } : undefined
        const stats = await alertStats(access, { feed: params.feed, from: timeOf(params.from), until: timeOf(params.until), interval: params.interval, by: params.by, words: params.words, sources: params.sources, severities: params.severities, sameAs }, context.signal)
        const lines = [
          `${stats.total} alert(s) from ${iso(stats.from)} to ${iso(stats.until)}. Last 24 hours: ${stats.trend.last24h}; the 7 days before averaged ${stats.trend.dailyAverageBefore} a day.`,
          `Per ${stats.interval} (only those with alerts):`,
          ...stats.buckets.slice(-72).map((b) => `- ${iso(b.at)} ${b.count}`),
          ...(stats.by !== undefined ? [`By ${params.by}:`, ...stats.by.map((b) => `- ${b.value}: ${b.count}`)] : []),
        ]
        return { content: lines.join('\n') }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const contextSchema = z.object({
  at: when.describe('The time to look around (ISO time or epoch ms); now when absent.'),
  minutes: z.number().int().min(1).max(1440).optional().describe('How far either side; 30 when absent.'),
})
export function createAlertContextTool(access: AlertAccess): Tool<z.infer<typeof contextSchema>> {
  return {
    name: 'alert_context',
    group: 'read',
    description: 'What else alerted around a time, in every alert feed, by kind and earliest first - for one root cause behind several alerts.',
    parametersSchema: contextSchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        const at = timeOf(params.at) ?? Date.now()
        const kinds = await alertContext(access, at, params.minutes ?? 30, context.signal)
        if (kinds.length === 0) return { content: `Nothing alerted within ${params.minutes ?? 30} minutes of ${iso(at)}.` }
        return { content: [`Around ${iso(at)}, earliest first:`, ...kinds.map((k) => `- ${iso(k.first)}${k.last !== k.first ? `..${iso(k.last)}` : ''} [${k.feed}] "${k.title}" (${k.source || '-'}, ${k.severity || '?'}) ${k.count}×`)].join('\n') }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const incidentsSchema = z.object({
  feed: z.string().describe('The alert feed, by name.'),
  hours: z.number().min(1).max(168).optional().describe('How far back; 6 when absent.'),
  gapMinutes: z.number().int().min(1).max(240).optional().describe('Alerts from one source further apart than this start a new incident; 15 when absent.'),
})
export function createAlertIncidentsTool(access: AlertAccess): Tool<z.infer<typeof incidentsSchema>> {
  return {
    name: 'alert_incidents',
    group: 'read',
    description: "A feed's recent alerts grouped into incidents - occurrences of the same alert together, kinds from one source close in time - so a storm is decided incident by incident.",
    parametersSchema: incidentsSchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        const incidents = await feedIncidents(access, params.feed, params.hours ?? 6, params.gapMinutes ?? 15, context.signal)
        if (incidents.length === 0) return { content: 'No alerts in that time.' }
        const lines = [`${incidents.length} incident(s), newest first:`]
        for (const i of incidents.slice(0, 25)) {
          lines.push(`- ${iso(i.first)}..${iso(i.last)} ${i.sources.join(', ') || '-'}: ${i.count} alert(s) - ${i.kinds.slice(0, 4).map((k) => `"${k.title}" ${k.severity} ${k.count}×`).join('; ')}${i.kinds.length > 4 ? ` and ${i.kinds.length - 4} more kinds` : ''} (docs ${i.docs.slice(0, 5).join(', ')})`)
        }
        return { content: lines.join('\n') }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const searchSchema = z.object({
  feed: z.string().describe('The alert feed, by name.'),
  words: z.string().optional().describe('Words (simple query syntax: disk -test "out of space").'),
  severities: z.array(z.string()).optional().describe('Only these severity words.'),
  sources: z.array(z.string()).optional().describe('Only these sources.'),
  from: when.describe('Came at or after (ISO time or epoch ms).'),
  until: when.describe('Came at or before (ISO time or epoch ms).'),
  size: z.number().int().min(1).max(100).optional().describe('How many to return, newest first (25 when absent).'),
})
export function createAlertSearchTool(access: AlertAccess): Tool<z.infer<typeof searchSchema>> {
  return {
    name: 'alert_search',
    group: 'read',
    description: "Searches every alert in a feed's index - words, severities, sources and time - newest first, with each alert's document id.",
    parametersSchema: searchSchema,
    async execute(params, context): Promise<ToolResult> {
      try {
        const feed = await feedNamed(access, params.feed)
        const client = await access.client(feed.storeId)
        const found = await searchAlertFeed(client, feed.spec, { words: params.words, severities: params.severities, sources: params.sources, from: timeOf(params.from), until: timeOf(params.until), size: params.size ?? 25 }, context.signal)
        if (found.alerts.length === 0) return { content: 'No alerts match.' }
        return { content: [`${found.total} match; newest ${found.alerts.length}:`, ...found.alerts.map((a) => `- ${iso(a.at)} doc ${a.id} · "${a.title}" (${a.source || '-'}, ${a.severity})`)].join('\n') }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

/** The tools every user of them gets. */
export function createAlertReadTools(access: AlertAccess): Tool[] {
  return [createInvestigateAlertTool(access), createAlertHistoryTool(access), createAlertStatsTool(access), createAlertContextTool(access), createAlertIncidentsTool(access), createAlertSearchTool(access)] as unknown as Tool[]
}

export const ALERT_READ_TOOL_NAMES = ['investigate_alert', 'alert_history', 'alert_stats', 'alert_context', 'alert_incidents', 'alert_search'] as const

const nowSchema = z.object({
  feed: z.string().optional().describe('One feed, by name; every feed when absent.'),
  hours: z.number().min(1).max(720).optional().describe('Only alerts that came in the last so many hours; 24 when absent. Open ones are always included.'),
  states: z
    .array(z.enum(['open', 'acknowledged', 'snoozed', 'older', 'info', 'dismissed']))
    .optional()
    .describe('Only these states. Absent: all but dismissed. "older" is a problem past the time the feed counts as open, never acted on.'),
  limit: z.number().int().min(1).max(200).optional().describe('How many alerts to list per feed, worst first then newest; 50 when absent.'),
})

interface AlertsNowAnswer {
  feeds: {
    name: string
    title: string
    level: string
    paused: boolean
    lastPoll?: number | null
    error?: string | null
    counts: Record<string, number>
    matched: number
    alerts: { doc: string; at: number; title: string; source: string; severity: string; level: string; state: string; text: string; last?: string; agent?: string }[]
  }[]
}

/**
 * The alerts as the dashboard shows them, in one call - for "email me the state of alerts every morning". The other tools
 * ask the feed's index, which does not know what is open, acknowledged or snoozed here; Fire Code does.
 */
export function createAlertsNowTool(ask: (args: Record<string, unknown>) => Promise<unknown>): Tool<z.infer<typeof nowSchema>> {
  return {
    name: 'alerts_now',
    group: 'read',
    description:
      "The current state of Fire Code's alert feeds, as its dashboard shows them: each feed's colour and counts, and its alerts with state (open, acknowledged, " +
      'snoozed...), severity, source, time, message and what was last done with each. Start here for a status report or "what is alerting now"; needs no feed name.',
    parametersSchema: nowSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const answer = (await ask({ ...params })) as AlertsNowAnswer
        if (answer.feeds.length === 0) return { content: 'No alert feeds are set up in Fire Code.' }
        return {
          content: answer.feeds
            .map((feed) => {
              const counts = Object.entries(feed.counts).map(([state, n]) => `${n} ${state}`).join(', ')
              return [
                `## ${feed.title} (${feed.name}): ${feed.level.toUpperCase()}${feed.paused ? ' - PAUSED' : ''} · ${counts || 'no alerts'} · last read ${iso(feed.lastPoll ? feed.lastPoll * 1000 : undefined)}`,
                // Said first: a feed that cannot be read must not pass for a quiet one.
                ...(feed.error ? [`This feed could not be read last time, so what follows may be out of date: ${feed.error}`] : []),
                ...(feed.matched > feed.alerts.length ? [`Listing ${feed.alerts.length} of ${feed.matched}.`] : []),
                ...feed.alerts.map(
                  (a) =>
                    `- [${a.state}] ${a.severity || a.level} · ${iso(a.at)} · "${a.title}" (${a.source || '-'}) doc ${a.doc}` +
                    `${a.text ? `\n  ${a.text.replace(/\s+/g, ' ').trim()}` : ''}${a.last ? `\n  Last action: ${a.last}` : ''}${a.agent ? `\n  Monitoring agent: ${a.agent}` : ''}`,
                ),
                ...(feed.alerts.length === 0 ? ['Nothing in that time.'] : []),
              ].join('\n')
            })
            .join('\n\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const actionSchema = z.object({
  feed: z.string().describe('The alert feed, by name.'),
  docs: z.array(z.string()).min(1).max(50).describe("The alerts' document ids."),
  action: z.enum(['ack', 'unack', 'snooze', 'unsnooze', 'dismiss', 'restore']).describe('ack, unack, snooze, unsnooze, dismiss or restore.'),
  minutes: z.number().int().min(1).max(43_200).optional().describe('For snooze (required) or a time-limited acknowledgement.'),
  comment: z.string().max(2000).optional().describe('Why - recorded for the team with the action.'),
})

/**
 * Acting on alerts from a chat (`edit`, always asks): acknowledge, snooze, dismiss or undo, recorded for the team as the
 * person who approved it. The preview names each alert as Fire Code holds it (invariant 8).
 */
export function createAlertActionTool(act: (op: string, args: Record<string, unknown>) => Promise<unknown>): Tool<z.infer<typeof actionSchema>> {
  const words: Record<string, string> = { ack: 'Acknowledge', unack: 'Take back the acknowledgement of', snooze: 'Snooze', unsnooze: 'End the snooze of', dismiss: 'Dismiss', restore: 'Restore' }
  return {
    name: 'alert_action',
    group: 'edit',
    alwaysAsk: true,
    description: 'Acknowledge, snooze, dismiss or restore alerts of a feed, with a comment recorded for the team in your name. Always asks the user; use it when they asked.',
    parametersSchema: actionSchema,
    async preview(params): Promise<ToolPreview> {
      const lines = [`${words[params.action] ?? params.action} ${params.docs.length} alert(s) in "${params.feed}"${params.action === 'snooze' ? ` for ${String(params.minutes ?? '?')} minutes` : ''}:`]
      try {
        const shown = (await act('alertDescribe', { feed: params.feed, docs: params.docs })) as { alerts?: { doc: string; title: string; source: string; severity: string; at: number }[] }
        const found = shown.alerts ?? []
        for (const doc of params.docs) {
          const a = found.find((x) => x.doc === doc)
          lines.push(a !== undefined ? `- ${iso(a.at)} "${a.title}" (${a.source || '-'}, ${a.severity})` : `- ${doc}: not among the alerts Fire Code keeps for this feed`)
        }
      } catch (error) {
        lines.push(`(could not read them: ${message(error)})`)
      }
      if (params.comment !== undefined && params.comment.trim().length > 0) lines.push('', `Comment: ${params.comment}`)
      return { kind: 'text', text: lines.join('\n') }
    },
    async execute(params): Promise<ToolResult> {
      try {
        const answer = (await act('alertAct', params as unknown as Record<string, unknown>)) as { changed?: number; missing?: string[] }
        return { content: `Done: ${answer.changed ?? 0} alert(s) changed${(answer.missing ?? []).length > 0 ? `; not kept here: ${(answer.missing ?? []).join(', ')}` : ''}.` }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}
