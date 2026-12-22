import { useEffect, useState, type ReactElement } from 'react'
import { SeatShare } from './SeatShare.js'

import type { HostToUiMessage, Transport, UiToHostMessage, VisionModelSettings, VisionTestResult } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'
import { SeatModelPicker } from './SeatModelPicker.js'

/**
 * Settings → Agents → Vision model. Self-contained over the transport, like the decision model's section.
 *
 * Asked for: the chat model (GLM) programs better but sees no images; another model (Qwen) sees them. With one chosen
 * here, images the chat model cannot see are saved and read by this one through `look_at_image`, and the Anti
 * Hallucinator may check a reading against the picture.
 */
export function VisionModelSection(props: { transport: Transport }): ReactElement {
  const { transport } = props
  const [settings, setSettings] = useState<VisionModelSettings | undefined>(undefined)
  const [profiles, setProfiles] = useState<{ id: string; label: string }[]>([])
  const [chatSeesImages, setChatSeesImages] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<VisionTestResult | undefined>(undefined)

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'visionModel') {
        setSettings(message.settings)
        setProfiles(message.profiles)
        setChatSeesImages(message.chatSeesImages === true)
        setError(message.error)
      } else if (message.type === 'visionModelTest') {
        setResult(message.result)
        setTesting(false)
      }
    })
    transport.post({ type: 'requestVisionModel' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  const save = (next: VisionModelSettings): void => {
    setSettings(next)
    transport.post({ type: 'saveVisionModel', settings: next } satisfies UiToHostMessage)
  }

  const current = settings ?? {}
  const chosen = current.profileId !== undefined && profiles.some((profile) => profile.id === current.profileId)

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="agents.vision" title="Vision model" summary={chosen ? profiles.find((p) => p.id === current.profileId)?.label ?? '' : 'Not set up'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          A model that can see images, for a chat model that cannot. With one chosen, an image you attach (or a tool fetches) is saved,
          and the chat model asks this one about it with <code>look_at_image</code> - as many questions as it needs. Without one,
          everything works as before.
        </p>
        <label style={labelStyle()}>Profile</label>
        <Select
          value={current.profileId ?? ''}
          options={[{ value: '', label: 'None' }, ...profiles.map((profile) => ({ value: profile.id, label: profile.label }))]}
          onChange={(value) => save(value === '' ? {} : { ...current, profileId: value, model: undefined })}
          ariaLabel="Vision model profile"
        />
        {chosen && <SeatModelPicker transport={transport} profileId={current.profileId} value={current.model} onChange={(model) => save({ ...current, model })} />}
        {profiles.length === 0 && <p style={{ color: colors.muted, fontSize: fs(11), margin: '6px 0 0' }}>Add the vision model under Providers first.</p>}
        {error !== undefined && <p style={{ color: colors.error, fontSize: fs(11), margin: '6px 0 0' }}>{error}</p>}
        {chosen && chatSeesImages && (
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '6px 0 0' }}>
            The chat model in use reads images itself, so it is shown them directly; this model is used when you switch to one that cannot.
          </p>
        )}

        {chosen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={current.observerCheck !== false} onChange={(event) => save({ ...current, observerCheck: event.target.checked })} />
              Anti Hallucinator checks a reading against the picture, at most
              <input
                type="number"
                min={1}
                max={20}
                value={current.checksPerTurn ?? 3}
                onChange={(event) => {
                  const parsed = Number.parseInt(event.target.value, 10)
                  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 20) save({ ...current, checksPerTurn: parsed })
                }}
                style={{ ...textFieldStyle(), width: 60 }}
                aria-label="Checks per turn"
              />
              times a turn
            </label>
            <span style={{ color: colors.muted, fontSize: fs(11), marginTop: -6 }}>
              With the Anti Hallucinator on (Settings → Project). Only readings with text, numbers or codes the agent may act on are checked -
              by the Anti Hallucinator&rsquo;s own model when it sees images, else by this one. A wrong detail reaches the agent as a note at its next step.
            </span>
            <div>
              <button
                type="button"
                style={testing ? secondaryButtonStyle() : primaryButtonStyle(false)}
                {...disabledWhen([testing, 'Already asking the vision model.'], { enabledTitle: 'Show it a plain coloured square and ask what colour it is.' })}
                onClick={() => {
                  setTesting(true)
                  setResult(undefined)
                  transport.post({ type: 'testVisionModel' } satisfies UiToHostMessage)
                }}
              >
                {testing ? 'Asking…' : 'Test vision model'}
              </button>
            </div>
            {result !== undefined && (
              <div data-testid="vision-test" style={{ border: `1px solid ${colors.border}`, borderRadius: 6, padding: 8, fontSize: fs(12) }}>
                {result.ok ? (
                  <div style={{ color: result.sawIt === true ? colors.accent : colors.error }}>
                    {result.sawIt === true ? 'It saw the picture' : 'It answered, but not with the colour shown - it may not be receiving images'} ({result.ms} ms):{' '}
                    {result.answer}
                  </div>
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
            Export the vision model settings with the provider they use (never its key), or import a colleague's. On import you can
            keep the provider from the file or use one of yours; the model name stays the one exported.
          </p>
          <SeatShare transport={transport} section="visionModel" onImported={() => transport.post({ type: 'requestVisionModel' } satisfies UiToHostMessage)} />
        </div>
      </Panel>
    </div>
  )
}
