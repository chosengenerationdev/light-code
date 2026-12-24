// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ObserversSection } from './ObserversSection.js'

/** Asked for: the Auditor's index "should be searchable and selectable", "it should include alias too". */
let container: HTMLDivElement
let root: Root
const sent: { type: string; [key: string]: unknown }[] = []
const listeners = new Set<(message: unknown) => void>()
const deliver = (message: unknown): void => act(() => [...listeners].forEach((l) => l(message)))
const transport = {
  post: (message: { type: string }) => sent.push(message),
  onMessage: (listener: (message: unknown) => void) => (listeners.add(listener), () => listeners.delete(listener)),
} as never
beforeEach(() => {
  sent.length = 0
  listeners.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const observers = (auditor: Record<string, unknown> = {}) => ({
  type: 'observers',
  hasWorkspace: true,
  config: { auditor: { enabled: true, ...auditor } },
  state: { settings: { auditor: { enabled: true, recordReasoning: true, notify: true }, guard: { enabled: false } }, journalFolder: 'C:/audit', alerts: [], notes: [] },
  profiles: [],
  helper: true,
  opensearch: true,
  stores: [{ id: 'team', label: 'Team cluster' }],
  defaultStoreId: 'team',
  defaultIndex: 'light-code-audit-alee',
})

const type = (input: HTMLInputElement, value: string): void =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })

describe("the Auditor's index", () => {
  it('lists the connection\'s indexes and aliases, filters them as typed, marks aliases, and saves the pick', () => {
    act(() => root.render(<ObserversSection transport={transport} />))
    deliver(observers())
    expect(sent.some((m) => m.type === 'requestReadOnlySkillIndexes' && m.storeId === 'team')).toBe(true)
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Audit index or alias"]')!
    expect(input.placeholder).toContain('light-code-audit-alee')
    deliver({ type: 'readOnlySkillIndexes', storeId: 'team', indexes: ['audit-2026', 'audit-team', 'team-skills'], aliases: ['audit-team'] })
    act(() => input.focus())
    type(input, 'audit')
    const options = [...container.querySelectorAll<HTMLButtonElement>('[role="option"]')]
    expect(options.map((o) => o.textContent)).toEqual(['audit-teamalias', 'audit-2026'])
    act(() => options[0]!.click())
    expect(input.value).toBe('audit-team')
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'Save for this project') as HTMLButtonElement).click())
    const saved = [...sent].reverse().find((m) => m.type === 'saveObservers') as unknown as { observers: { auditor: Record<string, unknown> } }
    expect(saved.observers.auditor.indexName).toBe('audit-team')
    expect(saved.observers.auditor.storeId).toBeUndefined()
  })

  it('keeps a saved index, and blank means your own', () => {
    act(() => root.render(<ObserversSection transport={transport} />))
    deliver(observers({ indexName: 'audit-2026' }))
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Audit index or alias"]')!
    expect(input.value).toBe('audit-2026')
    type(input, '')
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'Save for this project') as HTMLButtonElement).click())
    const saved = [...sent].reverse().find((m) => m.type === 'saveObservers') as unknown as { observers: { auditor: Record<string, unknown> } }
    expect(saved.observers.auditor.indexName).toBeUndefined()
  })
})

describe('the Auditor by default', () => {
  const save = (): Record<string, unknown> => {
    act(() => ([...container.querySelectorAll('button')].find((b) => b.textContent === 'Save for this project') as HTMLButtonElement).click())
    return ([...sent].reverse().find((m) => m.type === 'saveObservers') as unknown as { observers: { auditor: Record<string, unknown> } }).observers.auditor
  }
  const box = (id: string): HTMLInputElement => container.querySelector<HTMLInputElement>(`#${id}`)!

  it("shows it on with the chat's model and no index copy, and can be switched off", () => {
    act(() => root.render(<ObserversSection transport={transport} />))
    deliver({ ...observers(), config: {} })
    expect(box('obs-audit-on').checked).toBe(true)
    expect(box('obs-audit-index').checked).toBe(false)
    expect(container.textContent).toContain("The chat's model")
    act(() => box('obs-audit-on').click())
    expect(save()).toMatchObject({ enabled: false, opensearch: false })
  })

  it('keeps Record only when something else is saved', () => {
    act(() => root.render(<ObserversSection transport={transport} />))
    deliver({ ...observers(), config: { auditor: { review: false } } })
    act(() => box('obs-audit-notify').click())
    const saved = save()
    expect(saved.review).toBe(false)
    expect(saved.profileId).toBeUndefined()
  })
})
