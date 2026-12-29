// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { Composer } from './Composer.js'

/**
 * The model dropdown beside the provider under the message box. Asked for: "under each prompt input window we show
 * dropdown to select provider, can we also provide a dropdown to select a model from that provider?"
 */

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  Element.prototype.scrollIntoView = (): void => undefined
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(models: string[] | undefined, chosen: [string, string][], own?: { ticked: boolean; set: boolean[] }): void {
  act(() => {
    root.render(
      <Composer
        isStreaming={false}
        onSend={() => undefined}
        onCancel={() => undefined}
        supportsVision
        mentionCandidates={[]}
        onQueryMentions={() => undefined}
        profiles={[{ id: 'gw', label: 'Gateway', model: 'qwen3-32b', wireFormat: 'openai', baseUrl: 'http://gw.internal/v1', hasApiKey: true } as never]}
        onSelectProfile={() => undefined}
        activeProfileModels={models}
        {...(own !== undefined ? { modelForThisChat: own.ticked, onSetModelForThisChat: (value: boolean) => own.set.push(value) } : {})}
        onSelectModel={(id, model) => chosen.push([id, model])}
        searchConnections={[]}
        onSelectSearch={() => undefined}
        queued={[]}
        onUnqueue={() => undefined}
        planCheckpoints={[]}
        plan=""
        directRoles={[]}
        onSetPlan={() => undefined}
        activeProfileId="gw"
        activeSearchId={undefined}
        expertEnabled={false}
      />,
    )
  })
}

const modelButton = (): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === 'Model')

describe('the model dropdown', () => {
  it("offers the provider's models and sends the one chosen", () => {
    const chosen: [string, string][] = []
    render(['qwen3-32b', 'gemini-4-pro'], chosen)
    const button = modelButton()
    expect(button?.textContent).toContain('qwen3-32b')
    expect(button?.disabled).toBe(false)
    act(() => button?.click())
    const option = [...document.querySelectorAll('[role="option"]')].find((node) => node.textContent?.includes('gemini-4-pro'))
    expect(option).toBeDefined()
    act(() => option?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    expect(chosen).toEqual([['gw', 'gemini-4-pro']])
  })

  it('shows the current model, disabled with the reason, when the provider lists none', () => {
    render([], [])
    const button = modelButton()
    expect(button?.textContent).toContain('qwen3-32b')
    expect(button?.disabled).toBe(true)
    expect(button?.title).toContain('does not list its models')
  })

  it('offers the provider and model for this chat only, and says what they are shared with otherwise', () => {
    const set: boolean[] = []
    render(['qwen3-32b'], [], { ticked: false, set })
    const box = container.querySelector<HTMLInputElement>('input[aria-label="Use this provider and model in this chat only"]')
    expect(box?.checked).toBe(false)
    expect(box?.closest('label')?.title).toContain('shared by all your chats')
    act(() => box?.click())
    expect(set).toEqual([true])
  })
})
