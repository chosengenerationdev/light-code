import { describe, expect, it } from 'vitest'

import { configSchema, type LightCodeConfig } from './schema.js'
import {
  applyImport,
  buildExport,
  defaultSelection,
  describeSections,
  NEVER_SHARED,
  seatChoices,
  SHARE_SECTIONS,
  type ShareSectionId,
} from './share.js'

const sample: LightCodeConfig = {
  profiles: [
    {
      id: 'gateway',
      label: 'Corporate gateway',
      wireFormat: 'openai',
      baseUrl: 'https://gateway.example.internal/v1',
      model: 'gpt-4o',
      auth: { type: 'apiKey', apiKeyRef: 'profile:gateway:apiKey' },
    },
    {
      id: 'local',
      label: 'Local dev',
      wireFormat: 'openai',
      baseUrl: 'http://127.0.0.1:1234/v1',
      model: 'qwen',
      auth: { type: 'none' },
    },
  ],
  activeProfileId: 'gateway',
  mcpServers: { filesystem: { command: 'npx', args: ['-y', 'server-filesystem'] } },
  schedules: {
    nightly: {
      id: 'nightly',
      name: 'Nightly check',
      prompt: 'check things',
      trigger: { kind: 'daily', hour: 3, minute: 0 },
      enabled: true,
      allowedTools: ['execute_command'],
    },
  },
  approvals: { 'd:\\work': { allowedCommands: ['npm test'] } },
  workspaces: { 'd:\\work': { modeId: 'ask' } },
  identity: { owner: 'someone' },
  vectorStores: {
    cluster: { kind: 'opensearch', label: 'Team cluster', url: 'https://search.example.internal' },
  },
  activeVectorStoreId: 'cluster',
  embedder: {
    model: 'text-embedding-3-small',
    dimensions: 1536,
    // The name that identifies *this person's* index. Must not travel.
    indexName: 'ana-workspace',
    skillsAlias: 'platform-skills',
  },
  retrieval: { skillsIndex: 'ana-skills', docsIndex: 'ana-docs' },
  certDir: 'C:\\certs',
  ui: { accentColor: '#22C55E' },
}

describe('the section table', () => {
  it('covers every key the schema has, or names it as never shared', () => {
    /*
     * The point of this test: the export is built by copying in what a section owns, so a key
     * added to the schema and to no section is silently never exported. That is the safe
     * direction, and it is also invisible — so this fails when a new key belongs to neither list,
     * forcing the decision to be made rather than defaulted into.
     */
    const owned = new Set(SHARE_SECTIONS.flatMap((section) => section.keys as string[]))
    const excluded = new Set(NEVER_SHARED as string[])
    const schemaKeys = Object.keys(configSchema._zod.def.shape)

    const unaccounted = schemaKeys.filter((key) => !owned.has(key) && !excluded.has(key))
    expect(unaccounted).toEqual([])
  })

  it('never offers approvals, whatever is ticked', () => {
    /*
     * Not merely off by default. Importing somebody's approvals pre-approves shell commands on
     * this machine that nobody here has read — invariant 5's own threat, arriving through a file
     * a colleague sent rather than through a repository. A checkbox saying so is a checkbox
     * somebody eventually ticks.
     */
    expect(NEVER_SHARED).toContain('approvals')
    const everything = SHARE_SECTIONS.map((section) => section.id)
    expect(buildExport(sample, everything).approvals).toBeUndefined()
  })

  it('never offers per-project overrides or the index owner', () => {
    const everything = SHARE_SECTIONS.map((section) => section.id)
    const exported = buildExport(sample, everything)
    expect(exported.workspaces).toBeUndefined()
    expect(exported.identity).toBeUndefined()
  })

  it('gives every key exactly one owner', () => {
    // Two sections owning one key would make the export depend on which was ticked last.
    const seen = new Set<string>()
    for (const section of SHARE_SECTIONS) {
      for (const key of section.keys) {
        expect(seen.has(key as string)).toBe(false)
        seen.add(key as string)
      }
    }
  })
})

