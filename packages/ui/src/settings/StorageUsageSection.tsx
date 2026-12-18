import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { colors, fs, secondaryButtonStyle } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'

type View = Extract<HostToUiMessage, { type: 'storageUsage' }>

/** A size as people say it: 1.4 GB, 820 MB. */
export function formatBytes(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return unit === 0 ? `${String(Math.round(value))} bytes` : `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]!}`
}

/** How full, as a colour: green below 75%, amber to 90%, red beyond - where OpenSearch itself starts refusing to place data. */
export function fullnessColour(fraction: number): string {
  if (fraction >= 0.9) return 'var(--vscode-charts-red, var(--vscode-errorForeground, #f14c4c))'
  if (fraction >= 0.75) return 'var(--vscode-charts-yellow, var(--vscode-editorWarning-foreground, #cca700))'
  return 'var(--vscode-charts-green, #89d185)'
}

function Meter(props: { used: number; total: number; label: string }): ReactElement {
  const fraction = props.total > 0 ? Math.min(1, props.used / props.total) : 0
  const colour = fullnessColour(fraction)
  return (
    <div style={{ margin: '4px 0 2px' }}>
      <div role="meter" aria-label={props.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} style={{ height: 6, borderRadius: 3, background: 'var(--vscode-input-background, rgba(127,127,127,.2))', overflow: 'hidden' }}>
        <div style={{ width: `${String(Math.max(2, fraction * 100))}%`, height: '100%', background: colour, borderRadius: 3 }} />
      </div>
      <div style={{ fontSize: fs(12), marginTop: 3 }}>
        <b data-usage="used" style={{ color: colour, fontWeight: 700 }}>
          {formatBytes(props.used)} used ({String(Math.round(fraction * 100))}%)
        </b>
        <span style={{ color: colors.muted }}> of {formatBytes(props.total)} · </span>
        <b data-usage="available" style={{ color: colour, fontWeight: 700 }}>
          {formatBytes(Math.max(0, props.total - props.used))} available
        </b>
      </div>
    </div>
  )
}

/**
 * Settings → Search → Storage (asked for: "an indicator to see how much space is used in the configured OpenSearch and
 * used/available, with special colour font", and "how much space the local Qdrant is using"). Each OpenSearch
 * connection's disks and what its indexes take, and the local Qdrant's folder on this computer with the room left on its
 * drive. Read only; asked when shown and on Refresh. Self-contained over the transport.
 */
export function StorageUsageSection(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const [view, setView] = useState<View | undefined>(undefined)
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'storageUsage') {
        setView(message)
        setBusy(false)
      }
    })
    transport.post({ type: 'requestStorageUsage' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (view !== undefined && view.stores.length === 0 && view.localQdrant === undefined) return null
  const refresh = (): void => {
    setBusy(true)
    transport.post({ type: 'requestStorageUsage' } satisfies UiToHostMessage)
  }
  const worst = Math.max(
    0,
    ...(view?.stores ?? []).map((s) => (s.disk !== undefined && s.disk.total > 0 ? s.disk.used / s.disk.total : 0)),
    view?.localQdrant?.drive !== undefined && view.localQdrant.drive.total > 0 ? 1 - view.localQdrant.drive.available / view.localQdrant.drive.total : 0,
  )
  const summary =
    view === undefined ? (
      'Reading…'
    ) : (
      <span style={{ color: fullnessColour(worst), fontWeight: 700 }}>
        {view.stores.length > 0 ? `Fullest ${String(Math.round(worst * 100))}%` : ''}
        {view.localQdrant !== undefined ? `${view.stores.length > 0 ? ' · ' : ''}local Qdrant ${formatBytes(view.localQdrant.bytes)}` : ''}
      </span>
    )
  const local = view?.localQdrant

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="search.storage" title="Storage" summary={summary} defaultOpen>
        {view?.stores.map((store) => (
          <div key={store.id} data-store={store.id} style={{ padding: '6px 0', borderBottom: `1px solid ${colors.border}` }}>
            <div style={{ fontSize: fs(13), fontWeight: 600 }}>
              {store.label}
              <span style={{ color: colors.muted, fontWeight: 400, fontSize: fs(12) }}> · OpenSearch{store.nodes !== undefined ? ` · ${String(store.nodes)} node${store.nodes === 1 ? '' : 's'}` : ''}</span>
            </div>
            {store.error !== undefined ? (
              <div style={{ color: colors.error, fontSize: fs(12) }}>{store.error}</div>
            ) : (
              <>
                {store.disk !== undefined ? (
                  <Meter used={store.disk.used} total={store.disk.total} label={`${store.label} disk used`} />
                ) : (
                  <div style={{ color: colors.muted, fontSize: fs(12) }}>The cluster did not say how much disk it has - your account may not be allowed to read cluster statistics.</div>
                )}
                {store.indexBytes !== undefined && (
                  <div style={{ fontSize: fs(12), color: colors.muted }}>
                    Indexes take <b style={{ color: colors.foreground }}>{formatBytes(store.indexBytes)}</b>
                    {store.indexCount !== undefined ? ` in ${String(store.indexCount)} index${store.indexCount === 1 ? '' : 'es'}` : ''}
                    {store.biggest !== undefined && store.biggest.length > 0 ? ` · biggest: ${store.biggest.slice(0, 3).map((i) => `${i.name} ${formatBytes(i.bytes)}`).join(', ')}` : ''}
                  </div>
                )}
                {store.problems.length > 0 && <div style={{ color: colors.muted, fontSize: fs(11) }}>{store.problems.join(' · ')}</div>}
              </>
            )}
          </div>
        ))}
        {local !== undefined && (
          <div data-store="localQdrant" style={{ padding: '6px 0' }}>
            <div style={{ fontSize: fs(13), fontWeight: 600 }}>
              Local Qdrant
              <span style={{ color: colors.muted, fontWeight: 400, fontSize: fs(12) }}> · {local.running ? 'running' : 'not running'}</span>
            </div>
            {local.exists ? (
              <div style={{ fontSize: fs(12) }}>
                Uses{' '}
                <b data-usage="qdrant" style={{ color: local.drive !== undefined ? fullnessColour(1 - local.drive.available / Math.max(1, local.drive.total)) : colors.accent, fontWeight: 700 }}>
                  {local.partial ? 'at least ' : ''}
                  {formatBytes(local.bytes)}
                </b>
                <span style={{ color: colors.muted }}> in {String(local.files)} file{local.files === 1 ? '' : 's'} · {local.folder}</span>
              </div>
            ) : (
              <div style={{ fontSize: fs(12), color: colors.muted }}>Nothing stored yet ({local.folder}).</div>
            )}
            {local.drive !== undefined && <Meter used={local.drive.total - local.drive.available} total={local.drive.total} label="Drive of the local Qdrant" />}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <button type="button" style={secondaryButtonStyle()} onClick={refresh} {...disabledWhen([busy, 'Reading how much room there is…'])}>
            {busy ? 'Reading…' : 'Refresh'}
          </button>
          {view !== undefined && <span style={{ color: colors.muted, fontSize: fs(11) }}>As of {new Date(view.at).toLocaleTimeString()}</span>}
        </div>
      </Panel>
    </div>
  )
}
