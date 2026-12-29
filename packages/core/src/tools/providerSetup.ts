import { z } from 'zod'

import type { ProfileInput, ProfileSummary, TestConnectionStep } from '../agent/protocol.js'
import { RESERVED_BODY_FIELDS, endpointProblem } from '../providers/endpoints.js'
import type { ProviderProfile } from '../providers/types.js'
import type { FormField } from './askUserForm.js'
import type { Tool, ToolExecutionContext, ToolPreview, ToolResult } from './types.js'

/**
 * Setting up a model provider with the assistant, from a gateway's own documentation (asked for: "can I supply the wiki
 * to agent so that it can configure it accordingly").
 *
 * - `test_provider_setup` (read): shows how a saved provider is set up and tries it - certificate, sign-in, model list,
 *   a one-word chat - optionally with changed addresses and field names. Nothing is saved. It sends the provider's
 *   credentials, and the addresses come from a model reading a document, so it only reaches **hosts that provider is
 *   already saved with**; a new host has to go through the approval below first.
 * - `setup_provider` (edit, always asks, never in a schedule): creates or changes one. The approval lists every setting
 *   before and after. Secrets are typed by the user into a password box shown after approval and never pass through the
 *   model (the rule `devops_setup` follows). It saves through the same function as Settings → Providers.
 */
export interface ProviderSetupDeps {
  profiles: () => Promise<{ summary: ProfileSummary; profile: ProviderProfile }[]>
  /** What Settings → Network supplies, said to the assistant so it does not ask for a certificate twice. */
  network: () => Promise<{ clientCertificate: boolean; ca: boolean }>
  save: (input: ProfileInput) => Promise<{ id: string; unfinished?: boolean } | { problem: string }>
  test: (profile: ProviderProfile) => Promise<{ ok: boolean; steps: TestConnectionStep[]; models: string[]; chat: { ok: boolean; detail: string } }>
}

const text = (max = 500) => z.string().max(max).optional()
const shape = {
  provider: z.string().max(200).describe('The provider, by its name (or id) in Settings → Providers. With setup_provider a new name creates one.'),
  chatUrl: text(2000).describe('Where chats are sent, only if not the usual path on the base URL: a whole https:// address, or a path starting with "/" added to the base URL. {model} is replaced by the model name. "" goes back to the usual one.'),
  modelsUrl: text(2000).describe('Where the model list is read, likewise. "" goes back to the base URL + /models.'),
  modelsList: text(200).describe('Dotted path to the list of models in that answer, e.g. result.items. Only if it is not "data", "models" or the answer itself.'),
  modelId: text(200).describe('The field holding the model name in each entry, e.g. deployment. Only if it is not "id" or "name".'),
  extraBody: text(5000).describe('A JSON object of extra fields the gateway wants in every chat request. Never a credential. "{}" clears it.'),
  model: text(200).describe('The model name to use. Leave it out if you do not know it yet: the model list is shown after saving.'),
}
const testSchema = z.object(shape)
type TestParams = z.infer<typeof testSchema>

