import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { folderTreeOrder } from '../tools/office.js'

import { MailStore } from './mailStore.js'
import { syncMail, type HarvestedMessage } from './mailSync.js'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/*
 * Reported: "Outlook did not answer within 60 secs, there is no security prompt ... it did scan fine for me". A
 * mailbox read from the server (no local cache) cannot be read in one request, so the harvest now stops at a time
 * budget and names the folders it did not finish - and those must not be taken for folders with no history left.
 */
let dir: string
let store: MailStore
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-harvest-'))
  store = new MailStore(dir)
})
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true })
})

const message = (id: string, at: string, folder: string): HarvestedMessage => ({
  id,
  subject: `job ${id}`,
  sender: 'x@example.invalid',
  receivedAt: new Date(at).getTime(),
  folder,
  preview: '',
})

test('a folder the time ran out in is not recorded as having no history left', async () => {
  // First pass: both folders get their newest mail, so each has a mark to walk back from.
  await syncMail({
    store,
    folders: ['Inbox', 'Alerts'],
    harvest: async () => ({ messages: [message('a', '2026-12-01T10:00:00', 'Inbox'), message('b', '2026-12-01T10:00:00', 'Alerts')], truncated: false }),
  })
  // Second pass: the backward read ran out of time before Alerts gave anything.
  let call = 0
  const result = await syncMail({
    store,
    folders: ['Inbox', 'Alerts'],
    harvest: async () => {
      call += 1
      return call === 1
        ? { messages: [], truncated: false }
        : { messages: [message('c', '2026-11-01T10:00:00', 'Inbox')], truncated: true, incomplete: ['Alerts'] }
    },
  })
  expect(result.more).toBe(true)
  expect(result.complete).not.toContain('Alerts')
  expect(await store.loadBackfillState()).not.toHaveProperty('Alerts')
})

/** The Rust helper's source (it was a PowerShell script until the user asked for none). */
const OFFICE = readFileSync(fileURLToPath(new URL('../../../../apps/sun/native/src/office.rs', import.meta.url)), 'utf8')
/** One method's body: from its `fn` line to the next method's. */
function method(name: string): string {
  const start = OFFICE.indexOf(`fn ${name}(`)
  const next = OFFICE.indexOf('\n    fn ', start + 10)
  return OFFICE.slice(start, next === -1 ? undefined : next)
}

test('the helper reads to a time budget, a share per folder, and says which folders it did not finish', () => {
  const body = method('outlook_harvest')
  expect(body).toContain('truthy(r, "budgetMs")')
  expect(body).toContain('folder_deadline')
  expect(body).toContain('"incomplete": incomplete')
})

describe("listing Outlook's folders on a slow mailbox", () => {
  const folders = method('outlook_folders')

  test('stops at the time it is given and says the list is partial, rather than answering with nothing', () => {
    expect(folders).toContain('truthy(r, "budgetMs")')
    expect(folders).toContain('"incomplete": incomplete')
  })

  test("walks breadth-first, so a partial list holds every mailbox's top levels", () => {
    expect(folders).toContain('VecDeque')
    expect(folders).toContain('queue.pop_front()')
  })

  test('leaves out Public Folders unless asked', () => {
    expect(folders).toContain('"ExchangeStoreType"')
    expect(folders).toContain('t == 2')
    expect(folders).toContain('publicFolders')
  })

  test('puts a breadth-first walk back into tree order: each folder followed by its own sub-folders', () => {
    const walked = [
      { path: 'me' },
      { path: 'me\\Inbox' },
      { path: 'me\\Inbox2' },
      { path: 'me\\Inbox\\Alerts' },
      { path: 'me\\Archive' },
    ]
    expect(folderTreeOrder(walked).map((folder) => folder.path)).toEqual(['me', 'me\\Archive', 'me\\Inbox', 'me\\Inbox\\Alerts', 'me\\Inbox2'])
  })
})
