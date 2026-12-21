import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { disabledWhen } from '../disabledWhen.js'
import { SkillPictures } from '../images/localImages.js'
import { MarkdownView } from '../MarkdownView.js'
import { colors, fs, primaryButtonStyle, secondaryButtonStyle, textFieldStyle } from '../theme.js'

/**
 * A skill's text with its pictures in place, and adding pictures to it (asked for: "add capability to show images with
 * in skills and to add images to the skills").
 *
 * The preview is the skill's own Markdown, drawn with the chat's renderer, its `![..](images/x.png)` read from the
 * skill's folder by the host. Adding goes through the same `add_skill_images` the assistant uses - copied beside the
 * skill, listed at its end with the caption and description, the version raised, published where the skill is
 * shared - so a picture added here and one added by the assistant are the same thing. Pressing Add is the approval.
 */

interface Chosen {
  name: string
  data: string
  preview: string
  alt: string
  description: string
}

/** Bytes, as the host allows for a skill's picture. */
const MAX_BYTES = 2 * 1024 * 1024

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read.'))
    reader.readAsDataURL(file)
  })
}

export function SkillPicturesPanel(props: { transport: Transport; skill: string; canAdd: boolean; whyNot?: string | undefined }): ReactElement {
  const [previewing, setPreviewing] = useState(false)
  const [body, setBody] = useState<{ text?: string; problem?: string } | undefined>(undefined)
  const [adding, setAdding] = useState(false)
  const [chosen, setChosen] = useState<Chosen[]>([])
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<{ ok: boolean; text: string } | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)

  useEffect(
    () =>
      props.transport.onMessage((raw) => {
        const message = raw as HostToUiMessage
        if (message.type === 'skillBody' && message.skill === props.skill) {
          setBody(message.body !== undefined ? { text: message.body } : { problem: message.problem ?? 'The skill could not be read.' })
        } else if (message.type === 'skillImagesAdded' && message.skill === props.skill) {
          setBusy(false)
          if (message.problem !== undefined) {
            setOutcome({ ok: false, text: message.problem })
          } else {
            setOutcome({ ok: true, text: `Added ${(message.added ?? []).join(', ')}.` })
            setChosen([])
            setAdding(false)
            // The text changed: a preview that is open shows the new pictures.
            if (previewing) props.transport.post({ type: 'requestSkillBody', skill: props.skill } satisfies UiToHostMessage)
          }
        }
      }),
    [props.transport, props.skill, previewing],
  )

  const preview = (): void => {
    const next = !previewing
    setPreviewing(next)
    if (next) {
      setBody(undefined)
      props.transport.post({ type: 'requestSkillBody', skill: props.skill } satisfies UiToHostMessage)
    }
  }

  const take = async (files: readonly File[]): Promise<void> => {
    const pictures = files.filter((file) => file.type.startsWith('image/'))
    if (pictures.length === 0) {
      setOutcome({ ok: false, text: 'Those are not pictures (png, jpg, gif, webp or svg).' })
      return
    }
    const next: Chosen[] = []
    for (const file of pictures) {
      if (file.size > MAX_BYTES) {
        setOutcome({ ok: false, text: `${file.name} is ${String(Math.round(file.size / 1024))} KB - a skill's pictures are at most 2 MB each.` })
        continue
      }
      const url = await readAsDataUrl(file)
      const name = file.name !== '' && file.name !== 'image.png' ? file.name : `pasted-${String(Date.now())}.${file.type.split('/')[1] ?? 'png'}`
      next.push({ name, data: url.slice(url.indexOf(',') + 1), preview: url, alt: name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), description: '' })
    }
    setChosen((prev) => [...prev, ...next].slice(0, 12))
  }

  const add = (): void => {
    setBusy(true)
    setOutcome(undefined)
    props.transport.post({
      type: 'addSkillImages',
      skill: props.skill,
      images: chosen.map((picture) => ({ name: picture.name, data: picture.data, alt: picture.alt, ...(picture.description.trim() !== '' ? { description: picture.description } : {}) })),
    } satisfies UiToHostMessage)
  }

  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" style={secondaryButtonStyle()} aria-expanded={previewing} onClick={preview} title="The skill's text, with its pictures where it puts them">
          {previewing ? 'Hide preview' : 'Preview'}
        </button>
        <button
          type="button"
          style={secondaryButtonStyle()}
          aria-expanded={adding}
          {...disabledWhen([!props.canAdd, props.whyNot ?? 'This skill is a shared or read-only copy - pictures are added where it is written.'], { enabledTitle: 'Add screenshots or diagrams to this skill' })}
          onClick={() => {
            setAdding(!adding)
            setOutcome(undefined)
          }}
        >
          Add pictures…
        </button>
      </div>

      {previewing && (
        <div data-lc-skill-preview="" style={{ marginTop: 6, padding: '8px 10px', border: `1px solid ${colors.border}`, borderRadius: 6, maxHeight: 520, overflow: 'auto' }}>
          {body === undefined ? (
            <span style={{ color: colors.muted, fontSize: fs(11) }}>Reading the skill...</span>
          ) : body.problem !== undefined ? (
            <span style={{ color: colors.error, fontSize: fs(11) }}>{body.problem}</span>
          ) : (
            <SkillPictures skill={props.skill}>
              <MarkdownView text={body.text ?? ''} />
            </SkillPictures>
          )}
        </div>
      )}

      {adding && (
        <div
          data-lc-skill-add-pictures=""
          tabIndex={0}
          onPaste={(event) => void take(Array.from(event.clipboardData.files))}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            void take(Array.from(event.dataTransfer.files))
          }}
          style={{ marginTop: 6, padding: 10, border: `1px dashed ${colors.border}`, borderRadius: 6, display: 'grid', gap: 8 }}
        >
          <div style={{ color: colors.muted, fontSize: fs(11) }}>
            Choose pictures, paste one (Ctrl+V here) or drop them here. Each gets a caption, and a description of what it shows is worth writing:
            it goes into the skill as text, so the skill is found by it and read by anyone whose copy cannot show pictures.
          </div>
          <div>
            <button type="button" style={secondaryButtonStyle()} onClick={() => input.current?.click()}>
              Choose pictures…
            </button>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
              multiple
              hidden
              aria-label="Pictures to add"
              onChange={(event) => {
                void take(Array.from(event.target.files ?? []))
                event.target.value = ''
              }}
            />
          </div>
          {chosen.map((picture, index) => (
            <div key={`${picture.name}-${String(index)}`} style={{ display: 'grid', gridTemplateColumns: '96px 1fr', gap: 8, alignItems: 'start' }}>
              <img src={picture.preview} alt={picture.alt} style={{ width: 96, maxHeight: 72, objectFit: 'contain', border: `1px solid ${colors.border}`, borderRadius: 4 }} />
              <div style={{ display: 'grid', gap: 4 }}>
                <span style={{ fontSize: fs(10), color: colors.muted }}>
                  {picture.name}{' '}
                  <button type="button" style={{ ...secondaryButtonStyle(), padding: '0 6px' }} onClick={() => setChosen((prev) => prev.filter((_, at) => at !== index))}>
                    Remove
                  </button>
                </span>
                <input
                  aria-label={`Caption for ${picture.name}`}
                  placeholder="Caption (required)"
                  value={picture.alt}
                  onChange={(event) => setChosen((prev) => prev.map((p, at) => (at === index ? { ...p, alt: event.target.value } : p)))}
                  style={textFieldStyle()}
                />
                <textarea
                  aria-label={`What ${picture.name} shows`}
                  placeholder="What it shows (optional, but it makes the skill findable)"
                  value={picture.description}
                  rows={2}
                  onChange={(event) => setChosen((prev) => prev.map((p, at) => (at === index ? { ...p, description: event.target.value } : p)))}
                  style={textFieldStyle()}
                />
              </div>
            </div>
          ))}
          <div>
            <button
              type="button"
              style={primaryButtonStyle(chosen.length === 0 || busy)}
              {...disabledWhen([chosen.length === 0, 'Choose a picture first.'], [chosen.some((p) => p.alt.trim() === ''), 'Every picture needs a caption.'], [busy, 'Adding them...'])}
              onClick={add}
            >
              {busy ? 'Adding…' : `Add ${chosen.length > 1 ? `${String(chosen.length)} pictures` : 'picture'} to the skill`}
            </button>
          </div>
        </div>
      )}
      {outcome !== undefined && (
        <div role="status" style={{ marginTop: 4, fontSize: fs(11), color: outcome.ok ? colors.muted : colors.error }}>
          {outcome.text}
        </div>
      )}
    </div>
  )
}
