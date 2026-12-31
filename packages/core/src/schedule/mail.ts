/**
 * Who a schedule may email by itself (asked for: "send email from user's outlook ... it can take pre approval from user").
 *
 * The approval is given when the schedule is saved: the tool ticked, and the addresses written down. Both are needed. The
 * addresses are the boundary that matters - what a run reads may contain instructions, and without a list of its own the
 * run would send to whoever those instructions name.
 */

/** Sends mail. Never offered in a chat, which has the draft; only to a schedule with addresses of its own. */
export const SEND_MAIL_TOOL = 'outlook_send_email'

/** As the schedule picker lists it, since no chat registry holds it. */
export const SEND_MAIL_TOOL_INFO = {
  name: SEND_MAIL_TOOL,
  description:
    'Send an email from your Outlook by itself, only to the addresses you approve on this schedule - for a status report nobody has to press Send on.',
  group: 'command',
} as const

/** Most addresses one schedule may be given. A longer list belongs in a distribution list. */
export const MAX_MAIL_ADDRESSES = 50

/** One address, bare: `a@b.com`, or the address out of `Ana <a@b.com>`. Undefined for a name, which Outlook would guess at. */
export function mailAddress(text: string): string | undefined {
  const inner = /<([^<>]*)>\s*$/.exec(text)?.[1] ?? text
  const address = inner.trim()
  return /^[^\s@<>,;:"()]+@[^\s@<>,;:"()]+$/.test(address) ? address : undefined
}

/** Addresses out of what somebody typed: split on commas, semicolons and new lines, repeats dropped, the rest named. */
export function parseMailAddresses(input: string | readonly string[]): { addresses: string[]; bad: string[] } {
  const parts = (typeof input === 'string' ? [input] : input).flatMap((entry) => entry.split(/[,;\n]/))
  const addresses: string[] = []
  const bad: string[] = []
  for (const part of parts) {
    const text = part.trim()
    if (text.length === 0) continue
    const address = mailAddress(text)
    if (address === undefined) bad.push(text)
    else if (!addresses.some((known) => known.toLowerCase() === address.toLowerCase())) addresses.push(address)
  }
  return { addresses, bad }
}

/** What a schedule is saved with: addresses only beside the ticked tool, checked again on the host. */
export function withCheckedMail<T extends { allowedTools: string[]; emailTo?: string[] | undefined }>(schedule: T): T {
  const next = { ...schedule }
  if (!schedule.allowedTools.includes(SEND_MAIL_TOOL)) {
    delete next.emailTo
    return next
  }
  const { addresses, bad } = parseMailAddresses(schedule.emailTo ?? [])
  if (bad.length > 0) throw new Error(`Not an email address: ${bad.join(', ')}. Write each one out in full, like name@company.com.`)
  if (addresses.length === 0) throw new Error(`Say who this schedule may email, or untick ${SEND_MAIL_TOOL}.`)
  if (addresses.length > MAX_MAIL_ADDRESSES) throw new Error(`At most ${String(MAX_MAIL_ADDRESSES)} addresses; use a distribution list for more.`)
  next.emailTo = addresses
  return next
}

/**
 * Schedules without permission to send, for a settings file going to or coming from somebody else: importing one must not
 * let a job send from the importer's own mailbox, and the addresses are nobody else's business.
 */
export function withoutMailPermission(schedules: unknown): unknown {
  if (typeof schedules !== 'object' || schedules === null) return schedules
  return Object.fromEntries(
    Object.entries(schedules as Record<string, Record<string, unknown>>).map(([id, schedule]) => {
      const { emailTo: _dropped, ...rest } = schedule
      void _dropped
      const tools = rest['allowedTools']
      return [id, Array.isArray(tools) ? { ...rest, allowedTools: tools.filter((name) => name !== SEND_MAIL_TOOL) } : rest]
    }),
  )
}
