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
})
