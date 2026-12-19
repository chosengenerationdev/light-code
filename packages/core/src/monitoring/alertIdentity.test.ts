import { describe, expect, it } from 'vitest'

import { alertSignature, normaliseAlertTitle, stableWords } from './alertIdentity.js'

/** The same cases as `alerts.rs`' `normalise_title` tests: the two must agree. */
export const NORMALISE_CASES: [string, string][] = [
  ['Disk 91% full on db1 at 03:14', 'disk <n>% full on db1 at <time>'],
  ['Disk 95% full on db1 at 04:02', 'disk <n>% full on db1 at <time>'],
  ['Job PAY_LOAD failed (run 48213)', 'job pay_load failed (run <n>)'],
  ['Request 3f2a9c1e-77b0-4c1a-9e2d-0a1b2c3d4e5f timed out after 30.5 s', 'request <id> timed out after <n> s'],
  ['Backup finished 2026-12-19T02:00:00Z', 'backup finished <time>'],
  ['Report for 19/12/2026 is late', 'report for <date> is late'],
  ['Commit a1b2c3d4e5 broke the build', 'commit <id> broke the build'],
  ['  Queue   v2  depth 1,204 ', 'queue v2 depth <n>'],
]

describe('which alerts are the same alert', () => {
  it('replaces what changes between occurrences, never words', () => {
    for (const [title, expected] of NORMALISE_CASES) expect(normaliseAlertTitle(title)).toBe(expected)
    expect(normaliseAlertTitle('Disk full on db1')).not.toBe(normaliseAlertTitle('Disk full on db2'))
  })

  it('names the same alert by its key when there is one, else by source and normalised title', () => {
    expect(alertSignature({ sameKey: 'RULE-42', title: 'anything', source: 'x' })).toBe('k:rule-42')
    expect(alertSignature({ title: 'Disk 91% full', source: 'DB1 ' })).toBe(alertSignature({ title: 'disk 97% FULL', source: 'db1' }))
    expect(alertSignature({ title: 'Disk 91% full', source: 'db1' })).not.toBe(alertSignature({ title: 'Disk 91% full', source: 'db2' }))
  })

  it('asks an index only for the words that do not change', () => {
    expect(stableWords('Disk 91% full on db1 at 03:14')).toEqual(['disk', 'full', 'on', 'db1', 'at'])
    expect(stableWords('Request 3f2a9c1e-77b0-4c1a-9e2d-0a1b2c3d4e5f timed out')).toEqual(['request', 'timed', 'out'])
  })
})

describe('Fire Code decides the same alert by the same rule', () => {
  it('has every case in its own normaliser test (apps/sun/native/src/alerts.rs)', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const rust = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/alerts.rs', import.meta.url)), 'utf8')
    for (const [title, expected] of NORMALISE_CASES) expect(rust).toContain(`(${JSON.stringify(title)}, ${JSON.stringify(expected)})`)
  })
})
