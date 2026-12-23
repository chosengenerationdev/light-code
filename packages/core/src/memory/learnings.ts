import { EVERYWHERE, learningPath, type LearningIndex } from './learningIndex.js'
import { wordMatch, type ReminderSearch } from './reminders.js'
import { addMemory, deleteMemory, readMemory, readScopedMemory, type MemoryEntry, type MemoryScope, type ScopedEntry } from './store.js'
import { learningRef, type LearnResult, type LearningService, type RecallResult } from '../tools/learn.js'

/**
 * The memory as the agent uses it: its two files (this codebase's and the one that applies everywhere), the index over
 * them by meaning when one can be had, and the searches the `learn` / `recall` tools and the reminders run.
 *
 * The files are the record; the index is rebuilt from them (`learningIndex.ts`). Without an index - no embedding model,
 * search switched off, the store not answering - everything still works by words, and says so.
 */

/** An index ready to use, with the way to embed a query for it and what to call it on screen. */
export interface LearningIndexHandle {
  index: LearningIndex
  embedOne(text: string, signal?: AbortSignal): Promise<number[]>
  /** Where the learnings are indexed, for the panel: "OpenSearch (Team cluster)", "Local Qdrant". */
  label: string
}

export interface LearningMemoryOptions {
  /** This codebase's memory file; undefined when there is no workspace. */
  codebaseFile?: string | undefined
  everywhereFile: string
  /** This codebase's key in the index (stable per memory file). */
  codebaseKey: string
  /** The index to use now, or why there is none (undefined: none set up, which is not a problem). */
  openIndex(): Promise<LearningIndexHandle | { problem: string } | undefined>
  log?(message: string): void
}

/** Below this, a hit is not offered by `recall` even when asked; reminders have their own, higher, bars. */
const RECALL_FLOOR = 0.3
/** How long the index is trusted to match the files before it is checked again (another chat may have learned). */
const RESYNC_MS = 30_000

export class LearningMemory implements LearningService, ReminderSearch {
  private syncing: Promise<void> | undefined
  private syncedAt = 0
  private dirty = true
  private problem: string | undefined
  private label: string | undefined

  constructor(private readonly options: LearningMemoryOptions) {}

  hasCodebase(): boolean {
    return this.options.codebaseFile !== undefined
  }

  fileFor(scope: MemoryScope): string | undefined {
    return scope === 'codebase' ? this.options.codebaseFile : this.options.everywhereFile
  }

  entries(): Promise<ScopedEntry[]> {
    return readScopedMemory({ codebase: this.options.codebaseFile, everywhere: this.options.everywhereFile })
  }

  /** Where learnings are searched by meaning, or why they are not; for the panel. */
  status(): { label?: string; problem?: string } {
    return { ...(this.label !== undefined ? { label: this.label } : {}), ...(this.problem !== undefined ? { problem: this.problem } : {}) }
  }

  /** Something changed the files (a panel edit, an undo): the index is brought up to date on next use. */
  changed(): void {
    this.dirty = true
  }

  private projects(): string[] {
    return this.options.codebaseFile !== undefined ? [this.options.codebaseKey, EVERYWHERE] : [EVERYWHERE]
  }

  private async handle(): Promise<LearningIndexHandle | undefined> {
    const opened = await this.options.openIndex().catch((error: unknown) => ({ problem: error instanceof Error ? error.message : String(error) }))
    if (opened === undefined) {
      this.problem = undefined
      this.label = undefined
      return undefined
    }
    if ('problem' in opened) {
      if (this.problem !== opened.problem) this.options.log?.(`learnings: searched by words - ${opened.problem}`)
      this.problem = opened.problem
      this.label = undefined
      return undefined
    }
    this.label = opened.label
    return opened
  }

  /** Brings the index in line with the files; one at a time, and not again within half a minute unless something changed. */
  async sync(handle?: LearningIndexHandle): Promise<void> {
    const ready = handle ?? (await this.handle())
    if (ready === undefined) return
    // One at a time, and a run in progress is always waited for: it may be the one carrying this caller's change. A
    // change made while it ran is synced by another run right after it, never dropped.
    while (this.syncing !== undefined) await this.syncing.catch(() => undefined)
    if (!this.dirty && Date.now() - this.syncedAt < RESYNC_MS) return
    {
      this.dirty = false
      this.syncing = (async () => {
        try {
          const entries = await this.entries()
          const project = (entry: ScopedEntry): string => (entry.scope === 'codebase' ? this.options.codebaseKey : EVERYWHERE)
          const result = await ready.index.sync(
            entries.map((entry) => ({ path: learningPath(project(entry), entry.id), text: entry.text, project: project(entry) })),
            this.projects(),
          )
          this.syncedAt = Date.now()
          this.problem = undefined
          if (result.embedded > 0 || result.removed > 0) this.options.log?.(`learnings: indexed ${String(result.embedded)}, removed ${String(result.removed)} in ${ready.label}`)
        } catch (error) {
          this.dirty = true
          this.problem = `${ready.label} did not take the learnings: ${error instanceof Error ? error.message : String(error)}`
          throw error
        } finally {
          this.syncing = undefined
        }
      })()
    }
    await this.syncing
  }

