// @vitest-environment jsdom
import fs from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'

/**
 * The agentic workspace in Fire Code's window (`agentic.rs`; core's `agentic/workspace.ts`): enabling it from a
 * codebase's menu, the settings window, the master tab, the pill in the tab bar and the board it opens. Driven as
 * WebView2 runs `shell.js` - index.html, the script, then the messages Rust sends - exactly as `shell.test.ts` does.
 */
const ui = __dirname
const sent: { cmd: string; id?: string; op?: string; args?: Record<string, unknown> }[] = []

type ShellWindow = Window & { __sun: { receive: (message: unknown) => void } }

beforeEach(() => {
  sent.length = 0
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8')
  document.documentElement.innerHTML = html.replace(/<script src="shell.js"><\/script>/, '').replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '')
  document.body.className = ''
  const w = window as unknown as Record<string, unknown>
  w['ipc'] = { postMessage: (text: string) => sent.push(JSON.parse(text) as (typeof sent)[number]) }
  w['matchMedia'] = () => ({ matches: false, addEventListener() {}, addListener() {} })
  ;(0, eval)(fs.readFileSync(path.join(ui, 'shell.js'), 'utf8'))
  const projects = [{ id: 'p1', name: 'Payments', path: 'D:/payments', chats: [{ id: 2, name: 'PAY-7 · Login fails' }], configMode: 'new', configFile: 'c' }]
  receive({ type: 'init', version: 'x', projects, settings: { sleepMinutes: 30, unloadMinutes: 5, theme: 'system', accent: '#f26b1d', sidebarWidth: 264 }, accent: '#f26b1d', hasSource: false, dataFolder: 'X' })
  receive({ type: 'select', id: 'p1' })
  for (const key of ['p1', 'p1~2']) receive({ type: 'url', id: key, url: `http://127.0.0.1:5000/#t=${key}` })
  receive({ type: 'status', totalMemory: 0, statuses: { p1: { phase: 'running', agent: 'idle', memory: 0 }, 'p1~2': { phase: 'running', agent: 'idle', memory: 0 } } })
})

const receive = (message: unknown): void => (window as unknown as ShellWindow).__sun.receive(message)
const frameOf = (key: string): HTMLIFrameElement => document.querySelector(`.pane[data-id="${key}"] iframe`) as HTMLIFrameElement
const fromPage = (frame: HTMLIFrameElement, data: Record<string, unknown>): void => {
  window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ...data }, origin: 'http://127.0.0.1:5000', source: frame.contentWindow }))
}
const button = (text: string, within: ParentNode = document): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  if (found === undefined) throw new Error(`No button "${text}"`)
  return found
}
const agenticSent = (op: string) => sent.filter((m) => m.cmd === 'agentic' && m.op === op)

const config = {
  enabled: true,
  jiraProject: 'PAY',
  who: 'meOrUnassigned',
  statuses: ['Ready for Work'],
  pollSeconds: 120,
  maxActive: 2,
  projectSkill: { name: 'agentic-workspace', path: 'D:/payments/.lightcode/skills/agentic-workspace.md' },
  strategies: { bug: 's-bug' },
  newValues: [],
  enhancementValues: [],
  bugValues: [],
  supportValues: [],
  repo: { project: 'PAY', repo: 'payments', host: 'git.example.com' },
}
const items = [
  { key: 'PAY-9', summary: 'Refund rounding', type: 'Bug', status: 'Ready for Work', kind: 'bug', url: 'https://jira.example.com/browse/PAY-9', phase: 'asking', chat: 'p1', foundAt: 1, updatedAt: 1 },
  { key: 'PAY-7', summary: 'Login fails', type: 'Bug', status: 'In Progress', kind: 'bug', url: 'https://jira.example.com/browse/PAY-7', phase: 'working', chat: 'p1~2', branch: 'bugfix/PAY-7-login-fails', strategy: 'Fix with tester', foundAt: 1, updatedAt: 1 },
  { key: 'PAY-12', summary: 'Export to CSV', type: 'Story', status: 'Ready for Work', kind: 'new', url: 'https://jira.example.com/browse/PAY-12', phase: 'new', foundAt: 1, updatedAt: 1 },
]

describe('an agentic codebase in the tab bar', () => {
  it('marks the first chat as the master chat, colours the issue chats, and shows what is waiting', () => {
    receive({ type: 'agentic', boards: { p1: { config, items, lastPoll: Date.now() - 5000, nextPoll: Date.now() + 60000 } } })
    const master = document.querySelector('.tab[data-key="p1"]')!
    expect(master.classList.contains('master')).toBe(true)
    expect(master.querySelector('.tab-name')?.textContent).toBe('Master')
    expect(master.querySelector('.tab-badge')).not.toBeNull()
    expect(document.querySelector('.tab[data-key="p1~2"]')!.className).toContain('ag-item k-bug')
    const pill = document.querySelector('.agentic-pill')!
    expect(pill.textContent).toContain('PAY')
    expect(pill.textContent).toContain('1 waiting for you')
    expect(pill.textContent).toContain('1 working')
    expect(pill.textContent).toContain('1 queued')
    expect(pill.classList.contains('attention')).toBe(true)
    // The sidebar row says so too.
    expect(document.querySelector('.item[data-id="p1"] .ag-side.attention')).not.toBeNull()
  })

  it('shows nothing of it for a codebase that is not agentic', () => {
    receive({ type: 'agentic', boards: {} })
    expect(document.querySelector('.agentic-pill')).toBeNull()
    expect(document.querySelector('.tab[data-key="p1"] .tab-name')?.textContent).toBe('Chat 1')
  })
})

