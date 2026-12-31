/**
 * OpenCode 2.x read in 1.x shapes (v2.ts). The events and messages below are trimmed from a live OpenCode 2.5.1
 * session (`opencode serve`, one prompt with a tool call) - the shapes the conversions were written against.
 */
import { describe, expect, it } from 'vitest'
import { OpenCodeLink, type OpenCodeStep } from './link.js'
import { userTextOf } from './server.js'
import { openCodeMajor, V2EventMemo, v2EventToV1, v2MessagesToV1 } from './v2.js'
import type { HttpClient, HttpRequestOptions } from '../platform/http.js'

const sid = 'ses_da231b8a2ffevrgOXZ1SLW7m16'
const mid = 'msg_25dce47f9001rl9IIqZqewmp8L'
const events = [
  { type: 'session.created', data: { sessionID: sid, title: 'probe' } },
  { type: 'session.model.selected', data: { sessionID: sid, model: { id: 'big-pickle', providerID: 'opencode' } } },
  { type: 'session.execution.started', data: { sessionID: sid } },
  { type: 'session.step.started', data: { sessionID: sid, agent: 'build', model: { id: 'big-pickle', providerID: 'opencode', variant: 'default' }, assistantMessageID: mid } },
  { type: 'session.reasoning.delta', data: { sessionID: sid, assistantMessageID: mid, ordinal: 0, delta: 'The user wants' } },
  { type: 'session.text.ended', data: { sessionID: sid, assistantMessageID: mid, ordinal: 0, text: 'Adding one todo' } },
  { type: 'session.reasoning.ended', data: { sessionID: sid, assistantMessageID: mid, ordinal: 0, text: 'The user wants three words.' } },
  { type: 'session.tool.input.started', data: { sessionID: sid, assistantMessageID: mid, id: 'call_1', name: 'execute' } },
  { type: 'session.tool.called', data: { sessionID: sid, assistantMessageID: mid, id: 'call_1', input: { code: 'return 1' }, executed: false } },
  { type: 'session.tool.success', data: { sessionID: sid, assistantMessageID: mid, id: 'call_1', content: [{ type: 'text', text: '[]' }] } },
  { type: 'session.step.ended', created: 1796870134383, data: { sessionID: sid, assistantMessageID: mid, finish: 'tool-calls', tokens: { input: 7047, output: 59, reasoning: 183, cache: { read: 768, write: 0 } }, cost: 0 } },
  { type: 'session.execution.succeeded', data: { sessionID: sid } },
]

