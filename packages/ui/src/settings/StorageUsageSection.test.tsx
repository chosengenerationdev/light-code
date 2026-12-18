// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { formatBytes, fullnessColour, StorageUsageSection } from './StorageUsageSection.js'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function fakeTransport() {
  const listeners: ((m: unknown) => void)[] = []
  const sent: UiToHostMessage[] = []
  const transport = {
    post: (m: UiToHostMessage) => void sent.push(m),
    onMessage: (l: (m: unknown) => void) => {
      listeners.push(l)
      return () => undefined
    },
  } as unknown as Transport
  return { transport, sent, receive: (m: HostToUiMessage) => act(() => listeners.forEach((l) => l(m))) }
}

let container: HTMLDivElement
afterEach(() => container?.remove())

const GB = 1024 ** 3

describe('the storage panel', () => {
  it('says how full each OpenSearch connection is, coloured by how full, and what the local Qdrant takes', () => {
    const { transport, sent, receive } = fakeTransport()
    container = document.createElement('div')
    document.body.append(container)
    act(() => createRoot(container).render(<StorageUsageSection transport={transport} />))
    expect(sent).toEqual([{ type: 'requestStorageUsage' }])
    receive({
      type: 'storageUsage',
      at: Date.now(),
      stores: [
        { id: 'team', label: 'Team cluster', disk: { total: 100 * GB, available: 5 * GB, used: 95 * GB }, nodes: 3, indexBytes: 40 * GB, indexCount: 12, biggest: [{ name: 'logs-2026', bytes: 30 * GB }], problems: [] },
        { id: 'small', label: 'Small', disk: { total: 100 * GB, available: 60 * GB, used: 40 * GB }, problems: [] },
        { id: 'closed', label: 'Locked', problems: [], error: 'Could not reach https://x: refused' },
      ],
      localQdrant: { folder: 'C:\\q', exists: true, bytes: 820 * 1024 ** 2, files: 42, partial: false, running: true, drive: { total: 500 * GB, available: 200 * GB } },
    })
    const team = container.querySelector('[data-store="team"]')!
    expect(team.textContent).toContain('95.0 GB used (95%)')
    expect(team.textContent).toContain('5.0 GB available')
    expect(team.textContent).toContain('Indexes take 40.0 GB in 12 indexes')
    expect(team.textContent).toContain('logs-2026')
    expect(team.querySelector<HTMLElement>('[data-usage="used"]')!.style.color).toContain('charts-red')
    expect(container.querySelector<HTMLElement>('[data-store="small"] [data-usage="used"]')!.style.color).toContain('charts-green')
    expect(container.querySelector('[data-store="closed"]')?.textContent).toContain('refused')
    const local = container.querySelector('[data-store="localQdrant"]')!
    expect(local.textContent).toContain('820 MB')
    expect(local.textContent).toContain('42 files')
    expect(local.textContent).toContain('300 GB used (60%)')
    // Refresh asks again.
    act(() => [...container.querySelectorAll('button')].find((b) => b.textContent === 'Refresh')!.click())
    expect(sent.at(-1)).toEqual({ type: 'requestStorageUsage' })
  })

  it('formats sizes and colours by how full', () => {
    expect(formatBytes(512)).toBe('512 bytes')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(250 * GB)).toBe('250 GB')
    expect(fullnessColour(0.5)).toContain('green')
    expect(fullnessColour(0.8)).toContain('yellow')
    expect(fullnessColour(0.95)).toContain('red')
  })
})
