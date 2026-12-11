// @vitest-environment jsdom
import type { Transport, UiToHostMessage } from '@light-code/core/browser'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'

import { OpenCodeSkills } from './SkillsTab.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement | undefined
afterEach(() => {
  container?.remove()
  container = undefined
})

function render(count: number): { sent: UiToHostMessage[]; button: (text: string) => HTMLButtonElement } {
  const sent: UiToHostMessage[] = []
  const transport = { post: (message: unknown) => sent.push(message as UiToHostMessage), onMessage: () => () => undefined } as unknown as Transport
  container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  act(() => root.render(<OpenCodeSkills dirs={['C:\\Users\\me\\.config\\opencode\\skills']} count={count} transport={transport} />))
  return { sent, button: (text) => [...container!.querySelectorAll('button')].find((each) => each.textContent?.includes(text)) as HTMLButtonElement }
}

it('names the OpenCode folders and copies their skills for me or for the team, on request only', () => {
  const { sent, button } = render(3)
  expect(container?.textContent).toContain('opencode\\skills')
  expect(container?.textContent).toContain('3 skills')
  expect(sent).toEqual([])
  act(() => button('only me').click())
  act(() => button('for the team').click())
  expect(sent).toEqual([
    { type: 'adoptOpenCodeSkills', audience: 'me' },
    { type: 'adoptOpenCodeSkills', audience: 'team' },
  ])
})

it('says why copying is off when the folders hold no skills', () => {
  const { button } = render(0)
  expect(button('only me').disabled).toBe(true)
  expect(button('only me').title).toContain('no OpenCode skills')
})
