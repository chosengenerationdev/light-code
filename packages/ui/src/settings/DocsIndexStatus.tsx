import { useEffect, useState, type ReactElement } from 'react'

import type { DocsIndexHealthInfo, HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { disabledWhen } from '../disabledWhen.js'
import { colors, fs, secondaryButtonStyle } from '../theme.js'

/**
 * Settings -> Search: whether the tool and skill search index is current - the last update by any window or chat on
 * this codebase, when, and how many entries were embedded (only new and changed ones are). Asked for: "if its broken
 * behind, user should know about it".
 */
export function DocsIndexStatus(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const [health, setHealth] = useState<DocsIndexHealthInfo | undefined>(undefined)
  const [asked, setAsked] = useState(false)
  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'docsIndexHealth') {
        setHealth(message.health)
        setAsked(false)
      }
    })
    transport.post({ type: 'requestDocsIndexHealth' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])
  if (health === undefined) return null
  const when = new Date(health.at).toLocaleString()
  const failed = health.state === 'failed'
  return (
    <div role="status" style={{ margin: '0 12px 12px', padding: '8px 10px', border: `1px solid ${failed ? colors.warning : colors.border}`, borderRadius: 4, fontSize: fs(12) }}>
      <strong style={{ color: failed ? colors.warning : colors.foreground }}>
        Tool and skill search index: {failed ? 'not updated' : 'up to date'}
      </strong>
      <div style={{ color: colors.muted, marginTop: 4 }}>
        {failed
          ? `Last attempt ${when}, while ${health.reason}: ${health.error ?? 'unknown error'}. ${health.retryAt !== undefined ? `Tried again by itself at ${new Date(health.retryAt).toLocaleTimeString()}.` : ''}`
          : `Updated ${when} (${health.reason}): ${String(health.count ?? 0)} entries, ${String(health.embedded ?? 0)} embedded this time - only new and changed ones are.`}
      </div>
      <button
        type="button"
        style={{ ...secondaryButtonStyle(), marginTop: 6 }}
        {...disabledWhen([asked, 'Already checking - the result shows here when it finishes'], { enabledTitle: 'Update the index now if anything changed' })}
        onClick={() => {
          setAsked(true)
          transport.post({ type: 'retryDocsIndex' } satisfies UiToHostMessage)
        }}
      >
        {asked ? 'Checking…' : 'Check now'}
      </button>
    </div>
  )
}
