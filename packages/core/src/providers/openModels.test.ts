import { describe, expect, it } from 'vitest'
import { modelGuidance } from '../agent/modelGuidance.js'
import type { HttpClient, HttpRequestOptions, HttpResponse } from '../platform/http.js'
import { NoAuthStrategy } from './auth/apiKey.js'
import { openModelFamily } from './families.js'
import { resolveModelCapabilities } from './models.js'
import { OpenAIProvider } from './openai.js'
import { recoverTextToolCalls } from './textToolCalls.js'
import { applyThinking, type ThinkingLevel } from './thinking.js'
import type { ChatMessage, ProviderProfile, StreamChunk, ToolDefinition } from './types.js'

/*
 * GLM, Kimi and Qwen, self-hosted behind vLLM or SGLang at the office - asked for: "optimize so that GLM 5.3, Kimi and
 * Qwen can make better use of it".
 */

const profile = (model: string, extra: Partial<ProviderProfile> = {}): ProviderProfile => ({
  id: 'p', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://llm.corp.example/v1', model, auth: { type: 'none' }, ...extra,
})

function sse(events: unknown[]): ReadableStream<Uint8Array> {
  const text = events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join('')
  return new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode(text)); c.close() } })
}

async function run(model: string, events: unknown[], messages: ChatMessage[], tools: ToolDefinition[], extra: Partial<ProviderProfile> = {}) {
  const bodies: Record<string, unknown>[] = []
  const http: HttpClient = {
    async request(_url: string, options?: HttpRequestOptions): Promise<HttpResponse> {
      bodies.push(JSON.parse(options?.body ?? '{}') as Record<string, unknown>)
      return { status: 200, headers: {}, text: async () => '', json: async <T>() => ({}) as T, body: sse(events) }
    },
  }
  const chunks: StreamChunk[] = []
  for await (const chunk of new OpenAIProvider(http, profile(model, extra), new NoAuthStrategy()).streamChat(messages, { tools })) chunks.push(chunk)
  return { chunks, body: bodies[0] as Record<string, unknown> }
}

const readFile: ToolDefinition = { name: 'read_file', description: 'Reads a file.', parameters: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'number' } } } }
const tools = [readFile]
const names = new Set(['read_file', 'search_files'])

describe('which family a model id is', () => {
  it('knows them by how the name starts, ignoring case, after any prefix', () => {
    expect(openModelFamily('glm-5.3')).toBe('GLM')
    expect(openModelFamily('GLM6')).toBe('GLM')
    expect(openModelFamily('zai-org/GLM-5.3-FP8')).toBe('GLM')
    expect(openModelFamily('Kimi-K3')).toBe('Kimi')
    expect(openModelFamily('moonshotai/kimi-k2.5')).toBe('Kimi')
    expect(openModelFamily('QWEN4-coder')).toBe('Qwen')
    expect(openModelFamily('local:qwen3.8-32b')).toBe('Qwen')
    expect(openModelFamily(' Qwen3.8 ')).toBe('Qwen')
  })

  it('reads a family’s name anywhere at a word boundary, in any case or spelling (asked for: fuzzy, not exact)', () => {
    expect(openModelFamily('gpt-4o')).toBeUndefined()
    expect(openModelFamily('deepseek-chat')).toBeUndefined()
    expect(openModelFamily('office-qwen')).toBe('Qwen')
    expect(openModelFamily('my-glm-proxy')).toBe('GLM')
    expect(openModelFamily('qwen3:32b')).toBe('Qwen')
    expect(openModelFamily('local:GLM_5_3')).toBe('GLM')
    // Inside another word is not a match; the first family named wins.
    expect(openModelFamily('aqwenix')).toBeUndefined()
    expect(openModelFamily('DeepSeek-R1-Distill-Qwen-32B')).toBeUndefined()
  })

  it('has their windows and image support in the capability table', () => {
    expect(resolveModelCapabilities('glm-5.3', undefined)).toMatchObject({ supportsVision: false, contextWindow: 202_752 })
    expect(resolveModelCapabilities('GLM-4.6V', undefined)).toMatchObject({ supportsVision: true })
    expect(resolveModelCapabilities('kimi-k2.5', undefined)).toMatchObject({ supportsVision: true, contextWindow: 262_144 })
    expect(resolveModelCapabilities('kimi-k2-thinking', undefined)).toMatchObject({ supportsVision: false })
    expect(resolveModelCapabilities('qwen3.8-32b', undefined)).toMatchObject({ supportsVision: true, contextWindow: 262_144 })
    expect(resolveModelCapabilities('qwen3-coder-30b', undefined)).toMatchObject({ supportsVision: false })
    // A deployment that differs says so on the profile.
    expect(resolveModelCapabilities('qwen3.8-32b', { supportsVision: false }).supportsVision).toBe(false)
  })
})

