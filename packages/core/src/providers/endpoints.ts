import { pickPath } from './requestFormat.js'
import type { ProviderProfile } from './types.js'

/**
 * Addresses of a gateway's own.
 *
 * Reported from real use: listing models "needs a specific url". Every request was built as the base URL plus a fixed
 * path, so a gateway that serves its catalogue or its chat anywhere else could not be used at all. `endpoints` on a
 * profile names them, and the response fields its catalogue uses.
 *
 * An address is a whole http(s) URL, or a path starting with "/" that is added to the base URL. Nothing else: without
 * the leading "/" a typed `v1/models` would run on into the base URL's last segment.
 */
type WithEndpoints = Pick<ProviderProfile, 'baseUrl'> & { model?: string; wireFormat?: ProviderProfile['wireFormat']; endpoints?: ProviderProfile['endpoints'] }

/** Request fields a profile may not replace: the conversation, the tools and the streaming are Light Code's. */
export const RESERVED_BODY_FIELDS = ['model', 'messages', 'stream', 'stream_options', 'tools', 'tool_choice', 'system'] as const

export function endpointProblem(value: string | undefined): string | undefined {
  const typed = value?.trim() ?? ''
  if (typed === '') return undefined
  if (/\s/.test(typed)) return 'An address cannot contain spaces.'
  if (typed.startsWith('/')) return typed.startsWith('//') ? 'Start a path with one "/", or give the whole address.' : undefined
  try {
    const url = new URL(typed.replaceAll('{model}', 'model'))
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'An address must be a web address (https or http).'
    if (url.username !== '' || url.password !== '') return 'Leave the user name and password out of the address; they go under Authentication.'
    return undefined
  } catch {
    return 'Give a whole address starting with https://, or a path starting with "/" that is added to the base URL.'
  }
}

function resolve(profile: WithEndpoints, value: string | undefined, fallback: string): string {
  const base = profile.baseUrl.replace(/\/+$/, '')
  const typed = value?.trim() ?? ''
  if (typed === '') return `${base}${fallback}`
  const filled = typed.replaceAll('{model}', encodeURIComponent(profile.model ?? ''))
  return filled.startsWith('/') ? `${base}${filled}` : filled
}

/** Where the OpenAI-compatible and Anthropic adapters send a chat. Gemini puts the model in its own path. */
export function chatUrlFor(profile: WithEndpoints): string {
  return resolve(profile, profile.endpoints?.chatUrl, profile.wireFormat === 'anthropic' ? '/messages' : '/chat/completions')
}

/** Where the model list is read. */
export function modelsUrlFor(profile: WithEndpoints): string {
  return resolve(profile, profile.endpoints?.modelsUrl, '/models')
}

/** The model names in a catalogue whose list or name field the profile names; undefined when it names neither. */
export function namedModelIds(payload: unknown, endpoints: ProviderProfile['endpoints']): string[] | undefined {
  const listPath = endpoints?.modelsList?.trim() ?? ''
  const idField = endpoints?.modelId?.trim() ?? ''
  if (listPath === '' && idField === '') return undefined
  const found =
    listPath !== ''
      ? pickPath(payload, listPath)
      : Array.isArray(payload)
        ? payload
        : ((payload as { data?: unknown } | null)?.data ?? (payload as { models?: unknown } | null)?.models)
  // An object keyed by model name is a catalogue too.
  const list: unknown[] = Array.isArray(found) ? found : typeof found === 'object' && found !== null ? (idField === '' ? Object.keys(found) : Object.values(found)) : []
  const ids: string[] = []
  for (const entry of list) {
    const record = entry as { id?: unknown; name?: unknown } | null
    const id = typeof entry === 'string' ? entry : idField !== '' ? pickPath(entry, idField) : (record?.id ?? record?.name)
    if (typeof id === 'string' && id.trim() !== '') ids.push(id.trim())
  }
  return [...new Set(ids)].sort()
}

/** The extra request fields a profile sends with every chat, without the ones Light Code owns. */
export function extraBodyOf(profile: Pick<ProviderProfile, 'endpoints'>): Record<string, unknown> {
  const reserved: readonly string[] = RESERVED_BODY_FIELDS
  return Object.fromEntries(Object.entries(profile.endpoints?.extraBody ?? {}).filter(([key]) => !reserved.includes(key)))
}

/**
 * The base URL for a client that adds the chat path itself: the Rust processes (observers, specialists) and OpenCode.
 * Undefined when this profile cannot be expressed that way - its chat address does not end in the usual path, or it
 * sends fields of its own.
 */
export function plainBaseUrl(profile: WithEndpoints): string | undefined {
  if (Object.keys(extraBodyOf(profile)).length > 0) return undefined
  if ((profile.endpoints?.chatUrl?.trim() ?? '') === '' || profile.wireFormat === 'gemini') return profile.baseUrl
  const url = chatUrlFor(profile)
  const suffix = profile.wireFormat === 'anthropic' ? '/messages' : '/chat/completions'
  return url.endsWith(suffix) ? url.slice(0, -suffix.length) : undefined
}
