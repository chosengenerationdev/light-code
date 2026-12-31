import { promises as fs } from 'node:fs'
import path from 'node:path'

import { writeFileAtomically } from '../usage/events.js'
import { choiceKey } from './modelChoices.js'
import type { ModelCapabilities } from './models.js'

/**
 * How much each model really takes, learned from its provider and remembered for later chats (asked for: "I like the idea
 * of remembering the context limit and use it in future sessions, can we apply for all the models under existing
 * providers too?").
 *
 * The table is a guess for a gateway alias and wrong for a self-hosted model, whose window is what its server was started
 * with. The refusal of an over-long conversation is the one fact about it, and it used to be forgotten with the window.
 *
 * One file per Windows user, keyed by the provider's address and the model like `modelChoices.ts`, so what one chat ran
 * into every chat, codebase and window knows. The web chat keeps its own (`webchat/limit.ts`): it is measured in
 * characters and belongs to its setup.
 *
 * ## When what was learned stops counting
 *
 * It is kept with what it contradicted - the size the user set, the size the server reported. When either says something
 * else now, the server or the setting changed since, and that wins. Also when the model takes more than was learned, and
 * when the user presses Forget.
 */
export interface ModelLimit {
  /** The largest conversation to plan for, in tokens. */
  window?: number
  /** The provider named the number, rather than it being worked out from the size it refused. */
  stated?: boolean
  /** What the user had set, and what the server reported, when `window` was learned. */
  set?: number
  reported?: number
  /** It took this much although less was expected: the real window is not known, only that it is larger. */
  atLeast?: number
  /** The provider's token count against the estimate from text length, so a new chat's first estimate is right too. */
  ratio?: number
  at: number
}

/** A change to what is known: a value sets it, undefined clears it. */
export type LimitPatch = { [K in keyof ModelLimit]?: ModelLimit[K] | undefined }

/** Where a window comes from: set by the user, learned, reported by the server, the model table, or not known. */
export type WindowSource = 'set' | 'learned' | 'reported' | 'table' | 'atLeast' | 'guess'

export type SizedCapabilities = ModelCapabilities & { windowFrom: WindowSource }

export interface WindowFacts {
  /** The window set on the profile for this model. */
  set?: number | undefined
  /** The window its server reports now. */
  reported?: number | undefined
}

/** What was learned, when it still holds against what is set and reported now. */
export function learnedWindow(limit: ModelLimit | undefined, now: WindowFacts): number | undefined {
  if (limit?.window === undefined || limit.set !== now.set) return undefined
  return now.reported !== undefined && limit.reported !== now.reported ? undefined : limit.window
}

/** The model's capabilities with the best window known for it. `capabilities` already has the user's own settings in it. */
export function sizedCapabilities(capabilities: ModelCapabilities, now: WindowFacts, limit: ModelLimit | undefined): SizedCapabilities {
  const learned = learnedWindow(limit, now)
  if (learned !== undefined) return { ...capabilities, contextWindow: learned, contextWindowKnown: true, windowFrom: 'learned' }
  const window = now.set ?? now.reported ?? capabilities.contextWindow
  // Beside a size set by hand, only while it is the one it was found to be too small for.
  if (limit?.atLeast !== undefined && limit.atLeast > window && (now.set === undefined || limit.set === now.set)) return { ...capabilities, contextWindow: limit.atLeast, contextWindowKnown: false, windowFrom: 'atLeast' }
  if (now.set !== undefined) return { ...capabilities, contextWindow: window, contextWindowKnown: true, windowFrom: 'set' }
  if (now.reported !== undefined) return { ...capabilities, contextWindow: window, contextWindowKnown: true, windowFrom: 'reported' }
  return { ...capabilities, windowFrom: capabilities.contextWindowKnown === true ? 'table' : 'guess' }
}

/** One request's size and how it went. */
export interface RequestSize {
  tokens: number
  /** Counted by the provider, rather than estimated from the text. */
  counted: boolean
  /** Turned away as too long. */
  refused: boolean
  /** The window the refusal named. */
  stated?: number
}

/** A refusal of less than this says more about the request than about the model's window. */
const LEAST = 8_000

