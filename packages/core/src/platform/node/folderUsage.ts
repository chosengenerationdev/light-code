import fs from 'node:fs/promises'
import path from 'node:path'

/** What a folder takes on disk, and the room on its drive. */
export interface FolderUsage {
  folder: string
  exists: boolean
  bytes: number
  files: number
  /** True when the walk stopped at its limit: `bytes` is then at least this much. */
  partial: boolean
  drive?: { total: number; available: number }
}

/**
 * Walks a folder summing its files' sizes (asked for: "how much space the local Qdrant is using"), a few directories at
 * a time, stopping at `maxEntries` so a huge folder answers quickly with a lower bound. Never follows a link out of it.
 * The drive's room comes from `statfs` where Node has it.
 */
export async function folderUsage(folder: string, maxEntries = 200_000): Promise<FolderUsage> {
  const out: FolderUsage = { folder, exists: false, bytes: 0, files: 0, partial: false }
  try {
    out.exists = (await fs.stat(folder)).isDirectory()
  } catch {
    return out
  }
  let seen = 0
  const queue: string[] = [folder]
  const work = async (): Promise<void> => {
    for (let dir = queue.shift(); dir !== undefined; dir = queue.shift()) {
      if (seen >= maxEntries) {
        out.partial = true
        return
      }
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
      seen += entries.length
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) queue.push(full)
        else if (entry.isFile()) {
          const size = await fs.stat(full).then((s) => s.size).catch(() => 0)
          out.bytes += size
          out.files += 1
        }
      }
    }
  }
  // A few walkers share the queue; one that finds it empty while another is still reading ends early, so walk again
  // until nothing is left.
  while (queue.length > 0 && !out.partial) await Promise.all(Array.from({ length: 8 }, work))
  const statfs = (fs as { statfs?: (p: string) => Promise<{ bsize: number; blocks: number; bavail: number }> }).statfs
  if (typeof statfs === 'function') {
    const s = await statfs(folder).catch(() => undefined)
    if (s !== undefined) out.drive = { total: s.blocks * s.bsize, available: s.bavail * s.bsize }
  }
  return out
}
