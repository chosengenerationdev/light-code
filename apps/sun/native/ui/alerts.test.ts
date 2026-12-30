// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

/**
 * An alert feed's window, as WebView2 runs it: alerts.html, alerts.js, then the `feedData` message Rust sends
 * (alerts_app.rs `feed_message`) and what the window sends back.
 */
const ui = __dirname
const sent: { cmd: string; key?: string; keys?: string[]; minutes?: number; codebase?: string }[] = []
type AlertWindow = Window & { __sun: { receive: (message: unknown) => void } }
const receive = (message: unknown): void => (window as unknown as AlertWindow).__sun.receive(message)
const setSection = (id: string, open: boolean): void => localStorage.setItem(`alerts-section-${id}`, open ? '1' : '0')

const now = Date.now()
const alert = (key: string, level: string, source: string, extra: Record<string, unknown> = {}) => ({
  key,
  doc: key,
  at: now - 60_000,
  severity: level === 'red' ? 'critical' : 'warning',
  level,
  title: `${key} title`,
  source,
  skill: null,
  fields: { host: `${source}.local` },
  firstSeen: Math.floor(now / 1000),
  seen: false,
  ackedAt: null,
  ackedUntil: null,
  dismissed: false,
  snoozedUntil: null,
  text: `${key} body text`,
  state: 'open',
  skillName: null,
  skillKnown: null,
  ...extra,
})

const data = (alerts: unknown[], extra: Record<string, unknown> = {}) => ({
  type: 'feedData',
  feed: { name: 'ops', title: 'Ops alerts', index: 'ops-*', everySecs: 60 },
  title: 'Ops alerts',
  level: 'red',
  alerts,
  lastPoll: Math.floor(now / 1000),
  error: null,
  skipped: [],
  paused: false,
  snoozeUntil: null,
  now: Math.floor(now / 1000),
  groups: ['Infrastructure'],
  codebases: [{ id: 'p1', name: 'One' }],
  appearance: { theme: 'dark', accent: '#f26b1d' },
  ...extra,
})

beforeEach(() => {
  sent.length = 0
  localStorage.clear()
  const html = fs.readFileSync(path.join(ui, 'alerts.html'), 'utf8')
  document.documentElement.innerHTML = html.replace(/<script src="alerts.js"><\/script>/, '').replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '')
  const w = window as unknown as Record<string, unknown>
  w['ipc'] = { postMessage: (text: string) => sent.push(JSON.parse(text) as { cmd: string }) }
  w['matchMedia'] = () => ({ matches: false, addEventListener() {}, addListener() {} })
  Element.prototype.scrollIntoView = () => {}
  ;(0, eval)(fs.readFileSync(path.join(ui, 'alerts.js'), 'utf8'))
  receive(
    data([
      alert('a1', 'red', 'db1', { skillName: 'alert-db', skillKnown: true }),
      alert('a2', 'amber', 'api', { format: 'text' }),
      alert('a3', 'amber', 'db1', { state: 'acknowledged', ackedAt: Math.floor(now / 1000) }),
      alert('a4', 'purple', ''),
    ]),
  )
})

const cards = (): string[] => [...document.querySelectorAll<HTMLElement>('.a-card')].map((c) => c.dataset['key'] ?? '')
const groups = (): string[] => [...document.querySelectorAll('.a-group-name')].map((g) => g.textContent ?? '')

