import { useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { disabledWhen } from '../disabledWhen.js'
import { colors, fs, labelStyle, primaryButtonStyle, secondaryButtonStyle } from '../theme.js'
import { Panel } from './Panel.js'

type Setup = Extract<HostToUiMessage, { type: 'openCodeSetup' }>
type Item = Setup['providers'][number]
type Kind = 'providers' | 'servers' | 'skills'

const KINDS: readonly [Kind, string][] = [
  ['providers', 'Providers'],
  ['servers', 'MCP servers'],
  ['skills', 'Skills'],
]

/** What the last `openCodeSetup` said, asked for once on mount. Shared by the settings panel and Fire Open Code's card. */
export function useOpenCodeSetup(transport: Transport): Setup | undefined {
  const [setup, setSetup] = useState<Setup | undefined>(undefined)
  useEffect(() => {
    const stop = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'openCodeSetup') setSetup(message)
    })
    transport.post({ type: 'requestOpenCodeSetup' } satisfies UiToHostMessage)
    return stop
  }, [transport])
  return setup
}

/**
 * Settings → Providers → Import from OpenCode (asked for: "can we also provide an option in fire code and light code to
 * import skill and tools and config from existing opencode?").
 *
 * OpenCode's own files are only read. Nothing here already is replaced: those rows say so and cannot be ticked. What
 * came with the project folder is listed and left unticked, because a repository wrote it.
 */
export function OpenCodeImport(props: { transport: Transport }): ReactElement | null {
  const { transport } = props
  const setup = useOpenCodeSetup(transport)
  /** Only what the person changed; everything else follows the default, so a refresh never unticks a choice. */
  const [choices, setChoices] = useState<Record<string, boolean>>({})
  const [audience, setAudience] = useState<'me' | 'team'>('me')
  const [working, setWorking] = useState(false)

  useEffect(() => setWorking(false), [setup])

  if (setup?.available !== true) return null

  const ticked = (kind: Kind, item: Item): boolean => item.state === 'new' && (choices[`${kind}:${item.id}`] ?? !item.fromProject)
  const chosen = (kind: Kind): string[] => setup[kind].filter((item) => ticked(kind, item)).map((item) => item.id)
  const fresh = KINDS.reduce((sum, [kind]) => sum + setup[kind].filter((item) => item.state === 'new').length, 0)
  const count = KINDS.reduce((sum, [kind]) => sum + chosen(kind).length, 0)

  const row = (kind: Kind, item: Item): ReactElement => (
    <label key={item.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: '4px 0', opacity: item.state === 'new' ? 1 : 0.75 }}>
      <input
        type="checkbox"
        checked={ticked(kind, item)}
        onChange={(event) => setChoices((all) => ({ ...all, [`${kind}:${item.id}`]: event.target.checked }))}
        {...disabledWhen([item.state !== 'new', item.note ?? 'Already here.'], [working, 'Importing now.'])}
      />
      <span style={{ minWidth: 0 }}>
        <span>{item.name}</span>
        {item.fromProject && <span style={{ color: colors.muted, fontSize: fs(10) }}> · from this project folder</span>}
        <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), overflowWrap: 'anywhere' }}>{item.detail}</span>
        {item.note !== undefined && <span style={{ display: 'block', fontSize: fs(11), color: item.state === 'clash' ? colors.error : colors.muted }}>{item.note}</span>}
      </span>
    </label>
  )

  return (
    <Panel id="providers.opencode" title="Import from OpenCode" summary={fresh > 0 ? `${String(fresh)} new` : 'Nothing new'} forceOpen={setup.result !== undefined}>
      <div style={{ color: colors.muted, fontSize: fs(11), marginBottom: 8 }}>
        Copies what you choose from the OpenCode on this computer. OpenCode&apos;s own files are never changed, and nothing
        already set up here is replaced. A key or token is stored with the others here, never in a settings file.
        {setup.inOpenCode && ' Your OpenCode already uses all of this in its own chats; importing makes it available to Fire Code too: the model picker, specialists and the Fire Code app.'}
      </div>
      {KINDS.map(([kind, title]) =>
        setup[kind].length === 0 ? null : (
          <div key={kind} style={{ marginBottom: 10 }}>
            <div style={labelStyle()}>{title}</div>
            {setup[kind].map((item) => row(kind, item))}
          </div>
        ),
      )}
      {chosen('skills').length > 0 && (
        <div style={{ marginBottom: 10 }}>
          <div style={labelStyle()}>Who gets the skills</div>
          <Select
            value={audience}
            ariaLabel="Who gets the skills"
            onChange={(value) => setAudience(value === 'team' ? 'team' : 'me')}
            options={[
              { value: 'me', label: 'Only me' },
              { value: 'team', label: 'The team, as a new skill would be' },
            ]}
          />
        </div>
      )}
      {KINDS.some(([kind]) => setup[kind].length > 0) && (
        <button
          type="button"
          style={primaryButtonStyle(count === 0 || working)}
          {...disabledWhen([working, 'Importing now.'], [count === 0, fresh === 0 ? 'Everything in OpenCode is already here.' : 'Tick what to import first.'])}
          onClick={() => {
            setWorking(true)
            transport.post({ type: 'importOpenCodeSetup', providers: chosen('providers'), servers: chosen('servers'), skills: chosen('skills'), audience } satisfies UiToHostMessage)
          }}
        >
          {working ? 'Importing…' : count > 0 ? `Import ${String(count)}` : 'Import'}
        </button>
      )}
      {setup.result !== undefined && (
        <div role="status" style={{ marginTop: 8, fontSize: fs(12), color: setup.result.ok ? colors.foreground : colors.error }}>
          {setup.result.lines.map((line) => (
            <div key={line}>{line}</div>
          ))}
        </div>
      )}
      {setup.tools.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={labelStyle()}>Custom tools</div>
          <div style={{ color: colors.muted, fontSize: fs(11), marginBottom: 6 }}>
            {setup.tools.map((tool) => tool.name).join(', ')}. These are TypeScript, and tools here are Python, so they
            cannot be copied as they are.
            {setup.inOpenCode ? ' OpenCode goes on using them in its chats.' : ' The assistant can write each one again in Python; you see the code before it is saved.'}
          </div>
          {!setup.inOpenCode && (
            <button type="button" style={secondaryButtonStyle()} onClick={() => transport.post({ type: 'convertOpenCodeTools', files: setup.tools.map((tool) => tool.file) } satisfies UiToHostMessage)}>
              Ask the assistant to write them in Python
            </button>
          )}
        </div>
      )}
      {setup.problems.map((problem) => (
        <div key={problem} style={{ marginTop: 8, fontSize: fs(11), color: colors.error, overflowWrap: 'anywhere' }}>
          {problem}
        </div>
      ))}
    </Panel>
  )
}
