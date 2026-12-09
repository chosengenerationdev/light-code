import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { VectorDocument, VectorIndexWriter } from '../rag/vectorStore.js'
import { parseFrontmatter } from './index.js'

/**
 * Skills read from a vector-store index, for this user's agent only and never changed here (asked for: "provide a way
 * to configure readonly skills, it could be another folder, or a shared folder or another index from opensearch (could
 * be a different connection too) ... user should not be able to modify them").
 *
 * An index is mirrored into a folder of its own under Light Code's storage, which then joins the skill search path as a
 * read-only extra - exactly as a bucket folder does - so the loader, the tab, search_docs and the prompt need nothing new.
 * The folder is this host's cache: each sync rewrites it from the index and removes what the index no longer has. Its
 * files are marked read-only on disk, and the panel editor refuses to save in it.
 *
 * The documents are read in the shape team skills are published in (`rag/teamSkills.ts`: path `skill:<name>`, text
 * "name, description, blank line, body"), or a document whose text is a whole skill file with frontmatter, or plain
 * text named by its path. `always: true` is never carried over: a skill from an index nobody here reviewed must not put
 * itself into every prompt.
 */
export interface ReadOnlySkillIndex {
  /** A connection in Settings → Search (`vectorStores`). */
  storeId: string
  /** The index or collection holding the skills. */
  index: string
}

export interface ReadOnlySkillFile {
  name: string
  file: string
  text: string
}

export interface ReadOnlySyncResult {
  skills: number
  /** Names held by more than one owner: the first by owner is kept. */
  duplicates: string[]
  at: number
}

