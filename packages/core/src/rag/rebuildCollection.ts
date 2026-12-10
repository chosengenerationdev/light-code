import { CollectionWidthError, type VectorIndexWriter } from './vectorStore.js'

/**
 * Makes sure a collection exists at the embedding model's width, rebuilding it when it holds another width - for
 * indexes whose whole content can be made again from this computer: the tool and skill documentation, the codebase,
 * this person's own published skills.
 *
 * Reported: "Tool and skill search index not updated - Collection stores 1536-dimensional vectors, but the configured
 * embedding model produces 1024", again and again, after the embedding model was set to 1024 and even after the local
 * Qdrant's folder was emptied (it was still running, holding the old collection). The width is fixed when a collection
 * is made, and nothing ever made a new one, so the index stayed broken until somebody renamed it by hand.
 *
 * Only a collection Light Code created is deleted - each writer checks its ownership mark first and refuses otherwise,
 * so a name pointing at somebody else's collection is never touched. A store that cannot delete keeps the old error.
 *
 * Returns true when the collection was rebuilt, so a caller keeping its own record of what is already indexed starts
 * over (an empty collection with a record saying "done" would stay empty).
 */
export async function ensureCollectionRebuilding(
  writer: VectorIndexWriter,
  collection: string,
  dimensions: number,
  options: { signal?: AbortSignal; onRebuild?: (error: CollectionWidthError) => void } = {},
): Promise<boolean> {
  try {
    await writer.ensureCollection(collection, dimensions, options.signal)
    return false
  } catch (error) {
    if (!(error instanceof CollectionWidthError) || writer.deleteCollection === undefined) throw error
    options.onRebuild?.(error)
    await writer.deleteCollection(collection, options.signal)
    await writer.ensureCollection(collection, dimensions, options.signal)
    return true
  }
}
