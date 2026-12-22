import { useContext, useEffect, useRef, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { SaveFileContext } from '../diagrams/saveFile.js'
import { colors, fs, secondaryButtonStyle } from '../theme.js'
import { filesInPage, pickTextFile, saveExport } from './shareFiles.js'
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
  // The file's text, where the page read it (no Open dialog in this host): sent again with the import.
  const content = useRef<string | undefined>(undefined)
  const [note, setNote] = useState<string | undefined>(undefined)
  const saveFile = useContext(SaveFileContext)

  useEffect(
    () =>
      transport.onMessage((raw) => {
        const message = raw as HostToUiMessage
        if (message.type === 'shareSections' && message.only?.length === 1 && message.only[0] === section) setShare(message)
        // This panel's own export, where the host has no Save dialog: saved here, as a diagram is.
        if (message.type === 'exportFile' && message.only?.length === 1 && message.only[0] === section) void saveExport(saveFile, message).then(setNote)
        // The import ends by sending the settings again; then this panel reads its own section afresh.
        if (message.type === 'settings' && importing.current) {
          importing.current = false
          onImported()
        }
      }),
    [transport, section, onImported, saveFile],
  )

  const ask = (type: 'requestShareSections' | 'previewImport'): void => {
    setShare(undefined)
    setNote(undefined)
    content.current = undefined
    if (type === 'previewImport' && filesInPage()) {
      void pickTextFile().then((file) => {
        if (file === undefined) return
        content.current = file.content
        transport.post({ type, only: [section], content: file.content, fileName: file.name } satisfies UiToHostMessage)
      })
      return
    }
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
      {note !== undefined && (
        <div role="status" style={{ color: note.startsWith('Not exported') ? colors.error : colors.muted, fontSize: fs(11), marginTop: 6 }}>
          {note}
        </div>
      )}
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
              transport.post({ type: 'exportConfig', sections: selected, only: [section] } satisfies UiToHostMessage)
            } else {
              importing.current = true
              transport.post({
                type: 'importConfig',
                sections: selected,
                ...(share.path !== undefined ? { path: share.path } : {}),
                ...(content.current !== undefined ? { content: content.current } : {}),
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