// Asked for: "when a new jira comes in, if first chat is busy, it should automatically use next chat to get user attention".
describe('another master chat, used while the master chat is busy', () => {
  it('is marked like the master chat, says what it is for, and "Decide now" opens it', () => {
    const projects = [{ id: 'p1', name: 'Payments', path: 'D:/payments', chats: [{ id: 2, name: 'PAY-7 · Login fails' }, { id: 3, name: 'Master 2' }], configMode: 'new', configFile: 'c' }]
    receive({ type: 'projects', projects })
    receive({ type: 'url', id: 'p1~3', url: 'http://127.0.0.1:5000/#t=p1~3' })
    receive({ type: 'status', totalMemory: 0, statuses: { p1: { phase: 'running', agent: 'busy', memory: 0 }, 'p1~2': { phase: 'running', agent: 'idle', memory: 0 }, 'p1~3': { phase: 'running', agent: 'attention', memory: 0 } } })
    const assessedThere = { key: 'PAY-12', summary: 'Export to CSV', type: 'Story', status: 'Ready for Work', kind: 'new', url: 'https://jira.example.com/browse/PAY-12', phase: 'asking', chat: 'p1~3', note: 'Assessed - waiting for you to start it, in another master chat (the master chat was busy).', foundAt: 1, updatedAt: 1 }
    receive({ type: 'agentic', boards: { p1: { config, items: [items[1], assessedThere], helpers: ['p1~3'], lastPoll: Date.now(), nextPoll: Date.now() + 60000 } } })
    const helper = document.querySelector('.tab[data-key="p1~3"]')!
    expect(helper.classList.contains('master')).toBe(true)
    // Waiting for you: its tab says so, as the master's would.
    expect(helper.classList.contains('waiting')).toBe(true)
    expect(helper.querySelector('.tab-badge')?.getAttribute('title')).toBe('Another master chat')
    expect(helper.getAttribute('title')).toContain('while the master chat is busy')
    expect(helper.querySelector('.tab-name')?.textContent).toBe('Master 2')
    // An issue chat is not one.
    expect(document.querySelector('.tab[data-key="p1~2"]')!.classList.contains('master')).toBe(false)
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    const card = [...document.querySelectorAll('.ag-card')].find((c) => c.textContent?.includes('PAY-12'))!
    expect(card.textContent).toContain('another master chat')
    button('Decide now', card).click()
    expect(sent.some((m) => m.cmd === 'select' && m.id === 'p1~3')).toBe(true)
  })
})

