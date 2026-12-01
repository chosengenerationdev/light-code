import { useEffect, useState, type ReactElement } from 'react'

import type { DocsIndexHealthInfo } from '@light-code/core/browser'

import { disabledWhen } from './disabledWhen.js'
import { colors, fontFamily, fs } from './theme.js'

/**
 * Over the message box when the tool and skill search index could not be updated - by any window or chat on this
 * codebase. Asked for: "Looks like some times skills, tools, new mcp tools are automatically indexed ... if its broken
 * behind, user should know about it." It says what failed, that searching by name still works, when it is tried again,
 * and offers to try now. Gone as soon as an update succeeds; Hide keeps it hidden until the next failure.
 */
export function IndexHealthNotice(props: { health: DocsIndexHealthInfo | undefined; onRetry: () => void; onOpenSettings?: () => void }): ReactElement | null {
  const { health } = props
  const [hiddenAt, setHiddenAt] = useState<number | undefined>(undefined)
  const [now, setNow] = useState(() => Date.now())
  const [retrying, setRetrying] = useState(false)
  useEffect(() => setRetrying(false), [health?.at])
  const failed = health?.state === 'failed' && hiddenAt !== health.at
  useEffect(() => {
    if (!failed) return
    const timer = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(timer)
  }, [failed])
  if (!failed || health === undefined) return null
  const minutes = health.retryAt !== undefined ? Math.max(0, Math.ceil((health.retryAt - now) / 60_000)) : undefined
  const link = { background: 'none', border: 'none', padding: 0, color: colors.accent, cursor: 'pointer', fontFamily, fontSize: fs(11) } as const
  return (
    <div role="status" aria-live="polite" style={{ padding: '6px 12px', borderTop: `1px solid ${colors.border}`, fontFamily, fontSize: fs(11), color: colors.muted }}>
      <span style={{ color: colors.warning }}>Tool and skill search index not updated</span>
      {' - '}
      <span style={{ color: colors.foreground }} title={`While ${health.reason}`}>
        {health.error ?? 'unknown error'}
      </span>
      {'. The assistant still finds them by name; new or changed ones may be missed. '}
      {minutes !== undefined ? (minutes === 0 ? 'Trying again now. ' : `Trying again in ${String(minutes)} min. `) : ''}
      <button
        type="button"
        style={link}
        {...disabledWhen([retrying, 'Already trying - the result shows here when it finishes'], { enabledTitle: 'Update the index now' })}
        onClick={() => {
          setRetrying(true)
          props.onRetry()
        }}
      >
        {retrying ? 'Trying…' : 'Try now'}
      </button>
      {props.onOpenSettings !== undefined && (
        <>
          {' · '}
          <button type="button" style={link} onClick={props.onOpenSettings}>
            Settings
          </button>
        </>
      )}
      {' · '}
      <button type="button" style={link} onClick={() => setHiddenAt(health.at)}>
        Hide
      </button>
    </div>
  )
}
