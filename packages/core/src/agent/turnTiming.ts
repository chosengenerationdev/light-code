/**
 * Where the time before a reply went, said in the chat when it was long. Reported: every chat of one person stalled
 * even on simple prompts, at an office whose logs cannot be sent anywhere - so the answer has to be on the screen.
 *
 * The send path marks each step as it starts (settings, MCP servers, skills, Python tools, picks...); the first model
 * request and the first thing it sends back are noted. A reply that took `SLOW_MS` or more to start gets one line:
 * whether Light Code's own preparation or the model's server took the time, and which steps were slow.
 */

export const SLOW_MS = 15_000
/** A step shorter than this is not named. */
const NAMED_MS = 1_000

export class TurnTiming {
  private readonly marks: { label: string; at: number }[] = []
  private requested: number | undefined
  private answered: number | undefined
  private requests = 0

  constructor(
    private readonly started: number = Date.now(),
    private readonly now: () => number = Date.now,
  ) {}

  /** The step now beginning; it lasts until the next mark or the first request. */
  mark(label: string): void {
    if (this.requested === undefined) this.marks.push({ label, at: this.now() })
  }

  /** Just before a request to the model; the first one ends the preparation. */
  request(): void {
    this.requests += 1
    if (this.requested === undefined) this.requested = this.now()
  }

  /** The model sent something - text, reasoning or a tool call. Only the first counts. */
  output(): void {
    if (this.answered === undefined && this.requested !== undefined) this.answered = this.now()
  }

  /** Steps of the preparation, in order, with how long each took. */
  steps(): { label: string; ms: number }[] {
    const end = this.requested ?? this.now()
    return this.marks.map((mark, i) => ({ label: mark.label, ms: (this.marks[i + 1]?.at ?? end) - mark.at }))
  }

  /** The line for the chat, or undefined when the reply started quickly. */
  describe(): string | undefined {
    if (this.requested === undefined) return undefined
    const prep = this.requested - this.started
    const model = this.answered !== undefined ? this.answered - this.requested : undefined
    const total = (this.answered ?? this.now()) - this.started
    if (total < SLOW_MS) return undefined
    const seconds = (ms: number): string => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
    const slow = this.steps()
      .filter((step) => step.ms >= NAMED_MS)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 4)
      .map((step) => `${step.label} ${seconds(step.ms)}`)
    const parts = [
      `This reply took ${seconds(total)} to start.`,
      `Light Code was ready to ask the model after ${seconds(prep)}${slow.length > 0 ? ` (${slow.join(', ')})` : ''}.`,
      model !== undefined
        ? `The model's server took ${seconds(model)} to send anything back${this.requests > 1 ? ` (asked ${String(this.requests)} times - a retry after a dropped connection or a stall)` : ''}.`
        : 'The model has not sent anything back yet.',
    ]
    const preparing = model === undefined || prep >= model
    parts.push(
      preparing
        ? 'Most of the wait was Light Code getting ready: the slow steps above are where to look (an MCP server or Python tools that start slowly, skills on a slow share).'
        : "Most of the wait was the model's server: its gateway, the model being busy, or a long thinking step - Light Code was already waiting on it.",
    )
    return parts.join(' ')
  }
}
