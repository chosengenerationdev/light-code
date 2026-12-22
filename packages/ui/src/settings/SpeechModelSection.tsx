import { useEffect, useState, type ReactElement } from 'react'
import { SeatShare } from './SeatShare.js'

import type { HostToUiMessage, SpeechModelSettings, SpeechTestResult, Transport, UiToHostMessage } from '@light-code/core/browser'

import { Select } from '../Select.js'
import { colors, labelStyle, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { disabledWhen } from '../disabledWhen.js'
import { Panel } from './Panel.js'
import { SeatModelPicker } from './SeatModelPicker.js'

/**
 * Settings → Agents → Speech model: speech to text for the microphone button under the message box (speech/speech.ts).
 * Self-contained over the transport, like the vision and decision model sections.
 */
export function SpeechModelSection(props: { transport: Transport }): ReactElement {
  const { transport } = props
  const [settings, setSettings] = useState<SpeechModelSettings | undefined>(undefined)
  const [profiles, setProfiles] = useState<{ id: string; label: string }[]>([])
  const [error, setError] = useState<string | undefined>(undefined)
  const [testing, setTesting] = useState(false)
  const [result, setResult] = useState<SpeechTestResult | undefined>(undefined)
  const [language, setLanguage] = useState('')
  useEffect(() => setLanguage(settings?.language ?? ''), [settings?.language])

  useEffect(() => {
    const unsubscribe = transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'speechModel') {
        setSettings(message.settings)
        setProfiles(message.profiles)
        setError(message.error)
      } else if (message.type === 'speechModelTest') {
        setResult(message.result)
        setTesting(false)
      }
    })
    transport.post({ type: 'requestSpeechModel' } satisfies UiToHostMessage)
    return unsubscribe
  }, [transport])

  const save = (next: SpeechModelSettings): void => {
    setSettings(next)
    transport.post({ type: 'saveSpeechModel', settings: next } satisfies UiToHostMessage)
  }

  const current = settings ?? {}
  const chosen = current.profileId !== undefined && profiles.some((profile) => profile.id === current.profileId)

  return (
    <div style={{ padding: '0 12px 12px' }}>
      <Panel id="agents.speech" title="Speech model" summary={chosen ? profiles.find((p) => p.id === current.profileId)?.label ?? '' : 'Not set up'}>
        <p style={{ color: colors.muted, fontSize: fs(12), margin: '0 0 8px' }}>
          A model that understands speech - Whisper, Gemma 4 E2B or E4B, or a Qwen Omni or Audio model - set up under Providers as
          OpenAI-compatible. With one chosen, a microphone button appears beside the attach button when a microphone is connected:
          click, speak, click again, and the words are put in the message box for you to check and send. Text-only models (such as
          Gemma 4 31B) cannot be used here.
        </p>
        <label style={labelStyle()}>Profile</label>
        <Select
          value={current.profileId ?? ''}
          options={[{ value: '', label: 'None' }, ...profiles.map((profile) => ({ value: profile.id, label: profile.label }))]}
          onChange={(value) => save(value === '' ? {} : { ...current, profileId: value, model: undefined })}
          ariaLabel="Speech model profile"
        />
        {chosen && <SeatModelPicker transport={transport} profileId={current.profileId} value={current.model} onChange={(model) => save({ ...current, model })} />}
        {profiles.length === 0 && <p style={{ color: colors.muted, fontSize: fs(11), margin: '6px 0 0' }}>Add the speech model under Providers (OpenAI-compatible) first.</p>}
        {error !== undefined && <p style={{ color: colors.error, fontSize: fs(11), margin: '6px 0 0' }}>{error}</p>}

        {chosen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 12 }}>
            <div>
              <label style={labelStyle()}>How it is asked</label>
              <Select
                value={current.endpoint ?? 'auto'}
                options={[
                  { value: 'auto', label: 'Automatic: /audio/transcriptions, then chat with the audio' },
                  { value: 'transcriptions', label: '/audio/transcriptions only (Whisper style)' },
                  { value: 'chat', label: 'Chat completions with the audio (Gemma E4B, Qwen Omni)' },
                ]}
                onChange={(value) => save({ ...current, endpoint: value as 'auto' | 'transcriptions' | 'chat' })}
                ariaLabel="How the speech model is asked"
              />
            </div>
            <div>
              <label style={labelStyle()} htmlFor="speech-language">
                Language (optional)
              </label>
              <input
                id="speech-language"
                value={language}
                placeholder="e.g. en - blank lets the model tell"
                onChange={(event) => setLanguage(event.target.value)}
                onBlur={() => {
                  const next = language.trim()
                  if (next !== (current.language ?? '')) save(next === '' ? { ...current, language: undefined } : { ...current, language: next })
                }}
                style={{ ...textFieldStyle(), width: 200 }}
              />
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={current.tidy === true} onChange={(event) => save({ ...current, tidy: event.target.checked })} />
              Tidy what I said into a clear request (by the chat model) before putting it in the box
            </label>
            <span style={{ color: colors.muted, fontSize: fs(11), marginTop: -6 }}>
              Off: the words as spoken. On: filler, repeats and corrections are cleaned up and it reads as a written request. Either way
              you see it before it is sent. The recording is sent to the speech model only, and kept nowhere.
            </span>
            <span style={{ color: colors.muted, fontSize: fs(11) }}>
              The button is in Fire Code and the browser version. VS Code does not let extension panels use the microphone; there,
              Windows voice typing (Win+H) works in the message box.
            </span>
            <div>
              <button
                type="button"
                style={testing ? secondaryButtonStyle() : primaryButtonStyle(false)}
                {...disabledWhen([testing, 'Already asking the speech model.'], { enabledTitle: 'Send a second of silence and check the speech model accepts audio.' })}
                onClick={() => {
                  setTesting(true)
                  setResult(undefined)
                  transport.post({ type: 'testSpeechModel' } satisfies UiToHostMessage)
                }}
              >
                {testing ? 'Asking…' : 'Test speech model'}
              </button>
            </div>
            {result !== undefined && (
              <div data-testid="speech-test" style={{ border: `1px solid ${colors.border}`, borderRadius: 6, padding: 8, fontSize: fs(12) }}>
                {result.ok ? (
                  <div style={{ color: colors.accent }}>
                    It accepts audio ({result.via === 'chat' ? 'chat completions with the audio' : '/audio/transcriptions'}, {result.ms} ms).
                    {result.text !== undefined && result.text.length > 0 ? ` It heard: "${result.text.slice(0, 120)}" (the test is silence).` : ' It heard silence, as expected.'}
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
            Export the speech model settings with the provider they use (never its key), or import a colleague's. On import you can
            keep the provider from the file or use one of yours; the model name stays the one exported.
          </p>
          <SeatShare transport={transport} section="speechModel" onImported={() => transport.post({ type: 'requestSpeechModel' } satisfies UiToHostMessage)} />
        </div>
      </Panel>
    </div>
  )
}
