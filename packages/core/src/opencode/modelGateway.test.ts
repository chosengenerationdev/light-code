import { describe, expect, it } from 'vitest'

import type { HttpClient, HttpRequestOptions } from '../platform/http.js'
import type { HostLanguageModels, HostModelRequest } from '../providers/hostModels.js'
import type { AuthStrategy, ProviderProfile, StreamChunk } from '../providers/types.js'
import { buildOpenCodeLayer, toOpenCodeProviders } from './config.js'
import { answerModelRequest, modelGatewayTarget, needsHost, titleAskedFor, upstreamUrl, type ModelGatewayAnswer, type ModelGatewayRequest } from './modelGateway.js'

const base = (overrides: Partial<ProviderProfile>): ProviderProfile =>
  ({ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://gw.example/v1', model: 'qwen3-32b', auth: { type: 'none' }, ...overrides }) as ProviderProfile
const webChat = base({ id: 'web-chat', label: 'Web chat', wireFormat: 'vscode-lm', baseUrl: 'vscode://web-chat', model: 'web-chat' })
const mtls: ProviderProfile['auth'] = { type: 'apigeeMtls', certs: {}, apigee: {} }

async function read(answer: ModelGatewayAnswer): Promise<string> {
  let text = ''
  for await (const part of answer.body) text += typeof part === 'string' ? part : Buffer.from(part).toString('utf8')
  return text
}
const events = (text: string): Record<string, never>[] =>
  text.split('\n\n').filter((line) => line.startsWith('data: {')).map((line) => JSON.parse(line.slice(6)) as Record<string, never>)

const request = (overrides: Partial<ModelGatewayRequest>): ModelGatewayRequest => ({ profileId: 'gw', rest: '/chat/completions', search: '', headers: {}, body: {}, signal: new AbortController().signal, ...overrides })

describe('which providers go through the host', () => {
  it('is every one OpenCode cannot reach itself, and no other', () => {
    expect(needsHost(base({}))).toBe(false)
    expect(needsHost(base({ auth: { type: 'apiKey', apiKeyRef: 'k' } }), {})).toBe(false)
    expect(needsHost(base({ auth: mtls }))).toBe(true)
    expect(needsHost(base({ auth: { type: 'tokenCommand', tokenCommand: { command: ['x'] } } }))).toBe(true)
    expect(needsHost(webChat)).toBe(true)
    // An ordinary key, behind certificates only Light Code has.
    expect(needsHost(base({}), { caFile: 'C:/root.pem' })).toBe(true)
    expect(needsHost(base({ tls: { rejectUnauthorized: false } }))).toBe(true)
    expect(needsHost(base({ endpoints: { extraBody: { tenant: 'a' } } }))).toBe(true)
  })

  it('writes them into the layer with this host as their address, and nothing of their sign-in', () => {
    const secrets: Record<string, string> = {}
    const { providers, skipped } = toOpenCodeProviders([base({ id: 'my gw', auth: { ...mtls, apigee: { clientId: 'me', clientSecretRef: 'gw:secret' } }, headers: { 'x-team': '${secret:team}' } }), webChat], secrets, { 'web-chat': ['web-chat', 'gemini-pro'] }, { window: (_p, model) => (model === 'gemini-pro' ? 150_000 : 100_000) })
    expect(skipped).toEqual([])
    expect(secrets).toEqual({})
    expect(providers['firecode-my-gw']).toMatchObject({ npm: '@ai-sdk/openai-compatible', options: { baseURL: '{env:LIGHTCODE_TOOLS_URL}/api/opencode/models/my%20gw', apiKey: '{env:LIGHTCODE_TOOLS_TOKEN}' } })
    expect(JSON.stringify(providers)).not.toContain('gw:secret')
    expect(providers['firecode-web-chat']).toMatchObject({ options: { timeout: false }, models: { 'gemini-pro': { attachment: true, limit: { context: 150_000 } } } })
  })

  it("keeps the web chat's Chrome server from OpenCode, and any other Chrome server with it", () => {
    const chrome = { command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.13.0'] }
    const { config } = buildOpenCodeLayer({ instructionsPath: 'i.md', skillPaths: [], mcpServers: { chat: chrome, browse: chrome }, webChatServer: 'chat' })
    expect(Object.keys(config['mcp'] as object).sort()).toEqual(['browse', 'firecode'])
  })
})

describe("OpenCode's requests to a gateway", () => {
  it('go to the chat address of the provider and nowhere else', () => {
    expect(modelGatewayTarget('/api/opencode/models/my%20gw/chat/completions')).toEqual({ profileId: 'my gw', rest: '/chat/completions' })
    expect(modelGatewayTarget('/api/opencode/tools')).toBeUndefined()
    expect(upstreamUrl(base({ endpoints: { chatUrl: '/deployments/{model}/chat' } }), '/chat/completions', '', 'glm')).toBe('https://gw.example/v1/deployments/glm/chat')
    expect(upstreamUrl(base({}), '/admin/users', '', 'glm')).toBeUndefined()
    const gemini = base({ wireFormat: 'gemini', baseUrl: 'https://g.example/v1beta' })
    expect(upstreamUrl(gemini, '/models/gemini-3-pro:streamGenerateContent', '?alt=sse', undefined)).toBe('https://g.example/v1beta/models/gemini-3-pro:streamGenerateContent?alt=sse')
    expect(upstreamUrl(gemini, '/models/../files:generateContent', '', undefined)).toBeUndefined()
  })

  it('carry the sign-in added here, never the token OpenCode was given, and are tried once more after a 401', async () => {
    const sent: { url: string; options: HttpRequestOptions }[] = []
    let token = 'old'
    const http = {
      request: async (url: string, options: HttpRequestOptions) => {
        sent.push({ url, options })
        const ok = options.headers?.['Authorization'] === 'Bearer new'
        return { status: ok ? 200 : 401, headers: { 'content-type': 'text/event-stream', 'content-length': '3', 'set-cookie': 'a' }, text: async () => '', json: async () => ({}), body: new Response(ok ? 'data: 1\n\n' : 'no').body }
      },
    } as unknown as HttpClient
    const auth: AuthStrategy = { resolveHeaders: async () => ({ Authorization: `Bearer ${token}` }), tls: async () => ({ cert: Buffer.from('c') }), onUnauthorized: async () => ((token = 'new'), true) }
    const profile = base({ auth: mtls, headers: { 'x-team': 'a' }, endpoints: { extraBody: { tenant: 't', model: 'never' } } })
    const answer = await answerModelRequest(
      { http, find: async () => ({ profile, auth }), hostModels: () => undefined },
      request({ headers: { authorization: 'Bearer host-token', cookie: 'x', 'anthropic-beta': 'b' }, body: { model: 'glm', messages: [{ role: 'user', content: 'hi' }] } }),
    )
    expect(await read(answer)).toBe('data: 1\n\n')
    expect(answer).toMatchObject({ status: 200, headers: { 'content-type': 'text/event-stream' } })
    expect(sent).toHaveLength(2)
    expect(sent[1]?.options.tls?.cert).toBeDefined()
    expect(sent[1]?.options.headers).toMatchObject({ 'x-team': 'a', 'anthropic-beta': 'b' })
    expect(JSON.stringify(sent)).not.toContain('host-token')
    expect(JSON.parse(sent[1]?.options.body ?? '')).toEqual({ model: 'glm', messages: [{ role: 'user', content: 'hi' }], tenant: 't' })
  })
})

describe('the web chat, spoken to OpenCode as an OpenAI server', () => {
  const chat = (script: (request: HostModelRequest) => AsyncIterable<StreamChunk>): { asked: HostModelRequest[]; deps: Parameters<typeof answerModelRequest>[0] } => {
    const asked: HostModelRequest[] = []
    const models: HostLanguageModels = {
      label: 'The web chat',
      listModels: async () => [],
      chat: (each) => {
        asked.push(each)
        return script(each)
      },
    }
    return { asked, deps: { http: {} as HttpClient, find: async () => ({ profile: webChat, auth: { resolveHeaders: async () => ({}) } }), hostModels: () => models } }
  }
  const tools = [{ type: 'function', function: { name: 'read', description: 'Reads', parameters: { type: 'object' } } }, { type: 'function', function: { name: 'firecode_call_tool', parameters: { type: 'object' } } }]

  it('gives it the conversation, pictures included, and streams back thinking, text and the tool call', async () => {
    const { asked, deps } = chat(async function* () {
      yield { type: 'waiting' }
      yield { type: 'reasoning', text: 'Look first' }
      yield { type: 'text', text: 'Reading.' }
      yield { type: 'toolCall', toolCall: { id: '', name: 'read', arguments: '{"filePath":"a.ts"}' } }
      yield { type: 'done' }
    })
    const answer = await answerModelRequest(
      deps,
      request({
        body: {
          model: 'gemini-pro',
          stream: true,
          tools,
          messages: [
            { role: 'system', content: 'Be brief' },
            { role: 'user', content: [{ type: 'text', text: 'See' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,QUJD' } }] },
            { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read', arguments: '{}' } }] },
            { role: 'tool', tool_call_id: 'c1', content: 'text of it' },
          ],
        },
      }),
    )
    const said = events(await read(answer)) as unknown as { choices: { delta: Record<string, unknown>; finish_reason: string | null }[]; usage?: { prompt_tokens: number } }[]
    expect(asked[0]).toMatchObject({
      model: 'gemini-pro',
      tools: [{ name: 'read' }, { name: 'firecode_call_tool' }],
      messages: [{ role: 'system' }, { role: 'user', content: 'See', images: [{ mediaType: 'image/png', data: 'QUJD' }] }, { role: 'assistant', toolCalls: [{ id: 'c1', name: 'read' }] }, { role: 'tool', toolCallId: 'c1', content: 'text of it' }],
    })
    expect(said.map((each) => each.choices[0]?.delta['reasoning_content']).join('')).toBe('Look first')
    expect(said.map((each) => each.choices[0]?.delta['content'] ?? '').join('')).toBe('Reading.')
    const call = said.flatMap((each) => (each.choices[0]?.delta['tool_calls'] as { index: number; id: string; function: { name: string } }[] | undefined) ?? [])
    expect(call).toMatchObject([{ index: 0, function: { name: 'read', arguments: '{"filePath":"a.ts"}' } }])
    expect(call[0]?.id).not.toBe('')
    expect(said.some((each) => each.choices[0]?.finish_reason === 'tool_calls')).toBe(true)
    // The web chat never says what a message took; the context bar and the automatic handoff need something.
    expect(said.at(-1)?.usage?.prompt_tokens).toBeGreaterThan(20)
  })

  it('refuses with the reason, once, in a way OpenCode does not try again', async () => {
    const { asked, deps } = chat(async function* () {
      yield* []
      throw new Error('Nothing was sent to the web chat. Chrome is not connected.')
    })
    const answer = await answerModelRequest(deps, request({ body: { stream: true, messages: [{ role: 'user', content: 'hi' }] } }))
    expect(answer.status).toBe(400)
    expect(await read(answer)).toContain('Chrome is not connected.')
    expect(asked).toHaveLength(1)
  })

  it('runs a Fire Code tool it names directly through call_tool', async () => {
    const { deps } = chat(async function* () {
      yield { type: 'toolCall', toolCall: { id: 'x', name: 'jira_search', arguments: '{"jql":"a"}' } }
    })
    const answer = JSON.parse(await read(await answerModelRequest(deps, request({ body: { tools, messages: [{ role: 'user', content: 'hi' }] } })))) as { choices: { message: { tool_calls: { function: { name: string; arguments: string } }[] } }[] }
    const call = answer.choices[0]?.message.tool_calls[0]?.function
    expect(call?.name).toBe('firecode_call_tool')
    expect(JSON.parse(call?.arguments ?? '')).toEqual({ name: 'jira_search', arguments: { jql: 'a' } })
  })

  it('names a new conversation from what was asked, without a question to the web chat', async () => {
    const { asked, deps } = chat(async function* () {
      yield { type: 'text', text: 'never' }
    })
    const body = { stream: true, messages: [{ role: 'system', content: 'You are a title generator. You output ONLY a thread title.' }, { role: 'user', content: 'Generate a title for this conversation:' }, { role: 'user', content: 'Why does the nightly job fail?' }] }
    expect(await read(await answerModelRequest(deps, request({ body })))).toContain('Why does the nightly job fail?')
    expect(asked).toEqual([])
    // OpenCode 2.5.1's own request.
    expect(titleAskedFor([{ role: 'system', content: 'You name conversations so the user can find them later in a list of past sessions.' }, { role: 'user', content: 'Here is the first message of the conversation:\n\n<message>\nread note.txt\n</message>\n\nReply with only the title.' }], [])).toBe('read note.txt')
    expect(titleAskedFor([{ role: 'system', content: 'You are a coding agent' }], [])).toBeUndefined()
  })
})