// Asked for: "generate report ... specify date range, default should be last 1 week ... jira id, description of jira
// summarized by agent, requestor and when it was completed", then "copiable and exportable to excel".
describe('the report of completed work', () => {
  const day = (ago: number): number => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago).getTime()
  }
  const open = (): HTMLElement => {
    receive({ type: 'agentic', boards: { p1: { config, items, lastPoll: 1, nextPoll: 2 } } })
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    button('Report…').click()
    return document.querySelector('.modal') as HTMLElement
  }
  const run = (modal: HTMLElement): number => {
    button('Run report', modal).click()
    return agenticSent('report').at(-1)?.args?.['run'] as number
  }
  const done = new Date(2026, 11, 28, 15, 30).getTime()
  const row = { key: 'PAY-7', summary: 'Login fails', url: 'https://jira.example.com/browse/PAY-7', completedAt: done, reopened: false }

  it('covers the last week at first, shows the rows at once and fills in what the agent wrote', () => {
    const modal = open()
    expect(button('Copy table', modal).title).toBe('Run the report first')
    const id = run(modal)
    expect(agenticSent('report').at(-1)?.args).toEqual({ from: day(7), until: day(-1), run: id })
    receive({ type: 'agenticReport', id: 'p1', run: id, rows: [row], leftOut: 0 })
    expect([...modal.querySelectorAll('th')].map((h) => h.textContent)).toEqual(['Jira ID', 'Description', 'Requestor', 'Completed'])
    expect(modal.querySelector('tbody')!.textContent).toContain('Login fails')
    expect(button('Export to Excel…', modal).disabled).toBe(true)
    // An answer to an earlier run changes nothing.
    receive({ type: 'agenticReport', id: 'p1', run: id - 1, data: { rows: [{ key: 'PAY-7', description: 'old' }] } })
    receive({ type: 'agenticReport', id: 'p1', run: id, data: { rows: [{ key: 'PAY-7', description: 'People could not sign in after a reset.', summarised: true, requestor: 'Dana' }] } })
    const cells = [...modal.querySelectorAll('tbody td')].map((c) => c.textContent)
    expect(cells.slice(0, 3)).toEqual(['PAY-7', 'People could not sign in after a reset.', 'Dana'])
    expect(button('Copy table', modal).disabled).toBe(false)
  })

  it("adds issues by the user's JQL, or is that JQL alone, and remembers it", () => {
    localStorage.clear()
    let modal = open()
    const [board, more] = [...modal.querySelectorAll('input[type="checkbox"]')] as HTMLInputElement[]
    const box = modal.querySelector('textarea') as HTMLTextAreaElement
    const tick = (input: HTMLInputElement, on: boolean): void => {
      input.checked = on
      input.dispatchEvent(new Event('input'))
    }
    tick(more!, true)
    expect(button('Run report', modal).title).toBe('Write a JQL, or press one to start from')
    button('Resolved in these dates', modal).click()
    expect(box.value).toMatch(/^project = "PAY" AND resolved >= "\d{4}-\d\d-\d\d" AND resolved < "\d{4}-\d\d-\d\d" ORDER BY resolved DESC$/)
    box.value = 'labels = q4'
    box.dispatchEvent(new Event('input'))
    tick(board!, false)
    const id = run(modal)
    expect(agenticSent('report').at(-1)?.args).toMatchObject({ jql: 'labels = q4', board: false, run: id })
    receive({ type: 'agenticReport', id: 'p1', run: id, rows: [{ key: 'OPS-3', summary: 'Rotate keys', status: 'Open', url: '' }], leftOut: 4 })
    receive({ type: 'agenticReport', id: 'p1', run: id, data: { rows: [{ key: 'OPS-3', description: 'Rotate the keys.', requestor: 'Dana', status: 'Closed' }] } })
    expect([...modal.querySelectorAll('th')].map((h) => h.textContent)).toEqual(['Jira ID', 'Description', 'Requestor', 'Completed', 'Status'])
    expect([...modal.querySelectorAll('tbody td')].map((c) => c.textContent)).toEqual(['OPS-3', 'Rotate the keys.', 'Dana', 'Not resolved', 'Closed'])
    expect(modal.textContent).toContain('4 more are left out')
    button('Export to Excel…', modal).click()
    const save = sent.findLast((m) => m.cmd === 'saveFile') as unknown as { name: string; data: string }
    const workbook = Buffer.from(save.data, 'base64').toString('utf8')
    expect(save.name).toMatch(/^Payments Jira report /)
    expect(workbook).toContain('ref="A1:E2"')
    expect(workbook).not.toContain('NaN')
    if (process.env['LC_XLSX_JQL']) fs.writeFileSync(process.env['LC_XLSX_JQL'], Buffer.from(save.data, 'base64'))
    // A refused JQL is said in Jira's words.
    const refused = run(modal)
    receive({ type: 'agenticReport', id: 'p1', run: refused, rows: [], leftOut: 0, searchError: "Field 'q' does not exist" })
    expect(modal.textContent).toContain("The JQL could not be run. Field 'q' does not exist")
    button('Close', modal).click()
    button('Report…').click()
    modal = document.querySelector('.modal') as HTMLElement
    expect((modal.querySelector('textarea') as HTMLTextAreaElement).value).toBe('labels = q4')
    localStorage.clear()
  })

  it('refuses dates the wrong way round, and says when nothing was completed or Jira failed', () => {
    const modal = open()
    const [from] = [...modal.querySelectorAll('input[type="date"]')] as HTMLInputElement[]
    from!.value = '2999-01-01'
    from!.dispatchEvent(new Event('input'))
    expect(button('Run report', modal).title).toBe('The first date is after the last one')
    button('Last 2 weeks', modal).click()
    const id = run(modal)
    expect(agenticSent('report').at(-1)?.args?.['from']).toBe(day(14))
    receive({ type: 'agenticReport', id: 'p1', run: id, rows: [], leftOut: 0 })
    expect(modal.textContent).toContain('No issue was completed in these dates')
    const again = run(modal)
    receive({ type: 'agenticReport', id: 'p1', run: again, rows: [row], leftOut: 0 })
    receive({ type: 'agenticReport', id: 'p1', run: again, error: 'Jira said 401' })
    expect(modal.textContent).toContain('Jira said 401')
    expect(modal.querySelector('tbody')!.textContent).toContain('PAY-7')
  })

  it('copies the table and exports a workbook, keeping text that looks like a formula as text', () => {
    const modal = open()
    const id = run(modal)
    receive({ type: 'agenticReport', id: 'p1', run: id, rows: [row], leftOut: 0 })
    receive({ type: 'agenticReport', id: 'p1', run: id, data: { rows: [{ key: 'PAY-7', description: '=1+1 <b> & "more"', requestor: 'Dana' }] } })
    const copied: Record<string, string> = {}
    ;(document as unknown as { execCommand: (c: string) => boolean }).execCommand = () => {
      const event = new Event('copy', { bubbles: true, cancelable: true })
      Object.assign(event, { clipboardData: { setData: (type: string, value: string) => (copied[type] = value) } })
      return document.dispatchEvent(event)
    }
    button('Copy table', modal).click()
    expect(copied['text/plain']!.split('\r\n')[1]).toMatch(/^PAY-7\t=1\+1 <b> & "more"\tDana\t/)
    expect(copied['text/html']).toContain('=1+1 &lt;b&gt; &amp;')
    expect(copied['text/html']).toContain("mso-number-format:'\\@'")
    button('Export to Excel…', modal).click()
    const save = sent.find((m) => m.cmd === 'saveFile') as unknown as { id: string; requestId: string; name: string; data: string }
    expect(save.name).toMatch(/^Payments completed \d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d\.xlsx$/)
    if (process.env['LC_XLSX_OUT']) fs.writeFileSync(process.env['LC_XLSX_OUT'], Buffer.from(save.data, 'base64'))
    const workbook = Buffer.from(save.data, 'base64').toString('utf8')
    expect(workbook.startsWith('PK')).toBe(true)
    expect(workbook).toContain('=1+1 &lt;b&gt; &amp; &quot;more&quot;')
    expect(workbook).not.toContain('<f>')
    expect(workbook).toContain('Target="https://jira.example.com/browse/PAY-7"')
    // The dialog closed without choosing: it can be asked again.
    expect(button('Export to Excel…', modal).disabled).toBe(true)
    receive({ type: 'fileSaved', id: 'p1', requestId: save.requestId })
    expect(button('Export to Excel…', modal).disabled).toBe(false)
  })
})