describe('an alert feed\'s window', () => {
  it('lists the open alerts grouped by source, worst first, and says so in the header', () => {
    expect(document.querySelector('#a-name')?.textContent).toBe('Ops alerts')
    expect(document.querySelector('#a-sub')?.textContent).toContain('3 open of 4')
    expect(document.querySelector('#a-sub')?.textContent).toContain('in Infrastructure')
    expect(groups()[0]).toBe('db1')
    expect(cards().sort()).toEqual(['a1', 'a2', 'a4'])
    expect(document.body.textContent).not.toContain('null')
  })

  it('shows the alert in a frame whose address is relative to the page', () => {
    // WebView2 serves Fire Code's pages from http://sun.localhost/; a frame given sun://… is refused ("This content is
    // blocked. Contact the site owner"), which is how the alert's message went unseen.
    const src = document.querySelector<HTMLIFrameElement>('#a-detail iframe')?.getAttribute('src') ?? ''
    expect(src).toMatch(/^alert-html\?f=[^&]*&k=a1&/)
    expect(src).toContain('dark=1')
  })

  it('has the agent repair an alert that does not display, labels the repair, and shows the recorded one on request', () => {
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('#a-detail button')].find((b) => b.textContent?.includes(label))
    button('Fix display with the agent')?.click()
    const input = document.querySelector<HTMLInputElement>('.a-repair-input')
    expect(input).not.toBeNull()
    input!.value = 'the table shows as text'
    button('Repair')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'repair', key: 'a1', problem: 'the table shows as text' })
    expect(document.querySelector('.a-repair.busy')).not.toBeNull()
    // Fire Code kept the repair and found a word of the recorded alert missing from it.
    receive({ type: 'repaired', key: 'a1', ok: true, missing: ['db1.local'] })
    receive(data([alert('a1', 'red', 'db1', { repaired: true, repairMissing: ['db1.local'] })]))
    const frame = () => document.querySelector<HTMLIFrameElement>('#a-detail iframe')?.getAttribute('src') ?? ''
    expect(frame()).toContain('&v=agent')
    expect(document.querySelector('.a-repair.done.warn')?.textContent).toContain('Not in the repair: db1.local')
    button('Show as recorded')?.click()
    expect(frame()).not.toContain('v=agent')
    button('Show the agent')?.click()
    expect(frame()).toContain('&v=agent')
    button('Forget the repair')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'unrepair', key: 'a1' })
    // A failure is said under the message.
    receive({ type: 'repaired', key: 'a1', ok: false, error: 'The model replied with nothing.' })
    expect(document.querySelector('#a-detail')?.textContent).toContain('The model replied with nothing.')
  })

  // Reported: "it shows CST where it is supposed to show HKT"; then: "follow the same logic for any machine".
  it("names the time zone by Windows' region, with the same names core uses", async () => {
    const core = await import('../../../../packages/core/src/monitoring/localTime.js')
    const page = fs.readFileSync(path.join(__dirname, 'alerts.js'), 'utf8')
    const table = JSON.parse(`{${/const ZONE_NAMES = \{([^}]*)\}/.exec(page)![1]!.replace(/'/g, '"').replace(/,\s*$/, '')}}`) as Record<string, string>
    expect(table).toEqual(core.ZONE_NAMES)
    // Whatever this computer's zone, the window names it as core does for the same region.
    const now = new Date()
    for (const region of ['HK', 'GB', 'JP', 'US', '']) {
      receive(data([alert('a1', 'red', 'db1')], { region }))
      expect(document.querySelector('#a-detail .a-detail-time')?.textContent).toContain(` ${core.zoneShortName(now, undefined, region || undefined)} · `)
    }
  })

  it('shows when each alert came, and asks nothing of an information alert', () => {
    // The time it came is on the card, to the second when hovered.
    const time = document.querySelector<HTMLElement>('.a-card[data-key="a1"] .a-time')
    expect(time?.textContent).toMatch(/\d{1,2}:\d{2}/)
    expect(document.querySelector('#a-detail .a-detail-time')?.textContent).toContain('ago')
    // In this computer's time, as 12-Dec-2026 6:50 AM HKT; the index's UTC time is the hover.
    const detail = document.querySelector<HTMLElement>('#a-detail .a-detail-time')
    expect(detail?.textContent).toMatch(/^\d{2}-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-\d{4} \d{1,2}:\d{2} (AM|PM) [A-Za-z]+[+\-0-9:]* · /)
    expect(detail?.title).toMatch(/^Came at \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} UTC$/)
    expect(time?.textContent).toMatch(/\d{1,2}:\d{2} (AM|PM) \S+/)
    receive(data([alert('ok1', 'green', 'db1', { state: 'open' }), alert('i1', 'blue', 'db1'), alert('p1', 'red', 'db1')]))
    // Information and all clear are under Information, never open, with no Acknowledge or Snooze.
    expect(cards()).toEqual(['p1'])
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('Information'))?.click()
    expect(cards().sort()).toEqual(['i1', 'ok1'])
    document.querySelector<HTMLElement>('.a-card[data-key="i1"]')?.click()
    const labels = [...document.querySelectorAll('#a-detail button')].map((b) => b.textContent)
    expect(labels.some((l) => l?.includes('Acknowledge'))).toBe(false)
    expect(labels.some((l) => l?.includes('Snooze'))).toBe(false)
  })

  it('takes in what changed rather than the whole list, and works out states as time passes', () => {
    const before = cards()
    receive({ type: 'feedPatch', alerts: [alert('a9', 'red', 'db1', { at: now })], removed: ['a2'], level: 'red', lastPoll: Math.floor(now / 1000) })
    expect(cards()).toContain('a9')
    expect(cards()).not.toContain('a2')
    expect(cards().length).toBe(before.length)
    // A snooze that has ended shows the alert open again without Fire Code sending anything.
    receive({ type: 'feedPatch', alerts: [alert('a9', 'red', 'db1', { at: now, snoozedUntil: Math.floor(now / 1000) - 5, state: 'snoozed' })], removed: [] })
    expect(cards()).toContain('a9')
  })

  it('draws a long list in batches and the rest as it is scrolled', () => {
    const many = Array.from({ length: 1200 }, (_, i) => alert(`k${i}`, 'red', 'db1', { at: now - i * 1000 }))
    receive(data(many))
    // A heading and the first cards, up to one batch; the rest waits.
    expect(document.querySelectorAll('.a-card').length).toBe(299)
    expect(document.querySelector('.a-more')?.textContent).toContain('901 more')
    document.querySelector<HTMLButtonElement>('.a-more')?.click()
    document.querySelector<HTMLButtonElement>('.a-more')?.click()
    expect(document.querySelectorAll('.a-card').length).toBe(1200)
    expect(document.querySelector('.a-more')).toBeNull()
    // The header still counts them all.
    expect(document.querySelector('#a-count')?.textContent).toBe('1200 shown')
  })

  it('says what came before an alert, asked of the feed\'s own index when it is opened', () => {
    receive(data([alert('a1', 'red', 'db1', { past: { same: 14, more: false, first: now - 30 * 86_400_000, last: now - 86_400_000, similar: 2 } }), alert('a2', 'amber', 'api')]))
    expect(document.querySelector('.a-card[data-key="a1"] .a-past')?.textContent).toBe('14\u00d7 before')
    const history = document.querySelector('#a-detail .a-history')
    expect(history?.textContent).toContain('The same alert came 14 times before')
    expect(history?.textContent).toContain('2 alike alerts')
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-detail button')].find((b) => b.textContent?.includes('Show them'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'past', key: 'a1' })
    receive({ type: 'pastAlerts', key: 'a1', ok: true, data: { same: 14, similar: 2, more: false, list: [{ id: 'x', at: now - 86_400_000, title: 'Disk full', source: 'db1', severity: 'critical', same: true }] } })
    expect(document.querySelector('.a-past-table')?.textContent).toContain('same alert')
    // An alert never looked up is asked about the moment it is opened - no vector store, the index has every alert.
    document.querySelector<HTMLElement>('.a-card[data-key="a2"]')?.click()
    expect(sent.some((m) => m.cmd === 'past' && m.key === 'a2')).toBe(true)
    expect(document.querySelector('#a-detail .a-history')?.textContent).toContain('Looking in the feed')
  })

  // Asked for: "the section which shows similar alerts before, takes lot of height and makes the display html box shorter,
  // can we make all the sections collapsible so that opened section can take full height?"
  it('folds every part of an alert, remembers it, and opens one alone so it takes the whole height', () => {
    const actions = [{ action: 'dismiss', by: 'Ann Lee (alee)', byId: 'alee', at: Math.floor(now / 1000) - 60, comment: 'Known.', agent: false }]
    receive(data([alert('a1', 'red', 'db1', { actions, past: { same: 14, more: false, first: now - 30 * 86_400_000, last: now - 86_400_000, similar: 2 } }), alert('a2', 'amber', 'api')], { teamShared: true }))
    const sec = (id: string) => document.querySelector<HTMLElement>(`#a-detail [data-section="${id}"]`)
    const opened = () => [...document.querySelectorAll<HTMLElement>('#a-detail .a-sec')].filter((s) => s.classList.contains('open')).map((s) => s.dataset['section'])
    // At first: Before folded (it was what took the height), the rest open; a folded part says in one line what it holds.
    expect([...document.querySelectorAll<HTMLElement>('#a-detail .a-sec')].map((s) => s.dataset['section'])).toEqual(['fields', 'actions', 'before', 'message'])
    expect(opened()).toEqual(['actions', 'message'])
    expect(sec('fields')?.querySelector('.a-sec-summary')?.textContent).toBe('1 field · host: db1.local')
    expect(sec('before')?.querySelector('.a-sec-body')?.hasAttribute('hidden')).toBe(true)
    expect(sec('before')?.querySelector('.a-sec-summary')?.textContent).toContain('The same alert came 14 times before')
    expect(sec('actions')?.querySelector('.a-sec-summary')?.textContent).toBe('1 · last: Dismissed by Ann Lee (alee)')
    const frame = document.querySelector('#a-detail iframe')
    // Folding and opening a part keeps the alert's frame - it is not loaded again.
    sec('fields')?.querySelector<HTMLButtonElement>('.a-sec-toggle')?.click()
    expect(opened()).toEqual(['fields', 'actions', 'message'])
    expect(sec('fields')?.querySelector('.a-sec-toggle')?.getAttribute('aria-expanded')).toBe('true')
    sec('fields')?.querySelector<HTMLButtonElement>('.a-sec-toggle')?.click()
    expect(opened()).toEqual(['actions', 'message'])
    sec('message')?.querySelector<HTMLButtonElement>('.a-sec-toggle')?.click()
    expect(opened()).toEqual(['actions'])
    sec('message')?.querySelector<HTMLButtonElement>('.a-sec-toggle')?.click()
    expect(document.querySelector('#a-detail iframe')).toBe(frame)
    // Only this: Before open, everything else folded.
    sec('before')?.querySelector<HTMLButtonElement>('.a-sec-alone')?.click()
    expect(opened()).toEqual(['before'])
    expect(sec('before')?.querySelector('.a-sec-body')?.hasAttribute('hidden')).toBe(false)
    // Remembered for the next alert, and for the next window.
    document.querySelector<HTMLElement>('.a-card[data-key="a2"]')?.click()
    expect(opened()).toEqual(['before'])
    expect(localStorage.getItem('alerts-section-message')).toBe('0')
    // A double-click on a header does the same, for the message.
    sec('message')?.querySelector<HTMLButtonElement>('.a-sec-toggle')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(opened()).toEqual(['message'])
    // Asking for an explanation opens its part.
    setSection('explain', false)
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-detail .a-detail-actions button')].find((b) => b.textContent?.includes('Explain'))?.click()
    expect(opened()).toEqual(['explain', 'message'])
    expect(sec('explain')?.textContent).toContain('Explaining')
  })

  it('groups the same alert, and shows alike kinds with the decision model\'s verdict', () => {
    receive(data([
      alert('a1', 'red', 'db1', { title: 'Disk 91% full on db1', signature: 't:db1|disk <n>% full on db1' }),
      alert('a2', 'red', 'db1', { title: 'Disk 95% full on db1', signature: 't:db1|disk <n>% full on db1', at: now - 30_000 }),
      alert('a3', 'amber', 'api', { title: 'Slow answers', signature: 't:api|slow answers' }),
    ]))
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('All'))?.click()
    const by = document.querySelector<HTMLSelectElement>('#a-selects select[aria-label="Group by"]')!
    by.value = 'same'
    by.dispatchEvent(new Event('change'))
    expect(groups()).toEqual(['Disk 95% full on db1 · db1', 'Slow answers · api'])
    document.querySelector<HTMLElement>('.a-card[data-key="a1"]')?.click()
    receive({ type: 'pastAlerts', key: 'a1', ok: true, data: { same: 3, similar: 1, more: false, list: [], kinds: [
      { signature: 't:db1|no space left on device', title: 'No space left on device', source: 'db1', severity: 'critical', count: 4, last: now - 3_600_000, by: 'meaning', score: 0.83, sameProblem: 0.92 },
      { signature: 't:db1|disk check slow', title: 'Disk check slow', source: 'db1', severity: 'warning', count: 1, last: now - 7_200_000, by: 'words', sameProblem: 0.1 },
    ] } })
    const kinds = document.querySelector('#a-detail .a-kinds')
    expect(kinds?.textContent).toContain('No space left on device')
    expect(kinds?.textContent).toContain('by meaning 0.83')
    expect(kinds?.querySelector('.a-same-problem.yes')?.textContent).toBe('same problem 0.92')
    expect(kinds?.querySelector('.a-same-problem.no')?.textContent).toBe('different 0.10')
  })

  it('shows who did what with an alert - colleagues and monitoring agents - with their comments', () => {
    const actions = [
      { action: 'dismiss', by: 'Ann Lee (alee)', byId: 'alee', at: Math.floor(now / 1000) - 60, comment: 'Known issue, fixed tonight.', agent: false },
      { action: 'acknowledge', by: "Bob Roe's agent (broe)", byId: 'broe', at: Math.floor(now / 1000) - 600, agent: true, comment: 'Information only.' },
      // Recorded before the agent was named after its owner.
      { action: 'snooze', by: 'Cy Doe (cdoe)', byId: 'cdoe', at: Math.floor(now / 1000) - 900, agent: true },
    ]
    receive(data([alert('a1', 'red', 'db1', { actions, agentNote: { action: 'keep', comment: 'A failure needs a person.', at: Math.floor(now / 1000) } })], { teamShared: true }))
    expect(document.querySelector('.a-card[data-key="a1"] .a-who')?.textContent).toBe('Dismissed · Ann Lee')
    // An agent's decision shows its owner's user id too.
    receive(data([alert('a2', 'red', 'db1', { actions: [actions[1]!] })], { teamShared: true }))
    expect(document.querySelector('.a-card[data-key="a2"] .a-who')?.textContent).toBe("Acknowledged · Bob Roe's agent (broe)")
    receive(data([alert('a1', 'red', 'db1', { actions, agentNote: { action: 'keep', comment: 'A failure needs a person.', at: Math.floor(now / 1000) } })], { teamShared: true }))
    const detail = document.querySelector('#a-detail')?.textContent ?? ''
    expect(detail).toContain('Dismissed by Ann Lee (alee)')
    expect(detail).toContain('“Known issue, fixed tonight.”')
    expect(detail).toContain("Acknowledged by Bob Roe's agent (broe)")
    expect(detail).toContain("Cy Doe's agent (cdoe)")
    expect(detail).toContain('Your agent kept it for a person')
    expect(detail).toContain('A failure needs a person.')
    // Without the team history, what is done here is said to stay here.
    receive(data([alert('a1', 'red', 'db1')], { teamShared: false }))
    expect(document.querySelector('#a-detail .a-actions')?.textContent).toContain('kept on this computer only')
  })

  it('has the monitoring agent check an alert again, answers a question about it, and shows what was recorded', () => {
    const feed = { name: 'ops', title: 'Ops alerts', index: 'ops-*', everySecs: 60, agent: { enabled: true } }
    receive(data([alert('a1', 'red', 'db1'), alert('a2', 'red', 'db1')], { feed }))
    const section = (): HTMLElement => document.querySelector('.a-sec-agent') as HTMLElement
    const press = (label: string): void => [...section().querySelectorAll('button')].find((b) => b.textContent === label)!.click()
    const input = section().querySelector('textarea') as HTMLTextAreaElement
    input.value = 'The job ran fine later. Why is it open?'
    input.dispatchEvent(new Event('input'))
    input.focus()
    // Another alert arriving draws the pane again: the question and the cursor stay.
    receive(data([alert('a1', 'red', 'db1'), alert('a2', 'red', 'db1')], { feed }))
    expect((document.activeElement as HTMLTextAreaElement).value).toBe('The job ran fine later. Why is it open?')
    press('Ask')
    expect(sent.at(-1)).toMatchObject({ cmd: 'agentReview', keys: ['a1'], mode: 'why', question: 'The job ran fine later. Why is it open?', thread: [] })
    receive({ type: 'agentReview', keys: ['a1'], mode: 'why', pending: true, facts: [`A later alert came at {{${now}}}: "ran fine".`] })
    expect(section().textContent).toContain('A later alert came at')
    expect(section().textContent).not.toContain('{{')
    receive({ type: 'agentReview', keys: ['a1'], mode: 'why', ok: true, text: 'The success came from **another source**.' })
    expect(section().querySelector('.a-ask-turn.agent b + div')?.textContent).toBe('The success came from another source.')
    press('Check again')
    expect(sent.at(-1)).toMatchObject({ cmd: 'agentReview', keys: ['a1'], mode: 'check' })
    receive(data([alert('a1', 'red', 'db1', { dismissed: true, agentNote: { action: 'dismiss', comment: 'It ran at 10:05.', at: Math.floor(now / 1000) } })], { feed }))
    receive({ type: 'agentReview', keys: ['a1'], mode: 'check', ok: true, changed: 1 })
    expect(section().textContent).toContain('Checked again: dismissed it. It ran at 10:05.')
    receive({ type: 'agentReview', keys: ['a1'], mode: 'check', ok: false, error: 'The model could not be reached.' })
    expect(section().textContent).toContain('The model could not be reached.')
    // Nothing to ask where no agent works.
    receive(data([alert('a9', 'red', 'db1')]))
    expect(section()).toBeNull()
  })

  it('searches the feed\'s index with filters on the alert and on what was done with it, and opens what it found', () => {
    document.querySelector<HTMLButtonElement>('#a-actions [aria-label^="Search the alerts"]')?.click()
    const find = document.querySelector('#a-find')!
    const input = (label: string): HTMLInputElement => find.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
    input('Words').value = 'disk'
    input('Words').dispatchEvent(new Event('input'))
    input('Source').value = 'db1, db2'
    input('Source').dispatchEvent(new Event('input'))
    input('Dismissed').click()
    input('Who').value = 'alee'
    input('Who').dispatchEvent(new Event('input'))
    input('Comment').value = 'known'
    input('Comment').dispatchEvent(new Event('input'))
    const by = find.querySelector<HTMLSelectElement>('[aria-label="Done by"]')!
    by.value = 'people'
    by.dispatchEvent(new Event('change'))
    ;[...find.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Search')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'search', filters: { words: 'disk', sources: ['db1', 'db2'], action: { actions: ['dismiss'], who: 'alee', comment: 'known', agent: false } } })
    receive({
      type: 'searchResults',
      ok: true,
      data: {
        total: 2,
        alerts: [
          { id: 'old', key: 'k-old', local: false, at: now - 90 * 86_400_000, severity: 'critical', title: 'Disk full long ago', source: 'db1', html: '<p>Disk <b>was</b> full</p>', actions: [{ action: 'dismiss', by: 'Ann Lee (alee)', at: 1, comment: 'known' }] },
          { id: 'a3', key: 'a3', local: true, at: now, severity: 'warning', title: 'a3 title', source: 'db1', html: '', actions: [] },
        ],
      },
    })
    const rows = [...document.querySelectorAll<HTMLButtonElement>('#a-find .a-find-hit')]
    expect(rows.map((r) => r.querySelector('.a-find-title')?.textContent)).toEqual(['Disk full long ago', 'a3 title'])
    // One not kept here shows its message as text, never as HTML.
    rows[0]!.click()
    expect(document.querySelector('#a-find .a-find-text')?.textContent).toBe('Disk was full')
    expect(document.querySelector('#a-find .a-find-text b')).toBeNull()
    // One kept here opens it, whatever tab it is on.
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-find .a-find-hit')][1]!.click()
    expect(document.querySelector('#a-find')).toBeNull()
    expect(document.querySelector('#a-detail h2')?.textContent).toBe('a3 title')
  })

  it('opens its chats in the codebase the feed\'s settings name, without asking', () => {
    receive(data([alert('a1', 'red', 'db1')], { feed: { name: 'ops', title: 'Ops alerts', index: 'ops-*', everySecs: 60, codebase: 'p2' }, codebases: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }] }))
    expect(document.querySelector('#a-detail select[aria-label="Codebase for the chat"]')).toBeNull()
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-detail button')].find((b) => b.textContent?.includes('Ask the agent'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'chat', key: 'a1', codebase: 'p2' })
  })

  it('filters by words, by name:value, by severity and by source', () => {
    const search = document.querySelector<HTMLInputElement>('#a-search')!
    search.value = 'api.local'
    search.dispatchEvent(new Event('input'))
    expect(cards()).toEqual(['a2'])
    search.value = 'source:db1'
    search.dispatchEvent(new Event('input'))
    expect(cards()).toEqual(['a1'])
    search.value = '-source:db1'
    search.dispatchEvent(new Event('input'))
    expect(cards().sort()).toEqual(['a2', 'a4'])
    search.value = ''
    search.dispatchEvent(new Event('input'))
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-levels .chip')].find((c) => c.classList.contains('lv-amber'))?.click()
    expect(cards()).toEqual(['a2'])
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-selects .a-link')].find((b) => b.textContent === 'Clear filters')?.click()
    const source = document.querySelector<HTMLSelectElement>('#a-selects select[aria-label="Source"]')!
    source.value = 'db1'
    source.dispatchEvent(new Event('change'))
    expect(cards()).toEqual(['a1'])
  })

  it('shows acknowledged alerts on their own tab, and groups by severity when asked', () => {
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('Acknowledged'))?.click()
    expect(cards()).toEqual(['a3'])
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('All'))?.click()
    const by = document.querySelector<HTMLSelectElement>('#a-selects select[aria-label="Group by"]')!
    by.value = 'severity'
    by.dispatchEvent(new Event('change'))
    expect(groups()).toEqual(['Critical', 'Warning', 'Unknown'])
  })

  it('opens only one source when Fire Code says so', () => {
    receive({ type: 'filterSource', source: 'api' })
    expect(cards()).toEqual(['a2'])
  })

  it('acknowledges, snoozes and dismisses the chosen alert', () => {
    document.querySelector<HTMLElement>('.a-card[data-key="a2"]')?.click()
    const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('#a-detail button')].find((b) => b.textContent?.includes(label))
    expect(document.querySelector('.a-format')?.textContent).toBe('Plain text')
    button('Acknowledge')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'ack', keys: ['a2'] })
    // Dismissing asks for an optional reason; the team sees it with the name.
    button('Dismiss')?.click()
    const reason = document.querySelector<HTMLTextAreaElement>('.a-reason textarea')!
    reason.value = 'Known: the nightly job restarts it.'
    ;[...document.querySelectorAll<HTMLButtonElement>('.a-reason button')].find((b) => b.textContent === 'Dismiss')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'dismiss', keys: ['a2'], comment: 'Known: the nightly job restarts it.' })
    expect(document.querySelector('.a-reason')).toBeNull()
    button('Dismiss')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.a-reason button')].find((b) => b.textContent === 'Dismiss')?.click()
    expect(sent.at(-1)).toEqual({ cmd: 'dismiss', keys: ['a2'] })
    button('Snooze')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('1 hour'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'snooze', keys: ['a2'], minutes: 60 })
  })

  it('explains an alert with its skill, and says no skill is associated when there is none', () => {
    document.querySelector<HTMLElement>('.a-card[data-key="a1"]')?.click()
    expect(document.querySelector('#a-detail')?.textContent).toContain('alert-db')
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-detail button')].find((b) => b.textContent?.includes('Explain'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'explain', key: 'a1' })
    receive({ type: 'explanation', key: 'a1', ok: true, text: '**Disk** is full.' })
    expect(document.querySelector('#a-detail b')).not.toBeNull()
    document.querySelector<HTMLElement>('.a-card[data-key="a2"]')?.click()
    expect(document.querySelector('#a-detail')?.textContent).toContain('No skill is associated with this alert')
  })

  it('creates a skill for an alert with none, from its right-click menu, with the agent', () => {
    document.querySelector('.a-card[data-key="a2"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    const create = [...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('Create a skill for alerts like this with the agent'))
    expect(create).toBeDefined()
    create?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'createSkill', key: 'a2' })
    // One whose skill exists offers no such item.
    document.querySelector('.a-card[data-key="a1"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    expect([...document.querySelectorAll('.menu button')].some((b) => b.textContent?.includes('Create a skill'))).toBe(false)
  })

  it('shows the alerts as compact tiles, picks several by clicking once one is picked, and acts on them together', () => {
    ;[...document.querySelectorAll<HTMLButtonElement>('.a-layout button')].find((b) => b.title.includes('tiles'))?.click()
    expect(document.querySelector('#a-app')?.classList.contains('layout-tiles')).toBe(true)
    expect(localStorage.getItem('alerts-layout')).toBe('tiles')
    const tiles = (): string[] => [...document.querySelectorAll<HTMLElement>('.a-tile')].map((t) => t.dataset['key'] ?? '')
    expect(tiles().sort()).toEqual(['a1', 'a2', 'a4'])
    expect(document.querySelector('.a-tile[data-key="a1"]')?.textContent).toContain('a1 title')
    // A plain click opens the alert in a panel over the grid, with a close button (Esc too, in the window).
    document.querySelector<HTMLElement>('.a-tile[data-key="a2"]')?.click()
    expect(document.querySelector('#a-app')?.classList.contains('drawer-open')).toBe(true)
    document.querySelector<HTMLButtonElement>('.a-drawer-close')?.click()
    expect(document.querySelector('#a-app')?.classList.contains('drawer-open')).toBe(false)
    // The box picks one; then plain clicks pick more instead of opening.
    document.querySelector<HTMLInputElement>('.a-tile[data-key="a1"] .a-pick')?.click()
    document.querySelector<HTMLElement>('.a-tile[data-key="a4"]')?.click()
    expect(document.querySelectorAll('.a-tile.picked').length).toBe(2)
    expect(document.querySelector('#a-app')?.classList.contains('drawer-open')).toBe(false)
    const bulk = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('#a-bulk button')].find((b) => b.textContent?.includes(label))
    expect(document.querySelector('#a-bulk')?.textContent).toContain('2 selected')
    bulk('Snooze')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('1 hour'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'snooze', minutes: 60 })
    expect(new Set(sent.at(-1)?.keys)).toEqual(new Set(['a1', 'a4']))
  })

  it('hides several, lists them under Hidden, and makes them visible again', () => {
    document.querySelector<HTMLInputElement>('.a-card[data-key="a2"] .a-pick')?.click()
    document.querySelector<HTMLInputElement>('.a-card[data-key="a4"] .a-pick')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-bulk button')].find((b) => b.textContent?.includes('Hide'))?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'hide' })
    expect(new Set(sent.at(-1)?.keys)).toEqual(new Set(['a2', 'a4']))
    expect(document.querySelector('#g-notice')?.textContent).toContain('under Hidden')
    // Fire Code sends the alerts back hidden: out of Open and All, and a Hidden tab appears.
    receive(data([alert('a1', 'red', 'db1'), alert('a2', 'amber', 'api', { hidden: true, state: 'hidden' }), alert('a4', 'blue', '', { hidden: true, state: 'hidden' })]))
    expect(cards()).toEqual(['a1'])
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('All'))?.click()
    expect(cards()).toEqual(['a1'])
    const hiddenTab = [...document.querySelectorAll<HTMLButtonElement>('#a-states button')].find((b) => b.textContent?.startsWith('Hidden'))
    expect(hiddenTab?.textContent).toContain('2')
    hiddenTab?.click()
    expect(cards().sort()).toEqual(['a2', 'a4'])
    document.querySelector('.a-card[data-key="a2"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent === 'Make visible')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'unhide', keys: ['a2'] })
    // Several at once from the bar.
    document.querySelector<HTMLInputElement>('.a-card[data-key="a2"] .a-pick')?.click()
    document.querySelector<HTMLInputElement>('.a-card[data-key="a4"] .a-pick')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('#a-bulk button')].find((b) => b.textContent?.includes('Make visible'))?.click()
    expect(new Set(sent.at(-1)?.keys)).toEqual(new Set(['a2', 'a4']))
    expect(sent.at(-1)).toMatchObject({ cmd: 'unhide' })
  })
})

