import { useState, type ReactElement } from 'react'

import { colors, fontFamily, labelStyle, primaryButtonStyle, secondaryButtonStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Select } from '../Select.js'

/**
 * Choosing what a config export carries, and seeing what an import will bring.
 *
 * Both directions are one component because they are one question — which of these sections —
 * asked of two different configs. Two components would be two renderings of the same list, and
 * the handover notes are mostly about what happens when one fact is built in two places.
 *
 * ## Why the counts matter more than the labels
 *
 * "Providers" is a category; "3 providers" is something somebody can decide about. The detail line
 * is read from the actual config host-side rather than described here for exactly that reason, and
 * it is why a section with nothing in it is shown greyed rather than hidden: absent and
 * unticked look identical otherwise, and only one of them means "you have none of these".
 *
 * ## The credentials line
 *
 * Shown on both sides, from the same data. On the way out it answers "what will my colleague have
 * to do"; on the way in, "what do I have to do before this works". Names only — an export has
 * never contained a secret value, and this says which pointers will land with nothing behind them.
 */

export interface ShareSectionView {
  id: string
  label: string
  description: string
  present: boolean
  detail: string
  machineSpecific?: boolean
  offByDefault?: boolean
  /** What this section deliberately leaves out. Shown, because a silent omission is a surprise. */
  stripNote?: string
  secretRefs: string[]
  /**
   * For a seat (decision model, reranker, vision, speech) on import: the provider the file carries,
   * the model it names, and the importer's own providers that could hold it instead.
   */
  seat?: SeatView | undefined
}

export interface SeatView {
  carried?: { id: string; label: string; baseUrl: string } | undefined
  model?: string | undefined
  mine: { id: string; label: string; baseUrl: string; model: string }[]
}

/** The value that means "add the provider the file carries". */
const CARRIED = ''

export interface ConfigShareProps {
  direction: 'export' | 'import'
  sections: ShareSectionView[]
  /** Which arrive ticked. Held here afterwards, because the user is editing it. */
  initialSelected: string[]
  /** The file a preview opened; passed straight back so nobody chooses it twice. */
  path?: string | undefined
  error?: string | undefined
  /** `seatProviders`: per seat section, one of the importer's own provider ids instead of the carried one. */
  onConfirm: (selected: string[], seatProviders: Record<string, string>) => void
  onCancel: () => void
}

