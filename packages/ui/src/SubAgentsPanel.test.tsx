// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { SubAgentsPanel } from './SubAgentsPanel.js'

/** Asked for: show over the message box how sub-agents were created and used, as Claude's chat in VS Code does. */
let container: HTMLDivElement
let root: Root
beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('the sub-agents panel', () => {
  it('is absent until one is used, then shows each one, what it is doing, and opens to its job and report', () => {
    act(() => root.render(<SubAgentsPanel runs={[]} />))
    expect(container.textContent).toBe('')
    const now = Date.now()
    act(() =>
      root.render(
        <SubAgentsPanel
          runs={[
            { id: '1', name: 'fixer', model: 'Gateway · glm-5', job: 'Fix the null check in a.ts', canWrite: true, status: 'running', startedAt: now - 5000, steps: 3, lastTool: 'apply_diff', inputTokens: 1500, outputTokens: 500 },
            { id: '2', name: 'reader', model: 'chat model', job: 'List the callers', canWrite: false, status: 'done', startedAt: now - 9000, endedAt: now - 2000, steps: 1, inputTokens: 0, outputTokens: 0, report: 'Three callers: x, y, z.' },
          ]}
        />,
      ),
    )
    expect(container.textContent).toContain('Sub-agents')
    expect(container.textContent).toContain('1 working · 1 done')
    expect(container.textContent).toContain('using apply_diff · 3 steps · 2.0k tokens')
    expect(container.textContent).toContain('Gateway · glm-5')
    expect(container.textContent).toContain('writes')
    const reader = [...container.querySelectorAll('li button')][1] as HTMLButtonElement
    act(() => reader.click())
    expect(container.textContent).toContain('Three callers: x, y, z.')
    // The heading folds the list away.
    act(() => (container.querySelector('button[aria-expanded]') as HTMLButtonElement).click())
    expect(container.querySelector('li')).toBeNull()
  })
})
