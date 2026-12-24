import type { ObserversConfig } from '../config/schema.js'

/**
 * What the Auditor's stored settings mean - the one owner of its defaults, read by the host and the panel alike.
 * Asked for: "make it enabled by default, it should use default model chosen by user".
 *
 * On unless switched off, reviewing with the chat's own model unless another is chosen (or `review` is false).
 * **The OpenSearch copy is the exception**: an Auditor nobody switched on keeps its record on this machine, because the
 * record holds whole requests, reasoning and results, and a connection made for code search is often a shared cluster.
 * Somebody who switched the Auditor on themselves gets the copy unless they unticked it, as before.
 */
export interface AuditorSettings {
  enabled: boolean
  /** A model reviews the record; false records and applies the rules only. */
  review: boolean
  recordReasoning: boolean
  notify: boolean
  opensearch: boolean
}

/** `byDefault` false where the default does not apply: no project folder, or a host nobody chats in. */
export function auditorSettings(stored: ObserversConfig['auditor'], byDefault = true): AuditorSettings {
  return {
    enabled: stored?.enabled ?? byDefault,
    review: stored?.review !== false,
    recordReasoning: stored?.recordReasoning !== false,
    notify: stored?.notify !== false,
    opensearch: stored?.enabled === true ? stored.opensearch !== false : stored?.opensearch === true,
  }
}
