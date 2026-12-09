import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import type { VectorDocument } from '../rag/vectorStore.js'
import { loadSkills } from './index.js'
import { readOnlyIndexFolder, skillFilesFromDocuments, syncReadOnlyIndex } from './readOnlyIndex.js'

/**
 * Asked for: read-only skills from "another index from opensearch (could be a different connection too)", available to
 * this user's agent and not changeable. The index is mirrored into a folder the skill loader reads like any other.
 */
const doc = (over: Partial<VectorDocument>): VectorDocument => ({ id: 'x', text: '', path: '', startLine: 1, endLine: 1, vector: [], ...over })

describe('read-only skills from an index', () => {
  it('reads the team-skill shape, a whole skill file, and plain text; keeps one per name and never "always"', () => {
    const { files, duplicates } = skillFilesFromDocuments(
      [
        doc({ path: 'skill:deploy', owner: 'b.user', text: 'deploy\nHow we deploy\n\nStep one.' }),
        doc({ path: 'skill:deploy', owner: 'a.user', text: 'deploy\nHow we deploy (A)\n\nStep A.' }),
        doc({ path: 'skill:standards', text: '---\nname: standards\ndescription: Coding standards\nalways: true\n---\nUse tabs.' }),
        doc({ path: 'docs/review.md', text: '# Review checklist\nRead every diff.', startLine: 1 }),
        doc({ path: 'docs/review.md', text: 'Run the tests.', startLine: 3 }),
        doc({ path: 'skill:empty', text: '   ' }),
      ],
      'index org-skills on Shared',
    )
    expect(files.map((f) => f.name)).toEqual(['deploy', 'review', 'standards'])
    expect(duplicates).toEqual(['deploy'])
    expect(files[0]!.text).toContain('description: How we deploy (A)')
    expect(files[0]!.text).toContain('author: a.user')
    expect(files[0]!.text).toContain('Step A.')
    expect(files[1]!.text).toContain('description: Review checklist')
    expect(files[1]!.text).toMatch(/Read every diff\.\nRun the tests\./)
    expect(files[2]!.text).not.toContain('always')
    expect(files[2]!.text).toContain('Use tabs.')
  })

  it('mirrors the index into its own folder, read-only on disk, loadable, and follows deletions', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-ro-'))
    const source = { storeId: 'shared', index: 'org-skills' }
    const folder = readOnlyIndexFolder(root, source)
    let documents = [doc({ path: 'skill:deploy', text: 'deploy\nHow we deploy\n\nStep one.' }), doc({ path: 'skill:triage', text: 'triage\nHow we triage\n\nLook first.' })]
    const writer = { scan: async () => ({ documents }) }
    const first = await syncReadOnlyIndex({ writer, source, folder, sourceLabel: 'index org-skills on Shared' })
    expect(first.skills).toBe(2)
    const loaded = await loadSkills([folder])
    expect(loaded.skills.map((s) => [s.name, s.description])).toEqual([
      ['deploy', 'How we deploy'],
      ['triage', 'How we triage'],
    ])
    await expect(fs.writeFile(path.join(folder, 'deploy.md'), 'changed')).rejects.toThrow()
    documents = [documents[0]!]
    await syncReadOnlyIndex({ writer, source, folder, sourceLabel: 'index org-skills on Shared' })
    expect((await fs.readdir(folder)).sort()).toEqual(['deploy.md'])
    // An index that cannot be read leaves the last good copy.
    await expect(syncReadOnlyIndex({ writer: { scan: async () => Promise.reject(new Error('HTTP 503')) }, source, folder, sourceLabel: 'x' })).rejects.toThrow('503')
    expect(await fs.readdir(folder)).toEqual(['deploy.md'])
    for (const name of await fs.readdir(folder)) await fs.chmod(path.join(folder, name), 0o644)
    await fs.rm(root, { recursive: true, force: true })
  })
})
