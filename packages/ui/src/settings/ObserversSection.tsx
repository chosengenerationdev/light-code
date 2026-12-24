import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'

import { auditorSettings, DEFAULT_AUDITOR_INSTRUCTIONS, DEFAULT_GUARD_INSTRUCTIONS, MAX_INSTRUCTIONS, type HostToUiMessage, type ObserverStatus, type ObserversMessage, type Transport, type UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { disabledWhen } from '../disabledWhen.js'
import { badgeStyle, colors, labelStyle, monospaceFamily, primaryButtonStyle, secondaryButtonStyle, fs } from '../theme.js'
import { Panel } from './Panel.js'
import { MarkdownView } from '../MarkdownView.js'
import { SeatModelPicker } from './SeatModelPicker.js'
import { IndexPicker } from './IndexPicker.js'

/**
 * Settings → Project: the Auditor and the Anti Hallucinator (`observers/` in core).
 *
 * Self-contained - it talks to the host through the transport itself, like the usage tab - so the Project
 * tab's props are not threaded through App. Saved for the open project, like the rest of this tab.
 */

/** The picker's value for "record, but let no model review"; blank means the chat's own model. */
const RECORD_ONLY = ':record-only'

type Draft = {
  auditor: { enabled: boolean; profileId: string; model: string; recordReasoning: boolean; notify: boolean; opensearch: boolean; storeId: string; indexName: string; prompt: string }
  guard: { enabled: boolean; profileId: string; model: string; prompt: string }
}

function draftFrom(message: ObserversMessage): Draft {
  const a = message.config.auditor ?? {}
  const on = auditorSettings(message.config.auditor)
  const g = message.config.antiHallucination ?? {}
  return {
    auditor: { enabled: on.enabled, profileId: on.review ? (a.profileId ?? '') : RECORD_ONLY, model: a.model ?? '', recordReasoning: on.recordReasoning, notify: on.notify, opensearch: on.opensearch, storeId: a.storeId ?? '', indexName: a.indexName ?? '', prompt: a.prompt ?? DEFAULT_AUDITOR_INSTRUCTIONS },
    guard: { enabled: g.enabled === true, profileId: g.profileId ?? '', model: g.model ?? '', prompt: g.prompt ?? DEFAULT_GUARD_INSTRUCTIONS },
  }
}

/** Written back whole, keeping any field this panel does not edit (retentionDays). */
function toConfig(draft: Draft, stored: ObserversMessage['config']): unknown {
  const a = draft.auditor
  const g = draft.guard
  return {
    auditor: {
      ...stored.auditor,
      enabled: a.enabled,
      review: a.profileId === RECORD_ONLY ? false : undefined,
      profileId: a.profileId !== '' && a.profileId !== RECORD_ONLY ? a.profileId : undefined,
      model: a.profileId !== '' && a.profileId !== RECORD_ONLY && a.model !== '' ? a.model : undefined,
      recordReasoning: a.recordReasoning,
      notify: a.notify,
      opensearch: a.opensearch,
      storeId: a.storeId !== '' ? a.storeId : undefined,
      indexName: a.indexName.trim() !== '' ? a.indexName.trim() : undefined,
      // The shipped text is stored as absence, so a later improvement to it reaches everyone who never edited it.
      prompt: a.prompt.trim() === DEFAULT_AUDITOR_INSTRUCTIONS || a.prompt.trim().length === 0 ? undefined : a.prompt,
    },
    antiHallucination: {
      // Kept: fields this panel does not edit - the memory switch (Memory panel) above all.
      ...stored.antiHallucination,
      enabled: g.enabled,
      ...(g.profileId !== '' ? { profileId: g.profileId } : { profileId: undefined }),
      model: g.profileId !== '' && g.model !== '' ? g.model : undefined,
      prompt: undefined,
      ...(g.prompt.trim() !== DEFAULT_GUARD_INSTRUCTIONS && g.prompt.trim().length > 0 ? { prompt: g.prompt } : {}),
    },
  }
}

const hint = { display: 'block', color: colors.muted, fontSize: fs(11), margin: '4px 0 10px' } as const

function Check(props: { id: string; checked: boolean; onChange: (value: boolean) => void; children: ReactNode; unavailable?: { reason: string } | undefined }): ReactElement {
  return (
    <label htmlFor={props.id} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', margin: '6px 0', opacity: props.unavailable !== undefined ? 0.6 : 1 }} title={props.unavailable?.reason}>
      <input
        id={props.id}
        type="checkbox"
        checked={props.checked}
        {...disabledWhen([props.unavailable !== undefined, props.unavailable?.reason ?? ''])}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <span>{props.children}</span>
    </label>
  )
}

/** The instructions an observer follows, editable; the reply format is added after them and is not shown here. */
function PromptEditor(props: { id: string; value: string; fallback: string; onChange: (value: string) => void }): ReactElement {
  const edited = props.value.trim() !== props.fallback
  return (
    <details style={{ margin: '6px 0' }}>
      <summary style={{ cursor: 'pointer', fontSize: fs(12) }}>Instructions{edited ? ' (edited)' : ''}</summary>
      <textarea
        id={props.id}
        aria-label="Instructions"
        value={props.value}
        rows={9}
        spellCheck={false}
        maxLength={MAX_INSTRUCTIONS}
        onChange={(event) => props.onChange(event.target.value)}
        style={{ width: '100%', boxSizing: 'border-box', fontFamily: monospaceFamily, fontSize: fs(11), marginTop: 4, background: colors.inputBackground, color: colors.inputForeground, border: `1px solid ${colors.inputBorder}`, borderRadius: 4, padding: 6 }}
      />
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          style={secondaryButtonStyle()}
          {...disabledWhen([!edited, 'These are the shipped instructions already.'])}
          onClick={() => props.onChange(props.fallback)}
        >
          Reset to default
        </button>
        <span style={{ color: colors.muted, fontSize: fs(11) }}>The reply format and its running notes are always added after these, so the handoff keeps working.</span>
      </div>
    </details>
  )
}

function describe(status: ObserverStatus | undefined, problem: string | undefined, enabled: boolean): { text: string; tone: 'neutral' | 'warning' } {
  if (!enabled) return { text: 'Off', tone: 'neutral' }
  if (problem !== undefined) return { text: problem, tone: 'warning' }
  if (status === undefined) return { text: 'Starting…', tone: 'neutral' }
  const usage = status.tokens !== undefined ? ` · context ${String(Math.round((status.tokens / status.window) * 100))}% of ${String(Math.round(status.window / 1000))}k` : ''
  const handoffs = status.handoffs > 0 ? ` · handed off ${String(status.handoffs)}×` : ''
  const process = `process ${String(status.generation)}${status.pid !== undefined ? ` (pid ${String(status.pid)})` : ''}`
  if (status.state === 'failed') return { text: `Stopped: ${status.lastError ?? 'unknown error'}`, tone: 'warning' }
  if (status.state === 'retrying') return { text: `Retrying - ${status.lastError ?? ''}`, tone: 'warning' }
  return { text: `${status.state === 'running' ? 'Running' : status.state === 'starting' ? 'Starting' : 'Stopped'} · ${process}${usage}${handoffs}`, tone: 'neutral' }
}

function time(at: number): string {
  return new Date(at).toLocaleTimeString()
}

export function ObserversSection(props: { transport: Transport }): ReactElement {
  const { transport } = props
  const [message, setMessage] = useState<ObserversMessage | undefined>(undefined)
  const [draft, setDraft] = useState<Draft | undefined>(undefined)
  const [saved, setSaved] = useState<string>('')
  // The same, readable from the message handler, which is subscribed once.
  const savedRef = useRef('')
  const [error, setError] = useState<string | undefined>(undefined)
  /** The roles-and-models report for this chat, once asked for. */
  const [report, setReport] = useState<{ text: string; busy: boolean } | undefined>(undefined)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const incoming = raw as HostToUiMessage
      if (incoming.type === 'auditRolesReport') {
        setReport({ text: incoming.text, busy: false })
        return
      }
      if (incoming.type === 'observers') {
        setMessage(incoming)
        const fresh = draftFrom(incoming)
        const key = JSON.stringify(fresh)
        // A status update must not overwrite what is being edited: the draft follows the stored settings only
        // when they changed, or when nothing has been edited since the last save.
        const stale = key !== savedRef.current
        setDraft((current) => (current === undefined || stale ? fresh : current))
        savedRef.current = key
        setSaved(key)
        setError(undefined)
      } else if (incoming.type === 'observersError') {
        setError(incoming.message)
      }
    })
    transport.post({ type: 'requestObservers' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (message === undefined || draft === undefined) return <p style={{ color: colors.muted }}>Loading the Auditor and Anti Hallucinator…</p>
  if (!message.hasWorkspace) return <></>

  const dirty = JSON.stringify(draft) !== saved
  const profileOptions = [
    { value: '', label: 'No model', detail: 'Choose one' },
    ...message.profiles.map((p) => ({ value: p.id, label: p.label, detail: p.usable ? p.model : `${p.model} - not usable here (GitHub Copilot runs only inside VS Code)`, disabled: !p.usable })),
  ]
  const auditorOptions = [
    { value: '', label: "The chat's model", detail: 'Follows the model you chat with' },
    { value: RECORD_ONLY, label: 'Record only', detail: 'No model reviews, no extra requests' },
    ...profileOptions.slice(1),
  ]
  const auditor = describe(message.state.auditor, message.state.auditorProblem, message.state.settings.auditor.enabled)
  const guard = describe(message.state.guard, message.state.guardProblem, message.state.settings.guard.enabled)
  const save = (): void => transport.post({ type: 'saveObservers', observers: toConfig(draft, message.config) } satisfies UiToHostMessage)
  const set = (change: (d: Draft) => Draft): void => setDraft((d) => (d === undefined ? d : change(d)))
  const noHelper = message.helper ? undefined : 'No Rust helper here can review ("watch"; it comes with Fire Code and the Windows VS Code extension and Node host). Recording still works; reviews need it.'
  const saveBar = (
    <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
      <button type="button" style={primaryButtonStyle(!dirty)} {...disabledWhen([!dirty, 'Nothing has changed since the last save.'])} onClick={save}>
        Save for this project
      </button>
      <button
        type="button"
        style={secondaryButtonStyle()}
        {...disabledWhen([!message.state.settings.auditor.enabled && !message.state.settings.guard.enabled, 'Neither is switched on.'], { enabledTitle: 'Stop both processes and start them again with empty contexts.' })}
        onClick={() => transport.post({ type: 'restartObservers' } satisfies UiToHostMessage)}
      >
        Restart processes
      </button>
    </div>
  )

  return (
    <>
      <Panel id="project.auditor" title="Auditor" summary={message.state.settings.auditor.enabled ? 'On' : 'Off'} defaultOpen>
        <span style={hint}>
          Records everything the agent does in this project - your requests, its reasoning, every tool call, every approval with the literal action you
          were shown, every result - and tells you when it tries something dangerous or refused. Its own model reviews each batch in a separate process with
          its own context, and hands off to a fresh process before that context fills.
        </span>
        <Check id="obs-audit-on" checked={draft.auditor.enabled} onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, enabled: v } }))}>
          Audit this project
        </Check>
        <label htmlFor="obs-audit-model" style={labelStyle()}>
          Model that reviews
        </label>
        <Select
          id="obs-audit-model"
          value={draft.auditor.profileId}
          options={auditorOptions}
          onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, profileId: v, model: '' } }))}
          {...(noHelper !== undefined ? { title: noHelper } : {})}
        />
        <SeatModelPicker
          transport={transport}
          profileId={draft.auditor.profileId === '' || draft.auditor.profileId === RECORD_ONLY ? undefined : draft.auditor.profileId}
          value={draft.auditor.model === '' ? undefined : draft.auditor.model}
          onChange={(model) => set((d) => ({ ...d, auditor: { ...d.auditor, model: model ?? '' } }))}
          label="Its model"
        />
        <span style={hint}>
          On for every project unless you untick it. Reviews are extra requests to the model above: choose Record only, or a cheaper model, to spend less.
        </span>
        <PromptEditor id="obs-audit-prompt" value={draft.auditor.prompt} fallback={DEFAULT_AUDITOR_INSTRUCTIONS} onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, prompt: v } }))} />
        <Check id="obs-audit-reasoning" checked={draft.auditor.recordReasoning} onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, recordReasoning: v } }))}>
          Record the agent&apos;s reasoning too
        </Check>
        <Check id="obs-audit-notify" checked={draft.auditor.notify} onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, notify: v } }))}>
          Notify me when it does something dangerous or not allowed (a Windows notification in Fire Code)
        </Check>
        <Check
          id="obs-audit-index"
          checked={draft.auditor.opensearch && message.opensearch}
          onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, opensearch: v } }))}
          unavailable={message.opensearch ? undefined : { reason: 'Connect OpenSearch in Settings → Search first.' }}
        >
          Also record in my own OpenSearch index{message.state.index !== undefined ? <> (<code style={{ fontFamily: monospaceFamily }}>{message.state.index.name}</code>)</> : null}
        </Check>
        {draft.auditor.opensearch && message.opensearch && (message.stores ?? []).length > 0 ? (
          <div data-testid="audit-index-choice" style={{ display: 'flex', flexDirection: 'column', gap: 4, margin: '2px 0 8px 22px' }}>
            {(message.stores ?? []).length > 1 ? (
              <Select
                ariaLabel="Connection for the audit record"
                value={draft.auditor.storeId !== '' ? draft.auditor.storeId : (message.defaultStoreId ?? '')}
                options={(message.stores ?? []).map((store) => ({ value: store.id, label: store.label, ...(store.id === message.defaultStoreId ? { detail: 'the active one' } : {}) }))}
                onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, storeId: v === message.defaultStoreId ? '' : v } }))}
              />
            ) : null}
            <IndexPicker
              transport={transport}
              storeId={draft.auditor.storeId !== '' ? draft.auditor.storeId : message.defaultStoreId}
              value={draft.auditor.indexName}
              onChange={(v) => set((d) => ({ ...d, auditor: { ...d.auditor, indexName: v } }))}
              placeholder={`${message.defaultIndex ?? 'light-code-audit-<you>'} (your own, made for you)`}
              ariaLabel="Audit index or alias"
            />
            <span style={{ ...hint, margin: 0 }}>
              Type to search this connection&apos;s indexes and aliases, or pick one. Blank: your own index. An alias takes records through its write index; a name that does not exist yet is created.
            </span>
          </div>
        ) : null}
        <div style={{ fontSize: fs(12), lineHeight: 1.7, marginTop: 6 }}>
          <div>
            Status: <span style={badgeStyle(auditor.tone)}>{auditor.text}</span>
          </div>
          <div>
            Journal on this machine: <code style={{ fontFamily: monospaceFamily, wordBreak: 'break-all' }}>{message.state.journalFolder}</code>{' '}
            <button type="button" style={secondaryButtonStyle()} onClick={() => transport.post({ type: 'openAuditFolder' } satisfies UiToHostMessage)}>
              Open newest
            </button>
          </div>
          {message.state.index !== undefined ? (
            <div>
              Index: {String(message.state.index.written)} written, {String(message.state.index.queued)} waiting
              {message.state.index.lastError !== undefined ? <span style={{ color: colors.warning }}> - {message.state.index.lastError}</span> : null}
            </div>
          ) : null}
          <div style={{ color: colors.muted }}>Agents can read this record with the read_audit_log tool, for analysis later.</div>
          <div>
            <button
              type="button"
              style={secondaryButtonStyle()}
              {...disabledWhen([report?.busy === true, 'Already reading the record.'], { enabledTitle: 'Which roles and models took part in this chat, from the record.' })}
              onClick={() => {
                setReport({ text: '', busy: true })
                transport.post({ type: 'requestAuditRolesReport' } satisfies UiToHostMessage)
              }}
            >
              Report on this chat
            </button>
          </div>
          {report !== undefined && report.text.length > 0 ? (
            <div data-testid="audit-roles-report" style={{ border: `1px solid ${colors.border}`, borderRadius: 6, padding: 8, marginTop: 6 }}>
              <MarkdownView text={report.text} />
            </div>
          ) : null}
        </div>
        {message.state.alerts.length > 0 ? (
          <div style={{ marginTop: 8 }}>
            <strong>Recent alerts</strong>
            <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: fs(12) }}>
              {message.state.alerts.map((alert, i) => (
                <li key={`${String(alert.at)}-${String(i)}`} style={{ color: alert.level === 'high' ? colors.error : colors.foreground }}>
                  {time(alert.at)} - {alert.message}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {saveBar}
      </Panel>

      <Panel id="project.antiHallucinator" title="Anti Hallucinator" summary={message.state.settings.guard.enabled ? 'On' : 'Off'} defaultOpen>
        <span style={hint}>
          Watches the agent&apos;s reasoning and results as it works, and when it states something the evidence does not support, drifts from what you asked,
          or loops, sends it a short note at its next step - marked as the reviewer&apos;s, never as yours, and granting no permission. Runs in its own process
          with its own context, handed off to a fresh one near the limit.
        </span>
        <Check id="obs-guard-on" checked={draft.guard.enabled} onChange={(v) => set((d) => ({ ...d, guard: { ...d.guard, enabled: v } }))}>
          Keep the agent focused in this project
        </Check>
        <label htmlFor="obs-guard-model" style={labelStyle()}>
          Model that watches
        </label>
        <Select id="obs-guard-model" value={draft.guard.profileId} options={profileOptions} onChange={(v) => set((d) => ({ ...d, guard: { ...d.guard, profileId: v, model: '' } }))} />
        <SeatModelPicker
          transport={transport}
          profileId={draft.guard.profileId === '' ? undefined : draft.guard.profileId}
          value={draft.guard.model === '' ? undefined : draft.guard.model}
          onChange={(model) => set((d) => ({ ...d, guard: { ...d.guard, model: model ?? '' } }))}
          label="Its model"
        />
        <PromptEditor id="obs-guard-prompt" value={draft.guard.prompt} fallback={DEFAULT_GUARD_INSTRUCTIONS} onChange={(v) => set((d) => ({ ...d, guard: { ...d.guard, prompt: v } }))} />
        <span style={hint}>A model at least as capable as the one doing the work catches more; a fast one keeps up better. Each step costs it one request.</span>
        <div style={{ fontSize: fs(12), marginTop: 6 }}>
          Status: <span style={badgeStyle(guard.tone)}>{guard.text}</span>
        </div>
        {message.state.notes.length > 0 ? (
          <div style={{ marginTop: 8 }}>
            <strong>Recent notes</strong>
            <ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: fs(12) }}>
              {message.state.notes.map((note, i) => (
                <li key={`${String(note.at)}-${String(i)}`}>
                  {time(note.at)} {note.delivered ? '' : '(waiting for the next step) '}- {note.note}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {error !== undefined ? <div style={{ color: colors.error, fontSize: fs(12), marginTop: 6 }}>{error}</div> : null}
        {saveBar}
      </Panel>
    </>
  )
}
