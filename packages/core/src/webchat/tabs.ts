import { explainChromeError, pagesIn, propertyNames, runScript, sameOrigin, selectWebChatPage, WebChatStillAnswering, type ChromeAccess } from './chrome.js'

/**
 * Several chats on one web chat at the same time - reported: "it can be used with only one chat at a time". A question
 * typed into the chat window needs a tab to itself, since it opens a new conversation in it; questions sent as requests of
 * their own (`askScript`) can share one. So each takes a lease on a tab, kept in the tab itself: the chats asking may be
 * different programs, each with its own Chrome DevTools server on the same Chrome. With no tab free, another is opened.
 *
 * A lease lasts a minute and a half and is renewed while its question runs, so a chat that died holds nothing for long.
 */

export type TabUse = 'window' | 'direct'

const LEASE_MS = 90_000
const RENEW_MS = 25_000
/** An answer still being written when its question was given up on: the tab is left to finish it (`read_web_chat`). */
const UNFINISHED_MS = 10 * 60_000

/** Takes, renews or (`ms` 0) gives up a lease. One run of a script is never interrupted by another, so two cannot both win. */
export function leaseScript(origin: string, use: TabUse, id: string, ms: number, opened = false): string {
  return `async () => {
  if (location.origin !== ${JSON.stringify(origin)}) return { ok: false, claimed: false }
  const id = ${JSON.stringify(id)}, use = ${JSON.stringify(use)}, ms = ${String(ms)}, now = Date.now()
  let leases = {}
  // Kept through the page being opened again, and gone with the tab.
  try { leases = JSON.parse(sessionStorage.getItem('__lcLeases') || '{}') } catch { leases = window.__lcLeases || {} }
  for (const key of Object.keys(leases)) if (!(leases[key].until > now)) delete leases[key]
  const others = Object.keys(leases).filter((key) => key !== id).map((key) => leases[key].use)
  const claimed = ms === 0 || (use === 'window' ? others.length === 0 : !others.includes('window'))
  if (ms === 0) delete leases[id]
  else if (claimed) leases[id] = { use, until: now + ms }
  window.__lcLeases = leases
  try {
    sessionStorage.setItem('__lcLeases', JSON.stringify(leases))
    ${opened ? "sessionStorage.setItem('__lcOpened', '1')" : ''}
  } catch {}
  return { ok: true, claimed }
}`
}

const opened = new Map<string, Set<number>>()
/** A server too old to say which tab a script runs on: its questions go one at a time. */
const oneAtATime = new Map<string, Promise<void>>()

async function claim(chrome: ChromeAccess, origin: string, pageId: number, use: TabUse, id: string, isOpened: boolean): Promise<boolean> {
  try {
    return (await runScript(chrome, leaseScript(origin, use, id, LEASE_MS, isOpened), pageId))['claimed'] !== false
  } catch {
    // Between two pages, or not answering: another tab is taken.
    return false
  }
}

async function takeTab(chrome: ChromeAccess, pageUrl: string, use: TabUse, id: string): Promise<{ pageId: number; isNew: boolean }> {
  const origin = new URL(pageUrl).origin
  const ours = opened.get(chrome.server) ?? new Set<number>()
  opened.set(chrome.server, ours)
  const listed = await chrome.call('list_pages', {})
  if (listed.isError) throw new Error(`Chrome could not start: ${explainChromeError(listed.text)}`)
  const pages = pagesIn(listed.text).filter((page) => sameOrigin(page.url, origin))
  // Typing goes to a tab opened for it where there is one, not over what the user has on screen; a request of its own is
  // best sent from the tab the user signed in with.
  const rank = (page: { id: number; selected: boolean }): number => (ours.has(page.id) === (use === 'window') ? 0 : 2) + (page.selected ? 0 : 1)
  for (const page of [...pages].sort((a, b) => rank(a) - rank(b))) if (await claim(chrome, origin, page.id, use, id, false)) return { pageId: page.id, isNew: false }

  const before = new Set(pages.map((page) => page.id))
  for (let tries = 0; tries < 3; tries += 1) {
    // Behind the tab the user is on, when it is an extra one.
    const behind = pages.length > 0 && propertyNames(chrome.schema('new_page')).includes('background')
    const made = await chrome.call('new_page', { url: pageUrl, ...(behind ? { background: true } : {}) })
    if (made.isError) throw new Error(`Chrome could not open ${pageUrl}: ${explainChromeError(made.text)}`)
    let now = pagesIn(made.text)
    if (now.length === 0) now = pagesIn((await chrome.call('list_pages', {})).text)
    const fresh = now.filter((page) => sameOrigin(page.url, origin) && !before.has(page.id)).reverse()
    for (const page of fresh) {
      if (!(await claim(chrome, origin, page.id, use, id, true))) continue
      ours.add(page.id)
      return { pageId: page.id, isNew: true }
    }
  }
  throw new Error('Every tab of the web chat is in use and no other could be opened. Check that you are signed in to it in Chrome, then ask again.')
}

/** Runs one question in a tab leased to it. `isNew`: just opened, so already a new conversation. */
export async function inTab<T>(chrome: ChromeAccess, pageUrl: string, use: TabUse, work: (pageId: number | undefined, isNew: boolean) => Promise<T>): Promise<T> {
  if (!propertyNames(chrome.schema('evaluate_script')).includes('pageId')) {
    const before = oneAtATime.get(chrome.server) ?? Promise.resolve()
    const turn = before.then(async () => work(await selectWebChatPage(chrome, pageUrl), false))
    oneAtATime.set(chrome.server, turn.then(() => undefined, () => undefined))
    return turn
  }
  const origin = new URL(pageUrl).origin
  const id = `${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`
  const { pageId, isNew } = await takeTab(chrome, pageUrl, use, id)
  const lease = (ms: number): Promise<unknown> => runScript(chrome, leaseScript(origin, use, id, ms), pageId).catch(() => undefined)
  const renewing = setInterval(() => void lease(LEASE_MS), RENEW_MS)
  renewing.unref?.()
  let after = 0
  try {
    return await work(pageId, isNew)
  } catch (error) {
    if (error instanceof WebChatStillAnswering) after = UNFINISHED_MS
    throw error
  } finally {
    clearInterval(renewing)
    await lease(after)
  }
}

/** Chrome refusing because another program's server started it: that one has to be asked instead. */
export function isHeldElsewhere(error: unknown): boolean {
  return /already running for/i.test(error instanceof Error ? error.message : String(error))
}