describe('describing a config', () => {
  it('counts rather than only naming', () => {
    // "Providers" is a category; "2 providers" is something somebody can decide about.
    const sections = describeSections(sample)
    expect(sections.find((section) => section.id === 'profiles')?.detail).toBe('2 providers')
    expect(sections.find((section) => section.id === 'mcpServers')?.detail).toBe('1 server')
  })

  it('reports a section with nothing in it as absent rather than leaving it out', () => {
    // Absent and unticked look identical otherwise, and only one of them means "you have none".
    const sections = describeSections(sample)
    expect(sections.find((section) => section.id === 'datasets')?.present).toBe(false)
    expect(sections.map((section) => section.id)).toContain('datasets')
  })

  it('names the credentials an importer will have to supply, and never their values', () => {
    const profiles = describeSections(sample).find((section) => section.id === 'profiles')
    expect(profiles?.secretRefs).toEqual(['Corporate gateway: API key'])
    // The profile with `auth: none` needs nothing, and saying otherwise sends somebody hunting
    // for a credential that does not exist.
    expect(profiles?.secretRefs).not.toContain('Local dev: API key')
    expect(JSON.stringify(profiles)).not.toContain('profile:gateway:apiKey')
  })

  it('leaves schedules out of the default selection', () => {
    // A schedule carries tools that run unattended, bound to a path that will not exist on the
    // importing machine. Somebody who means to share one can; nobody should acquire one.
    expect(defaultSelection(sample)).not.toContain('schedules')
    expect(defaultSelection(sample)).toContain('profiles')
  })
})

describe('building an export', () => {
  it('carries only what was chosen', () => {
    const exported = buildExport(sample, ['profiles'])
    expect(exported.profiles).toHaveLength(2)
    expect(exported.activeProfileId).toBe('gateway')
    expect(exported.mcpServers).toBeUndefined()
    expect(exported.ui).toBeUndefined()
  })

  it('produces something the loader will accept', () => {
    // A file that will not import is a file somebody discovers is broken on the other machine.
    const exported = buildExport(sample, SHARE_SECTIONS.map((section) => section.id))
    const parsed = configSchema.safeParse(exported)
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error.issues))
    expect(parsed.success).toBe(true)
  })

  it('still holds only references, never key values', () => {
    const exported = buildExport(sample, ['profiles'])
    const auth = exported.profiles?.[0]?.auth
    expect(auth?.type).toBe('apiKey')
    expect(JSON.stringify(exported)).not.toContain('sk-')
  })
})

describe('applying an import', () => {
  const incoming: LightCodeConfig = {
    profiles: [
      {
        id: 'theirs',
        label: 'Their gateway',
        wireFormat: 'anthropic',
        baseUrl: 'https://other.example.internal',
        model: 'claude',
        auth: { type: 'none' },
      },
    ],
    activeProfileId: 'theirs',
    ui: { accentColor: '#D97757' },
  }

  it('replaces a chosen section rather than merging it', () => {
    /*
     * Merging a list has no answer to "is this the same entry as that one", and any answer it
     * invented would either duplicate everything on a second import or overwrite an entry the two
     * happened to share an id for. Take theirs or keep yours.
     */
    const merged = applyImport(sample, incoming, ['profiles'])
    expect(merged.profiles?.map((profile) => profile.id)).toEqual(['theirs'])
    expect(merged.activeProfileId).toBe('theirs')
  })

  it('leaves untaken sections exactly as they were', () => {
    const merged = applyImport(sample, incoming, ['profiles'])
    expect(merged.ui?.accentColor).toBe('#22C55E')
    expect(merged.mcpServers).toEqual(sample.mcpServers)
  })

  it('cannot bring in what the section table does not own', () => {
    // Belt and braces with `NEVER_SHARED`: even a hand-edited file carrying approvals cannot
    // apply them, because no selectable section names that key.
    const hostile: LightCodeConfig = { approvals: { 'd:\\work': { allowedCommands: ['rm -rf /'] } } }
    const merged = applyImport(sample, hostile, SHARE_SECTIONS.map((section) => section.id) as ShareSectionId[])
    expect(merged.approvals).toEqual(sample.approvals)
  })

  it('removes a key the incoming section does not have, rather than half-taking it', () => {
    // Half a section is a state neither person has ever run.
    const merged = applyImport(sample, { profiles: incoming.profiles ?? [] }, ['profiles'])
    expect(merged.activeProfileId).toBeUndefined()
  })
})

