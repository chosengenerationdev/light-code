// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { MessageList } from './MessageList.js'
import { MemorySection } from './settings/MemorySection.js'

function mount(): { container: HTMLDivElement; root: ReturnType<typeof createRoot>; done: () => void } {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  return {
    container,
    root,
    done: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

// Asked for: no approval for learning, "shown in chat" with Undo.
test('a learning shows in the chat with Undo, and as taken back once undone', () => {
  const { container, root, done } = mount()
  const undone: string[] = []
  const learning = { id: 'ab12cd34', scope: 'codebase' as const, text: 'Use pnpm, never npm.', added: true }
  act(() => root.render(<MessageList error={undefined} messages={[{ kind: 'learned', learning }]} onUndoLearning={(l) => undone.push(l.id)} />))
  const line = container.querySelector('[data-testid="learned-line"]')
  expect(line?.textContent).toContain('Learned')
  expect(line?.textContent).toContain('this codebase')
  expect(line?.textContent).toContain('Use pnpm, never npm.')
  act(() => (container.querySelector('button') as HTMLButtonElement).click())
  expect(undone).toEqual(['ab12cd34'])
  act(() => root.render(<MessageList error={undefined} messages={[{ kind: 'learned', learning, undone: true }]} onUndoLearning={() => undefined} />))
  expect(container.textContent).toContain('Taken back')
  expect(container.querySelector('button')).toBeNull()
  // Already kept: nothing new, so nothing to undo.
  act(() => root.render(<MessageList error={undefined} messages={[{ kind: 'learned', learning: { ...learning, added: false } }]} onUndoLearning={() => undefined} />))
  expect(container.textContent).toContain('Already learned')
  expect(container.querySelector('button')).toBeNull()
  done()
})

test('the memory panel shows both scopes, who added each, and removes from the right one', () => {
  const { container, root, done } = mount()
  const sent: UiToHostMessage[] = []
  let listener: ((message: unknown) => void) | undefined
  const transport: Transport = {
    post: (message) => sent.push(message as UiToHostMessage),
    onMessage: (handler) => {
      listener = handler
      return () => undefined
    },
  } as Transport
  act(() => root.render(<MemorySection transport={transport} />))
  const message: HostToUiMessage = {
    type: 'codebaseMemory',
    available: true,
    enabled: true,
    guardOn: false,
    hasCodebase: true,
    search: { on: true, label: 'Local Qdrant (Fire Code)' },
    entries: [
      { id: 'c1', text: 'Use pnpm.', by: 'agent', at: Date.now(), uses: 0, scope: 'codebase' },
      { id: 'e1', text: 'Answer briefly.', by: 'you', at: Date.now(), uses: 0, scope: 'everywhere' },
    ],
  }
  act(() => listener?.(message))
  expect(container.textContent).toContain('This codebase')
  expect(container.textContent).toContain('Everywhere')
  expect(container.textContent).toContain('Learned by the agent')
  expect(container.textContent).toContain('Indexed in Local Qdrant (Fire Code).')
  const removes = [...container.querySelectorAll('button')].filter((button) => button.textContent === 'Remove')
  act(() => removes[1]!.click())
  expect(sent.at(-1)).toEqual({ type: 'deleteCodebaseMemory', id: 'e1', scope: 'everywhere' })
  done()
})
