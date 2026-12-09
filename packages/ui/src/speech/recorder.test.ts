import { describe, expect, it } from 'vitest'
import { encodeWav, resample, SPEECH_SAMPLE_RATE, toBase64 } from './recorder.js'

describe('recording as WAV', () => {
  it('resamples to 16 kHz', () => {
    const input = new Float32Array(48_000).fill(0.5)
    const out = resample(input, 48_000, SPEECH_SAMPLE_RATE)
    expect(out.length).toBe(16_000)
    expect(out[100]).toBeCloseTo(0.5)
    expect(resample(input, 16_000, 16_000)).toBe(input)
  })

  it('writes a 16-bit mono WAV header and clamps the samples', () => {
    const wav = encodeWav(Float32Array.from([0, 1, -1, 2, -2]), 16_000)
    const view = new DataView(wav.buffer)
    const ascii = (at: number, length: number): string => String.fromCharCode(...wav.subarray(at, at + length))
    expect(ascii(0, 4)).toBe('RIFF')
    expect(ascii(8, 4)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint16(34, true)).toBe(16)
    expect(view.getUint32(40, true)).toBe(10)
    expect(view.getInt16(46, true)).toBe(0x7fff)
    expect(view.getInt16(48, true)).toBe(-0x8000)
    expect(view.getInt16(50, true)).toBe(0x7fff)
  })

  it('encodes base64 the same as Node', () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256)
    expect(toBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'))
  })
})
