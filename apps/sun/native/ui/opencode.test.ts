// @vitest-environment jsdom
/**
 * Fire Open Code's terminal tabs (opencode.js), driven as WebView2 runs them: shell.js and opencode.js as global
 * scripts, with a stand-in for xterm.js. Reported together: nothing could be pasted into OpenCode, pictures least of
 * all, and after switching codebase OpenCode drew in part of the window.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it } from 'vitest'

const ui = path.dirname(fileURLToPath(import.meta.url))
const sent: { cmd: string; [key: string]: unknown }[] = []

interface FakeTerminal {
  written: string[]
  sequence(final: string, n: number): boolean
  keyHandler?: (event: Partial<KeyboardEvent>) => boolean
  pasted: string[]
  selection: string
  cols: number
  rows: number
}
const terminals: FakeTerminal[] = []

class Terminal implements FakeTerminal {
  keyHandler?: (event: Partial<KeyboardEvent>) => boolean
  pasted: string[] = []
  selection = ''
  cols = 120
  rows = 40
  constructor() {
    terminals.push(this)
  }
  loadAddon(): void {}
  open(): void {}
  onData(): void {}
  attachCustomKeyEventHandler(handler: (event: Partial<KeyboardEvent>) => boolean): void {
    this.keyHandler = handler
  }
  paste(text: string): void {
    this.pasted.push(text)
  }
  hasSelection(): boolean {
    return this.selection.length > 0
  }
  getSelection(): string {
    return this.selection
  }
  clearSelection(): void {
    this.selection = ''
  }
  focus(): void {}
  reset(): void {}
  written: string[] = []
  csi: { id: { prefix?: string; final: string }; handler: (params: number[]) => boolean }[] = []
  parser = {
    registerCsiHandler: (id: { prefix?: string; final: string }, handler: (params: number[]) => boolean): void => {
      this.csi.push({ id, handler })
    },
  }
  write(data: string | Uint8Array, done?: () => void): void {
    if (typeof data === 'string') this.written.push(data)
    done?.()
  }
  /** What xterm's parser would do with CSI ?<n><final>: true when one of our handlers took it. */
  sequence(final: string, n: number): boolean {
    return this.csi.some((entry) => entry.id.prefix === '?' && entry.id.final === final && entry.handler([n]))
  }
}

interface ShellWindow {
  __sun: { receive(message: unknown): void }
}
const receive = (message: unknown): void => (window as unknown as ShellWindow).__sun.receive(message)
const frameOf = (key: string): HTMLIFrameElement | null => document.querySelector(`.pane[data-id="${key}"] iframe`)
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

beforeEach(() => {
  sent.length = 0
  terminals.length = 0
  const html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8')
  document.documentElement.innerHTML = html.replace(/<script src="shell.js"><\/script>/, '').replace(/^[\s\S]*?<html[^>]*>/i, '').replace(/<\/html>\s*$/i, '')
  const w = window as unknown as Record<string, unknown>
  w['ipc'] = { postMessage: (text: string) => sent.push(JSON.parse(text) as { cmd: string }) }
  w['matchMedia'] = () => ({ matches: false, addEventListener() {}, addListener() {} })
  w['Terminal'] = Terminal
  w['FitAddon'] = { FitAddon: class { fit(): void {} } }
  w['ResizeObserver'] = class { observe(): void {} }
  w['requestAnimationFrame'] = (callback: () => void) => setTimeout(callback, 0)
  // Every box has room, as in a real window (jsdom lays nothing out).
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 800 })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 600 })
  // Two script tags share one global scope; two separate evals would not, so the window's two scripts run as one here.
  ;(0, eval)(`${fs.readFileSync(path.join(ui, 'shell.js'), 'utf8')}\n${fs.readFileSync(path.join(ui, 'opencode.js'), 'utf8')}\nwindow.__parkIdlePages = parkIdlePages`)
  const projects = [{ id: 'p1', name: 'One', path: 'D:/one', chats: [], configMode: 'new', configFile: 'c' }]
  receive({ type: 'init', version: 'x', projects, settings: { sleepMinutes: 30, unloadMinutes: 5, theme: 'system', accent: '#f26b1d', sidebarWidth: 264 }, accent: '#f26b1d', hasSource: false, dataFolder: 'X', openCode: true, appName: 'Fire Open Code' })
  receive({ type: 'select', id: 'p1' })
  receive({ type: 'url', id: 'p1', url: 'http://127.0.0.1:5000/#t=first' })
  receive({ type: 'status', totalMemory: 0, statuses: { p1: { phase: 'running', agent: 'idle', memory: 0 } } })
})

