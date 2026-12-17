// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

/**
 * A chat's acceptance tests window, as WebView2 runs it: acceptance.html, acceptance.js, then the `view` message
 * Rust sends (acceptance.rs `compute_view`) and what it sends back - runs, a feature file, a log.
 */
const ui = __dirname
const sent: { cmd: string; items?: { path: string; line?: number }[]; path?: string; name?: string }[] = []
type AccWindow = Window & { __sun: { receive: (message: unknown) => void } }
const receive = (message: unknown): void => (window as unknown as AccWindow).__sun.receive(message)

const step = (line: number, keyword: string, text: string) => ({ line, keyword, kind: keyword.toLowerCase(), text })
const ran = (line: number, keyword: string, name: string, status: string, error?: string) => ({ line, keyword, name, status, durationMs: 12, ...(error ? { error } : {}) })

const refunds = {
  path: 'features/refunds.feature',
  name: 'Refunds',
  line: 2,
  tags: ['@payments'],
  description: '',
  background: [],
  problems: [],
  status: 'failed',
  undefined: [],
  changes: [],
  depends: [{ path: 'features/refunds.feature', change: null, from: 'steps' }, { path: 'app/fees.py', change: null, from: 'ran' }],
  result: { ranAt: Date.now() - 120_000, durationMs: 3400, branch: 'main', commit: 'abc123', chat: 'Chat 1', main: true, mapping: 'coverage', error: null, log: 'refunds.log', partial: false, status: 'failed', here: false },
  scenarios: [
    {
      line: 4,
      keyword: 'Scenario',
      name: 'Full refund',
      tags: [],
      description: '',
      outline: false,
      steps: [step(5, 'Given', 'a sale of 10'), step(6, 'When', 'I refund it')],
      examples: [],
      status: 'passed',
      runs: [{ line: 4, name: 'Full refund', status: 'passed', durationMs: 24, steps: [ran(5, 'Given', 'a sale of 10', 'passed'), ran(6, 'When', 'I refund it', 'passed')] }],
    },
    {
      line: 8,
      keyword: 'Scenario',
      name: 'Refund with a "fee"',
      tags: ['@fees'],
      description: '',
      outline: false,
      steps: [step(9, 'Given', 'a sale of 10'), step(10, 'Then', 'the balance is 0')],
      examples: [],
      status: 'failed',
      runs: [
        {
          line: 8,
          name: 'Refund with a fee',
          status: 'failed',
          durationMs: 40,
          error: 'AssertionError: 1 != 0',
          steps: [ran(9, 'Given', 'a sale of 10', 'passed'), ran(10, 'Then', 'the balance is 0', 'failed', 'AssertionError: 1 != 0')],
        },
      ],
    },
    {
      line: 12,
      keyword: 'Scenario Outline',
      name: 'Partial refund',
      tags: [],
      description: '',
      outline: true,
      steps: [step(13, 'When', 'I refund <amount>')],
      examples: [{ line: 15, name: '', tags: [], header: ['amount'], rows: [{ line: 17, cells: ['4'] }, { line: 18, cells: ['5'] }] }],
      status: 'passed',
      runs: [
        { line: 17, name: 'Partial refund -- @1.1', status: 'passed', durationMs: 5, steps: [ran(13, 'When', 'I refund 4', 'passed')], row: ['4'] },
        { line: 18, name: 'Partial refund -- @1.2', status: 'passed', durationMs: 5, steps: [ran(13, 'When', 'I refund 5', 'passed')], row: ['5'] },
      ],
    },
  ],
}

const login = {
  ...refunds,
  path: 'features/login.feature',
  name: 'Login',
  status: 'stale',
  changes: [{ path: 'app/auth.py', why: 'changed' }],
  depends: [{ path: 'app/auth.py', change: 'changed', from: 'ran' }],
  scenarios: [{ ...refunds.scenarios[0], line: 3, name: 'Signs in', status: 'passed' }],
}

