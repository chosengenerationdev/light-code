import { useEffect, useRef, useState, type ReactElement } from 'react'

import { colors, fs, secondaryButtonStyle } from './theme.js'
import { disabledWhen } from './disabledWhen.js'

type Level = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

const NAMES: Record<Level, string> = { off: 'Off', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }
const ORDER: Level[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

/** The step a level shows as: itself, else the nearest step (upward on a tie) - core's `clampThinking`, the same rule. */
function nearest(level: Level, steps: Level[]): number {
  if (steps.includes(level)) return steps.indexOf(level)
  const at = ORDER.indexOf(level)
  let best = 0
  steps.forEach((step, index) => {
    const d = Math.abs(ORDER.indexOf(step) - at)
    const bestD = Math.abs(ORDER.indexOf(steps[best]!) - at)
    if (d < bestD || (d === bestD && ORDER.indexOf(step) > ORDER.indexOf(steps[best]!))) best = index
  })
  return best
}

/**
 * The Thinking control beside the model picker (asked for: "a vertical slider, shown when the user clicks a button, to
 * choose the thinking effort for that model", hidden for models with nothing to adjust).
 *
 * A button shows the level in use; clicking it opens a small panel with a vertical slider over the model's own steps
 * (core's `thinkingStepsFor`: Gemini's, GLM's and Qwen's levels differ - asked for: "show more options to increase the
 * effort ... according to how the model name starts with"), Off / On for one that only switches thinking on or off, and
 * "Model default" to send nothing. The choice is kept for the selected model only. Not rendered for no steps.
 */
export function ThinkingSlider(props: { steps: Level[]; level: Level | undefined; busy: boolean; onChange: (level: Level | null) => void }): ReactElement {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const steps = props.steps
  const onOff = steps.length === 2 && steps[0] === 'off' && steps[1] === 'high'
  const name = (level: Level): string => (onOff ? (level === 'off' ? 'Off' : 'On') : NAMES[level])
  // A level the model's steps do not have (Medium on a Low/High model) reads as the nearest, as core sends it.
  const index = props.level === undefined ? -1 : nearest(props.level, steps)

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
