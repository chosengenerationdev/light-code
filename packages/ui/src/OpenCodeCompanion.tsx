/**
 * Fire Open Code's side panel (docs/fire-open-code.md): the companion to the OpenCode running in the tab.
 *
 * The chat is OpenCode's, in the terminal beside this. This panel holds what OpenCode's TUI cannot show for us:
 * Light Code's approval cards (with the computed diff or command - invariant 8), forms our tools ask, the model
 * picked from Fire Code's providers, OpenCode's own todo list as a plan with progress, the session's size with
 * automatic handoff, MCP servers brought in from elsewhere on this machine, and the way to Settings.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react'
import type { CheckpointView, HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'
import { ApprovalPrompt, type ApprovalPromptProps, type PendingApproval } from './approval/ApprovalPrompt.js'
import { FormPrompt, type FormFieldValue, type PendingForm } from './FormPrompt.js'
import { HandoffProgress, type HandoffPhase } from './HandoffProgress.js'
import { PendingToolApprovals, type PendingToolApprovalsProps } from './PendingToolApprovals.js'
import { PlanProgress } from './PlanProgress.js'
import { Select } from './Select.js'
import { useOpenCodeSetup } from './settings/OpenCodeImport.js'
import { colors, fs, primaryButtonStyle, secondaryButtonStyle, sectionHeadingStyle, textFieldStyle } from './theme.js'

export type OpenCodeState = Omit<Extract<HostToUiMessage, { type: 'openCode' }>, 'type'>
type Onboarding = Extract<HostToUiMessage, { type: 'mcpOnboarding' }>['sources']

export interface OpenCodeCompanionProps {
  transport: Transport
  state: OpenCodeState | undefined
  pendingApproval: PendingApproval | undefined
  onDecideApproval: ApprovalPromptProps['onDecide']
  onAlwaysAllow: ApprovalPromptProps['onAlwaysAllow']
  pendingForm: PendingForm | undefined
  onSubmitForm: (id: string, values: Record<string, FormFieldValue>) => void
  onDismissForm: (id: string) => void
  pendingTools?: PendingToolApprovalsProps
  handoff?: { phase: HandoffPhase; written?: number | undefined; message?: string | undefined } | undefined
  onDismissHandoff: () => void
  onSetAutoHandoff: (value: boolean) => void
  onOpenSettings: (tab?: string) => void
  /** This chat's plan (Light Code's, given to OpenCode as a message) and its steps with progress. */
  plan?: string
  planCheckpoints?: CheckpointView[]
  onSetPlan?: (plan: string) => void
  /** What the Anti Hallucinator said: OpenCode's page hides these, so they are shown here, newest first. */
  notes?: string[]
}

const STATUS_WORDS: Record<string, string> = { idle: 'Ready', busy: 'Working', retry: 'Retrying' }

function Section(props: { title: string; children: React.ReactNode; right?: React.ReactNode }): ReactElement {
  return (
    <section style={{ padding: '10px 12px', borderBottom: `1px solid ${colors.border}` }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
        <h3 style={{ ...sectionHeadingStyle(), margin: 0 }}>{props.title}</h3>
        {props.right}
      </div>
      {props.children}
    </section>
  )
}

function TodoList(props: { todos: { content: string; status: string; priority: string }[] }): ReactElement {
  const done = props.todos.filter((t) => t.status === 'completed').length
  const counted = props.todos.filter((t) => t.status !== 'cancelled').length
  const mark = (status: string): string => (status === 'completed' ? '✓' : status === 'in_progress' ? '▶' : status === 'cancelled' ? '✕' : '○')
  return (
    <div>
      <div style={{ height: 6, borderRadius: 3, background: colors.inputBackground, overflow: 'hidden', marginBottom: 8 }} aria-label={`${String(done)} of ${String(counted)} done`}>
        <div style={{ width: `${counted === 0 ? 0 : Math.round((done / counted) * 100)}%`, height: '100%', background: colors.buttonBackground, transition: 'width 300ms' }} />
      </div>
      <ol style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {props.todos.map((todo, index) => (
          <li
            key={`${String(index)}-${todo.content}`}
            style={{
              display: 'flex',
              gap: 8,
              alignItems: 'baseline',
              color: todo.status === 'completed' || todo.status === 'cancelled' ? colors.muted : colors.foreground,
              textDecoration: todo.status === 'cancelled' ? 'line-through' : undefined,
              fontWeight: todo.status === 'in_progress' ? 600 : undefined,
            }}
          >
            <span aria-hidden style={{ width: 14, flexShrink: 0, color: todo.status === 'completed' ? colors.buttonBackground : undefined }}>
              {mark(todo.status)}
            </span>
            <span>{todo.content}</span>
          </li>
        ))}
      </ol>
      <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 6 }}>
        {String(done)} of {String(counted)} done - OpenCode&apos;s own todo list for this session.
      </div>
    </div>
  )
}

