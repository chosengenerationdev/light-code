// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test } from 'vitest'

import { MessageList, messageTime } from './MessageList.js'

// Asked for: "add date and time stamp in messages".
test('a message says when it was said, and an old chat without times shows none', () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const at = new Date(2026, 11, 10, 14, 5).getTime()
  act(() =>
    root.render(
      <MessageList
        error={undefined}
        messages={[
          { kind: 'text', role: 'user', content: 'fix it', at },
          { kind: 'text', role: 'assistant', content: 'done', at: at + 60_000 },
          { kind: 'text', role: 'assistant', content: 'saved before times were kept' },
        ]}
      />,
    ),
  )
  const times = [...container.querySelectorAll('[data-lc-message-time]')]
  expect(times).toHaveLength(2)
  expect(times[0]?.getAttribute('datetime')).toBe(new Date(at).toISOString())
  expect(times[0]?.getAttribute('title')).toContain('2026')
  act(() => root.unmount())
  container.remove()
})

test('today shows the time, yesterday says so, an older day shows its date, another year its year', () => {
  const now = new Date(2026, 11, 10, 18, 0).getTime()
  const today = messageTime(new Date(2026, 11, 10, 9, 30).getTime(), now).short
  expect(today).not.toMatch(/Yesterday|Dec|2026/)
  expect(messageTime(new Date(2026, 11, 9, 23, 59).getTime(), now).short).toMatch(/^Yesterday /)
  expect(messageTime(new Date(2026, 10, 2, 8, 0).getTime(), now).short).toMatch(/Nov/)
  expect(messageTime(new Date(2025, 10, 2, 8, 0).getTime(), now).short).toMatch(/2025/)
})
