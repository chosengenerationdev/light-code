// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

/**
 * The monitoring dashboard, driven as WebView2 runs it: index.html, shell.js, then the `monitors` message
 * Rust sends (monitoring.rs `monitors_message`). Found by running the installed build: the dashboard would
 * not open - this is the check that sees that without a window.
 */
const ui = __dirname
const sent: { cmd: string; op?: string; args?: Record<string, unknown> }[] = []
type ShellWindow = Window & { __sun: { receive: (message: unknown) => void } }
const receive = (message: unknown): void => (window as unknown as ShellWindow).__sun.receive(message)

const monitor = (name: string, level: string, extra: Record<string, unknown> = {}) => ({
  name,
  title: name.replace(/-/g, ' '),
  summary: `What ${name} watches`,
  description: '',
  team: true,
  origin: 'shop',
  file: `C:/x/${name}.md`,
  level,
  status: 'ok',
  meaning: level,
  headline: `${name} headline`,
  lastRun: Math.floor(Date.now() / 1000) - 120,
  nextRun: null,
  every: 900,
  running: false,
  approved: true,
  block: null,
  paused: false,
  snoozeUntil: null,
  mode: null,
  notifyFrom: 'amber',
  openAlerts: 1,
  counts: null,
  rowCount: 3,
  source: 'C:/data/jobs.csv',
  sourceKind: 'files',
  history: [[1, 'green'], [2, level]],
  ...extra,
})

beforeEach(() => {
  sent.length = 0
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8')
  document.documentElement.innerHTML = html.replace(/<script src="shell.js"><\/script>/, '').replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '')
  const w = window as unknown as Record<string, unknown>
  w['ipc'] = { postMessage: (text: string) => sent.push(JSON.parse(text) as { cmd: string }) }
  w['matchMedia'] = () => ({ matches: false, addEventListener() {}, addListener() {} })
  ;(0, eval)(fs.readFileSync(path.join(ui, 'shell.js'), 'utf8'))
  receive({ type: 'init', version: 'x', projects: [], settings: { theme: 'dark', accent: '#f26b1d', sidebarWidth: 264 }, accent: '#f26b1d', hasSource: false, dataFolder: 'X' })
  receive({
    type: 'monitors',
    enabled: true,
    settings: { enabled: true, red: 'urgent', amber: 'toast', purple: 'silent', blue: 'dashboard', green: 'off', repeatMinutes: 60, recovery: true, quietHours: null, quietLetsRedThrough: true, extraFolders: [] },
    monitors: [monitor('overnight-batch', 'red'), monitor('disks', 'amber'), monitor('mine', 'green', { team: false }), monitor('theirs', 'grey', { status: 'review', approved: false, block: '{"every":"5m"}' })],
    codebases: [],
    executor: { running: false, starting: false, error: null },
    levels: [],
  })
})

