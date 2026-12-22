// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import type { Transport } from '@light-code/core/browser'

import { DecisionModelSection } from './DecisionModelSection.js'
import { RerankerSection } from './RerankerSection.js'
import { SeatShare } from './SeatShare.js'
import { setFilesInPage } from './shareFiles.js'
import { SaveFileContext, type SaveFile } from '../diagrams/saveFile.js'

/**
 * Asked for: export and import at the decision model and reranker sections, in the section itself - the importer may use
 * their own provider, and the model stays the exported one.
 */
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

function mount(element: React.ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  act(() => createRoot(container).render(element))
  return container
}

const button = (container: HTMLElement, text: string): HTMLButtonElement | undefined =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))

const seat = {
  id: 'decisionModel',
  label: 'Decision model',
  description: 'The decision model and its request format.',
  present: true,
  detail: 'D3 · vllm-sr-d3',
  secretRefs: ['D3: API key'],
}

describe("a seat's own export and import", () => {
  it('exports only the decision model, from its own panel', () => {
    const { transport, sent, deliver } = fakeTransport()
    const container = mount(<DecisionModelSection transport={transport} />)
    act(() => button(container, 'Export')?.click())
    expect(sent.at(-1)).toEqual({ type: 'requestShareSections', only: ['decisionModel'] })
    // The Providers tab's chooser is not this panel's: an answer for everything is not shown here.
    deliver({ type: 'shareSections', direction: 'export', sections: [seat], selected: ['decisionModel'] })
    expect(container.textContent).not.toContain('Export settings')
    deliver({ type: 'shareSections', direction: 'export', sections: [seat], selected: ['decisionModel'], only: ['decisionModel'] })
    expect(container.textContent).toContain('Export settings')
    act(() => button(container, 'Export 1 section')?.click())
    expect(sent.at(-1)).toEqual({ type: 'exportConfig', sections: ['decisionModel'], only: ['decisionModel'] })
    expect(container.textContent).not.toContain('Export settings')
  })

  it('imports the decision model with one of my own providers, and reads its settings again afterwards', () => {
    const { transport, sent, deliver } = fakeTransport()
    const container = mount(<DecisionModelSection transport={transport} />)
    act(() => button(container, 'Import')?.click())
    expect(sent.at(-1)).toEqual({ type: 'previewImport', only: ['decisionModel'] })
    deliver({
      type: 'shareSections',
      direction: 'import',
      only: ['decisionModel'],
      path: 'C:/in/light-code-decisionModel.json',
      selected: ['decisionModel'],
      sections: [{ ...seat, seat: { carried: { id: 'd3', label: 'D3', baseUrl: 'https://d3.example' }, model: 'vllm-sr-d3', mine: [{ id: 'gw', label: 'My gateway', baseUrl: 'https://gw.example', model: 'qwen' }] } }],
    })
    expect(container.textContent).toContain('vllm-sr-d3')
    expect(container.textContent).toContain('kept as exported, whichever provider you choose')
    // Choose my own provider for the seat.
    act(() => (container.querySelector<HTMLElement>('[aria-label="Provider for this seat"]') as HTMLElement).click())
    const mine = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((o) => o.textContent?.includes('Use my My gateway'))
    act(() => mine?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    act(() => button(container, 'Import 1 section')?.click())
    expect(sent.at(-1)).toEqual({ type: 'importConfig', sections: ['decisionModel'], path: 'C:/in/light-code-decisionModel.json', seatProviders: { decisionModel: 'gw' } })
    const before = sent.filter((m) => m['type'] === 'requestDecisionModel').length
    deliver({ type: 'settings' })
    expect(sent.filter((m) => m['type'] === 'requestDecisionModel').length).toBe(before + 1)
  })

  it('says so when the file holds no such settings', () => {
    const { transport, deliver } = fakeTransport()
    const container = mount(<DecisionModelSection transport={transport} />)
    act(() => button(container, 'Import')?.click())
    deliver({ type: 'shareSections', direction: 'import', only: ['decisionModel'], path: 'x.json', selected: [], sections: [{ ...seat, present: false }] })
    expect(container.textContent).toContain('That file holds none of these settings.')
  })

  it('does the same for the reranker, for its own section only', () => {
    const { transport, sent } = fakeTransport()
    const container = mount(<RerankerSection transport={transport} />)
    act(() => button(container, 'Export')?.click())
    expect(sent.at(-1)).toEqual({ type: 'requestShareSections', only: ['reranker'] })
    act(() => button(container, 'Import')?.click())
    expect(sent.at(-1)).toEqual({ type: 'previewImport', only: ['reranker'] })
  })
})

/*
 * Reported: "export and import buttons are not working" - in Fire Code, the browser and JetBrains the host has no
 * dialog. There the page reads the file and saves the export itself.
 */
describe('export and import where the host has no dialog', () => {
  afterEach(() => setFilesInPage(false))

  it('reads the chosen file and sends its text, then imports that text', async () => {
    setFilesInPage(true)
    const { transport, sent, deliver } = fakeTransport()
    const container = mount(<SeatShare transport={transport} section="decisionModel" onImported={() => undefined} />)
    act(() => button(container, 'Import')?.click())
    const input = document.body.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).not.toBeNull()
    const file = new File(['{"decisionModel":{"model":"vllm-sr-d3"}}'], 'theirs.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(sent.at(-1)).toEqual({ type: 'previewImport', only: ['decisionModel'], content: '{"decisionModel":{"model":"vllm-sr-d3"}}', fileName: 'theirs.json' })
    deliver({ type: 'shareSections', direction: 'import', only: ['decisionModel'], path: 'theirs.json', sections: [{ id: 'decisionModel', label: 'Decision model', description: '', present: true, secretRefs: [], keys: [] }], selected: ['decisionModel'] })
    const confirm = Array.from(container.querySelectorAll('button')).find((b) => /^Import/.test(b.textContent ?? '') && b.textContent !== 'Import…')
    act(() => confirm?.click())
    expect(sent.at(-1)).toMatchObject({ type: 'importConfig', path: 'theirs.json', content: '{"decisionModel":{"model":"vllm-sr-d3"}}', sections: ['decisionModel'] })
  })

  it("saves this panel's export through the page and says where it went", async () => {
    const saved: { name: string; text: string }[] = []
    const save: SaveFile = async (name, blob) => {
      saved.push({ name, text: await blob.text() })
      return { path: 'C:\\Users\\ann\\light-code-decisionModel.json' }
    }
    const { transport, deliver } = fakeTransport()
    const container = mount(
      <SaveFileContext.Provider value={save}>
        <SeatShare transport={transport} section="decisionModel" onImported={() => undefined} />
      </SaveFileContext.Provider>,
    )
    deliver({ type: 'exportFile', fileName: 'light-code-reranker.json', content: '{}', note: 'x', only: ['reranker'] })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    expect(saved).toHaveLength(0)
    deliver({ type: 'exportFile', fileName: 'light-code-decisionModel.json', content: '{"decisionModel":{}}', note: 'Exported 1 section(s).', only: ['decisionModel'] })
    await act(async () => new Promise((resolve) => setTimeout(resolve, 10)))
    expect(saved).toEqual([{ name: 'light-code-decisionModel.json', text: '{"decisionModel":{}}' }])
    expect(container.textContent).toContain('Saved to C:\\Users\\ann\\light-code-decisionModel.json. Exported 1 section(s).')
  })
})