/** Shown while the person's own OpenCode has providers or MCP servers Fire Code does not: what they need not type again. */
function OpenCodeSetupCard(props: { transport: Transport; onOpenSettings: (tab?: string) => void }): ReactElement | null {
  const setup = useOpenCodeSetup(props.transport)
  const fresh = [...(setup?.providers ?? []), ...(setup?.servers ?? [])].filter((item) => item.state === 'new' && !item.fromProject)
  if (fresh.length === 0) return null
  return (
    <Section title="From your OpenCode">
      <div style={{ color: colors.muted, fontSize: fs(12), marginBottom: 6 }}>
        {fresh.map((item) => item.name).join(', ')} {fresh.length === 1 ? 'is' : 'are'} set up in your OpenCode and not in Fire Code.
      </div>
      <button type="button" style={secondaryButtonStyle()} onClick={() => props.onOpenSettings('providers')}>
        See what to import
      </button>
    </Section>
  )
}

function ModelPicker(props: { state: OpenCodeState; transport: Transport; onOpenSettings: (tab?: string) => void }): ReactElement {
  const usable = props.state.providers.filter((p) => p.unusable === undefined)
  const [profileId, setProfileId] = useState(props.state.chosen?.profileId ?? usable[0]?.profileId ?? '')
  const [filter, setFilter] = useState('')
  const provider = props.state.providers.find((p) => p.profileId === profileId)
  const models = useMemo(() => (provider?.models ?? []).filter((m) => m.toLowerCase().includes(filter.trim().toLowerCase())), [provider, filter])
  const sessionModel = props.state.session?.model
  const current = sessionModel === undefined ? undefined : `${props.state.providers.find((p) => p.providerId === sessionModel.providerID)?.label ?? sessionModel.providerID} · ${sessionModel.modelID}`
  if (props.state.providers.length === 0) {
    return (
      <div style={{ color: colors.muted }}>
        No providers are set up for this codebase yet.{' '}
        <button type="button" style={secondaryButtonStyle()} onClick={() => props.onOpenSettings('providers')}>
          Add a provider
        </button>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {current !== undefined && <div style={{ fontSize: fs(12) }}>In use now: <strong>{current}</strong></div>}
      <Select
        value={profileId}
        ariaLabel="Provider"
        options={props.state.providers.map((p) => ({ value: p.profileId, label: p.label, ...(p.unusable !== undefined ? { detail: p.unusable, disabled: true } : {}) }))}
        onChange={(value) => {
          setProfileId(value)
          setFilter('')
        }}
      />
      {provider?.warning !== undefined && <div style={{ color: colors.warning, fontSize: fs(11) }}>The model list could not be read: {provider.warning}</div>}
      <input
        type="search"
        placeholder={`Find among ${String(provider?.models.length ?? 0)} models, or type one`}
        value={filter}
        onChange={(event) => setFilter(event.target.value)}
        style={textFieldStyle()}
        aria-label="Find a model"
      />
      <div role="listbox" aria-label="Models" style={{ maxHeight: 180, overflowY: 'auto', border: `1px solid ${colors.border}`, borderRadius: 6 }}>
        {[...models, ...(filter.trim().length > 0 && !models.includes(filter.trim()) ? [filter.trim()] : [])].map((model) => {
          const chosen = props.state.chosen?.profileId === profileId && props.state.chosen.model === model
          return (
            <button
              key={model}
              type="button"
              role="option"
              aria-selected={chosen}
              title={`Use ${model} in OpenCode. OpenCode starts again on the same session when the current reply ends.`}
              onClick={() => props.transport.post({ type: 'setOpenCodeModel', profileId, model } satisfies UiToHostMessage)}
              style={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                padding: '4px 8px',
                border: 'none',
                background: chosen ? colors.buttonBackground : 'transparent',
                color: chosen ? colors.buttonForeground : colors.foreground,
                cursor: 'pointer',
                fontSize: fs(12),
              }}
            >
              {model}
              {models.includes(model) ? '' : ' (typed)'}
            </button>
          )
        })}
      </div>
      <div style={{ color: colors.muted, fontSize: fs(11) }}>
        These are this codebase&apos;s providers (Fire Code&apos;s, when linked). OpenCode&apos;s own /models list shows them too, beside your own.{' '}
        <button type="button" style={{ ...secondaryButtonStyle(), fontSize: fs(11), padding: '1px 6px' }} onClick={() => props.onOpenSettings('providers')}>
          Add or change providers
        </button>
      </div>
    </div>
  )
}

