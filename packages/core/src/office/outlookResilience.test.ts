import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { describeTimeout } from './bridge.js'

/*
 * Reported: Outlook "many times" not reading mail and "might be busy", worst searching for old
 * mail. Each cause below is a line of code that is easy to lose, and none of them can be seen by a
 * test of what a search returns, so they are pinned by reading the sources — the pattern
 * `officeTrace.test.ts` uses for the same reason. Since the PowerShell worker was replaced, the sources are
 * the Rust helper's (apps/sun/native/src/office.rs, office_com.rs).
 */
const worker = readFileSync(new URL('../../../../apps/sun/native/src/office.rs', import.meta.url), 'utf8')
const com = readFileSync(new URL('../../../../apps/sun/native/src/office_com.rs', import.meta.url), 'utf8')
const bridge = readFileSync(new URL('./bridge.ts', import.meta.url), 'utf8')

/** One Rust function's text: from `fn name(` to the next function at any indent. */
function functionBody(name: string): string {
  const start = worker.indexOf(`fn ${name}(`)
  expect(start, name).toBeGreaterThan(-1)
  const next = worker.slice(start + 10).search(/\n\s*(pub )?fn /)
  return worker.slice(start, next === -1 ? undefined : start + 10 + next)
}

describe('Outlook when it is busy', () => {
  /* One hung call used to make every request behind it time out too — the repeated "busy". */
  it('restarts the helper when a request times out, rather than queueing behind the stuck call', () => {
    const timeout = bridge.slice(bridge.indexOf('const timer = setTimeout('), bridge.indexOf('}, timeoutMs)'))
    expect(timeout).toContain('this.restart()')
    expect(bridge).toContain("execFile('taskkill', ['/PID', String(pid), '/T', '/F']")
    // A replaced helper exiting late must not clear its successor.
    expect(bridge).toContain('if (this.child !== child) return')
  })

  it('waits a busy Office out inside each call, with a COM message filter on an STA thread', () => {
    expect(com).toContain('CoRegisterMessageFilter')
    expect(com).toContain('COINIT_APARTMENTTHREADED')
    expect(com).toContain('pub const PATIENCE_MS: u32 = 30_000;')
  })

  it('keeps the connection while Outlook is busy, and reconnects once when it was restarted', () => {
    const attach = functionBody('office_app')
    expect(attach).toContain('Err(e) if TRANSIENT.contains(&e.code().as_str()) => return Err(e),')
    const retry = functionBody('with_retry')
    expect(retry).toContain('DISCONNECTED.contains(&code.as_str())')
    expect(retry).toContain('self.apps.clear()')
  })

  it('names Outlook, not Excel, when Outlook is the one that was busy', () => {
    const advice = functionBody('advice')
    expect(advice).toContain('if op.starts_with("outlook.")')
    expect(advice).toContain('Outlook stayed busy')
    const outlook = describeTimeout('outlook.search', 60)
    expect(outlook).toContain('Outlook did not answer within 60s')
    expect(outlook).toContain('security prompt')
    expect(outlook).toContain('restarted')
    expect(describeTimeout('excel.readRange', 60)).toContain('Excel did not answer')
  })
})

describe('searching Outlook, old mail especially', () => {
  const search = functionBody('outlook_search')

  it('narrows before sorting, and sorts only what matched', () => {
    expect(search.indexOf('"Restrict"')).toBeGreaterThan(-1)
    expect(search.indexOf('call("Sort"')).toBeGreaterThan(search.indexOf('"Restrict"'))
  })

  /* Reading every body until enough matched outran the timeout on a large folder. */
  it('asks Outlook to filter text, instead of reading every message body', () => {
    expect(search).toContain('urn:schemas:httpmail:textdescription LIKE')
  })

  it('filters a date range on both ends, inclusive of the last day, and can go oldest first', () => {
    expect(search).toContain('truthy(r, "until")')
    expect(search).toContain('add_days((y, mo, d, 0, 0, 0), 1)')
    expect(search).toContain("datereceived < '")
    expect(search).toContain('!is_true(r, "oldestFirst")')
  })

  it('stops at a bound and says so, rather than running into the timeout', () => {
    expect(search).toContain('let scan_limit = 2000usize;')
    expect(search).toContain('"stoppedEarly": stopped_early')
  })
})
