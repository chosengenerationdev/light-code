import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'
import { createContext, useContext, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { colors, fs } from '../theme.js'

/**
 * Pictures drawn in the chat and in a skill's preview (asked for: "in general it should be able to display images").
 *
 * A picture on disk is asked of the host (`requestLocalImage`), which reads it under read_file's rules and answers
 * with a `data:` URI - the one kind of image every host's page policy allows. Answers are kept by source for the
 * page's life, so a long chat asks for each picture once. A web address is never fetched (invariant 4): its words
 * are shown instead.
 */

export interface LoadedImage {
  dataUri?: string
  problem?: string
}

interface LocalImages {
  get(src: string, skill?: string): LoadedImage | undefined
  request(src: string, skill?: string): void
  /** The skill pictures named relative to, inside a skill's preview. */
  skill?: string | undefined
}

const Context = createContext<LocalImages | undefined>(undefined)

export function imageKey(src: string, skill?: string): string {
  return `${skill ?? ''}\u0000${src}`
}

/** One cache per page, fed by the host's `localImage` answers. */
export function createLocalImages(transport: Transport): { images: LocalImages; subscribe: (listener: () => void) => () => void } {
  const cache = new Map<string, LoadedImage>()
  const asked = new Set<string>()
  const listeners = new Set<() => void>()
  transport.onMessage((raw) => {
    const message = raw as HostToUiMessage
    if (message.type !== 'localImage') return
    const key = imageKey(message.src, message.skill)
    cache.set(key, message.dataUri !== undefined ? { dataUri: message.dataUri } : { problem: message.problem ?? 'The picture could not be read.' })
    for (const listener of listeners) listener()
  })
  return {
    images: {
      get: (src, skill) => cache.get(imageKey(src, skill)),
      request: (src, skill) => {
        const key = imageKey(src, skill)
        if (asked.has(key)) return
        asked.add(key)
        transport.post({ type: 'requestLocalImage', src, ...(skill !== undefined ? { skill } : {}) } satisfies UiToHostMessage)
      },
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

export function LocalImagesProvider(props: { value: ReturnType<typeof createLocalImages>; children: ReactNode }): ReactElement {
  const [, setVersion] = useState(0)
  useEffect(() => props.value.subscribe(() => setVersion((v) => v + 1)), [props.value])
  // A fresh object each answer, so everything reading pictures redraws when one arrives.
  return <Context.Provider value={{ ...props.value.images }}>{props.children}</Context.Provider>
}

/** Inside a skill's preview, pictures are named relative to that skill. */
export function SkillPictures(props: { skill: string; children: ReactNode }): ReactElement {
  const outer = useContext(Context)
  return <Context.Provider value={outer === undefined ? undefined : { ...outer, skill: props.skill }}>{props.children}</Context.Provider>
}

const WEB = /^[a-z][a-z0-9+.-]*:\/\//i

/** Exported for tests: what a source is - drawn as it is, asked of the host, or not fetched at all. */
export function sourceKind(src: string): 'data' | 'web' | 'local' {
  if (/^data:image\//i.test(src)) return 'data'
  if (WEB.test(src) && !/^file:/i.test(src)) return 'web'
  return 'local'
}

export function LocalImage(props: { src: string; alt?: string; caption?: string; skill?: string; inline?: boolean; maxHeight?: number }): ReactElement {
  const images = useContext(Context)
  const skill = props.skill ?? images?.skill
  const kind = sourceKind(props.src)
  const [open, setOpen] = useState(false)
  const loaded: LoadedImage | undefined = kind === 'data' ? { dataUri: props.src } : kind === 'web' ? { problem: 'Pictures from the web are not loaded.' } : images?.get(props.src, skill)
  useEffect(() => {
    if (kind === 'local' && loaded === undefined) images?.request(props.src, skill)
  }, [kind, loaded, images, props.src, skill])

  const label = props.alt ?? props.caption ?? ''
  if (loaded?.dataUri === undefined) {
    return (
      <span
        data-lc-image-missing=""
        title={loaded?.problem ?? 'Loading the picture...'}
        style={{ display: props.inline === true ? 'inline-block' : 'block', color: colors.muted, fontSize: fs(11), border: `1px dashed ${colors.border}`, borderRadius: 4, padding: '4px 8px', margin: '4px 0' }}
      >
        {loaded?.problem === undefined ? `Loading ${label || 'picture'}...` : `${label !== '' ? `${label}: ` : ''}${loaded.problem}`}
      </span>
    )
  }
  return (
    <span style={{ display: props.inline === true ? 'inline-block' : 'block', margin: '4px 0', maxWidth: '100%' }}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Show it full size"
        style={{ all: 'unset', cursor: 'zoom-in', display: 'block', maxWidth: '100%' }}
      >
        <img
          src={loaded.dataUri}
          alt={label}
          style={{ maxWidth: '100%', maxHeight: props.maxHeight ?? 480, objectFit: 'contain', borderRadius: 4, border: `1px solid ${colors.border}`, display: 'block' }}
        />
      </button>
      {props.caption !== undefined && props.caption !== '' && (
        <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 2 }}>{props.caption}</span>
      )}
      {open && <Lightbox src={loaded.dataUri} alt={label} onClose={() => setOpen(false)} />}
    </span>
  )
}

/** The picture at full size over the page; Esc, a click or the close button puts it away. */
export function Lightbox(props: { src: string; alt: string; onClose: () => void }): ReactElement {
  useEffect(() => {
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [props])
  return (
    <span
      role="dialog"
      aria-label={props.alt !== '' ? props.alt : 'Picture'}
      onClick={props.onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.78)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, cursor: 'zoom-out' }}
    >
      <img src={props.src} alt={props.alt} style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain', boxShadow: '0 4px 24px rgba(0,0,0,0.5)' }} />
      <button
        type="button"
        aria-label="Close"
        onClick={props.onClose}
        style={{ position: 'fixed', top: 10, right: 14, fontSize: fs(20), background: 'transparent', color: '#fff', border: 'none', cursor: 'pointer' }}
      >
        ×
      </button>
    </span>
  )
}
