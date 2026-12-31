import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { contextWindowFromError, resolveModelCapabilities } from './models.js'
import { learnFromRequest, ModelLimitStore, modelLimitsFile, sizedCapabilities, type ModelLimit } from './modelLimits.js'

const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true })
})

const alias = resolveModelCapabilities('corp-model-7', undefined)
const guess = { window: alias.contextWindow, known: false }

describe('what a request teaches about a model', () => {
  it('keeps the number a refusal names', () => {
    expect(learnFromRequest({ tokens: 70_000, counted: true, refused: true, stated: 65_536 }, guess)).toMatchObject({ window: 65_536, stated: true })
  })

  it('goes a little under a refusal that names none, never under what was taken', () => {
    expect(learnFromRequest({ tokens: 200_000, counted: false, refused: true }, { window: 262_144, known: true })?.window).toBe(180_000)
    expect(learnFromRequest({ tokens: 200_000, counted: false, refused: true }, { window: 262_144, known: true, accepted: 195_000 })?.window).toBe(195_000)
  })

  it('learns nothing from a refusal the known window already explains, or from a small one', () => {
    expect(learnFromRequest({ tokens: 140_000, counted: true, refused: true }, { window: 131_072, known: true })).toBeUndefined()
    expect(learnFromRequest({ tokens: 3_000, counted: true, refused: true }, guess)).toBeUndefined()
    // The model has taken more than the number: it is about something else.
    expect(learnFromRequest({ tokens: 50_000, counted: true, refused: true, stated: 8_192 }, { ...guess, accepted: 40_000 })).toBeUndefined()
  })

  it('drops a limit the model has outgrown, and does not turn it into another', () => {
    const patch = learnFromRequest({ tokens: 90_000, counted: true, refused: false }, guess)
    expect(patch).toMatchObject({ atLeast: 90_000, window: undefined })
    const now = sizedCapabilities(alias, {}, patch as ModelLimit)
    expect(now).toMatchObject({ contextWindow: 90_000, contextWindowKnown: false, windowFrom: 'atLeast' })
    // An estimate proves nothing.
    expect(learnFromRequest({ tokens: 90_000, counted: false, refused: false }, guess)).toBeUndefined()
  })
})

describe('the window to go by', () => {
  it('says when it is only a guess', () => {
    expect(sizedCapabilities(alias, {}, undefined).windowFrom).toBe('guess')
    expect(sizedCapabilities(resolveModelCapabilities('gpt-4o', undefined), {}, undefined).windowFrom).toBe('table')
  })

  it('goes by what was learned until the server or the user says something else', () => {
    const learned: ModelLimit = { window: 180_000, reported: 262_144, at: 1 }
    expect(sizedCapabilities(alias, { reported: 262_144 }, learned)).toMatchObject({ contextWindow: 180_000, windowFrom: 'learned' })
    // The server could not be asked this time.
    expect(sizedCapabilities(alias, {}, learned).contextWindow).toBe(180_000)
    expect(sizedCapabilities(alias, { reported: 131_072 }, learned)).toMatchObject({ contextWindow: 131_072, windowFrom: 'reported' })
    expect(sizedCapabilities(alias, { set: 400_000 }, learned)).toMatchObject({ contextWindow: 400_000, windowFrom: 'set' })
  })

  it('corrects a size set too large, once refused', () => {
    const patch = learnFromRequest({ tokens: 150_000, counted: true, refused: true, stated: 131_072 }, { set: 400_000, window: 400_000, known: true })
    expect(sizedCapabilities(alias, { set: 400_000 }, patch as ModelLimit)).toMatchObject({ contextWindow: 131_072, windowFrom: 'learned' })
  })

  it('corrects a size set too small, once the model has taken more', () => {
    const patch = learnFromRequest({ tokens: 60_000, counted: true, refused: false }, { set: 50_000, window: 50_000, known: true })
    expect(sizedCapabilities(alias, { set: 50_000 }, patch as ModelLimit)).toMatchObject({ contextWindow: 60_000, contextWindowKnown: false, windowFrom: 'atLeast' })
    // A size set since is a new answer.
    expect(sizedCapabilities(alias, { set: 40_000 }, patch as ModelLimit)).toMatchObject({ contextWindow: 40_000, windowFrom: 'set' })
  })
})

describe('the number in a refusal', () => {
  it('is read with thousands separators, and never taken from the length of the reply', () => {
    expect(contextWindowFromError("This model's maximum context length is 128,000 tokens")).toBe(128_000)
    expect(contextWindowFromError('context limit: max_tokens: 4096')).toBeUndefined()
  })
})

describe('the store', () => {
  it('is shared by every window, keeps what each learned, and forgets', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-limits-'))
    folders.push(dir)
    const a = new ModelLimitStore(modelLimitsFile(dir))
    const b = new ModelLimitStore(modelLimitsFile(dir))
    const url = 'https://gw.example/v1'
    void a.learn(url, 'one', { window: 100_000 })
    // In effect before it is written.
    expect(a.get(url, 'one')?.window).toBe(100_000)
    await a.learn(url, 'one', { ratio: 1.4 })
    await b.learn(`${url}/`, 'two', { window: 50_000 })
    await a.load()
    await b.load()
    for (const store of [a, b]) {
      expect(store.get(url, 'one')).toMatchObject({ window: 100_000, ratio: 1.4 })
      expect(store.get(url, 'two')?.window).toBe(50_000)
    }
    await b.forget(url, 'one')
    await a.load()
    expect(a.get(url, 'one')?.window).toBeUndefined()
    expect(a.get(url, 'one')?.ratio).toBe(1.4)
  })
})
