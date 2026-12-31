// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ContextUsage } from '@light-code/core/browser'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TokenBar } from './TokenBar.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const usage: ContextUsage = { system: 10_000, toolDefinitions: 10_000, history: 50_000, results: 20_000, total: 90_000, contextWindow: 180_000, windowFrom: 'learned', estimated: false, supersededCount: 0, compactedCount: 0 }
const press = (match: string): void => {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(match))
  act(() => button?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

describe('the token bar and the limit', () => {
  it('measures against a learned limit, says so, and forgets it on request', () => {
    const forget = vi.fn()
    act(() => root.render(<TokenBar usage={usage} onForgetLimit={forget} />))
    expect(host.textContent).toContain('90.0k / 180.0k tokens')
    press('tokens')
    expect(host.textContent).toContain('learned from this model')
    press('Forget it')
    expect(forget).toHaveBeenCalledOnce()
  })

  it('never shows a guess as the limit', () => {
    act(() => root.render(<TokenBar usage={{ ...usage, contextWindow: 32_768, windowFrom: 'guess' }} onForgetLimit={() => undefined} />))
    expect(host.textContent).toContain('limit not known yet')
    expect(host.textContent).not.toContain('32.8k')
    press('tokens')
    expect(host.textContent).not.toContain('Forget it')
  })
})
