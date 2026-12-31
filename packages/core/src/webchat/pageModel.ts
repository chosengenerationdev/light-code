import { pagesIn, propertyNames, runScript, sameOrigin, type ChromeAccess } from './chrome.js'
import { watchScript } from './inpage.js'
import { looksLikeModel, pickerParts } from './models.js'
import { backendOf, pickerNames, webChatModels, type WebChatSetup } from './setup.js'

/**
 * Following the model the user picks on the web chat page itself - asked for: "possible to make it respect the model
 * selected in web chat too?". Two things say which it is: the words on the page's picker, read without opening it, and
 * the model the page named in the last message the user sent there. Neither sends anything or changes the page's choice.
 *
 * Only a model that can be told for certain is taken. Otherwise the last one known stays, and the reason is said.
 */

/** What one tab of the web chat shows. */
export interface PageReading {
  /** The words on what looks like its model picker, the likeliest first. */
  shown: string[]
  /** The model in the last message the user sent there, and what the picker said then. */
  sent?: { model: string; shown: string[] }
  /** A choice Light Code made there for one chat (`now`), and the user's own before it. */
  picked?: { was: string; now: string }
  /** Opened by Light Code for its own questions. */
  opened: boolean
  visible: boolean
  /** When the user last pressed something there. */
  usedAt: number
}

const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '')

/**
 * The known model a label means: its name or its title in the web chat's list; with `loosely`, also a label with a few
 * words more, or the only model it can be short for. Never a long text that happens to name one, as a chat's title does.
 */
export function modelShown(label: string, setup: WebChatSetup, loosely = true): string | undefined {
  const wanted = plain(label)
  if (wanted.length < 2) return undefined
  const names = webChatModels(setup).flatMap((model) => [model, model.split('/').at(-1) ?? model, setup.labels?.[model] ?? model].map((name) => ({ model, name: plain(name) })))
  const only = (found: { model: string }[]): string | undefined => {
    const models = [...new Set(found.map((entry) => entry.model))]
    return models.length === 1 ? models[0] : undefined
  }
  const exact = names.filter((entry) => entry.name === wanted)
  if (exact.length > 0 || !loosely) return only(exact)
  // "Model: Gemini 2.5 Pro (default)": the longest name in it, so "Pro" is not taken out of "Pro Max".
  const inside = names.filter((entry) => entry.name.length > 3 && wanted.includes(entry.name) && wanted.length - entry.name.length <= 15)
  if (inside.length > 0) {
    const longest = Math.max(...inside.map((entry) => entry.name.length))
    return only(inside.filter((entry) => entry.name.length === longest))
  }
  return wanted.length > 3 ? only(names.filter((entry) => entry.name.startsWith(wanted))) : undefined
}

export interface FollowedModel {
  model?: string
  /** What the picker calls it, when that was learned from a message sent there. */
  label?: string
  /** Why it could not be told. */
  problem?: string
}

/** Which model the user has selected, from what the tab they use shows. */
export function decidePageModel(readings: readonly PageReading[], setup: WebChatSetup): FollowedModel {
  if (readings.length === 0) return { problem: 'The web chat is not open in a tab of its Chrome.' }
  // The tab the user uses, not one Light Code opened for its questions.
  const [tab] = [...readings].sort((a, b) => Number(a.opened) - Number(b.opened) || b.usedAt - a.usedAt || Number(b.visible) - Number(a.visible))
  const { picked, sent } = tab!
  const shown = tab!.shown.map((label) => (picked !== undefined && plain(label) === plain(picked.now) ? picked.was : label))
  for (const loosely of [false, true]) {
    const models = [...new Set(shown.flatMap((label) => modelShown(label, setup, loosely) ?? []))]
    if (models.length === 1) return { model: models[0]! }
    // Several on show and nothing saying which is on: not a guess to make.
    if (models.length > 1) break
  }
  if (sent !== undefined) {
    // The picker says the same as when that message went, or there is none to say anything: it is still that model.
    const now = shown.find((label) => sent.shown.some((then) => plain(then) === plain(label)))
    if (now !== undefined) return { model: sent.model, label: now }
    if (shown.length === 0) return { model: sent.model }
  }
  const words = shown.find(looksLikeModel)
  // The model is chosen in that very picker: what it says is the name to choose.
  if (setup.modelPlace?.in === 'page' && words !== undefined) return { model: words }
  if (shown.length === 0) return { problem: 'The page shows no model picker, and no message has been sent there since it was opened.' }
  return { problem: `The page shows "${shown[0]!}", and which model that is, is not known yet. Send any message there once, or press Find models.` }
}

