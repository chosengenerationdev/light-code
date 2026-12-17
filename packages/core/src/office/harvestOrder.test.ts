import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/** The Rust helper's source (it was a PowerShell script until the user asked for none). */
const office = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/office.rs', import.meta.url)), 'utf8')

/**
 * The harvest must sort *after* restricting, and must not let one folder eat the batch.
 *
 * Both defects are invisible to any test of what the harvest returns, because both produce a
 * perfectly well-formed answer containing the wrong messages — which is exactly why they were
 * reported as "a lot of the latest emails are not in the index" rather than as an error. Same
 * reasoning as `officeTrace.test.ts` reading the source: where the fault is in how the work is
 * done rather than in its shape, the source is the only place to look.
 */
describe('the mail harvest', () => {
  const start = office.indexOf('fn outlook_harvest(')
  const routine = office.slice(start, office.indexOf('\n    fn ', start + 10))

  it('sorts after restricting, not before', () => {
    const restrict = routine.indexOf('"Restrict"')
    const sort = routine.indexOf('"Sort"')
    expect(restrict).toBeGreaterThan(0)
    expect(sort).toBeGreaterThan(0)
    // `Restrict` returns a new collection and does not carry the sort across, so sorting first
    // leaves the results in arbitrary order — and the count limit then cuts that arbitrary order.
    expect(sort).toBeGreaterThan(restrict)
  })

  it('sorts newest first', () => {
    expect(routine).toContain('items.call("Sort", &[Var::Str("[ReceivedTime]".into()), bool_var(true)])')
  })

  it('gives each folder its own share of the batch', () => {
    // Without this the first folder consumes the whole limit and every folder after it indexes
    // nothing, for as many passes as that folder has history.
    expect(routine).toContain('folder_budget')
    expect(routine).toContain('from_this >= folder_budget')
  })
})
