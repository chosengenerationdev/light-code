import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, SubAgentSettingsView, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, fs } from '../theme.js'
import { Panel } from './Panel.js'

/**
 * Settings → Agents → Sub-agents (agents/subAgents.ts): whether the assistant may create helpers for itself, and who
 * picks their models. Self-contained over the transport, like the decision, vision and speech model sections.
 */
export function SubAgentsSection(props: { transport: Transport }): ReactElement {
  const { transport } = props
  const [settings, setSettings] = useState<SubAgentSettingsView | undefined>(undefined)
  const [profiles, setProfiles] = useState<{ id: string; label: string }[]>([])
  const [choices, setChoices] = useState<{ id: string; label: string; hint?: string }[]>([])
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'subAgents') {
        setSettings(message.settings)
        setProfiles(message.profiles)
        setChoices(message.choices)
        setError(message.error)
      }
    })
    transport.post({ type: 'requestSubAgents' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  const current = settings ?? {}
  const on = current.enabled !== false
  const policy = current.models ?? 'choose'
  const save = (next: SubAgentSettingsView): void => {
    setSettings(next)
    transport.post({ type: 'saveSubAgents', settings: next } satisfies UiToHostMessage)
  }
  const allowed = current.profiles ?? []
  const toggleProfile = (id: string, ticked: boolean): void => {
    const all = profiles.map((profile) => profile.id)
    const base = allowed.length === 0 ? all : allowed
    const next = ticked ? [...new Set([...base, id])] : base.filter((each) => each !== id)
    // Every provider ticked is the same as none named: stored as absent, so a provider added later is allowed too.
    save({ ...current, profiles: next.length === all.length || next.length === 0 ? undefined : next })
  }

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="agents.subagents" title="Sub-agents" summary={on ? (policy === 'main' ? 'On - chat model' : policy === 'roles' ? 'On - role seats' : 'On - assistant picks models') : 'Off'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          Lets the assistant create helpers for itself - each with one job, its own context and a model - that work at the
          same time and report back. Only their reports come into the chat. Every change one makes and every command it
          runs is asked of you, naming the sub-agent. Works in every mode; in Ask mode they only read.
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" aria-label="Let the assistant create sub-agents" checked={on} onChange={(event) => save({ ...current, enabled: event.target.checked })} />
          Let the assistant create sub-agents
        </label>
        {error !== undefined && <p style={{ color: colors.error, fontSize: fs(11), margin: '6px 0 0' }}>{error}</p>}

        {on && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <div>
              <label style={labelStyle()}>Their models</label>
              <Select
                value={policy}
                options={[
                  { value: 'choose', label: 'The assistant picks a model for each job' },
                  { value: 'main', label: 'The same model as the chat' },
                  { value: 'roles', label: 'The role seats I chose under Agents' },
                ]}
                onChange={(value) => save({ ...current, models: value as 'choose' | 'main' | 'roles' })}
                ariaLabel="Which models sub-agents use"
              />
            </div>
            {policy === 'choose' && profiles.length > 1 && (
              <div>
                <label style={labelStyle()}>Providers it may pick from</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
                  {profiles.map((profile) => (
                    <label key={profile.id} style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer', fontSize: fs(12) }}>
                      <input type="checkbox" checked={allowed.length === 0 || allowed.includes(profile.id)} onChange={(event) => toggleProfile(profile.id, event.target.checked)} />
                      {profile.label}
                    </label>
                  ))}
                </div>
                <span style={{ color: colors.muted, fontSize: fs(11) }}>The chat&apos;s own model and the role seats are always allowed.</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              <div>
                <label style={labelStyle()}>At once, at most</label>
                <Select
                  value={String(current.maxAtOnce ?? 4)}
                  options={[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: String(n) }))}
                  onChange={(value) => save({ ...current, maxAtOnce: Number(value) })}
                  ariaLabel="Sub-agents at once"
                />
              </div>
              <div>
                <label style={labelStyle()}>Steps each</label>
                <Select
                  value={String(current.maxSteps ?? 30)}
                  options={[10, 20, 30, 50, 75, 100].map((n) => ({ value: String(n), label: String(n) }))}
                  onChange={(value) => save({ ...current, maxSteps: Number(value) })}
                  ariaLabel="Steps each sub-agent may take"
                />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={current.canWrite !== false} onChange={(event) => save({ ...current, canWrite: event.target.checked })} />
              They may change files and run commands (each one asked)
            </label>
            {policy !== 'main' && (
              <div data-testid="subagent-choices">
                <label style={labelStyle()}>Models the assistant can give them now</label>
                {choices.length === 0 ? (
                  <span style={{ color: colors.muted, fontSize: fs(11) }}>None yet - add a provider, or assign roles under Agents.</span>
                ) : (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: fs(12) }}>
                    {choices.map((choice) => (
                      <li key={choice.id}>
                        {choice.label}
                        {choice.hint !== undefined && <span style={{ color: colors.muted }}> - {choice.hint}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
      </Panel>
    </div>
  )
}
