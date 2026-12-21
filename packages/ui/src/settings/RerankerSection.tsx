import { useCallback, useEffect, useState, type ReactElement } from 'react'

import type { HostToUiMessage, RerankerSettings, RerankerTestResult, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, monospaceFamily, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'
import { SeatShare } from './SeatShare.js'
import { SeatModelPicker } from './SeatModelPicker.js'

/**
 * Settings → Search → Reranker. Self-contained over the transport, like the Decision model panel.
 *
 * Asked for: a BGE reranker, served behind an OpenAI-compatible provider, used to find skills and tools, team skills
 * and code - and to work with the decision model when both are set up. With no profile chosen this is only the picker.
 */
export function RerankerSection(props: { transport: Transport; panelId?: string }): ReactElement {
  const { transport } = props
  const [settings, setSettings] = useState<RerankerSettings | undefined>(undefined)
  const [profiles, setProfiles] = useState<{ id: string; label: string }[]>([])
  const [error, setError] = useState<string | undefined>(undefined)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<RerankerTestResult | undefined>(undefined)
  const [endpoint, setEndpoint] = useState('')
  useEffect(() => setEndpoint(settings?.endpoint ?? ''), [settings?.endpoint])

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'reranker') {
        setSettings(message.settings)
        setProfiles(message.profiles)
        setError(message.error)
      } else if (message.type === 'rerankerTest') {
        setResult(message.result)
        setTesting(false)
      }
    })
    transport.post({ type: 'requestReranker' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  const save = (next: RerankerSettings): void => {
    setSettings(next)
    transport.post({ type: 'saveReranker', settings: next } satisfies UiToHostMessage)
  }

  const reread = useCallback(() => transport.post({ type: 'requestReranker' } satisfies UiToHostMessage), [transport])
  const current = settings ?? {}
  const chosen = current.profileId !== undefined && profiles.some((profile) => profile.id === current.profileId)
  const number = (id: string, value: number, min: number, max: number, step: number, apply: (v: number) => void): ReactElement => (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(event) => {
        const parsed = Number.parseFloat(event.target.value)
        if (Number.isFinite(parsed) && parsed >= min && parsed <= max) apply(parsed)
      }}
      style={{ ...textFieldStyle(), width: 70 }}
    />
  )

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id={props.panelId ?? 'search.reranker'} title="Reranker" summary={chosen ? (profiles.find((p) => p.id === current.profileId)?.label ?? '') : 'Not set up'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          A reranking model - such as BAAI&rsquo;s bge-reranker - set up under Providers as an OpenAI-compatible profile. It reads each thing a search
          found together with the question and puts the most relevant first, setting aside what does not fit. Without one, searches work as before.
        </p>
        <label style={labelStyle()}>Profile</label>
        <Select
          value={current.profileId ?? ''}
          options={[{ value: '', label: 'None' }, ...profiles.map((profile) => ({ value: profile.id, label: profile.label }))]}
          onChange={(value) => save(value === '' ? {} : { ...current, profileId: value, model: undefined })}
          ariaLabel="Reranker profile"
        />
        {chosen && <SeatModelPicker transport={transport} profileId={current.profileId} value={current.model} onChange={(model) => save({ ...current, model })} />}
        {profiles.length === 0 && (
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '6px 0 0' }}>
            Add the reranker under Providers first: OpenAI-compatible, its server&rsquo;s address as the base URL (e.g. ending in /v1 or not - both work), and its
            model name (e.g. bge-reranker-v2-m3).
          </p>
        )}
        {error !== undefined && <p style={{ color: colors.error, fontSize: fs(11), margin: '6px 0 0' }}>{error}</p>}
        {chosen && current.format !== undefined && (
          <p data-testid="reranker-format" style={{ fontSize: fs(11), margin: '6px 0 0' }}>
            Uses a request format the assistant set up{current.format.source !== undefined ? ` from ${current.format.source}` : ''} (sent to{' '}
            <code style={{ fontFamily: monospaceFamily }}>{current.format.path === '' ? 'the base URL' : current.format.path}</code>).{' '}
            <button type="button" style={secondaryButtonStyle()} title="Forget it and try the usual reranker APIs again." onClick={() => save({ ...current, format: undefined, clearFormat: true })}>
              Forget it
            </button>
          </p>
        )}
        {chosen && (
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '6px 0 0' }}>
            If Test reranker fails because your server expects a payload of its own, give the assistant its documentation and ask it to set the reranker up.
          </p>
        )}

        {chosen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <div>
              <label style={labelStyle()}>Address</label>
              <Select
                value={current.exactUrl === true ? 'exact' : endpoint.trim() !== '' || current.endpoint !== undefined ? 'path' : 'auto'}
                options={[
                  { value: 'auto', label: 'Find it - try the usual paths, then the base URL itself' },
                  { value: 'exact', label: 'The base URL itself - add nothing to it' },
                  { value: 'path', label: 'A path added to the base URL' },
                ]}
                onChange={(value) => {
                  if (value === 'exact') save({ ...current, exactUrl: true })
                  else if (value === 'auto') {
                    setEndpoint('')
                    save({ ...current, exactUrl: undefined, endpoint: undefined })
                  } else {
                    if (endpoint.trim() === '') setEndpoint('/rerank')
                    save({ ...current, exactUrl: undefined, endpoint: endpoint.trim() === '' ? '/rerank' : endpoint.trim() })
                  }
                }}
                ariaLabel="Reranker address"
              />
              {current.exactUrl === true && (
                <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 4 }}>
                  Requests go to the profile&rsquo;s base URL exactly as typed under Providers - for a gateway that gives the reranker its own full
                  address (for example one ending in <code style={{ fontFamily: monospaceFamily }}>/rerank</code>).
                </span>
              )}
            </div>
            <div style={{ display: current.exactUrl === true ? 'none' : 'block' }}>
              <label style={labelStyle()} htmlFor="reranker-endpoint">
                Endpoint
              </label>
              <input
                id="reranker-endpoint"
                value={endpoint}
                placeholder="Automatic: /v1/rerank, /rerank, /v1/score, /score, then the base URL itself"
                onChange={(event) => setEndpoint(event.target.value)}
                onBlur={() => {
                  const next = endpoint.trim()
                  if (next !== (current.endpoint ?? '')) save(next === '' ? { ...current, endpoint: undefined } : { ...current, endpoint: next })
                }}
                style={{ ...textFieldStyle(), width: '100%', boxSizing: 'border-box' }}
              />
              <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 4 }}>
                Added to the provider&rsquo;s base URL. vLLM, Infinity and TEI answer on <code style={{ fontFamily: monospaceFamily }}>/rerank</code> or{' '}
                <code style={{ fontFamily: monospaceFamily }}>/v1/rerank</code>; blank tries those, vLLM&rsquo;s <code style={{ fontFamily: monospaceFamily }}>/v1/score</code>{' '}
                and the base URL itself, and remembers the one that answered. A failed test lists every address it tried.
              </span>
            </div>
            <span style={{ fontWeight: 600, fontSize: fs(12) }}>Use it for</span>
            {(
              [
                ['docs', 'Finding tools and skills (search_docs) - with no vector index, it ranks every tool and skill itself'],
                ['teamSkills', 'Team skills search (search_team_skills)'],
                ['codebase', 'Codebase search (search_codebase)'],
                [
                  'picks',
                  "The right skill and tool for each request (the chat's Picks): with a decision model it narrows to the best ten and the decision model chooses; without one it suggests the best two that score at least the number below",
                ],
              ] as const
            ).map(([key, label]) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={current[key] !== false} onChange={(event) => save({ ...current, [key]: event.target.checked })} />
                {label}
              </label>
            ))}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }} htmlFor="reranker-min">
              Set aside results scoring under
              {number('reranker-min', current.minScore ?? 0.05, 0, 0.95, 0.05, (v) => save({ ...current, minScore: v }))}
            </label>
            {current.picks !== false && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }} htmlFor="reranker-pick">
                Suggest a skill or tool on its own when it scores at least
                {number('reranker-pick', current.pickScore ?? 0.5, 0.05, 0.99, 0.05, (v) => save({ ...current, pickScore: v }))}
              </label>
            )}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }} htmlFor="reranker-candidates">
              Give it the
              {number('reranker-candidates', current.candidates ?? 30, 5, 200, 5, (v) => save({ ...current, candidates: Math.round(v) }))}
              nearest results to reorder
            </label>
            <span style={{ color: colors.muted, fontSize: fs(11), marginTop: -6 }}>
              If it is slow or does not answer (5 seconds), a search keeps its own order and says so - nothing stops working.
            </span>
            <div>
              <button
                type="button"
                style={testing ? secondaryButtonStyle() : primaryButtonStyle(false)}
                {...disabledWhen([testing, 'Already asking the reranker.'], { enabledTitle: 'Rank four sample texts against one question and show the order.' })}
                onClick={() => {
                  setTesting(true)
                  setResult(undefined)
                  transport.post({ type: 'testReranker' } satisfies UiToHostMessage)
                }}
              >
                {testing ? 'Asking…' : 'Test reranker'}
              </button>
            </div>
            {result !== undefined && (
              <div data-testid="reranker-test" style={{ border: `1px solid ${colors.border}`, borderRadius: 6, padding: 8, fontSize: fs(12), display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontWeight: 600 }}>{result.query}</div>
                {result.ok ? (
                  <>
                    <div style={{ color: result.order[0]?.expectedFirst === true ? colors.accent : colors.error }}>
                      {result.order[0]?.expectedFirst === true ? 'Works' : 'Answered, but did not put the matching text first'} - {result.ms} ms
                      {result.endpoint !== undefined ? `, at ${result.endpoint}` : ''}
                    </div>
                    <ol style={{ margin: '2px 0 0', paddingLeft: 18 }}>
                      {result.order.map((entry, index) => (
                        <li key={index}>
                          <code style={{ fontFamily: monospaceFamily }}>{entry.score.toFixed(3)}</code> {entry.text}
                        </li>
                      ))}
                    </ol>
                  </>
                ) : (
                  <div style={{ color: colors.error }}>{result.error}</div>
                )}
              </div>
            )}
          </div>
        )}
        <div style={{ marginTop: 12 }}>
          <label style={labelStyle()}>Share these settings</label>
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 6px' }}>
            Export the reranker settings with the provider they use (never its key), or import a colleague's. On import you can
            keep the provider from the file or use one of yours; the model name stays the one exported.
          </p>
          <SeatShare transport={transport} section="reranker" onImported={reread} />
        </div>
      </Panel>
    </div>
  )
}
