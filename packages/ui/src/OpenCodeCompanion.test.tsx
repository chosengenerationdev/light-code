// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import type { Transport } from '@light-code/core/browser'

import { OpenCodeCompanion, type OpenCodeState } from './OpenCodeCompanion.js'

/** Fire Open Code's side panel: the model from Fire Code's providers, OpenCode's plan, handoff, MCP onboarding. */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const containers: HTMLElement[] = []
afterEach(() => {
  for (const container of containers.splice(0)) container.remove()
})

function fakeTransport(): { transport: Transport; sent: Record<string, unknown>[]; deliver: (message: object) => void } {
  const listeners = new Set<(message: unknown) => void>()
  const sent: Record<string, unknown>[] = []
  return {
    sent,
    deliver: (message) => act(() => listeners.forEach((listener) => listener(message))),
    transport: {
      post: (message: unknown) => sent.push(message as Record<string, unknown>),
      onMessage: (listener: (message: unknown) => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    } as unknown as Transport,
  }
}

const state: OpenCodeState = {
  attached: true,
  session: {
    id: 'ses_1',
    title: 'Fix login',
    status: 'idle',
    todos: [
      { content: 'Write a failing test', status: 'completed', priority: 'high' },
      { content: 'Fix the check', status: 'in_progress', priority: 'high' },
      { content: 'Run everything', status: 'pending', priority: 'low' },
    ],
    model: { providerID: 'firecode-gw', modelID: 'qwen3' },
    contextTokens: 90_000,
    contextWindow: 128_000,
  },
  providers: [
    { profileId: 'gw', label: 'Gateway', providerId: 'firecode-gw', models: ['qwen3', 'glm-5', 'gemma-4'] },
    { profileId: 'apigee', label: 'Apigee', providerId: 'firecode-apigee', models: ['x'], unusable: 'OpenCode cannot present a client certificate or fetch a gateway token.' },
  ],
  autoHandoff: true,
}

function mount(transport: Transport, overrides: Partial<Parameters<typeof OpenCodeCompanion>[0]> = {}): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  act(() =>
    createRoot(container).render(
      <OpenCodeCompanion
        transport={transport}
        state={state}
        pendingApproval={undefined}
        onDecideApproval={() => undefined}
        onAlwaysAllow={() => undefined}
        pendingForm={undefined}
        onSubmitForm={() => undefined}
        onDismissForm={() => undefined}
        onDismissHandoff={() => undefined}
        onSetAutoHandoff={() => undefined}
        onOpenSettings={() => undefined}
        {...overrides}
      />,
    ),
  )
  return container
}

describe('Fire Open Code’s companion', () => {
  it('asks for OpenCode’s state, shows its plan with progress and the model in use', () => {
    const { transport, sent } = fakeTransport()
    const view = mount(transport)
    expect(sent).toContainEqual({ type: 'requestOpenCode' })
    expect(view.textContent).toContain('1 of 3 done')
    expect(view.textContent).toContain('Fix the check')
    expect(view.textContent).toContain('In use now: Gateway · qwen3')
    expect(view.textContent).toContain('90k of 128k tokens')
  })

  it("shows the chat's plan and saves a new one, and not the Anti Hallucinator's notes", () => {
    const { transport } = fakeTransport()
    const saved: string[] = []
    const view = mount(transport, {
      plan: '',
      planCheckpoints: [],
      onSetPlan: (plan) => saved.push(plan),
      notes: ['(important) The test it cites was never run.', 'It read the wrong file.'],
    })
    expect(view.textContent).toContain('No plan yet')
    const write = [...view.querySelectorAll('button')].find((b) => b.textContent === 'Write a plan')!
    act(() => write.click())
    const box = view.querySelector('textarea')!
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(box, '1. Read\n2. Fix')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => [...view.querySelectorAll('button')].find((b) => b.textContent === 'Save plan')!.click())
    expect(saved).toEqual(['1. Read\n2. Fix'])
    // Asked for: OpenCode is given them; the panel does not show them.
    expect(view.textContent).not.toContain('Anti Hallucinator')
    expect(view.textContent).not.toContain('never run')
  })

  it('chooses a model of a Fire Code provider for OpenCode', () => {
    const { transport, sent } = fakeTransport()
    const view = mount(transport)
    const option = [...view.querySelectorAll('[role="option"]')].find((node) => node.textContent === 'glm-5') as HTMLButtonElement
    act(() => option.click())
    expect(sent).toContainEqual({ type: 'setOpenCodeModel', profileId: 'gw', model: 'glm-5' })
  })

  it('finds MCP servers set up elsewhere and adds the ticked ones', () => {
    const { transport, sent, deliver } = fakeTransport()
    const view = mount(transport)
    const find = [...view.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Find MCP servers')) as HTMLButtonElement
    act(() => find.click())
    expect(sent).toContainEqual({ type: 'requestMcpOnboarding' })
    deliver({
      type: 'mcpOnboarding',
      sources: [
        {
          label: 'Light Code in VS Code',
          file: 'C:/x/config.json',
          servers: [
            { name: 'jira', summary: 'npx -y jira-mcp@1.0.0', present: false, nameTaken: false, unresolvable: [], secrets: ['jira'], missingSecrets: ['jira'] },
            { name: 'db', summary: 'db-mcp', present: true, nameTaken: false, unresolvable: [], secrets: [] },
          ],
        },
      ],
    })
    expect(view.textContent).toContain('no value stored here for jira')
    expect(view.textContent).toContain('(already here)')
    const boxes = view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    const jira = [...boxes].find((box) => box.title.includes('jira')) as HTMLInputElement
    act(() => jira.click())
    const add = [...view.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Add 1')) as HTMLButtonElement
    act(() => add.click())
    expect(sent).toContainEqual({ type: 'importMcpServers', items: [{ file: 'C:/x/config.json', name: 'jira' }] })
  })

  it('hands off now only when OpenCode is idle', () => {
    const { transport, sent } = fakeTransport()
    const view = mount(transport, { state: { ...state, session: { ...state.session!, status: 'busy' } } })
    const button = [...view.querySelectorAll('button')].find((b) => b.textContent === 'Hand off to a new session now') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.title).toContain('Wait for the reply')
    act(() => button.click())
    expect(sent.some((m) => m['type'] === 'openCodeHandoff')).toBe(false)
  })
})
