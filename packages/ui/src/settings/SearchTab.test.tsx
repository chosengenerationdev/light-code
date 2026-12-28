// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./IndexingSection.js', () => ({ IndexingSection: () => null }))
vi.mock('./DispatcherSection.js', () => ({ DispatcherSection: () => null }))
vi.mock('./SearchActivity.js', () => ({ SearchActivity: () => null }))

import { SearchTab, type SearchTabProps } from './SearchTab.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLDivElement
afterEach(() => container?.remove())

function show(connections: SearchTabProps['connections'], activeConnectionId?: string) {
  const onSave = vi.fn()
  const props = {
    connections,
    activeConnectionId,
    indexes: [],
    savedTick: 0,
    onSave,
    onDelete: vi.fn(),
    onSetActive: vi.fn(),
    project: { workspaceOpen: true, overridden: [] },
    onClearProject: vi.fn(),
    onSyncFrom: vi.fn(),
    onListIndexes: vi.fn(),
    onTest: vi.fn(),
  } as unknown as SearchTabProps
  container = document.createElement('div')
  document.body.append(container)
  act(() => createRoot(container).render(<SearchTab {...props} />))
  return { onSave }
}
const button = (text: string) => [...container.querySelectorAll('button')].filter((b) => b.textContent?.trim() === text)
const tick = () => [...container.querySelectorAll('label')].find((l) => l.textContent?.includes('Read-only: for reference'))?.querySelector('input')
const base = { hasUsername: false, hasPassword: false }

describe('read-only connections in Settings → Search', () => {
  it('shows one as read-only, with nothing to make it the one written to', () => {
    show([
      { ...base, id: 'prod', label: 'Prod', kind: 'opensearch', url: 'https://prod', readOnly: true },
      { ...base, id: 'team', label: 'Team', kind: 'opensearch', url: 'https://team' },
    ])
    expect(container.textContent).toContain('· read-only')
    expect(button('Use in chat')).toHaveLength(1)
    expect(button('Use in this project')).toHaveLength(1)
  })

  it('saves the tick, and unticking it', () => {
    const { onSave } = show([{ ...base, id: 'prod', label: 'Prod', kind: 'opensearch', url: 'https://prod' }], 'prod')
    act(() => button('Edit')[0]!.click())
    act(() => tick()!.click())
    expect(container.textContent).toContain('choose another for those')
    act(() => button('Save')[0]!.click())
    expect(onSave.mock.lastCall?.[0]).toMatchObject({ id: 'prod', readOnly: true })
    act(() => tick()!.click())
    act(() => button('Save')[0]!.click())
    expect(onSave.mock.lastCall?.[0]).not.toHaveProperty('readOnly')
  })

  it('is offered for OpenSearch only', () => {
    show([{ ...base, id: 'q', label: 'Q', kind: 'qdrant', url: 'http://127.0.0.1:6333' }])
    act(() => button('Edit')[0]!.click())
    expect(tick()).toBeUndefined()
  })
})