describe('guidance in the prompt', () => {
  it('names each family and what it slips on, and leaves other models alone', () => {
    for (const [model, family] of [['glm-5.3', 'GLM'], ['kimi-k2.5', 'Kimi'], ['qwen3.8', 'Qwen']] as const) {
      const text = modelGuidance(model) ?? ''
      expect(text).toContain(`(${family})`)
      expect(text).toContain('<tool_call>')
      expect(text).toContain('attempt_completion')
      expect(text).toContain('apply_diff')
    }
    expect(modelGuidance('gpt-4o')).toBeUndefined()
    expect(modelGuidance('gemini-3-pro')).toContain('(Gemini)')
  })
})

describe('tool calls written into the reply', () => {
  it('reads Qwen / Hermes, GLM and Kimi markup', () => {
    expect(recoverTextToolCalls('Reading it.\n<tool_call>\n{"name": "read_file", "arguments": {"path": "a.ts"}}\n</tool_call>', names)).toEqual([
      { name: 'read_file', arguments: '{"path":"a.ts"}' },
    ])
    expect(recoverTextToolCalls('<tool_call>{"name":"read_file","arguments":"{\\"path\\":\\"b.ts\\"}"}</tool_call>', names)).toEqual([
      { name: 'read_file', arguments: '{"path":"b.ts"}' },
    ])
    expect(
      recoverTextToolCalls('<tool_call>read_file\n<arg_key>path</arg_key>\n<arg_value>src/app.ts</arg_value>\n<arg_key>offset</arg_key>\n<arg_value>40</arg_value>\n</tool_call>', names),
    ).toEqual([{ name: 'read_file', arguments: '{"path":"src/app.ts","offset":40}' }])
    expect(
      recoverTextToolCalls('<|tool_calls_section_begin|><|tool_call_begin|>functions.search_files:0<|tool_call_argument_begin|>{"regex":"TODO"}<|tool_call_end|><|tool_calls_section_end|>', names),
    ).toEqual([{ name: 'search_files', arguments: '{"regex":"TODO"}' }])
  })

  it('sends a tool hidden behind the dispatcher (an MCP or Python tool) through call_tool', () => {
    const offered = new Set(['read_file', 'call_tool'])
    expect(recoverTextToolCalls('<tool_call>{"name": "py__price_trade", "arguments": {"trade": "T-1"}}</tool_call>', offered)).toEqual([
      { name: 'call_tool', arguments: '{"name":"py__price_trade","arguments":{"trade":"T-1"}}' },
    ])
    expect(recoverTextToolCalls('<tool_call>jira__search\n<arg_key>jql</arg_key>\n<arg_value>project = PAY</arg_value>\n</tool_call>', offered)).toEqual([
      { name: 'call_tool', arguments: '{"name":"jira__search","arguments":{"jql":"project = PAY"}}' },
    ])
    // Not a tool name.
    expect(recoverTextToolCalls('<tool_call>{"name": "rm -rf /", "arguments": {}}</tool_call>', offered)).toEqual([])
  })

  it('never runs a name that was not offered, or text that is not a call', () => {
    expect(recoverTextToolCalls('<tool_call>{"name": "delete_everything", "arguments": {}}</tool_call>', names)).toEqual([])
    expect(recoverTextToolCalls('Use a <tool_call> tag like this.', names)).toEqual([])
    expect(recoverTextToolCalls('<tool_call>{"name": "read_file", "arguments": {"path": "a"}}</tool_call>', new Set())).toEqual([])
  })

  it('turns them into calls when the server parsed none', async () => {
    const { chunks } = await run('glm-5.3', [
      { choices: [{ delta: { content: 'Let me read it.\n<tool_call>read_file\n<arg_key>path</arg_key>\n<arg_value>a.ts</arg_value>\n</tool_call>' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      '[DONE]',
    ], [{ role: 'user', content: 'go' }], tools)
    const calls = chunks.filter((chunk) => chunk.type === 'toolCall')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.type === 'toolCall' && calls[0].toolCall).toMatchObject({ name: 'read_file', arguments: '{"path":"a.ts"}' })
    expect(chunks.at(-1)?.type).toBe('done')
  })

  it('adds nothing when the server parsed the call, or no tools were offered', async () => {
    const parsed = await run('qwen3.8', [
      { choices: [{ delta: { content: '<tool_call>{"name":"read_file","arguments":{"path":"x"}}</tool_call>' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'q1', function: { name: 'read_file', arguments: '{"path":"a"}' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      '[DONE]',
    ], [{ role: 'user', content: 'go' }], tools)
    expect(parsed.chunks.filter((chunk) => chunk.type === 'toolCall')).toHaveLength(1)
    const none = await run('qwen3.8', [{ choices: [{ delta: { content: '<tool_call>{"name":"read_file","arguments":{}}</tool_call>' } }] }, '[DONE]'], [{ role: 'user', content: 'go' }], [])
    expect(none.chunks.some((chunk) => chunk.type === 'toolCall')).toBe(false)
  })
})

describe('thinking', () => {
  const body = (model: string, level: ThinkingLevel, style?: 'effort' | 'qwen'): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    applyThinking(out, 'openai', { level, ...(style !== undefined ? { style } : {}) }, undefined, model)
    return out
  }
  it('uses each family\'s own switch when no style is chosen', () => {
    // GLM to 5.1: the switch. 5.2: the switch and reasoning_effort. 5.3 and later always think: reasoning_effort only.
    expect(body('glm-5.1', 'high')).toEqual({ chat_template_kwargs: { enable_thinking: true } })
    expect(body('glm-5.1', 'off')).toEqual({ chat_template_kwargs: { enable_thinking: false } })
    expect(body('glm-5.2', 'max')).toEqual({ chat_template_kwargs: { enable_thinking: true }, reasoning_effort: 'max' })
    expect(body('glm-5.2', 'off')).toEqual({ chat_template_kwargs: { enable_thinking: false } })
    expect(body('glm-5.3', 'high')).toEqual({ reasoning_effort: 'high' })
    // A level GLM 5.3 does not take (Z.ai refuses it) is sent as its nearest: Medium becomes High, Off becomes Low.
    expect(body('glm-5.3', 'medium')).toEqual({ reasoning_effort: 'high' })
    expect(body('glm-5.3', 'off')).toEqual({ reasoning_effort: 'low' })
    // Qwen: the switch, and a thinking budget below High; the Thinking builds always think, so only the budget.
    expect(body('qwen3.8', 'high')).toEqual({ chat_template_kwargs: { enable_thinking: true } })
    expect(body('qwen3.8', 'low')).toEqual({ chat_template_kwargs: { enable_thinking: true }, thinking_token_budget: 2048 })
    expect(body('qwen3-30b-a3b-thinking-2507', 'medium')).toEqual({ thinking_token_budget: 8192 })
    // Kimi K2.x: both spellings of the switch (vLLM's template and parser read different ones); K3: the effort only.
    expect(body('kimi-k2.5', 'off')).toEqual({ chat_template_kwargs: { thinking: false, enable_thinking: false } })
    expect(body('kimi-k3', 'max')).toEqual({ reasoning_effort: 'max' })
    expect(body('Kimi-K3.1-Pro', 'off')).toEqual({ reasoning_effort: 'low' })
    expect(body('kimi-k2-thinking', 'high')).toEqual({})
    // A GLM or Kimi with no version (glm-latest): the switch and the effort, either generation's way.
    expect(body('glm-latest', 'max')).toEqual({ chat_template_kwargs: { enable_thinking: true }, reasoning_effort: 'max' })
    expect(body('glm-latest', 'off')).toEqual({ chat_template_kwargs: { enable_thinking: false } })
    expect(body('kimi-latest', 'low')).toEqual({ chat_template_kwargs: { thinking: true, enable_thinking: true }, reasoning_effort: 'low' })
    // Read loosely: a gateway's spelling is still its family.
    expect(body('office/GLM_5_3', 'max')).toEqual({ reasoning_effort: 'max' })
    expect(body('gpt-5', 'high')).toEqual({ reasoning_effort: 'high' })
    // Gemini through an OpenAI-compatible gateway: Google maps reasoning_effort to its levels; none switches 2.5 off.
    expect(body('gemini-4-neon', 'xhigh')).toEqual({ reasoning_effort: 'xhigh' })
    expect(body('gemini-3-flash-preview', 'minimal')).toEqual({ reasoning_effort: 'minimal' })
    expect(body('gemini-2.5-flash', 'off')).toEqual({ reasoning_effort: 'none' })
    expect(body('gemini-3-pro-preview', 'medium')).toEqual({ reasoning_effort: 'high' })
    // A model nothing here knows: On or Off, both spellings.
    expect(body('office-coder', 'high')).toEqual({ chat_template_kwargs: { enable_thinking: true }, reasoning_effort: 'high' })
    expect(body('office-coder', 'off')).toEqual({ chat_template_kwargs: { enable_thinking: false } })
    // A chosen style still wins.
    expect(body('glm-5.3', 'high', 'effort')).toEqual({ reasoning_effort: 'high' })
  })
})

describe('reasoning sent back within a turn', () => {
  const history: ChatMessage[] = [
    { role: 'user', content: 'earlier' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'a', name: 'read_file', arguments: '{}' }], reasoning: 'old turn thoughts' },
    { role: 'tool', toolCallId: 'a', content: 'x' },
    { role: 'user', content: 'now' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'b', name: 'read_file', arguments: '{}' }], reasoning: 'this turn thoughts' },
    { role: 'tool', toolCallId: 'b', content: 'y' },
  ]
  const assistants = (body: Record<string, unknown>): Record<string, unknown>[] => (body.messages as Record<string, unknown>[]).filter((m) => m.role === 'assistant')

  const thinkingOn = { thinking: { level: 'high' as const } }

  it('goes to GLM and Kimi for this turn only, with Thinking on', async () => {
    for (const model of ['glm-5.3', 'kimi-k2.5']) {
      const { body } = await run(model, ['[DONE]'], history, tools, thinkingOn)
      expect(assistants(body)[0]?.reasoning_content).toBeUndefined()
      expect(assistants(body)[1]?.reasoning_content).toBe('this turn thoughts')
    }
  })

  it('is not sent to Qwen or any other model, nor with Thinking off or unset', async () => {
    for (const [model, extra] of [['qwen3.8', thinkingOn], ['gpt-4o', thinkingOn], ['glm-5.3', { thinking: { level: 'off' as const } }], ['glm-5.3', {}]] as const) {
      const { body } = await run(model, ['[DONE]'], history, tools, extra)
      expect(assistants(body).some((m) => 'reasoning_content' in m)).toBe(false)
    }
  })

  /*
   * The HTTP 400 GLM gave must not come back now the slider shows for any GLM spelling (VS Code 0.246.0): with Thinking at
   * Model default nothing extra is sent - no reasoning_content, no chat_template_kwargs - however the name is spelled.
   */
  it('sends nothing extra with Thinking at Model default, for every spelling the slider now recognises', async () => {
    for (const model of ['GLM_5.3', 'glm 5.3', 'glm-latest', 'zai-org/GLM-5', 'gemma-4-31b-it', 'kimi-k2.5', 'qwen-3.8']) {
      const { body } = await run(model, ['[DONE]'], history, tools, {})
      expect([model, assistants(body).some((m) => 'reasoning_content' in m)]).toEqual([model, false])
      expect([model, body.chat_template_kwargs]).toEqual([model, undefined])
      expect([model, body.reasoning_effort]).toEqual([model, undefined])
    }
  })
})

/*
 * Reported: GLM answered HTTP 400 while Qwen worked. A server or gateway may refuse the fields added for GLM and Kimi;
 * the request is asked again without them, and the server remembered.
 */
describe('a server that refuses what was added for GLM', () => {
  async function scripted(baseUrl: string, model: string, statuses: number[], messages: ChatMessage[], extra: Partial<ProviderProfile>) {
    const bodies: Record<string, unknown>[] = []
    const http: HttpClient = {
      async request(_url: string, options?: HttpRequestOptions): Promise<HttpResponse> {
        bodies.push(JSON.parse(options?.body ?? '{}') as Record<string, unknown>)
        const status = statuses[bodies.length - 1] ?? 200
        return {
          status,
          headers: {},
          text: async () => (status === 200 ? '' : '{"error":"Bad Request"}'),
          json: async <T>() => ({}) as T,
          body: sse([{ choices: [{ delta: { content: 'ok' } }] }, '[DONE]']),
        }
      },
    }
    const chunks: StreamChunk[] = []
    for await (const chunk of new OpenAIProvider(http, profile(model, { baseUrl, ...extra }), new NoAuthStrategy()).streamChat(messages, { tools })) chunks.push(chunk)
    return { chunks, bodies }
  }
  const history: ChatMessage[] = [
    { role: 'user', content: 'now' },
    { role: 'assistant', content: '', toolCalls: [{ id: 'b', name: 'read_file', arguments: '{}' }], reasoning: 'thoughts' },
    { role: 'tool', toolCallId: 'b', content: 'y' },
  ]
  const sentReasoning = (body: Record<string, unknown> | undefined): boolean => (body?.messages as Record<string, unknown>[]).some((m) => 'reasoning_content' in m)

  it('asks again without the reasoning, and never sends it to that server again', async () => {
    const first = await scripted('https://glm-a.example/v1', 'glm-5.3', [400, 200], history, { thinking: { level: 'high', style: 'effort' } })
    expect(first.bodies).toHaveLength(2)
    expect(sentReasoning(first.bodies[0])).toBe(true)
    expect(sentReasoning(first.bodies[1])).toBe(false)
    expect(first.chunks.some((c) => c.type === 'error')).toBe(false)
    const second = await scripted('https://glm-a.example/v1', 'glm-5.3', [200], history, { thinking: { level: 'high', style: 'effort' } })
    expect(second.bodies).toHaveLength(1)
    expect(sentReasoning(second.bodies[0])).toBe(false)
  })

  it('then drops the thinking switch it chose, if that is refused too', async () => {
    const result = await scripted('https://glm-b.example/v1', 'glm-5.1', [400, 400, 200], history, { thinking: { level: 'high' } })
    expect(result.bodies).toHaveLength(3)
    expect(result.bodies[1]?.chat_template_kwargs).toEqual({ enable_thinking: true })
    expect(result.bodies[2]?.chat_template_kwargs).toBeUndefined()
    expect(result.chunks.some((c) => c.type === 'error')).toBe(false)
  })

  it('still reports a 400 that is not about them', async () => {
    const result = await scripted('https://glm-c.example/v1', 'glm-5.3', [400], [{ role: 'user', content: 'hi' }], {})
    expect(result.bodies).toHaveLength(1)
    expect(result.chunks.find((c) => c.type === 'error')).toBeDefined()
  })
})

/*
 * The levels the Thinking slider now offers per family (VS Code 0.247.0): a server that does not know one - an older vLLM
 * accepts only low, medium and high for reasoning_effort, and may not know Qwen's thinking_token_budget - names the
 * field in its refusal; the request is asked again without it, and the server and model remembered.
 */
describe('a server that refuses a thinking level it does not know', () => {
  async function refusing(baseUrl: string, model: string, level: ThinkingLevel, refusal: string) {
    const bodies: Record<string, unknown>[] = []
    const http: HttpClient = {
      async request(_url: string, options?: HttpRequestOptions): Promise<HttpResponse> {
        const sent = JSON.parse(options?.body ?? '{}') as Record<string, unknown>
        bodies.push(sent)
        const refused = refusal.split('|').some((field) => field in sent)
        return {
          status: refused ? 400 : 200,
          headers: {},
          text: async () => (refused ? `{"detail":[{"loc":["body","${refusal.split('|')[0] ?? ''}"],"msg":"Input should be 'low', 'medium' or 'high'"}]}` : ''),
          json: async <T>() => ({}) as T,
          body: sse([{ choices: [{ delta: { content: 'ok' } }] }, '[DONE]']),
        }
      },
    }
    const chunks: StreamChunk[] = []
    for await (const chunk of new OpenAIProvider(http, profile(model, { baseUrl, thinking: { level } }), new NoAuthStrategy()).streamChat([{ role: 'user', content: 'hi' }], {})) chunks.push(chunk)
    return { bodies, chunks }
  }

  it('drops reasoning_effort "max" for an older vLLM, keeps thinking on, and does not send it again', async () => {
    const first = await refusing('https://old-vllm.example/v1', 'glm-5.2', 'max', 'reasoning_effort')
    expect(first.bodies).toHaveLength(2)
    expect(first.bodies[0]?.reasoning_effort).toBe('max')
    expect(first.bodies[1]?.reasoning_effort).toBeUndefined()
    expect(first.bodies[1]?.chat_template_kwargs).toEqual({ enable_thinking: true })
    expect(first.chunks.some((c) => c.type === 'error')).toBe(false)
    const again = await refusing('https://old-vllm.example/v1', 'glm-5.2', 'max', 'reasoning_effort')
    expect(again.bodies).toHaveLength(1)
    expect(again.bodies[0]?.reasoning_effort).toBeUndefined()
  })

  it('drops Qwen\u2019s thinking budget for a server that does not know it', async () => {
    const result = await refusing('https://no-budget.example/v1', 'qwen3.6-35b-a3b', 'low', 'thinking_token_budget')
    expect(result.bodies).toHaveLength(2)
    expect(result.bodies[0]?.thinking_token_budget).toBe(2048)
    expect(result.bodies[1]?.thinking_token_budget).toBeUndefined()
    expect(result.bodies[1]?.chat_template_kwargs).toEqual({ enable_thinking: true })
    expect(result.chunks.some((c) => c.type === 'error')).toBe(false)
  })
})

describe('Gemini\u2019s own API', () => {
  it('names the level for Gemini 3 and later, and gives 2.5 a budget', () => {
    const native = (model: string, level: ThinkingLevel): Record<string, unknown> => {
      const out: Record<string, unknown> = {}
      applyThinking(out, 'gemini', { level }, undefined, model)
      return out
    }
    expect(native('gemini-3-flash-preview', 'minimal')).toEqual({ thinkingConfig: { thinkingLevel: 'minimal' } })
    expect(native('gemini-4-neon', 'xhigh')).toEqual({ thinkingConfig: { thinkingLevel: 'xhigh' } })
    // Gemini 3 Pro has Low and High only: Medium is sent as High.
    expect(native('gemini-3-pro-preview', 'medium')).toEqual({ thinkingConfig: { thinkingLevel: 'high' } })
    expect(native('gemini-2.5-flash', 'off')).toEqual({ thinkingConfig: { thinkingBudget: 0 } })
    expect(native('gemini-2.5-pro', 'medium')).toEqual({ thinkingConfig: { thinkingBudget: 8192 } })
  })
})
