// @vitest-environment jsdom
import type { ProfileInput, ProfileSummary, Transport } from '@light-code/core/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ProvidersTab } from './ProvidersTab.js'

/** Settings → Providers: a provider saved half set up, and handed to the assistant with the wiki to follow. */
let container: HTMLDivElement
let root: Root
let posted: { type: string; text?: string }[]
let saved: ProfileInput[]
let hear: (message: unknown) => void

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  posted = []
  saved = []
  const listeners = new Set<(message: unknown) => void>()
  hear = (message) => act(() => listeners.forEach((listener) => listener(message)))
  const transport = { post: (m: never) => posted.push(m), onMessage: (l: (m: unknown) => void) => (listeners.add(l), () => listeners.delete(l)) } as unknown as Transport
  const none = (): void => undefined
  const draft = { id: 'd', label: 'gw.test', wireFormat: 'openai', baseUrl: 'https://gw.test/v1', model: '', authType: 'apigeeMtls', hasApiKey: false, hasClientSecret: false, hasCertPassphrase: false, missing: ['model', 'client secret'] } as ProfileSummary
  act(() =>
    root.render(
      <ProvidersTab transport={transport} profiles={[]} drafts={[draft]} agentCanFix activeProfileId={undefined} onSave={(input) => saved.push(input)} onDuplicate={none} onDelete={none} onSetActive={none} onExport={none} onImport={none} onRequestModels={none} onTestConnection={none} onEditingChange={none} models={[]} modelsLoading={false} testRunning={false} />,
    ),
  )
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})
const button = (text: string): HTMLButtonElement => [...container.querySelectorAll('button')].find((b) => b.textContent?.includes(text) || b.getAttribute('aria-label') === text)!

describe('an unfinished provider', () => {
  it('is listed with what it needs, and asks the assistant to finish it from the wiki', () => {
    expect(container.textContent).toContain('Still needed: model, client secret')
    act(() => button('Finish with the assistant').click())
    const box = container.querySelector('textarea')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'LLM gateway page')
      box.dispatchEvent(new Event('input', { bubbles: true }))
    })
    act(() => button('Put it in the chat').click())
    const ask = posted.find((m) => m.type === 'askInChat')?.text ?? ''
    for (const part of ['gw.test', 'LLM gateway page', 'test_provider_setup', 'setup_provider']) expect(ask).toContain(part)
  })

  it('keeps the form open with the reason when a save is refused, and closes it once saved', () => {
    act(() => button('Edit').click())
    act(() => button('Save unfinished').click())
    expect(saved[0]).toMatchObject({ id: 'd', unfinished: true })
    hear({ type: 'profileSaveProblem', message: 'certificate folder is inside the workspace' })
    expect(container.textContent).toContain('certificate folder is inside the workspace')
    act(() => button('Save unfinished').click())
    hear({ type: 'profiles', profiles: [], drafts: [] })
    expect(container.textContent).toContain('Still needed')
  })
})
