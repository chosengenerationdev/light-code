import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { colors, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'
import { Select } from '../Select.js'

type MemoryMessage = Extract<HostToUiMessage, { type: 'codebaseMemory' }>

/**
 * Settings -> Project -> Memory: the codebase's remembered guidance (`memory/store.ts`), self-contained over the
 * transport. Asked for: a memory of the user's short corrections and important guidance, kept by the Anti Hallucinator
 * and used to redirect the agent later. Every entry can be read, edited and removed here, and the user can add their own.
 */
export function MemorySection(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const [state, setState] = useState<MemoryMessage | undefined>(undefined)
  const [adding, setAdding] = useState('')
  const [editing, setEditing] = useState<{ id: string; text: string } | undefined>(undefined)
  const [addScope, setAddScope] = useState<'codebase' | 'everywhere'>('codebase')

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'codebaseMemory') setState(message)
    })
    transport.post({ type: 'requestCodebaseMemory' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  if (state === undefined || !state.available) return null
  const post = (message: UiToHostMessage): void => transport.post(message)
  const when = (at: number): string => new Date(at).toLocaleDateString()
  const hasCodebase = state.hasCodebase !== false
  const scopeOf = (entry: MemoryMessage['entries'][number]): 'codebase' | 'everywhere' => entry.scope ?? 'codebase'
  const scope = hasCodebase ? addScope : 'everywhere'
  const groups = (['codebase', 'everywhere'] as const)
    .map((key) => ({ key, entries: state.entries.filter((entry) => scopeOf(entry) === key) }))
    .filter((group) => group.entries.length > 0)
  const author = (by: MemoryMessage['entries'][number]['by']): string => (by === 'you' ? 'Added by you' : by === 'agent' ? 'Learned by the agent' : 'Kept by the Anti Hallucinator')
  const search = state.search

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="project.memory" title="Memory" summary={`${String(state.entries.length)} remembered${state.enabled ? '' : ' (off)'}`}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          What the agent keeps in mind between chats: your corrections, preferences and key information. The agent learns them itself as you
          work (each shows in the chat with Undo), the Anti Hallucinator adds what you correct, and you can add your own. Some are for this
          codebase, some apply everywhere. The agent is reminded of the ones that bear on a request, a step or a search as it works. Kept on this
          computer, outside the repository.
        </p>
        {search !== undefined && (
          <div data-testid="memory-search" style={{ fontSize: fs(11), color: colors.muted, margin: '0 0 8px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: fs(12), color: colors.foreground }}>
              <input type="checkbox" checked={search.on} onChange={(event) => post({ type: 'setLearningSearch', value: event.target.checked })} />
              Search them by meaning (embedded into OpenSearch, else the local Qdrant)
            </label>
            {search.on &&
              (search.needsEmbedder === true
                ? 'Set an embedding model under Settings -> Search first; until then they are searched by words.'
                : search.problem !== undefined
                  ? `Searched by words for now: ${search.problem}`
                  : search.label !== undefined
                    ? `Indexed in ${search.label}.`
                    : 'Indexed at the next request.')}
          </div>
        )}
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontSize: fs(12), marginBottom: 8 }}>
          <input type="checkbox" checked={state.enabled} onChange={(event) => post({ type: 'setCodebaseMemoryEnabled', value: event.target.checked })} />
          Use the memory: give it to the agent, and let the Anti Hallucinator add to it
        </label>
        {state.enabled && !state.guardOn && (
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
            The Anti Hallucinator is off (above), so nothing is added by itself - what is here, and what you add, is still given to the agent.
          </p>
        )}
        {state.entries.length === 0 ? (
          <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>Nothing remembered yet.</p>
        ) : (
          <div data-testid="memory-list" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
            {groups.map((group) => (
              <div key={group.key} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: fs(11), fontWeight: 600, color: colors.muted }}>{group.key === 'codebase' ? 'This codebase' : 'Everywhere'}</div>
            {group.entries.map((entry) => (
              <div key={entry.id} style={{ border: `1px solid ${colors.border}`, borderRadius: 4, padding: 6, fontSize: fs(12) }}>
                {editing?.id === entry.id ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input value={editing.text} onChange={(event) => setEditing({ id: entry.id, text: event.target.value })} style={{ ...textFieldStyle(), flex: 1 }} />
                    <button
                      type="button"
                      style={primaryButtonStyle(editing.text.trim().length === 0)}
                      {...disabledWhen([editing.text.trim().length === 0, 'Type the guidance first.'])}
                      onClick={() => {
                        post({ type: 'editCodebaseMemory', id: entry.id, text: editing.text, scope: scopeOf(entry) })
                        setEditing(undefined)
                      }}
                    >
                      Save
                    </button>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => setEditing(undefined)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                    <span style={{ flex: 1 }}>{entry.text}</span>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => setEditing({ id: entry.id, text: entry.text })}>
                      Edit
                    </button>
                    <button type="button" style={secondaryButtonStyle()} onClick={() => post({ type: 'deleteCodebaseMemory', id: entry.id, scope: scopeOf(entry) })}>
                      Remove
                    </button>
                  </div>
                )}
                <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 4 }}>
                  {author(entry.by)} on {when(entry.at)}
                  {entry.uses > 0 ? ` · redirected the agent ${String(entry.uses)} time${entry.uses === 1 ? '' : 's'}` : ''}
                  {entry.from !== undefined ? ` · from: "${entry.from.length > 120 ? `${entry.from.slice(0, 120)}…` : entry.from}"` : ''}
                </div>
              </div>
            ))}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', gap: 6 }}>
          {hasCodebase && (
            <Select
              ariaLabel="Where it applies"
              compact
              value={addScope}
              options={[
                { value: 'codebase', label: 'This codebase' },
                { value: 'everywhere', label: 'Everywhere' },
              ]}
              onChange={(value) => setAddScope(value === 'everywhere' ? 'everywhere' : 'codebase')}
            />
          )}
          <input
            value={adding}
            placeholder="Add guidance, e.g. Always run the tests with -x before saying they pass"
            onChange={(event) => setAdding(event.target.value)}
            style={{ ...textFieldStyle(), flex: 1 }}
          />
          <button
            type="button"
            style={primaryButtonStyle(adding.trim().length < 4)}
            {...disabledWhen([adding.trim().length < 4, 'Type the guidance first.'])}
            onClick={() => {
              post({ type: 'addCodebaseMemory', text: adding.trim(), scope })
              setAdding('')
            }}
          >
            Remember
          </button>
        </div>
      </Panel>
    </div>
  )
}
