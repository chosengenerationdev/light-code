// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Transport } from '@light-code/core/browser'

import { FontSection } from './FontSection.js'
import { fs } from '../theme.js'

/**
 * Settings -> Appearance -> Text. Asked for: "provide a way to increase or set font size, along to choose custom font
 * based on available fonts in the system".
 */

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  document.documentElement.removeAttribute('style')
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function transport(): { transport: Transport; posted: Record<string, unknown>[]; deliver: (message: unknown) => void } {
  const posted: Record<string, unknown>[] = []
  const listeners: ((message: unknown) => void)[] = []
  return {
    posted,
    deliver: (message) => act(() => listeners.forEach((listener) => listener(message))),
    transport: {
      post: (message: unknown) => posted.push(message as Record<string, unknown>),
      onMessage: (listener: (message: unknown) => void) => {
        listeners.push(listener)
        return () => listeners.splice(listeners.indexOf(listener), 1)
      },
    } as unknown as Transport,
  }
}

describe('text size and fonts', () => {
  it('asks for the fonts on this machine, makes text larger at once, and saves it', () => {
    const t = transport()
    act(() => root.render(<FontSection transport={t.transport} font={undefined} />))
    expect(t.posted).toContainEqual({ type: 'requestSystemFonts' })
    const larger = container.querySelector('button[aria-label="Larger text"]') as HTMLButtonElement
    act(() => larger.click())
    expect(t.posted).toContainEqual({ type: 'setFont', size: 14 })
    // Shown before the host answers: every size in the panel is scaled by this one variable.
    expect(document.documentElement.style.getPropertyValue('--lc-font-scale')).toBe(String(Math.round((14 / 13) * 1000) / 1000))
    expect(fs(13)).toBe('calc(13px * var(--lc-font-scale, 1))')
  })

  it('offers the installed fonts, filtered as you type, and sets the one chosen', () => {
    const t = transport()
    act(() => root.render(<FontSection transport={t.transport} font={undefined} />))
    t.deliver({ type: 'systemFonts', families: ['Arial', 'Cascadia Code', 'Consolas', 'Segoe UI'] })
    expect(container.textContent).toContain('4 fonts on this machine')
    const input = container.querySelector('#font-family') as HTMLInputElement
    act(() => {
      input.focus()
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'cas')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const options = [...container.querySelectorAll('[role="option"]')].map((node) => node.textContent)
    expect(options).toEqual(['Cascadia Code'])
    act(() => container.querySelector('[role="option"]')?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(t.posted).toContainEqual({ type: 'setFont', family: 'Cascadia Code' })
    expect(document.documentElement.style.getPropertyValue('--lc-font-family')).toContain('"Cascadia Code"')
  })

  it('says which app owns the fonts when Fire Code sets them for every chat', () => {
    const t = transport()
    act(() => root.render(<FontSection transport={t.transport} font={{ size: 15 }} appearanceFrom="Fire Code" />))
    expect(container.textContent).toContain('applies to every chat in Fire Code')
    expect(container.textContent).toContain('Default (13)')
  })
})
