import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { MailStore } from './mailStore.js'
import { syncMail, type HarvestedMessage } from './mailSync.js'
import { OFFICE_WORKER_SOURCE } from './workerSource.js'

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

test('the worker reads to a time budget, a share per folder, without copying its results on every message', () => {
  const harvest = OFFICE_WORKER_SOURCE.slice(OFFICE_WORKER_SOURCE.indexOf('function Invoke-OutlookHarvest'))
  const body = harvest.slice(0, harvest.indexOf('\nfunction ', 10))
  expect(body).toContain('$Request.budgetMs')
  expect(body).toContain('$folderDeadline')
  expect(body).toContain('incomplete = ')
  expect(body).not.toMatch(/\$harvested \+=/)
})