  /** Learnings closest in meaning to the text; undefined when there is no index to ask. */
  async byMeaning(text: string, size: number): Promise<{ entry: ScopedEntry; similarity: number }[] | undefined> {
    const ready = await this.handle()
    if (ready === undefined) return undefined
    try {
      await this.sync(ready)
      const [vector, entries] = await Promise.all([ready.embedOne(text), this.entries()])
      const hits = await ready.index.search(vector, this.projects(), size)
      const byPath = new Map(entries.map((entry) => [learningPath(entry.scope === 'codebase' ? this.options.codebaseKey : EVERYWHERE, entry.id), entry]))
      return hits.flatMap((hit) => {
        const entry = byPath.get(hit.path)
        return entry === undefined ? [] : [{ entry, similarity: hit.similarity }]
      })
    } catch (error) {
      this.problem = `${ready.label} did not answer: ${error instanceof Error ? error.message : String(error)}`
      return undefined
    }
  }

  async learn(input: { text: string; scope: MemoryScope; from?: string; replaces: { id: string; scope: MemoryScope }[] }): Promise<LearnResult> {
    const scope: MemoryScope = input.scope === 'codebase' && !this.hasCodebase() ? 'everywhere' : input.scope
    const file = this.fileFor(scope)!
    const replaced: string[] = []
    const refused: string[] = []
    // Replaced first: a correction is often worded close to what it corrects, and would otherwise read as already kept.
    for (const ref of input.replaces) {
      const name = learningRef(ref)
      const refFile = this.fileFor(ref.scope)
      const existing = refFile === undefined ? undefined : (await readMemory(refFile)).find((candidate) => candidate.id === ref.id)
      if (refFile === undefined || existing === undefined) {
        refused.push(`${name} is not in the memory`)
      } else if (existing.by === 'you') {
        // The user's own words are theirs to change, in Settings -> Project -> Memory.
        refused.push(`${name} was written by the user - ask them to change it`)
      } else {
        await deleteMemory(refFile, ref.id)
        replaced.push(name)
      }
    }
    let same: MemoryEntry | undefined
    const [added] = await addMemory(file, [{ text: input.text, ...(input.from !== undefined ? { from: input.from } : {}), by: 'agent' }], (entry) => {
      same = entry
    })
    const entry: ScopedEntry = { ...(added ?? same!), scope }
    if (added !== undefined || replaced.length > 0) {
      this.dirty = true
      void this.sync().catch(() => undefined)
    }
    return { entry, added: added !== undefined, replaced, refused }
  }

  /** Takes a learning back (the chat's Undo). */
  async forget(scope: MemoryScope, id: string): Promise<void> {
    const file = this.fileFor(scope)
    if (file === undefined) return
    await deleteMemory(file, id)
    this.dirty = true
    void this.sync().catch(() => undefined)
  }

  async recall(query: string, limit: number): Promise<RecallResult> {
    const meaning = await this.byMeaning(query, limit * 2)
    if (meaning !== undefined) {
      const words = (await this.entries())
        .map((entry) => ({ entry, match: wordMatch(entry.text, query) }))
        .filter((hit) => hit.match >= 0.5)
      const kept: (ScopedEntry & { score?: number })[] = meaning.filter((hit) => hit.similarity >= RECALL_FLOOR).map((hit) => ({ ...hit.entry, score: Math.round(hit.similarity * 100) / 100 }))
      for (const hit of words) if (!kept.some((entry) => entry.scope === hit.entry.scope && entry.id === hit.entry.id)) kept.push(hit.entry)
      return { entries: kept.slice(0, limit), by: 'meaning' }
    }
    const scored = (await this.entries())
      .map((entry) => ({ entry, match: wordMatch(entry.text, query) + wordMatch(query, entry.text) / 2 }))
      .filter((hit) => hit.match > 0)
      .sort((a, b) => b.match - a.match)
      .slice(0, limit)
      .map((hit) => hit.entry)
    return { entries: scored, by: 'words', ...(this.problem !== undefined ? { note: this.problem } : {}) }
  }
}
