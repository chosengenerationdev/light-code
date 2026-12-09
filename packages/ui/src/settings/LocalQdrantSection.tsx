import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'

type View = Extract<HostToUiMessage, { type: 'localQdrant' }>

/**
 * Settings → Search → Local Qdrant: Fire Code's bundled Qdrant on this computer (platform/node/localQdrant.ts) - where it
 * keeps its vector files, whether it runs, and adding it as a search connection or the store mail is indexed into.
 * Shown only where Fire Code is installed. Self-contained over the transport.
 */
export function LocalQdrantSection(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const [view, setView] = useState<View | undefined>(undefined)
  const [folder, setFolder] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'localQdrant') {
        setView(message)
        setBusy(false)
        setFolder(message.storageDir === message.defaultStorageDir ? '' : (message.storageDir ?? ''))
      } else if (message.type === 'pathPicked' && message.purpose === 'localQdrantStorage') {
        setFolder(message.path)
      }
    })
    transport.post({ type: 'requestLocalQdrant' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (view === undefined || !view.available) return null
  const act = (message: Extract<UiToHostMessage, { type: 'localQdrantAction' }>): void => {
    setBusy(true)
    transport.post(message)
  }
  const saved = view.storageDir === view.defaultStorageDir ? '' : (view.storageDir ?? '')

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="search.localQdrant" title="Local Qdrant (Fire Code)" summary={view.running === true ? 'Running' : view.added === true ? 'Starts when used' : 'Not added'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          Fire Code carries Qdrant, so vector search can run on this computer with nothing else to install - for indexing your
          mail, the codebase or documents. It runs only on this computer (127.0.0.1, with its own key, telemetry off), starts
          when something first needs it, is shared by every Light Code and Fire Code window of yours, and stops after a while
          unused.
        </p>
        <div style={{ fontSize: fs(12), marginBottom: 8 }}>
          {view.running === true ? <span style={{ color: colors.accent }}>Running at {view.url}</span> : <span style={{ color: colors.muted }}>Not running</span>}
        </div>

        <label style={labelStyle()} htmlFor="local-qdrant-folder">Folder for its vector files</label>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            id="local-qdrant-folder"
            value={folder}
            placeholder={view.defaultStorageDir}
            onChange={(event) => setFolder(event.target.value)}
            style={{ ...textFieldStyle(), flex: 1 }}
          />
          <button type="button" style={secondaryButtonStyle()} onClick={() => transport.post({ type: 'browseForPath', purpose: 'localQdrantStorage', kind: 'folder' } satisfies UiToHostMessage)}>
            Browse…
          </button>
        </div>
        <span style={{ color: colors.muted, fontSize: fs(11) }}>
          Blank: the default above. A fast local disk is best; it grows with what is indexed. Changing it starts Qdrant on the new
          folder - the old folder is left as it is, and what was indexed there is indexed again.
        </span>
        {view.runningStorageDir !== undefined && (
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '4px 0 0' }}>Still running on {view.runningStorageDir}; it moves at its next use.</p>
        )}
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end', marginTop: 8, flexWrap: 'wrap' }}>
          <div>
            <label style={labelStyle()}>Stop after unused for</label>
            <Select
              value={String(view.idleMinutes ?? 30)}
              options={[15, 30, 60, 120, 480, 1440].map((n) => ({ value: String(n), label: n < 60 ? `${String(n)} minutes` : `${String(n / 60)} hour${n === 60 ? '' : 's'}` }))}
              onChange={(value) => act({ type: 'localQdrantAction', action: 'saveSettings', storageDir: folder, idleMinutes: Number(value) })}
              ariaLabel="Stop Qdrant after unused for"
            />
          </div>
          <button
            type="button"
            style={primaryButtonStyle(folder.trim() === saved || busy)}
            {...disabledWhen([busy, 'Working…'], [folder.trim() === saved, 'The folder is unchanged.'], { enabledTitle: 'Keep the vector files in this folder.' })}
            onClick={() => act({ type: 'localQdrantAction', action: 'saveSettings', storageDir: folder })}
          >
            Save folder
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {view.added !== true && (
            <button type="button" style={primaryButtonStyle(busy)} {...disabledWhen([busy, 'Working…'])} onClick={() => act({ type: 'localQdrantAction', action: 'add' })}>
              Add as a search connection
            </button>
          )}
          <button
            type="button"
            style={view.usedForMail === true ? secondaryButtonStyle() : primaryButtonStyle(busy)}
            {...disabledWhen([busy, 'Working…'], [view.usedForMail === true, 'Mail is already indexed into the local Qdrant.'], { enabledTitle: 'Index mail into the local Qdrant (Settings → Outlook).' })}
            onClick={() => act({ type: 'localQdrantAction', action: 'useForMail' })}
          >
            {view.usedForMail === true ? 'Used for mail' : 'Use it for mail indexing'}
          </button>
          {view.running === true ? (
            <button type="button" style={secondaryButtonStyle()} {...disabledWhen([busy, 'Working…'])} onClick={() => act({ type: 'localQdrantAction', action: 'stop' })}>
              Stop
            </button>
          ) : (
            <button type="button" style={secondaryButtonStyle()} {...disabledWhen([busy, 'Working…'])} onClick={() => act({ type: 'localQdrantAction', action: 'start' })}>
              Start now
            </button>
          )}
        </div>
        {view.note !== undefined && <p style={{ color: colors.accent, fontSize: fs(11), margin: '6px 0 0' }}>{view.note}</p>}
        {view.error !== undefined && <p style={{ color: colors.error, fontSize: fs(11), margin: '6px 0 0' }}>{view.error}</p>}
      </Panel>
    </div>
  )
}
