import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PathDenylist } from '../fs/denylist.js'
import { NodeFileSystem } from '../platform/node/filesystem.js'
import {
  annotationSvg,
  colourOf,
  createAnnotateImageTool,
  describeElements,
  elementsFileFor,
  findTarget,
  imageSize,
  resolveMarkers,
  type CaptureRecord,
  type ScreenElement,
} from './screenshots.js'
import type { ToolExecutionContext } from './types.js'

/** A real 4×2 PNG (white), as the helper writes them. */
const PNG_4x2 = Buffer.from(
  '89504e470d0a1a0a0000000d4948445200000004000000020802000000f0caea340000000e49444154789c63f88f041890390036f117e92017c5c20000000049454e44ae426082',
  'hex',
)

const elements: ScreenElement[] = [
  { name: 'Acknowledge', role: 'button', x: 950, y: 500, width: 140, height: 40 },
  { name: 'Acknowledge', role: 'text', x: 952, y: 502, width: 136, height: 36 },
  { name: 'Acknowledged 0', role: 'button', x: 960, y: 200, width: 220, height: 50 },
  { name: 'Snooze', role: 'button', x: 1100, y: 500, width: 110, height: 40 },
  { name: 'Snooze', role: 'menu item', x: 300, y: 700, width: 110, height: 30 },
  { name: 'Search the alerts', role: 'edit', x: 100, y: 210, width: 680, height: 40 },
]

describe('finding a control by name', () => {
  it('takes the exact name, preferring something one clicks over the text inside it', () => {
    expect(findTarget('acknowledge', elements)).toMatchObject({ role: 'button', x: 950 })
    expect(findTarget('Search', elements)).toMatchObject({ role: 'edit' })
  })

  it('refuses a name two controls share, until the role says which', () => {
    const both = findTarget('Snooze', elements)
    expect('problem' in both && both.problem).toContain('matches 2 controls')
    expect(findTarget('button:Snooze', elements)).toMatchObject({ x: 1100 })
    expect(findTarget('menu item:snooze', elements)).toMatchObject({ x: 300 })
  })

  it('says which names exist when nothing matches', () => {
    const none = findTarget('Delete', elements)
    expect('problem' in none && none.problem).toContain('"Acknowledge"')
    const empty = findTarget('Delete', [])
    expect('problem' in empty && empty.problem).toContain('give x, y, width, height')
  })
})

describe('markers', () => {
  it('places each marker on its control, or where it is told, in a colour', () => {
    const resolved = resolveMarkers(
      [
        { type: 'box', target: 'button:Acknowledge' },
        { type: 'number', x: 10, y: 10, width: 50, height: 20, color: 'Blue' },
      ],
      elements,
      { width: 2000, height: 1200 },
    )
    expect(resolved).toMatchObject([
      { box: { x: 950, y: 500, width: 140, height: 40 }, colour: '#e5191c', name: 'button "Acknowledge"' },
      { box: { x: 10, y: 10 }, colour: '#1d6fe0' },
    ])
    expect(resolveMarkers([{ type: 'box', x: 5000, y: 0, width: 10, height: 10 }], [], { width: 100, height: 100 })).toMatchObject({ problem: expect.stringContaining('outside') })
    expect(resolveMarkers([{ type: 'box' }], [], { width: 100, height: 100 })).toMatchObject({ problem: expect.stringContaining('give a target') })
    expect(colourOf('teal')).toBeUndefined()
    expect(colourOf('#00AA88')).toBe('#00aa88')
  })

  it('draws them over the screenshot, numbers counted in order, text escaped, a crop as the view', () => {
    const resolved = resolveMarkers(
      [
        { type: 'highlight', target: 'button:Acknowledge' },
        { type: 'box', target: 'button:Acknowledge' },
        { type: 'number', target: 'button:Snooze' },
        { type: 'number', target: 'Search the alerts' },
        { type: 'label', target: 'button:Snooze', text: 'Click <Snooze> & pick a time' },
        { type: 'arrow', target: 'button:Acknowledge', side: 'above' },
        { type: 'blur', x: 100, y: 210, width: 680, height: 40 },
      ],
      elements,
      { width: 2000, height: 1200 },
    )
    if ('problem' in resolved) throw new Error(resolved.problem)
    const { svg, width, height } = annotationSvg({ data: 'AAAA', mediaType: 'image/png', width: 2000, height: 1200 }, resolved, { x: 600, y: 300, width: 800, height: 500 })
    expect([width, height]).toEqual([800, 500])
    expect(svg).toContain('viewBox="600 300 800 500"')
    expect(svg).toContain('href="data:image/png;base64,AAAA"')
    expect(svg).toContain('stroke="#e5191c"')
    expect(svg).toContain('fill-rule="evenodd"')
    expect(svg.match(/>1<\/text>/g)?.length).toBe(1)
    expect(svg.match(/>2<\/text>/g)?.length).toBe(1)
    expect(svg).toContain('Click &lt;Snooze&gt; &amp; pick a time')
    expect(svg).toContain('feGaussianBlur')
    expect(svg).toContain('<polygon')
    expect(svg).not.toContain('<Snooze>')
  })

  it('reads a picture’s size from its header and lists controls with what one clicks first', () => {
    expect(imageSize(PNG_4x2)).toEqual({ width: 4, height: 2, mediaType: 'image/png' })
    expect(imageSize(Buffer.from('hello'))).toBeUndefined()
    const text = describeElements(elements)
    expect(text.split('\n')[0]).toContain('button "Acknowledge" at x 950, y 500, 140×40')
    expect(text.indexOf('text "Acknowledge"')).toBeGreaterThan(text.indexOf('edit "Search'))
  })
})