const view = (isMain: boolean, features: unknown[]) => ({
  type: 'view',
  chat: { key: 'p~2', codebase: 'p', name: 'PAY-12', folder: 'D:/w', mainFolder: 'D:/w', branch: isMain ? 'main' : 'feature/PAY-12', defaultBranch: 'main', isMain, commit: 'def456' },
  features,
  totals: {},
  settings: { python: '', args: '', parallel: 1, timeoutMinutes: 30, coverage: true, shared: [] },
  python: 'D:/w/.venv/Scripts/python.exe',
  probe: { ok: true, behave: true, coverage: true, version: '3.12.1' },
  at: Date.now(),
  running: null,
})

beforeEach(() => {
  sent.length = 0
  localStorage.clear()
  const html = fs.readFileSync(path.join(ui, 'acceptance.html'), 'utf8')
  document.documentElement.innerHTML = html.replace(/<script src="acceptance.js"><\/script>/, '').replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '')
  const w = window as unknown as Record<string, unknown>
  w['ipc'] = { postMessage: (text: string) => sent.push(JSON.parse(text) as { cmd: string }) }
  w['matchMedia'] = () => ({ matches: false, addEventListener() {}, addListener() {} })
  Element.prototype.scrollIntoView = function () {}
  ;(0, eval)(fs.readFileSync(path.join(ui, 'acceptance.js'), 'utf8'))
})

