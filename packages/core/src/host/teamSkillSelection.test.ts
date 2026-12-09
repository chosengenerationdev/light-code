import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Choosing which skills go to the team pool (asked for: "some skills he can keep for himself").
 *
 * The handler lives inside the bridge, so its rules are pinned by reading it - the pattern
 * `config/retrieval.test.ts` and `labelledWrites.test.ts` use: what matters is that the selection
 * reaches both the send and the status check, which no test of either alone can see.
 */
const bridge = fs.readFileSync(path.join(__dirname, 'bridge.ts'), 'utf8')

function body(signature: string): string {
  const start = bridge.indexOf(signature)
  expect(start).toBeGreaterThan(-1)
  const next = bridge.indexOf('\n  async function ', start + signature.length)
  return bridge.slice(start, next === -1 ? undefined : next)
}

describe('sending skills to the team', () => {
  const publish = body('async function handlePublishTeamSkills(')

  it('saves the ticks it was sent before reading them', () => {
    expect(publish.indexOf('saveKeepPrivate(keepPrivateNow)')).toBeLessThan(publish.indexOf('loadSettings()'))
  })

  it('sends only the skills not kept private', () => {
    expect(publish).toContain('skills.filter((skill) => !keepPrivate.has(skill.name))')
    expect(publish).toContain('for (const skill of sending)')
  })

  it('takes back a private skill only from this machine\'s own collection, and only if it is there', () => {
    expect(publish).toContain('writer.listPaths(collection')
    expect(publish).toContain('teamSkillPath({ name })')
    expect(publish).toContain('.filter((each) => present.has(each))')
    // The collection, never an alias: an alias spans colleagues' collections.
    expect(publish).not.toMatch(/deleteInBatches\(writer, alias/)
  })

  it('reports private skills in the status check', () => {
    const status = body('async function handleTeamSkillsIndexStatus(')
    expect(status).toContain("state: sent === undefined ? 'private' : 'withdraw'")
  })

  it('is reached from the panel, with the ticks', () => {
    expect(bridge).toContain('handlePublishTeamSkills(message.keepPrivate, message.all === true)')
    expect(bridge).toContain("message.type === 'saveTeamSkillSelection'")
  })

  /*
   * Asked for: "why does it always send all the skills to team? it should send only new or updated". The pool's own text is
   * compared with what would be sent now - the status check's comparison - and only differences are embedded.
   */
  it('sends only new and edited skills, unless asked for all or the embedding model changed', () => {
    expect(publish).toContain('writer.scan(collection')
    expect(publish).toContain("if (storedText !== text) reasons.set(skill.name, 'changed')")
    expect(publish).toContain('if (sendAll || modelChanged)')
    expect(publish).toContain('skills: toSend')
    expect(publish).not.toContain('skills: withBodies')
    expect(publish).toContain('writeTeamSkillsRecord(collection, search.id, { model: embedder.model, sent: sentNow })')
  })

  /*
   * Reported: "some times it still send all the skills". A pool whose text cannot be read back (OpenSearch refusing the
   * `_id` sort, or a source without the vector) must not mean sending everything: the path list and this machine's record
   * of what it sent decide, and a skill missing from the pool is still sent.
   */
  it('falls back to the path list and the record of what was sent, and says why each skill went', () => {
    expect(publish).toContain('present = new Set(await writer.listPaths(collection, { limit: 10_000, signal }))')
    expect(publish).toContain("if (!present.has(where)) reasons.set(skill.name, 'new')")
    expect(publish).toContain("else if (record.sent[where] !== teamSkillHash(text)) reasons.set(skill.name, 'changed')")
    expect(publish).toContain('sent: toSend.map(')
    expect(publish).toContain('poolNote')
  })
})
