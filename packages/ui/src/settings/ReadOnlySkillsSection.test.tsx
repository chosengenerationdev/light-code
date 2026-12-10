// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ReadOnlySkillsSection } from './ReadOnlySkillsSection.js'

/** Asked for: read-only skills from a folder, a shared folder, or an index on any search connection. */
let container: HTMLDivElement
let root: Root
const sent: { type: string; [key: string]: unknown }[] = []
let deliver: (message: unknown) => void = () => undefined
const transport = {
  post: (message: { type: string }) => sent.push(message),
  onMessage: (listener: (message: unknown) => void) => ((deliver = listener), () => undefined),
} as never
beforeEach(() => {
  sent.length = 0
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('read-only skills', () => {
  it('lists folders and indexes with how each last read went, and saves both', () => {
    act(() => root.render(<ReadOnlySkillsSection transport={transport} />))
    expect(sent.map((m) => m.type)).toContain('requestReadOnlySkills')
    act(() =>
      deliver({
        type: 'readOnlySkills',
        folders: ['//server/share/skills'],
        indexes: [{ storeId: 'shared', index: 'org-skills', skills: 7, at: Date.now() }, { storeId: 'shared', index: 'gone', error: 'HTTP 404' }],
        stores: [{ id: 'shared', label: 'Team cluster', kind: 'opensearch' }],
      }),
    )
    expect(container.textContent).toContain('7 skills read')
    expect(container.textContent).toContain('Could not read it: HTTP 404')
    const add = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Add a folder')!
    act(() => add.click())
    const inputs = container.querySelectorAll('input[aria-label^="Read-only folder"]')
    const second = inputs[1] as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(second, 'D:/reference/skills')
      second.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'Save') as HTMLButtonElement).click())
    expect(sent.at(-1)).toEqual({
      type: 'saveReadOnlySkills',
      folders: ['//server/share/skills', 'D:/reference/skills'],
      indexes: [{ storeId: 'shared', index: 'org-skills' }, { storeId: 'shared', index: 'gone' }],
    })
  })

  it("offers the connection's existing indexes, filtered by what is typed, and a pick fills the name", () => {
    act(() => root.render(<ReadOnlySkillsSection transport={transport} />))
    act(() => deliver({ type: 'readOnlySkills', folders: [], indexes: [], stores: [{ id: 'os', label: 'Team cluster', kind: 'opensearch' }] }))
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'Add an index') as HTMLButtonElement).click())
    expect(sent.at(-1)).toEqual({ type: 'requestReadOnlySkillIndexes', storeId: 'os' })
    expect(container.textContent).toContain('Reading the indexes on this connection')
    act(() => deliver({ type: 'readOnlySkillIndexes', storeId: 'os', indexes: ['org-skills', 'org-skills-pool', 'payments-code'] }))
    const chips = (): string[] => [...container.querySelectorAll('[data-lc-readonly-index] button[title^="Use "]')].map((b) => b.textContent ?? '')
    expect(chips()).toEqual(['org-skills', 'org-skills-pool', 'payments-code'])
    const input = container.querySelector('input[aria-label="Index 1"]') as HTMLInputElement
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
      setter.call(input, 'skills')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(chips()).toEqual(['org-skills', 'org-skills-pool'])
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'org-skills-pool') as HTMLButtonElement).click())
    expect((container.querySelector('input[aria-label="Index 1"]') as HTMLInputElement).value).toBe('org-skills-pool')
  })

  it('a cluster that refuses listing still lets the name be typed', () => {
    act(() => root.render(<ReadOnlySkillsSection transport={transport} />))
    act(() => deliver({ type: 'readOnlySkills', folders: [], indexes: [{ storeId: 'os', index: 'x' }], stores: [{ id: 'os', label: 'Team cluster', kind: 'opensearch' }] }))
    act(() => deliver({ type: 'readOnlySkillIndexes', storeId: 'os', indexes: [], error: 'HTTP 403' }))
    expect(container.textContent).toContain('Could not list its indexes (HTTP 403) - type the name instead.')
  })
})
