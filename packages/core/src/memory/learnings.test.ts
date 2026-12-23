import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import type { VectorDocument, VectorIndexWriter, VectorMatch, VectorSearcher } from '../rag/vectorStore.js'
import { learnedFromToolCall } from '../history/transcript.js'
import { createLearningTools } from '../tools/learn.js'
import { LearningIndex } from './learningIndex.js'
import { LearningMemory, type LearningIndexHandle } from './learnings.js'
import { LearningReminders, renderReminder, wordMatch } from './reminders.js'
import { addMemory, readMemory } from './store.js'

/** Words to a vector: one dimension per topic, so "close in meaning" is plain to read in the test. */
const TOPICS = ['pnpm', 'tabs', 'jenkins', 'payments', 'python']
function vectorOf(text: string): number[] {
  const lower = text.toLowerCase()
  const raw = TOPICS.map((topic) => (lower.includes(topic) || (topic === 'pnpm' && /package manager|install/.test(lower)) ? 1 : 0))
  const length = Math.hypot(...raw) || 1
  return raw.map((x) => x / length)
}

class FakeStore implements VectorIndexWriter, VectorSearcher {
  readonly kind = 'qdrant' as const
  readonly label = 'fake'
  scan(): Promise<{ documents: VectorDocument[] }> {
    return Promise.resolve({ documents: [...this.docs.values()] })
  }
  docs = new Map<string, VectorDocument>()
  embedded = 0
  ensureCollection(): Promise<void> {
    return Promise.resolve()
  }
  upsert(_collection: string, documents: readonly VectorDocument[]): Promise<void> {
    for (const doc of documents) this.docs.set(doc.path, doc)
    return Promise.resolve()
  }
  deleteByPaths(_collection: string, paths: readonly string[]): Promise<void> {
    for (const p of paths) this.docs.delete(p)
    return Promise.resolve()
  }
  listPaths(): Promise<string[]> {
    return Promise.resolve([...this.docs.keys()])
  }
  searchByVector(_collection: string, vector: readonly number[], options: { size: number; project?: { names: readonly string[] } }): Promise<VectorMatch[]> {
    const hits = [...this.docs.values()]
      .filter((doc) => options.project === undefined || options.project.names.includes(doc.project ?? ''))
      .map((doc) => ({ id: doc.path, path: doc.path, text: doc.text, owner: doc.owner, score: doc.vector.reduce((sum, x, i) => sum + x * (vector[i] ?? 0), 0) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, options.size)
    return Promise.resolve(hits as VectorMatch[])
  }
}

const dirs: string[] = []
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

async function setUp(withIndex: boolean): Promise<{ memory: LearningMemory; store: FakeStore; codebase: string; everywhere: string }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-learn-'))
  dirs.push(dir)
  const store = new FakeStore()
  const codebase = path.join(dir, 'codebase', 'memory.json')
  const everywhere = path.join(dir, 'personal', 'everywhere.json')
  const embedder = {
    dimensions: TOPICS.length,
    embedBatch: (texts: readonly string[]): Promise<number[][]> => {
      store.embedded += texts.length
      return Promise.resolve(texts.map(vectorOf))
    },
  }
  const handle: LearningIndexHandle = {
    label: 'Local Qdrant',
    embedOne: (text) => Promise.resolve(vectorOf(text)),
    index: new LearningIndex({ embedder, model: 'fake', writer: store, searcher: store, collection: 'learnings', owner: 'me', storeKey: 'local', manifestFile: path.join(dir, 'manifest.json') }),
  }
  const memory = new LearningMemory({ codebaseFile: codebase, everywhereFile: everywhere, codebaseKey: 'c-abc', openIndex: () => Promise.resolve(withIndex ? handle : undefined) })
  return { memory, store, codebase, everywhere }
}

describe('the agent learning', () => {
  it('keeps a learning in the file of its scope, said back with a ref the chat can draw', async () => {
    const { memory, codebase, everywhere } = await setUp(false)
    const [learn] = createLearningTools(memory)
    const result = await learn!.execute({ text: 'Use pnpm, never npm, in this repository.', scope: 'codebase', from: 'no, we use pnpm' }, {} as never)
    expect((await readMemory(codebase))[0]).toMatchObject({ text: 'Use pnpm, never npm, in this repository.', by: 'agent', from: 'no, we use pnpm' })
    expect(await readMemory(everywhere)).toEqual([])
    const line = learnedFromToolCall('learn', '{}', result.content)
    expect(line).toMatchObject({ scope: 'codebase', text: 'Use pnpm, never npm, in this repository.', added: true })
    // Through the dispatcher too: call_tool({ name: 'learn' }) is the same line.
    expect(learnedFromToolCall('call_tool', JSON.stringify({ name: 'learn', arguments: {} }), result.content)?.id).toBe(line?.id)
  })

  it('says a repeated point is already kept, and adds nothing', async () => {
    const { memory, codebase } = await setUp(false)
    await memory.learn({ text: 'The user deploys with Jenkins.', scope: 'codebase', replaces: [] })
    const again = await memory.learn({ text: 'The user deploys with Jenkins.', scope: 'codebase', replaces: [] })
    expect(again.added).toBe(false)
    expect(await readMemory(codebase)).toHaveLength(1)
  })

  it('goes to everywhere when there is no codebase', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-learn-'))
    dirs.push(dir)
    const everywhere = path.join(dir, 'everywhere.json')
    const memory = new LearningMemory({ everywhereFile: everywhere, codebaseKey: 'c-x', openIndex: () => Promise.resolve(undefined) })
    const result = await memory.learn({ text: 'Answer in British English.', scope: 'codebase', replaces: [] })
    expect(result.entry.scope).toBe('everywhere')
    expect(await readMemory(everywhere)).toHaveLength(1)
  })

  it('replaces its own and the Anti Hallucinator\'s learnings, never one the user wrote', async () => {
    const { memory, codebase } = await setUp(false)
    const [mine] = await addMemory(codebase, [{ text: 'Use spaces for indentation.', by: 'you' }])
    const old = await memory.learn({ text: 'Run tests with npm test.', scope: 'codebase', replaces: [] })
    const result = await memory.learn({
      text: 'Run tests with pnpm test.',
      scope: 'codebase',
      replaces: [
        { id: old.entry.id, scope: 'codebase' },
        { id: mine!.id, scope: 'codebase' },
      ],
    })
    expect(result.replaced).toEqual([`c-${old.entry.id}`])
    expect(result.refused[0]).toMatch(/written by the user/)
    expect((await readMemory(codebase)).map((entry) => entry.text)).toEqual(['Use spaces for indentation.', 'Run tests with pnpm test.'])
  })

  it('recalls by words without an index, and says why', async () => {
    const { memory } = await setUp(false)
    await memory.learn({ text: 'Jenkins jobs live in the ci folder.', scope: 'codebase', replaces: [] })
    await memory.learn({ text: 'Answer briefly.', scope: 'everywhere', replaces: [] })
    const result = await memory.recall('where are the jenkins jobs', 10)
    expect(result.by).toBe('words')
    expect(result.entries.map((entry) => entry.text)).toEqual(['Jenkins jobs live in the ci folder.'])
  })

  it('indexes both scopes, embeds only what changed, and recalls by meaning', async () => {
    const { memory, store } = await setUp(true)
    await memory.learn({ text: 'Use pnpm in this repository.', scope: 'codebase', replaces: [] })
    await memory.learn({ text: 'The user works in payments.', scope: 'everywhere', replaces: [] })
    memory.changed()
    await memory.sync()
    expect([...store.docs.values()].map((doc) => doc.project).sort()).toEqual(['c-abc', 'everywhere'])
    const embeddedBefore = store.embedded
    memory.changed()
    await memory.sync()
    expect(store.embedded).toBe(embeddedBefore)
    // "package manager" shares no word with the learning; meaning finds it.
    const result = await memory.recall('which package manager do I install with', 5)
    expect(result.by).toBe('meaning')
    expect(result.entries[0]?.text).toBe('Use pnpm in this repository.')
  })

  it('removes a taken-back learning from the index', async () => {
    const { memory, store } = await setUp(true)
    const learned = await memory.learn({ text: 'Use tabs.', scope: 'codebase', replaces: [] })
    await memory.sync()
    await memory.forget('codebase', learned.entry.id)
    memory.changed()
    await memory.sync()
    expect(store.docs.size).toBe(0)
  })
})