function McpOnboarding(props: { transport: Transport }): ReactElement {
  const [sources, setSources] = useState<Onboarding | undefined>(undefined)
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [result, setResult] = useState<{ ok: boolean; message: string } | undefined>(undefined)
  useEffect(
    () =>
      props.transport.onMessage((raw) => {
        const message = raw as HostToUiMessage
        if (message.type === 'mcpOnboarding') setSources(message.sources)
        else if (message.type === 'mcpOnboardingResult') setResult({ ok: message.ok, message: message.message })
      }),
    [props.transport],
  )
  if (sources === undefined) {
    return (
      <button type="button" style={secondaryButtonStyle()} onClick={() => props.transport.post({ type: 'requestMcpOnboarding' } satisfies UiToHostMessage)}>
        Find MCP servers set up in Light Code, Fire Code and elsewhere
      </button>
    )
  }
  const key = (file: string, name: string): string => `${file}\u0000${name}`
  const chosen = Object.entries(picked).filter(([, on]) => on).map(([k]) => {
    const [file, name] = k.split('\u0000')
    return { file: file ?? '', name: name ?? '' }
  })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {sources.length === 0 && <div style={{ color: colors.muted }}>No other MCP setups were found on this computer.</div>}
      {sources.map((source) => (
        <div key={source.file}>
          <div style={{ fontWeight: 600, fontSize: fs(12) }} title={source.file}>
            {source.label}
          </div>
          {source.servers.map((server) => {
            const id = key(source.file, server.name)
            const problems = [
              ...(server.unresolvable.length > 0 ? [`needs values VS Code asks for (${server.unresolvable.join(', ')})`] : []),
              ...((server.missingSecrets ?? []).length > 0 ? [`no value stored here for ${(server.missingSecrets ?? []).join(', ')}`] : []),
              ...(server.nameTaken ? ['a different server here has this name - adding replaces it'] : []),
            ]
            return (
              <label key={id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '3px 0', color: server.present ? colors.muted : colors.foreground }}>
                <input type="checkbox" disabled={server.present} title={server.present ? 'This server is already set up here, the same way.' : `Add ${server.name} to this codebase and OpenCode`} checked={picked[id] === true} onChange={(event) => setPicked((now) => ({ ...now, [id]: event.target.checked }))} />
                <span>
                  <strong>{server.name}</strong> {server.present ? '(already here)' : ''}
                  <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), wordBreak: 'break-all' }}>{server.summary}</span>
                  {problems.length > 0 && <span style={{ display: 'block', color: colors.warning, fontSize: fs(11) }}>{problems.join('; ')}</span>}
                </span>
              </label>
            )
          })}
        </div>
      ))}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button
          type="button"
          style={primaryButtonStyle(chosen.length === 0)}
          disabled={chosen.length === 0}
          title={chosen.length === 0 ? 'Tick the servers to add first.' : 'Copy them into this codebase’s settings; OpenCode starts them at once.'}
          onClick={() => {
            setResult(undefined)
            setPicked({})
            props.transport.post({ type: 'importMcpServers', items: chosen } satisfies UiToHostMessage)
          }}
        >
          Add {chosen.length > 0 ? String(chosen.length) : ''} to OpenCode
        </button>
        <button type="button" style={secondaryButtonStyle()} onClick={() => props.transport.post({ type: 'requestMcpOnboarding' } satisfies UiToHostMessage)}>
          Look again
        </button>
      </div>
      {result !== undefined && <div style={{ color: result.ok ? colors.muted : colors.error, fontSize: fs(12) }}>{result.message}</div>}
    </div>
  )
}

