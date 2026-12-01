import { useEffect, useMemo, useState, type ReactElement } from 'react'

import type { FontSettings, HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { BASE_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE, applyFont, cssFontFamily } from '../styles.js'
import { colors, fontFamily, fs, labelStyle, secondaryButtonStyle, textFieldStyle } from '../theme.js'
import { Panel } from './Panel.js'

/**
 * Settings -> Appearance -> Text: the text size, the chat font and the code font. Asked for: "provide a way to increase
 * or set font size, along to choose custom font based on available fonts in the system, in fire code if this setup is
 * done for one chat, it should be reflecting in all the chats".
 *
 * The fonts offered are the ones installed on this machine, read by the host (`requestSystemFonts`); a name can also be
 * typed. A change is shown at once (`applyFont`) and saved; in Fire Code it is Fire Code's, for every chat.
 */
export function FontSection(props: { transport: Transport; font: FontSettings | undefined; appearanceFrom?: string | undefined }): ReactElement {
  const { transport } = props
  const font = props.font ?? {}
  const [families, setFamilies] = useState<string[] | undefined>(undefined)
  const [fontsError, setFontsError] = useState<string | undefined>(undefined)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'systemFonts') {
        setFamilies(message.families)
        setFontsError(message.error)
      }
    })
    transport.post({ type: 'requestSystemFonts' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  const change = (patch: { family?: string | null; codeFamily?: string | null; size?: number | null }): void => {
    // Shown at once; the saved settings come back and apply the same values.
    const next: FontSettings = { ...font }
    if (patch.family !== undefined) {
      if (patch.family === null) delete next.family
      else next.family = patch.family
    }
    if (patch.codeFamily !== undefined) {
      if (patch.codeFamily === null) delete next.codeFamily
      else next.codeFamily = patch.codeFamily
    }
    if (patch.size !== undefined) {
      if (patch.size === null) delete next.size
      else next.size = patch.size
    }
    applyFont(next)
    transport.post({ type: 'setFont', ...patch } satisfies UiToHostMessage)
  }

  const size = font.size ?? BASE_FONT_SIZE
  const step = (delta: number): void => {
    const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size + delta))
    change({ size: next === BASE_FONT_SIZE ? null : next })
  }
  const summary = [font.size !== undefined ? `${String(font.size)} px` : undefined, font.family, font.codeFamily].filter((part) => part !== undefined).join(' · ') || 'Editor default'

  return (
    <Panel id="appearance.text" title="Text" summary={summary} defaultOpen>
      {props.appearanceFrom !== undefined && (
        <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>Set here, it applies to every chat in {props.appearanceFrom}.</p>
      )}
      <label style={labelStyle()} htmlFor="font-size">
        Text size
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 12 }}>
        <button type="button" aria-label="Smaller text" title="Smaller text" style={{ ...secondaryButtonStyle(), minWidth: 30 }} disabled={size <= MIN_FONT_SIZE} onClick={() => step(-1)}>
          A−
        </button>
        <input
          id="font-size"
          type="number"
          min={MIN_FONT_SIZE}
          max={MAX_FONT_SIZE}
          step={0.5}
          value={size}
          onChange={(event) => {
            const parsed = Number.parseFloat(event.target.value)
            if (Number.isFinite(parsed) && parsed >= MIN_FONT_SIZE && parsed <= MAX_FONT_SIZE) change({ size: parsed === BASE_FONT_SIZE ? null : parsed })
          }}
          style={{ ...textFieldStyle(), width: 64 }}
        />
        <span style={{ color: colors.muted, fontSize: fs(11) }}>px</span>
        <button type="button" aria-label="Larger text" title="Larger text" style={{ ...secondaryButtonStyle(), minWidth: 30 }} disabled={size >= MAX_FONT_SIZE} onClick={() => step(1)}>
          A+
        </button>
        {font.size !== undefined && (
          <button type="button" style={secondaryButtonStyle()} onClick={() => change({ size: null })}>
            Default ({BASE_FONT_SIZE})
          </button>
        )}
      </div>
      <FontPicker
        id="font-family"
        label="Chat font"
        value={font.family}
        families={families}
        onChange={(family) => change({ family: family ?? null })}
        sample="The quick brown fox jumps over the lazy dog"
      />
      <FontPicker
        id="font-code-family"
        label="Code font"
        value={font.codeFamily}
        families={families}
        onChange={(codeFamily) => change({ codeFamily: codeFamily ?? null })}
        sample="const total = items.reduce((sum, x) => sum + x, 0)"
        code
      />
      <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
        {families === undefined
          ? 'Reading the fonts on this machine…'
          : fontsError !== undefined
            ? `The fonts on this machine could not be read (${fontsError}) - type a font's name instead.`
            : `${String(families.length)} fonts on this machine. Type to filter, or type any font's name.`}
      </span>
    </Panel>
  )
}