describe('annotate_image', () => {
  let root: string
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-annotate-'))
  })
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })
  const context = (extra: Partial<ToolExecutionContext> = {}): ToolExecutionContext =>
    ({ fs: new NodeFileSystem(), workspaceRoot: root, denylist: new PathDenylist(), readFiles: new Set<string>(), ...extra }) as unknown as ToolExecutionContext

  it('puts a box around a control named in the capture’s list, shows where in the approval, and keeps the screenshot', async () => {
    const shot = path.join(root, 'shots', 'one.png')
    await fs.mkdir(path.dirname(shot), { recursive: true })
    await fs.writeFile(shot, PNG_4x2)
    const record: CaptureRecord = { picture: 'one.png', width: 4, height: 2, origin: { x: 0, y: 0 }, capturedAt: '', elements: [{ name: 'Go', role: 'button', x: 1, y: 0, width: 2, height: 1 }] }
    await fs.writeFile(elementsFileFor(shot), JSON.stringify(record))
    const tool = createAnnotateImageTool()
    const params = { image: 'shots/one.png', path: 'shots/one-marked.svg', markers: [{ type: 'box' as const, target: 'Go' }] }
    const preview = await tool.preview?.(params, context())
    expect(preview).toMatchObject({ kind: 'diff', after: expect.stringContaining('box in #e5191c around button "Go" at 1,0 2×1') })
    const result = await tool.execute(params, context())
    expect(result.isError).toBeUndefined()
    expect(await fs.readFile(path.join(root, 'shots/one-marked.svg'), 'utf8')).toContain('<rect')
    expect((await fs.readFile(shot)).equals(PNG_4x2)).toBe(true)
    // Never over the screenshot itself.
    expect(await tool.execute({ ...params, path: 'shots/one.png', overwrite: true }, context())).toMatchObject({ isError: true, content: expect.stringContaining('another name') })
  })

  it('has the page draw a PNG at the screenshot’s own size', async () => {
    await fs.writeFile(path.join(root, 'a.png'), PNG_4x2)
    const asked: unknown[] = []
    const tool = createAnnotateImageTool()
    const result = await tool.execute(
      { image: 'a.png', path: 'b.png', markers: [{ type: 'box', x: 0, y: 0, width: 2, height: 2 }] },
      context({ rasterize: async (picture) => (asked.push(picture), { bytes: new Uint8Array([137, 80, 78, 71]) }) }),
    )
    expect(result.isError).toBeUndefined()
    expect(asked[0]).toMatchObject({ width: 4, height: 2, scale: 1 })
  })
})
