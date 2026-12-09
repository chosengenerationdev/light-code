import { promises as fs } from 'node:fs'
import path from 'node:path'

import { writeFileAtomically } from '../usage/events.js'
import { resolveModelCapabilities } from './models.js'
import { withCapability, withThinkingLevel } from './seat.js'
import type { ProviderProfile } from './types.js'

/**
 * What the user chose under the message box for a model - the Images box and the Thinking level - remembered per
 * provider and model, once per Windows user (asked for: "can we remember it please, so that user dont have to reselect
 * it ... at provider + selected model level").
 *
 * ## Why a file of its own, when the profile already keeps both per model
 *
 * The profile does (`modelOverrides`, `modelThinking`, §12bj/§12bo), and within one host that holds. It was lost from
 * outside one host: a Fire Code codebase with its own copied config never saw a choice made in another, and a window
 * still running an older version drops nested fields it does not know when it saves the profiles. This file is read
 * by every Light Code of this user - VS Code, every Fire Code chat and codebase, the Node host - and is the latest
 * choice for that model, so selecting the model anywhere applies it. The profile stays what every request reads; this
 * only puts the remembered choice back into it.
 *
 * Keyed by the provider's address and the model, not the profile id: copied and new configs give the same provider
 * different ids. A choice set back to the model's default is remembered too (`null`), or another copy would restore it.
 */

type Level = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

export interface ModelChoice {
  /** true/false when the user set it; null when set back to what the model table says. */
  images?: boolean | null
  /** A level when the user set one; null for Model default. */
  thinking?: Level | null
  at: number
}

interface ChoiceFile {
  version: 1
  models: Record<string, ModelChoice>
}

const LEVELS: readonly string[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** The provider (its address, normalised) and the model, as one key. */
export function choiceKey(baseUrl: string, model: string): string {
  let address = baseUrl.trim()
  try {
    const url = new URL(address)
    address = `${url.protocol}//${url.host.toLowerCase()}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    address = address.replace(/\/+$/, '').toLowerCase()
  }
  return `${address}|${model.trim().toLowerCase()}`
}

export function modelChoicesFile(dir: string): string {
  return path.join(dir, 'model-choices.json')
}

export class ModelChoiceStore {
  private cache: { mtime: number; data: ChoiceFile } | undefined
  private writes: Promise<void> = Promise.resolve()

  constructor(private readonly file: string) {}

  private async read(): Promise<ChoiceFile> {
    try {
      const stat = await fs.stat(this.file)
      if (this.cache !== undefined && this.cache.mtime === stat.mtimeMs) return this.cache.data
      const parsed = JSON.parse(await fs.readFile(this.file, 'utf8')) as Partial<ChoiceFile>
      const data: ChoiceFile = { version: 1, models: clean(parsed.models) }
      this.cache = { mtime: stat.mtimeMs, data }
      return data
    } catch {
      return { version: 1, models: {} }
    }
  }

  async lookup(baseUrl: string, model: string): Promise<ModelChoice | undefined> {
    return (await this.read()).models[choiceKey(baseUrl, model)]
  }

  /** Records a choice, re-reading the file first so another window's choices are kept. */
  async remember(baseUrl: string, model: string, patch: { images?: boolean | null; thinking?: Level | null }): Promise<void> {
    const run = this.writes.then(async () => {
      this.cache = undefined
      const data = await this.read()
      const key = choiceKey(baseUrl, model)
      data.models[key] = { ...data.models[key], ...patch, at: Date.now() }
      await writeFileAtomically(this.file, `${JSON.stringify(data, null, 2)}\n`)
      this.cache = undefined
    })
    this.writes = run.catch(() => undefined)
    return run
  }
}

function clean(models: unknown): Record<string, ModelChoice> {
  const out: Record<string, ModelChoice> = {}
  if (typeof models !== 'object' || models === null) return out
  for (const [key, value] of Object.entries(models as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue
    const v = value as Record<string, unknown>
    const choice: ModelChoice = { at: typeof v['at'] === 'number' ? v['at'] : 0 }
    if (v['images'] === true || v['images'] === false || v['images'] === null) choice.images = v['images']
    if (v['thinking'] === null || (typeof v['thinking'] === 'string' && LEVELS.includes(v['thinking']))) choice.thinking = v['thinking'] as Level | null
    out[key] = choice
  }
  return out
}

/**
 * The profile with the remembered choice for its current model put back, or the same object when nothing differs (so
 * a caller can tell whether to save).
 */
export function applyModelChoice(profile: ProviderProfile, choice: ModelChoice | undefined): ProviderProfile {
  if (choice === undefined) return profile
  let next = profile
  if (choice.images !== undefined) {
    const table = resolveModelCapabilities(profile.model, undefined).supportsVision
    const wanted = choice.images === null ? table : choice.images
    const current = profile.modelCapabilities?.supportsVision
    if ((choice.images === null && current !== undefined) || (choice.images !== null && (current ?? table) !== wanted)) {
      next = withCapability(next, 'supportsVision', wanted, table)
    }
  }
  if (choice.thinking !== undefined) {
    const own = profile.modelThinking?.[profile.model]?.level
    const wanted = choice.thinking ?? undefined
    // Model default: nothing of its own, and nothing carried over from the model chosen before either.
    if (own !== wanted || (wanted === undefined && next.thinking !== undefined)) next = withThinkingLevel(next, wanted)
  }
  return next
}
