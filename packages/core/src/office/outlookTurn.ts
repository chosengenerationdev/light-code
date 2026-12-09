import { promises as fs } from 'node:fs'
import path from 'node:path'

/**
 * One Outlook request at a time on this computer, whichever Light Code asks (reported from Fire Code: Outlook "not
 * good" and folders not found with many chats open).
 *
 * Every Fire Code chat is its own host with its own Outlook helper, and so is every VS Code window. Outlook answers COM
 * one call at a time; several helpers walking a mailbox at once made it refuse as busy, the walks ran past their time
 * limit, and the folder list came back empty. A lock file, created with `wx` (one winner), makes them take turns.
 * The holder writes its process id; a lock whose process is gone, or older than the longest a request may take, is
 * taken over - a crashed chat must never stop Outlook working everywhere else.
 */
export interface TurnOptions {
  /** How long to wait for the turn before giving up. */
  waitMs: number
  /** A lock older than this is a request that hung or a host that died; it is taken over. */
  staleMs: number
  /** For tests: whether a process id is still running. */
  alive?: (pid: number) => boolean
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM: it exists, owned by someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export class TurnBusyError extends Error {}

export async function withOutlookTurn<T>(dir: string, label: string, options: TurnOptions, work: () => Promise<T>): Promise<T> {
  const file = path.join(dir, 'outlook-turn.lock')
  const alive = options.alive ?? running
  const deadline = Date.now() + options.waitMs
  await fs.mkdir(dir, { recursive: true })
  let held: string | undefined
  for (;;) {
    const token = `${String(process.pid)} ${String(Date.now())} ${Math.random().toString(36).slice(2)}`
    try {
      await fs.writeFile(file, `${token}\n${label}\n`, { flag: 'wx' })
      held = token
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    // Someone holds it: is it still a live, recent request?
    try {
      const [first = '', holderLabel = ''] = (await fs.readFile(file, 'utf8')).split('\n')
      const [pid, at] = first.split(' ').map(Number)
      const dead = pid === undefined || !Number.isFinite(pid) || !alive(pid)
      const old = at === undefined || !Number.isFinite(at) || Date.now() - at > options.staleMs
      if (dead || old) {
        await fs.rm(file, { force: true })
        continue
      }
      if (Date.now() > deadline) {
        throw new TurnBusyError(
          `Another Light Code chat or window on this computer is still using Outlook (${holderLabel || 'a request'}), so this one waited ${String(Math.round(options.waitMs / 1000))}s and gave up. Try again in a moment.`,
        )
      }
    } catch (error) {
      if (error instanceof TurnBusyError) throw error
      // It went away between the two reads: try again at once.
      continue
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  try {
    return await work()
  } finally {
    // Only our own lock: one taken over because ours was judged stale is somebody else's now.
    const now = await fs.readFile(file, 'utf8').catch(() => '')
    if (now.startsWith(held)) await fs.rm(file, { force: true }).catch(() => undefined)
  }
}
