// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'

import type { Transport } from '@light-code/core/browser'

import { MarkdownView } from '../MarkdownView.js'
import { MessageList } from '../MessageList.js'
import { SkillPicturesPanel } from '../settings/SkillPictures.js'
import { createLocalImages, LocalImage, LocalImagesProvider, sourceKind } from './localImages.js'

/**
 * Asked for: "in general it should be able to display images, for ex: when a screen is captured if it wants to show
 * it to me, it should be able to display it in the chat", and "show images with in skills and ... add images to the
 * skills".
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

function mount(element: ReactElement): HTMLElement {
  const container = document.createElement('div')
  document.body.appendChild(container)
  containers.push(container)
  act(() => createRoot(container).render(element))
  return container
}

const DATA = 'data:image/png;base64,iVBORw0KGgo='

function withImages(transport: Transport, element: ReactElement): ReactElement {
  return <LocalImagesProvider value={createLocalImages(transport)}>{element}</LocalImagesProvider>
}

describe('pictures in the chat', () => {
  it('tells a picture on disk from a data URI and from the web', () => {
    expect(sourceKind(DATA)).toBe('data')
    expect(sourceKind('https://example.com/a.png')).toBe('web')
    expect(sourceKind('C:\\shots\\a.png')).toBe('local')
    expect(sourceKind('shots/a.png')).toBe('local')
  })

  it('asks the host for a picture on disk once, draws the answer, and opens it full size', () => {
    const { transport, sent, deliver } = fakeTransport()
    const view = mount(withImages(transport, <div><LocalImage src="shots/a.png" caption="Step 1" /><LocalImage src="shots/a.png" /></div>))
    expect(sent.filter((m) => m.type === 'requestLocalImage')).toEqual([{ type: 'requestLocalImage', src: 'shots/a.png' }])
    expect(view.textContent).toContain('Loading')
    deliver({ type: 'localImage', src: 'shots/a.png', dataUri: DATA })
    expect(view.querySelectorAll('img')).toHaveLength(2)
    expect(view.textContent).toContain('Step 1')
    act(() => view.querySelector('button')?.click())
    expect(document.querySelector('[role="dialog"] img')?.getAttribute('src')).toBe(DATA)
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })))
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('says why a picture cannot be drawn, and never fetches the web', () => {
    const { transport, sent, deliver } = fakeTransport()
    const view = mount(withImages(transport, <MarkdownView text={'See ![the gear](shots/x.png) and ![web](https://example.com/w.png)'} />))
    expect(sent.map((m) => m.src)).toEqual(['shots/x.png'])
    deliver({ type: 'localImage', src: 'shots/x.png', problem: 'Access to "shots/x.png" is denied.' })
    expect(view.textContent).toContain('the gear: Access to "shots/x.png" is denied.')
    expect(view.textContent).toContain('web: Pictures from the web are not loaded.')
    expect(view.querySelector('img')).toBeNull()
  })

  it('shows attached pictures in the sent message, and show_image pictures on the assistant side', () => {
    const { transport } = fakeTransport()
    const view = mount(
      withImages(
        transport,
        <MessageList
          error={undefined}
          messages={[
            { kind: 'text', role: 'user', content: 'what is this?', images: [DATA] },
            { kind: 'image', images: [{ src: DATA, caption: 'Step 2 - the Alerts tab' }], from: 'screen_capture' },
          ]}
        />,
      ),
    )
    expect(view.querySelector('[data-lc-sent-images] img')?.getAttribute('src')).toBe(DATA)
    expect(view.textContent).not.toContain('image(s) attached')
    expect(view.querySelector('[data-lc-shown-images] img')?.getAttribute('src')).toBe(DATA)
    expect(view.textContent).toContain('From screen_capture')
    expect(view.textContent).toContain('Step 2 - the Alerts tab')
  })
})

describe('pictures in a skill', () => {
  it("previews a skill with its pictures read from the skill's folder", () => {
    const { transport, sent, deliver } = fakeTransport()
    const view = mount(withImages(transport, <SkillPicturesPanel transport={transport} skill="tour" canAdd />))
    act(() => (Array.from(view.querySelectorAll('button')).find((b) => b.textContent === 'Preview') as HTMLButtonElement).click())
    expect(sent).toContainEqual({ type: 'requestSkillBody', skill: 'tour' })
    deliver({ type: 'skillBody', skill: 'tour', body: 'Open it.\n\n![Settings](images/s.png)' })
    expect(sent).toContainEqual({ type: 'requestLocalImage', src: 'images/s.png', skill: 'tour' })
    deliver({ type: 'localImage', src: 'images/s.png', skill: 'tour', dataUri: DATA })
    expect(view.querySelector('[data-lc-skill-preview] img')?.getAttribute('src')).toBe(DATA)
  })

  it('adds chosen pictures with their captions, and refuses where the skill cannot be changed', async () => {
    const { transport, sent, deliver } = fakeTransport()
    const view = mount(<SkillPicturesPanel transport={transport} skill="tour" canAdd />)
    act(() => (Array.from(view.querySelectorAll('button')).find((b) => b.textContent === 'Add pictures…') as HTMLButtonElement).click())
    const input = view.querySelector('input[type="file"]') as HTMLInputElement
    const file = new File([new Uint8Array([137, 80, 78, 71])], 'open-settings.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const caption = view.querySelector('input[aria-label^="Caption"]') as HTMLInputElement
    expect(caption.value).toBe('open settings')
    const add = Array.from(view.querySelectorAll('button')).find((b) => b.textContent?.startsWith('Add picture to')) as HTMLButtonElement
    act(() => add.click())
    const message = sent.find((m) => m.type === 'addSkillImages') as { skill: string; images: { name: string; data: string; alt: string }[] }
    expect(message.skill).toBe('tour')
    expect(message.images[0]).toMatchObject({ name: 'open-settings.png', alt: 'open settings', data: 'iVBORw==' })
    deliver({ type: 'skillImagesAdded', skill: 'tour', added: ['open-settings.png'] })
    expect(view.textContent).toContain('Added open-settings.png.')

    const readOnly = mount(<SkillPicturesPanel transport={transport} skill="theirs" canAdd={false} whyNot="Kept in the team bucket." />)
    const button = Array.from(readOnly.querySelectorAll('button')).find((b) => b.textContent === 'Add pictures…') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.title).toBe('Kept in the team bucket.')
  })
})
