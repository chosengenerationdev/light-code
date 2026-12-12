import { promises as fs } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import { chartNumber, chartSvg, type ChartPicture } from '../charts/svg.js'
import { chartSpecSchema, type ChartSpec } from '../charts/types.js'
import { layoutDiagram } from '../diagrams/layout.js'
import { DEFAULT_PALETTE, diagramSvg } from '../diagrams/svg.js'
import { diagramSpecSchema, type DiagramSpec } from '../diagrams/types.js'
import { diagnosticsAfterEdit } from './diagnostics.js'
import { resolveToolPath } from './paths.js'
import { recordWrite } from './readStamps.js'
import type { Tool, ToolExecutionContext, ToolPreview, ToolResult } from './types.js'

const paramsSchema = z.object({
  path: z.string().min(1).describe('Where to save it, ending .png or .svg, e.g. "reports/sales.png".'),
  chart: chartSpecSchema.optional().describe('A chart to draw - the same shape show_chart takes. Give this or `diagram`.'),
  diagram: diagramSpecSchema.optional().describe('A technical diagram to draw - the same shape show_diagram takes. Give this or `chart`.'),
  overwrite: z.boolean().optional().describe('Replace a file already there. Refused without it.'),
})
export type SavePictureParams = z.infer<typeof paramsSchema>

/**
 * A chart or diagram as an image file: for a document, a slide, an email, a wiki page.
 *
 * Drawn from the same descriptions `show_chart` and `show_diagram` take, never from markup the model wrote. The SVG is
 * made here; a PNG is that SVG drawn by the chat's page (`ToolExecutionContext.rasterize`), because turning one into
 * the other needs a browser and the page is one.
 */
export function createSavePictureTool(): Tool<SavePictureParams> {
  return {
    name: 'save_picture',
    group: 'edit',
    description:
      'Save a chart or a technical diagram as an image file (PNG or SVG), to keep, send, or put in a document, slide, ' +
      'email, Confluence page or Jira issue. Give `chart` or `diagram` and a `path`. Use it when the user wants an image, ' +
      'a picture, or an export of a chart or diagram; a Mermaid block or show_chart only displays one. PNG suits ' +
      'Word, Outlook and slides; SVG stays sharp at any size.',
    parametersSchema: paramsSchema,

    async preview(params, context): Promise<ToolPreview> {
      const ready = await check(params, context)
      if ('problem' in ready) return { kind: 'text', text: ready.problem }
      return {
        kind: 'diff',
        path: params.path,
        before: '',
        after: describe(params),
        note: `Saves a ${ready.extension === '.png' ? 'PNG' : 'SVG'} picture. Below is what it draws.${ready.exists ? ' REPLACES the file already there.' : ''}`,
        ...(ready.outsideWorkspace ? { outsideWorkspace: true } : {}),
      }
    },

    async execute(params, context): Promise<ToolResult> {
      const ready = await check(params, context)
      if ('problem' in ready) return { content: ready.problem, isError: true, path: params.path }
      const picture = draw(params)
      let bytes: Uint8Array
      if (ready.extension === '.png') {
        const png = await context.rasterize?.(picture)
        if (png === undefined || 'error' in png) {
          return {
            content: `Nothing was saved: ${png?.error ?? 'a PNG is drawn by the chat window, and none is open here.'} Save it with a .svg path instead, or try again with the chat open.`,
            isError: true,
            path: params.path,
          }
        }
        bytes = png.bytes
      } else bytes = new TextEncoder().encode(picture.svg)
      await fs.mkdir(path.dirname(ready.realPath), { recursive: true })
      await fs.writeFile(ready.realPath, bytes)
      await recordWrite(context, ready.realPath)
      return {
        content:
          `Saved the ${params.chart !== undefined ? 'chart' : 'diagram'} to ${ready.realPath} (${String(Math.max(1, Math.round(bytes.length / 1024)))} KB, ` +
          `${String(picture.width)} x ${String(picture.height)}${ready.extension === '.png' ? ', at twice that resolution' : ''}). Tell the user where it is.` +
          (await diagnosticsAfterEdit(context, ready.realPath, params.path)),
        path: params.path,
      }
    },
  }
}

type Ready = { realPath: string; extension: '.png' | '.svg'; exists: boolean; outsideWorkspace: boolean }

async function check(params: SavePictureParams, context: ToolExecutionContext): Promise<Ready | { problem: string }> {
  if ((params.chart === undefined) === (params.diagram === undefined)) return { problem: 'Give exactly one of `chart` and `diagram`.' }
  const extension = path.extname(params.path).toLowerCase()
  if (extension !== '.png' && extension !== '.svg') return { problem: `"${params.path}" must end in .png or .svg.` }
  const resolved = await resolveToolPath(context, params.path, { write: true })
  if (!resolved.ok) return { problem: resolved.message }
  const exists = await context.fs.exists(resolved.realPath)
  if (exists && params.overwrite !== true) return { problem: `"${params.path}" already exists. Choose another name, or pass overwrite: true if the user wants it replaced.` }
  return { realPath: resolved.realPath, extension, exists, outsideWorkspace: resolved.outsideWorkspace === true }
}

function draw(params: SavePictureParams): ChartPicture {
  if (params.chart !== undefined) return chartSvg(params.chart)
  const layout = layoutDiagram(params.diagram as DiagramSpec)
  return { svg: diagramSvg(layout, DEFAULT_PALETTE), width: layout.width, height: layout.height }
}

/** The numbers or the boxes, for the approval: what is in the picture, not a claim about it. */
function describe(params: SavePictureParams): string {
  if (params.chart !== undefined) {
    const chart: ChartSpec = params.chart
    return [
      `${chart.type} chart${chart.title !== undefined ? `: ${chart.title}` : ''}`,
      ...chart.categories.map((category, i) => `${category}: ${chart.series.map((s) => `${chart.series.length > 1 ? `${s.name} ` : ''}${chartNumber(s.values[i] ?? 0)}`).join(', ')}`),
    ].join('\n')
  }
  const diagram = params.diagram as DiagramSpec
  const label = (id: string): string => diagram.nodes.find((node) => node.id === id)?.label ?? id
  return [
    `diagram${diagram.title !== undefined ? `: ${diagram.title}` : ''}`,
    ...diagram.nodes.map((node) => `[${node.label}]`),
    ...diagram.edges.map((edge) => `${label(edge.from)} -> ${label(edge.to)}${edge.label !== undefined ? ` (${edge.label})` : ''}`),
  ].join('\n')
}