/** What one request teaches about the model, or undefined when it says nothing new. `accepted` is the most it took this session. */
export function learnFromRequest(size: RequestSize, now: WindowFacts & { window: number; known: boolean; accepted?: number | undefined }): LimitPatch | undefined {
  const against = { set: now.set, reported: now.reported, at: Date.now() }
  if (size.refused) {
    if (size.stated !== undefined) {
      // It took more than that already: the number is about something else (the reply's length, a part of the input).
      if (now.accepted !== undefined && now.accepted > size.stated) return undefined
      if (now.known && now.window === size.stated) return undefined
      return { ...against, window: size.stated, stated: true, atLeast: undefined }
    }
    // A refusal at or above the window known is only that window, confirmed.
    if (size.tokens < LEAST || (now.known && size.tokens >= now.window)) return undefined
    const taken = now.accepted !== undefined && now.accepted < size.tokens ? now.accepted : 0
    return { ...against, window: Math.max(Math.floor(size.tokens * 0.9), taken), stated: false, atLeast: undefined }
  }
  if (!size.counted || size.tokens <= now.window) return undefined
  // More than was thought, or than the user set.
  return { ...against, window: undefined, stated: undefined, atLeast: size.tokens }
}

export function modelLimitsFile(dir: string): string {
  return path.join(dir, 'model-limits.json')
}

/** Kept in memory for the request path; `load` picks up what other windows learned. */
export class ModelLimitStore {
  private models: Record<string, ModelLimit> = {}
  private mtime: number | undefined
  private pending = 0
  private writes: Promise<void> = Promise.resolve()

  constructor(
    private readonly file: string,
    private readonly log?: (line: string) => void,
  ) {}

  async load(): Promise<void> {
    try {
      const { mtimeMs } = await fs.stat(this.file)
      if (mtimeMs === this.mtime) return
      const models = await this.read()
      // Something learned here and not written yet is newer than the file.
      if (this.pending > 0) return
      this.models = models
      this.mtime = mtimeMs
    } catch {
      // Nothing learned yet.
    }
  }

  get(baseUrl: string, model: string): ModelLimit | undefined {
    return this.models[choiceKey(baseUrl, model)]
  }

  /** Changes what is known of one model: a value sets it, undefined clears it. In effect at once, written behind. */
  learn(baseUrl: string, model: string, patch: LimitPatch): Promise<void> {
    const key = choiceKey(baseUrl, model)
    this.models = patched(this.models, key, patch)
    this.pending += 1
    this.writes = this.writes
      .then(async () => {
        const models = patched(await this.read().catch(() => ({})), key, patch)
        await writeFileAtomically(this.file, `${JSON.stringify({ version: 1, models }, null, 2)}\n`)
      })
      .catch((error: unknown) => this.log?.(`Could not remember the context limit of ${model}: ${error instanceof Error ? error.message : String(error)}`))
      .finally(() => {
        this.pending -= 1
        this.mtime = undefined
      })
    return this.writes
  }

  /** Back to what is set, reported or in the table. The count ratio stays: it is about the text, not the limit. */
  forget(baseUrl: string, model: string): Promise<void> {
    return this.learn(baseUrl, model, { window: undefined, stated: undefined, set: undefined, reported: undefined, atLeast: undefined, at: Date.now() })
  }

  private async read(): Promise<Record<string, ModelLimit>> {
    const parsed = JSON.parse(await fs.readFile(this.file, 'utf8')) as { models?: unknown }
    return clean(parsed.models)
  }
}

function patched(models: Record<string, ModelLimit>, key: string, patch: object): Record<string, ModelLimit> {
  const next = Object.fromEntries(Object.entries({ ...(models[key] ?? {}), ...patch }).filter(([, value]) => value !== undefined))
  return { ...models, [key]: { at: Date.now(), ...next } as ModelLimit }
}

function clean(models: unknown): Record<string, ModelLimit> {
  const out: Record<string, ModelLimit> = {}
  if (typeof models !== 'object' || models === null) return out
  for (const [key, value] of Object.entries(models as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue
    const v = value as Record<string, unknown>
    const limit: ModelLimit = { at: typeof v['at'] === 'number' ? v['at'] : 0 }
    for (const field of ['window', 'set', 'reported', 'atLeast'] as const) {
      const size = v[field]
      if (typeof size === 'number' && Number.isFinite(size) && size >= 1_000) limit[field] = Math.floor(size)
    }
    if (typeof v['stated'] === 'boolean') limit.stated = v['stated']
    if (typeof v['ratio'] === 'number' && v['ratio'] >= 0.5 && v['ratio'] <= 4) limit.ratio = v['ratio']
    out[key] = limit
  }
  return out
}
