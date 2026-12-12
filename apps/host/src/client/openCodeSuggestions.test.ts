import { describe, expect, it } from 'vitest'

import { openCodeSuggestions } from './openCodeSuggestions.js'

const agents = {
  type: 'agents',
  roles: [
    { role: 'tester', name: 'Tester', label: 'GLM', available: true, enabled: true },
    { role: 'db', name: 'Database', label: 'Qwen', available: true, enabled: true },
    { role: 'reviewer', name: 'Reviewer', label: 'Nobody', available: false, enabled: true },
  ],
} as unknown as Parameters<typeof openCodeSuggestions>[0]

describe("suggestions for OpenCode's message box", () => {
  it('offers the specialists that can answer, by id or name', () => {
    expect(openCodeSuggestions(agents, '#', '')?.map((s) => s.value)).toEqual(['#tester', '#db'])
    expect(openCodeSuggestions(agents, '#', 'data')?.map((s) => s.value)).toEqual(['#db'])
  })
  it("offers other codebases and the files in one, never this codebase's own", () => {
    const answer = { type: 'mentionCandidates', query: 'co', paths: ['codebase-2:', 'src/config.ts', 'codebase-2:src/a.ts'] } as const
    expect(openCodeSuggestions({ ...answer, paths: [...answer.paths] }, '@', 'co')?.map((s) => s.value)).toEqual(['@codebase-2:', '@codebase-2:src/a.ts'])
    // An answer to an earlier query is not this one's.
    expect(openCodeSuggestions({ ...answer, paths: [] }, '@', 'cod')).toBeUndefined()
  })
})
