// @vitest-environment jsdom
/**
 * The script WebView2 runs inside OpenCode's web page (opencode-web-theme.js), run here in a frame's own globals.
 * Reported: Enter made a new line instead of sending, and a sound nobody could turn off.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const script = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'opencode-web-theme.js'), 'utf8')

/** The script runs once in a real page; here several share one document, so each run's leftovers are taken back first. */
const realSetItem = Storage.prototype.setItem
let observers: MutationObserver[] = []
class Observer extends MutationObserver {
  constructor(callback: MutationCallback) {
    super(callback)
    observers.push(this)
  }
}

interface Page {
  box: HTMLElement
  keys: KeyboardEvent[]
  played: string[]
  queries: string[]
  posted: { message: Record<string, unknown>; origin: string }[]
  say(message: unknown, origin?: string): void
}

/** This jsdom window stands in for the frame: `window.top` and the parent are stand-ins, the rest is real. */
function open(name: string, hostname = '127.0.0.1'): Page {
  observers.forEach((observer) => observer.disconnect())
  observers = []
  Storage.prototype.setItem = realSetItem
  localStorage.clear()
  document.body.innerHTML = '<div data-component="composer-editor" contenteditable="true"></div><p id="other" contenteditable="true"></p>'
  document.documentElement.removeAttribute('style')
  const page: Page = { box: document.querySelector('[data-component="composer-editor"]')!, keys: [], played: [], queries: [], posted: [], say: () => undefined }
  const parent = { postMessage: (message: Record<string, unknown>, origin: string) => page.posted.push({ message, origin }) }
  page.box.addEventListener('keydown', (event) => page.keys.push(event))
  const listeners: ((event: unknown) => void)[] = []
  const fake = new Proxy(window, {
    get(target, key) {
      if (key === 'top') return {}
      if (key === 'parent') return parent
      if (key === 'name') return name
      if (key === 'addEventListener')
        return (type: string, listener: (event: unknown) => void, options: unknown) => (type === 'message' ? listeners.push(listener) : target.addEventListener(type, listener as EventListener, options as boolean))
      const value = Reflect.get(target, key) as unknown
      return typeof value === 'function' && key !== 'CSSStyleSheet' && !/^[A-Z]/.test(String(key)) ? (value as (...a: unknown[]) => unknown).bind(target) : value
    },
    set(target, key, value) {
      if (key !== 'name') Reflect.set(target, key, value)
      return true
    },
  })
  window.matchMedia = ((query: string) => (page.queries.push(query), { matches: query !== 'not all' })) as unknown as typeof window.matchMedia
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    page.played.push(this.tagName)
    return Promise.resolve()
  }
  // `this.isConnected` and the prototypes are the real ones; only window and location are swapped.
  new Function('window', 'location', 'MutationObserver', script)(fake, { hostname, pathname: '/' }, Observer)
  page.say = (message, origin = 'http://sun.localhost') => listeners.forEach((listener) => listener({ data: message, origin, source: parent }))
  return page
}

