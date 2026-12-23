import type { ScopedEntry } from './store.js'

/**
 * Reminding the agent of what it learned **at the moment it matters** (asked for: "it only works well, if agent is being
 * reminded at the right time, so fit in the step at right time based on user question"). A list in the instructions is
 * read once and skimmed past; a learning about pnpm is worth most just as the agent is about to run `npm install`.
 *
 * Three moments, each with the learnings that match *it*:
 * - the user's message: the ones that bear on the question, given with it;
 * - every step: after a tool runs, the ones that match that step strongly (its tool and arguments, its error), put in
 *   front of its result - the agent reads that before deciding the next step;
 * - every search: the ones matching the query, with the results.
 *
 * Each learning is given at most once per user message, so a long turn is not repeated at. Matching is by meaning where
 * the learnings are indexed (cosine similarity, `learningIndex.ts`), else by the learning's own words found in the text.
 * The thresholds lean towards saying nothing: a reminder that does not fit teaches the agent to ignore reminders.
 */

export interface ReminderSearch {
  /** Learnings closest in meaning to the text, as cosine similarity; undefined when there is no index. */
  byMeaning?(text: string, size: number): Promise<{ entry: ScopedEntry; similarity: number }[] | undefined>
  /** Every learning, for matching by words. */
  entries(): Promise<ScopedEntry[]>
}

export type ReminderMoment = 'message' | 'step' | 'search'

/** How close a learning must be, by moment: a step needs a strong match, a question a fair one. */
const MEANING = { message: 0.5, search: 0.55, step: 0.62 } as const
const WORDS = { message: 0.5, search: 0.5, step: 0.5 } as const
const MOST = { message: 5, search: 3, step: 2 } as const

const STOP = new Set(
  ('the and for with that this from have not are was were you your use uses using when what which will into than then them they their there here also only always never should must about after before over under more most some such just like does done been being each other' +
    // Words of almost every learning, which say where it applies rather than what it is about.
    ' repository repo codebase project code file files folder user users prefer please want wants instead ask asks tell told'
  ).split(
    ' ',
  ),
)

function contentWords(text: string): string[] {
  // Trailing punctuation off: "npm." at a sentence's end is "npm".
  const words = (text.toLowerCase().match(/[a-z0-9][a-z0-9_.-]{2,}/g) ?? []).map((word) => word.replace(/[._-]+$/, ''))
  return [...new Set(words.filter((word) => word.length >= 3 && !STOP.has(word)))]
}

/** How much of the learning's own words the text has: 1 when every one of them is there. */
export function wordMatch(learning: string, text: string): number {
  const own = contentWords(learning)
  if (own.length === 0) return 0
  const have = new Set(contentWords(text))
  // A word the text holds as part of a longer one counts too ("pnpm" in "pnpm-lock.yaml").
  const lower = text.toLowerCase()
  const found = own.filter((word) => have.has(word) || (word.length >= 4 && lower.includes(word))).length
  return found / own.length
}

export class LearningReminders {
  private shown = new Set<string>()
  /** In the remembered guidance this turn: not repeated with the message, but still given at the step it bears on. */
  private inGuidance = new Set<string>()

  constructor(private readonly search: ReminderSearch) {}

  /** A new user message: every learning may be given again. */
  reset(): void {
    this.shown.clear()
    this.inGuidance.clear()
  }

  /**
   * These are in the remembered guidance (the instructions) this turn. The message's reminder leaves them out - they were
   * just read - but a step or a search they bear on still gets them: that is the moment they are worth most.
   */
  markShown(ids: readonly string[]): void {
    for (const id of ids) this.inGuidance.add(id)
  }

  /** The learnings that fit this moment, not given yet this turn; marks them given. */
  async matching(moment: ReminderMoment, text: string, useMeaning = true): Promise<ScopedEntry[]> {
    const subject = text.trim().slice(0, 2_000)
    if (subject.length < 3) return []
    const key = (entry: ScopedEntry): string => `${entry.scope}:${entry.id}`
    let chosen: ScopedEntry[] = []
    // A step is asked by meaning only when the caller says it is worth an embedding (a failure, a command, an edit).
    const meaning = useMeaning ? await this.search.byMeaning?.(subject, MOST[moment] * 4).catch(() => undefined) : undefined
    if (meaning !== undefined) {
      chosen = meaning.filter((hit) => hit.similarity >= MEANING[moment]).map((hit) => hit.entry)
    }
    // Words as well as meaning: an exact name ("pnpm", a job name) is what meaning finds least reliably.
    const entries = await this.search.entries()
    const byWords = entries
      .map((entry) => ({ entry, match: wordMatch(entry.text, subject) }))
      .filter((hit) => hit.match >= WORDS[moment])
      .sort((a, b) => b.match - a.match)
      .map((hit) => hit.entry)
    for (const entry of byWords) if (!chosen.some((each) => key(each) === key(entry))) chosen.push(entry)
    const fresh = chosen.filter((entry) => !this.shown.has(key(entry)) && !(moment === 'message' && this.inGuidance.has(key(entry)))).slice(0, MOST[moment])
    for (const entry of fresh) this.shown.add(key(entry))
    return fresh
  }
}

/** The reminder as the agent reads it. Empty when there is nothing to say. */
export function renderReminder(moment: ReminderMoment, entries: readonly ScopedEntry[]): string {
  if (entries.length === 0) return ''
  const head =
    moment === 'message'
      ? 'Reminder - what you learned in earlier chats that bears on this request (follow it unless the user now says otherwise):'
      : moment === 'search'
        ? 'Reminder - what you learned earlier about this:'
        : 'Reminder before your next step - what you learned earlier that bears on this one:'
  return [head, ...entries.map((entry) => `- ${entry.text}`)].join('\n')
}
