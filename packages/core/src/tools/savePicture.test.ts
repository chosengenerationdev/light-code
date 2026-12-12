import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { chartSvg } from '../charts/svg.js'
import { PathDenylist } from '../fs/denylist.js'
import { NodeFileSystem } from '../platform/node/filesystem.js'
import { createSavePictureTool } from './savePicture.js'
import type { ToolExecutionContext } from './types.js'

let root: string
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-picture-'))
})
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true })
})
const context = (extra: Partial<ToolExecutionContext> = {}): ToolExecutionContext =>
  ({ fs: new NodeFileSystem(), workspaceRoot: root, denylist: new PathDenylist(), readFiles: new Set<string>(), ...extra }) as unknown as ToolExecutionContext
const chart = { type: 'bar' as const, title: 'Sales <2026> & more', categories: ['A', 'B'], series: [{ name: 'Units', values: [3, 5] }] }
const tool = createSavePictureTool()

describe('save_picture', () => {
  it('saves an SVG holding the title and numbers, with nothing from the chart as markup', async () => {
    const result = await tool.execute({ path: 'out/sales.svg', chart }, context())
    expect(result.isError).toBeUndefined()
    const svg = await fs.readFile(path.join(root, 'out/sales.svg'), 'utf8')
    expect(svg).toContain('Sales &lt;2026&gt; &amp; more')
    expect(svg).toContain('>5</text>')
    expect(svg).not.toContain('var(')
  })

  it('has the page draw a PNG and saves exactly those bytes', async () => {
    const asked: number[] = []
    const result = await tool.execute(
      { path: 'flow.png', diagram: { nodes: [{ id: 'a', label: 'Start' }, { id: 'b', label: 'End' }], edges: [{ from: 'a', to: 'b' }] } },
      context({ rasterize: async (picture) => (asked.push(picture.width), { bytes: new Uint8Array([137, 80, 78, 71]) }) }),
    )
    expect(result.isError).toBeUndefined()
    expect(asked[0]).toBeGreaterThan(0)
    expect([...(await fs.readFile(path.join(root, 'flow.png')))]).toEqual([137, 80, 78, 71])
  })

  it('saves nothing, and says so, when no page can draw a PNG', async () => {
    const result = await tool.execute({ path: 'sales.png', chart }, context())
    expect(result.isError).toBe(true)
    expect(result.content).toContain('.svg')
    expect(await fs.readdir(root)).toEqual([])
  })

  it('refuses to replace a file unless asked, a path outside the workspace, and both or neither of chart and diagram', async () => {
    await fs.writeFile(path.join(root, 'a.svg'), 'mine')
    expect((await tool.execute({ path: 'a.svg', chart }, context())).isError).toBe(true)
    expect(await fs.readFile(path.join(root, 'a.svg'), 'utf8')).toBe('mine')
    expect((await tool.execute({ path: '../b.svg', chart }, context())).isError).toBe(true)
    expect((await tool.execute({ path: 'b.svg' }, context())).isError).toBe(true)
    expect((await tool.execute({ path: 'b.jpg', chart }, context())).isError).toBe(true)
    expect((await tool.execute({ path: 'a.svg', chart, overwrite: true }, context())).isError).toBeUndefined()
    expect(await tool.preview?.({ path: 'a.svg', chart, overwrite: true }, context())).toMatchObject({ kind: 'diff', after: expect.stringContaining('B: 5'), note: expect.stringContaining('REPLACES') })
  })

  it('draws every chart type, with negative and zero values, without a broken number', () => {
    const series = [{ name: 'One', values: [3, 0, 7] }, { name: 'Two', values: [1, 2, 0] }]
    for (const type of ['bar', 'stackedBar', 'groupedBar', 'line', 'multiLine'] as const) {
      const picture = chartSvg({ type, categories: ['a long category name that slants', 'b', 'c'], series, xLabel: 'X', yLabel: 'Y', note: 'From a test.' })
      expect(picture.svg).not.toMatch(/NaN|Infinity|undefined/)
      expect(picture.height).toBeGreaterThan(300)
    }
    expect(chartSvg({ type: 'bar', categories: ['a', 'b'], series: [{ name: 'x', values: [-4, 0] }] }).svg).not.toMatch(/NaN|height="-/)
    expect(chartSvg({ type: 'pie', categories: ['a', 'b'], series: [{ name: 'x', values: [1, 3] }] }).svg).toContain('75.0%')
    expect(chartSvg({ type: 'pie', categories: ['a'], series: [{ name: 'x', values: [0] }] }).svg).toContain('Every value is zero')
  })
})
