// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ThinkingSlider } from './ThinkingSlider.js'

/**
 * The Thinking control beside the model picker. Asked for: "a vertical slider (shown when the user clicks a button) to
 * choose the thinking effort for that model".
 */

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

type Level = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
const LEVELS: Level[] = ['off', 'low', 'medium', 'high']
const ON_OFF: Level[] = ['off', 'high']

function render(control: 'levels' | 'onoff' | Level[], level: Level | undefined, chosen: (string | null)[], disabled = false): void {
  const steps = Array.isArray(control) ? control : control === 'levels' ? LEVELS : ON_OFF
  act(() => {
    root.render(<ThinkingSlider steps={steps} level={level} busy={disabled} onChange={(value) => chosen.push(value)} />)
  })
}

const button = (): HTMLButtonElement => container.querySelector('button[aria-label="Thinking"]')!
const slider = (): HTMLInputElement | null => container.querySelector('input[type="range"]')

describe('the Thinking slider', () => {
  it('shows the level on a button and opens a vertical slider on click', () => {
    const chosen: (string | null)[] = []
    render('levels', 'medium', chosen)
    expect(button().textContent).toBe('Thinking: Medium')
    expect(slider()).toBeNull()
    act(() => button().click())
    expect(slider()?.max).toBe('3')
    expect(slider()?.value).toBe('2')
    expect(slider()?.style.writingMode).toBe('vertical-lr')
    act(() => {
      const input = slider()!
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, '3')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(chosen).toEqual(['high'])
  })

  it('offers only Off and On for a model that switches thinking on or off', () => {
    const chosen: (string | null)[] = []
    render('onoff', 'high', chosen)
    expect(button().textContent).toBe('Thinking: On')
    act(() => button().click())
    expect(slider()?.max).toBe('1')
    const labels = [...container.querySelectorAll('[role="dialog"] button')].map((b) => b.textContent)
    expect(labels).toContain('Off')
    expect(labels).toContain('On')
    expect(labels).not.toContain('Medium')
  })

  // Asked for: "show more options to increase the effort ... according to how the model name starts with".
  it('offers a family’s own levels, by name, and shows a level it lacks as the nearest', () => {
    const chosen: (string | null)[] = []
    render(['low', 'high', 'max'], 'medium', chosen)
    expect(button().textContent).toBe('Thinking: High')
    act(() => button().click())
    const labels = [...container.querySelectorAll('[role="dialog"] button')].map((b) => b.textContent)
    expect(labels).toEqual(['Low', 'High', 'Max', 'Model default'])
    expect(slider()?.max).toBe('2')
    act(() => [...container.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === 'Max')!.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    expect(chosen).toEqual(['max'])
    render(['minimal', 'low', 'medium', 'high'], 'minimal', [])
    expect(button().textContent).toBe('Thinking: Minimal')
    render(['low', 'medium', 'high', 'xhigh'], 'xhigh', [])
    expect(button().textContent).toBe('Thinking: Extra high')
  })

  it('can go back to the model default, which sends nothing', () => {
    const chosen: (string | null)[] = []
    render('levels', 'low', chosen)
    act(() => button().click())
    const reset = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Model default')!
    act(() => reset.click())
    expect(chosen).toEqual([null])
    expect(slider()).toBeNull()
  })

  it('says Default when nothing is set, and cannot be opened during a reply', () => {
    render('levels', undefined, [], true)
    expect(button().textContent).toBe('Thinking: Default')
    expect(button().disabled).toBe(true)
    expect(button().title).toContain('A reply is running')
  })
})
