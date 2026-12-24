import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { auditorSettings } from './auditorSettings.js'

describe('the defaults of the Auditor', () => {
  it('is on and reviewing with nothing stored, keeping the record on this machine', () => {
    expect(auditorSettings(undefined)).toEqual({ enabled: true, review: true, recordReasoning: true, notify: true, opensearch: false })
  })
  it('is off where the default does not apply, unless switched on there', () => {
    expect(auditorSettings(undefined, false).enabled).toBe(false)
    expect(auditorSettings({ enabled: true }, false).enabled).toBe(true)
  })
  it('keeps a stored off, and the index of somebody who switched it on themselves', () => {
    expect(auditorSettings({ enabled: false }).enabled).toBe(false)
    expect(auditorSettings({ enabled: true }).opensearch).toBe(true)
    expect(auditorSettings({ enabled: true, opensearch: false }).opensearch).toBe(false)
    expect(auditorSettings({ opensearch: true }).opensearch).toBe(true)
  })
  it('is the only reader of the switch: the bridge never reads the stored key itself', () => {
    const bridge = readFileSync(path.resolve(import.meta.dirname, '../host/bridge.ts'), 'utf8')
    expect(bridge).not.toMatch(/auditor\??\.enabled\s*(===|!==)/)
  })
})
