import { useEffect, useRef, useState, type ReactElement } from 'react'

import { colors, fs } from '../theme.js'
import { hasMicrophone, MAX_RECORDING_SECONDS, startRecording, type Recording } from './recorder.js'

/**
 * The microphone button beside the attach button (asked for: speech to text, "available under prompt input box if a
 * speech understanding model is setup under agents"). Click to start, click again to stop; the speech model turns it into
 * text, which is put in the message box to read and send - never sent on its own. Shown only when a microphone is
 * connected; Esc cancels a recording.
 */
export function MicButton(props: {
  iconStyle: React.CSSProperties
  /** Sends the recording (16 kHz WAV, base64) and resolves with the words, or why there are none. */
  transcribe: (data: string) => Promise<{ text?: string; error?: string; tidied?: boolean }>
  /** Puts the words in the message box. */
  insert: (text: string) => void
}): ReactElement | null {
  const [present, setPresent] = useState(false)
  const [state, setState] = useState<'idle' | 'starting' | 'recording' | 'working'>('idle')
  const [level, setLevel] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const recording = useRef<Recording | undefined>(undefined)
  const startedAt = useRef(0)

  // A microphone connected or unplugged while the window is open shows or hides the button.
  useEffect(() => {
    let live = true
    const check = (): void => {
      void hasMicrophone().then((found) => {
        if (live) setPresent(found)
      })
    }
    check()
    navigator.mediaDevices?.addEventListener?.('devicechange', check)
    return () => {
      live = false
      navigator.mediaDevices?.removeEventListener?.('devicechange', check)
    }
  }, [])

  useEffect(() => {
    if (state !== 'recording') return
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - startedAt.current) / 1000)), 250)
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        recording.current?.cancel()
        recording.current = undefined
        setState('idle')
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearInterval(timer)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [state])

  useEffect(() => () => recording.current?.cancel(), [])

  const finish = async (): Promise<void> => {
    const current = recording.current
    recording.current = undefined
    if (current === undefined) return
    const { data, seconds: length } = current.stop()
    if (length < 0.5) {
      setState('idle')
      setProblem('That was too short to hear anything. Hold the button for longer.')
      return
    }
    setState('working')
    const answer = await props.transcribe(data)
    setState('idle')
    if (answer.text !== undefined && answer.text.trim().length > 0) {
      props.insert(answer.text.trim())
      setProblem(undefined)
    } else {
      setProblem(answer.error ?? 'Nothing was heard.')
    }
  }

  const start = async (): Promise<void> => {
    setProblem(undefined)
    setState('starting')
    try {
      recording.current = await startRecording({
        onLevel: setLevel,
        onLimit: () => void finish(),
      })
      startedAt.current = Date.now()
      setSeconds(0)
      setState('recording')
    } catch (error) {
      setState('idle')
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }

  if (!present) return null
  const recordingNow = state === 'recording'
  const title =
    state === 'working'
      ? 'Turning what you said into text…'
      : recordingNow
        ? `Listening (${String(seconds)}s of ${String(MAX_RECORDING_SECONDS / 60)} min). Click to stop; Esc to cancel.`
        : 'Speak your message: click, talk, click again. The text is put in the box for you to check before sending.'
  return (
    <span style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        aria-label={recordingNow ? 'Stop recording' : 'Speak your message'}
        aria-pressed={recordingNow}
        title={title}
        style={{
          ...props.iconStyle,
          ...(recordingNow ? { boxShadow: `inset 0 0 0 2px ${colors.error}`, color: colors.error } : {}),
          ...(state === 'working' || state === 'starting' ? { opacity: 0.6, cursor: 'progress' } : {}),
        }}
        onClick={() => {
          if (state === 'idle') void start()
          else if (recordingNow) void finish()
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="M3 7.5a5 5 0 0 0 10 0M8 12.5v2.5M5.5 15h5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        {recordingNow && (
          <span
            aria-hidden="true"
            style={{ position: 'absolute', left: 3, right: 3, bottom: 2, height: 2, background: colors.error, transform: `scaleX(${String(Math.max(0.05, level))})`, transformOrigin: 'left', transition: 'transform 60ms linear' }}
          />
        )}
      </button>
      {problem !== undefined && state === 'idle' && (
        <span
          role="status"
          onClick={() => setProblem(undefined)}
          style={{ position: 'absolute', bottom: 'calc(100% + 4px)', right: 0, width: 240, background: colors.background, border: `1px solid ${colors.border}`, borderRadius: 6, padding: 6, fontSize: fs(11), color: colors.error, zIndex: 20, cursor: 'pointer' }}
          title="Click to dismiss"
        >
          {problem}
        </span>
      )}
    </span>
  )
}