const signIn = z.object({
  tokenUrl: text(2000).describe('Where the access token is requested. Default: the base URL\'s host + /oauth/token.'),
  clientId: text().describe('The client id (consumer key). Not a secret.'),
  scope: text().describe('OAuth scope, when the gateway wants one.'),
  grantType: text().describe('Default client_credentials.'),
  clientAuthentication: z.enum(['body', 'header']).optional().describe('Client id and secret as form fields (body, default) or as an HTTP Basic header on the token request.'),
  extraTokenParams: text(2000).describe('JSON object of extra fields for the token request, e.g. {"audience":"llm"}. Never a credential.'),
  tokenPath: text().describe('Dotted path to the token in the answer. Default access_token.'),
  expiresInPath: text().describe('Dotted path to its lifetime in seconds. Default expires_in.'),
  tokenHeaderName: text().describe('The header the token goes in. Default Authorization.'),
  tokenHeaderPrefix: z.string().max(100).optional().describe('Put before the token. Default "Bearer " (with the space).'),
  extraHeaders: text(2000).describe('JSON object of extra headers sent with the token on every request. Never a credential.'),
})
const setupSchema = z.object({
  ...shape,
  baseUrl: text(2000).describe('The base URL. Needed for a new provider.'),
  wireFormat: z.enum(['openai', 'anthropic', 'gemini']).optional().describe('The API the gateway speaks. Default openai (OpenAI-compatible).'),
  auth: z
    .enum(['apiKey', 'oauth', 'header', 'none'])
    .optional()
    .describe('How it signs in. apiKey: a key in the usual header. oauth: mutual TLS plus an access token from a token URL (Apigee and similar). header: a value in a header of its own (headerName). none: nothing, or the client certificate alone.'),
  headerName: text(200).describe('For auth "header": the header name.'),
  headerPrefix: z.string().max(100).optional().describe('For auth "header": put before the value, e.g. "Bearer ".'),
  oauth: signIn.optional().describe('For auth "oauth": the token request.'),
  certFile: text(1000).describe("Client certificate file for this provider only. Omit to use the one in Settings → Network. Outside the workspace."),
  keyFile: text(1000).describe('Its private key file.'),
  pfxFile: text(1000).describe('Or a .pfx bundle instead of certificate and key.'),
  caFile: text(1000).describe('An extra CA file for this provider only.'),
  source: text(300).describe('Where the settings came from (a page title or address), kept with them.'),
})
type SetupParams = z.infer<typeof setupSchema>

const CREDENTIAL = /pass(word|wd)?|secret|token|api[-_]?key|authorization|cookie|credential|^pwd$/i

