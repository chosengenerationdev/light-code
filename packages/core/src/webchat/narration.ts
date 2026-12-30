/**
 * What a model says about its own work, written into the reply itself: "Assessing requirements", "Validating logic", or
 * the same as a heading with a few words about it ("**Assessing Requirements**", then "I'm now looking at ..."). Many web
 * chats send those summaries of the thinking as ordinary text, with nothing to say they are not the answer (reported:
 * they were "part of main response message"). Recognised by how they are written, and only where a reply begins: a
 * heading further on, or one whose text is not the model speaking of itself, is the answer's own.
 */

const NOT_AN_ACTIVITY = /^(?:Nothing|Something|Everything|Anything|During|String|Thing|King|Ring|Spring|Following|According|Regarding|Warning|Missing|Existing|Pricing|Morning|Evening|Being|Depending)\b/

/** The activity a line names, without its markup; undefined when the line is anything else. */
function activity(line: string): { title: string; marked: boolean; trailing: boolean } | undefined {
  const text = line.trim()
  const marked = /^(?:\*\*(.+?)\*\*|__(.+?)__|#{1,4}\s+(.+))$/.exec(text)
  const title = (marked?.[1] ?? marked?.[2] ?? marked?.[3] ?? text).replace(/^\*\*|\*\*$/g, '').trim()
  if (title.length > 90 || !/^[A-Z][a-z]+ing\b/.test(title) || NOT_AN_ACTIVITY.test(title)) return undefined
  const trailing = /(?:…|\.{3})$/.test(title)
  // A sentence or a lead-in ("Using a hash map is faster.", "Running it gives:") is not a status.
  if (!trailing && /[.:;,!?]$/.test(title)) return undefined
  return { title, marked: marked !== null, trailing }
}

/** One message that is nothing but such a line. A single word may as well be the start of a sentence. */
export const isStatusNote = (text: string): boolean => {
  const found = text.includes('\n') ? undefined : activity(text)
  return found !== undefined && (found.marked || found.trailing || /\s/.test(found.title))
}

const ofItself = (text: string): boolean => /\b(?:I|[Mm]y)\b/.test(text)

export function splitNarration(reply: string): { thoughts: string; rest: string } {
  const none = { thoughts: '', rest: reply }
  // Never past a call or a code block: what follows those is content.
  const limit = /<tool_call|```|&lt;tool_call|<(?:antml:)?(?:invoke|function_calls)/.exec(reply)?.index ?? reply.length
  const lines: { text: string; at: number; end: number }[] = []
  for (let at = 0; at < limit; ) {
    const newline = reply.indexOf('\n', at)
    const end = newline < 0 || newline >= limit ? limit : newline + 1
    lines.push({ text: reply.slice(at, end), at, end })
    at = end
  }
  const blank = (index: number): boolean => (lines[index]?.text.trim() ?? '').length === 0
  const nextSaid = (from: number): number => {
    let index = from
    while (index < lines.length && blank(index)) index += 1
    return index
  }

  /** A heading naming an activity, with the model speaking of itself under it. Gives the line after its first paragraph. */
  const section = (index: number): number | undefined => {
    if (activity(lines[index]?.text ?? '')?.marked !== true) return undefined
    const body = nextSaid(index + 1)
    let end = body
    while (end < lines.length && !blank(end)) end += 1
    return ofItself(lines.slice(body, end).map((line) => line.text).join('')) ? end : undefined
  }

  let index = nextSaid(0)
  let through = 0
  let statuses = 0
  let sure = false
  for (;;) {
    const found = activity(lines[index]?.text ?? '')
    if (index >= lines.length || found === undefined) break
    const after = section(index)
    if (after !== undefined) {
      sure = true
      through = after
      // More paragraphs belong to it when another such heading follows them, or a wider gap ends it.
      for (let ahead = after; ahead < lines.length; ahead += 1) {
        const line = lines[ahead]?.text ?? ''
        if (section(ahead) !== undefined) {
          through = ahead
          break
        }
        if (/^#{1,6}\s/.test(line) && activity(line) === undefined) break
      }
    } else {
      statuses += 1
      if (found.trailing) sure = true
      through = index + 1
    }
    index = nextSaid(through)
  }
  // One bare line may be the title of the answer ("Getting started"); several, or one with dots, are not.
  if (through === 0 || (!sure && statuses < 2)) return none
  const end = lines[through - 1]?.end ?? 0
  return { thoughts: reply.slice(0, end).trim(), rest: reply.slice(end).trimStart() }
}
