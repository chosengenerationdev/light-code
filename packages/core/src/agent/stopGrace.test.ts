import { describe, expect, it } from 'vitest'
import { untilStopped } from './loop.js'
import type { Tool, ToolResult } from '../tools/types.js'

const tool = { name: 'slow_tool' } as Tool

describe('Stop always stops the turn', () => {
  it('waits for a tool that stops when asked', async () => {
    const controller = new AbortController()
    const running = new Promise<ToolResult>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve({ content: 'stopped cleanly', isError: true }))
    })
    const result = untilStopped(tool, running, controller.signal, 50)
    controller.abort()
    expect((await result).content).toBe('stopped cleanly')
  })

  it('stops waiting for a tool that ignores Stop, and says so', async () => {
    const controller = new AbortController()
    const never = new Promise<ToolResult>(() => undefined)
    const result = untilStopped(tool, never, controller.signal, 20)
    controller.abort()
    const answer = await result
    expect(answer.isError).toBe(true)
    expect(answer.content).toContain('"slow_tool" did not stop when asked')
  })

  it('leaves a tool alone while nobody presses Stop', async () => {
    const controller = new AbortController()
    const result = await untilStopped(tool, Promise.resolve({ content: 'done' }), controller.signal, 20)
    expect(result.content).toBe('done')
  })
})