describe("OpenCode's terminal", () => {
  it("keeps the cursor steady through OpenCode's redraws: a hide followed by a show is never painted", async () => {
    const term = terminals[0]!
    // A redraw: hide, draw, show - the hide is held back and the show cancels it.
    expect(term.sequence('l', 25)).toBe(true)
    expect(term.sequence('h', 25)).toBe(false)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(term.written).toEqual([])
    // A hide that stays: applied once the burst is over.
    expect(term.sequence('l', 25)).toBe(true)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(term.written).toEqual(['\x1b[?25l'])
    // Other private modes are left to xterm.
    expect(term.sequence('l', 1049)).toBe(false)
  })

  it('lets the browser paste on Ctrl+V, Shift+Insert and Ctrl+Shift+V instead of sending ^V to OpenCode', () => {
    const term = terminals[0]!
    expect(term.keyHandler?.({ type: 'keydown', key: 'v', ctrlKey: true })).toBe(false)
    expect(term.keyHandler?.({ type: 'keydown', key: 'V', ctrlKey: true, shiftKey: true })).toBe(false)
    expect(term.keyHandler?.({ type: 'keydown', key: 'Insert', shiftKey: true })).toBe(false)
    // Ordinary typing and Ctrl+C with nothing selected still reach OpenCode.
    expect(term.keyHandler?.({ type: 'keydown', key: 'a' })).toBe(true)
    expect(term.keyHandler?.({ type: 'keydown', key: 'c', ctrlKey: true })).toBe(true)
  })

  it('copies on Ctrl+C when text is selected, rather than interrupting OpenCode', () => {
    const term = terminals[0]!
    term.selection = 'some output'
    const copied: string[] = []
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: (text: string) => (copied.push(text), Promise.resolve()) } })
    expect(term.keyHandler?.({ type: 'keydown', key: 'c', ctrlKey: true })).toBe(false)
    expect(copied).toEqual(['some output'])
    expect(term.hasSelection()).toBe(false)
  })

  it("sends a pasted picture to the chat's page, and pastes the page's answer into OpenCode", async () => {
    const frame = frameOf('p1')!
    const delivered: { message: Record<string, unknown>; origin: string }[] = []
    Object.defineProperty(frame, 'contentWindow', { value: { postMessage: (message: Record<string, unknown>, origin: string) => delivered.push({ message, origin }) }, configurable: true })
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ready: true }, origin: 'http://127.0.0.1:5000', source: frame.contentWindow }))

    const picture = new File([new Uint8Array([137, 80, 78, 71])], 'shot.png', { type: 'image/png' })
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { items: [{ kind: 'file', type: 'image/png', getAsFile: () => picture }] } })
    document.querySelector('.pane[data-id="p1"] .oc-term')!.dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(true)
    // The picture is read by a FileReader: under a full parallel test run that takes longer than one short tick.
    for (let waited = 0; waited < 2000 && !delivered.some((d) => d.message['ask'] === 'opencodePasteImage'); waited += 20) await flush()
    const ask = delivered.find((d) => d.message['ask'] === 'opencodePasteImage')
    expect(ask?.message).toMatchObject({ source: 'sun', ask: 'opencodePasteImage', image: 'iVBORw==', mediaType: 'image/png' })
    expect(ask?.origin).toBe('http://127.0.0.1:5000')

    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', opencodePaste: 'C:\\drops\\images\\pasted-1.png' }, origin: 'http://127.0.0.1:5000', source: frame.contentWindow }))
    expect(terminals[0]!.pasted).toEqual(['C:\\drops\\images\\pasted-1.png'])
  })

  it('leaves a text paste to xterm', () => {
    const paste = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(paste, 'clipboardData', { value: { items: [{ kind: 'string', type: 'text/plain' }] } })
    document.querySelector('.pane[data-id="p1"] .oc-term')!.dispatchEvent(paste)
    expect(paste.defaultPrevented).toBe(false)
  })

  it('tells a newly started OpenCode the window size even when the terminal has not changed size', async () => {
    await flush()
    const before = sent.filter((m) => m.cmd === 'ptyResize').length
    receive({ type: 'ptyStarted', id: 'p1' })
    receive({ type: 'ptyStarted', id: 'p1' })
    expect(sent.filter((m) => m.cmd === 'ptyResize').length).toBe(before + 2)
    expect(sent.at(-1)).toMatchObject({ cmd: 'ptyResize', id: 'p1', cols: 120, rows: 40 })
  })

  it("opens OpenCode's own web page by default, behind the chat page's frame, in the window's mode and accent", async () => {
    localStorage.clear()
    await flush()
    const mark = sent.length
    receive({ type: 'ptyStarted', id: 'p1' })
    // Web is the default: the tab asks for its page as soon as OpenCode is up.
    expect(sent.slice(mark)).toContainEqual({ cmd: 'openCodeWeb', id: 'p1' })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    expect(pane.classList.contains('oc-web-on')).toBe(true)
    const chatPage = frameOf('p1')
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/s?auth_token=t' })
    const web = pane.querySelector('.oc-web iframe') as HTMLIFrameElement
    expect(web.src).toBe('http://127.0.0.1:47831/server/k/session/s?auth_token=t')
    // What opencode-web-theme.js reads inside the page: the window's mode and the codebase's accent.
    expect(web.name.startsWith('fire-open-code-theme:')).toBe(true)
    const theme = JSON.parse(web.name.slice('fire-open-code-theme:'.length)) as { scheme: string; accent: string }
    expect(theme.scheme).toMatch(/^(light|dark)$/)
    expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/)
    // The shell talks to the chat's page as the pane's first frame: that must still be the chat's page.
    expect(frameOf('p1')).toBe(chatPage)
    // The window turns dark: the same page is told, so nothing typed in it is lost, and its name says so for a reload.
    const told: Record<string, unknown>[] = []
    Object.defineProperty(web, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => told.push(message) } })
    receive({ type: 'settings', settings: { sleepMinutes: 30, unloadMinutes: 5, theme: theme.scheme === 'dark' ? 'light' : 'dark', accent: '#9333ea', sidebarWidth: 264 } })
    expect(pane.querySelector('.oc-web iframe')).toBe(web)
    // One accent: the window's, for the page as for the panel.
    const after = { scheme: theme.scheme === 'dark' ? 'light' : 'dark', accent: '#9333ea', muted: false }
    expect(told.at(-1)).toEqual({ fireOpenCodeTheme: after })
    expect(JSON.parse(web.name.slice('fire-open-code-theme:'.length))).toMatchObject(after)
    expect(frameOf('p1')).toBe(chatPage)
    // Terminal chosen: remembered, and the next OpenCode started opens on the terminal.
    ;(pane.querySelector('.oc-view-toggle') as HTMLButtonElement).click()
    expect(pane.classList.contains('oc-web-on')).toBe(false)
    expect(localStorage.getItem('fire-open-code:view')).toBe('terminal')
    const again = sent.length
    receive({ type: 'ptyStarted', id: 'p1' })
    expect(sent.slice(again)).not.toContainEqual({ cmd: 'openCodeWeb', id: 'p1' })
    localStorage.clear()
  })

  it("lets go of a hidden, idle chat's pages and brings both back as they were, never mixing up the two frames", async () => {
    localStorage.clear()
    const projects = [
      { id: 'p1', name: 'One', path: 'D:/one', chats: [], configMode: 'new', configFile: 'c' },
      { id: 'p2', name: 'Two', path: 'D:/two', chats: [], configMode: 'new', configFile: 'c' },
    ]
    receive({ type: 'projects', projects })
    receive({ type: 'url', id: 'p2', url: 'http://127.0.0.1:5001/#t=two' })
    const idle = { phase: 'running', agent: 'idle', memory: 0 }
    receive({ type: 'status', totalMemory: 0, statuses: { p1: idle, p2: idle } })
    await flush()
    receive({ type: 'ptyStarted', id: 'p1' })
    const address = 'http://127.0.0.1:47831/server/k/session/s?auth_token=t'
    receive({ type: 'opencodeWeb', id: 'p1', url: address })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    const chatPage = (): HTMLIFrameElement | null => pane.querySelector('.oc-side iframe')
    const openCodePage = (): HTMLIFrameElement | null => pane.querySelector('.oc-web iframe')
    expect(openCodePage()?.src).toBe(address)
    const later = Date.now() + 6 * 60_000
    const shellCheck = (): void => {
      const now = Date.now
      Date.now = () => later
      try {
        ;(window as unknown as { __parkIdlePages(): void }).__parkIdlePages()
      } finally {
        Date.now = now
      }
    }
    // The shell lets go of the chat's own page alone (its own check, its own clock): shown again, the chat's page comes
    // back in the side panel and OpenCode's frame - now the pane's first - is not taken for it.
    receive({ type: 'select', id: 'p2' })
    await flush()
    shellCheck()
    expect(chatPage()).toBeNull()
    expect(openCodePage()?.src).toBe(address)
    receive({ type: 'select', id: 'p1' })
    await flush()
    expect(openCodePage()?.src).toBe(address)
    expect(chatPage()?.src).toBe('http://127.0.0.1:5000/#t=first')
    expect(pane.querySelectorAll('iframe').length).toBe(2)
    // OpenCode's page: never while replying; let go once idle and out of sight long enough; the chat on screen keeps it.
    receive({ type: 'select', id: 'p2' })
    await flush()
    const oc = (window as unknown as { __oc: { parkIdleWebPages(now: number): void } }).__oc
    receive({ type: 'status', totalMemory: 0, statuses: { p1: { ...idle, agent: 'busy' }, p2: idle } })
    oc.parkIdleWebPages(later)
    expect(openCodePage()).not.toBeNull()
    receive({ type: 'status', totalMemory: 0, statuses: { p1: idle, p2: idle } })
    oc.parkIdleWebPages(later)
    expect(openCodePage()).toBeNull()
    shellCheck()
    expect(chatPage()).toBeNull()
    // Shown again: the same OpenCode address and the chat's page.
    receive({ type: 'select', id: 'p1' })
    await flush()
    expect(openCodePage()?.src).toBe(address)
    expect(chatPage()?.src).toBe('http://127.0.0.1:5000/#t=first')
    expect(pane.querySelectorAll('iframe').length).toBe(2)
    localStorage.clear()
  })

  it('shows the terminal for OpenCode 1.x, which has no web page, without changing what other tabs open in', async () => {
    localStorage.clear()
    await flush()
    receive({ type: 'ptyStarted', id: 'p1' })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    receive({ type: 'opencodeWeb', id: 'p1', error: 'The web page needs OpenCode 2; this tab runs OpenCode 1.x.', unsupported: true })
    expect(pane.classList.contains('oc-web-on')).toBe(false)
    expect((pane.querySelector('.oc-view-toggle') as HTMLButtonElement).hidden).toBe(true)
    expect(localStorage.getItem('fire-open-code:view')).toBeNull()
  })

  it('shows OpenCode 2 as soon as its server answers, and starts its terminal only when that is looked at', async () => {
    localStorage.clear()
    await flush()
    const pane = document.querySelector('.pane[data-id="p1"]')!
    const mark = sent.length
    receive({ type: 'opencodeUp', id: 'p1' })
    expect(sent.slice(mark)).toContainEqual({ cmd: 'openCodeWeb', id: 'p1' })
    expect(sent.slice(mark).some((m) => m.cmd === 'ptyOpen')).toBe(false)
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/s' })
    const web = pane.querySelector('.oc-web iframe')
    ;(pane.querySelector('.oc-view-toggle') as HTMLButtonElement).click()
    expect(sent.at(-1)).toEqual({ cmd: 'ptyOpen', id: 'p1' })
    receive({ type: 'ptyStarted', id: 'p1' })
    // The page stays as it was: its server is the same one.
    expect(pane.querySelector('.oc-web iframe')).toBe(web)
    ;(pane.querySelector('.oc-view-toggle') as HTMLButtonElement).click()
    ;(pane.querySelector('.oc-view-toggle') as HTMLButtonElement).click()
    expect(sent.filter((m) => m.cmd === 'ptyOpen')).toHaveLength(1)
    localStorage.clear()
  })

  it('lays its buttons over OpenCode rather than in a strip, and names the panel Fire Code', () => {
    const pane = document.querySelector('.pane[data-id="p1"]')!
    const buttons = [...pane.querySelectorAll('.oc-buttons button')]
    expect(buttons.map((b) => b.className.split(' ')[0])).toEqual(['oc-new-session', 'oc-handoff', 'oc-strategy', 'oc-files', 'oc-sound', 'oc-view-toggle', 'oc-side-toggle'])
    // Icons, each saying what it does when hovered (asked for: "convert those firecode, terminal buttons as icon buttons").
    for (const button of buttons) {
      expect(button.querySelector('svg')).not.toBeNull()
      expect(button.textContent).toBe('')
      expect(button.getAttribute('title')?.length ?? 0).toBeGreaterThan(10)
    }
    expect(buttons.at(-1)?.getAttribute('title')).toMatch(/^Fire Code beside OpenCode/)
    const css = fs.readFileSync(path.join(ui, 'shell.css'), 'utf8')
    expect(/\.oc-buttons\s*\{[^}]*position:\s*absolute/.test(css)).toBe(true)
  })

  it('asks the chat\'s host for a new session, a handoff and the Strategy window', async () => {
    await flush()
    const chatPage = frameOf('p1')!
    const asked: Record<string, unknown>[] = []
    Object.defineProperty(chatPage, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => asked.push(message) } })
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ready: true }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    const pane = document.querySelector('.pane[data-id="p1"]')!
    for (const name of ['oc-new-session', 'oc-handoff', 'oc-strategy']) {
      const button = pane.querySelector<HTMLButtonElement>(`.oc-buttons .${name}`)!
      button.disabled = false
      button.click()
    }
    // The page is also sent its appearance when it says it is ready; only the asks matter here.
    const asks = asked.filter((m) => m.ask !== undefined)
    expect(asks.map((m) => m.ask)).toEqual(['openCodeNewSession', 'openCodeHandoff', 'openStrategyWindow'])
    expect(asks.every((m) => m.source === 'sun')).toBe(true)
  })

  it("shows a handoff's progress on the tab, without opening the panel, and opens the new conversation's page when told", async () => {
    await flush()
    const chatPage = frameOf('p1')!
    const asked: Record<string, unknown>[] = []
    Object.defineProperty(chatPage, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => asked.push(message) } })
    const fromPage = (data: Record<string, unknown>): void => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ...data }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    }
    fromPage({ ready: true })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    const handoff = pane.querySelector<HTMLButtonElement>('.oc-buttons .oc-handoff')!
    handoff.disabled = false
    handoff.click()
    // Reported: the button opened the Fire Code panel and nothing else seemed to happen.
    expect(pane.classList.contains('oc-side-open')).toBe(false)
    const notice = pane.querySelector<HTMLElement>('.oc-notice')!
    fromPage({ handoff: { phase: 'writing', written: 1200, message: '' } })
    expect(notice.hidden).toBe(false)
    expect(notice.textContent).toContain('Writing the handoff')
    expect(notice.textContent).toContain(`${(1200).toLocaleString()} characters`)
    expect(notice.classList.contains('oc-notice-top')).toBe(true)
    expect(notice.querySelector('.oc-spinner')).not.toBeNull()
    notice.querySelector<HTMLButtonElement>('button')!.click()
    expect(asked.filter((m) => m.ask !== undefined).map((m) => m.ask)).toEqual(['openCodeHandoff', 'cancelHandoff'])
    fromPage({ handoff: { phase: 'failed', written: 0, message: 'OpenCode is still replying. Wait for it to finish, then try again.' } })
    expect(notice.textContent).toContain('OpenCode is still replying')
    // The host names the new conversation at once: the page goes there without waiting for OpenCode to restart.
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/new?auth_token=t' })
    expect(pane.querySelector<HTMLIFrameElement>('.oc-web iframe')?.src).toBe('http://127.0.0.1:47831/server/k/session/new?auth_token=t')
  })

  it("opens the Files list in the panel, and puts a mentioned file into OpenCode's box", async () => {
    localStorage.clear()
    await flush()
    const chatPage = frameOf('p1')!
    const asked: Record<string, unknown>[] = []
    Object.defineProperty(chatPage, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => asked.push(message) } })
    const fromPage = (data: Record<string, unknown>): void => {
      window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ...data }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    }
    fromPage({ ready: true })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    pane.querySelector<HTMLButtonElement>('.oc-buttons .oc-files')!.click()
    expect(pane.classList.contains('oc-side-open')).toBe(true)
    expect(asked.filter((m) => m.ask !== undefined).map((m) => m.ask)).toEqual(['showFiles'])
    // OpenCode's web page is up: the mention is typed into its box.
    receive({ type: 'ptyStarted', id: 'p1' })
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/s?auth_token=t' })
    const web = pane.querySelector('.oc-web iframe') as HTMLIFrameElement
    const told: Record<string, unknown>[] = []
    Object.defineProperty(web, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => told.push(message) } })
    fromPage({ opencodeMention: 'src/My Report.md' })
    expect(told).toContainEqual({ fireOpenCodePrefill: '@"src/My Report.md" ' })
    fromPage({ opencodeMention: 'src/app.ts' })
    expect(told).toContainEqual({ fireOpenCodePrefill: '@src/app.ts ' })
    localStorage.clear()
  })

  it('draws Fire Open Code\'s mark on the panel button', () => {
    const toggle = document.querySelector('.pane[data-id="p1"] .oc-side-toggle svg')!
    expect(toggle.querySelector('path[fill="#F97316"]')).not.toBeNull()
  })

  it('does not mark the panel button when the Anti Hallucinator speaks, and opening the panel clears it and any full-window strategy', async () => {
    await flush()
    const toggle = document.querySelector<HTMLButtonElement>('.pane[data-id="p1"] .oc-side-toggle')!
    if (toggle.closest('.pane')?.classList.contains('oc-side-open')) toggle.click()
    const chatPage = frameOf('p1')!
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', observerNote: true }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    // Asked for: its notes go to OpenCode only, nothing on screen.
    expect(toggle.classList.contains('oc-has-notes')).toBe(false)
    // Reported: the codebases and tabs were gone after the panel was closed over a full-window strategy.
    document.body.classList.add('strategy-focus')
    toggle.click()
    expect(toggle.classList.contains('oc-has-notes')).toBe(false)
    expect(document.body.classList.contains('strategy-focus')).toBe(false)
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', strategyWindow: true }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    expect(document.body.classList.contains('strategy-focus')).toBe(false)
    toggle.click()
  })

  it("asks the chat's host about a picture given to OpenCode's web page, and gives the page the answer", async () => {
    localStorage.clear()
    await flush()
    const chatPage = frameOf('p1')!
    const asked: Record<string, unknown>[] = []
    Object.defineProperty(chatPage, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => asked.push(message) } })
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', ready: true }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    receive({ type: 'opencodeUp', id: 'p1' })
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/s' })
    const web = document.querySelector('.pane[data-id="p1"] .oc-web iframe') as HTMLIFrameElement
    const told: Record<string, unknown>[] = []
    Object.defineProperty(web, 'contentWindow', { configurable: true, value: { postMessage: (message: Record<string, unknown>) => told.push(message), focus() {} } })
    const give = (origin: string): boolean => window.dispatchEvent(new MessageEvent('message', { data: { fireOpenCodePicture: { id: 'a1', image: 'iVBO', mediaType: 'image/png', model: 'glm-5.3' } }, origin, source: web.contentWindow }))
    give('http://127.0.0.1:1')
    expect(asked.some((m) => m['ask'] === 'opencodePasteImage')).toBe(false)
    give('http://127.0.0.1:47831')
    expect(asked.at(-1)).toEqual({ source: 'sun', ask: 'opencodePasteImage', image: 'iVBO', mediaType: 'image/png', web: { id: 'a1', model: 'glm-5.3' } })
    window.dispatchEvent(new MessageEvent('message', { data: { source: 'light-code', opencodePaste: '[pasted picture: C:/d/p.png]', opencodePasteFor: 'a1', native: false }, origin: 'http://127.0.0.1:5000', source: chatPage.contentWindow }))
    expect(told.at(-1)).toEqual({ fireOpenCodePicture: { id: 'a1', text: '[pasted picture: C:/d/p.png]', native: false } })
    // The terminal underneath got nothing.
    expect(terminals[0]!.pasted).toEqual([])
  })

  it('mutes OpenCode in every chat and remembers it, and keeps the preferences chosen in its page', async () => {
    localStorage.clear()
    await flush()
    receive({ type: 'opencodeUp', id: 'p1' })
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47831/server/k/session/s' })
    const pane = document.querySelector('.pane[data-id="p1"]')!
    const web = pane.querySelector('.oc-web iframe') as HTMLIFrameElement
    const told: Record<string, unknown>[] = []
    const page = { postMessage: (message: Record<string, unknown>) => told.push(message), focus() {} }
    Object.defineProperty(web, 'contentWindow', { configurable: true, value: page })
    ;(pane.querySelector('.oc-sound') as HTMLButtonElement).click()
    const menu = (): HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.menu button')]
    menu().find((b) => b.textContent?.startsWith('Mute'))!.click()
    expect((told.at(-1)?.['fireOpenCodeTheme'] as { muted: boolean }).muted).toBe(true)
    expect(localStorage.getItem('fire-open-code:muted')).toBe('1')
    ;(pane.querySelector('.oc-sound') as HTMLButtonElement).click()
    expect(menu()[0]?.textContent).toContain('Unmute')
    menu().find((b) => b.textContent?.startsWith('Choose'))!.click()
    expect(told.at(-1)).toEqual({ fireOpenCodeSettings: true })

    const keep = (key: string, value: string, origin: string, source: unknown): boolean =>
      window.dispatchEvent(new MessageEvent('message', { data: { fireOpenCodeKept: { key, value } }, origin, source: source as Window }))
    keep('settings.v3', '{"sounds":{"agentEnabled":false}}', 'http://127.0.0.1:47831', page)
    expect(localStorage.getItem('fire-open-code:web:settings.v3')).toBe('{"sounds":{"agentEnabled":false}}')
    // Not from another page, and not any key it likes.
    keep('settings.v3', 'x', 'http://127.0.0.1:1', page)
    keep('settings.v3', 'x', 'http://127.0.0.1:47831', {})
    keep('fire-open-code:view', 'terminal', 'http://127.0.0.1:47831', page)
    expect(localStorage.getItem('fire-open-code:web:settings.v3')).toBe('{"sounds":{"agentEnabled":false}}')
    expect(localStorage.getItem('fire-open-code:web:fire-open-code:view')).toBeNull()
    // The next start's page begins with them.
    receive({ type: 'opencodeUp', id: 'p1' })
    receive({ type: 'opencodeWeb', id: 'p1', url: 'http://127.0.0.1:47999/server/k/session/s' })
    const next = pane.querySelector('.oc-web iframe') as HTMLIFrameElement
    expect(JSON.parse(next.name.slice('fire-open-code-theme:'.length))).toMatchObject({ muted: true, kept: { 'settings.v3': '{"sounds":{"agentEnabled":false}}' } })
    localStorage.clear()
  })
})