describe('what a team needs, and what only one person may have', () => {
  const everything = SHARE_SECTIONS.map((section) => section.id)

  it('sends the things that must match across a team', () => {
    // A colleague cannot join the pool without the store, the alias, and an embedding model of
    // the same width - mixing widths gives confident, plausible, wrong neighbours with no error.
    const exported = buildExport(sample, ['search'])
    expect(exported.vectorStores?.['cluster']?.url).toBe('https://search.example.internal')
    expect(exported.embedder?.skillsAlias).toBe('platform-skills')
    expect(exported.embedder?.model).toBe('text-embedding-3-small')
    expect(exported.embedder?.dimensions).toBe(1536)
  })

  it('never sends the index names that identify one person', () => {
    /*
     * Section 12g: everyone publishes to their **own** collection. An export carrying these would
     * point the importer at the exporter's index, and the symptom is somebody's skills vanishing
     * when a colleague reindexes - a long way from the thing they changed.
     */
    const exported = buildExport(sample, everything)
    expect(exported.embedder?.indexName).toBeUndefined()
    expect(exported.retrieval?.skillsIndex).toBeUndefined()
    expect(exported.retrieval?.docsIndex).toBeUndefined()
  })

  it('does not mutate the live config while stripping', () => {
    // `buildExport` assigns whole config values by reference, so deleting in place would take the
    // exporter's own index name with it - discovered the next time they indexed.
    buildExport(sample, everything)
    expect(sample.embedder?.indexName).toBe('ana-workspace')
    expect(sample.retrieval?.skillsIndex).toBe('ana-skills')
  })

  it("keeps the importer's own index names when taking a colleague's search settings", () => {
    /*
     * The symmetric half. A section is replaced whole, so without this an import would delete the
     * importer's index name and silently re-derive their collection from the workspace hash,
     * orphaning the index they had already built.
     */
    const theirs: LightCodeConfig = {
      vectorStores: sample.vectorStores ?? {},
      activeVectorStoreId: 'cluster',
      embedder: {
        model: 'text-embedding-3-small',
        dimensions: 1536,
        skillsAlias: 'platform-skills',
      },
    }
    const merged = applyImport(sample, theirs, ['search'])

    expect(merged.embedder?.skillsAlias).toBe('platform-skills')
    expect(merged.embedder?.indexName).toBe('ana-workspace')
    expect(merged.retrieval?.skillsIndex).toBe('ana-skills')
  })

  it('does not invent index names for somebody who never had any', () => {
    // Carrying `undefined` across would write the key, and an empty `retrieval` object is not the
    // same as not having one.
    const merged = applyImport({}, buildExport(sample, ['search']), ['search'])
    expect(merged.embedder?.indexName).toBeUndefined()
    expect(merged.retrieval?.skillsIndex).toBeUndefined()
  })

  it('says in the chooser what it is leaving out', () => {
    // An omission nobody mentions is read as a bug - or worse, not noticed at all.
    const search = describeSections(sample).find((section) => section.id === 'search')
    expect(search?.stripNote).toMatch(/index names/i)
  })
})

/**
 * Settings → Project travels in an export (reported missing), and only the open project's values:
 * the author names a person and stays out.
 */
describe('the project section', () => {
  it('exports the project name and search scope, and never the author', () => {
    const exported = buildExport(
      { project: { name: 'Payments', searchScope: 'all' }, identity: { owner: 'ana' } } as never,
      ['project'],
    ) as Record<string, unknown>
    expect(exported).toEqual({ project: { name: 'Payments', searchScope: 'all' } })
  })

  it('is written back to the open project by the host, not to global settings', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const bridge = fs.readFileSync(path.join(import.meta.dirname, '..', 'host', 'bridge.ts'), 'utf8')
    const handler = bridge.slice(bridge.indexOf('async function handleImportConfig('))
    expect(handler).toContain('const { project: importedProject, observers: importedObservers } = merged')
    expect(handler).toContain('await configManager.saveForWorkspace({ observers: importedObservers ?? undefined })')
    expect(handler).toContain('await configManager.saveForWorkspace({ project: importedProject ?? undefined })')
  })

  /*
   * Asked: does an import leave the settings you did not choose alone? It did not quite: the whole
   * merged view was saved — this project's own values and the repository's settings file included —
   * which copied them into global settings. Only the chosen sections' keys are written now.
   */
  it('writes only the sections that were chosen', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const bridge = fs.readFileSync(path.join(import.meta.dirname, '..', 'host', 'bridge.ts'), 'utf8')
    const handler = bridge.slice(bridge.indexOf('async function handleImportConfig('))
    expect(handler).toContain("if (!chosen.includes(section.id) || section.id === 'project' || section.id === 'observers') continue")
    expect(handler).toContain("await configManager.save('user', patch as LightCodeConfig)")
    expect(handler).not.toContain('...merged,')
  })
})