/** The folder an index is mirrored into: one per connection and index, under `root`. */
export function readOnlyIndexFolder(root: string, source: ReadOnlySkillIndex): string {
  const digest = createHash('sha256').update(`${source.storeId}\u0000${source.index}`).digest('hex').slice(0, 10)
  const slug = `${source.storeId}-${source.index}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return path.join(root, 'readonly-skills', `${slug || 'index'}-${digest}`)
}

function nameOf(document: VectorDocument): string {
  if (document.path.startsWith('skill:')) return document.path.slice('skill:'.length).trim()
  const base = document.path.split(/[\\/]/).pop() ?? document.path
  return base.replace(/\.(md|markdown|txt)$/i, '').trim()
}

function fileName(name: string): string {
  // Characters Windows refuses in a file name, and control characters (code points below 32).
  const plain = [...name].map((c) => (c.charCodeAt(0) < 32 ? '-' : c)).join('')
  const safe = plain.replace(/[<>:"/\\|?*]+/g, '-').replace(/^[.\s-]+|[.\s]+$/g, '').slice(0, 80)
  return `${safe || 'skill'}.md`
}

/** One skill file per name, from an index's documents (pure: no disk, no network). */
export function skillFilesFromDocuments(documents: readonly VectorDocument[], sourceLabel: string): { files: ReadOnlySkillFile[]; duplicates: string[] } {
  // A skill split into chunks (a codebase-style index) is put back together in line order.
  const groups = new Map<string, { name: string; owner: string; parts: VectorDocument[] }>()
  for (const document of documents) {
    const name = nameOf(document)
    if (name === '' || document.text.trim() === '') continue
    const owner = document.owner ?? ''
    const key = `${name.toLowerCase()}\u0000${owner}`
    const group = groups.get(key) ?? { name, owner, parts: [] }
    group.parts.push(document)
    groups.set(key, group)
  }
  const byName = new Map<string, { name: string; owner: string; parts: VectorDocument[] }[]>()
  for (const group of groups.values()) {
    const list = byName.get(group.name.toLowerCase()) ?? []
    list.push(group)
    byName.set(group.name.toLowerCase(), list)
  }
  const files: ReadOnlySkillFile[] = []
  const duplicates: string[] = []
  const usedFiles = new Set<string>()
  for (const list of [...byName.values()].sort((a, b) => a[0]!.name.localeCompare(b[0]!.name))) {
    list.sort((a, b) => a.owner.localeCompare(b.owner))
    if (list.length > 1) duplicates.push(list[0]!.name)
    const chosen = list[0]!
    const text = chosen.parts
      .sort((a, b) => a.startLine - b.startLine)
      .map((part) => part.text)
      .join('\n')
    let description: string
    let body = text
    if (/^---\r?\n/.test(text)) {
      const parsed = parseFrontmatter(text)
      description = parsed.description ?? ''
      body = parsed.body
    } else {
      const lines = text.split(/\r?\n/)
      // Team-skill shape: the name, the description, a blank line, the body.
      if ((lines[0] ?? '').trim() === chosen.name && lines.length >= 2) {
        description = (lines[1] ?? '').trim()
        body = lines.slice(lines[2]?.trim() === '' ? 3 : 2).join('\n')
      } else {
        description = (lines.find((line) => line.trim() !== '') ?? '').replace(/^#+\s*/, '').trim().slice(0, 200)
      }
    }
    if (description === '') description = `Read-only skill "${chosen.name}" from ${sourceLabel}.`
    let file = fileName(chosen.name)
    for (let n = 2; usedFiles.has(file.toLowerCase()); n++) file = fileName(`${chosen.name}-${String(n)}`)
    usedFiles.add(file.toLowerCase())
    const header = [
      '---',
      `name: ${chosen.name.replace(/\s*\n\s*/g, ' ')}`,
      `description: ${description.replace(/\s*\n\s*/g, ' ')}`,
      ...(chosen.owner !== '' ? [`author: ${chosen.owner}`] : []),
      `readonly: ${sourceLabel.replace(/\s*\n\s*/g, ' ')}`,
      '---',
      '',
    ].join('\n')
    files.push({ name: chosen.name, file, text: `${header}${body.trimStart()}` })
  }
  return { files, duplicates }
}

async function writable(file: string): Promise<void> {
  await fs.chmod(file, 0o644).catch(() => undefined)
}

/**
 * Reads the whole index and rewrites the folder from it. Throws when the index cannot be read, leaving the folder as
 * it was: the last good copy keeps working through a network blip.
 */
export async function syncReadOnlyIndex(options: {
  writer: Pick<VectorIndexWriter, 'scan'>
  source: ReadOnlySkillIndex
  folder: string
  sourceLabel: string
  signal?: AbortSignal
}): Promise<ReadOnlySyncResult> {
  const documents: VectorDocument[] = []
  let cursor: unknown
  for (let page = 0; page < 200; page++) {
    const result = await options.writer.scan(options.source.index, {
      pageSize: 200,
      ...(cursor !== undefined ? { cursor } : {}),
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
    })
    documents.push(...result.documents)
    if (result.next === undefined) break
    cursor = result.next
    if (documents.length > 20_000) break
  }
  const { files, duplicates } = skillFilesFromDocuments(documents, options.sourceLabel)
  await fs.mkdir(options.folder, { recursive: true })
  const keep = new Set(files.map((file) => file.file.toLowerCase()))
  for (const existing of await fs.readdir(options.folder).catch(() => [] as string[])) {
    if (existing.toLowerCase().endsWith('.md') && !keep.has(existing.toLowerCase())) {
      const full = path.join(options.folder, existing)
      await writable(full)
      await fs.rm(full, { force: true })
    }
  }
  for (const file of files) {
    const full = path.join(options.folder, file.file)
    const before = await fs.readFile(full, 'utf8').catch(() => undefined)
    if (before === file.text) continue
    await writable(full)
    await fs.writeFile(full, file.text, 'utf8')
    // Read-only on disk too: an editor opening it says so before anybody types.
    await fs.chmod(full, 0o444).catch(() => undefined)
  }
  return { skills: files.length, duplicates, at: Date.now() }
}
