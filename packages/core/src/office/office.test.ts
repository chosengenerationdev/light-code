import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { officeSupported } from './bridge.js'

/**
 * Excel and Outlook are reached through the Rust helper (`fire-fs office`, apps/sun/native/src/office.rs).
 *
 * It was a Windows PowerShell script until the user asked for no PowerShell at all: on managed machines a
 * long-running `powershell.exe -ExecutionPolicy Bypass` reading stdin raised security alerts. The rules the
 * script kept are kept here, asserted against the helper's source - each was measured on a real machine and
 * is invisible to a test of what a tool returns.
 */
const officeWhole = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/office.rs', import.meta.url)), 'utf8')
/** The product code, without its own tests (the live Excel test starts one on purpose). */
const office = officeWhole.slice(0, officeWhole.indexOf('#[cfg(test)]'))
const com = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/office_com.rs', import.meta.url)), 'utf8')
const bridge = readFileSync(fileURLToPath(new URL('./bridge.ts', import.meta.url)), 'utf8')

describe('the Office helper', () => {
  /** The bridge starts the helper's own mode and nothing else: no PowerShell, no script on disk. */
  it('starts fire-fs office, never PowerShell', () => {
    expect(bridge).toContain("spawn(helper, ['office']")
    expect(bridge).not.toMatch(/spawn\(\s*['"]powershell/i)
    expect(bridge).not.toMatch(/writeFile/)
  })

  /**
   * Creating the application object *launches* it. The feature is about the session someone already has
   * open, and silently starting a second one — invisible, holding a file lock — is a worse outcome than
   * saying "open it first".
   */
  it('attaches to a running Excel rather than starting one', () => {
    expect(com).toContain('GetActiveObject(&id, None, &mut unknown)')
    expect(office).toMatch(/is not running on this machine\. Open it and try again/)
  })

  /**
   * Only the two operations where the user has named a file may start Excel: `excel.open`, because a named
   * path leaves nothing to guess at, and `excel.create`, because a workbook that does not exist yet cannot be
   * attached to. **Adding a caller should require this comment to still be true of it.** Outlook is never
   * started. (office.rs has the same test in Rust.)
   */
  it('starts Excel only where the user named a file', () => {
    const owners = [...office.matchAll(/self\.start_excel\(\)/g)].map((match) => {
      const fns = [...office.slice(0, match.index).matchAll(/\bfn (\w+)/g)]
      return fns[fns.length - 1]?.[1]
    })
    expect(owners.sort()).toEqual(['excel_create', 'excel_open'])
    expect(office.match(/com::create_object\(/g)).toHaveLength(1)
    expect(office).not.toContain('create_object(OUTLOOK)')
  })

  /**
   * Opening a workbook can run `Workbook_Open`, so investigating a file would be capable of executing
   * whatever it carries. 3 is msoAutomationSecurityForceDisable - and the setting is put back.
   */
  it('disables macros while opening a workbook', () => {
    expect(office).toContain('app.put("AutomationSecurity", Var::Int(3))?;')
    expect(office).toContain('let _ = app.put("AutomationSecurity", previous_security);')
  })

  /**
   * Excel does not reliably register its Application object in the ROT: measured, `GetActiveObject` failed
   * with a workbook open and started working only once a second appeared. The open *workbook* is always
   * registered, so that is found instead and its Application taken.
   */
  it('falls back to the running object table when Excel does not advertise itself', () => {
    expect(com).toContain('GetRunningObjectTable(0)')
    expect(office).toContain('fn excel_via_rot()')
  })

  /** A confident wrong diagnosis costs a search as well as the failure. */
  it('tells a running-but-unreachable app apart from a closed one', () => {
    expect(office).toMatch(/different privilege levels/)
  })

  it('leaves the workbook unsaved after a macro write, and says so', () => {
    expect(office).toMatch(/Deliberately not saved/)
  })

  /**
   * With the Trust Center setting off, `VBProject` returns **null** rather than throwing, so a missing
   * object - not a failure - is what says access is blocked.
   */
  it('detects blocked VBA access by the null it actually returns', () => {
    expect(office).toMatch(/Ok\(Var::Obj\(project\)\) => Ok\(project\),\s*_ => Err/)
    expect(office).toMatch(/Trust access to the VBA project object model/)
  })

  /** An Excel error arrives as a signed integer — #N/A is -2146826246 — which reads as a number. */
  it('turns error variants back into the text a person sees in the cell', () => {
    expect(office).toMatch(/#DIV\/0!/)
    expect(office).toMatch(/2042 => "#N\/A"/)
  })

  /** Running a macro is qualified with its workbook, or one of the same name elsewhere could run. */
  it('qualifies a macro with the workbook that owns it', () => {
    expect(office).toContain(`let qualified = format!("'{book}'!{}", s(r, "macro"));`)
  })

  /** Busy Office is waited out inside each call, by a message filter on a single-threaded apartment. */
  it('rides out a busy Office inside each call', () => {
    expect(com).toContain('CoRegisterMessageFilter')
    expect(com).toContain('COINIT_APARTMENTTHREADED')
    expect(com).toContain('pub const PATIENCE_MS: u32 = 30_000;')
  })
})

describe('platform support', () => {
  it('is claimed only on Windows', () => {
    expect(officeSupported()).toBe(process.platform === 'win32')
  })
})
