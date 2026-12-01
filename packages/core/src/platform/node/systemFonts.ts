import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * The font families installed on this machine, for Settings -> Appearance (asked for: "choose custom font based on
 * available fonts in the system").
 *
 * Read from the font files themselves - each file's `name` table - rather than by asking another program. A browser's
 * `queryLocalFonts()` is refused inside VS Code's webview and asks a permission question in Fire Code's; PowerShell or
 * `reg.exe` would be a process start that managed machines watch for (the reason the directory lookup moved to Rust).
 * Only each file's table directory and name table are read, so a full Windows font folder takes well under a second;
 * the answer is kept for ten minutes.
 */
const FONT_FILE = /\.(?:ttf|otf|ttc|otc)$/i
const MAX_FILES = 4000
let cached: { at: number; families: string[] } | undefined

export function systemFontFolders(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string[] {
  const home = os.homedir()
  if (platform === 'win32') {
    const windir = env['WINDIR'] ?? env['SystemRoot'] ?? 'C:\\Windows'
    const local = env['LOCALAPPDATA'] ?? path.join(home, 'AppData', 'Local')
    return [path.join(windir, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')]
  }
  if (platform === 'darwin') return ['/System/Library/Fonts', '/Library/Fonts', path.join(home, 'Library', 'Fonts')]
  return ['/usr/share/fonts', '/usr/local/share/fonts', path.join(home, '.fonts'), path.join(home, '.local', 'share', 'fonts')]
}

export async function listSystemFonts(folders: readonly string[] = systemFontFolders()): Promise<string[]> {
  if (cached !== undefined && Date.now() - cached.at < 10 * 60_000) return cached.families
  const files: string[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (files.length >= MAX_FILES || depth > 4) return
    const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (files.length >= MAX_FILES) return
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full, depth + 1)
      else if (FONT_FILE.test(entry.name)) files.push(full)
    }
  }
  for (const folder of folders) await walk(folder, 0)

  const families = new Set<string>()
  for (let i = 0; i < files.length; i += 32) {
    const names = await Promise.all(files.slice(i, i + 32).map((file) => familiesInFile(file).catch(() => [] as string[])))
    for (const list of names) for (const name of list) families.add(name)
  }
  const sorted = [...families].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  cached = { at: Date.now(), families: sorted }
  return sorted
}

/** The family names in one font file (a collection holds several fonts). */
export async function familiesInFile(file: string): Promise<string[]> {
  const handle = await fs.open(file, 'r')
  try {
    const read = async (position: number, length: number): Promise<Buffer> => {
      const buffer = Buffer.alloc(length)
      const { bytesRead } = await handle.read(buffer, 0, length, position)
      return buffer.subarray(0, bytesRead)
    }
    const head = await read(0, 12)
    if (head.length < 12) return []
    const tag = head.toString('latin1', 0, 4)
    const offsets: number[] = []
    if (tag === 'ttcf') {
      const count = Math.min(head.readUInt32BE(8), 64)
      const table = await read(12, count * 4)
      for (let n = 0; n + 4 <= table.length; n += 4) offsets.push(table.readUInt32BE(n))
    } else offsets.push(0)
    const out = new Set<string>()
    for (const offset of offsets) {
      const name = await familyAt(read, offset)
      if (name !== undefined) out.add(name)
    }
    return [...out]
  } finally {
    await handle.close()
  }
}

async function familyAt(read: (position: number, length: number) => Promise<Buffer>, offset: number): Promise<string | undefined> {
  const header = await read(offset, 12)
  if (header.length < 12) return undefined
  const tables = Math.min(header.readUInt16BE(4), 200)
  const directory = await read(offset + 12, tables * 16)
  let nameOffset: number | undefined
  let nameLength = 0
  for (let n = 0; n + 16 <= directory.length; n += 16) {
    if (directory.toString('latin1', n, n + 4) === 'name') {
      nameOffset = directory.readUInt32BE(n + 8)
      nameLength = directory.readUInt32BE(n + 12)
      break
    }
  }
  if (nameOffset === undefined || nameLength < 6 || nameLength > 1_000_000) return undefined
  return familyFromNameTable(await read(nameOffset, nameLength))
}

/**
 * The family a font is chosen by in CSS: the typographic family (name ID 16) when there is one, else the family (1).
 * English (US) Windows-platform records are preferred, then any Unicode record, then Macintosh Roman.
 */
export function familyFromNameTable(table: Buffer): string | undefined {
  if (table.length < 6) return undefined
  const count = table.readUInt16BE(2)
  const storage = table.readUInt16BE(4)
  let best: { id: number; rank: number; text: string } | undefined
  for (let n = 0; n < count; n++) {
    const at = 6 + n * 12
    if (at + 12 > table.length) break
    const platform = table.readUInt16BE(at)
    const encoding = table.readUInt16BE(at + 2)
    const language = table.readUInt16BE(at + 4)
    const id = table.readUInt16BE(at + 6)
    const length = table.readUInt16BE(at + 8)
    const start = storage + table.readUInt16BE(at + 10)
    if ((id !== 1 && id !== 16) || start + length > table.length) continue
    let text: string | undefined
    let rank = 0
    if (platform === 3 || platform === 0) {
      const bytes = Buffer.from(table.subarray(start, start + length))
      text = bytes.swap16().toString('utf16le')
      rank = platform === 3 && (encoding === 1 || encoding === 10) && language === 0x409 ? 3 : 2
    } else if (platform === 1 && encoding === 0) {
      text = table.toString('latin1', start, start + length)
      rank = 1
    }
    // Control characters, quotes and anything that could end a CSS declaration.
    const clean = text === undefined ? undefined : [...text].filter((c) => c.charCodeAt(0) >= 32 && !'"\\;{}<>'.includes(c)).join('').trim()
    if (clean === undefined || clean === '' || clean.length > 100) continue
    const better = best === undefined || id > best.id || (id === best.id && rank > best.rank)
    if (better) best = { id, rank, text: clean }
  }
  // Symbol and hidden fonts start with a dot or @ on some systems (vertical CJK variants): not chosen by name.
  if (best === undefined || best.text.startsWith('@') || best.text.startsWith('.')) return undefined
  return best.text
}