describe('the alert window fills the window, and its list can be resized', () => {
  // Reported: the alert's message used half the height, and so did the tile drawer. The bulk bar above the body is
  // usually hidden, and a hidden item takes no grid row - so the body landed in a row sized to its content.
  it('puts the body in the last row, the one that fills the window, whether the bulk bar shows or not', () => {
    const css = fs.readFileSync(path.join(ui, 'alerts.css'), 'utf8')
    expect(css).toMatch(/\.a-app\s*\{[^}]*grid-template-rows:\s*auto auto auto auto minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.a-app > \.a-body\s*\{\s*grid-row:\s*5;/)
    // The rows before it: header, banner, toolbar and the bulk bar - so the body is always the fifth child.
    const children = [...document.querySelector('#a-app')!.children].map((c) => c.className.split(' ')[0])
    expect(children.indexOf('a-body')).toBe(4)
    // The drawer and the message frame take the body's height.
    expect(css).toMatch(/\.layout-tiles \.a-detail\s*\{[^}]*top:\s*0;[^}]*bottom:\s*0;/)
    expect(css).toMatch(/\.a-frame-wrap\s*\{[^}]*flex:\s*1;/)
  })

  // Reported: "the vertical separator should be adjustable, it seems to be fixed now".
  it('moves the divider by dragging and with the arrow keys, remembers it, and a double-click puts it back', () => {
    const body = document.querySelector<HTMLElement>('.a-body')!
    Object.defineProperty(body, 'clientWidth', { configurable: true, value: 1200 })
    const split = document.querySelector<HTMLElement>('#a-split')!
    expect(split.getAttribute('role')).toBe('separator')
    split.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 380 }))
    expect(document.body.classList.contains('a-resizing')).toBe(true)
    split.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 500 }))
    expect(body.style.getPropertyValue('--a-list-w')).toBe('500px')
    split.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 520 }))
    expect(body.style.getPropertyValue('--a-list-w')).toBe('520px')
    expect(localStorage.getItem('alerts-list-width')).toBe('520')
    expect(document.body.classList.contains('a-resizing')).toBe(false)
    // Never so wide the alert has no room, never so narrow the list is gone.
    split.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 520 }))
    split.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 5000 }))
    expect(body.style.getPropertyValue('--a-list-w')).toBe('880px')
    split.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 520 }))
    split.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 10 }))
    expect(body.style.getPropertyValue('--a-list-w')).toBe('220px')
    split.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(body.style.getPropertyValue('--a-list-w')).toBe('')
    expect(localStorage.getItem('alerts-list-width')).toBeNull()
    // The list uses the divider's width.
    const css = fs.readFileSync(path.join(ui, 'alerts.css'), 'utf8')
    expect(css).toMatch(/grid-template-columns:\s*var\(--a-list-w, minmax\(300px, 38%\)\) 7px minmax\(0, 1fr\)/)
    expect(css).toMatch(/\.layout-tiles \.a-split \{ display: none; \}/)
  })

  // Asked for: select all and select none for alerts.
  it('selects every shown alert and none, from beside the count before anything is picked', () => {
    const button = (): HTMLButtonElement | undefined => document.querySelector<HTMLButtonElement>('#a-select-all button') ?? undefined
    expect(button()?.textContent).toBe('Select all')
    button()!.click()
    const picked = (): string[] => [...document.querySelectorAll<HTMLInputElement>('.a-pick')].filter((box) => box.checked).map((box) => box.closest<HTMLElement>('[data-key]')?.dataset['key'] ?? '')
    expect(picked().length).toBe(cards().length)
    expect(document.querySelector<HTMLElement>('#a-bulk')?.hidden).toBe(false)
    expect(document.querySelector('#a-bulk')?.textContent).toContain(`${cards().length} selected`)
    // The same choice in the bar, worded the same.
    expect([...document.querySelectorAll('#a-bulk .a-link')].map((b) => b.textContent)).toEqual(['Select all', 'Select none'])
    expect(button()?.textContent).toBe('Select none')
    button()!.click()
    expect(picked()).toEqual([])
    expect(document.querySelector<HTMLElement>('#a-bulk')?.hidden).toBe(true)
  })
})
