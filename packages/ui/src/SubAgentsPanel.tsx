import { useEffect, useState, type ReactElement } from 'react'
import type { SubAgentRun } from '@light-code/core/browser'

import { colors, fontFamily, fs, monospaceFamily } from './theme.js'

/**
 * The sub-agents this chat created, over the message box (asked for: "show in the chat, above or below input prompt
 * box, about how sub agents are created and used, if they were used (like how it shows in claude chat in vscode)").
 * Each row is one sub-agent: its name and model, the job it was given, what it is doing now (the tool it last called),
 * how many steps and tokens it has used, and how long it took. A row opens to the whole job and the start of its
 * report. Absent until the chat has used one; a new chat starts empty.
 */
export interface SubAgentsPanelProps {
  runs: readonly SubAgentRun[]
}

function elapsed(from: number, to: number): string {
  const s = Math.max(0, Math.round((to - from) / 1000))
  return s < 60 ? `${String(s)} s` : `${String(Math.floor(s / 60))} min ${String(s % 60)} s`
}

function tokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n)
}

export function SubAgentsPanel(props: SubAgentsPanelProps): ReactElement | null {
  const [now, setNow] = useState(() => Date.now())
  const [collapsed, setCollapsed] = useState(false)
  const [open, setOpen] = useState<string | undefined>(undefined)
  const running = props.runs.filter((run) => run.status === 'running').length
  useEffect(() => {
    if (running === 0) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [running])
  if (props.runs.length === 0) return null
  const done = props.runs.filter((run) => run.status === 'done').length
  const failed = props.runs.filter((run) => run.status === 'failed').length
  const summary = [running > 0 ? `${String(running)} working` : undefined, done > 0 ? `${String(done)} done` : undefined, failed > 0 ? `${String(failed)} failed` : undefined]
    .filter((part) => part !== undefined)
    .join(' · ')
  const dot = (status: SubAgentRun['status']): ReactElement =>
    status === 'running' ? (
      <span className="lc-spin" aria-hidden style={{ width: 9, height: 9, borderRadius: '50%', border: `2px solid ${colors.accent}`, borderTopColor: 'transparent', flexShrink: 0 }} />
    ) : (
      <span aria-hidden style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: status === 'done' ? 'var(--vscode-testing-iconPassed, #3fb950)' : colors.error }} />
    )
  return (
    <div role="region" aria-label="Sub-agents" style={{ borderTop: `1px solid ${colors.border}`, fontFamily, fontSize: fs(11.5) }}>
      <button
        type="button"
        onClick={() => setCollapsed((value) => !value)}
        aria-expanded={!collapsed}
        title={collapsed ? 'Show the sub-agents' : 'Hide the sub-agents'}
        style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%', padding: '5px 12px', border: 'none', background: 'transparent', color: colors.muted, cursor: 'pointer', fontFamily, fontSize: fs(11.5), textAlign: 'left' }}
      >
        <span style={{ display: 'inline-block', transform: collapsed ? 'rotate(0deg)' : 'rotate(90deg)', transition: 'transform 120ms' }}>›</span>
        <span style={{ color: colors.foreground, fontWeight: 600 }}>Sub-agents</span>
        <span>{summary}</span>
      </button>
      {!collapsed && (
        <ul style={{ listStyle: 'none', margin: 0, padding: '0 12px 6px', maxHeight: 220, overflowY: 'auto' }}>
          {props.runs.map((run) => {
            const isOpen = open === run.id
            const status = run.status === 'running' ? (run.lastTool !== undefined ? `using ${run.lastTool}` : 'starting') : run.status === 'done' ? 'done' : 'failed'
            return (
              <li key={run.id} style={{ borderTop: `1px solid ${colors.border}` }}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? undefined : run.id)}
                  aria-expanded={isOpen}
                  title={isOpen ? 'Hide the job and report' : 'Show the whole job and the start of its report'}
                  style={{ display: 'flex', alignItems: 'center', gap: 7, width: '100%', padding: '4px 0', border: 'none', background: 'transparent', color: colors.foreground, cursor: 'pointer', fontFamily, fontSize: fs(11.5), textAlign: 'left' }}
                >
                  {dot(run.status)}
                  <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{run.name}</span>
                  <span style={{ color: colors.muted, whiteSpace: 'nowrap' }}>{run.model}</span>
                  {run.canWrite && (
                    <span title="May change files and run commands - each change is asked" style={{ color: colors.warning, whiteSpace: 'nowrap' }}>
                      writes
                    </span>
                  )}
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: colors.muted }} title={run.job}>
                    {run.job}
                  </span>
                  <span style={{ color: run.status === 'failed' ? colors.error : colors.muted, whiteSpace: 'nowrap' }}>
                    {status} · {run.steps} step{run.steps === 1 ? '' : 's'}
                    {run.inputTokens + run.outputTokens > 0 ? ` · ${tokens(run.inputTokens + run.outputTokens)} tokens` : ''} · {elapsed(run.startedAt, run.endedAt ?? now)}
                  </span>
                </button>
                {isOpen && (
                  <div style={{ padding: '2px 0 8px 16px', color: colors.foreground }}>
                    <div style={{ color: colors.muted, marginBottom: 2 }}>Job</div>
                    <div style={{ whiteSpace: 'pre-wrap', marginBottom: 6 }}>{run.job}</div>
                    {run.report !== undefined && (
                      <>
                        <div style={{ color: colors.muted, marginBottom: 2 }}>{run.status === 'failed' ? 'Why it stopped' : 'Its report (the start)'}</div>
                        <div style={{ whiteSpace: 'pre-wrap', fontFamily: monospaceFamily, fontSize: fs(11) }}>{run.report}</div>
                      </>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