describe('reminders at the right moment', () => {
  it('matches a learning\'s own words in the text', () => {
    expect(wordMatch('Use pnpm, never npm.', 'npm install left-pad')).toBeGreaterThanOrEqual(0.5)
    expect(wordMatch('Use pnpm, never npm.', 'git status')).toBe(0)
  })

  it('gives each learning once per user message, and again after the next', async () => {
    const { memory } = await setUp(false)
    await memory.learn({ text: 'Use pnpm, never npm.', scope: 'codebase', replaces: [] })
    const reminders = new LearningReminders(memory)
    reminders.reset()
    const first = await reminders.matching('step', 'execute_command {"command":"npm install"}')
    expect(first.map((entry) => entry.text)).toEqual(['Use pnpm, never npm.'])
    expect(await reminders.matching('step', 'execute_command {"command":"npm test"}')).toEqual([])
    reminders.reset()
    expect(await reminders.matching('message', 'please npm install the dependencies')).toHaveLength(1)
    expect(renderReminder('step', first)).toMatch(/^Reminder before your next step/)
  })

  it('does not repeat the remembered guidance with the message, and still gives it at the step', async () => {
    const { memory } = await setUp(false)
    const learned = await memory.learn({ text: 'Use pnpm, never npm.', scope: 'codebase', replaces: [] })
    const reminders = new LearningReminders(memory)
    reminders.markShown([`codebase:${learned.entry.id}`])
    expect(await reminders.matching('message', 'npm install')).toEqual([])
    expect(await reminders.matching('step', 'execute_command {"command":"npm install"}')).toHaveLength(1)
  })

  it('asks by meaning only when told to, and then needs a strong match for a step', async () => {
    const { memory } = await setUp(true)
    await memory.learn({ text: 'Use pnpm in this repository.', scope: 'codebase', replaces: [] })
    const reminders = new LearningReminders(memory)
    // No shared word with the learning: only meaning can find it.
    expect(await reminders.matching('step', 'which package manager to install with', false)).toEqual([])
    expect(await reminders.matching('step', 'which package manager to install with', true)).toHaveLength(1)
    reminders.reset()
    expect(await reminders.matching('step', 'the jenkins job failed', true)).toEqual([])
  })
})