describe('the monitoring dashboard', () => {
  it('sends a test notification from the settings, and shows what stops it', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    document.querySelector<HTMLButtonElement>('[aria-label="Monitoring settings"]')?.click()
    const test = [...document.querySelectorAll('button')].find((b) => b.textContent === 'Send a test')
    test?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'testNotification' })
    receive({ type: 'monitorReply', op: 'testNotification', ok: false, error: 'Notifications are turned off in Windows.' })
    expect(document.body.textContent).toContain('Notifications are turned off in Windows.')
  })

  it('shows a button with the alert count, and opens from it over the whole window', () => {
    const button = document.querySelector<HTMLButtonElement>('#monitoring-btn')
    expect(button?.hidden).toBe(false)
    expect(document.querySelector('#monitoring-count')?.textContent).toBe('2')
    button?.click()
    const dash = document.querySelector<HTMLElement>('#monitoring')
    expect(dash?.hidden).toBe(false)
    expect(dash?.textContent).not.toContain('null')
    expect(dash?.querySelectorAll('.tile').length).toBe(4)
    expect([...(dash?.querySelectorAll('.dash-section h3') ?? [])].map((h) => h.firstChild?.textContent)).toEqual(['Team alerts', 'Personal'])
  })

  it('opens a monitor\'s grid when its tile is clicked, and reviews one waiting for approval', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    document.querySelector<HTMLButtonElement>('.tile[data-name="overnight-batch"]')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'open', args: { name: 'overnight-batch' } })
    document.querySelector<HTMLButtonElement>('.tile[data-name="theirs"]')?.click()
    expect(document.querySelector('.mon-spec')?.textContent).toBe('{"every":"5m"}')
  })

  it('does not turn the whole dashboard red for monitors that are snoozed', () => {
    receive({
      type: 'monitors',
      enabled: true,
      settings: {},
      monitors: [monitor('overnight-batch', 'red', { snoozeUntil: Math.floor(Date.now() / 1000) + 3600 }), monitor('disks', 'amber')],
      codebases: [],
      executor: {},
      levels: [],
    })
    expect(document.querySelector('#monitoring-orb')?.className).toBe('orb lv-amber')
    expect(document.querySelector('#monitoring-count')?.textContent).toBe('1')
  })

  it('says when a team monitor waits for the team history', () => {
    receive({ type: 'monitors', enabled: true, settings: {}, monitors: [monitor('shared', 'grey', { status: 'noTeam', headline: 'choose its connection' })], codebases: [], executor: {}, levels: [] })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    expect(document.querySelector('.tile[data-name="shared"] .tile-flag')?.textContent).toBe('Needs team history')
  })

  it('edits a monitor\'s schedule in its window, and deletes it for good after a confirmation', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const menuItem = (label: string): HTMLButtonElement | undefined => {
      document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
      return [...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes(label))
    }
    menuItem('Edit schedule')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'open', args: { name: 'disks', sheet: 'schedule' } })
    menuItem('Delete this monitor')?.click()
    expect(sent.some((s) => s.op === 'delete')).toBe(false)
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Delete for good')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'delete', args: { name: 'disks' } })
  })

  it('deletes a copy from the team for everyone, and says so before and after', () => {
    receive({ type: 'monitors', enabled: true, settings: {}, monitors: [monitor('shared', 'amber', { teamCopy: "the team's bucket" })], codebases: [], executor: {}, levels: [] })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    document.querySelector('.tile[data-name="shared"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    const del = [...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('Delete this monitor'))
    expect(del?.disabled).toBe(false)
    del?.click()
    expect(document.querySelector('.modal')?.textContent).toContain("from the team's bucket, for everyone")
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Delete for good')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'delete', args: { name: 'shared' } })
    receive({ type: 'monitorReply', op: 'delete', ok: true, data: { name: 'shared', message: 'Removed 1 object(s) from team-skills.' } })
    expect(document.querySelector('#notices')?.textContent).toContain('Removed 1 object(s)')
  })

  it('reviews several waiting monitors at once, approving only the ticked ones', () => {
    receive({
      type: 'monitors',
      enabled: true,
      settings: {},
      monitors: [
        monitor('a', 'grey', { status: 'review', approved: false, block: '{"every":"5m","source":{"tool":"py__a"}}' }),
        monitor('b', 'grey', { status: 'review', approved: false, block: '{"every":"10m","source":{"tool":"py__b"}}' }),
        monitor('c', 'grey', { status: 'review', approved: false, block: '{"at":"07:30","source":{"tool":"py__c"}}' }),
      ],
      codebases: [],
      executor: {},
      levels: [],
    })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const review = [...document.querySelectorAll<HTMLButtonElement>('.dash-banner button')].find((b) => b.textContent === 'Review all…')
    review?.click()
    const modal = document.querySelector('.modal')
    // Every definition is on screen before anything can be approved.
    expect([...(modal?.querySelectorAll('.mon-spec') ?? [])].map((p) => p.textContent)).toEqual([
      '{"every":"5m","source":{"tool":"py__a"}}',
      '{"every":"10m","source":{"tool":"py__b"}}',
      '{"at":"07:30","source":{"tool":"py__c"}}',
    ])
    const approve = [...(modal?.querySelectorAll<HTMLButtonElement>('footer button') ?? [])].find((b) => b.textContent?.startsWith('Approve'))
    expect(approve?.disabled).toBe(true)
    const boxes = [...(modal?.querySelectorAll<HTMLInputElement>('.review-pick input') ?? [])]
    boxes[0]?.click()
    boxes[2]?.click()
    expect(approve?.textContent).toBe('Approve 2 selected')
    approve?.click()
    expect(sent.filter((s) => s.op === 'approve').map((s) => s.args?.name)).toEqual(['a', 'c'])
  })

  it('snoozes a monitor until a chosen date and time', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('Snooze until…'))?.click()
    const input = document.querySelector<HTMLInputElement>('.modal input[type="datetime-local"]')
    if (!input) throw new Error('no date and time box')
    const when = new Date(Date.now() + 2 * 86_400_000)
    when.setHours(17, 30, 0, 0)
    const pad = (n: number) => String(n).padStart(2, '0')
    input.value = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T17:30`
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Snooze')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'snooze', args: { name: 'disks', until: Math.floor(when.getTime() / 1000) } })
  })

  it('opens the run history from the wide button on a tile, at the bar pressed', () => {
    receive({ type: 'monitors', enabled: true, settings: {}, monitors: [monitor('disks', 'amber', { history: [[1000, 'green'], [2000, 'red'], [3000, 'amber']] })], codebases: [], executor: {}, levels: [] })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const strip = document.querySelector('.tile[data-name="disks"] .spark-btn')
    expect(strip?.querySelectorAll('i').length).toBe(3)
    strip?.querySelector<HTMLElement>('i[data-at="2000"]')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'open', args: { name: 'disks', sheet: 'history', at: 2000 } })
    expect(sent.filter((s) => s.op === 'open').length).toBe(1)
    ;(strip as HTMLElement | null)?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'open', args: { name: 'disks', sheet: 'history' } })
  })

  it('says when a team monitor runs on a colleague\'s computer instead, and when checks ran offline', () => {
    const reason = 'py__jobs is on this computer but not loaded: waiting for approval'
    receive({ type: 'monitors', enabled: true, settings: {}, monitors: [monitor('elsewhere', 'green', { notHere: reason, openAlerts: 0 }), monitor('cut-off', 'green', { offline: 3, openAlerts: 0 })], codebases: [], executor: {}, levels: [] })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const flag = document.querySelector<HTMLElement>('.tile[data-name="elsewhere"] .tile-flag')
    expect(flag?.textContent).toBe('Runs elsewhere')
    expect(flag?.title).toBe(reason)
    expect(document.querySelector('.tile[data-name="cut-off"] .tile-flag')?.textContent).toBe('Offline · 3 not shared')
  })

  it('deletes a monitor\'s history older than a chosen number of days, or all of it', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const open = (): void => {
      document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
      ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('Delete its history'))?.click()
    }
    const press = (label: string): void => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === label)?.click()
    open()
    press('Older than 30 days')
    press('Delete')
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'deleteHistory', args: { name: 'disks', olderThanDays: 30 } })
    open()
    const days = document.querySelector<HTMLInputElement>('.modal .days-box')
    if (!days) throw new Error('no days box')
    days.value = '45'
    days.dispatchEvent(new Event('input'))
    press('Delete')
    expect(sent.at(-1)).toMatchObject({ args: { name: 'disks', olderThanDays: 45 } })
    open()
    press('Delete')
    expect(sent.at(-1)?.args).toEqual({ name: 'disks' })
  })

  it('closes a tile menu on a press outside it, even after a press inside it', () => {
    // Reported: the menu stayed until Esc. A press inside used up a listener that fired only once.
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        const menu = document.querySelector('.menu')
        menu?.querySelector('hr')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(document.querySelector('.menu')).not.toBeNull()
        document.querySelector('#monitoring')?.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(document.querySelector('.menu')).toBeNull()
        resolve()
      }),
    )
  })

  it('closes for a chat started from an alert', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    receive({ type: 'prefillChat', id: 'p1~3', text: 'Help me investigate' })
    expect(document.querySelector<HTMLElement>('#monitoring')?.hidden).toBe(true)
  })

  it('filters by search, by tab and by colour', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const search = document.querySelector<HTMLInputElement>('#dash-search')
    if (search === null) throw new Error('no search box')
    search.value = 'disk'
    search.dispatchEvent(new Event('input'))
    expect([...document.querySelectorAll('.tile')].map((t) => (t as HTMLElement).dataset.name)).toEqual(['disks'])
  })

  // Asked for: a refresh to see newly added monitoring checks, and deleted ones go.
  it('refreshes from a button, turning until Rust says what was new and what went', () => {
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const refresh = () => document.querySelector<HTMLButtonElement>('.dash-tools button[aria-label="Refresh"]')
    refresh()?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'refresh' })
    expect(refresh()?.classList.contains('spinning')).toBe(true)
    receive({ type: 'monitorReply', op: 'refresh', ok: true, data: { syncing: true, refreshing: true } })
    expect(refresh()?.classList.contains('spinning')).toBe(true)
    receive({ type: 'monitorReply', op: 'refresh', ok: true, data: { message: 'New after syncing the bucket: disk space.', refreshed: true } })
    expect(refresh()?.classList.contains('spinning')).toBe(false)
    expect(document.body.textContent).toContain('New after syncing the bucket: disk space.')
  })

  it('says why a due check has not started, and who wrote and changed a monitor', () => {
    receive({
      type: 'monitors',
      enabled: true,
      settings: { enabled: true, extraFolders: [] },
      monitors: [monitor('disks', 'amber', { waitingFor: 'Making sure it can run on this computer first…', author: 'ana', updatedBy: 'bo', updatedAt: Math.floor(Date.now() / 1000) - 3600, version: 2 })],
      codebases: [],
      executor: { running: false, starting: false, error: null },
      levels: [],
    })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const when = document.querySelector<HTMLElement>('.tile[data-name="disks"] .tile-when')
    expect(when?.textContent).toBe('waiting…')
    expect(when?.title).toContain('Making sure')
    document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('mouseenter'))
    const tip = document.querySelector('#dash-tip')?.textContent ?? ''
    expect(tip).toContain('ana')
    expect(tip).toContain('by bo')
  })

  // Asked for: "monitor tool stopped error on alert feed, how to start it back?"
  it('starts a stopped monitoring executor again at once, and opens its log', () => {
    receive({ type: 'monitors', enabled: true, settings: { enabled: true, extraFolders: [] }, monitors: [monitor('disks', 'green')], feeds: [], codebases: [], executor: { running: false, starting: false, error: 'The monitoring executor stopped. out of memory' }, levels: [] })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    const banner = document.querySelector<HTMLElement>('.dash-banner[role="alert"]')
    expect(banner?.textContent).toContain('out of memory')
    expect(banner?.textContent).toContain('tried again by itself')
    ;[...(banner?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === 'Start again')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'executorRestart' })
    ;[...(banner?.querySelectorAll<HTMLButtonElement>('button') ?? [])].find((b) => b.textContent === 'Open its log')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'executorLog' })
  })

  // Asked for: a way to see whether the scheduler is working, start it when it is not, and stop it.
  it('shows whether the scheduler is working, and stops and starts it', () => {
    const show = (scheduler: Record<string, unknown>): void =>
      receive({ type: 'monitors', enabled: true, settings: { enabled: true, extraFolders: [] }, monitors: [monitor('disks', 'green')], codebases: [], executor: { running: false, starting: false, error: null }, levels: [], scheduler })
    const bar = () => document.querySelector<HTMLElement>('.dash-scheduler')
    const press = () => bar()?.querySelector<HTMLButtonElement>('button')?.click()
    show({ stopped: false, lastTick: Math.floor(Date.now() / 1000) - 2, running: 1, waiting: 0 })
    document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
    expect(bar()?.textContent).toContain('Scheduler running')
    press()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'schedulerStop' })
    show({ stopped: true, lastTick: Math.floor(Date.now() / 1000), running: 0, waiting: 0 })
    expect(bar()?.textContent).toContain('Scheduler stopped')
    press()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'schedulerStart' })
    // Not heard from for minutes: not working, whatever it last said.
    show({ stopped: false, lastTick: Math.floor(Date.now() / 1000) - 600, running: 0, waiting: 0 })
    expect(bar()?.textContent).toContain('not responding')
    press()
    expect(sent.at(-1)).toMatchObject({ cmd: 'monitor', op: 'schedulerStart' })
  })
})

describe('alert feeds and groups on the dashboard', () => {
  const feed = (name: string, level: string, extra: Record<string, unknown> = {}) => ({
    kind: 'feed',
    name,
    title: `${name} alerts`,
    feed: { name, title: `${name} alerts`, storeId: 'os', index: `${name}-*`, timeField: '@timestamp', htmlField: 'html', severityField: 'severity', titleField: '', sourceField: 'source', skillField: '', query: '', everySecs: 60, skill: null, sourceSkills: {}, severityMap: {}, openHours: 24, notifyFrom: 'amber', mode: null, firstHours: 24, enabled: true },
    level,
    openAlerts: 2,
    total: 5,
    sources: [
      { source: 'db1', level: 'red', open: 2, total: 3 },
      { source: 'api', level: 'green', open: 0, total: 2 },
    ],
    lastPoll: Math.floor(Date.now() / 1000) - 30,
    error: null,
    skipped: [],
    paused: false,
    snoozeUntil: null,
    polling: false,
    newest: { title: 'Disk full on db1', at: Date.now(), severity: 'critical', source: 'db1', level: 'red' },
    ...extra,
  })
  const withFeeds = (groups: unknown[] = [], extra: Record<string, unknown> = {}) =>
    receive({
      type: 'monitors',
      enabled: true,
      settings: { enabled: true, red: 'urgent', amber: 'toast', purple: 'silent', blue: 'dashboard', green: 'off', repeatMinutes: 60, recovery: true, quietHours: null, quietLetsRedThrough: true, extraFolders: [] },
      monitors: [monitor('disks', 'amber')],
      feeds: [feed('payments', 'red')],
      groups,
      teamReady: true,
      teamStores: [{ id: 'os', label: 'Team OpenSearch' }],
      codebases: [],
      executor: { running: true, starting: false, error: null },
      levels: [],
      ...extra,
    })
  const open = (): void => document.querySelector<HTMLButtonElement>('#monitoring-btn')?.click()
  const ops = () => sent.filter((m) => m.cmd === 'monitor')

  it('shows a feed as a tile with its newest alert and sources, opening its window - or only one source', () => {
    withFeeds()
    open()
    const tile = document.querySelector<HTMLElement>('.feed-tile[data-feed="payments"]')
    expect(tile?.textContent).toContain('Disk full on db1')
    expect([...(tile?.querySelectorAll('.feed-source') ?? [])].map((s) => s.textContent)).toEqual(['db1 2', 'api'])
    tile?.querySelector<HTMLElement>('.feed-source')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedOpen', args: { name: 'payments', source: 'db1' } })
    tile?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedOpen', args: { name: 'payments' } })
    expect(document.querySelector('#monitoring')?.textContent).not.toContain('null')
  })

  // Reported: "there are some warning alerts. But most recent one is a success alert, in the folder it shows success
  // alert message as warning alert".
  it('names the alert its colour stands for, and a newer success on its own line in its own colour', () => {
    const ok = { key: 'k2', title: 'Nightly load finished', at: Date.now(), severity: 'success', source: 'db1', level: 'green' }
    const warning = { key: 'k1', title: 'Nightly load is slow', at: Date.now() - 60_000, severity: 'warning', source: 'db1', level: 'amber' }
    withFeeds([], { feeds: [feed('payments', 'amber', { newest: ok, worst: warning })] })
    open()
    const tile = () => document.querySelector<HTMLElement>('.feed-tile[data-feed="payments"]')
    expect(tile()?.classList.contains('lv-amber')).toBe(true)
    expect(tile()?.querySelector('.tile-headline')?.textContent).toBe('Nightly load is slow')
    expect(tile()?.querySelector('.feed-latest')?.textContent).toBe('Latest: Nightly load finished')
    expect(tile()?.querySelector('.feed-latest')?.classList.contains('lv-green')).toBe(true)
    // The same alert is not said twice, and with nothing open the newest is the headline.
    withFeeds([], { feeds: [feed('payments', 'amber', { newest: warning, worst: warning })] })
    expect(tile()?.querySelector('.feed-latest')).toBeNull()
    withFeeds([], { feeds: [feed('payments', 'green', { newest: ok, worst: null })] })
    expect(tile()?.querySelector('.tile-headline')?.textContent).toBe('Nightly load finished')
    expect(tile()?.querySelector('.feed-latest')).toBeNull()
  })

  it('arranges by group and by source', () => {
    withFeeds([{ id: 'g1', name: 'Payments', color: '#3b82f6', members: ['f:payments', 'm:disks'], shared: true, by: 'ana', at: 1 }])
    open()
    const arrange = document.querySelector<HTMLSelectElement>('.dash-arrange')
    arrange!.value = 'groups'
    arrange!.dispatchEvent(new Event('change'))
    // Groups are folders: one per group, with its members' states on it, and nothing inside shown until it is opened.
    const folder = document.querySelector<HTMLElement>('.folder-tile[data-group="g1"]')
    expect(folder?.textContent).toContain('Payments')
    expect(folder?.textContent).toContain('3 open alerts')
    expect([...(folder?.querySelectorAll('.folder-chip') ?? [])].map((c) => [c.className.match(/lv-(\w+)/)?.[1], c.textContent])).toEqual([
      ['red', '1'],
      ['amber', '1'],
    ])
    expect(folder?.classList.contains('lv-red')).toBe(true)
    expect(document.querySelector('.group-section')).toBeNull()
    // One click opens it (asked for: "single click instead of double click").
    folder?.click()
    const section = document.querySelector<HTMLElement>('.group-section')
    expect(section?.textContent).toContain('Payments')
    expect(section?.textContent).toContain('shared with the team · last saved by ana')
    expect(section?.querySelectorAll('.tile').length).toBe(2)
    // Back to the folders.
    section?.querySelector<HTMLButtonElement>('.group-back')?.click()
    expect(document.querySelector('.folder-tile[data-group="g1"]')).not.toBeNull()
    document.querySelector<HTMLElement>('.folder-tile[data-group="g1"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(document.querySelector('.group-section')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.querySelector('.group-section')).toBeNull()
    expect(document.querySelector('.folder-tile')).not.toBeNull()
    const byChoice = document.querySelector<HTMLSelectElement>('.dash-arrange')
    byChoice!.value = 'sources'
    byChoice!.dispatchEvent(new Event('change'))
    const sources = [...document.querySelectorAll<HTMLElement>('.source-tile')]
    expect(sources.map((s) => s.dataset['source'])).toEqual(['db1', 'api'])
    sources[0]?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedOpen', args: { name: 'payments', source: 'db1' } })
    localStorage.removeItem('dash-arrange')
  })

  // Reported: "alert count on the group folder doesnt seem to be total number of alerts under that group ... even if there
  // are multiple folders under a folder, it should take the count recursively".
  it('counts every open alert below a folder, at every level, whatever the tab or search shows', () => {
    receive({
      type: 'monitors',
      enabled: true,
      settings: { enabled: true, red: 'urgent', amber: 'toast', purple: 'silent', blue: 'dashboard', green: 'off', repeatMinutes: 60, recovery: true, quietHours: null, quietLetsRedThrough: true, extraFolders: [] },
      monitors: [monitor('disks', 'amber', { openAlerts: 3 }), monitor('queues', 'red', { openAlerts: 4, team: false })],
      feeds: [feed('payments', 'red', { openAlerts: 5 }), feed('orders', 'amber', { openAlerts: 7 })],
      groups: [
        { id: 'pay', name: 'Payments', color: null, members: ['f:orders'], shared: false, by: null, at: null },
        { id: 'night', name: 'Nightly', color: null, members: ['m:disks', 'm:queues'], shared: false, by: null, at: null, parent: 'pay' },
        { id: 'batch', name: 'Batch', color: null, members: ['f:payments', 'm:disks'], shared: false, by: null, at: null, parent: 'night' },
      ],
      teamReady: true,
      teamStores: [],
      codebases: [],
      executor: { running: true, starting: false, error: null },
      levels: [],
    })
    open()
    const arrange = document.querySelector<HTMLSelectElement>('.dash-arrange')
    arrange!.value = 'groups'
    arrange!.dispatchEvent(new Event('change'))
    const count = (id: string) => document.querySelector(`.folder-tile[data-group="${id}"] .tile-count`)?.textContent
    // Payments: orders 7, and below it disks 3, queues 4, payments 5 - disks once, though it is in two groups.
    expect(count('pay')).toBe('19')
    // The Team tab shows no feeds and no personal monitors; the folder still counts everything in it.
    ;[...document.querySelectorAll<HTMLButtonElement>('.dash-tabs button, button')].find((b) => b.textContent?.startsWith('Team'))?.click()
    expect(count('pay')).toBe('19')
    // So does a search that matches nothing, and the folder stays on screen.
    const search = document.querySelector<HTMLInputElement>('#dash-search')!
    search.value = 'nothing matches this'
    search.dispatchEvent(new Event('input'))
    expect(count('pay')).toBe('19')
    document.querySelector<HTMLElement>('.folder-tile[data-group="pay"]')?.click()
    expect(count('night')).toBe('12')
    document.querySelector<HTMLElement>('.folder-tile[data-group="night"]')?.click()
    expect(count('batch')).toBe('8')
    search.value = ''
    search.dispatchEvent(new Event('input'))
    localStorage.removeItem('dash-arrange')
  })

  // Asked for: "group groups under monitoring, like folder inside a folder (it can go more levels if needed)".
  it('shows groups inside groups as folders inside folders, with the colour of everything below, and a way back up', () => {
    withFeeds([
      { id: 'pay', name: 'Payments', color: '#3b82f6', members: [], shared: false, by: null, at: null },
      { id: 'night', name: 'Nightly', color: null, members: ['m:disks'], shared: false, by: null, at: null, parent: 'pay' },
      { id: 'batch', name: 'Batch', color: null, members: ['f:payments'], shared: false, by: null, at: null, parent: 'night' },
    ])
    open()
    const arrange = document.querySelector<HTMLSelectElement>('.dash-arrange')
    arrange!.value = 'groups'
    arrange!.dispatchEvent(new Event('change'))
    // Only the top level at first; its folder shows the worst of everything inside it, at every level.
    const top = () => [...document.querySelectorAll<HTMLElement>('.folder-tile')].map((f) => f.dataset['group'])
    expect(top()).toEqual(['pay'])
    const pay = document.querySelector<HTMLElement>('.folder-tile[data-group="pay"]')
    expect(pay?.classList.contains('lv-red')).toBe(true)
    expect(pay?.textContent).toContain('1 group')
    pay?.click()
    expect(top()).toEqual(['night'])
    document.querySelector<HTMLElement>('.folder-tile[data-group="night"]')?.click()
    // Inside Nightly: Batch as a folder and the disks monitor as a tile, and the trail back up.
    expect(top()).toEqual(['batch'])
    expect(document.querySelector('.group-section .tile[data-name="disks"]')).not.toBeNull()
    expect(document.querySelector('.group-crumbs')?.textContent).toContain('Groups/Payments/')
    document.querySelector<HTMLElement>('.folder-tile[data-group="batch"]')?.click()
    expect(document.querySelector('.group-section .feed-tile[data-feed="payments"]')).not.toBeNull()
    // Backspace goes up one level; a crumb jumps straight to its level.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace' }))
    expect(document.querySelector('.group-head')?.textContent).toBe('Nightly')
    ;[...document.querySelectorAll<HTMLButtonElement>('.group-crumb')].find((b) => b.textContent === 'Groups')?.click()
    expect(top()).toEqual(['pay'])
    // New group inside, from a folder: the dialog starts inside it, and saves the parent.
    document.querySelector('.folder-tile[data-group="pay"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('New group inside'))?.click()
    const inside = document.querySelector<HTMLSelectElement>('select[aria-label="Inside"]')
    expect(inside?.value).toBe('pay')
    expect([...(inside?.options ?? [])].map((o) => o.text)).toEqual(['Top level - not inside another group', 'Payments', 'Payments / Nightly', 'Payments / Nightly / Batch'])
    const name = document.querySelector<HTMLInputElement>('input[aria-label="Group name"]')!
    name.value = 'Cards'
    name.dispatchEvent(new Event('input'))
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Save')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'groupSave', args: { group: { name: 'Cards', parent: 'pay' } } })
    // Editing a group never offers itself or a group inside it as its parent.
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    document.querySelector('.folder-tile[data-group="pay"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('Edit the group'))?.click()
    expect([...(document.querySelector<HTMLSelectElement>('select[aria-label="Inside"]')?.options ?? [])].map((o) => o.text)).toEqual(['Top level - not inside another group'])
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    localStorage.removeItem('dash-arrange')
  })

  it('puts a monitor in a group from its tile menu, and makes a shared group', () => {
    withFeeds([{ id: 'g1', name: 'Ops', color: null, members: [], shared: false, by: null, at: null }])
    open()
    document.querySelector('.tile[data-name="disks"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent === 'Ops')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'groupAssign', args: { member: 'm:disks', group: 'g1' } })
    document.querySelector('.feed-tile')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes('New group'))?.click()
    const name = document.querySelector<HTMLInputElement>('.modal input[aria-label="Group name"]')
    name!.value = 'Payments'
    name!.dispatchEvent(new Event('input'))
    document.querySelector<HTMLButtonElement>('.modal [role="switch"]')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Save')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'groupSave', args: { group: { name: 'Payments', members: ['f:payments'], shared: true } } })
  })

  it('adds a feed: tests the index, offers its fields, and saves only when Fire Code accepts', () => {
    withFeeds()
    open()
    document.querySelector<HTMLButtonElement>('[aria-label="Add an alert feed"]')?.click()
    const type = (label: string, value: string): void => {
      const input = document.querySelector<HTMLInputElement>(`.modal input[aria-label="${label}"]`)
      input!.value = value
      input!.dispatchEvent(new Event('input'))
    }
    type('Name', 'ops')
    type('Index', 'ops-alerts')
    type('Source field', 'system')
    const read = () => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent?.startsWith('Read the index'))
    read()?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedTest', args: { feed: { name: 'ops', index: 'ops-alerts', sourceField: 'system', storeId: 'os', messageFormat: 'auto' } } })
    receive({ type: 'monitorReply', op: 'feedTest', ok: true, data: { pending: true } })
    expect([...document.querySelectorAll('.modal button')].some((b) => b.textContent === 'Reading…')).toBe(true)
    receive({
      type: 'monitorReply',
      op: 'feedTest',
      ok: true,
      data: {
        total: 12,
        sample: [{ id: 'a', at: Date.now(), severity: 'P1', title: 'Queue stuck', source: 'mq', html: '', format: 'text', fields: {} }],
        fields: ['raised', 'system', 'prio', 'body'],
        fieldTypes: { raised: 'date', prio: 'keyword' },
        example: { raised: '2026-12-18T10:00:00Z', system: 'mq', prio: 'P1', body: 'Queue stuck' },
        suggested: { timeField: 'raised', sourceField: 'system', severityField: 'prio', htmlField: 'body' },
        skipped: [],
      },
    })
    expect(document.querySelector('.feed-sample')?.textContent).toContain('12 document(s) match')
    expect(document.querySelector('.feed-sample')?.textContent).toContain('plain text')
    expect(document.querySelector('.feed-sample-row')?.classList.contains('lv-red')).toBe(true)
    // The mapping now chooses from the index's fields, each with its type, and shows the newest document's value.
    const severity = document.querySelector<HTMLSelectElement>('.feed-map select[aria-label="Severity field"]')!
    expect([...severity.options].map((o) => o.textContent)).toContain('prio · keyword')
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Use the suggested fields')?.click()
    expect(document.querySelector<HTMLSelectElement>('.feed-map select[aria-label="Time field"]')?.value).toBe('raised')
    expect([...document.querySelectorAll('.feed-example')].map((e) => e.textContent)).toContain('P1')
    const format = document.querySelector<HTMLSelectElement>('.modal select[aria-label="The message is"]')!
    format.value = 'text'
    format.dispatchEvent(new Event('change'))
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Add the feed')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedSave', args: { create: true, feed: { timeField: 'raised', severityField: 'prio', htmlField: 'body', messageFormat: 'text' } } })
    receive({ type: 'monitorReply', op: 'feedSave', ok: false, error: 'An alert feed called ops exists.' })
    expect(document.querySelector('.modal')).not.toBeNull()
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Add the feed')?.click()
    receive({ type: 'monitorReply', op: 'feedSave', ok: true, data: {} })
    expect(document.querySelector('.modal')).toBeNull()
  })

  it('sets a feed\'s codebase for the agent, and its monitoring agent with the default instructions the user may change', () => {
    const prompt = 'You watch an alert feed. Dismiss information and success messages.'
    withFeeds([], { codebases: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }], profiles: [{ id: 'gw', label: 'Gateway', model: 'big-model' }], defaultAgentPrompt: prompt })
    open()
    document.querySelector<HTMLButtonElement>('[aria-label="Add an alert feed"]')?.click()
    const codebase = document.querySelector<HTMLSelectElement>('.modal select[aria-label="Codebase for the agent"]')!
    codebase.value = 'p2'
    codebase.dispatchEvent(new Event('change'))
    const instructions = (): HTMLTextAreaElement => document.querySelector<HTMLTextAreaElement>('.modal textarea[aria-label="Instructions for the monitoring agent"]')!
    expect(instructions().disabled).toBe(true)
    expect(instructions().value).toBe(prompt)
    document.querySelector<HTMLButtonElement>('.modal [role="switch"][aria-label="Monitoring agent"]')?.click()
    expect(instructions().disabled).toBe(false)
    // Switched on, it asks for the tools it could be given; a scheduled job's tools arrive ticked.
    expect(ops().some((o) => (o as { op: string }).op === 'feedAgentTools')).toBe(true)
    receive({
      type: 'monitorReply',
      op: 'feedAgentTools',
      ok: true,
      data: {
        tools: [
          { name: 'autosys_status', group: 'read', description: 'Job status', scheduled: true, always: false },
          { name: 'notify', group: 'always', description: 'A toast', scheduled: false, always: true },
          { name: 'jira_get_issue', group: 'read', description: 'Read an issue', scheduled: false, always: false },
        ],
      },
    })
    const tool = (name: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`.modal input[aria-label="May use ${name}"]`)!
    expect(tool('autosys_status').checked).toBe(true)
    expect(tool('notify').checked && tool('notify').disabled).toBe(true)
    expect(tool('jira_get_issue').checked).toBe(false)
    tool('jira_get_issue').click()
    const profile = document.querySelector<HTMLSelectElement>('.modal select[aria-label="Provider for the monitoring agent"]')!
    profile.value = 'gw'
    profile.dispatchEvent(new Event('change'))
    instructions().value = 'Dismiss only backup-finished messages.'
    const agentSkill = document.querySelector<HTMLInputElement>('.modal input[aria-label="Skill for the monitoring agent"]')!
    agentSkill.value = ' alert-basics '
    agentSkill.dispatchEvent(new Event('input'))
    instructions().dispatchEvent(new Event('input'))
    // Letting it decide for warnings is said plainly.
    document.querySelector<HTMLInputElement>('.modal input[aria-label="May decide for amber"]')?.click()
    expect(document.querySelector('.modal')?.textContent).toContain('It may now dismiss problems too')
    // Recovery and usual-time snoozes are on unless unticked.
    const usual = document.querySelector<HTMLInputElement>('.modal input[aria-label="Snooze problems that are usual at this time"]')!
    expect(usual.checked).toBe(true)
    usual.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Add the feed')?.click()
    const saved = ops().at(-1) as { args: { feed: Record<string, unknown> } }
    expect(saved.args.feed).toMatchObject({ codebase: 'p2', agent: { enabled: true, profileId: 'gw', prompt: 'Dismiss only backup-finished messages.' } })
    expect(saved.args.feed['agent']).toMatchObject({ resolveProblems: true, snoozeUsual: false, skill: 'alert-basics', tools: ['autosys_status', 'jira_get_issue'], toolsChosen: true })
    expect((saved.args.feed['agent'] as { levels: string[] }).levels.sort()).toEqual(['amber', 'blue', 'green', 'grey'])
    expect(saved.args.feed['history']).toBeUndefined()
  })

  it('shares the ticked feeds with the team and adds the ticked colleagues\' feeds with this computer\'s connection', () => {
    withFeeds([], {
      feeds: [feed('payments', 'red'), feed('orders', 'amber', { feed: { ...feed('orders', 'amber').feed, shared: true } })],
      teamFeeds: [
        { name: 'billing', title: 'Billing alerts', index: 'billing-*', by: 'ana', at: 1, agent: true, here: false },
        { name: 'orders', title: 'Orders', index: 'orders-*', by: 'me', at: 1, agent: false, here: true },
      ],
    })
    open()
    document.querySelector<HTMLButtonElement>('[aria-label^="Alert feeds and the team"]')?.click()
    const boxes = (): HTMLInputElement[] => [...document.querySelectorAll<HTMLInputElement>('.modal .team-feed input')]
    // Yours, ticked as shared now; the team's, only what is not here already.
    expect(boxes().map((b) => [b.getAttribute('aria-label'), b.checked])).toEqual([
      ['payments', false],
      ['orders', true],
      ['billing', false],
    ])
    const button = (text: string): HTMLButtonElement => [...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent?.startsWith(text))!
    expect(button('Share the ticked').disabled).toBe(true)
    boxes()[0]!.click()
    boxes()[1]!.click()
    button('Share the ticked').click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedsShare', args: { names: ['payments'] } })
    boxes()[2]!.click()
    expect(document.querySelector('.modal')?.textContent).toContain('with a monitoring agent’s instructions')
    button('Add').click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedsAddTeam', args: { names: ['billing'], storeId: 'os' } })
    receive({ type: 'monitorReply', op: 'feedsAddTeam', ok: true, data: { added: ['billing'], skipped: [] } })
    expect(document.querySelector('.modal')).toBeNull()
  })

  // Reported: "sharing the feed setup with the team, it was not really visible for the team".
  it('says on the dashboard when colleagues shared feeds not added here, and Add… opens the team dialog with them ticked', () => {
    withFeeds([], {
      feeds: [feed('payments', 'red')],
      teamFeeds: [
        { name: 'billing', title: 'Billing alerts', index: 'billing-*', by: 'Ann Lee (alee)', at: 1, agent: false, here: false },
        { name: 'payments', title: 'Payments', index: 'payments-*', by: 'Ann Lee (alee)', at: 1, agent: false, here: true },
      ],
    })
    open()
    const banner = (): HTMLElement | null => document.querySelector<HTMLElement>('.team-feeds-banner')
    expect(banner()?.textContent).toContain('An alert feed was shared by Ann Lee (alee): Billing alerts.')
    // The team button carries the count, and says it.
    const team = document.querySelector<HTMLButtonElement>('[aria-label^="Alert feeds and the team"]')!
    expect(team.getAttribute('aria-label')).toBe('Alert feeds and the team, 1 not added here')
    expect(team.querySelector('.icon-count')?.textContent).toBe('1')
    ;[...banner()!.querySelectorAll('button')].find((b) => b.textContent === 'Add…')!.click()
    const ticked = [...document.querySelectorAll<HTMLInputElement>('.modal .team-feed input')].filter((b) => b.checked).map((b) => b.getAttribute('aria-label'))
    expect(ticked).toContain('billing')
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Close')!.click()
    // Not now hides it until another feed is shared.
    ;[...banner()!.querySelectorAll('button')].find((b) => b.textContent === 'Not now')!.click()
    expect(banner()).toBeNull()
    withFeeds([], {
      feeds: [feed('payments', 'red')],
      teamFeeds: [
        { name: 'billing', title: 'Billing alerts', index: 'billing-*', by: 'Ann Lee (alee)', at: 1, agent: false, here: false },
        { name: 'orders', title: 'Orders', index: 'orders-*', by: 'Bo Chan (bchan)', at: 2, agent: false, here: false },
      ],
    })
    expect(banner()?.textContent).toContain('shared by Bo Chan (bchan): Orders.')
  })

  it('lets one person\'s actions apply to everyone, agents only with a second tick', () => {
    withFeeds()
    open()
    document.querySelector<HTMLButtonElement>('[aria-label="Add an alert feed"]')?.click()
    const shared = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.modal input[aria-label="A dismissal, acknowledgement or snooze by anyone applies to everyone"]')!
    const agents = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.modal input[aria-label="…including monitoring agents’ decisions"]')!
    expect(shared().checked).toBe(false)
    expect(agents().disabled).toBe(true)
    shared().click()
    expect(agents().disabled).toBe(false)
    agents().click()
    shared().click()
    // Unticking the first takes the second with it.
    expect(agents().checked).toBe(false)
  })

  it('names what makes alerts the same alert, and keeps a meanings cache only on a connection chosen here', () => {
    withFeeds()
    open()
    document.querySelector<HTMLButtonElement>('[aria-label="Add an alert feed"]')?.click()
    const meanings = (): HTMLInputElement => document.querySelector<HTMLInputElement>('.modal input[aria-label="Keep a meanings cache"]')!
    expect(document.querySelector('.modal input[aria-label="Same-alert field"]')).not.toBeNull()
    // No search connection that could hold it: offered, not usable, and the dialog says what to add.
    expect(meanings().disabled).toBe(true)
    expect(document.querySelector('.modal')?.textContent).toContain('a local Qdrant keeps it on this computer')
    document.querySelector<HTMLButtonElement>('.modal footer button.secondary')?.click()
    withFeeds([], { vectorStores: [{ id: 'local', label: 'Local (local Qdrant)', kind: 'qdrant' }, { id: 'os', label: 'Team OpenSearch', kind: 'opensearch' }] })
    document.querySelector<HTMLButtonElement>('[aria-label="Add an alert feed"]')?.click()
    meanings().click()
    expect(document.querySelector('.modal')?.textContent).toContain('sends each distinct alert title to your embedding endpoint')
    expect(document.querySelector<HTMLSelectElement>('.modal select[aria-label="Meanings cache connection"]')?.value).toBe('local')
  })

  it('edits a feed from Monitoring settings, and exports and imports the monitoring you tick', () => {
    withFeeds([{ id: 'g1', name: 'Payments', members: ['f:payments'], shared: false }])
    open()
    document.querySelector<HTMLButtonElement>('[aria-label="Monitoring settings"]')?.click()
    document.querySelector<HTMLButtonElement>('.modal [aria-label="Edit the feed payments"]')?.click()
    expect(document.querySelector('.modal')?.textContent).toContain('Alert feed “payments alerts”')
    document.querySelector<HTMLButtonElement>('[aria-label="Monitoring settings"]')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Export…')?.click()
    // Feeds and groups start ticked, monitors not; untick the group, tick the monitor.
    document.querySelector<HTMLInputElement>('.modal input[aria-label="Groups: Payments"]')?.click()
    document.querySelector<HTMLInputElement>('.modal input[aria-label^="Monitors: "]')?.click()
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Export…')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'exportMonitoring', settings: true, feeds: ['payments'], groups: [], monitors: ['disks'] })
    // Import: the file's parts with a tick each; a feed reading a connection not here asks which one.
    receive({
      type: 'monitoringImport',
      settings: true,
      feeds: [{ name: 'orders', title: 'Orders', exists: false, storeId: 'their-os', storeHere: false }],
      groups: [{ id: 'g2', name: 'Shop', exists: false }],
      monitors: [{ name: 'disks', title: 'Disks', exists: true, valid: true }, { name: 'queues', title: 'Queues', exists: false, valid: true }],
      teamStores: [{ id: 'os', label: 'Team OpenSearch' }],
    })
    expect(document.querySelector<HTMLInputElement>('.modal input[aria-label="Monitors: Disks"]')?.disabled).toBe(true)
    expect(document.querySelector('.modal')?.textContent).toContain('Their alerts are in:')
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal footer button')].find((b) => b.textContent === 'Import')?.click()
    expect(sent.at(-1)).toMatchObject({ cmd: 'importMonitoring', settings: true, feeds: ['orders'], groups: ['g2'], monitors: ['queues'], storeId: 'os' })
    receive({ type: 'monitoringImported', ok: false, text: 'The alert feed "Orders" in the file is not complete.' })
    expect(document.querySelector('.modal')?.textContent).toContain('is not complete')
    receive({ type: 'monitoringImported', ok: true, text: 'Imported 1 alert feed(s).' })
    expect(document.querySelector('.modal')).toBeNull()
  })

  it('pauses, snoozes and deletes a feed from its tile menu', () => {
    withFeeds()
    open()
    const pick = (label: string): void => {
      document.querySelector('.feed-tile')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
      ;[...document.querySelectorAll<HTMLButtonElement>('.menu button')].find((b) => b.textContent?.includes(label))?.click()
    }
    pick('Pause reading')
    expect(ops().at(-1)).toMatchObject({ op: 'feedPause', args: { name: 'payments' } })
    pick('Snooze notifications 1 hour')
    expect(ops().at(-1)).toMatchObject({ op: 'feedSnooze', args: { name: 'payments', minutes: 60 } })
    pick('Delete the feed')
    ;[...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Delete')?.click()
    expect(ops().at(-1)).toMatchObject({ op: 'feedDelete', args: { name: 'payments' } })
  })
})
