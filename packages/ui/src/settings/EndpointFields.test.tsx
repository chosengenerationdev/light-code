// @vitest-environment jsdom
import type { ProfileInput } from '@light-code/core/browser'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ProviderForm } from './ProviderForm.js'

/** A gateway's own model-list address is typed here and saved; a certificate the form does not show survives a save. */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let host: HTMLDivElement
let root: Root
beforeEach(() => {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('the addresses of a provider', () => {
  it('shows them, saves what is typed, and drops a cleared one', () => {
    let saved: ProfileInput | undefined
    act(() =>
      root.render(
        <ProviderForm
          initial={{ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://gw.test/v1', model: 'qwen', authType: 'none', hasApiKey: false, hasClientSecret: false, hasCertPassphrase: false, endpoints: { chatUrl: '/chat', source: 'Wiki' }, connectionTls: { certFile: 'C:/own.crt' } }}
          onSave={(input) => (saved = input)}
          onCancel={() => undefined}
          onRequestModels={() => undefined}
          onTestConnection={() => undefined}
          models={[]}
          modelsLoading={false}
          testRunning={false}
        />,
      ),
    )
    const type = (id: string, value: string): void => {
      const input = host.querySelector<HTMLInputElement>(`#${id}`)
      if (input === null) throw new Error(`${id} not shown`)
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    expect(host.querySelector<HTMLInputElement>('#lc-endpoint-chatUrl')?.value).toBe('/chat')
    expect(host.textContent).toContain('Set up from: Wiki')
    type('lc-endpoint-modelsUrl', 'https://gw.test/catalogue')
    type('lc-endpoint-chatUrl', '')
    act(() => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Save')?.click())
    expect(saved?.endpoints).toMatchObject({ modelsUrl: 'https://gw.test/catalogue', source: 'Wiki' })
    expect(saved?.endpoints?.chatUrl).toBeUndefined()
    expect(saved?.connectionTls?.certFile).toBe('C:/own.crt')
  })
})
