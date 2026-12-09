// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import type { Transport } from '@light-code/core/browser'

import { SubAgentsSection } from './SubAgentsSection.js'

/** Asked for: the main agent creating sub-agents, with models it picks, the chat's own, or the Agents tab's role seats. */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  for (const container of containers.splice(0)) container.remove()
})

function fakeTransport(): { transport: Transport; sent: { type: string; settings?: unknown }[]; deliver: (message: object) => void } {
  const listeners = new Set<(message: unknown) => void>()
  const sent: { type: string; settings?: unknown }[] = []
  return {
    sent,
    deliver: (message) => act(() => listeners.forEach((listener) => listener(message))),
    transport: {
      post: (message: unknown) => sent.push(message as { type: string }),
      onMessage: (listener: (message: unknown) => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    } as unknown as Transport,
  }
}

describe('Settings → Agents → Sub-agents', () => {
  it('is on unless switched off, and shows who picks the models and what the assistant could give them', () => {
    const { transport, sent, deliver } = fakeTransport()
    const container = document.createElement('div')
    document.body.appendChild(container)
    containers.push(container)
    act(() => createRoot(container).render(<SubAgentsSection transport={transport} />))
    expect(sent.map((m) => m.type)).toContain('requestSubAgents')
    const profiles = [{ id: 'gw', label: 'Gateway' }, { id: 'local', label: 'Local' }]
    const choices = [{ id: 'main', label: "the chat's own model (Gateway · glm-5.3)" }, { id: 'role:reviewer', label: 'the Reviewer seat (Local)', hint: '128k context' }]
    deliver({ type: 'subAgents', settings: {}, profiles, choices })
    expect(container.textContent).toContain('Their models')
    const toggle = container.querySelector('input[aria-label="Let the assistant create sub-agents"]') as HTMLInputElement
    act(() => toggle.click())
    expect(sent.at(-1)).toEqual({ type: 'saveSubAgents', settings: { enabled: false } })
    expect(container.textContent).not.toContain('Their models')
    deliver({ type: 'subAgents', settings: { enabled: true }, profiles, choices })
    expect(container.textContent).toContain('Their models')
    expect(container.textContent).toContain('Providers it may pick from')
    expect(container.querySelector('[data-testid="subagent-choices"]')?.textContent).toContain('the Reviewer seat (Local) - 128k context')
    // Unticking one provider names the others; ticking every one stores none, so a provider added later is allowed too.
    const local = [...container.querySelectorAll('label')].find((label) => label.textContent === 'Local')!.querySelector('input')!
    act(() => local.click())
    expect(sent.at(-1)).toEqual({ type: 'saveSubAgents', settings: { enabled: true, profiles: ['gw'] } })
  })

  it('hides the model list when they always use the chat model', () => {
    const { transport, deliver } = fakeTransport()
    const container = document.createElement('div')
    document.body.appendChild(container)
    containers.push(container)
    act(() => createRoot(container).render(<SubAgentsSection transport={transport} />))
    deliver({ type: 'subAgents', settings: { enabled: true, models: 'main' }, profiles: [{ id: 'gw', label: 'Gateway' }], choices: [{ id: 'main', label: 'chat' }] })
    expect(container.querySelector('[data-testid="subagent-choices"]')).toBeNull()
    expect(container.textContent).not.toContain('Providers it may pick from')
  })
})