const text = (selector: string): string => document.querySelector(selector)?.textContent ?? ''
const click = (node: Element | null | undefined): void => {
  node?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

describe('the acceptance tests window', () => {
  it('says so plainly when the codebase has no feature files', () => {
    receive(view(true, []))
    expect(text('#a-empty')).toContain('No feature files are set up in this codebase, so there are no acceptance tests.')
    expect(document.querySelector('#app')?.classList.contains('empty')).toBe(true)
  })

  it('opens on the failing feature, with a status at feature, scenario and step, and the failed scenario open', () => {
    receive(view(true, [login, refunds]))
    // Feature level, in the list and the header.
    expect(document.querySelector('.feature-row.selected')?.getAttribute('data-path')).toBe('features/refunds.feature')
    expect(document.querySelector('.feature-row[data-path="features/refunds.feature"] .st')?.className).toContain('st-failed')
    expect(document.querySelector('.feature-row[data-path="features/login.feature"] .st')?.className).toContain('st-stale')
    expect(document.querySelector('.d-head .st')?.className).toContain('st-failed')
    // Scenario level: the failed one open, the passed one collapsed.
    const cards = [...document.querySelectorAll('.scenario')]
    expect(cards.map((c) => c.classList.contains('open'))).toEqual([false, true, false])
    expect(cards[1]!.querySelector('.s-head .st')?.className).toContain('st-failed')
    // Step level, with the error under the failing step.
    const steps = [...cards[1]!.querySelectorAll('.step')]
    expect(steps.map((s) => s.querySelector('.st')?.className.match(/st-(\w+)/)?.[1])).toEqual(['passed', 'failed'])
    expect(steps[1]!.querySelector('.error')?.textContent).toContain('AssertionError: 1 != 0')
    expect(text('.d-source')).toContain('Ran here on main')
  })

  it('collapses and expands scenarios, one at a time or all together', () => {
    receive(view(true, [refunds]))
    const head = document.querySelector('.scenario[data-line="4"] .s-head')
    click(head)
    expect(document.querySelector('.scenario[data-line="4"]')?.classList.contains('open')).toBe(true)
    click([...document.querySelectorAll('.expand-all button')].find((b) => b.textContent?.includes('Collapse all')))
    expect(document.querySelectorAll('.scenario.open').length).toBe(0)
    click([...document.querySelectorAll('.expand-all button')].find((b) => b.textContent?.includes('Expand all')))
    expect(document.querySelectorAll('.scenario.open').length).toBe(3)
  })

  it('in a branch, runs only what changed; a feature, a scenario and an example row each have their own Run', () => {
    receive(view(false, [login, refunds]))
    const primary = document.querySelector('.a-actions .btn.primary') as HTMLButtonElement
    expect(primary.textContent).toContain('Run what changed (1)')
    click(primary)
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/login.feature' }] })
    click(document.querySelector('.feature-row[data-path="features/refunds.feature"] .icon-btn.run'))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/refunds.feature' }] })
    click(document.querySelector('.scenario[data-line="8"] .s-head .icon-btn.run'))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/refunds.feature', line: 8 }] })
    click(document.querySelector('.scenario[data-line="12"] .s-head'))
    click(document.querySelector('table.ex tr.row .icon-btn.run'))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/refunds.feature', line: 17 }] })
    // A stale feature says which files changed, and that main's result is from before.
    click(document.querySelector('.feature-row[data-path="features/login.feature"]'))
    expect(text('.callout.stale')).toContain('app/auth.py')
  })

  it('in a branch, asks the agent which features shared code could affect', () => {
    receive(view(false, [login, refunds]))
    click([...document.querySelectorAll('.a-actions .btn')].find((b) => b.textContent?.includes('Ask the agent')))
    expect(sent.at(-1)).toEqual({ cmd: 'askAgent', features: [{ path: 'features/login.feature', name: 'Login', status: 'stale' }, { path: 'features/refunds.feature', name: 'Refunds', status: 'failed' }] })
  })

  it('on main, runs every feature - or only what is left when some already have a result', () => {
    receive(view(true, [login, refunds]))
    click(document.querySelector('.a-actions .btn.primary'))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/login.feature' }] })
    expect(text('.a-actions .btn.primary')).toContain("Run what's left (1)")
    click([...document.querySelectorAll('.a-actions .btn')].find((b) => b.textContent?.includes('Run all')))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/login.feature' }, { path: 'features/refunds.feature' }] })
  })

  it('offers to finish a run that did not finish', () => {
    receive({ ...view(true, [login, refunds]), unfinished: { items: [{ path: 'features/login.feature' }], startedAt: Date.now() - 3_600_000, total: 2 } })
    expect(text('#a-notes')).toContain('A run did not finish')
    click([...document.querySelectorAll('#a-notes .btn')].find((b) => b.textContent?.includes('Finish it (1)')))
    expect(sent.at(-1)).toEqual({ cmd: 'run', items: [{ path: 'features/login.feature' }] })
  })

  it('changes how many features run at once from the header', () => {
    receive(view(true, [login, refunds]))
    const select = document.querySelector('.at-once select') as HTMLSelectElement
    select.value = '4'
    select.dispatchEvent(new Event('change'))
    expect(sent.at(-1)).toMatchObject({ cmd: 'saveSettings', settings: { parallel: 4, coverage: true } })
  })

  it('marks a feature that could not run, and asks the agent to fix the test', () => {
    const broken = { ...refunds, status: 'error', result: { ...refunds.result, status: 'error', technical: "ModuleNotFoundError: No module named 'helpers'" } }
    receive(view(true, [broken]))
    expect(text('.feature-row .source.technical')).toContain('can’t run')
    expect(text('#a-detail .callout.failed')).toContain('No module named')
    click([...document.querySelectorAll('#a-detail .btn')].find((b) => b.textContent?.includes('Ask the agent to fix it')))
    expect(sent.at(-1)).toEqual({ cmd: 'fix', features: [{ path: 'features/refunds.feature', reason: "ModuleNotFoundError: No module named 'helpers'" }] })
    expect(text('.a-actions')).toContain("Fix 1 that can't run")
  })

  it('shows the agent fixing, lets it be stopped, and says what it changed outside the tests', () => {
    receive(view(true, [refunds]))
    receive({ type: 'fixing', fixing: { features: [{ path: 'features/refunds.feature', reason: 'x' }], attempt: 1, max: 2, state: 'working', seconds: 3 } })
    expect(text('#a-progress')).toContain('The agent is fixing 1 feature that could not run')
    expect(text('#a-progress')).toContain('approve its changes there')
    click([...document.querySelectorAll('.a-actions .btn')].find((b) => b.textContent?.includes('Stop')))
    expect(sent.at(-1)).toEqual({ cmd: 'stop' })
    receive({ type: 'fixing', fixing: null })
    receive({ type: 'fixResult', ok: true, text: 'Added the missing helpers module.', outside: ['app/fees.py'], changed: 2, attempt: 1 })
    expect(text('#a-notes')).toContain('The agent fixed the tests (2 files)')
    expect(text('#a-notes .fix-outside')).toContain('app/fees.py')
  })

  it('shows the feature file with Gherkin highlighted and the failing step marked', () => {
    receive(view(true, [refunds]))
    click([...document.querySelectorAll('.tabs button')].find((b) => b.textContent?.includes('Feature file')))
    expect(sent.at(-1)).toEqual({ cmd: 'source', path: 'features/refunds.feature' })
    const source = '@payments\nFeature: Refunds\n\n  Scenario: Full refund\n    Given a sale of 10\n    When I refund it\n\n  Scenario: Refund with a "fee"\n    Given a sale of 10\n    Then the balance is 0\n  # done\n'
    receive({ type: 'source', path: 'features/refunds.feature', text: source })
    expect(document.querySelector('.src-line[data-line="1"] .g-tag')?.textContent).toBe('@payments')
    expect(document.querySelector('.src-line[data-line="2"] .g-kw')?.textContent).toBe('Feature:')
    expect(document.querySelector('.src-line[data-line="5"] .g-step')?.textContent).toBe('Given')
    expect(document.querySelector('.src-line[data-line="8"] .g-string')?.textContent).toBe('"fee"')
    expect(document.querySelector('.src-line[data-line="11"] .g-comment')).not.toBeNull()
    expect(document.querySelector('.src-line[data-line="10"]')?.classList.contains('failed-line')).toBe(true)
    expect(document.querySelector('.src-line[data-line="10"] .mark .st')?.className).toContain('st-failed')
  })

  it('an outline shows the steps of the example row chosen', () => {
    receive(view(true, [refunds]))
    click(document.querySelector('.scenario[data-line="12"] .s-head'))
    click(document.querySelectorAll('table.ex tr.row')[1]!)
    expect(text('.scenario[data-line="12"] .steps')).toContain('I refund 5')
  })

  it('shows a run as it goes, and Stop', () => {
    receive(view(true, [login, refunds]))
    receive({ type: 'running', running: { items: ['features/login.feature', 'features/refunds.feature'], current: ['features/login.feature'], done: [], startedAt: 1 } })
    expect(text('#a-progress')).toContain('Running 1 of 2')
    expect(document.querySelector('.feature-row[data-path="features/login.feature"] .st')?.className).toContain('st-running')
    expect(document.querySelector('.feature-row[data-path="features/refunds.feature"] .st')?.className).toContain('st-queued')
    click([...document.querySelectorAll('.a-actions .btn')].find((b) => b.textContent?.includes('Stop')))
    expect(sent.at(-1)).toEqual({ cmd: 'stop' })
  })

  it('lists the Pythons found, marks which have behave, and saves the one chosen', () => {
    receive(view(false, [refunds]))
    click(document.querySelector('.a-actions [aria-label="Settings"]'))
    expect(sent.at(-1)).toEqual({ cmd: 'pythons' })
    expect(text('#a-sheet')).toContain('Looking for Python environments')
    const main = String.raw`D:\repo\.venv\Scripts\python.exe`
    const onPath = String.raw`C:\Python313\python.exe`
    const picked = String.raw`C:\envs\qa\Scripts\python.exe`
    receive({
      type: 'pythons',
      pythons: [
        { path: main, source: "The main checkout's .venv", probe: { ok: true, behave: true, coverage: true, version: '3.12.1', executable: main } },
        { path: 'python', source: 'python on PATH', probe: { ok: true, behave: false, coverage: false, version: '3.13.0', executable: onPath } },
      ],
    })
    const rows = [...document.querySelectorAll('.py-choice')]
    expect(rows.map((r) => r.querySelector('strong')?.textContent)).toEqual(['Automatic', "The main checkout's .venv", 'python on PATH'])
    expect(rows[0]?.getAttribute('aria-pressed')).toBe('true')
    expect(rows[2]?.textContent).toContain('no behave')
    expect(rows[2]?.textContent).toContain(onPath)
    click(rows[1])
    expect(document.querySelector('.py-choice.chosen strong')?.textContent).toBe("The main checkout's .venv")
    click([...document.querySelectorAll('#a-sheet .btn')].find((b) => b.textContent === 'Browse…'))
    expect(sent.at(-1)).toEqual({ cmd: 'browsePython' })
    receive({ type: 'pythonPicked', path: picked })
    click([...document.querySelectorAll('#a-sheet .btn')].find((b) => b.textContent === 'Save'))
    expect((sent.at(-1) as unknown as { settings: { python: string } }).settings.python).toBe(picked)
  })

  it('says when behave cannot run, and offers the setting', () => {
    receive({ ...view(true, [refunds]), probe: { ok: true, behave: false, coverage: false, version: '3.12', error: 'behave is not installed for python.' } })
    expect(text('#a-banner')).toContain('behave is not installed')
    expect((document.querySelector('.a-actions .btn.primary') as HTMLButtonElement).disabled).toBe(true)
  })
  it('groups by category, then by the user’s own groups, on several levels, and each heading folds', () => {
    const a = { ...refunds, category: 'Payments / Refunds', group: 'Team A' }
    const b = { ...login, category: 'Payments', group: 'Team A / Sprint 3' }
    const c = { ...refunds, path: 'features/other.feature', name: 'Other' }
    receive(view(true, [a, b, c]))
    // Folder by default, as before.
    expect([...document.querySelectorAll('.group-title .g-name')].map((g) => g.textContent)).toEqual(['features'])
    const groupBy = document.querySelector('#a-grouping select') as HTMLSelectElement
    groupBy.value = 'category'
    groupBy.dispatchEvent(new Event('change'))
    const heads = () => [...document.querySelectorAll('.group-title .g-name')].map((g) => g.textContent)
    expect(heads()).toEqual(['Payments', 'Refunds', 'No category'])
    click([...document.querySelectorAll('#a-grouping .btn')].find((x) => x.textContent === '+ level'))
    const second = document.querySelectorAll('#a-grouping select')[1] as HTMLSelectElement
    second.value = 'group'
    second.dispatchEvent(new Event('change'))
    expect(heads()).toEqual(['Payments', 'Team A', 'Sprint 3', 'Refunds', 'Team A', 'No category', 'Not in a group'])
    // Folding Payments hides everything under it.
    click(document.querySelector('.group-title'))
    expect(heads()).toEqual(['Payments', 'No category', 'Not in a group'])
    expect(JSON.parse(localStorage.getItem('acc-group-by')!)).toEqual(['category', 'group'])
  })

  it('puts a feature in a group of the user’s own', () => {
    receive(view(true, [refunds]))
    click([...document.querySelectorAll('.d-head .btn')].find((x) => x.textContent === 'Group…'))
    const input = document.querySelector('#a-sheet input') as HTMLInputElement
    input.value = 'Team A / Sprint 3'
    input.dispatchEvent(new Event('input'))
    click([...document.querySelectorAll('#a-sheet .btn')].find((x) => x.textContent === 'Save'))
    expect(sent.at(-1)).toEqual({ cmd: 'setGroup', path: 'features/refunds.feature', group: 'Team A / Sprint 3' })
  })

  it('clears a result with two presses, from the feature, its error, or for every feature', () => {
    const broken = { ...refunds, status: 'error', result: { ...refunds.result, status: 'error', error: 'behave gave no results. Its last output: Nothing' } }
    receive(view(true, [broken]))
    const clear = () => [...document.querySelectorAll('.callout.failed .btn')].find((x) => /Clear|Press again/.test(x.textContent ?? '')) as HTMLButtonElement
    click(clear())
    expect(sent.some((m) => m.cmd === 'forget')).toBe(false)
    expect(clear().textContent).toBe('Press again to clear')
    click(clear())
    expect(sent.at(-1)).toEqual({ cmd: 'forget', path: 'features/refunds.feature' })
    click(document.querySelector('.a-actions [aria-label="Settings"]'))
    const all = () => [...document.querySelectorAll('#a-sheet .btn')].find((x) => /Clear all|Press again/.test(x.textContent ?? '')) as HTMLButtonElement
    click(all())
    click(all())
    expect(sent.at(-1)).toEqual({ cmd: 'forgetAll' })
  })

  it('says why no Python is linked when no step definition matches', () => {
    receive(view(true, [{ ...refunds, depends: [{ path: 'features/refunds.feature', change: null, from: 'steps' }, { path: 'pyproject.toml', change: null, from: 'steps' }], undefined: [{ line: 5, text: 'a sale of 10' }] }]))
    click([...document.querySelectorAll('.tabs button')].find((x) => x.textContent?.startsWith('Depends on')))
    expect(text('#a-detail')).toContain('No Python code is linked to this feature yet')
  })
})