/** A JSON object given as text (several models send a nested object as text anyway). */
function objectOf(value: string | undefined, what: string): Record<string, unknown> | undefined {
  if (value === undefined || value.trim() === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch (error) {
    throw new Error(`${what} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error(`${what} must be a JSON object.`)
  const bad = Object.keys(parsed).find((key) => CREDENTIAL.test(key) && typeof (parsed as Record<string, unknown>)[key] === 'string')
  if (bad !== undefined) throw new Error(`"${bad}" in ${what} looks like a credential. Credentials are never passed as settings: the user types them into the password box setup_provider shows.`)
  return parsed as Record<string, unknown>
}

function stringsOf(value: string | undefined, what: string): Record<string, string> | undefined {
  const parsed = objectOf(value, what)
  return parsed === undefined ? undefined : Object.fromEntries(Object.entries(parsed).map(([key, v]) => [key, typeof v === 'string' ? v : JSON.stringify(v)]))
}

type Endpoints = NonNullable<ProviderProfile['endpoints']>
function endpointsFrom(params: TestParams & { source?: string | undefined }, current: Endpoints | undefined): Endpoints {
  const next: Record<string, unknown> = { ...(current ?? {}) }
  for (const key of ['chatUrl', 'modelsUrl', 'modelsList', 'modelId', 'source'] as const) {
    const value = params[key]
    if (value === undefined) continue
    if (value.trim() === '') delete next[key]
    else next[key] = value.trim()
  }
  for (const key of ['chatUrl', 'modelsUrl'] as const) {
    const problem = endpointProblem(next[key] as string | undefined)
    if (problem !== undefined) throw new Error(`${key}: ${problem}`)
  }
  const body = objectOf(params.extraBody, 'extraBody')
  if (body !== undefined) {
    const owned = Object.keys(body).find((key) => (RESERVED_BODY_FIELDS as readonly string[]).includes(key))
    if (owned !== undefined) throw new Error(`extraBody cannot set "${owned}": Light Code sends that itself.`)
    if (Object.keys(body).length === 0) delete next['extraBody']
    else next['extraBody'] = body
  }
  return next as Endpoints
}

const originOf = (value: string | undefined): string | undefined => {
  try {
    return value === undefined ? undefined : new URL(value.replaceAll('{model}', 'model')).origin
  } catch {
    return undefined
  }
}

/** Hosts this provider was already saved with: the only ones an unapproved test may send its credentials to. */
export function newHost(endpoints: Endpoints, saved: ProviderProfile): string | undefined {
  const known = new Set([saved.baseUrl, saved.endpoints?.chatUrl, saved.endpoints?.modelsUrl].map(originOf).filter((o) => o !== undefined))
  return [endpoints.chatUrl, endpoints.modelsUrl].map(originOf).find((origin) => origin !== undefined && !known.has(origin))
}

function describeProfile(p: ProfileSummary | ProfileInput, endpoints: Endpoints | undefined): string[] {
  const out: string[] = [`API: ${p.wireFormat}`, `Base URL: ${p.baseUrl || '(not set)'}`, `Model: ${p.model || '(not set)'}`]
  const auth = p.authType === 'apigeeMtls' ? 'mutual TLS + access token' : p.authType === 'apiKey' ? 'API key' : p.authType === 'header' ? 'a header' : p.authType === 'none' ? 'none' : 'token from a script'
  out.push(`Sign-in: ${auth}`)
  if (p.authType === 'apigeeMtls') for (const [key, value] of Object.entries(p.apigee ?? {})) if (value !== undefined && value !== '') out.push(`  ${key}: ${typeof value === 'object' ? JSON.stringify(value) : JSON.stringify(value).replace(/^"|"$/g, '')}`)
  if (p.authType === 'header') for (const header of p.authHeaders ?? []) out.push(`  header: ${header.name}${header.prefix !== undefined ? ` (prefix "${header.prefix}")` : ''}`)
  const files = [p.certs?.certFile, p.certs?.keyFile, p.certs?.pfxFile, p.connectionTls?.certFile, p.connectionTls?.keyFile, p.connectionTls?.pfxFile].filter((f) => f !== undefined && f !== '')
  out.push(`Client certificate: ${files.length > 0 ? files.join(', ') : 'from Settings → Network'}`)
  const ca = [p.certs?.caFile, p.connectionTls?.caFile].filter((f) => f !== undefined && f !== '')
  if (ca.length > 0) out.push(`Extra CA: ${ca.join(', ')}`)
  if (p.connectionTls?.rejectUnauthorized === false) out.push('Certificate verification: OFF')
  for (const [key, value] of Object.entries(endpoints ?? {})) out.push(`${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  return out
}

/** Which secrets are stored (never their values) and what an unfinished provider still needs. */
function stateOf(p: ProfileSummary): string[] {
  const stored = (yes: boolean): string => (yes ? 'stored' : 'NOT stored')
  const out: string[] = []
  if (p.authType === 'apiKey') out.push(`API key: ${stored(p.hasApiKey)}`)
  if (p.authType === 'apigeeMtls') out.push(`Client secret: ${stored(p.hasClientSecret)}`)
  if (p.missing !== undefined) out.push(`UNFINISHED - still needed: ${p.missing.join(', ')}`)
  return out
}

function describeTest(result: Awaited<ReturnType<ProviderSetupDeps['test']>>): string {
  const lines = result.steps.map((step) => `${step.status === 'ok' ? 'OK' : step.status === 'failed' ? 'FAILED' : step.status === 'note' ? 'NOTE' : 'skipped'}  ${step.step}: ${step.detail}`)
  if (result.models.length > 0) lines.push(`Models: ${result.models.slice(0, 40).join(', ')}${result.models.length > 40 ? `, and ${String(result.models.length - 40)} more` : ''}`)
  lines.push(`${result.chat.ok ? 'OK' : 'FAILED'}  chat: ${result.chat.detail}`)
  return lines.join('\n')
}

export function createProviderSetupTools(deps: ProviderSetupDeps): Tool[] {
  const find = async (name: string) => {
    const all = await deps.profiles()
    const wanted = name.trim().toLowerCase()
    const matching = all.filter(({ summary }) => summary.id === name.trim() || summary.label.trim().toLowerCase() === wanted)
    if (matching.length > 1) throw new Error(`Several providers are called "${name}". Use the id: ${matching.map(({ summary }) => summary.id).join(', ')}.`)
    return { all, found: matching[0] }
  }

  const test: Tool<TestParams> = {
    name: 'test_provider_setup',
    group: 'read',
    description:
      'Show how a saved model provider (Settings → Providers), finished or not, is set up, what is missing, and try it: certificate, sign-in, model list and a one-word chat, with what the server answered. ' +
      'Give changed addresses or field names to try them without saving; only hosts the provider already uses are reached. Then save with setup_provider.',
    parametersSchema: testSchema,
    preview: (params) => Promise.resolve({ kind: 'text', text: `Try the provider "${params.provider}"${params.chatUrl !== undefined || params.modelsUrl !== undefined ? ' with other addresses on its own hosts' : ''}. Nothing is saved.` }),
    async execute(params): Promise<ToolResult> {
      try {
        const { all, found } = await find(params.provider)
        if (found === undefined) return { content: `No provider is called "${params.provider}". Providers: ${all.map(({ summary }) => summary.label).join(', ') || 'none'}. Create one with setup_provider.`, isError: true }
        const endpoints = endpointsFrom(params, found.profile.endpoints)
        const host = newHost(endpoints, found.profile)
        if (host !== undefined) return { content: `${host} is not a host this provider is saved with, so its credentials are not sent there from a test. Save the address with setup_provider - the user approves it - and that tests it.`, isError: true }
        const facts = [...describeProfile(found.summary, endpoints), ...stateOf(found.summary)].join('\n')
        if (originOf(found.profile.baseUrl) === undefined) return { content: `${facts}\n\nNothing was tried: it has no usable base URL yet. Find it in the documentation and save it with setup_provider.`, isError: true }
        const result = await deps.test({ ...found.profile, endpoints, ...(params.model !== undefined && params.model.trim() !== '' ? { model: params.model.trim() } : {}) })
        const ok = result.ok && result.chat.ok
        return { content: `${facts}\n\n${describeTest(result)}`, isError: !ok }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  /** The save the parameters describe, over what is saved now. */
  async function plan(params: SetupParams): Promise<{ input: ProfileInput; endpoints: Endpoints; before: string[] | undefined; secrets: FormField[]; network: { clientCertificate: boolean; ca: boolean } }> {
    const { found } = await find(params.provider)
    const network = await deps.network()
    const old = found?.summary
    if (old?.authType === 'tokenCommand' && params.auth === undefined) throw new Error('This provider gets its token from a script, which is set up in Settings → Providers. Give auth to change how it signs in.')
    if (old?.wireFormat === 'vscode-lm') throw new Error('This provider is GitHub Copilot through VS Code; there is nothing to set up. Use a new name.')
    const baseUrl = params.baseUrl?.trim() || old?.baseUrl || ''
    if (baseUrl === '') throw new Error('Give the base URL of the new provider.')
    if (originOf(baseUrl) === undefined || originOf(baseUrl) === 'null') throw new Error('The base URL must be a whole address, starting with https.')
    const model = params.model?.trim() || old?.model || ''
    const authType: ProfileInput['authType'] = params.auth === undefined ? (old?.authType ?? 'apiKey') : params.auth === 'oauth' ? 'apigeeMtls' : params.auth
    const o = params.oauth ?? {}
    if (params.oauth !== undefined && authType !== 'apigeeMtls') throw new Error('oauth settings need auth "oauth".')
    const { extraTokenParams, extraHeaders, ...plain } = o
    const tokenParams = stringsOf(extraTokenParams, 'extraTokenParams')
    const headers = stringsOf(extraHeaders, 'extraHeaders')
    const given = Object.fromEntries(Object.entries({ certFile: params.certFile, keyFile: params.keyFile, pfxFile: params.pfxFile }).filter(([, v]) => v !== undefined))
    const mtls = authType === 'apigeeMtls'
    const headerName = params.headerName?.trim() || (old?.authType === 'header' ? old.authHeaders?.[0]?.name : undefined) || ''
    if (authType === 'header' && headerName === '') throw new Error('auth "header" needs headerName.')
    // Several headers are edited in the panel; one named here replaces only its own row.
    const oldHeaders = old?.authType === 'header' ? (old.authHeaders ?? []) : []
    const row = oldHeaders.find((h) => h.name.toLowerCase() === headerName.toLowerCase())
    const prefix = params.headerPrefix ?? row?.prefix
    const authHeaders = [...oldHeaders.filter((h) => h !== row), { name: headerName, valueRef: row?.valueRef ?? '', ...(prefix !== undefined && prefix !== '' ? { prefix } : {}) }]
    const endpoints = endpointsFrom(params, found?.profile.endpoints)
    const input: ProfileInput = {
      ...(old !== undefined ? { id: old.id } : {}),
      label: old?.label ?? params.provider.trim(),
      wireFormat: params.wireFormat ?? old?.wireFormat ?? 'openai',
      baseUrl,
      model,
      // Kept with what is there when the model or a header value is still to come.
      unfinished: true,
      authType,
      apiKey: '',
      ...(mtls
        ? {
            apigee: { ...(old?.apigee ?? {}), ...plain, ...(tokenParams !== undefined ? { extraTokenParams: tokenParams } : {}), ...(headers !== undefined ? { extraHeaders: headers } : {}) },
            certs: { ...(old?.certs ?? {}), ...given },
          }
        : {}),
      ...(authType === 'header' ? { authHeaders } : {}),
      connectionTls: { ...(old?.connectionTls ?? {}), ...(mtls ? {} : given), ...(params.caFile !== undefined ? { caFile: params.caFile } : {}) },
      ...(old?.modelCapabilities !== undefined && model === old.model ? { modelCapabilities: old.modelCapabilities } : {}),
      ...(old?.modelOverrides !== undefined ? { modelOverrides: old.modelOverrides } : {}),
      ...(old?.thinking !== undefined ? { thinking: old.thinking as NonNullable<ProfileInput['thinking']> } : {}),
      endpoints,
    }
    // Only a provider that already works must not lose its credential to an empty box.
    const mayWait = found === undefined || old?.missing !== undefined
    const keep = (stored: boolean): { required: boolean; description?: string } =>
      stored ? { required: false, description: 'Leave empty to keep the one stored.' } : mayWait ? { required: false, description: 'Leave empty to add it later; it will not work until then.' } : { required: true }
    const box = (name: string, label: string, stored: boolean): FormField => ({ name, label, type: 'string', secret: true, ...keep(stored) })
    const secrets: FormField[] = []
    if (authType === 'apiKey') secrets.push(box('apiKey', 'API key', old?.hasApiKey === true))
    if (authType === 'header') secrets.push(box('header', `Value of ${headerName}`, row !== undefined && row.valueRef !== ''))
    if (mtls) {
      secrets.push(box('clientSecret', 'Client secret (consumer secret)', old?.hasClientSecret === true))
      // The network certificate's passphrase is kept with it; only a certificate of this provider's own asks here.
      if ([input.certs?.keyFile, input.certs?.pfxFile].some((f) => f !== undefined && f.trim() !== '')) {
        secrets.push({ name: 'passphrase', label: "Passphrase of the certificate's key", type: 'string', secret: true, required: false, description: 'Only if the key or .pfx is protected by one.' })
      }
    }
    return { input, endpoints, before: found === undefined ? undefined : describeProfile(found.summary, found.profile.endpoints), secrets, network }
  }

  const setup: Tool<SetupParams> = {
    name: 'setup_provider',
    group: 'edit',
    description:
      'Create or change a model provider in Settings → Providers for the user, from what they say or their gateway\'s documentation (read the page first): base URL, sign-in (API key, a header, or mutual TLS plus an access token), chat and model-list addresses, field names, extra request fields. ' +
      'It also finishes or repairs one the user saved half set up: start with test_provider_setup, keep what they entered, and change only what is missing or what the documentation or the server\'s answer shows is wrong. Omitted settings stay as they are. NEVER ask for a key, secret or passphrase yourself: after the user approves, this tool shows them a password box. The client certificate and CA in Settings → Network are used automatically; give certificate files only for a provider that needs its own. ' +
      'It saves, then tests certificate, sign-in, model list and a chat, and says what the server answered, so you can correct a setting and try again.',
    parametersSchema: setupSchema,
    async preview(params): Promise<ToolPreview> {
      try {
        const { input, endpoints, before, secrets, network } = await plan(params)
        const after = describeProfile(input, endpoints)
        const lines = [before === undefined ? `Create the provider "${input.label}":` : `Change the provider "${input.label}":`]
        if (before === undefined) lines.push(...after)
        else {
          const gone = before.filter((line) => !after.includes(line))
          const added = after.filter((line) => !before.includes(line))
          lines.push(...(gone.length + added.length === 0 ? ['No setting changes.'] : [...gone.map((l) => `- ${l}`), ...added.map((l) => `+ ${l}`)]), '', 'Afterwards:', ...after)
        }
        if (input.authType === 'apigeeMtls' && !network.clientCertificate && after.includes('Client certificate: from Settings → Network')) lines.push('', 'Settings → Network has no client certificate yet; add one there, or it cannot connect.')
        if (params.source !== undefined) lines.push('', `From: ${params.source}`)
        if (secrets.length > 0) lines.push('', 'Then you will be asked, in a password box, for:', ...secrets.map((f) => `  - ${f.label}${f.required === false ? ' (optional)' : ''}`), 'They go straight to secure storage. The assistant never sees them.')
        lines.push('', 'Then it is saved and tested: your credentials are sent to the addresses above.')
        return { kind: 'text', text: lines.join('\n') }
      } catch (error) {
        return { kind: 'text', text: `This will be refused: ${error instanceof Error ? error.message : String(error)}` }
      }
    },
    async execute(params, context: ToolExecutionContext): Promise<ToolResult> {
      try {
        const { input, secrets } = await plan(params)
        if (secrets.length > 0) {
          if (context.requestForm === undefined) return { content: 'Nobody is here to type the credentials, so nothing was saved. Ask the user to run this from the chat.', isError: true }
          const answer = await context.requestForm({ title: `${input.label} credentials`, description: 'Stored in secure storage on this machine, never in the settings file, and never shown to the assistant.', fields: secrets })
          if (!answer.submitted) return { content: 'The user closed the credentials form. Nothing was saved.' }
          const typed = (name: string): string => (typeof answer.values[name] === 'string' ? (answer.values[name] as string) : '')
          input.apiKey = typed('apiKey')
          input.clientSecret = typed('clientSecret')
          input.certPassphrase = typed('passphrase')
          const last = input.authHeaders?.at(-1)
          if (last !== undefined && typed('header') !== '') last.valueRef = typed('header')
        }
        const saved = await deps.save(input)
        if ('problem' in saved) return { content: `Not saved: ${saved.problem}`, isError: true }
        const now = (await deps.profiles()).find(({ summary }) => summary.id === saved.id)
        if (now === undefined) return { content: 'Saved.' }
        const result = await deps.test(now.profile)
        const ok = result.ok && result.chat.ok
        return { content: `Saved "${input.label}".\n${describeTest(result)}${ok ? '' : '\n\nIt is saved but does not work yet. Compare the answers above with the documentation, try changes with test_provider_setup, and save again.'}`, isError: !ok }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  return [test as Tool, setup as Tool]
}
