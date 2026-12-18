import type { ChatMessage } from '../providers/types.js'

/**
 * An agent explaining one alerted row on a monitor's grid (asked for: "bring in agent there, which can
 * explain the alert to user and suggest workaround or solution ... solution or workaround can be asked to
 * the user who adds that check", and "agent should be able to check the history of alert to see if it is
 * a repeating one or a new issue").
 *
 * Fire Code gathers the facts - the monitor, the author's advice for each rule that fired, the row, and
 * each alert's history worked out from the stored checks (new, ongoing for days, recurring at a time) -
 * and the background executor asks the model of the codebase monitoring uses, once. The model is told to
 * put the author's advice first and not to invent a fix where the author gave one.
 */

export const EXPLAIN_SYSTEM = [
  'You explain a monitoring alert to the person responsible for it, in Fire Code.',
  'You get the monitor, the author\'s advice for the rules that fired, the row the alert fired on, and each',
  'alert\'s history worked out from past checks. Write Markdown, at most about 200 words:',
  '1. **What is wrong** - one or two sentences, in plain words, naming the thing (job, host, feed).',
  '2. **New or known** - from the history: new today, ongoing since when, or recurring (how often, at what',
  '   time). Say it exactly as the history shows; never guess a pattern it does not show.',
  '3. **What to do** - the author\'s advice first, as given. Then, only if it helps, up to three concrete next',
  '   steps of your own, marked as suggestions. If there is no advice, say so and suggest checks to start with.',
  'No preamble, no repeating the input back, no code fences unless quoting a command from the advice.',
].join('\n')

/**
 * An alert another process recorded in an OpenSearch index (Fire Code's alert feeds), explained with the skill the feed
 * names for it. Without a skill Fire Code does not ask at all: it says no skill is associated (the user's rule).
 */
export const EXPLAIN_FEED_SYSTEM = [
  'You explain an alert to the person responsible for it, in Fire Code.',
  'You get the alert as recorded (title, severity, source, its text and fields) and the text of the skill the team',
  'wrote for alerts like it. Write Markdown, at most about 200 words:',
  '1. **What is wrong** - one or two sentences, in plain words, naming the system or source.',
  '2. **What to do** - what the skill says for this case, as given. Only then, if it helps, up to three concrete next',
  '   steps of your own, marked as suggestions. If the skill does not cover this alert, say so plainly.',
  'Never invent facts the alert does not show. No preamble, no repeating the input back.',
].join('\n')

export function explainMessages(context: Record<string, unknown>): ChatMessage[] {
  return [
    { role: 'system', content: context['kind'] === 'feedAlert' ? EXPLAIN_FEED_SYSTEM : EXPLAIN_SYSTEM },
    { role: 'user', content: `The alert, as Fire Code recorded it:\n\n${JSON.stringify(context, null, 2).slice(0, 24_000)}` },
  ]
}


/**
 * An alert whose HTML does not display properly, repaired by the model (asked for: "if there is any problem in
 * displaying the alert, possible for local agent fix and display it properly?"). The repair is shown in place of the
 * recorded HTML, labelled as the agent's, and Fire Code checks that it still says the same words - so the instructions
 * are about form only.
 */
export const REPAIR_HTML_SYSTEM = [
  'You repair the HTML of an alert so that it displays properly in a page. Another program wrote it; it may be broken,',
  'escaped twice, cut off, a table written as text, or styled for an email client.',
  'Rules:',
  '- Keep every word, number, name and value exactly as it is. Do not add, remove, summarise, translate or reorder content.',
  '- Keep the colours and highlights the author gave (text colours, cell and row backgrounds), as inline style attributes.',
  '- Fix the structure: close tags, rebuild tables from text that is plainly a table, undo double escaping (&amp;lt;),',
  '  turn line breaks in plain text into <br> or paragraphs.',
  '- Use only plain HTML with inline styles: no <script>, no event attributes, no external images, fonts or links to load.',
  '- Reply with the repaired HTML fragment only - no explanation, no Markdown fences.',
].join('\n')

export function repairHtmlMessages(html: string, problem: string | undefined): ChatMessage[] {
  const said = problem !== undefined && problem.trim().length > 0 ? `\n\nWhat the person sees wrong: ${problem.trim().slice(0, 1000)}` : ''
  return [
    { role: 'system', content: REPAIR_HTML_SYSTEM },
    { role: 'user', content: `The alert's HTML, as recorded:${said}\n\n${html.slice(0, 60_000)}` },
  ]
}

/** The HTML in a model's reply: without a Markdown fence or words around it, when it added them anyway. */
export function htmlFromReply(reply: string): string {
  const text = reply.trim()
  const fenced = /```(?:html)?\s*\n([\s\S]*?)\n?```/i.exec(text)
  if (fenced !== null) return fenced[1]!.trim()
  const start = text.indexOf('<')
  const end = text.lastIndexOf('>')
  return start >= 0 && end > start ? text.slice(start, end + 1).trim() : text
}
