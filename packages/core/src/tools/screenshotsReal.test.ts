import { existsSync, promises as fs } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { PathDenylist } from '../fs/denylist.js'
import { NodeFileSystem } from '../platform/node/filesystem.js'
import { createAnnotateImageTool, createScreenCaptureTool } from './screenshots.js'
import type { ToolExecutionContext } from './types.js'

/**
 * The two tools against a real window, with the real Rust helper. Opt-in: LC_SCREEN_HELPER (a fire-fs.exe),
 * LC_SCREEN_WINDOW (a window title on screen) and LC_SCREEN_OUT (a folder). It captures that window, then marks up
 * the controls named in LC_SCREEN_TARGETS (comma-separated) and saves an SVG beside the screenshot.
 */
const helper = process.env['LC_SCREEN_HELPER']
const window = process.env['LC_SCREEN_WINDOW']
const out = process.env['LC_SCREEN_OUT']
const targets = (process.env['LC_SCREEN_TARGETS'] ?? '').split(',').map((t) => t.trim()).filter(Boolean)

describe.skipIf(helper === undefined || !existsSync(helper) || window === undefined || out === undefined)('screenshots of a real window', () => {
  it('captures the window with its controls, and marks up the ones named', async () => {
    const root = out as string
    await fs.mkdir(root, { recursive: true })
    const context = { fs: new NodeFileSystem(), workspaceRoot: root, denylist: new PathDenylist(), readFiles: new Set<string>() } as unknown as ToolExecutionContext
    const capture = createScreenCaptureTool({ helper: () => helper })
    const shot = await capture.execute({ window, path: 'real.png', overwrite: true }, context)
    expect(shot.isError).toBeUndefined()
    console.log(shot.content.split('\n').slice(0, 30).join('\n'))
    const annotate = createAnnotateImageTool()
    const markers = targets.flatMap((target, i) =>
      i === 0
        ? [{ type: 'box' as const, target }, { type: 'number' as const, target }, { type: 'label' as const, target, text: `Click ${target.split(':').pop() ?? ''}` }]
        : [{ type: 'box' as const, target, color: 'orange' }, { type: 'number' as const, target, color: 'orange' }],
    )
    const marked = await annotate.execute({ image: 'real.png', path: 'real-marked.svg', markers, overwrite: true }, context)
    console.log(marked.content)
    expect(marked.isError).toBeUndefined()
    expect(await fs.readFile(path.join(root, 'real-marked.svg'), 'utf8')).toContain('<rect')
  }, 60_000)
})