// Asked for: "a way to export only the AutoSys config and import only that".
describe('AutoSys on its own', () => {
  const mine = {
    confluence: { enabled: true, baseUrl: 'https://wiki.example.test', tokenRef: 'confluence:token' },
    autosys: { enabled: true, baseUrl: 'https://autosys.example.test/AEWS', username: 'ana', tokenRef: 'autosys:password', paths: { runInfo: '/v1/job-run-info?filter={filter:name}' }, testJob: 'PAY_LOAD' },
  } as unknown as LightCodeConfig

  it('exports the AutoSys block alone, without the user name, naming the password to enter', () => {
    const exported = buildExport(mine, ['autosys']) as Record<string, unknown>
    expect(Object.keys(exported)).toEqual(['autosys'])
    expect(exported['autosys']).toEqual({ enabled: true, baseUrl: 'https://autosys.example.test/AEWS', tokenRef: 'autosys:password', paths: { runInfo: '/v1/job-run-info?filter={filter:name}' }, testJob: 'PAY_LOAD' })
    const summary = describeSections(exported as LightCodeConfig).find((s) => s.id === 'autosys')
    expect(summary?.present).toBe(true)
    expect(summary?.secretRefs).toEqual(['AutoSys: username and password'])
    // DevOps is not in the file, so it is not offered on import.
    expect(describeSections(exported as LightCodeConfig).find((s) => s.id === 'atlassian')?.present).toBe(false)
  })

  it("imports only AutoSys, keeping the importer's other DevOps settings and own user name", () => {
    const theirs = { confluence: { enabled: true, baseUrl: 'https://other-wiki.example.test' }, autosys: { enabled: true, baseUrl: 'https://old.example.test', username: 'bo' } } as unknown as LightCodeConfig
    const merged = applyImport(theirs, buildExport(mine, ['autosys']), ['autosys']) as Record<string, { baseUrl?: string; username?: string; testJob?: string }>
    expect(merged['confluence']?.baseUrl).toBe('https://other-wiki.example.test')
    expect(merged['autosys']?.baseUrl).toBe('https://autosys.example.test/AEWS')
    expect(merged['autosys']?.testJob).toBe('PAY_LOAD')
    expect(merged['autosys']?.username).toBe('bo')
  })
})