describe('the board', () => {
  it('groups issues by who they wait for, and every action names the issue', () => {
    receive({ type: 'agentic', boards: { p1: { config, items, lastPoll: Date.now() - 5000, nextPoll: Date.now() + 60000 } } })
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    const board = document.querySelector('.ag-board') as HTMLElement
    expect(board.hidden).toBe(false)
    const heads = [...board.querySelectorAll('.ag-group-head > span:first-child')].map((n) => n.textContent)
    expect(heads).toEqual(['Waiting for you', 'In progress', 'Queued'])
    expect(board.querySelector('.ag-status')?.textContent).toContain('Watching PAY every 2 min')
    expect(board.querySelector('.ag-when')?.textContent).toMatch(/checked .* · next in/)
    // The one waiting for you goes to the master chat, where its form is.
    button('Decide now', board).click()
    expect(sent.some((m) => m.cmd === 'select' && m.id === 'p1')).toBe(true)
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    const queued = [...document.querySelectorAll('.ag-card')].find((c) => c.textContent?.includes('PAY-12'))!
    button('Assess next', queued).click()
    expect(agenticSent('item').at(-1)?.args).toEqual({ key: 'PAY-12', action: 'assess' })
    button('Skip', queued).click()
    expect(agenticSent('item').at(-1)?.args).toEqual({ key: 'PAY-12', action: 'skip' })
    // The working one shows its branch and strategy.
    const working = [...document.querySelectorAll('.ag-card')].find((c) => c.textContent?.includes('PAY-7'))!
    expect(working.textContent).toContain('bugfix/PAY-7-login-fails')
    expect(working.textContent).toContain('Strategy: Fix with tester')
    button('Check Jira now').click()
    expect(agenticSent('pollNow')).toHaveLength(1)
  })
})

