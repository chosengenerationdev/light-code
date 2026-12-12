import { describe, expect, it } from 'vitest'
import { openCodeInstructions, LEFT_OUT_FOR_OPENCODE } from './surface.js'
import { openCodeModelSees, type OpenCodeVisionInput } from './vision.js'

const models: OpenCodeVisionInput['models'] = [
  { providerID: 'firecode-gw', modelID: 'glm-5.3', name: 'glm-5.3', images: true, listed: false },
  { providerID: 'mine', modelID: 'qwen3-32b', name: 'Qwen', images: true, listed: false },
  { providerID: 'mine', modelID: 'house-model', name: 'House', images: true, listed: false },
  { providerID: 'opencode', modelID: 'big-pickle', name: 'Big Pickle', images: false, listed: true },
  { providerID: 'opencode', modelID: 'muse', name: 'Muse', images: true, listed: true },
]
const sees = (shown: string | undefined, current?: { providerID: string; modelID: string }): boolean | undefined =>
  openCodeModelSees({
    ...(shown !== undefined ? { shown } : {}),
    ...(current !== undefined ? { current } : {}),
    models,
    ours: (provider) => (provider === 'firecode-gw' ? false : undefined),
    table: (model) => (model.startsWith('qwen3') ? false : undefined),
  })

describe('whether an OpenCode model can see a pasted picture', () => {
  it('asks our profile first, OpenCode for what it publishes, and our table for a model written in its settings', () => {
    expect(sees('glm-5.3')).toBe(false)
    expect(sees('Big Pickle')).toBe(false)
    expect(sees('Muse')).toBe(true)
    // OpenCode says "yes" for any model somebody configured; that is not an answer.
    expect(sees('Qwen')).toBe(false)
    expect(sees('House')).toBeUndefined()
  })

  it('goes by the model on the button, and by the session only without one', () => {
    const muse = { providerID: 'opencode', modelID: 'muse' }
    expect(sees('Big Pickle', muse)).toBe(false)
    expect(sees(undefined, muse)).toBe(true)
    expect(sees('', muse)).toBe(true)
    expect(sees(undefined)).toBeUndefined()
  })
})

describe('what OpenCode is told to do with our words', () => {
  it('says how to show a chart, since ours would draw where nobody looks', () => {
    expect(LEFT_OUT_FOR_OPENCODE.has('show_chart')).toBe(true)
    expect(openCodeInstructions()).toContain('xychart-beta')
  })

  it('sends #role to that specialist and @name: to that codebase, only where they exist', () => {
    expect(openCodeInstructions()).not.toMatch(/addresses a specialist|addresses one of them/)
    const text = openCodeInstructions({ codebases: [{ name: 'codebase-1', path: 'D:/one' }], canAskCodebases: true, specialists: [{ role: 'tester', name: 'Tester' }, { role: 'sql', name: 'Data person' }] })
    expect(text).toContain('`#tester`, `#sql` (Data person)')
    expect(text).toContain('`@codebase-1:`')
    expect(text).toContain('ask_codebase_agent')
  })
})
