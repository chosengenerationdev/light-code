import { z } from 'zod'

import { MEMORY_TEXT_LIMIT, type MemoryScope, type ScopedEntry } from '../memory/store.js'
import type { Tool, ToolResult } from './types.js'

/**
 * The agent's own memory (asked for: "agent only tools ... whenever agent wants to learn something it should use it ...
 * whenever agent tries to get info to answer user query, these learnings should be searched too, so that agent will get a
 * memory what it learned. in this way agent can keep in mind about user corrections or key informations given by users").
 *
 * - `learn` keeps a learning in the memory (`memory/store.ts`): this codebase's, or the one that applies everywhere. It asks
 *   no approval - the user's choice - and the chat shows each one with Undo; Settings -> Project -> Memory lists them all.
 *   It may replace earlier learnings it got wrong, never one the user wrote.
 * - `recall` searches the memory, by meaning where an embedding model is set (OpenSearch, else the local Qdrant), else by
 *   words. The memory that bears on a request is also given with every request, and with search results.
 *
 * Both are in the `always` group: they touch only the memory, which is this person's, on this computer or their own store.
 */

/** How a learning is named to the agent: its scope's letter and its id, so two files' ids never clash. */
export const learningRef = (entry: { id: string; scope: MemoryScope }): string => `${entry.scope === 'codebase' ? 'c' : 'e'}-${entry.id}`

export function parseLearningRef(ref: string): { id: string; scope: MemoryScope } | undefined {
  const match = /^([ce])-([A-Za-z0-9-]{4,40})$/.exec(ref.trim())
  return match === null ? undefined : { scope: match[1] === 'c' ? 'codebase' : 'everywhere', id: match[2]! }
}

export interface LearnResult {
  entry: ScopedEntry
  /** False when the same point was already kept (then `entry` is that one). */
  added: boolean
  replaced: string[]
  /** Refs not replaced, with why. */
  refused: string[]
}

export interface RecallResult {
  entries: (ScopedEntry & { score?: number })[]
  by: 'meaning' | 'words'
  /** Why it is by words when it could be by meaning (the store did not answer). */
  note?: string
}

export interface LearningService {
  learn(input: { text: string; scope: MemoryScope; from?: string; replaces: { id: string; scope: MemoryScope }[] }): Promise<LearnResult>
  recall(query: string, limit: number): Promise<RecallResult>
  /** Whether this session has a codebase memory (a workspace); without one, everything goes to `everywhere`. */
  hasCodebase(): boolean
}

const learnSchema = z.object({
  text: z
    .string()
    .min(4)
    .max(MEMORY_TEXT_LIMIT)
    .describe('One short instruction or fact, in your own words.'),
  scope: z
    .enum(['codebase', 'everywhere'])
    .describe('"everywhere" if about the user, not this codebase.'),
  from: z.string().max(500).optional().describe("The user's words."),
  replaces: z.array(z.string()).max(10).optional().describe('Refs of learnings this corrects (removed).'),
})

const recallSchema = z.object({
  query: z.string().min(2).max(500).describe('What you want to know - a question or the topic, in words.'),
  limit: z.number().int().min(1).max(30).optional().describe('How many learnings at most (default 10).'),
})

export function createLearningTools(service: LearningService): Tool[] {
  const learn: Tool<z.infer<typeof learnSchema>> = {
    name: 'learn',
    group: 'always',
    description:
      'Remember for later chats a correction ("no, we use pnpm"), preference or key fact the user gave. Call it when told, one point per call.',
    parametersSchema: learnSchema,
    async execute(params): Promise<ToolResult> {
      const scope = params.scope === 'codebase' && !service.hasCodebase() ? 'everywhere' : params.scope
      const replaces = (params.replaces ?? []).map(parseLearningRef).filter((ref): ref is { id: string; scope: MemoryScope } => ref !== undefined)
      const result = await service.learn({ text: params.text, scope, ...(params.from !== undefined ? { from: params.from } : {}), replaces })
      const ref = learningRef(result.entry)
      const lines = [
        result.added
          ? `Learned (${scope === 'codebase' ? 'this codebase' : 'everywhere'}, ${ref}): ${result.entry.text}`
          : `Already kept as ${ref}: ${result.entry.text}`,
        ...(result.replaced.length > 0 ? [`Replaced: ${result.replaced.join(', ')}.`] : []),
        ...(result.refused.length > 0 ? [`Not replaced: ${result.refused.join('; ')}.`] : []),
      ]
      return { content: lines.join('\n') }
    },
  }
  const recall: Tool<z.infer<typeof recallSchema>> = {
    name: 'recall',
    group: 'always',
    description:
      'Search what you learned in earlier chats - the user\'s corrections, preferences and key information, for this codebase and everywhere. ' +
      'Use it before answering when earlier guidance could matter and the remembered guidance in your instructions does not cover it.',
    parametersSchema: recallSchema,
    async execute(params): Promise<ToolResult> {
      const result = await service.recall(params.query, params.limit ?? 10)
      if (result.entries.length === 0) return { content: `Nothing learned about that yet${result.note !== undefined ? ` (${result.note})` : ''}.` }
      const head = `${String(result.entries.length)} learning(s), ${result.by === 'meaning' ? 'closest in meaning first' : 'by shared words'}${result.note !== undefined ? ` (${result.note})` : ''}:`
      const lines = result.entries.map((entry) => {
        const who = entry.by === 'you' ? 'the user wrote it' : entry.by === 'agent' ? 'you learned it' : 'the Anti Hallucinator noted it'
        return `- ${learningRef(entry)} [${entry.scope === 'codebase' ? 'this codebase' : 'everywhere'}; ${who}; ${new Date(entry.at).toISOString().slice(0, 10)}] ${entry.text}`
      })
      return { content: [head, ...lines].join('\n') }
    },
  }
  return [learn as Tool, recall as Tool]
}
