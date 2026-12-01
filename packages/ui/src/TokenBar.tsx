import type { ContextUsage } from '@light-code/core/browser'
import { useState, type ReactElement } from 'react'
import { colors, fontFamily, fs } from './theme.js'

export interface TokenBarProps {
  usage: ContextUsage | undefined
  /** Compact now - summarise older messages. Absent hides the button. */
  onCompact?: (() => void) | undefined
  /** A reply is running; compacting waits for it. */
  busy?: boolean | undefined
  /** Whether history is compacted by itself near the limit. Absent hides the switch. */
  autoCompact?: boolean | undefined
  onSetAutoCompact?: ((value: boolean) => void) | undefined
  /** Whether a chat at its limit hands off to a new chat by itself. Absent hides the switch. */
  autoHandoff?: boolean | undefined
  onSetAutoHandoff?: ((value: boolean) => void) | undefined
}

const SEGMENTS = [
  { key: 'system', label: 'System prompt', color: 'var(--vscode-charts-blue, #4a90d9)' },
  { key: 'toolDefinitions', label: 'Tool definitions', color: 'var(--vscode-charts-purple, #b180d7)' },
  { key: 'history', label: 'Conversation', color: 'var(--vscode-charts-green, #89d185)' },
  { key: 'results', label: 'Tool results', color: 'var(--vscode-charts-orange, #d18616)' },
] as const

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`
  if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`
  return String(count)
}

/**
 * The per-request token breakdown §12 asks for. Its job is proportion, not precision:
 * seeing that tool results are most of the window is what tells you where to look.
 *
 * Cache hit rate is here for a specific reason — a collapse in it means something is
 * mutating the static prefix, and that is otherwise invisible until the bill arrives.
 */
export function TokenBar(props: TokenBarProps): ReactElement | null {
  const [expanded, setExpanded] = useState(false)
  const { usage } = props
  if (usage === undefined || usage.total === 0) return null

  const window = usage.contextWindow > 0 ? usage.contextWindow : undefined
  const fractionUsed = window !== undefined ? usage.total / window : undefined
  const nearLimit = fractionUsed !== undefined && fractionUsed > 0.75

  return (
    <div style={{ padding: '4px 12px 6px', borderTop: `1px solid ${colors.border}`, fontFamily, fontSize: fs(11) }}>
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          width: '100%',
          background: 'transparent',
          border: 'none',
          color: colors.muted,
          cursor: 'pointer',
          padding: 0,
          fontFamily,
          fontSize: fs(11),
          textAlign: 'left',
        }}
      >
        <span>{expanded ? '▾' : '▸'}</span>
        <span style={{ color: nearLimit ? colors.error : colors.muted }}>
          {formatTokens(usage.total)}
          {window !== undefined ? ` / ${formatTokens(window)}` : ''} tokens
          {usage.estimated ? ' (est.)' : ''}
        </span>
        {usage.cacheHitRate !== undefined && (
          <span style={{ marginLeft: 'auto' }}>cache {Math.round(usage.cacheHitRate * 100)}%</span>
        )}
      </button>
      {props.onCompact !== undefined && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 4 }}>
          {props.onSetAutoCompact !== undefined && (
            <label
              title="Off: older messages are only summarised when you press Compact now. On: they are summarised by themselves as the window fills."
              style={{ display: 'flex', alignItems: 'center', gap: 4, color: colors.muted, cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={props.autoCompact === true}
                onChange={(event) => {
                  // One or the other: at the limit a chat is either summarised or handed over.
                  if (event.target.checked && props.autoHandoff === true) props.onSetAutoHandoff?.(false)
                  props.onSetAutoCompact?.(event.target.checked)
                }}
                style={{ margin: 0 }}
              />
              Compact automatically
            </label>
          )}
          {props.onSetAutoHandoff !== undefined && (
            <label
              title="On: when this chat reaches the context limit, the assistant writes a handoff and a new chat starts from it and carries on by itself - this chat stays in History. Off: you choose when (New chat with a handoff, beside + at the top)."
              style={{ display: 'flex', alignItems: 'center', gap: 4, color: colors.muted, cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={props.autoHandoff === true}
                onChange={(event) => {
                  if (event.target.checked && props.autoCompact === true) props.onSetAutoCompact?.(false)
                  props.onSetAutoHandoff?.(event.target.checked)
                }}
                style={{ margin: 0 }}
              />
              Hand off automatically
            </label>
          )}
          <button
            type="button"
            disabled={props.busy === true}
            onClick={() => props.onCompact?.()}
            title={props.busy === true ? 'Not while a reply is running - compacting would change the conversation under it.' : 'Summarise the older part of this conversation to free context. The full transcript stays saved.'}
            style={{
              background: nearLimit ? colors.accent : 'transparent',
              color: nearLimit ? colors.accentContrast : colors.muted,
              border: `1px solid ${nearLimit ? colors.accent : colors.border}`,
              borderRadius: 4,
              padding: '1px 8px',
              fontFamily,
              fontSize: fs(11),
              cursor: props.busy === true ? 'default' : 'pointer',
              opacity: props.busy === true ? 0.6 : 1,
            }}
          >
            Compact now
          </button>
        </div>
      )}

      {/* Proportional bar. Rendered even when collapsed — it is the whole point at a glance. */}
      <div style={{ display: 'flex', height: 4, borderRadius: 2, overflow: 'hidden', marginTop: 4, background: colors.border }}>
        {SEGMENTS.map((segment) => {
          const value = usage[segment.key]
          const width = usage.total > 0 ? (value / usage.total) * 100 : 0
          if (width <= 0) return null
          return <div key={segment.key} title={`${segment.label}: ${formatTokens(value)}`} style={{ width: `${width}%`, background: segment.color }} />
        })}
      </div>

      {expanded && (
        <div style={{ marginTop: 6, color: colors.muted }}>
          {SEGMENTS.map((segment) => (
            <div key={segment.key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: segment.color, flexShrink: 0 }} />
              <span>{segment.label}</span>
              <span style={{ marginLeft: 'auto' }}>{formatTokens(usage[segment.key])}</span>
            </div>
          ))}

          {usage.supersededCount > 0 && (
            <div style={{ marginTop: 4 }}>
              {usage.supersededCount} superseded file read{usage.supersededCount === 1 ? '' : 's'} dropped
            </div>
          )}
          {usage.compactedCount > 0 && (
            <div>{usage.compactedCount} earlier message{usage.compactedCount === 1 ? '' : 's'} summarised</div>
          )}
          {usage.estimated && (
            <div style={{ marginTop: 4, fontStyle: 'italic' }}>
              Estimated from text length — the provider did not report usage.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
