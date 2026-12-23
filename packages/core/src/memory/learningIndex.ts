import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import type { VectorIndexWriter, VectorSearcher } from '../rag/vectorStore.js'
import { ensureCollectionRebuilding } from '../rag/rebuildCollection.js'
import { writeFileAtomically } from '../usage/events.js'

/**
 * The memory's learnings, searchable by meaning (asked for: "whenever agent wants to learn something ... it should be
 * stored with embeddings in local qdrant if open search is not setup, if opensearch is available it should be used.
 * whenever agent tries to get info to answer user query, these learnings should be searched too").
 *
 * **The memory files stay the record** (`store.ts`): this is an index over them, rebuilt from them, so a store that is
 * cleared, changed or unreachable costs only search by meaning - word matching takes over - and never a learning. One
 * collection per person on the chosen store, every codebase's learnings and the ones that apply everywhere in it, told
 * apart by `project` (the codebase's key, or `everywhere`) and filtered in the engine. Only learnings whose text is new
 * or changed are embedded; the manifest beside the personal memory file records what was.
 */

/** The `project` value of a learning that applies everywhere. */
export const EVERYWHERE = 'everywhere'

export interface LearningEmbedder {
  readonly dimensions: number
  embedBatch(texts: readonly string[], signal?: AbortSignal): Promise<number[][]>
}

export interface LearningIndexOptions {
  embedder: LearningEmbedder
  /** The embedding model, so a changed model re-embeds everything. */
  model: string
  writer: VectorIndexWriter
  searcher: VectorSearcher
  collection: string
  owner: string
  /** Which store this is (its id), so a change of store re-embeds into the new one. */
  storeKey: string
  manifestFile: string
}

/** A learning as indexed: its stable path, its text, and the codebase key (or `everywhere`). */
export interface IndexedLearning {
  path: string
  text: string
  project: string
}

interface Manifest {
  key: string
  entries: Record<string, { hash: string; project: string }>
}

const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16)

/** The collection for a person's learnings: lower case, as OpenSearch requires. */
export function learningCollection(owner: string): string {
  const slug = owner.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'me'
  return `light-code-learnings-${slug}`
}

/** A learning's path in the index: stable while it lives, so a changed text replaces it. */
export const learningPath = (project: string, id: string): string => `learning/${project}/${id}`

export class LearningIndex {
  constructor(private readonly options: LearningIndexOptions) {}

  private get key(): string {
    return JSON.stringify([this.options.storeKey, this.options.collection, this.options.model, this.options.embedder.dimensions])
  }

  private async readManifest(): Promise<Manifest> {
    try {
      const parsed = JSON.parse(await fs.readFile(this.options.manifestFile, 'utf8')) as Manifest
      if (parsed.key === this.key && parsed.entries !== null && typeof parsed.entries === 'object') return parsed
    } catch {
      // None yet.
    }
    return { key: this.key, entries: {} }
  }

  /**
   * Brings the index in line with these learnings - every one of the projects named - embedding only new and changed
   * texts and removing what was deleted from them. Learnings of other codebases are left alone.
   */
  async sync(learnings: readonly IndexedLearning[], projects: readonly string[], signal?: AbortSignal): Promise<{ embedded: number; removed: number }> {
    const manifest = await this.readManifest()
    const fresh = Object.keys(manifest.entries).length === 0
    const wanted = new Map(learnings.map((learning) => [learning.path, learning]))
    const changed = learnings.filter((learning) => manifest.entries[learning.path]?.hash !== hashOf(learning.text))
    const gone = Object.entries(manifest.entries)
      .filter(([entryPath, entry]) => projects.includes(entry.project) && !wanted.has(entryPath))
      .map(([entryPath]) => entryPath)
    if (changed.length === 0 && gone.length === 0) return { embedded: 0, removed: 0 }
    if (fresh || changed.length > 0) await ensureCollectionRebuilding(this.options.writer, this.options.collection, this.options.embedder.dimensions, signal === undefined ? {} : { signal })
    if (changed.length > 0) {
      const vectors = await this.options.embedder.embedBatch(changed.map((learning) => learning.text), signal)
      await this.options.writer.upsert(
        this.options.collection,
        changed.map((learning, index) => ({
          id: learning.path,
          path: learning.path,
          text: learning.text,
          startLine: 0,
          endLine: 0,
          vector: vectors[index] ?? [],
          owner: this.options.owner,
          project: learning.project,
        })),
        signal,
      )
    }
    if (gone.length > 0) await this.options.writer.deleteByPaths(this.options.collection, gone, signal)
    // Re-read and merged: another chat may have indexed meanwhile.
    const latest = await this.readManifest()
    for (const learning of changed) latest.entries[learning.path] = { hash: hashOf(learning.text), project: learning.project }
    for (const entryPath of gone) delete latest.entries[entryPath]
    await fs.mkdir(path.dirname(this.options.manifestFile), { recursive: true })
    await writeFileAtomically(this.options.manifestFile, JSON.stringify(latest))
    return { embedded: changed.length, removed: gone.length }
  }

  /** The learnings of these projects closest in meaning to the query, best first. */
  async search(vector: readonly number[], projects: readonly string[], size: number, signal?: AbortSignal): Promise<{ path: string; score: number; similarity: number }[]> {
    const hits = await this.options.searcher.searchByVector(this.options.collection, vector, {
      size,
      project: { names: projects, includeUnlabelled: false },
      ...(signal !== undefined ? { signal } : {}),
    })
    return hits.map((hit) => ({ path: hit.path, score: hit.score, similarity: cosineOf(this.options.searcher.kind, hit.score) }))
  }
}

/**
 * A hit's score as cosine similarity, so one threshold means the same on every store: Qdrant's collections are made with
 * Cosine and score with it; OpenSearch's knn_vector (default l2) and Chroma both give 1 / (1 + squared distance), which
 * for the normalised vectors embedders produce is 1 / (3 - 2 cos).
 */
export function cosineOf(kind: string, score: number): number {
  if (kind === 'qdrant') return score
  if (!(score > 0)) return -1
  return 1 - (1 / score - 1) / 2
}