describe('closing the board, and the tab bar', () => {
  it('closes from its own button, Esc or the pill, and the stylesheet lets the hidden attribute win', () => {
    // Reported: Close did nothing - `.ag-board { display: flex }` beat the hidden attribute.
    const css = fs.readFileSync(path.join(ui, 'shell.css'), 'utf8')
    expect(css).toMatch(/\.ag-board\[hidden\]\s*\{\s*display:\s*none/)
    receive({ type: 'agentic', boards: { p1: { config, items } } })
    const pill = () => document.querySelector('.agentic-pill') as HTMLButtonElement
    pill().click()
    const board = document.querySelector('.ag-board') as HTMLElement
    expect(board.hidden).toBe(false)
    ;(board.querySelector('[aria-label="Close"]') as HTMLButtonElement).click()
    expect(board.hidden).toBe(true)
    pill().click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(board.hidden).toBe(true)
  })

  it('opened before Fire Code sent the board, says it is loading and still has a Close button', () => {
    // Reported: a fully blank panel after enabling, with nothing to close it.
    receive({ type: 'agentic', boards: { p1: { config, items } } })
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    receive({ type: 'agentic', boards: { p1: {} } })
    const board = document.querySelector('.ag-board') as HTMLElement
    expect(board.textContent).toContain('Loading the board')
    ;(board.querySelector('[aria-label="Close"]') as HTMLButtonElement).click()
    expect(board.hidden).toBe(true)
  })

  it('never writes "null" beside the + button', () => {
    receive({ type: 'agentic', boards: {} })
    receive({ type: 'acceptance', summaries: {} })
    expect(document.querySelector('#tabs')!.textContent).not.toContain('null')
  })
})

describe('several issues at once', () => {
  it('shows a pair that could not agree on shared files first, and the user settles it in one click', () => {
    const two = [
      { ...items[1]! },
      { key: 'PAY-8', summary: 'Retry exports', type: 'Story', status: 'In Progress', kind: 'new', url: 'u', phase: 'working', chat: 'p1~3', branch: 'feature/PAY-8', foundAt: 1, updatedAt: 1, pr: { id: 41, url: 'https://git/pr/41', state: 'OPEN', conflicted: true, to: 'main' } },
      { key: 'PAY-12', summary: 'Export to CSV', type: 'Story', status: 'Ready', kind: 'new', url: 'u', phase: 'waiting', waitsFor: 'PAY-7', foundAt: 1, updatedAt: 1 },
    ]
    const talks = [{ a: 'PAY-7', b: 'PAY-8', files: ['src/export.ts'], status: 'stuck', terms: 'PAY-8 first', proposedBy: 'PAY-8', rounds: 4, messages: [{ from: 'PAY-8', kind: 'propose', text: 'PAY-8 first', at: 1 }], updatedAt: 2 }]
    receive({ type: 'agentic', boards: { p1: { config, items: two, talks, lastPoll: 1, nextPoll: 2 } } })
    const pill = document.querySelector('.agentic-pill') as HTMLButtonElement
    expect(pill.textContent).toContain('1 waiting for you')
    pill.click()
    const board = document.querySelector('.ag-board') as HTMLElement
    expect(board.querySelector('.ag-group-head > span')!.textContent).toBe('Shared files')
    const talk = board.querySelector('.ag-talk.stuck') as HTMLElement
    expect(talk.textContent).toContain('src/export.ts')
    button('PAY-7 first', talk).click()
    expect(agenticSent('talk').at(-1)?.args).toEqual({ a: 'PAY-7', b: 'PAY-8', first: 'PAY-7' })
    // A pull request that conflicts with the base: its chat is asked to resolve it.
    const card = (key: string): HTMLElement => [...board.querySelectorAll<HTMLElement>('.ag-card')].find((c) => c.querySelector('.ag-key')?.textContent === key)!
    const conflicted = card('PAY-8')
    expect(conflicted.textContent).toContain('PR #41 · conflicts with main')
    button('Ask its chat to resolve', conflicted).click()
    expect(agenticSent('item').at(-1)?.args).toEqual({ key: 'PAY-8', action: 'resolve' })
    // Waiting for another issue's merge, with a way to start it anyway.
    const waiting = card('PAY-12')
    expect(waiting.textContent).toContain('Waiting for PAY-7')
    button('Start now', waiting).click()
    expect(agenticSent('item').at(-1)?.args).toEqual({ key: 'PAY-12', action: 'release' })
  })
})

describe('the master folder', () => {
  it('says when Fire Code brought it up to date, and why it left it behind', () => {
    receive({ type: 'agentic', boards: { p1: { config, items: [], lastPoll: Date.now(), master: { at: Date.now(), base: 'main', branch: 'main', commit: 'abc1234', behind: 0, ahead: 0, updated: 3, fetched: true } } } })
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    expect(document.querySelector('.ag-master')?.textContent).toContain('Master brought up to date: 3 new commits from origin/main, now at abc1234.')
    receive({ type: 'agentic', boards: { p1: { config, items: [], lastPoll: Date.now(), master: { at: Date.now(), base: 'main', branch: 'main', commit: 'abc1234', behind: 2, ahead: 0, updated: 0, fetched: true, note: 'It has uncommitted changes, so it was not updated.' } } } })
    const line = document.querySelector('.ag-master')!
    expect(line.textContent).toContain('Master is 2 commits behind origin/main. It has uncommitted changes')
    expect(line.classList.contains('behind')).toBe(true)
  })
})

describe('acceptance tests in the tab bar', () => {
  it('asks once for the chat on screen, then shows failures, and opens the window', () => {
    expect(sent.some((m) => m.cmd === 'acceptanceSummary' && m.id === 'p1')).toBe(true)
    receive({ type: 'acceptance', summaries: { p1: { features: 5, totals: { failed: 2, passed: 3 } } } })
    const pill = document.querySelector('.acc-pill')!
    expect(pill.textContent).toContain('2 failing')
    expect(pill.classList.contains('failing')).toBe(true)
    ;(pill as HTMLButtonElement).click()
    expect(sent.at(-1)).toEqual({ cmd: 'acceptance', id: 'p1' })
    // A chat without feature files shows nothing.
    receive({ type: 'acceptance', summaries: { p1: { features: 0, totals: {} } } })
    expect(document.querySelector('.acc-pill')).toBeNull()
  })

  it('is in every chat tab’s menu', () => {
    document.querySelector('.tab[data-key="p1~2"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    button('Acceptance tests…', document.querySelector('.menu')!).click()
    expect(sent.at(-1)).toEqual({ cmd: 'acceptance', id: 'p1~2' })
  })
})

describe('when the master chat has stopped', () => {
  it('says Jira is not being read, and offers to restart it', () => {
    receive({ type: 'agentic', boards: { p1: { config, items: [], lastPoll: 1, nextPoll: 2, masterDown: true } } })
    const pill = document.querySelector('.agentic-pill') as HTMLButtonElement
    expect(pill.classList.contains('failing')).toBe(true)
    pill.click()
    const status = document.querySelector('.ag-board .ag-status')!
    expect(status.textContent).toContain('agent stopped')
    button('Restart it', status).click()
    expect(sent.at(-1)).toEqual({ cmd: 'restart', id: 'p1' })
  })
})

describe('when no unassigned issue is found', () => {
  it('says where they are, and opens the settings with that status added', () => {
    receive({ type: 'agentic', boards: { p1: { config, items: [], lastPoll: 1, nextPoll: 2, unassigned: { text: 'No unassigned issue is in the watched statuses. Unassigned issues are in: Open (2).', statuses: ['Open'] } } } })
    ;(document.querySelector('.agentic-pill') as HTMLButtonElement).click()
    const board = document.querySelector('.ag-board')!
    expect(board.querySelector('.ag-status')!.textContent).toContain('mine or unassigned, in Ready for Work')
    expect(board.querySelector('.ag-unassigned')!.textContent).toContain('Open (2)')
    button('Watch "Open" too', board).click()
    expect([...document.querySelectorAll('.ag-chip')].map((chip) => chip.textContent)).toEqual(expect.arrayContaining(['Ready for Work', 'Open']))
  })
})

describe('turning it on', () => {
  function openSettings(): HTMLElement {
    const row = document.querySelector('.item[data-id="p1"]') as HTMLElement
    row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 }))
    button('Enable agentic workspace…').click()
    return document.querySelector('.agentic-modal') as HTMLElement
  }
  const checksOk = {
    type: 'agenticCheck',
    id: 'p1',
    checks: { ok: true, jira: 'https://jira.example.com', bitbucket: 'https://git.example.com', origin: 'https://git.example.com/scm/pay/payments.git', repo: { project: 'PAY', repo: 'payments', host: 'git.example.com' } },
    config: {},
  }
  const setup = {
    type: 'agenticSetup',
    id: 'p1',
    data: {
      jira: { ok: true, user: 'A Person' },
      bitbucket: { ok: true, user: 'aperson', defaultBranch: 'main' },
      projects: [{ key: 'PAY', name: 'Payments' }],
      statuses: ['Ready for Work', 'Triaged', 'In Progress', 'In Review'],
      fields: ['Request type'],
      numberFields: ['Story points', 'Tokens used'],
      textFields: ['Token detail'],
      strategies: [{ id: 's-bug', name: 'Fix with tester' }],
      specialists: true,
    },
  }

  it('lets a JupyterHub codebase turn it on with Jira alone - no Bitbucket, branches or pull requests', () => {
    // The same codebase, as a hub one (Fire Code sends hub on the project).
    receive({ type: 'projects', projects: [{ id: 'p1', name: 'Payments', path: 'D:/payments', chats: [{ id: 2, name: 'PAY-7 · Login fails' }], configMode: 'new', configFile: 'c', hub: { url: 'https://hub.example', user: 'a' } }] })
    const modal = openSettings()
    receive({ type: 'agenticCheck', id: 'p1', checks: { ok: true, hub: true, jira: 'https://jira.example.com' }, config: {} })
    const text = modal.querySelector('.ag-checks')!.textContent!
    expect(text).toContain('JupyterHub codebase')
    expect([...modal.querySelectorAll('.ag-checks b')].map((b) => b.textContent)).toEqual(['Jira', 'JupyterHub codebase'])
    expect(modal.textContent).not.toContain('New branches start from')
    expect(modal.textContent).not.toContain('Pull request open')
  })

  it('checks Jira, Bitbucket and git first, and says which is missing', () => {
    const modal = openSettings()
    expect(agenticSent('check')).toHaveLength(1)
    receive({ type: 'agenticCheck', id: 'p1', checks: { ok: false, jiraProblem: 'Jira is not set up. Set it up in Settings → DevOps → Jira.', bitbucket: 'https://git.example.com', originProblem: 'This folder has no git remote called origin.' }, config: {} })
    const text = modal.querySelector('.ag-checks')!.textContent!
    expect(text).toContain('Jira is not set up')
    expect(text).toContain('no git remote called origin')
    expect(button('Turn on', modal).getAttribute('aria-disabled') === 'true' || button('Turn on', modal).disabled).toBe(true)
  })

  it('takes the project, statuses, a skill found by search and a strategy per kind, checks it all, and saves it', async () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    expect(modal.querySelector('.ag-checks')!.textContent).toContain('Signed in as A Person')
    expect(modal.querySelector('.ag-checks')!.textContent).toContain('default branch main')
    // The project from a searchable list: typing filters it, a click chooses.
    const projectBox = modal.querySelector('input[aria-label="Jira project"]') as HTMLInputElement
    projectBox.dispatchEvent(new Event('focus'))
    projectBox.value = 'pay'
    projectBox.dispatchEvent(new Event('input'))
    expect(projectBox.value).toBe('PAY')
    const option = [...modal.querySelectorAll('.spick-opt')].find((o) => o.textContent!.includes('Payments'))!
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    expect(agenticSent('lookup').at(-1)?.args).toEqual({ jiraProject: 'PAY' })
    // A status Jira offers is one click.
    button('+ Triaged', modal).click()
    expect(modal.querySelector('.ag-jql')!.textContent).toContain('status in ("Ready for Work", "Triaged")')
    // The strategy for bug fixes: chosen from the library.
    const selects = modal.querySelectorAll<HTMLSelectElement>('select.ag-strategy-select')
    expect(selects).toHaveLength(4)
    selects[2]!.value = 's-bug'
    selects[2]!.dispatchEvent(new Event('change'))
    // Not yet: no project skill.
    expect(button('Turn on', modal).disabled || button('Turn on', modal).getAttribute('aria-disabled') === 'true').toBe(true)
    // The project skill: searched by meaning, a team one chosen.
    const search = modal.querySelectorAll<HTMLInputElement>('.row.stacked input[type="text"]')
    const projectSearch = [...search].find((i) => i.placeholder.startsWith('Search: how this project'))!
    projectSearch.value = 'how we build'
    projectSearch.dispatchEvent(new Event('input'))
    receive({ type: 'agenticSkills', id: 'p1', query: 'how we build', data: { local: [], team: [{ name: 'payments-howto', description: 'How the payments service is built', owner: 'a colleague', source: 'team' }] } })
    const hit = modal.querySelector('.ag-skill-hit') as HTMLButtonElement
    expect(hit.textContent).toContain('Team · a colleague')
    hit.click()
    expect(modal.querySelector('.ag-skill-pick')!.textContent).toContain('payments-howto')
    // Turn on waits for the master chat to check these settings - and stays off while something fails.
    const on = button('Turn on', modal)
    expect(on.disabled).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 760))
    expect(agenticSent('verify').at(-1)?.args?.['config']).toMatchObject({ jiraProject: 'PAY' })
    receive({ type: 'agenticVerify', id: 'p1', data: { ok: false, checks: [{ id: 'moves', label: 'Statuses it moves issues to', ok: false, detail: 'PAY has no status "Doing".' }] } })
    expect(modal.querySelector('.ag-ready')!.textContent).toContain('PAY has no status "Doing".')
    expect(on.disabled).toBe(true)
    receive({ type: 'agenticVerify', id: 'p1', data: { ok: true, checks: [{ id: 'model', label: 'The master chat’s model', ok: true, detail: 'Gateway · qwen answers.' }] } })
    expect(modal.querySelector('.ag-ready')!.textContent).toContain('Ready')
    expect(on.disabled).toBe(false)
    on.click()
    const saved = agenticSent('save').at(-1)?.args?.['config'] as Record<string, unknown>
    expect(saved['jiraProject']).toBe('PAY')
    expect(saved['statuses']).toEqual(['Ready for Work', 'Triaged'])
    expect(saved['strategies']).toEqual({ bug: 's-bug' })
    expect(saved['projectSkill']).toEqual({ name: 'payments-howto', owner: 'a colleague' })
    receive({ type: 'agenticSaved', id: 'p1', ok: true })
    expect(document.querySelector('.agentic-modal')).toBeNull()
  })

  it('goes to draw a new strategy and comes back with what was typed', () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    const projectBox = modal.querySelector('input[aria-label="Jira project"]') as HTMLInputElement
    projectBox.value = 'PAY'
    projectBox.dispatchEvent(new Event('change'))
    button('New strategy…', modal).click()
    expect(document.querySelector('.agentic-modal')).toBeNull()
    // The master chat's page opens the Strategy window: Fire Code gives it the whole window.
    fromPage(frameOf('p1'), { strategyWindow: true })
    expect(document.body.classList.contains('strategy-focus')).toBe(true)
    fromPage(frameOf('p1'), { strategyWindow: false })
    expect(document.body.classList.contains('strategy-focus')).toBe(false)
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        const back = document.querySelector('.agentic-modal') as HTMLElement
        expect(back).not.toBeNull()
        expect((back.querySelector('input[aria-label="Jira project"]') as HTMLInputElement).value).toBe('PAY')
        resolve()
      }, 250),
    )
  })

  it('offers the repository’s branches, the project’s statuses for moves, and Jira’s fields, all searchable', () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    receive({ type: 'agenticBranches', id: 'p1', branches: ['develop', 'main', 'release/2.1'], defaultBranch: 'main' })
    const pick = (label: string, typed: string): string[] => {
      const box = modal.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
      box.dispatchEvent(new Event('focus'))
      box.value = typed
      box.dispatchEvent(new Event('input'))
      return [...box.parentElement!.querySelectorAll('.spick-opt')].map((o) => o.textContent!)
    }
    expect(pick('New branches start from', 'rel')).toEqual(['release/2.1'])
    expect(pick('In Progress', 'prog')).toEqual(['In Progress'])
    // The kind of work is the agent's call now (asked for): no field or values to configure, a strategy per kind stays.
    expect(modal.querySelector('input[aria-label="The field that says the kind"]')).toBeNull()
    expect(modal.querySelectorAll('.ag-strategy-select')).toHaveLength(4)
  })

  it('names the setup, shares it with the team, and fills the window from a colleague’s', () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    expect(agenticSent('shared').at(-1)?.args).toEqual({ action: 'list' })
    receive({
      type: 'agenticShared',
      id: 'p1',
      data: { available: true, store: 'Team cluster', setups: [{ name: 'Payments bugs', savedBy: 'a.user', savedAt: 1, config: { jiraProject: 'PAYX', statuses: ['Triaged'], projectSkillExtra: 'Run make lint.' } }] },
    })
    expect(modal.textContent).toContain('Payments bugs')
    const share = button('Share with the team', modal)
    expect(share.disabled).toBe(true)
    expect(share.title).toBe('Give the setup a name first.')
    const name = modal.querySelector('input[aria-label="Setup name"]') as HTMLInputElement
    name.value = 'Mine'
    name.dispatchEvent(new Event('input'))
    // The Jira project is chosen in this window before it can be shared.
    const project = modal.querySelector('input[aria-label="Jira project"]') as HTMLInputElement
    if (!project.value) {
      project.value = 'PAY'
      project.dispatchEvent(new Event('change'))
    }
    // Choosing a colleague's setup fills the window; nothing is saved by it.
    ;(([...modal.querySelectorAll('.ag-shared-row .ag-skill-hit')] as HTMLButtonElement[])[0]!).click()
    const filled = document.querySelector('.agentic-modal') as HTMLElement
    expect((filled.querySelector('input[aria-label="Setup name"]') as HTMLInputElement).value).toBe('Payments bugs')
    expect((filled.querySelector('textarea.ag-extra') as HTMLTextAreaElement).value).toBe('Run make lint.')
    expect(agenticSent('save')).toHaveLength(0)
    receive({ type: 'agenticShared', id: 'p1', data: { available: false, reason: 'Shared setups are kept in OpenSearch: add an OpenSearch connection.' } })
    expect(filled.textContent).toContain('Shared setups are kept in OpenSearch')
  })

  it('takes the user’s own instructions for both skills and saves them with the settings', () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    const boxes = [...modal.querySelectorAll('textarea.ag-extra')] as HTMLTextAreaElement[]
    expect(boxes.map((b) => b.getAttribute('aria-label'))).toEqual(['More instructions for the project skill', 'More instructions for the final steps skill'])
    boxes[0]!.value = 'Never touch legacy/.'
    boxes[0]!.dispatchEvent(new Event('input'))
    boxes[1]!.value = 'Add a CHANGELOG line.'
    boxes[1]!.dispatchEvent(new Event('input'))
    const back = openSettings()
    const again = [...back.querySelectorAll('textarea.ag-extra')] as HTMLTextAreaElement[]
    expect(again.map((b) => b.value)).toEqual(['Never touch legacy/.', 'Add a CHANGELOG line.'])
  })

  it('lists the statuses for the watch list and every move, searchable, and says when they are all of Jira’s', () => {
    const modal = openSettings()
    receive(checksOk)
    receive({ ...setup, data: { ...setup.data, statuses: ['Blocked', 'Done', 'In Progress', 'Ready for Work'], statusesFrom: 'all', statusesProblem: 'Jira refused (403)' } })
    const pick = (label: string, typed: string): string[] => {
      const box = modal.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
      box.dispatchEvent(new Event('focus'))
      box.value = typed
      box.dispatchEvent(new Event('input'))
      return [...box.parentElement!.querySelectorAll('.spick-opt')].map((o) => o.textContent!)
    }
    expect(pick('Add a status', 'bl')).toEqual(['Blocked'])
    expect(pick('In Progress', 'don')).toEqual(['Done'])
    expect(pick('leave as it is', 'block').length).toBeGreaterThan(0)
    // No project chosen yet in this window: every status, and it says why.
    expect(modal.textContent).toContain('Every Jira status is offered until a project is chosen')
  })

  it('offers number fields for the token total and text fields for the detail', () => {
    const modal = openSettings()
    receive(checksOk)
    receive(setup)
    const pick = (label: string, typed: string): string[] => {
      const box = modal.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement
      box.dispatchEvent(new Event('focus'))
      box.value = typed
      box.dispatchEvent(new Event('input'))
      return [...box.parentElement!.querySelectorAll('.spick-opt')].map((o) => o.textContent!)
    }
    expect(pick('Field for the token total', 'tok')).toEqual(['Tokens used'])
    expect(pick('Field for the token detail', 'tok')).toEqual(['Token detail'])
    expect(modal.textContent).toContain('Written with the done report')
  })

  it('cannot draw a strategy without a specialist, and says why', () => {
    const modal = openSettings()
    receive(checksOk)
    receive({ ...setup, data: { ...setup.data, specialists: false } })
    const draw = button('New strategy…', modal)
    expect(draw.disabled || draw.getAttribute('aria-disabled') === 'true').toBe(true)
    expect(draw.title).toContain('Settings → Agents')
  })
})