/** Reads the model selected on the web chat page. Opens no tab, sends nothing, and changes nothing the user sees. */
export async function pageModel(chrome: ChromeAccess, setup: WebChatSetup): Promise<FollowedModel> {
  if (!propertyNames(chrome.schema('evaluate_script')).includes('pageId')) return { problem: 'This Chrome DevTools MCP server is too old to look at a tab without selecting it.' }
  const origin = new URL(setup.pageUrl).origin
  const listed = await chrome.call('list_pages', {})
  if (listed.isError) throw new Error(listed.text.slice(0, 300))
  const tabs = pagesIn(listed.text).filter((page) => sameOrigin(page.url, origin)).slice(0, 8)
  const readings = await Promise.all(
    tabs.map(async (tab): Promise<PageReading[]> => {
      try {
        const watched = await runScript(chrome, watchScript(origin, undefined), tab.id)
        const read = watched['ok'] === true ? await runScript(chrome, readPageModelScript(origin, setup), tab.id) : {}
        return read['ok'] === true ? [read as unknown as PageReading] : []
      } catch {
        // Between two pages, or closed meanwhile.
        return []
      }
    }),
  )
  if (tabs.length > 0 && readings.flat().length === 0) return { problem: 'The web chat page could not be read just now.' }
  return decidePageModel(readings.flat(), setup)
}

/** Where the site's own tabs share what Light Code picked for one chat, since the site may share the choice too. */
const PICKED = '__lcPicked'

const pickedWatch = `
  const pickedNow = () => { try { return JSON.parse(localStorage.getItem('${PICKED}') || 'null') || undefined } catch { return undefined } }
  // The user picking the same model themselves makes it theirs.
  if (!window.__lcPickedWatch) {
    window.__lcPickedWatch = true
    document.addEventListener('click', (e) => {
      const picked = pickedNow()
      if (!e.isTrusted || !picked || !(e.target instanceof Element)) return
      const option = e.target.closest('[role="option"], [role^="menuitem"], [role="radio"], li, button, [data-value]') || e.target
      if (plain(first(option)) === plain(picked.now)) { try { localStorage.removeItem('${PICKED}') } catch {} }
    }, true)
    document.addEventListener('change', (e) => { if (e.isTrusted && e.target instanceof HTMLSelectElement) { try { localStorage.removeItem('${PICKED}') } catch {} } }, true)
  }`

export function readPageModelScript(origin: string, setup: WebChatSetup): string {
  const picker = setup.modelPlace?.in === 'page' ? setup.modelPlace.picker : undefined
  const address = new URL(backendOf({ ...setup, modelPlace: undefined }))
  // Where the address is what names the model: what stands before and after it there.
  const parts = setup.modelPlace?.in === 'url' ? address.pathname.split(setup.modelPlace.text) : []
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false }
  ${pickerParts(picker, pickerNames(setup))}
  ${pickedWatch}
  const state = window.__lcWebChat || (window.__lcWebChat = { headers: {} })
  if (!state.watchUrl) state.watchUrl = ${JSON.stringify(address.href)}
  state.modelAt = ${JSON.stringify(setup.modelPlace?.in === 'body' ? setup.modelPlace.path : null)}
  state.modelUrl = ${JSON.stringify(parts.length === 2 ? { origin: address.origin, before: parts[0], after: parts[1] } : null)}
  state.pickerNow = () => chosenNow()
  let opened = false
  try { opened = sessionStorage.getItem('__lcOpened') === '1' } catch {}
  return { ok: true, shown: state.pickerNow(), sent: state.pageModel, picked: pickedNow(), opened, visible: document.visibilityState === 'visible', usedAt: state.usedAt || 0 }
}`
}

/** The words on the picker now, for telling a choice made for one chat from the user's own. */
export function pickerNowScript(origin: string, picker?: string, names: readonly string[] = []): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false }
  ${pickerParts(picker, names)}
  return { ok: true, shown: chosenNow() }
}`
}

/** Remembers in the page that `now` was picked for one chat and the user had `was`; without them, that it is the user's. */
export function rememberPickScript(origin: string, picker?: string, picked?: { was: string; now: string }): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false }
  ${pickerParts(picker)}
  ${pickedWatch}
  const made = ${JSON.stringify(picked ?? null)}
  try {
    const before = pickedNow()
    // One chat's choice over another's: the user's is still the one before both.
    if (made) localStorage.setItem('${PICKED}', JSON.stringify({ was: before && plain(before.now) === plain(made.was) ? before.was : made.was, now: made.now }))
    else localStorage.removeItem('${PICKED}')
  } catch {}
  return { ok: true }
}`
}
