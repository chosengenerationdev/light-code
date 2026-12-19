/**
 * Which alerts are "the same alert" (asked for: "how it identifies if it is same alert or similar alert, because each
 * alert will be a new row in index right").
 *
 * Every alert is a new document, so sameness is read from its content, exactly and by one rule wherever it is asked -
 * the alert window's history, "usual at this time", what people did before, incidents. Fire Code's Rust side
 * (`alerts.rs` `normalise_title`) applies the same rule to the alerts it keeps; both are tested with the same cases.
 *
 * - A **same-alert key** (a rule name, check id or fingerprint the recording process writes, mapped in the feed's
 *   settings) decides it outright: same key, same alert.
 * - Otherwise the **normalised title** with the source: lower case; GUIDs, long hex ids, dates, times, numbers and
 *   percentages replaced by placeholders. Words are never touched - `db1` and `db2` stay different alerts, because a
 *   different host or job usually means a different problem (the mail index's rule, §12f).
 *
 * Meaning (embeddings) and the decision model can say two alerts are *alike* or the *same problem*; they never make
 * two alerts *the same alert*, and never feed a count or a time.
 */

const GUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const ISO_TIME = /\b\d{4}-\d{2}-\d{2}[t ]\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:z|[+-]\d{2}:?\d{2})?\b/gi
const DATE = /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b/g
const TIME = /\b\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:\s?[ap]m)?\b/gi
const HEX = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi
// Only a number standing alone: `db1`, `v2` and `PAY_LOAD2` are names, and stay as written.
const NUMBER = /(?<![\p{L}\p{N}_])[-+]?\d+(?:[.,]\d+)*(?![\p{L}_])/gu

/** The title as compared: the same for every occurrence of one alert, different for a different one. */
export function normaliseAlertTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(GUID, '<id>')
    .replace(ISO_TIME, '<time>')
    .replace(DATE, '<date>')
    .replace(TIME, '<time>')
    .replace(HEX, '<id>')
    .replace(NUMBER, '<n>')
    .replace(/\s+/g, ' ')
    .trim()
}

/** The title's words that do not change between occurrences - what an index can be asked to contain, all of them. */
export function stableWords(title: string): string[] {
  const words = normaliseAlertTitle(title)
    .split(/[^\p{L}\p{N}_<>]+/u)
    .filter((w) => w.length > 1 && !/[<>]/.test(w))
  return [...new Set(words)].slice(0, 12)
}

/** What makes two alerts the same alert: the key when there is one, else the source and the normalised title. */
export function alertSignature(alert: { sameKey?: string | undefined; title: string; source: string }): string {
  const key = alert.sameKey?.trim() ?? ''
  if (key.length > 0) return `k:${key.toLowerCase()}`
  return `t:${alert.source.trim().toLowerCase()}|${normaliseAlertTitle(alert.title)}`
}