describe('the decision model and reranker, with the providers they use', () => {
  const d3 = { id: 'd3', label: 'Office D3', wireFormat: 'openai', baseUrl: 'https://gateway.example.internal/ai/d3', model: 'vllm-sr-d3', auth: { type: 'apiKey', apiKeyRef: 'profile:d3:apiKey' } }
  const bge = { id: 'bge', label: 'BGE', wireFormat: 'openai', baseUrl: 'https://gateway.example.internal/ai/rerank', model: 'bge-reranker-v2-m3', auth: { type: 'none' } }
  const mine = { id: 'main', label: 'Main', wireFormat: 'openai', baseUrl: 'https://llm.example.internal/v1', model: 'glm', auth: { type: 'none' } }
  const format = { path: '/v1/systemone', body: { model: '{{model}}', state: '{{state}}' }, response: { probabilities: 'answers.q.probabilities' }, source: 'Wiki: D3' }
  const config = {
    profiles: [mine, d3, bge],
    decisionModel: { profileId: 'd3', routing: true, format },
    reranker: { profileId: 'bge', exactUrl: true },
  } as unknown as LightCodeConfig

  it('exports both setups with their providers and addresses, never the whole provider list', () => {
    const exported = buildExport(config, ['decisionModel', 'reranker'])
    expect(exported.profiles).toBeUndefined()
    expect(exported.decisionModel?.profile?.baseUrl).toBe('https://gateway.example.internal/ai/d3')
    expect(exported.decisionModel?.format).toEqual(format)
    expect(exported.reranker?.profile?.baseUrl).toBe('https://gateway.example.internal/ai/rerank')
    expect(exported.reranker?.exactUrl).toBe(true)
    // The live config is not changed by exporting it.
    expect((config.decisionModel as { profile?: unknown }).profile).toBeUndefined()
    // It survives being read back.
    expect(configSchema.parse(JSON.parse(JSON.stringify(exported))).decisionModel?.profile?.id).toBe('d3')
    const section = describeSections(config).find((s) => s.id === 'decisionModel')!
    expect(section.detail).toBe('Office D3 · vllm-sr-d3 (https://gateway.example.internal/ai/d3)')
    expect(section.secretRefs).toEqual(['Office D3: API key'])
  })

  it("adds the providers to the importer's own, replacing only the same id", () => {
    const exported = JSON.parse(JSON.stringify(buildExport(config, ['decisionModel', 'reranker']))) as LightCodeConfig
    const theirs = { profiles: [{ ...mine, id: 'theirs', label: 'Theirs' }, { ...d3, baseUrl: 'https://old.example.internal' }], activeProfileId: 'theirs' } as unknown as LightCodeConfig
    const after = applyImport(theirs, exported, ['decisionModel', 'reranker'])
    expect(after.profiles?.map((p) => [p.id, p.baseUrl])).toEqual([
      ['theirs', 'https://llm.example.internal/v1'],
      ['d3', 'https://gateway.example.internal/ai/d3'],
      ['bge', 'https://gateway.example.internal/ai/rerank'],
    ])
    expect(after.activeProfileId).toBe('theirs')
    expect(after.decisionModel).toMatchObject({ profileId: 'd3', routing: true, format })
    expect((after.decisionModel as { profile?: unknown }).profile).toBeUndefined()
    // The importer's sections are listed by the file: this one only.
    expect(describeSections(exported).filter((s) => s.present).map((s) => s.id)).toEqual(['decisionModel', 'reranker'])
  })

  it('exports the decision model alone, with the request format worked out here and its model named', () => {
    const exported = JSON.parse(JSON.stringify(buildExport(config, ['decisionModel']))) as LightCodeConfig
    expect(exported.reranker).toBeUndefined()
    expect(exported.decisionModel?.format).toEqual(format)
    expect(exported.decisionModel?.model).toBe('vllm-sr-d3')
    expect(describeSections(exported).filter((s) => s.present).map((s) => s.id)).toEqual(['decisionModel'])
  })

  it("lets the importer hold the seat with a provider of their own, keeping the exported model and format", () => {
    const exported = JSON.parse(JSON.stringify(buildExport(config, ['decisionModel']))) as LightCodeConfig
    const gateway = { ...mine, id: 'gw', label: 'My gateway', model: 'glm' }
    const theirs = { profiles: [gateway] } as unknown as LightCodeConfig
    const choices = seatChoices(theirs, exported)
    expect(choices['decisionModel']?.carried?.id).toBe('d3')
    expect(choices['decisionModel']?.model).toBe('vllm-sr-d3')
    expect(choices['decisionModel']?.mine.map((p) => p.id)).toEqual(['gw'])
    const after = applyImport(theirs, exported, ['decisionModel'], { decisionModel: 'gw' })
    expect(after.profiles?.map((p) => p.id)).toEqual(['gw'])
    expect(after.decisionModel).toMatchObject({ profileId: 'gw', model: 'vllm-sr-d3', format })
    expect((after.decisionModel as { profile?: unknown }).profile).toBeUndefined()
  })

  it('offers only OpenAI-wire providers for the decision model and the reranker', () => {
    const exported = JSON.parse(JSON.stringify(buildExport(config, ['decisionModel']))) as LightCodeConfig
    const claude = { ...mine, id: 'claude', wireFormat: 'anthropic' }
    const choices = seatChoices({ profiles: [mine, claude] } as unknown as LightCodeConfig, exported)
    expect(choices['decisionModel']?.mine.map((p) => p.id)).toEqual(['main'])
  })
})
