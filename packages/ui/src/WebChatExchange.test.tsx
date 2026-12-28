// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import { MessageList, type DisplayMessage } from './MessageList.js'

/** Asked for: "make the ask web chat interaction be always visible in the chat" - nothing to click to see either side. */

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const containers: HTMLElement[] = []
afterEach(() => {
  for (const container of containers.splice(0)) container.remove()
})

function show(message: DisplayMessage): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  act(() => createRoot(container).render(<MessageList messages={[message]} error={undefined} />))
  return container
}

const call = { id: 'c1', name: 'ask_web_chat', arguments: '{}' }

describe('the web chat in the conversation', () => {
  it('shows the question and the answer so far while it is written', () => {
    const shown = show({ kind: 'tool', toolCall: { ...call, webChat: { question: 'Is it safe?' } }, webChatProgress: { question: 'Is it safe?', phase: 'answering', text: 'Yes, **but**', elapsedMs: 725_000 } })
    expect(shown.querySelector('[data-testid="web-chat-question"]')?.textContent).toBe('Is it safe?')
    expect(shown.querySelector('[data-testid="web-chat-answer"] strong')?.textContent).toBe('but')
    expect(shown.querySelector('[role="status"]')?.textContent).toBe('writing its answer (12 min 5 s)')
    expect(shown.querySelector('button[aria-expanded]')).toBeNull()
  })

  it('shows both afterwards, and says why when there is no answer', () => {
    const done = show({ kind: 'tool', toolCall: { ...call, webChat: { question: 'Q', answer: 'The answer.' }, result: 'The web chat (gemini) answered...' } })
    expect(done.querySelector('[data-testid="web-chat-answer"]')?.textContent).toContain('The answer.')
    const still = show({ kind: 'tool', toolCall: { ...call, webChat: { question: 'Q' }, result: 'The web chat is still working on its answer after 30 minutes.' } })
    expect(still.textContent).toContain('still working on its answer after 30 minutes')
  })

  it('names the files sent with the question', () => {
    const shown = show({ kind: 'tool', toolCall: { ...call, webChat: { question: 'Q', files: ['report.xlsx', 'screen.png'] } }, webChatProgress: { question: 'Q', phase: 'attaching', elapsedMs: 2000 } })
    expect(shown.textContent).toContain('With report.xlsx, screen.png')
    expect(shown.querySelector('[role="status"]')?.textContent).toBe('attaching the files (2 s)')
  })

  it('shows a specialist answered by the web chat the same way, even before its result', () => {
    const shown = show({ kind: 'tool', toolCall: { id: 'c2', name: 'ask_agent', arguments: '{}', consultingRole: 'expert' }, webChatProgress: { question: 'Plan it', phase: 'thinking', elapsedMs: 4000 } })
    expect(shown.textContent).toContain('Plan it')
    expect(shown.querySelector('[role="status"]')?.textContent).toBe('thinking (4 s)')
  })
})
