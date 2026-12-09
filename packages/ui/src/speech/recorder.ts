/**
 * Recording from the microphone for the speech-to-text button, as 16 kHz mono 16-bit WAV - the one format every speech
 * server reads (Whisper's endpoint, vLLM's audio models). Chromium's MediaRecorder gives WebM/Opus, which a server built
 * on soundfile cannot decode, so the samples are taken raw from Web Audio and written as WAV here.
 *
 * ScriptProcessorNode rather than an AudioWorklet: a worklet is a separate script module, which this page's policy
 * (`script-src 'self'`, no blob:) would have to be loosened for. Deprecated, still in every browser and WebView2.
 */

export const SPEECH_SAMPLE_RATE = 16_000
/** Five minutes, as the host accepts. */
export const MAX_RECORDING_SECONDS = 300

/** Linear resampling of one channel to `to` Hz. Good enough for speech, which carries little above 4 kHz. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return samples
  const length = Math.max(1, Math.floor((samples.length * to) / from))
  const out = new Float32Array(length)
  const step = from / to
  for (let i = 0; i < length; i++) {
    const position = i * step
    const left = Math.floor(position)
    const right = Math.min(left + 1, samples.length - 1)
    const fraction = position - left
    out[i] = (samples[left] ?? 0) * (1 - fraction) + (samples[right] ?? 0) * fraction
  }
  return out
}

/** 16-bit PCM WAV of one channel. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const buffer = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(buffer.buffer)
  const ascii = (offset: number, text: string): void => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + samples.length * 2, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  ascii(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0))
    view.setInt16(44 + i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true)
  }
  return buffer
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  return btoa(binary)
}

/** Whether a microphone is connected, as far as the page can tell. False where it cannot ask. */
export async function hasMicrophone(): Promise<boolean> {
  try {
    const devices = await navigator.mediaDevices?.enumerateDevices()
    return (devices ?? []).some((device) => device.kind === 'audioinput')
  } catch {
    return false
  }
}

export interface Recording {
  /** 0..1, for a level meter, about twenty times a second. */
  onLevel?: (level: number) => void
  /** Stops and returns the WAV, base64, and how long it ran. */
  stop: () => { data: string; seconds: number }
  /** Stops and throws the audio away. */
  cancel: () => void
}

/**
 * Starts recording. Rejects with a sentence when the microphone cannot be had (no device, permission refused, or a host
 * that does not allow it). Stops by itself at the five-minute limit (`onLimit`).
 */
export async function startRecording(options: { onLevel?: (level: number) => void; onLimit?: () => void } = {}): Promise<Recording> {
  if (navigator.mediaDevices?.getUserMedia === undefined) throw new Error('This window cannot use a microphone.')
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  } catch (error) {
    const name = (error as { name?: string }).name
    throw new Error(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'The microphone was not allowed. Allow it for this page, or check Windows Settings → Privacy → Microphone.'
        : name === 'NotFoundError'
          ? 'No microphone was found. Connect one and try again.'
          : `The microphone could not be opened: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    )
  }
  const context = new AudioContext()
  const source = context.createMediaStreamSource(stream)
  const processor = context.createScriptProcessor(4096, 1, 1)
  const chunks: Float32Array[] = []
  let total = 0
  let stopped = false
  const limit = MAX_RECORDING_SECONDS * context.sampleRate
  processor.onaudioprocess = (event) => {
    if (stopped) return
    const input = event.inputBuffer.getChannelData(0)
    chunks.push(new Float32Array(input))
    total += input.length
    let peak = 0
    for (let i = 0; i < input.length; i += 16) peak = Math.max(peak, Math.abs(input[i] ?? 0))
    options.onLevel?.(Math.min(1, peak * 1.6))
    if (total >= limit) options.onLimit?.()
  }
  source.connect(processor)
  // A processor only runs while connected to an output; nothing is heard, the buffer is left silent.
  processor.connect(context.destination)
  const release = (): void => {
    stopped = true
    processor.disconnect()
    source.disconnect()
    for (const track of stream.getTracks()) track.stop()
    void context.close()
  }
  return {
    stop: () => {
      release()
      const joined = new Float32Array(total)
      let offset = 0
      for (const chunk of chunks) {
        joined.set(chunk, offset)
        offset += chunk.length
      }
      const audio = resample(joined.subarray(0, Math.min(total, limit)), context.sampleRate, SPEECH_SAMPLE_RATE)
      return { data: toBase64(encodeWav(audio, SPEECH_SAMPLE_RATE)), seconds: audio.length / SPEECH_SAMPLE_RATE }
    },
    cancel: release,
  }
}
