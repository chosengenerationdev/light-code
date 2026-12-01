import { describe, expect, it } from 'vitest'
import { familyFromNameTable, listSystemFonts, systemFontFolders } from './systemFonts.js'

/** A name table with the given records (platform, encoding, language, name id, text). */
function nameTable(records: [number, number, number, number, string][]): Buffer {
  const strings = records.map(([platform, , , , text]) =>
    platform === 1 ? Buffer.from(text, 'latin1') : Buffer.from(text, 'utf16le').swap16(),
  )
  const header = Buffer.alloc(6 + records.length * 12)
  header.writeUInt16BE(0, 0)
  header.writeUInt16BE(records.length, 2)
  header.writeUInt16BE(header.length, 4)
  let offset = 0
  records.forEach(([platform, encoding, language, id], n) => {
    const at = 6 + n * 12
    const length = strings[n]?.length ?? 0
    header.writeUInt16BE(platform, at)
    header.writeUInt16BE(encoding, at + 2)
    header.writeUInt16BE(language, at + 4)
    header.writeUInt16BE(id, at + 6)
    header.writeUInt16BE(length, at + 8)
    header.writeUInt16BE(offset, at + 10)
    offset += length
  })
  return Buffer.concat([header, ...strings])
}

describe('reading a font family from its name table', () => {
  it('prefers the typographic family, and the English Windows record', () => {
    expect(
      familyFromNameTable(
        nameTable([
          [1, 0, 0, 1, 'Segoe UI Semibold'],
          [3, 1, 0x409, 1, 'Segoe UI Semibold'],
          [3, 1, 0x407, 16, 'Segoe UI Deutsch'],
          [3, 1, 0x409, 16, 'Segoe UI'],
        ]),
      ),
    ).toBe('Segoe UI')
  })

  it('falls back to Macintosh Roman, and refuses what could break out of a CSS value', () => {
    expect(familyFromNameTable(nameTable([[1, 0, 0, 1, 'Monaco']]))).toBe('Monaco')
    expect(familyFromNameTable(nameTable([[3, 1, 0x409, 1, 'Evil";} body{x']]))).toBe('Evil bodyx')
    expect(familyFromNameTable(nameTable([[3, 1, 0x409, 1, '@MS Gothic']]))).toBeUndefined()
  })
})

describe('the fonts on this machine', () => {
  it('lists the installed families (Windows always has Arial, Consolas and Segoe UI)', async () => {
    if (process.platform !== 'win32') return
    const families = await listSystemFonts(systemFontFolders())
    expect(families).toEqual(expect.arrayContaining(['Arial', 'Consolas', 'Segoe UI']))
    expect(new Set(families).size).toBe(families.length)
  })
})
