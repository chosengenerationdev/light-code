import { useEffect, useRef, useState, type ReactElement } from 'react'

import { colors, fs, secondaryButtonStyle } from './theme.js'
import { disabledWhen } from './disabledWhen.js'

type Level = 'off' | 'low' | 'medium' | 'high'

const NAMES: Record<Level, string> = { off: 'Off', low: 'Low', medium: 'Medium', high: 'High' }

/**
 * The Thinking control beside the model picker (asked for: "a vertical slider, shown when the user clicks a button, to
 * choose the thinking effort for that model", hidden for models with nothing to adjust).
 *
 * A button shows the level in use; clicking it opens a small panel with a vertical slider - Off / Low / Medium / High
 * for a model with depths, Off / On for one that only switches thinking on or off - and "Model default" to send nothing.
 * The choice is kept for the selected model only. The caller does not render this at all for `none`.
 */
export function ThinkingSlider(props: {
  control: 'levels' | 'onoff'
  level: Level | undefined
  busy: boolean
  onChange: (level: Level | null) => void
}): ReactElement {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const steps: Level[] = props.control === 'levels' ? ['off', 'low', 'medium', 'high'] : ['off', 'high']
  const name = (level: Level): string => (props.control === 'onoff' ? (level === 'off' ? 'Off' : 'On') : NAMES[level])
  // A level the model's steps do not have (Medium on an on/off model) reads as the nearest: anything above off is on.
  const index = props.level === undefined ? -1 : props.control === 'onoff' ? (props.level === 'off' ? 0 : 1) : steps.indexOf(props.level)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent): void => {
      if (box.current !== null && !box.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  useEffect(() => {
    if (props.busy) setOpen(false)
  }, [props.busy])

  const label = index === -1 ? 'Default' : name(steps[index]!)
  return (
    <div ref={box} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        aria-label="Thinking"
        aria-expanded={open}
        style={{ ...secondaryButtonStyle(), fontSize: fs(11), padding: '1px 6px', whiteSpace: 'nowrap' }}
        {...disabledWhen([props.busy, 'A reply is running. Wait for it to finish, or press Stop.'], {
          enabledTitle: `How much this model thinks before answering: ${label}. Kept for this model only.`,
        })}
        onClick={() => setOpen((value) => !value)}
      >
        Thinking: {label}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Thinking level"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 4px)',
            left: 0,
            zIndex: 20,
            background: colors.background,
            border: `1px solid ${colors.border}`,
            borderRadius: 6,
            padding: 8,
            boxShadow: '0 4px 12px rgba(0,0,0,0.25)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            minWidth: 120,
          }}
        >
          <div style={{ display: 'flex', gap: 8, alignItems: 'stretch' }}>
            <input
              type="range"
              aria-label="Thinking level"
              min={0}
              max={steps.length - 1}
              step={1}
              value={Math.max(index, 0)}
              onChange={(event) => props.onChange(steps[Number(event.target.value)] ?? 'off')}
              style={{ writingMode: 'vertical-lr', direction: 'rtl', height: steps.length * 22, margin: 0, cursor: 'pointer' }}
            />
            <div style={{ display: 'flex', flexDirection: 'column-reverse', justifyContent: 'space-between', fontSize: fs(11) }}>
              {steps.map((step, position) => (
                <button
                  key={step}
                  type="button"
                  onClick={() => props.onChange(step)}
                  title={`Set thinking to ${name(step)}`}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    textAlign: 'left',
                    cursor: 'pointer',
                    fontSize: fs(11),
                    color: position === index ? colors.accent : colors.foreground,
                    fontWeight: position === index ? 600 : 400,
                  }}
                >
                  {name(step)}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            title="Send no thinking setting, so the model or server decides"
            onClick={() => {
              props.onChange(null)
              setOpen(false)
            }}
            style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontSize: fs(11), color: index === -1 ? colors.accent : colors.muted }}
          >
            Model default
          </button>
        </div>
      )}
    </div>
  )
}
