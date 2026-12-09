import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import { applyModelChoice, choiceKey, ModelChoiceStore } from './modelChoices.js'
import { withProfileModel, withThinkingLevel } from './seat.js'
import type { ProviderProfile } from './types.js'

/** Asked for: the Images box and the Thinking level remembered "at provider + selected model level". */

const folders: string[] = []
afterEach(async () => {
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true })
})

const profile = (model: string): ProviderProfile =>
  ({ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://GW.example/v1/', model, auth: { type: 'none' } }) as ProviderProfile

describe('remembered choices per provider and model', () => {
  it('keys by the provider address and the model, however they are spelled', () => {
    expect(choiceKey('https://GW.example/v1/', 'GLM-latest')).toBe(choiceKey('https://gw.example/v1', 'glm-latest'))
    expect(choiceKey('https://gw.example/v1', 'glm-latest')).not.toBe(choiceKey('https://other.example/v1', 'glm-latest'))
  })

  it('is shared through one file, and a second writer keeps the first one\'s choices', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-choices-'))
    folders.push(dir)
    const file = path.join(dir, 'model-choices.json')
    const one = new ModelChoiceStore(file)
    const two = new ModelChoiceStore(file)
    await one.remember('https://gw.example/v1', 'glm-latest', { images: true })
    await two.remember('https://gw.example/v1', 'qwen3-32b', { thinking: 'high' })
    await two.remember('https://gw.example/v1', 'glm-latest', { thinking: 'max' })
    expect(await one.lookup('https://gw.example/v1', 'glm-latest')).toMatchObject({ images: true, thinking: 'max' })
    expect(await one.lookup('https://gw.example/v1', 'qwen3-32b')).toMatchObject({ thinking: 'high' })
  })

  it('puts the choice back into a profile that lost it, and leaves one that has it untouched', () => {
    const bare = profile('glm-latest')
    const restored = applyModelChoice(bare, { images: true, thinking: 'high', at: 1 })
    expect(restored.modelCapabilities?.supportsVision).toBe(true)
    expect(restored.thinking?.level).toBe('high')
    expect(restored.modelThinking?.['glm-latest']?.level).toBe('high')
    expect(applyModelChoice(restored, { images: true, thinking: 'high', at: 1 })).toBe(restored)
    // Set back to the model's default is remembered too, so another copy does not bring the old choice back.
    const cleared = applyModelChoice(restored, { images: null, thinking: null, at: 2 })
    expect(cleared.modelCapabilities).toBeUndefined()
    expect(cleared.thinking).toBeUndefined()
  })

  it('does not file a level a model only carried over as that model\'s own', () => {
    const glm = withThinkingLevel(profile('glm-5.3'), 'max')
    const carried = withProfileModel(glm, 'qwen3-32b')
    expect(carried.thinking?.level).toBe('max')
    const back = withProfileModel(carried, 'glm-5.3')
    expect(back.modelThinking?.['qwen3-32b']).toBeUndefined()
    expect(back.thinking?.level).toBe('max')
  })
})
