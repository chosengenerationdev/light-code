import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, ReadOnlySkillIndexView, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { TrashIcon } from '../icons.js'
import { colors, iconButtonStyle, labelStyle, monospaceFamily, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'

/**
 * Settings → Skills → Read-only skills (asked for: "provide a way to configure readonly skills, it could be another
 * folder, or a shared folder or another index from opensearch (could be a different connection too) ... those skills
 * should be available for current user's agent, user should not be able to modify them").
 *
 * Folders (`skills.paths`, a network share works) and indexes on any search connection (`skills.readOnlyIndexes`).
 * Self-contained over the transport, like the decision model's section. An index is read into Light Code's storage
 * and refreshed every 30 minutes; its skills never go back to the team pool, and nothing here can change them.
 */
export function ReadOnlySkillsSection(props: { transport: Transport }): ReactElement {
  const { transport } = props
  const [loaded, setLoaded] = useState<Extract<HostToUiMessage, { type: 'readOnlySkills' }> | undefined>(undefined)
  const [folders, setFolders] = useState<string[]>([])
  const [indexes, setIndexes] = useState<{ storeId: string; index: string }[]>([])
  const [saving, setSaving] = useState(false)
  /** The indexes each connection has, read when it is first chosen (asked for: "not listing existing indexes"). */
  const [listing, setListing] = useState<Record<string, { indexes: string[]; error?: string; loading: boolean }>>({})

  const askIndexes = (storeId: string): void => {
    if (storeId === '') return
    setListing((all) => ({ ...all, [storeId]: { indexes: all[storeId]?.indexes ?? [], loading: true } }))
    transport.post({ type: 'requestReadOnlySkillIndexes', storeId } satisfies UiToHostMessage)
  }

  useEffect(() => {
    for (const each of indexes) if (each.storeId !== '' && listing[each.storeId] === undefined) askIndexes(each.storeId)
    // Asked once per connection: askIndexes marks it as asked before the answer comes.
  }, [indexes])

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'readOnlySkillIndexes') {
        setListing((all) => ({ ...all, [message.storeId]: { indexes: message.indexes, ...(message.error !== undefined ? { error: message.error } : {}), loading: false } }))
        return
      }
      if (message.type !== 'readOnlySkills') return
      setLoaded(message)
      setFolders(message.folders)
      setIndexes(message.indexes.map((each) => ({ storeId: each.storeId, index: each.index })))
      setSaving(false)
    })
    transport.post({ type: 'requestReadOnlySkills' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (loaded === undefined) return <p style={{ color: colors.muted, fontSize: fs(12) }}>Reading the settings…</p>
  const clean = (list: string[]): string[] => list.map((each) => each.trim()).filter((each) => each !== '')
  const dirty =
    JSON.stringify(clean(folders)) !== JSON.stringify(loaded.folders) ||
    JSON.stringify(indexes.filter((each) => each.storeId && each.index.trim())) !== JSON.stringify(loaded.indexes.map((each) => ({ storeId: each.storeId, index: each.index })))
  const statusOf = (storeId: string, index: string): ReadOnlySkillIndexView | undefined => loaded.indexes.find((each) => each.storeId === storeId && each.index === index.trim())
  const save = (): void => {
    setSaving(true)
    transport.post({ type: 'saveReadOnlySkills', folders: clean(folders), indexes: indexes.filter((each) => each.storeId && each.index.trim()).map((each) => ({ storeId: each.storeId, index: each.index.trim() })) } satisfies UiToHostMessage)
  }
  const small = { display: 'block', color: colors.muted, fontSize: fs(11), margin: '2px 0 8px' } as const

  return (
    <div>
      <p style={{ margin: '0 0 10px', color: colors.muted, fontSize: fs(12) }}>
        Skills your agent can use but nobody here can change: a reference folder, a shared folder, or an index on any search connection. They are never written to, never published to the team pool, and your own skills win a name they share.
      </p>

      <span style={labelStyle()}>Folders</span>
      <span style={small}>A local folder or a network share (\\server\share\skills). Relative paths resolve against the workspace.</span>
      {folders.map((folder, at) => (
        <div key={at} style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
          <input
            type="text"
            value={folder}
            spellCheck={false}
            aria-label={`Read-only folder ${String(at + 1)}`}
            onChange={(event) => setFolders((list) => list.map((each, i) => (i === at ? event.target.value : each)))}
            style={{ ...textFieldStyle(), fontFamily: monospaceFamily }}
          />
          <button type="button" title="Remove this folder" aria-label="Remove this folder" style={iconButtonStyle('secondary')} onClick={() => setFolders((list) => list.filter((_, i) => i !== at))}>
            <TrashIcon />
          </button>
        </div>
      ))}
      <button type="button" style={{ ...secondaryButtonStyle(), marginBottom: 14 }} onClick={() => setFolders((list) => [...list, ''])}>
        Add a folder
      </button>

      <span style={labelStyle()}>Indexes</span>
      <span style={small}>
        An index of skills on a search connection - OpenSearch, or any other in Settings → Search, including one used for nothing else. Skills published to a team pool are read in that shape; a document holding a whole skill file works too. Read now and every 30 minutes.
      </span>
      {loaded.stores.length === 0 && <p style={{ color: colors.muted, fontSize: fs(11.5), margin: '0 0 8px' }}>No search connection yet - add one in Settings → Search first.</p>}
      {indexes.map((entry, at) => {
        const status = statusOf(entry.storeId, entry.index)
        const known = listing[entry.storeId]
        const typed = entry.index.trim().toLowerCase()
        const offered = (known?.indexes ?? []).filter((name) => name.toLowerCase().includes(typed) && name !== entry.index.trim()).slice(0, 24)
        const setEntry = (change: Partial<{ storeId: string; index: string }>): void => setIndexes((list) => list.map((each, i) => (i === at ? { ...each, ...change } : each)))
        return (
          <div
            key={at}
            data-lc-readonly-index=""
            style={{ border: `1px solid ${colors.border}`, borderRadius: 6, padding: '8px 10px', marginBottom: 8, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ ...labelStyle(), margin: 0, flex: 1 }}>Index {String(at + 1)}</span>
              <button type="button" title="Remove this index" aria-label="Remove this index" style={iconButtonStyle('secondary')} onClick={() => setIndexes((list) => list.filter((_, i) => i !== at))}>
                <TrashIcon />
              </button>
            </div>
            <Select
              ariaLabel={`Connection for index ${String(at + 1)}`}
              value={entry.storeId}
              options={[{ value: '', label: 'Choose a connection' }, ...loaded.stores.map((store) => ({ value: store.id, label: `${store.label} (${store.kind})` }))]}
              onChange={(value) => setEntry({ storeId: value })}
            />
            <input
              type="text"
              value={entry.index}
              placeholder={known !== undefined && known.indexes.length > 0 ? 'type to filter, or pick one below' : 'index name, e.g. org-standard-skills'}
              spellCheck={false}
              aria-label={`Index ${String(at + 1)}`}
              onChange={(event) => setEntry({ index: event.target.value })}
              style={{ ...textFieldStyle(), fontFamily: monospaceFamily, width: '100%', boxSizing: 'border-box' }}
            />
            {entry.storeId !== '' && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                {known === undefined || known.loading ? (
                  <span style={{ ...small, margin: 0 }}>Reading the indexes on this connection…</span>
                ) : known.error !== undefined && known.indexes.length === 0 ? (
                  <span style={{ ...small, margin: 0 }}>Could not list its indexes ({known.error}) - type the name instead.</span>
                ) : known.indexes.length === 0 ? (
                  <span style={{ ...small, margin: 0 }}>This connection has no indexes yet.</span>
                ) : (
                  <>
                    {offered.map((name) => (
                      <button
                        key={name}
                        type="button"
                        title={`Use ${name}`}
                        onClick={() => setEntry({ index: name })}
                        style={{ ...secondaryButtonStyle(), padding: '1px 8px', fontSize: fs(11), fontFamily: monospaceFamily, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                      >
                        {name}
                      </button>
                    ))}
                    {offered.length === 0 && <span style={{ ...small, margin: 0 }}>No other index matches.</span>}
                  </>
                )}
                <button type="button" title="Read the list of indexes again" style={{ ...secondaryButtonStyle(), padding: '1px 8px', fontSize: fs(11) }} onClick={() => askIndexes(entry.storeId)}>
                  Refresh list
                </button>
              </div>
            )}
            {status !== undefined && (
              <span role="status" style={{ ...small, margin: 0, color: status.error !== undefined ? colors.error : colors.muted }}>
                {status.syncing === true
                  ? 'Reading the index…'
                  : status.error !== undefined
                    ? `Could not read it: ${status.error}${status.skills !== undefined ? ` - the ${String(status.skills)} skills read before are still used.` : ''}`
                    : status.skills !== undefined
                      ? `${String(status.skills)} skill${status.skills === 1 ? '' : 's'} read${status.at !== undefined ? ` at ${new Date(status.at).toLocaleTimeString()}` : ''}.${status.duplicates !== undefined ? ` Held by several owners, the first by owner is used: ${status.duplicates.join(', ')}.` : ''}`
                      : 'Not read yet.'}
              </span>
            )}
          </div>
        )
      })}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
        <button type="button" style={secondaryButtonStyle()} {...disabledWhen([loaded.stores.length === 0, 'Add a search connection in Settings → Search first.'])} onClick={() => setIndexes((list) => [...list, { storeId: loaded.stores[0]?.id ?? '', index: '' }])}>
          Add an index
        </button>
        <button type="button" style={primaryButtonStyle(saving || !dirty)} {...disabledWhen([saving, 'Saving.'], [!dirty, 'Nothing has changed since the last save.'])} onClick={save}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          style={secondaryButtonStyle()}
          {...disabledWhen([loaded.indexes.length === 0, 'No index is saved yet.'], [dirty, 'Save first.'])}
          onClick={() => transport.post({ type: 'syncReadOnlySkills' } satisfies UiToHostMessage)}
        >
          Read the indexes now
        </button>
      </div>
    </div>
  )
}