/**
 * The chat's plan: set or changed here, or proposed by the agent with `update_plan` and approved in this panel. OpenCode
 * is given it as a message whenever it changes, and reports its steps with `plan_progress`.
 */
function ChatPlan(props: { plan: string; checkpoints: CheckpointView[]; onSetPlan: (plan: string) => void }): ReactElement {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(props.plan)
  useEffect(() => {
    if (!editing) setDraft(props.plan)
  }, [props.plan, editing])
  if (editing) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <textarea
          value={draft}
          rows={7}
          maxLength={4000}
          placeholder={'1. Read how the export works\n2. Add the CSV option\n3. Test it'}
          style={{ ...textFieldStyle(), resize: 'vertical', fontFamily: 'inherit' }}
          onChange={(event) => setDraft(event.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            style={primaryButtonStyle(false)}
            title="OpenCode is given the plan at once, and works to it."
            onClick={() => {
              props.onSetPlan(draft)
              setEditing(false)
            }}
          >
            Save plan
          </button>
          <button type="button" style={secondaryButtonStyle()} onClick={() => setEditing(false)}>
            Cancel
          </button>
        </div>
      </div>
    )
  }
  if (props.plan.trim().length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-start' }}>
        <div style={{ color: colors.muted, fontSize: fs(12) }}>
          No plan yet. Write one, or ask OpenCode to propose one - you approve it here, and its steps show their progress.
        </div>
        <button type="button" style={secondaryButtonStyle()} onClick={() => setEditing(true)}>
          Write a plan
        </button>
      </div>
    )
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {props.checkpoints.length > 0 ? (
        <PlanProgress checkpoints={props.checkpoints} onEdit={() => setEditing(true)} onClose={() => undefined} />
      ) : (
        <div style={{ whiteSpace: 'pre-wrap', fontSize: fs(12) }}>{props.plan}</div>
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <button type="button" style={secondaryButtonStyle()} onClick={() => setEditing(true)}>
          Change
        </button>
        <button type="button" style={secondaryButtonStyle()} title="Clear the plan. OpenCode is told there is none." onClick={() => props.onSetPlan('')}>
          Clear
        </button>
      </div>
    </div>
  )
}

/** The Anti Hallucinator's notes on this chat, newest first: OpenCode reads them, its page does not show them. */
function ReviewerNotes(props: { notes: string[] }): ReactElement {
  const [all, setAll] = useState(false)
  const shown = all ? props.notes : props.notes.slice(0, 5)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {shown.map((note, index) => (
        <div
          key={`${String(props.notes.length - index)}`}
          style={{ fontSize: fs(12), padding: '6px 8px', borderRadius: 6, background: colors.inputBackground, borderLeft: `3px solid ${note.startsWith('(important)') ? colors.warning : colors.border}`, whiteSpace: 'pre-wrap' }}
        >
          {note}
        </div>
      ))}
      {props.notes.length > 5 && (
        <button type="button" style={{ ...secondaryButtonStyle(), alignSelf: 'flex-start' }} onClick={() => setAll(!all)}>
          {all ? 'Show the latest only' : `Show all ${String(props.notes.length)}`}
        </button>
      )}
      <div style={{ fontSize: fs(11), color: colors.muted }}>Given to OpenCode as it works; it checks each against the evidence and corrects course or carries on.</div>
    </div>
  )
}

