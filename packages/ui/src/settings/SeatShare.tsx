import { useEffect, useRef, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { secondaryButtonStyle } from '../theme.js'
import { ConfigShare } from './ConfigShare.js'

type ShareMessage = Extract<HostToUiMessage, { type: 'shareSections' }>

/**
 * Export and Import for one seat's settings, inside its own panel (asked for: the decision model and the reranker,
 * worked out once, handed to a colleague from that section itself).
 *
 * The same export file and the same chooser as Settings → Providers, asked for `only` this section - so the file
 * imports anywhere, and on the way in the importer may keep the provider from the file or hold the seat with one of
 * their own; the model name stays the file's.
 */
export function SeatShare(props: { transport: Transport; section: string; onImported: () => void }): ReactElement {
  const { transport, section, onImported } = props
  const [share, setShare] = useState<ShareMessage | undefined>(undefined)
  const importing = useRef(false)

  useEffect(
    () =>
      transport.onMessage((raw) => {
        const message = raw as HostToUiMessage
        if (message.type === 'shareSections' && message.only?.length === 1 && message.only[0] === section) setShare(message)
        // The import ends by sending the settings again; then this panel reads its own section afresh.
        if (message.type === 'settings' && importing.current) {
          importing.current = false
          onImported()
        }
      }),
    [transport, section, onImported],
  )

  const ask = (type: 'requestShareSections' | 'previewImport'): void => {
    setShare(undefined)
    transport.post({ type, only: [section] } satisfies UiToHostMessage)
  }

  return (
    <div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={secondaryButtonStyle()} title="Save these settings, with the provider they use (never its key), to a file" onClick={() => ask('requestShareSections')}>
          Export…
        </button>
        <button type="button" style={secondaryButtonStyle()} title="Take these settings from a file a colleague exported" onClick={() => ask('previewImport')}>
          Import…
        </button>
      </div>
      {share !== undefined && (
        <ConfigShare
          key={`${share.direction}:${share.path ?? ''}`}
          direction={share.direction}
          sections={share.sections}
          initialSelected={share.selected}
          path={share.path}
          error={share.error ?? (share.direction === 'import' && !share.sections.some((s) => s.present) ? 'That file holds none of these settings.' : undefined)}
          onCancel={() => setShare(undefined)}
          onConfirm={(selected, seatProviders) => {
            if (share.direction === 'export') {
              transport.post({ type: 'exportConfig', sections: selected } satisfies UiToHostMessage)
            } else {
              importing.current = true
              transport.post({
                type: 'importConfig',
                sections: selected,
                ...(share.path !== undefined ? { path: share.path } : {}),
                ...(Object.keys(seatProviders).length > 0 ? { seatProviders } : {}),
              } satisfies UiToHostMessage)
            }
            setShare(undefined)
          }}
        />
      )}
    </div>
  )
}
