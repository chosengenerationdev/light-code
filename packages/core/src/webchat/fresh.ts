import { randomUUID } from 'node:crypto'

import { QUESTION_PLACEHOLDER, type FreshId } from './setup.js'

/**
 * Whether the web chat carries one conversation on from question to question, and how to make each stand alone.
 *
 * The captured request often names the conversation it was sent in, so every question lands in that one. For an odd
 * consultation that is harmless; driving a chat, where each step sends everything again, it fills the conversation
 * until the web chat refuses it. The ids found here are given a new value each time, or left empty - whichever the
 * test in Settings (`checkWebChatCoding`) finds this web chat accepts.
 */

const ID_KEY = /^(conversation|chat|session|thread|dialog|topic|parent|parent_?message|previous_?message|last_?message)_?(id|uuid|key)$/i

/** The places in a captured JSON body that name a conversation, as paths. */
export function conversationIds(body: string): (string | number)[][] {
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    return []
  }
  const found: (string | number)[][] = []
  const walk = (node: unknown, at: (string | number)[]): void => {
    if (node === null || typeof node !== 'object' || at.length > 8) return
    for (const [key, entry] of Array.isArray(node) ? node.map((item, index) => [index, item] as const) : Object.entries(node as Record<string, unknown>)) {
      if (typeof key === 'string' && ID_KEY.test(key.replace(/([a-z])([A-Z])/g, '$1_$2')) && (typeof entry === 'string' || typeof entry === 'number') && !String(entry).includes(QUESTION_PLACEHOLDER)) {
        found.push([...at, key])
      } else walk(entry, [...at, key])
    }
  }
  walk(value, [])
  return found
}

/** The body with each of `ids` given a new value; unchanged when it is not JSON. */
export function withFreshIds(body: string, ids: readonly FreshId[] | undefined): string {
  if (ids === undefined || ids.length === 0) return body
  try {
    const value = JSON.parse(body) as unknown
    for (const { path, as } of ids) {
      let node = value as Record<string | number, unknown> | undefined
      for (const key of path.slice(0, -1)) node = node?.[key] as Record<string | number, unknown> | undefined
      const last = path.at(-1)
      if (node !== undefined && node !== null && last !== undefined && last in node) node[last] = as === 'null' ? null : randomUUID()
    }
    return JSON.stringify(value)
  } catch {
    return body
  }
}