describe('OpenCode 2 in 1.x shapes', () => {
  it('reads the major version from what --version prints', () => {
    expect(openCodeMajor('opencode v2.5.1')).toBe(2)
    expect(openCodeMajor('1.19.6')).toBe(1)
    expect(openCodeMajor('1.14.19\n')).toBe(1)
    expect(openCodeMajor('')).toBe(1)
  })

  it('turns a live session’s events into the events the link follows', () => {
    const memo = new V2EventMemo()
    const out = events.flatMap((event) => v2EventToV1(event, memo))
    expect(out.map((e) => e.type)).toEqual([
      'session.created',
      'lightcode.session.model',
      'session.status',
      'message.part.updated',
      'message.part.updated',
      'message.part.updated',
      'message.updated',
      'session.status',
    ])
    const tool = out.find((e) => (e.properties['part'] as { type?: string } | undefined)?.type === 'tool')?.properties['part']
    // The name and input arrive in earlier events; the result names neither.
    expect(tool).toMatchObject({ tool: 'execute', callID: 'call_1', state: { status: 'completed', input: { code: 'return 1' }, output: '[]' } })
    const step = out.find((e) => e.type === 'message.updated')?.properties['info']
    expect(step).toMatchObject({ id: mid, role: 'assistant', providerID: 'opencode', modelID: 'big-pickle', tokens: { input: 7047, output: 59, reasoning: 183, cache: { read: 768, write: 0 } } })
  })

  it('drives the link: state, the finished step, tokens and idle', async () => {
    const memo = new V2EventMemo()
    const converted = events.flatMap((event) => v2EventToV1(event, memo))
    const steps: OpenCodeStep[] = []
    const usage: unknown[] = []
    const idle: string[] = []
    const link = new OpenCodeLink({} as HttpClient, { onStep: (s) => steps.push(s), onUsage: (u) => usage.push(u), onIdle: (s) => idle.push(s) })
    for (const event of converted) (link as unknown as { onEvent: (e: unknown) => void }).onEvent(event)
    expect(steps).toContainEqual({ kind: 'assistant', sessionId: sid, text: 'Adding one todo', reasoning: 'The user wants three words.' })
    expect(steps).toContainEqual({ kind: 'tool', sessionId: sid, callId: 'call_1', tool: 'execute', input: { code: 'return 1' }, output: '[]', failed: false })
    expect(usage).toEqual([{ sessionId: sid, model: 'big-pickle', providerID: 'opencode', inputTokens: 7815, outputTokens: 242, cachedTokens: 768 }])
    expect(idle).toEqual([sid])
  })

  it('reads messages oldest first, with synthetic ones marked and model switches left out', () => {
    const messages = v2MessagesToV1(
      [
        { id: 'm4', time: { created: 4 }, type: 'synthetic', payload: { text: 'Silent note' } },
        { id: 'm3', time: { created: 3 }, type: 'assistant', model: { id: 'big-pickle', providerID: 'opencode' }, content: [{ type: 'reasoning', text: 'think' }, { type: 'text', text: 'Done.' }, { type: 'tool', id: 'c1', name: 'read', state: { status: 'completed', input: { filePath: 'a.ts' }, content: [{ type: 'text', text: '1: x' }] } }] },
        { id: 'm2', time: { created: 2 }, type: 'user', text: 'Fix it' },
        { id: 'm1', time: { created: 1 }, type: 'model-switched', model: { id: 'big-pickle', providerID: 'opencode' } },
      ],
      sid,
    )
    expect(messages.map((m) => m.info.id)).toEqual(['m2', 'm3', 'm4'])
    expect(messages[1]?.parts).toEqual([
      { type: 'reasoning', text: 'think' },
      { type: 'text', text: 'Done.' },
      { type: 'tool', callID: 'c1', tool: 'read', state: { status: 'completed', input: { filePath: 'a.ts' }, output: '1: x' } },
    ])
    expect(messages[1]?.info.model).toEqual({ providerID: 'opencode', modelID: 'big-pickle' })
    // What the person typed - the synthetic note is not theirs.
    expect(userTextOf(messages)).toEqual(['Fix it'])
  })

  it('talks to a 2.x server with its password and folder, on /api', async () => {
    const calls: { url: string; options?: HttpRequestOptions }[] = []
    const http: HttpClient = {
      request(url, options) {
        calls.push({ url, ...(options !== undefined ? { options } : {}) })
        const route = new URL(url).pathname
        const body = route === '/api/session/active' ? { data: { ses_a: { type: 'running' } } } : route === '/api/session' ? { data: [{ id: 'ses_a', title: 'T', time: { updated: 2 } }] } : {}
        const text = JSON.stringify(body)
        return Promise.resolve({ status: 200, headers: {}, text: () => Promise.resolve(text), json: () => Promise.resolve(JSON.parse(text)), body: null })
      },
    }
    const { OpenCodeServer } = await import('./server.js')
    const server = new OpenCodeServer(http, 4000, { api: 2, password: 'pw', directory: 'D:\\code' })
    expect(await server.statuses()).toEqual({ ses_a: { type: 'busy' } })
    expect((await server.sessions()).map((s) => s.id)).toEqual(['ses_a'])
    await server.prompt('ses_a', 'note', { noReply: true })
    expect(await server.todos('ses_a')).toEqual([])
    const auth = (calls[0]?.options?.headers as Record<string, string>)['authorization']
    expect(auth).toBe(`Basic ${Buffer.from('opencode:pw').toString('base64')}`)
    expect(calls[0]?.url).toContain('location%5Bdirectory%5D=D%3A%5Ccode')
    const note = calls.find((c) => new URL(c.url).pathname === '/api/session/ses_a/synthetic')
    expect(JSON.parse(String(note?.options?.body))).toEqual({ text: 'note', resume: false })
    expect(server.controlsTui).toBe(false)
  })
})
