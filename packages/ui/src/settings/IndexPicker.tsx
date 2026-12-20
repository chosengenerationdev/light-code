import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { colors, monospaceFamily, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'

/**
 * An index - or an alias - on a search connection, typed or picked from the connection's own list (asked for: "index
 * name should be searchable and selectable", "it should include alias too"). Self-contained over the transport: it
 * asks the host for the connection's names (`requestReadOnlySkillIndexes`, the read-only skills picker's question) and
 * filters them as you type. An alias is marked, since it takes records only through its write index.
 */
export function IndexPicker(props: {
  transport: Transport
  storeId: string | undefined
  value: string
  onChange: (value: string) => void
  /** Shown when nothing is typed: what is used then. */
  placeholder: string
  ariaLabel: string
}): ReactElement {
  const { transport, storeId } = props
  const [known, setKnown] = useState<{ storeId: string; indexes: string[]; aliases: string[]; error?: string; loading: boolean } | undefined>(undefined)
  const [open, setOpen] = useState(false)

  const ask = (): void => {
    if (storeId === undefined || storeId === '') return
    setKnown({ storeId, indexes: [], aliases: [], loading: true })
    transport.post({ type: 'requestReadOnlySkillIndexes', storeId } satisfies UiToHostMessage)
  }

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type !== 'readOnlySkillIndexes' || message.storeId !== storeId) return
      setKnown({ storeId: message.storeId, indexes: message.indexes, aliases: message.aliases ?? [], ...(message.error !== undefined ? { error: message.error } : {}), loading: false })
    })
    ask()
    return unsubscribe
    // Asked again whenever the connection changes.
  }, [transport, storeId])

  const typed = props.value.trim().toLowerCase()
  const names = known !== undefined && known.storeId === storeId ? known.indexes : []
  const aliases = new Set(known?.aliases ?? [])
  const offered = names.filter((name) => name.toLowerCase().includes(typed) && name !== props.value.trim()).sort((a, b) => Number(aliases.has(b)) - Number(aliases.has(a)) || a.localeCompare(b)).slice(0, 30)
  const small = { color: colors.muted, fontSize: fs(11) } as const

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-label={props.ariaLabel}
        value={props.value}
        placeholder={props.placeholder}
        spellCheck={false}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          props.onChange(event.target.value)
          setOpen(true)
        }}
        style={{ ...textFieldStyle(), fontFamily: monospaceFamily, width: '100%', boxSizing: 'border-box' }}
      />
      {open && storeId !== undefined && storeId !== '' && (
        <div role="listbox" aria-label={`${props.ariaLabel}: indexes and aliases`} style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
          {known === undefined || known.loading ? (
            <span style={small}>Reading the indexes and aliases on this connection…</span>
          ) : known.error !== undefined && names.length === 0 ? (
            <span style={small}>Could not list them ({known.error}) - type the name instead.</span>
          ) : names.length === 0 ? (
            <span style={small}>This connection has no indexes yet - the name you type is created.</span>
          ) : (
            <>
              {offered.map((name) => (
                <button
                  key={name}
                  type="button"
                  role="option"
                  aria-selected={false}
                  title={aliases.has(name) ? `Use the alias ${name} (records go to its write index)` : `Use the index ${name}`}
                  onClick={() => {
                    props.onChange(name)
                    setOpen(false)
                  }}
                  style={{ ...secondaryButtonStyle(), padding: '1px 8px', fontSize: fs(11), fontFamily: monospaceFamily, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {name}
                  {aliases.has(name) ? <span style={{ marginLeft: 4, color: colors.muted, fontFamily: 'inherit' }}>alias</span> : null}
                </button>
              ))}
              {offered.length === 0 && <span style={small}>{typed.length > 0 ? 'Nothing matches - the name you type is created.' : 'No other index or alias.'}</span>}
            </>
          )}
          <button type="button" title="Read the list again" style={{ ...secondaryButtonStyle(), padding: '1px 8px', fontSize: fs(11) }} onClick={ask}>
            Refresh list
          </button>
        </div>
      )}
    </div>
  )
}
