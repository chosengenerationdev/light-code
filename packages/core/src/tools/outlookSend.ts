import type { z } from 'zod'

import type { OfficeBridge } from '../office/bridge.js'
import { mailAddress, SEND_MAIL_TOOL } from '../schedule/mail.js'
import { mailParamsSchema, resolveMailFiles } from './outlookDraft.js'
import type { Tool, ToolPreview, ToolResult } from './types.js'

/**
 * Sending mail from the user's Outlook with nobody there, for a scheduled status report (asked for by the user).
 *
 * This reverses "there is no send" (outlookDraft.ts) for one case only. That rule was about a model-written argument
 * reaching a distribution list with nothing read first; here the person decides beforehand who may be written to, and:
 *
 * - it exists only in a scheduled run whose schedule was saved with the tool ticked **and** addresses of its own - a chat
 *   still has the draft alone;
 * - every recipient must be one of those addresses, checked here and never by the model;
 * - all or nothing: a missing file or an address Outlook cannot resolve means nothing is sent;
 * - the same message is never sent twice in a run, also when it is not known whether the first one went.
 */

/** Messages one run may send. A report is one; the rest is room for a few separate ones, not for a mailing. */
export const MAX_SENDS_PER_RUN = 5

/** The helper's own words when Outlook failed after it was told to send (office.rs). */
const MAYBE_SENT = /may have been sent|did not answer within|stopped unexpectedly|was restarted|was shut down/i

interface SendResult {
  sent: boolean
  subject: string
  offline: boolean
  attached: string[]
  inline: string[]
  missing: string[]
  unresolved: string[]
}

type Params = z.infer<typeof mailParamsSchema>

export function createOutlookSendTool(options: { bridge: OfficeBridge; approved: readonly string[] }): Tool<Params> {
  const approved = new Map(options.approved.map((address) => [address.toLowerCase(), address]))
  const everyone = [...approved.values()]
  /** Messages sent, or perhaps sent, by this run. */
  const done = new Set<string>()

  /** The recipients as they will be used: everybody approved when none are named. */
  const recipients = (params: Params): { to: string[]; cc: string[]; bcc: string[]; refused: string[] } => {
    const refused: string[] = []
    const pick = (list: readonly string[] | undefined): string[] =>
      (list ?? []).flatMap((entry) => {
        const known = approved.get((mailAddress(entry) ?? '').toLowerCase())
        if (known === undefined) refused.push(entry)
        return known === undefined ? [] : [known]
      })
    const picked = { to: pick(params.to), cc: pick(params.cc), bcc: pick(params.bcc), refused }
    const named = (params.to?.length ?? 0) + (params.cc?.length ?? 0) + (params.bcc?.length ?? 0)
    return named === 0 ? { ...picked, to: everyone } : picked
  }

  return {
    name: SEND_MAIL_TOOL,
    group: 'command',
    description:
      `Send an email from the user's Outlook. It goes out at once: nobody reads it first, so write it complete and check it. Approved recipients: ${everyone.join(', ')} ` +
      '- no one else can be written to, and with no recipients given it goes to all of them. Outlook must be open on this computer. ' +
      'For a report set html: true and use headings and tables; attach files with attachments, or show pictures with inlineImages and <img src="cid:...">.',
    parametersSchema: mailParamsSchema,

    async preview(params): Promise<ToolPreview> {
      const who = recipients(params)
      const lines = ['SEND this email from your Outlook, now.', '']
      for (const [label, list] of [['To', who.to], ['Cc', who.cc], ['Bcc', who.bcc]] as const) if (list.length > 0) lines.push(`${label}: ${list.join(', ')}`)
      if (who.refused.length > 0) lines.push(`Not approved on this schedule, so nothing will be sent: ${who.refused.join(', ')}`)
      lines.push(`Subject: ${params.subject ?? '(none)'}`)
      for (const file of [...(params.attachments ?? []), ...(params.inlineImages ?? []).map((image) => image.path)]) lines.push(`File: ${file}`)
      return { kind: 'text', text: [...lines, '', params.html === true ? 'Body (HTML):' : 'Body:', params.body ?? ''].join('\n') }
    },

    async execute(params, context): Promise<ToolResult> {
      const refuse = (content: string): ToolResult => ({ content: `Nothing was sent. ${content}`, isError: true })
      const who = recipients(params)
      if (who.refused.length > 0) {
        return refuse(`This schedule may only write to ${everyone.join(', ')}. Not approved: ${who.refused.join(', ')}. Say so in your report; do not try another way.`)
      }
      if ((params.subject ?? '').trim().length === 0) return refuse('Give it a subject.')
      if ((params.body ?? '').trim().length === 0) return refuse('The body is empty.')

      const key = JSON.stringify([[...who.to, ...who.cc, ...who.bcc].map((a) => a.toLowerCase()).sort(), params.subject?.trim().toLowerCase()])
      if (done.has(key)) return refuse('This run already sent, or may have sent, a message with this subject to the same people. It is not sent again.')
      if (done.size >= MAX_SENDS_PER_RUN) return refuse(`One run may send ${String(MAX_SENDS_PER_RUN)} messages, and it has.`)

      const files = await resolveMailFiles(params, context)
      if (!files.ok) return refuse(files.message)

      done.add(key)
      try {
        const result = await options.bridge.request<SendResult>({
          op: 'outlook.send',
          to: who.to,
          cc: who.cc,
          bcc: who.bcc,
          subject: params.subject,
          body: params.body,
          ...(params.html !== undefined ? { html: params.html } : {}),
          ...(files.attachments.length > 0 ? { attachments: files.attachments } : {}),
          ...(files.inlineImages.length > 0 ? { inlineImages: files.inlineImages } : {}),
        })
        if (!result.sent) {
          done.delete(key)
          return refuse(
            [
              result.missing.length > 0 ? `These files could not be found: ${result.missing.join(', ')}.` : '',
              result.unresolved.length > 0 ? `Outlook could not resolve: ${result.unresolved.join(', ')}.` : '',
            ].join(' ').trim(),
          )
        }
        const all = [...who.to, ...who.cc, ...who.bcc]
        return {
          content: [
            result.offline
              ? `Outlook is working offline: "${result.subject}" to ${all.join(', ')} is in the Outbox and goes out when it connects.`
              : `Handed to Outlook to send: "${result.subject}" to ${all.join(', ')}. Delivery cannot be confirmed from here; it is in Sent Items once it has gone.`,
            ...(result.attached.length > 0 ? [`Attached: ${result.attached.join(', ')}.`] : []),
          ].join('\n'),
        }
      } catch (error) {
        const text = error instanceof Error ? error.message : String(error)
        if (MAYBE_SENT.test(text)) {
          return { content: `It is not known whether the email was sent, so do NOT send it again. Say so in your report. ${text}`, isError: true }
        }
        done.delete(key)
        return refuse(text)
      }
    },
  }
}
