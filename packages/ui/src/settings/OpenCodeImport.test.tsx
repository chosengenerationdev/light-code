// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { OpenCodeImport } from './OpenCodeImport.js'

/** Asked for: "provide an option in fire code and light code to import skill and tools and config from existing opencode". */
let container: HTMLDivElement
let root: Root
const sent: { type: string; [key: string]: unknown }[] = []
let deliver: (message: unknown) => void = () => undefined
const transport = {
  post: (message: { type: string }) => sent.push(message),
  onMessage: (listener: (message: unknown) => void) => ((deliver = listener), () => undefined),
} as never

const setup = {
  type: 'openCodeSetup',
  available: true,
  inOpenCode: false,
  files: ['C:/u/opencode.json'],
  problems: [],
  providers: [
    { id: 'gw', name: 'Gateway', detail: 'https://gw/v1', fromProject: false, state: 'new' },
    { id: 'old', name: 'Old', detail: 'https://old/v1', fromProject: false, state: 'present', note: 'Already set up here as "Mine"; left as it is.' },
  ],
  servers: [{ id: 'repo', name: 'repo', detail: 'node x.js', fromProject: true, state: 'new' }],
  skills: [{ id: 'deploy', name: 'deploy', detail: 'How we deploy', fromProject: false, state: 'new' }],
  tools: [{ name: 'lint', file: 'C:/u/tools/lint.ts' }],
}
const button = (text: string): HTMLButtonElement | undefined => [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))

beforeEach(() => {
  sent.length = 0
  localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<OpenCodeImport transport={transport} />))
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('Import from OpenCode', () => {
  it('is not there when there is no OpenCode to read', () => {
    expect(sent).toEqual([{ type: 'requestOpenCodeSetup' }])
    act(() => deliver({ ...setup, available: false }))
    expect(container.textContent).toBe('')
  })

  it('ticks what is new and yours, leaves what the project brought, and cannot tick what is already here', () => {
    act(() => deliver(setup))
    const boxes = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
    expect(boxes.map((b) => [b.checked, b.disabled])).toEqual([[true, false], [false, true], [false, false], [true, false]])
    expect(boxes[1]?.title).toContain('left as it is')
    act(() => boxes[2]!.click())
    act(() => button('Import 3')!.click())
    expect(sent.at(-1)).toEqual({ type: 'importOpenCodeSetup', providers: ['gw'], servers: ['repo'], skills: ['deploy'], audience: 'me' })
    expect(button('Importing')?.disabled).toBe(true)
    act(() => deliver({ ...setup, providers: [{ ...setup.providers[0], state: 'present', note: 'Already set up.' }], servers: [], skills: [], result: { ok: true, lines: ['Added the provider Gateway.'] } }))
    expect(container.textContent).toContain('Added the provider Gateway.')
    expect([...container.querySelectorAll('button')].some((b) => b.disabled && b.title === 'Everything in OpenCode is already here.')).toBe(true)
  })

  it('asks the assistant to rewrite TypeScript tools, except in Fire Open Code where they already work', () => {
    act(() => deliver(setup))
    act(() => button('Ask the assistant')!.click())
    expect(sent.at(-1)).toEqual({ type: 'convertOpenCodeTools', files: ['C:/u/tools/lint.ts'] })
    act(() => deliver({ ...setup, inOpenCode: true }))
    expect(button('Ask the assistant')).toBeUndefined()
  })
})