export function OpenCodeCompanion(props: OpenCodeCompanionProps): ReactElement {
  useEffect(() => {
    props.transport.post({ type: 'requestOpenCode' } satisfies UiToHostMessage)
  }, [props.transport])
  const state = props.state
  const session = state?.session
  const size = session?.contextTokens !== undefined && session.contextWindow !== undefined ? Math.min(1, session.contextTokens / session.contextWindow) : undefined
  return (
    <div className="lc-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
      {props.pendingApproval !== undefined && (
        <div style={{ borderBottom: `1px solid ${colors.border}`, paddingBottom: 4 }}>
          <div style={{ padding: '8px 12px 0', fontWeight: 600 }}>OpenCode is waiting for your answer</div>
          <ApprovalPrompt approval={props.pendingApproval} onDecide={props.onDecideApproval} onAlwaysAllow={props.onAlwaysAllow} />
        </div>
      )}
      {props.pendingForm !== undefined && <FormPrompt form={props.pendingForm} onSubmit={props.onSubmitForm} onDismiss={props.onDismissForm} />}
      {props.pendingTools !== undefined && <PendingToolApprovals {...props.pendingTools} />}
      <Section
        title="OpenCode"
        right={
          <span style={{ fontSize: fs(11), color: colors.muted }}>
            {state === undefined || !state.attached ? 'Starting…' : session === undefined ? 'No session yet' : STATUS_WORDS[session.status] ?? session.status}
          </span>
        }
      >
        <div style={{ color: colors.muted, fontSize: fs(12) }}>
          {session?.title !== undefined ? <>Session: <strong style={{ color: colors.foreground }}>{session.title}</strong>. </> : null}
          Type in OpenCode on the left. Fire Code&apos;s tools, skills and settings are behind it; this panel shows what they need from you.
        </div>
      </Section>
      {props.onSetPlan !== undefined && (
        <Section title="Plan">
          <ChatPlan plan={props.plan ?? ''} checkpoints={props.planCheckpoints ?? []} onSetPlan={props.onSetPlan} />
        </Section>
      )}
      {session !== undefined && session.todos.length > 0 && (
        <Section title="OpenCode's todo list">
          <TodoList todos={session.todos} />
        </Section>
      )}
      {(props.notes ?? []).length > 0 && (
        <Section title="Anti Hallucinator">
          <ReviewerNotes notes={props.notes ?? []} />
        </Section>
      )}
      <Section title="Model">{state !== undefined ? <ModelPicker state={state} transport={props.transport} onOpenSettings={props.onOpenSettings} /> : <span style={{ color: colors.muted }}>Loading…</span>}</Section>
      <Section title="Context">
        {size !== undefined ? (
          <div style={{ marginBottom: 6 }}>
            <div style={{ height: 6, borderRadius: 3, background: colors.inputBackground, overflow: 'hidden' }}>
              <div style={{ width: `${String(Math.round(size * 100))}%`, height: '100%', background: size > 0.8 ? colors.warning : colors.buttonBackground }} />
            </div>
            <div style={{ fontSize: fs(11), color: colors.muted, marginTop: 3 }}>
              {Math.round((session?.contextTokens ?? 0) / 1000)}k of {Math.round((session?.contextWindow ?? 0) / 1000)}k tokens in the last request
            </div>
          </div>
        ) : (
          <div style={{ fontSize: fs(11), color: colors.muted, marginBottom: 6 }}>The size shows after OpenCode&apos;s first reply.</div>
        )}
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }} title="At 80% of the model's window, a handoff is written from this session and a new OpenCode session carries on with it. OpenCode's own compaction is off meanwhile.">
          <input type="checkbox" checked={state?.autoHandoff === true} onChange={(event) => props.onSetAutoHandoff(event.target.checked)} />
          Hand off to a new session automatically near the limit
        </label>
        <button
          type="button"
          style={{ ...secondaryButtonStyle(), marginTop: 6 }}
          disabled={session === undefined || session.status !== 'idle'}
          title={session === undefined ? 'OpenCode has no session yet.' : session.status !== 'idle' ? 'Wait for the reply to finish.' : 'Write a handoff from this session and carry on in a new one.'}
          onClick={() => props.transport.post({ type: 'openCodeHandoff' } satisfies UiToHostMessage)}
        >
          Hand off to a new session now
        </button>
        {props.handoff !== undefined && (
          <HandoffProgress phase={props.handoff.phase} written={props.handoff.written} message={props.handoff.message} onCancel={() => props.transport.post({ type: 'cancelHandoff' } satisfies UiToHostMessage)} onDismiss={props.onDismissHandoff} />
        )}
      </Section>
      <OpenCodeSetupCard transport={props.transport} onOpenSettings={props.onOpenSettings} />
      <Section title="MCP servers">
        <McpOnboarding transport={props.transport} />
      </Section>
      <Section title="Fire Code">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {[
            ['providers', 'Providers'],
            ['mcp', 'MCP'],
            ['skills', 'Skills'],
            ['python', 'Python tools'],
            ['devops', 'DevOps'],
            ['search', 'Search'],
            ['agents', 'Agents'],
            ['approvals', 'Approvals'],
          ].map(([tab, label]) => (
            <button key={tab} type="button" style={secondaryButtonStyle()} onClick={() => props.onOpenSettings(tab)}>
              {label}
            </button>
          ))}
        </div>
      </Section>
    </div>
  )
}