function FontPicker(props: {
  id: string
  label: string
  value: string | undefined
  families: string[] | undefined
  onChange: (family: string | undefined) => void
  sample: string
  code?: boolean
}): ReactElement {
  const [text, setText] = useState(props.value ?? '')
  const [open, setOpen] = useState(false)
  useEffect(() => setText(props.value ?? ''), [props.value])
  const matches = useMemo(() => {
    const query = text.trim().toLowerCase()
    const all = props.families ?? []
    const list = query === '' || query === (props.value ?? '').toLowerCase() ? all : all.filter((family) => family.toLowerCase().includes(query))
    return list.slice(0, 60)
  }, [text, props.families, props.value])
  const commit = (family: string | undefined): void => {
    const clean = family?.trim()
    setOpen(false)
    if (clean === undefined || clean === '') {
      setText('')
      if (props.value !== undefined) props.onChange(undefined)
      return
    }
    if (cssFontFamily(clean) === undefined) return
    setText(clean)
    if (clean !== props.value) props.onChange(clean)
  }
  const preview = props.value !== undefined ? cssFontFamily(props.value) : undefined
  return (
    <div style={{ marginBottom: 12, position: 'relative' }}>
      <label style={labelStyle()} htmlFor={props.id}>
        {props.label}
      </label>
      <div style={{ display: 'flex', gap: 6 }}>
        <input
          id={props.id}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={text}
          placeholder={props.code === true ? "The editor's code font" : "The editor's font"}
          onChange={(event) => {
            setText(event.target.value)
            setOpen(true)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(text)
            if (event.key === 'Escape') {
              setText(props.value ?? '')
              setOpen(false)
            }
          }}
          style={{ ...textFieldStyle(), flex: 1, minWidth: 0 }}
        />
        {props.value !== undefined && (
          <button type="button" style={secondaryButtonStyle()} onClick={() => commit(undefined)}>
            Default
          </button>
        )}
      </div>
      {open && matches.length > 0 && (
        <div
          role="listbox"
          aria-label={props.label}
          style={{
            position: 'absolute',
            zIndex: 20,
            left: 0,
            right: 0,
            maxHeight: 220,
            overflowY: 'auto',
            background: colors.inputBackground,
            border: `1px solid ${colors.border}`,
            borderRadius: 4,
            marginTop: 2,
          }}
        >
          {matches.map((family) => (
            <div
              key={family}
              role="option"
              aria-selected={family === props.value}
              onMouseDown={(event) => {
                event.preventDefault()
                commit(family)
              }}
              style={{ padding: '4px 8px', cursor: 'pointer', fontFamily: `${cssFontFamily(family) ?? ''}, ${fontFamily}`, fontSize: fs(13), color: family === props.value ? colors.accent : colors.foreground }}
            >
              {family}
            </div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 4, color: colors.muted, fontSize: fs(12), fontFamily: preview !== undefined ? `${preview}, ${fontFamily}` : props.code === true ? 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))' : fontFamily }}>
        {props.sample}
      </div>
    </div>
  )
}