export function ConfigShare(props: ConfigShareProps): ReactElement {
  const [selected, setSelected] = useState<string[]>(props.initialSelected)
  const [seatProviders, setSeatProviders] = useState<Record<string, string>>(() => {
    // A file with no provider of its own (an older export) needs one of yours; take the first.
    const start: Record<string, string> = {}
    for (const section of props.sections) {
      const seat = section.seat
      if (seat !== undefined && seat.carried === undefined && seat.mine[0] !== undefined) start[section.id] = seat.mine[0].id
    }
    return start
  })

  const toggle = (id: string): void => {
    setSelected((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    )
  }

  const chosen = props.sections.filter((section) => selected.includes(section.id) && section.present)
  // A seat held with your own provider needs none of the carried provider's credentials.
  const credentials = [
    ...new Set(chosen.flatMap((section) => (seatProviders[section.id] !== undefined ? [] : section.secretRefs))),
  ]
  const seatMissing = chosen.some((section) => section.seat !== undefined && section.seat.carried === undefined && seatProviders[section.id] === undefined)
  const exporting = props.direction === 'export'

  if (props.error !== undefined) {
    return (
      <div style={panelStyle()}>
        <div style={{ color: colors.error, fontSize: fs(12) }}>{props.error}</div>
        <div style={{ marginTop: 8 }}>
          <button type="button" style={secondaryButtonStyle()} onClick={props.onCancel}>
            Close
          </button>
        </div>
      </div>
    )
  }

  return (
    <div style={panelStyle()}>
      <label style={labelStyle()}>{exporting ? 'Export settings' : 'Import settings'}</label>
      <div style={{ color: colors.muted, fontSize: fs(11), marginBottom: 8 }}>
        {exporting
          ? 'Choose what to send. Passwords and API keys are never included — whoever imports this enters their own.'
          : 'This is what the file contains. Nothing has changed yet.'}
      </div>
      {props.path !== undefined && (
        <div style={{ color: colors.muted, fontSize: fs(10), fontFamily: monospaceish, marginBottom: 8 }}>
          {props.path}
        </div>
      )}

      {props.sections.length > 1 && (
        <div style={{ display: 'flex', gap: 10, marginBottom: 6, fontSize: fs(11) }}>
          {/* Asked for: select all and select none, on the way out and in. Only sections that hold something. */}
          <button
            type="button"
            style={linkButtonStyle()}
            onClick={() => setSelected(props.sections.filter((section) => section.present).map((section) => section.id))}
          >
            Select all
          </button>
          <button type="button" style={linkButtonStyle()} onClick={() => setSelected([])}>
            Select none
          </button>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {props.sections.map((section) => (
          <label
            key={section.id}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
              fontSize: fs(12),
              // Shown rather than hidden, so "you have none of these" is distinguishable from
              // "this was not offered".
              opacity: section.present ? 1 : 0.45,
            }}
          >
            <input
              type="checkbox"
              checked={selected.includes(section.id)}
              {...disabledWhen([!section.present, exporting ? 'Nothing of this kind is set up here, so there is nothing to export.' : 'The file holds nothing of this kind.'])}
              onChange={() => toggle(section.id)}
              style={{ marginTop: 2 }}
            />
            <span>
              <span style={{ fontWeight: 600 }}>{section.label}</span>
              <span style={{ color: colors.muted }}> — {section.detail}</span>
              <div style={{ color: colors.muted, fontSize: fs(11) }}>{section.description}</div>
              {section.stripNote !== undefined && section.present && (
                <div style={{ color: colors.muted, fontSize: fs(11) }}>
                  {/*
                    Said out loud on both sides. On the way out it explains why a colleague still
                    has something to set; on the way in it explains why importing did not change
                    a field they can see. An omission nobody mentions is read as a bug.
                  */}
                  {section.stripNote}
                </div>
              )}
              {section.machineSpecific === true && section.present && (
                <div style={{ color: colors.muted, fontSize: fs(11) }}>
                  {/*
                    Said beside the box rather than withheld. A team on a standard build genuinely
                    does want to share an interpreter path; the failure mode worth warning about is
                    a setting that looks present on the other machine and points at nothing.
                  */}
                  Contains paths from this machine — check them after importing.
                </div>
              )}
              {!exporting && section.seat !== undefined && section.present && selected.includes(section.id) && (
                <SeatPicker
                  seat={section.seat}
                  value={seatProviders[section.id] ?? CARRIED}
                  onChange={(value) =>
                    setSeatProviders((current) => {
                      const next = { ...current }
                      if (value === CARRIED) delete next[section.id]
                      else next[section.id] = value
                      return next
                    })
                  }
                />
              )}
            </span>
          </label>
        ))}
      </div>

      {credentials.length > 0 && (
        <div style={{ marginTop: 10, fontSize: fs(11), color: colors.muted }}>
          <div style={{ fontWeight: 600, color: colors.foreground }}>
            {exporting ? 'They will need to enter:' : 'You will need to enter:'}
          </div>
          <ul style={{ margin: '2px 0 0 16px', padding: 0 }}>
            {credentials.map((ref) => (
              <li key={ref}>{ref}</li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
        <button
          type="button"
          style={primaryButtonStyle(chosen.length === 0 || seatMissing)}
          {...disabledWhen(
            [chosen.length === 0, 'Tick at least one section first.'],
            [seatMissing, 'Choose which of your providers holds the seat - the file carries none.'],
          )}
          onClick={() =>
            props.onConfirm(
              selected,
              Object.fromEntries(Object.entries(seatProviders).filter(([id]) => selected.includes(id))),
            )
          }
        >
          {exporting ? `Export ${String(chosen.length)} section(s)` : `Import ${String(chosen.length)} section(s)`}
        </button>
        <button type="button" style={secondaryButtonStyle()} onClick={props.onCancel}>
          Cancel
        </button>
      </div>
      {!exporting && (
        <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 6 }}>
          {/*
            Stated because it is the one thing somebody can get wrong here. A section is taken or
            kept whole — there is no honest way to merge two lists of providers — so importing
            Providers replaces the ones on this machine rather than adding to them.
          */}
          Each section you take replaces what is here, rather than merging with it.
        </div>
      )}
    </div>
  )
}

/**
 * Which provider holds an imported seat. The model name is the exported one whichever is chosen -
 * the request format and thresholds were worked out against that model, so only the route to it
 * may change.
 */
function SeatPicker(props: { seat: SeatView; value: string; onChange: (value: string) => void }): ReactElement {
  const { seat } = props
  const options = [
    ...(seat.carried !== undefined
      ? [{ value: CARRIED, label: `Add ${seat.carried.label} from the file`, detail: seat.carried.baseUrl }]
      : []),
    ...seat.mine.map((p) => ({ value: p.id, label: `Use my ${p.label}`, detail: p.baseUrl })),
  ]
  return (
    <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 3 }} onClick={(event) => event.preventDefault()}>
      <span style={{ fontSize: fs(11), color: colors.muted }}>Provider</span>
      {options.length > 0 ? (
        <Select compact value={props.value} options={options} onChange={props.onChange} ariaLabel="Provider for this seat" />
      ) : (
        <span style={{ fontSize: fs(11), color: colors.error }}>No suitable provider here and none in the file.</span>
      )}
      {seat.model !== undefined && (
        <span style={{ fontSize: fs(11), color: colors.muted }}>
          Model: <span style={{ fontFamily: monospaceish }}>{seat.model}</span> (kept as exported, whichever provider you choose)
        </span>
      )}
    </div>
  )
}

const monospaceish = 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))'

function linkButtonStyle(): React.CSSProperties {
  return { background: 'none', border: 'none', padding: 0, color: colors.accent, cursor: 'pointer', fontFamily, fontSize: 'inherit', textDecoration: 'underline' }
}

function panelStyle(): React.CSSProperties {
  return {
    marginTop: 10,
    padding: 10,
    border: `1px solid ${colors.border}`,
    borderRadius: 4,
    fontFamily,
  }
}
