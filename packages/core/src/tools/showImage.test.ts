import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PathDenylist } from '../fs/denylist.js'
import { toTranscript, shownImagesFromToolCall } from '../history/transcript.js'
import { NodeFileSystem } from '../platform/node/filesystem.js'
import { addImagesToSkill, createAddSkillImagesTool } from '../skills/tools.js'
import { createShowImageTool, locateShownImage } from './showImage.js'
import type { ToolExecutionContext } from './types.js'
import { describeAction, splitTarget } from './uiAction.js'

/** A 1×1 PNG. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

let root: string
let outside: string
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-show-'))
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-show-out-'))
  await fs.mkdir(path.join(root, 'shots'))
  await fs.writeFile(path.join(root, 'shots', 'a.png'), PNG)
  await fs.writeFile(path.join(root, 'notes.txt'), 'x')
  await fs.writeFile(path.join(outside, 'b.png'), PNG)
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
  await fs.rm(outside, { recursive: true, force: true })
})

const context = (extra: Partial<ToolExecutionContext> = {}): ToolExecutionContext =>
  ({ fs: new NodeFileSystem(), workspaceRoot: root, denylist: new PathDenylist(), readFiles: new Set<string>(), ...extra }) as unknown as ToolExecutionContext

describe('show_image', () => {
  it('shows a picture in the workspace and says so; the transcript draws it from the call', async () => {
    const shown: string[] = []
    const tool = createShowImageTool({ skillFolder: () => undefined, onShown: (found) => shown.push(...found) })
    const args = { images: [{ path: 'shots/a.png', caption: 'Step 1' }] }
    const result = await tool.execute(args, context())
    expect(result.isError).toBeUndefined()
    expect(shown).toHaveLength(1)
    expect(shownImagesFromToolCall('show_image', JSON.stringify(args), result.content)).toEqual([{ src: 'shots/a.png', caption: 'Step 1' }])
    // Through the dispatcher too.
    expect(shownImagesFromToolCall('call_tool', JSON.stringify({ name: 'show_image', arguments: args }), result.content)).toHaveLength(1)
    // A failed call is not a picture.
    expect(shownImagesFromToolCall('show_image', JSON.stringify(args), 'Nothing was shown: x')).toBeUndefined()
  })

  it('refuses what read_file would refuse, what is not a picture, and the web', async () => {
    expect(await locateShownImage(context(), path.join(outside, 'b.png'), undefined)).toMatchObject({ ok: false })
    expect(await locateShownImage(context({ readRoots: [outside] }), path.join(outside, 'b.png'), undefined)).toMatchObject({ ok: true })
    const denied = new PathDenylist()
    await denied.add(path.join(root, 'shots'))
    expect(await locateShownImage(context({ denylist: denied }), 'shots/a.png', undefined)).toMatchObject({ ok: false })
    expect(await locateShownImage(context(), 'notes.txt', undefined)).toMatchObject({ ok: false })
    expect(await locateShownImage(context(), 'https://example.com/x.png', undefined)).toMatchObject({ ok: false, problem: expect.stringContaining('not fetched') })
    expect(await locateShownImage(context(), 'shots/missing.png', undefined)).toMatchObject({ ok: false })
  })

  it("reads a skill's pictures from that skill's folder only, without asking", async () => {
    const skillDir = path.join(root, 'skills', 'tour')
    await fs.mkdir(path.join(skillDir, 'images'), { recursive: true })
    await fs.writeFile(path.join(skillDir, 'images', 's.png'), PNG)
    let asked = 0
    const ask = context({ requestPathAccess: () => { asked++; return Promise.resolve(true) } })
    expect(await locateShownImage(ask, 'images/s.png', skillDir)).toMatchObject({ ok: true })
    expect(await locateShownImage(ask, '../../shots/a.png', skillDir)).toMatchObject({ ok: false })
    expect(asked).toBe(0)
  })
})

describe('pictures in the transcript', () => {
  it('keeps attached pictures with the message, and draws a tool\'s pictures as its own, not as the user\'s words', () => {
    const entries = toTranscript([
      { role: 'user', content: 'look at this', images: [{ mediaType: 'image/png', data: 'AAA' }] },
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'screen_capture', arguments: '{}' }] },
      { role: 'tool', toolCallId: 'c1', content: 'Saved' },
      { role: 'user', content: '[Images returned by screen_capture, not typed by the user: Screenshot a.png]', images: [{ mediaType: 'image/png', data: 'BBB' }] },
    ])
    expect(entries[0]).toMatchObject({ kind: 'text', role: 'user', images: ['data:image/png;base64,AAA'] })
    expect(entries.at(-1)).toEqual({ kind: 'image', images: [{ src: 'data:image/png;base64,BBB' }], from: 'screen_capture' })
    expect(entries.some((e) => e.kind === 'text' && e.content.startsWith('[Images returned'))).toBe(false)
  })

  it('draws a show_image call as pictures, not a tool block', () => {
    const entries = toTranscript([
      { role: 'assistant', content: '', toolCalls: [{ id: 'c1', name: 'show_image', arguments: JSON.stringify({ images: [{ path: 'images/1.png' }], skill: 'tour' }) }] },
      { role: 'tool', toolCallId: 'c1', content: 'Shown to the user: C:\\x\\1.png.' },
    ])
    expect(entries).toEqual([{ kind: 'image', images: [{ src: 'images/1.png', skill: 'tour' }] }])
  })
})

describe('ui_action helpers', () => {
  it('reads a role from the target the way annotate_image does', () => {
    expect(splitTarget('tab item:Alerts')).toEqual({ name: 'Alerts', role: 'tab item' })
    expect(splitTarget('Settings')).toEqual({ name: 'Settings' })
    expect(splitTarget('Time: 10:30', 'button')).toEqual({ name: 'Time: 10:30', role: 'button' })
  })

  it('names what was found, not what was asked for, and says when it cannot be done', () => {
    const found = describeAction({ window: 'Fire', target: 'sett' }, { ok: true, control: { name: 'Settings', role: 'button', screen: { x: 10, y: 20, width: 5, height: 5 } }, window: { title: 'Fire Code', process: 'fire-code' } })
    expect(found).toContain('the button "Settings" at 10,20')
    expect(found).toContain('"Fire Code" (fire-code)')
    expect(found).toContain('Nothing is typed')
    expect(describeAction({ window: 'Notes', target: 'File', action: 'click' }, { ok: false, error: 'belongs to Notepad' })).toContain('cannot be done: belongs to Notepad')
    expect(describeAction({ window: 'Fire', target: 'x', action: 'hover' }, { ok: true, control: { name: 'x', role: 'button' } })).toContain('mouse is moved')
  })
})

describe('add_skill_images', () => {
  const skillContext = (dir: string, extra: Record<string, unknown> = {}) => ({ skillsDir: dir, onChanged: () => Promise.resolve(), ...extra })

  it('turns a flat skill into a folder, copies the picture, lists it at the end, and keeps the frontmatter', async () => {
    const dir = path.join(root, '.lightcode', 'skills')
    await fs.mkdir(dir, { recursive: true })
    await fs.writeFile(path.join(dir, 'tour.md'), '---\nname: tour\ndescription: The tour\nalways: true\n---\n\nOpen Settings.\n')
    const saved: string[] = []
    const result = await addImagesToSkill(
      skillContext(dir, { onSaved: (_n: string, _c: string, rel: string) => { saved.push(rel); return Promise.resolve() } }),
      context(),
      'tour',
      [{ source: 'shots/a.png', alt: 'Settings button', description: 'The gear at the top right.' }],
      (rendered) => rendered,
    )
    const text = await fs.readFile(path.join(dir, 'tour', 'SKILL.md'), 'utf8')
    expect(text).toContain('always: true')
    expect(text).toContain('Open Settings.')
    expect(text).toContain('![Settings button](images/a.png)')
    expect(text).toContain('The gear at the top right.')
    expect(await fs.stat(path.join(dir, 'tour', 'images', 'a.png'))).toBeTruthy()
    await expect(fs.stat(path.join(dir, 'tour.md'))).rejects.toThrow()
    expect(saved).toEqual(['tour/SKILL.md'])
    expect(result.stored).toEqual([{ name: 'a.png', alt: 'Settings button', description: 'The gear at the top right.' }])
  })

  it('previews without writing, and refuses a skill it may not change', async () => {
    const dir = path.join(root, 'skills')
    await fs.mkdir(path.join(dir, 'tour'), { recursive: true })
    await fs.writeFile(path.join(dir, 'tour', 'SKILL.md'), '---\nname: tour\ndescription: d\n---\n\nText\n')
    const tool = createAddSkillImagesTool(skillContext(dir))
    const preview = await tool.preview?.({ skill: 'tour', images: [{ source: 'shots/a.png', alt: 'A' }] }, context())
    expect(preview).toMatchObject({ kind: 'diff' })
    await expect(fs.stat(path.join(dir, 'tour', 'images'))).rejects.toThrow()

    const shared = createAddSkillImagesTool(skillContext(dir, { listSkills: () => [{ name: 'team-one', filePath: path.join(outside, 'team-one.md') }] }))
    const refused = await shared.execute({ skill: 'team-one', images: [{ source: 'shots/a.png', alt: 'A' }] }, context())
    expect(refused).toMatchObject({ isError: true, content: expect.stringContaining('not a folder Light Code saves skills in') })
    const missing = await shared.execute({ skill: 'nope', images: [{ source: 'shots/a.png', alt: 'A' }] }, context())
    expect(missing.content).toContain('no skill called')
  })
})