const named = (theme: Record<string, unknown>): string => `fire-open-code-theme:${JSON.stringify(theme)}`
const enterAsNewLine = (target: Element, inputType = 'insertParagraph'): InputEvent => {
  const event = new InputEvent('beforeinput', { inputType, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

describe("the script in OpenCode's web page", () => {
  it('does nothing in any other page', () => {
    const before = window.matchMedia
    expect(open('someone-elses-frame').queries).toEqual([])
    expect(document.documentElement.style.length).toBe(0)
    open(named({ scheme: 'dark', accent: '#ff0000' }), 'example.com')
    expect(localStorage.getItem('opencode-color-scheme')).toBeNull()
    window.matchMedia = before
  })

  it('makes Enter send: a new line by Enter is turned back into Enter, Shift+Enter is left alone', () => {
    const page = open(named({ scheme: 'light', accent: '#f26b1d' }))
    // OpenCode swaps the two on a touch-first device; it is told this is not one.
    expect(window.matchMedia('(hover: none) and (pointer: coarse)').matches).toBe(false)
    expect(window.matchMedia('(min-width: 1px)').matches).toBe(true)
    expect(enterAsNewLine(page.box).defaultPrevented).toBe(true)
    expect(page.keys.map((k) => [k.key, k.shiftKey])).toEqual([['Enter', false]])
    expect(enterAsNewLine(page.box, 'insertLineBreak').defaultPrevented).toBe(false)
    expect(enterAsNewLine(document.querySelector('#other')!).defaultPrevented).toBe(false)
    expect(page.keys).toHaveLength(1)
  })

  it('follows mute while the page runs, for its sounds only', async () => {
    const page = open(named({ scheme: 'light', accent: '#f26b1d', muted: true }))
    await document.createElement('audio').play()
    expect(page.played).toEqual([])
    const video = document.createElement('video')
    await video.play()
    page.say({ fireOpenCodeTheme: { scheme: 'light', accent: '#f26b1d', muted: false } })
    await document.createElement('audio').play()
    expect(page.played).toEqual(['VIDEO', 'AUDIO'])
    // Only the window may say so.
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', muted: true } }, 'http://evil.example')
    await document.createElement('audio').play()
    expect(page.played).toHaveLength(3)
  })

  it('follows the font size and families chosen in the window, and goes back when they are cleared', () => {
    // OpenCode's own sheet as it is shaped: text in pixels, spacing in rem.
    const own = document.createElement('style')
    own.textContent = ':root{--font-size-base:14px;--spacing:.25rem}.msg{font-size:13px;line-height:20px;padding:1rem}@media (min-width:1px){.big{font-size:16px !important}}'
    document.head.append(own)
    const page = open(named({ scheme: 'dark', accent: '#f26b1d' }))
    const root = document.documentElement.style
    const rules = (own.sheet as CSSStyleSheet).cssRules
    const msg = (rules[1] as CSSStyleRule).style
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', font: { size: 15.6, family: 'Segoe UI";}x{', codeFamily: 'Cascadia Code' } } })
    // Text grows; the page is not zoomed (spacing and the root size stay).
    expect(root.getPropertyValue('font-size')).toBe('')
    expect(msg.getPropertyValue('font-size')).toBe('15.6px')
    expect(msg.getPropertyValue('line-height')).toBe('24px')
    expect(msg.getPropertyValue('padding')).toBe('1rem')
    expect((rules[0] as CSSStyleRule).style.getPropertyValue('--font-size-base').trim()).toBe('16.8px')
    expect((rules[0] as CSSStyleRule).style.getPropertyValue('--spacing').trim()).toBe('.25rem')
    const big = ((rules[2] as CSSMediaRule).cssRules[0] as CSSStyleRule).style
    expect(big.getPropertyValue('font-size')).toBe('19.2px')
    expect(big.getPropertyPriority('font-size')).toBe('important')
    expect(root.getPropertyValue('--oc-font-sans')).toBe('"Segoe UIx", system-ui, sans-serif')
    expect(root.getPropertyValue('--oc-font-mono')).toContain('"Cascadia Code"')
    // A smaller size is worked out from OpenCode's value, not from the last one.
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', font: { size: 11.7 } } })
    expect(msg.getPropertyValue('font-size')).toBe('11.7px')
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', font: {} } })
    expect(msg.getPropertyValue('font-size')).toBe('13px')
    expect(msg.getPropertyValue('line-height')).toBe('20px')
    expect(root.getPropertyValue('--oc-font-sans')).toBe('')
    own.remove()
  })

  it('keeps its own header icons clear of the window buttons, by their measured width', () => {
    const page = open(named({ scheme: 'dark', accent: '#f26b1d' }))
    const root = document.documentElement.style
    expect(root.getPropertyValue('--fire-buttons-inset')).toBe('')
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', inset: 247.4 } })
    expect(root.getPropertyValue('--fire-buttons-inset')).toBe('247px')
    // Nonsense is ignored rather than pushing the icons off the page.
    page.say({ fireOpenCodeTheme: { scheme: 'dark', accent: '#f26b1d', inset: 99999 } })
    expect(root.getPropertyValue('--fire-buttons-inset')).toBe('247px')
  })

  it('starts with the preferences kept by the window and hands it later changes', () => {
    const page = open(named({ scheme: 'dark', accent: '#f26b1d', kept: { 'settings.v3': '{"a":1}', 'opencode.global.dat:language': 'not json', other: '{}' } }))
    expect(localStorage.getItem('settings.v3')).toBe('{"a":1}')
    expect(localStorage.getItem('opencode.global.dat:language')).toBeNull()
    expect(localStorage.getItem('other')).toBeNull()
    expect(localStorage.getItem('opencode-color-scheme')).toBe('dark')
    expect(page.posted).toEqual([])
    localStorage.setItem('settings.v3', '{"a":2}')
    localStorage.setItem('draft', 'text')
    expect(page.posted).toEqual([{ message: { fireOpenCodeKept: { key: 'settings.v3', value: '{"a":2}' } }, origin: 'http://sun.localhost' }])
  })

  /** Types `text` into the box with the caret at its end, as the page would see it. */
  const typed = (page: Page, text: string): void => {
    page.box.textContent = text
    document.getSelection()!.collapse(page.box.firstChild, text.length)
    page.box.dispatchEvent(new InputEvent('input', { bubbles: true }))
  }
  const press = (page: Page, key: string): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
    page.box.dispatchEvent(event)
    return event
  }
  const asksOf = (page: Page): { id: string; kind: string; query: string }[] => page.posted.flatMap((p) => (p.message['fireOpenCodeSuggest'] !== undefined ? [p.message['fireOpenCodeSuggest'] as { id: string; kind: string; query: string }] : []))
  const rows = (): string[] => [...document.querySelectorAll('#fire-picker [role="option"]')].map((r) => `${r.getAttribute('aria-selected') === 'true' ? '>' : ''}${r.querySelector('b')?.textContent ?? ''}`)
  const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 90))

  it("shows a pasted picture's thumbnail beside its line, in the conversation and above the box, kept across page loads", async () => {
    const src = 'data:image/jpeg;base64,AAAA'
    const page = open(named({ scheme: 'dark', accent: '#f26b1d', kept: { 'fire-open-code:thumbs': JSON.stringify([{ path: 'C:\\drops\\shot.png', src }]) } }))
    const said = document.createElement('p')
    said.textContent = 'What is wrong here? [pasted picture: C:\\drops\\shot.png]'
    document.body.append(said)
    await new Promise((resolve) => setTimeout(resolve, 450))
    const strip = said.nextElementSibling as HTMLElement
    expect(strip.classList.contains('fire-thumbs')).toBe(true)
    expect(strip.querySelector('img')?.getAttribute('src')).toBe(src)
    expect(strip.querySelector('figcaption')?.textContent).toBe('shot.png')
    // The box: the picture its text names stands above it while it is written.
    page.box.textContent = 'and this [pasted picture: C:\\drops\\shot.png]'
    page.box.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(document.querySelector('#fire-composer-thumbs img')?.getAttribute('src')).toBe(src)
    // A picture with no thumbnail kept is left as its line.
    const other = document.createElement('p')
    other.textContent = '[pasted picture: C:\\drops\\unknown.png]'
    document.body.append(other)
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(other.nextElementSibling?.classList.contains('fire-thumbs') ?? false).toBe(false)
  })

  it('lists the specialists for # and puts the chosen one in the box, without sending', async () => {
    const page = open(named({ scheme: 'light', accent: '#f26b1d' }))
    const inserted: string[] = []
    document.execCommand = (command: string, _ui?: boolean, value?: string) => (inserted.push(`${command}:${String(value)}:${String(document.getSelection())}`), true)
    typed(page, 'please ask #')
    await pause()
    expect(asksOf(page)).toMatchObject([{ kind: '#', query: '' }])
    page.say({ fireOpenCodeSuggestions: { id: asksOf(page)[0]!.id, items: [{ value: '#tester', note: 'Tester' }, { value: '#reviewer', note: 'Reviewer' }] } })
    expect(rows()).toEqual(['>#tester', '#reviewer'])
    press(page, 'ArrowDown')
    expect(rows()).toEqual(['#tester', '>#reviewer'])
    page.keys.length = 0
    expect(press(page, 'Enter').defaultPrevented).toBe(true)
    // OpenCode never saw that Enter, so nothing was sent.
    expect(page.keys).toEqual([])
    expect(inserted).toEqual(['insertText:#reviewer :#'])
    expect(rows()).toEqual([])
  })

  it('keeps the list open inside a codebase, and Escape puts it away until the text changes', async () => {
    const page = open(named({ scheme: 'light', accent: '#f26b1d' }))
    const inserted: string[] = []
    document.execCommand = (_command: string, _ui?: boolean, value?: string) => (inserted.push(String(value)), true)
    typed(page, '@cod')
    await pause()
    page.say({ fireOpenCodeSuggestions: { id: asksOf(page)[0]!.id, items: [{ value: '@codebase-2:', note: 'Another codebase' }] } })
    press(page, 'Tab')
    expect(inserted).toEqual(['@codebase-2:'])
    typed(page, '@codebase-2:')
    await pause()
    page.say({ fireOpenCodeSuggestions: { id: asksOf(page).at(-1)!.id, items: [{ value: '@codebase-2:src/a.ts', note: '' }] } })
    expect(document.documentElement.getAttribute('data-fire-picker')).toBe('alone')
    press(page, 'Escape')
    expect(rows()).toEqual([])
    expect(asksOf(page)).toHaveLength(2)
  })

  it('leaves ordinary text alone, and an answer that came too late', async () => {
    const page = open(named({ scheme: 'light', accent: '#f26b1d' }))
    typed(page, 'mail me@example.com and issue C#')
    await pause()
    expect(asksOf(page)).toEqual([])
    typed(page, '#t')
    await pause()
    typed(page, 'done ')
    page.say({ fireOpenCodeSuggestions: { id: asksOf(page)[0]!.id, items: [{ value: '#tester', note: '' }] } })
    expect(rows()).toEqual([])
    expect(press(page, 'Enter').defaultPrevented).toBe(false)
  })

  it('saves a drawn diagram as an SVG other programs can read: its colours written out, on white', async () => {
    const page = open(named({ scheme: 'dark', accent: '#f26b1d' }))
    const block = document.createElement('div')
    block.setAttribute('data-component', 'markdown-code')
    block.innerHTML =
      '<div data-component="markdown-mermaid"><svg viewBox="0 0 100 50" style="max-width:100%;--_fg:var(--pele-fg,#1f1f1f);--_s:var(--pele-surface,#f3f3f3);color:var(--_fg)"><text class="pele-title" fill="var(--_fg)">Q1 Sales</text><rect fill="var(--_s)" style="rx:var(--_r,4px)"></rect></svg></div>'
    document.body.append(block)
    block.querySelector('rect')!.dispatchEvent(new Event('pointerover', { bubbles: true }))
    // The last: earlier runs of the script in this shared document put up bars of their own.
    ;[...document.querySelectorAll<HTMLButtonElement>('#fire-picture button')].filter((b) => b.textContent === 'SVG').at(-1)!.click()
    await expect.poll(() => page.posted.some((p) => 'fireOpenCodeSave' in p.message)).toBe(true)
    const saved = page.posted.find((p) => 'fireOpenCodeSave' in p.message)!
    expect(saved.origin).toBe('http://sun.localhost')
    const { name, base64 } = saved.message['fireOpenCodeSave'] as { name: string; base64: string }
    const svg = atob(base64)
    expect(name).toBe('q1-sales.svg')
    expect(svg).not.toContain('var(')
    expect(svg).toContain('fill="#1f1f1f"')
    expect(svg).toContain('fill="#ffffff"')
    expect(svg).toContain('viewBox="-16 -16 132 82"')
  })

  it("draws the page in the window's own ground, dark and light, and follows a change", () => {
    const page = open(named({ scheme: 'dark', accent: '#f26b1d' }))
    const ground = (): string => document.documentElement.style.getPropertyValue('--v2-background-bg-base')
    const shell = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'shell.css'), 'utf8')
    expect(ground()).toBe('#161616')
    // The same colour the window's stylesheet uses there.
    expect(shell).toContain('--surface: #161616')
    page.say({ fireOpenCodeTheme: { scheme: 'light', accent: '#f26b1d' } })
    expect(ground()).toBe('#ffffff')
  })
})
