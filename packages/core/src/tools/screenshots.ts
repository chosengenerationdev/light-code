import { promises as fs } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

import { runFastFs } from './fastFs.js'
import { resolveToolPath } from './paths.js'
import { recordWrite } from './readStamps.js'
import type { Tool, ToolExecutionContext, ToolPreview, ToolResult } from './types.js'

/**
 * Screenshots for tutorials, and markers drawn on them (asked for: "tools to take screenshots and to add markers on
 * the screen grab ... if a tutorial is about clicking a button, a red outline rectangle around the button").
 *
 * `screen_capture` asks the Rust helper (`screen.rs`) for a PNG of a window, the screen or a region, and keeps beside
 * it, in `<picture>.elements.json`, where each named control of that window is in the picture - read from Windows UI
 * Automation. `annotate_image` then puts a marker around "the Acknowledge button" by that name, exactly, instead of
 * where a model guesses it is from looking at pixels. Markers are drawn as SVG over the picture; a PNG is that SVG drawn
 * by the chat's page, as `save_picture` does.
 */

export interface ScreenElement {
  name: string
  role: string
  x: number
  y: number
  width: number
  height: number
  id?: string
  help?: string
}

export interface CaptureRecord {
  picture: string
  window?: { title: string; process?: string }
  width: number
  height: number
  origin: { x: number; y: number }
  capturedAt: string
  elements: ScreenElement[]
}

/** Where a picture's control list is kept. */
export function elementsFileFor(picture: string): string {
  return `${picture}.elements.json`
}

// ─── screen_capture ─────────────────────────────────────────────────────────

const regionSchema = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() })

const captureSchema = z.object({
  action: z.enum(['capture', 'windows']).optional().describe('"capture" (default) takes a picture; "windows" lists the windows on screen with their titles, to choose one.'),
  window: z.string().optional().describe('The window to capture: its title or a part of it (case ignored), e.g. "Fire Code" or "Visual Studio Code". Only that window is in the picture, even when it is partly covered.'),
  screen: z.boolean().optional().describe('Capture the whole screen (every monitor) instead of one window.'),
  region: regionSchema.optional().describe('Capture this part of the screen instead, in screen pixels.'),
  path: z.string().optional().describe('Where to save the PNG, e.g. "tutorial/01-open-settings.png". Needed for capture.'),
  delaySeconds: z.number().int().min(0).max(30).optional().describe('Wait this long first - time for the user to open a menu or hover over something to show it.'),
  look: z.boolean().optional().describe('Also show you the picture (when the model can see images). Its controls are listed either way.'),
  overwrite: z.boolean().optional().describe('Replace a file already there. Refused without it.'),
})
export type ScreenCaptureParams = z.infer<typeof captureSchema>

/** The roles a tutorial points at first, then the rest. */
const POINTED_AT = ['button', 'toggle button', 'link', 'tab item', 'menu item', 'check box', 'radio button', 'combo box', 'edit', 'list item', 'heading', 'tree item']

/** The controls as the model reads them: pointed-at ones first, each with where it is. Exported for tests. */
export function describeElements(elements: readonly ScreenElement[], limit = 200): string {
  const rank = (e: ScreenElement): number => {
    const at = POINTED_AT.indexOf(e.role.toLowerCase())
    return at === -1 ? POINTED_AT.length : at
  }
  const sorted = [...elements].map((e, i) => ({ e, i })).sort((a, b) => rank(a.e) - rank(b.e) || a.i - b.i).slice(0, limit)
  const lines = sorted.map(({ e }) => `- ${e.role || 'element'} "${e.name.replace(/\s+/g, ' ').slice(0, 80)}" at x ${String(e.x)}, y ${String(e.y)}, ${String(e.width)}×${String(e.height)}${e.help !== undefined ? ` (tooltip: ${e.help.slice(0, 60)})` : ''}`)
  const more = elements.length - sorted.length
  return lines.join('\n') + (more > 0 ? `\n…and ${String(more)} more in the elements file.` : '')
}

export function createScreenCaptureTool(options: { helper: () => string | undefined }): Tool<ScreenCaptureParams> {
  return {
    name: 'screen_capture',
    group: 'edit',
    description:
      'Take a screenshot for a tutorial or a how-to: one window (by its title), the whole screen, or a region, saved as a ' +
      'PNG. For a window it also lists its named controls - buttons, tabs, fields, links - with where each is in the picture, ' +
      'so annotate_image can put a marker exactly around one by its name. action "windows" lists the windows to choose from. ' +
      'Use delaySeconds when the user needs a moment to open a menu first. It only reads the screen; it clicks nothing.',
    parametersSchema: captureSchema,

    async preview(params, context): Promise<ToolPreview> {
      if ((params.action ?? 'capture') === 'windows') return { kind: 'text', text: 'Lists the titles of the windows on screen (nothing is captured).' }
      const ready = await checkCapture(params, context)
      if ('problem' in ready) return { kind: 'text', text: ready.problem }
      return {
        kind: 'text',
        text:
          `Takes a screenshot of ${what(params)}${params.delaySeconds ? ` after ${String(params.delaySeconds)} seconds` : ''} and saves it as ${ready.realPath}` +
          `${ready.exists ? ' (REPLACES the file there)' : ''}.` +
          `${params.window !== undefined ? ' The names and positions of the window’s controls are saved beside it.' : ''}` +
          `${params.look === true ? ' The picture is also shown to the model.' : ''} Whatever is on screen in that area is in the picture.`,
      }
    },

    async execute(params, context): Promise<ToolResult> {
      const helper = options.helper()
      if (helper === undefined) return { content: 'Screenshots are taken by the Rust helper, which is not available here.', isError: true }
      if ((params.action ?? 'capture') === 'windows') {
        const answer = await runFastFs(helper, { op: 'screen', action: 'windows' }, context.signal)
        if (answer.ok !== true) return { content: `The windows could not be listed: ${String(answer.error)}`, isError: true }
        const list = (answer.windows as { title: string; process: string; width: number; height: number; minimized: boolean }[]) ?? []
        return { content: list.length === 0 ? 'No windows are on screen.' : `Windows on screen:\n${list.map((w) => `- "${w.title}" (${w.process}, ${String(w.width)}×${String(w.height)}${w.minimized ? ', minimised' : ''})`).join('\n')}` }
      }
      const ready = await checkCapture(params, context)
      if ('problem' in ready) return { content: ready.problem, isError: true }
      if (params.delaySeconds !== undefined && params.delaySeconds > 0) await new Promise((resolve) => setTimeout(resolve, (params.delaySeconds ?? 0) * 1000))
      await fs.mkdir(path.dirname(ready.realPath), { recursive: true })
      const request: Record<string, unknown> = { op: 'screen', action: 'capture', out: ready.realPath }
      if (params.window !== undefined) request.window = params.window
      else if (params.region !== undefined) request.region = params.region
      const answer = await runFastFs(helper, request, context.signal)
      if (answer.ok !== true) return { content: `No screenshot was taken: ${String(answer.error)}`, isError: true }
      const elements = (answer.elements as ScreenElement[] | undefined) ?? []
      const window = answer.window as { title: string; process?: string } | null | undefined
      const record: CaptureRecord = {
        picture: path.basename(ready.realPath),
        ...(window !== null && window !== undefined ? { window } : {}),
        width: answer.width as number,
        height: answer.height as number,
        origin: answer.origin as { x: number; y: number },
        capturedAt: new Date().toISOString(),
        elements,
      }
      await fs.writeFile(elementsFileFor(ready.realPath), JSON.stringify(record, null, 2))
      await recordWrite(context, ready.realPath)
      const images: ToolResult['images'] = []
      if (params.look === true) images.push({ label: `Screenshot ${path.basename(ready.realPath)}`, mediaType: 'image/png', data: (await fs.readFile(ready.realPath)).toString('base64') })
      return {
        content:
          `Saved ${ready.realPath} (${String(record.width)}×${String(record.height)}, ${String(Math.max(1, Math.round((answer.bytes as number) / 1024)))} KB)` +
          `${window ? ` of "${window.title}"` : ''}.` +
          (elements.length > 0
            ? `\n\nIts named controls (${String(elements.length)}), in picture pixels - give annotate_image a marker's \`target\` as one of these names ("role:name" when two share a name):\n${describeElements(elements)}`
            : params.window !== undefined
              ? `\n\nIts controls could not be read${answer.elementsProblem ? `: ${String(answer.elementsProblem)}` : ''}; give annotate_image positions in picture pixels instead.`
              : '\n\nA screen or region capture lists no controls; give annotate_image positions in picture pixels, or capture the window itself.'),
        path: ready.realPath,
        ...(images.length > 0 ? { images } : {}),
      }
    },
  }
}

function what(params: ScreenCaptureParams): string {
  if (params.window !== undefined) return `the window "${params.window}"`
  if (params.region !== undefined) return `the screen area at ${String(params.region.x)},${String(params.region.y)} (${String(params.region.width)}×${String(params.region.height)})`
  return 'the whole screen'
}

async function checkCapture(params: ScreenCaptureParams, context: ToolExecutionContext): Promise<{ realPath: string; exists: boolean } | { problem: string }> {
  const targets = [params.window !== undefined, params.screen === true, params.region !== undefined].filter(Boolean).length
  if (targets !== 1) return { problem: 'Say what to capture: exactly one of `window` (a title), `screen: true` or `region`.' }
  if (params.path === undefined || params.path.trim() === '') return { problem: 'Say where to save the screenshot (`path`, ending .png).' }
  if (path.extname(params.path).toLowerCase() !== '.png') return { problem: `"${params.path}" must end in .png.` }
  const resolved = await resolveToolPath(context, params.path, { write: true })
  if (!resolved.ok) return { problem: resolved.message }
  const exists = await context.fs.exists(resolved.realPath)
  if (exists && params.overwrite !== true) return { problem: `"${params.path}" already exists. Choose another name, or pass overwrite: true.` }
  return { realPath: resolved.realPath, exists }
}

// ─── annotate_image ─────────────────────────────────────────────────────────

const markerSchema = z.object({
  type: z
    .enum(['box', 'circle', 'arrow', 'number', 'label', 'highlight', 'blur'])
    .describe('box: a coloured outline rectangle (the usual "click here"); circle: an outline ellipse; arrow: an arrow pointing at it; number: a numbered step badge beside it; label: a text callout beside it; highlight: darken everything else; blur: hide what is there (names, numbers).'),
  target: z.string().optional().describe('A control by its name from screen_capture’s list, e.g. "Acknowledge", or "button:Snooze" to say its role too. Exactly one must match. Else give x, y, width, height.'),
  x: z.number().optional().describe('Left edge in picture pixels, when there is no target.'),
  y: z.number().optional().describe('Top edge in picture pixels.'),
  width: z.number().positive().optional().describe('Width in picture pixels.'),
  height: z.number().positive().optional().describe('Height in picture pixels.'),
  color: z.string().optional().describe('red (default), orange, yellow, green, blue, purple, pink, black, white, or #rrggbb.'),
  text: z.string().max(200).optional().describe('The number for "number" (default: its place among the numbers), the words for "label".'),
  side: z.enum(['left', 'right', 'above', 'below']).optional().describe('Where a number, label or arrow sits relative to it; chosen by room when not given.'),
  thickness: z.number().min(1).max(20).optional().describe('Line width in picture pixels (default scales with the picture).'),
  padding: z.number().min(0).max(100).optional().describe('Space between the control and a box or circle (default 6).'),
})
export type Marker = z.infer<typeof markerSchema>

const annotateSchema = z.object({
  image: z.string().min(1).describe('The screenshot: a PNG (or JPEG) path, usually one screen_capture saved.'),
  path: z.string().min(1).describe('Where to save the marked-up picture, ending .png or .svg. Never the same file as `image`.'),
  markers: z.array(markerSchema).min(1).max(40).describe('What to draw, in order (later ones on top).'),
  crop: z
    .object({
      target: z.string().optional(),
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      padding: z.number().min(0).max(2000).optional(),
    })
    .optional()
    .describe('Keep only this part: a control by name (with `padding` around it, default 120) or x/y/width/height. Leave out for the whole picture.'),
  overwrite: z.boolean().optional().describe('Replace a file already there. Refused without it.'),
})
export type AnnotateParams = z.infer<typeof annotateSchema>

type Box = { x: number; y: number; width: number; height: number }

const COLOURS: Record<string, string> = {
  red: '#e5191c',
  orange: '#f28c18',
  yellow: '#f5c400',
  green: '#1f9d55',
  blue: '#1d6fe0',
  purple: '#8a3ffc',
  pink: '#e0368c',
  black: '#111111',
  white: '#ffffff',
}

export function colourOf(colour: string | undefined): string | undefined {
  if (colour === undefined || colour.trim() === '') return COLOURS.red
  const c = colour.trim().toLowerCase()
  if (COLOURS[c] !== undefined) return COLOURS[c]
  return /^#[0-9a-f]{6}$/.test(c) || /^#[0-9a-f]{3}$/.test(c) ? c : undefined
}

const escapeXml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/**
 * Which control a target names: `role:name` filters by role; the name matches exactly (case and spacing ignored), else
 * it is the only one containing it. Ambiguity is refused with the candidates and where they are - a marker around the
 * wrong button is the one mistake a tutorial cannot have. Exported for tests.
 */
export function findTarget(target: string, elements: readonly ScreenElement[]): ScreenElement | { problem: string } {
  const norm = (s: string): string => s.replace(/\s+/g, ' ').trim().toLowerCase()
  let role: string | undefined
  let name = target
  const colon = target.indexOf(':')
  if (colon > 0) {
    const maybeRole = norm(target.slice(0, colon))
    if (elements.some((e) => norm(e.role) === maybeRole)) {
      role = maybeRole
      name = target.slice(colon + 1)
    }
  }
  const wanted = norm(name)
  const pool = elements.filter((e) => role === undefined || norm(e.role) === role)
  const describeOne = (e: ScreenElement): string => `${e.role} "${e.name.slice(0, 60)}" at ${String(e.x)},${String(e.y)}`
  // The same control is often reported twice (a button and the text inside it): the same box counts once.
  const distinct = (list: ScreenElement[]): ScreenElement[] => {
    const out: ScreenElement[] = []
    for (const e of list) if (!out.some((o) => Math.abs(o.x - e.x) <= 4 && Math.abs(o.y - e.y) <= 4 && Math.abs(o.width - e.width) <= 8 && Math.abs(o.height - e.height) <= 8)) out.push(e)
    return out
  }
  const prefer = (list: ScreenElement[]): ScreenElement[] => {
    const pointed = list.filter((e) => POINTED_AT.includes(e.role.toLowerCase()))
    return distinct(pointed.length > 0 ? pointed : list)
  }
  const exact = prefer(pool.filter((e) => norm(e.name) === wanted))
  if (exact.length === 1) return exact[0] as ScreenElement
  if (exact.length > 1) return { problem: `"${target}" matches ${String(exact.length)} controls: ${exact.slice(0, 8).map(describeOne).join('; ')}. Add the role ("button:${name.trim()}") or give x, y, width, height.` }
  const containing = prefer(pool.filter((e) => norm(e.name).includes(wanted)))
  if (containing.length === 1) return containing[0] as ScreenElement
  if (containing.length > 1) return { problem: `"${target}" is in the names of ${String(containing.length)} controls: ${containing.slice(0, 8).map(describeOne).join('; ')}. Give more of the name, or its role.` }
  return { problem: `No control in the screenshot is named "${target}".${pool.length > 0 ? ` Some that are: ${prefer(pool).slice(0, 12).map((e) => `"${e.name.slice(0, 40)}"`).join(', ')}.` : ' The screenshot has no control list (it was not of one window); give x, y, width, height.'}` }
}

/** A PNG's or JPEG's size, from its header. Exported for tests. */
export function imageSize(bytes: Uint8Array): { width: number; height: number; mediaType: string } | undefined {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return { width: view.getUint32(16), height: view.getUint32(20), mediaType: 'image/png' }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return undefined
      const marker = bytes[i + 1] as number
      const length = ((bytes[i + 2] as number) << 8) | (bytes[i + 3] as number)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: ((bytes[i + 5] as number) << 8) | (bytes[i + 6] as number), width: ((bytes[i + 7] as number) << 8) | (bytes[i + 8] as number), mediaType: 'image/jpeg' }
      }
      i += 2 + length
    }
  }
  return undefined
}

export interface ResolvedMarker {
  marker: Marker
  box: Box
  colour: string
  name?: string
}

/** Every marker's box and colour, or the first problem. Exported for tests. */
export function resolveMarkers(markers: readonly Marker[], elements: readonly ScreenElement[], size: { width: number; height: number }): ResolvedMarker[] | { problem: string } {
  const out: ResolvedMarker[] = []
  for (const [i, marker] of markers.entries()) {
    const colour = colourOf(marker.color)
    if (colour === undefined) return { problem: `Marker ${String(i + 1)}: "${marker.color ?? ''}" is not a colour - use red, orange, yellow, green, blue, purple, pink, black, white or #rrggbb.` }
    let box: Box
    let name: string | undefined
    if (marker.target !== undefined && marker.target.trim() !== '') {
      const found = findTarget(marker.target, elements)
      if ('problem' in found) return { problem: `Marker ${String(i + 1)}: ${found.problem}` }
      box = { x: found.x, y: found.y, width: found.width, height: found.height }
      name = `${found.role} "${found.name.slice(0, 60)}"`
    } else if (marker.x !== undefined && marker.y !== undefined && marker.width !== undefined && marker.height !== undefined) {
      box = { x: marker.x, y: marker.y, width: marker.width, height: marker.height }
    } else return { problem: `Marker ${String(i + 1)}: give a target (a control's name) or x, y, width and height.` }
    if (box.x >= size.width || box.y >= size.height || box.x + box.width <= 0 || box.y + box.height <= 0) {
      return { problem: `Marker ${String(i + 1)} (${String(box.x)},${String(box.y)} ${String(box.width)}×${String(box.height)}) is outside the ${String(size.width)}×${String(size.height)} picture.` }
    }
    out.push({ marker, box, colour, ...(name !== undefined ? { name } : {}) })
  }
  return out
}

/** The marked-up picture as SVG, the screenshot embedded. Exported for tests. */
export function annotationSvg(
  image: { data: string; mediaType: string; width: number; height: number },
  markers: readonly ResolvedMarker[],
  crop?: Box,
  controls: readonly Box[] = [],
): { svg: string; width: number; height: number } {
  const view = crop ?? { x: 0, y: 0, width: image.width, height: image.height }
  const scale = Math.max(1, Math.min(image.width, image.height) / 700)
  const parts: string[] = []
  const defs: string[] = []
  let numbers = 0
  // What a badge or a callout should not cover: the other controls on screen - not big containers, not the one it is
  // about or anything holding it - and the badges and callouts already placed.
  const placed: Box[] = []
  const overlap = (a: Box, c: Box): number => Math.max(0, Math.min(a.x + a.width, c.x + c.width) - Math.max(a.x, c.x)) * Math.max(0, Math.min(a.y + a.height, c.y + c.height) - Math.max(a.y, c.y))
  const contains = (outer: Box, inner: Box): boolean => outer.x <= inner.x + 2 && outer.y <= inner.y + 2 && outer.x + outer.width >= inner.x + inner.width - 2 && outer.y + outer.height >= inner.y + inner.height - 2
  const area = view.width * view.height
  const blockers = (about: Box): Box[] => [...controls.filter((c) => c.width * c.height < area * 0.08 && !contains(c, about) && !contains(about, c)), ...placed]
  /** The least-covering of the candidate places, all inside the picture; the explicit side when one was given. */
  const choose = (about: Box, candidates: Record<'left' | 'right' | 'above' | 'below', Box>, side: 'left' | 'right' | 'above' | 'below' | undefined): Box => {
    if (side !== undefined) return candidates[side]
    const obstacles = blockers(about)
    const cost = (c: Box): number => {
      const outside = c.width * c.height - overlap(c, view)
      return outside * 4 + obstacles.reduce((sum, o) => sum + overlap(c, o), 0)
    }
    return (['left', 'above', 'right', 'below'] as const).map((s) => candidates[s]).reduce((best, c) => (cost(c) < cost(best) ? c : best))
  }
  const room = (b: Box): 'left' | 'right' | 'above' | 'below' => {
    const space = { left: b.x - view.x, right: view.x + view.width - (b.x + b.width), above: b.y - view.y, below: view.y + view.height - (b.y + b.height) }
    return (Object.entries(space).sort((a, c) => c[1] - a[1])[0]?.[0] ?? 'right') as 'left' | 'right' | 'above' | 'below'
  }
  for (const [i, m] of markers.entries()) {
    const { box: b, colour } = m
    const t = m.marker.thickness ?? Math.round(3 * scale)
    const pad = m.marker.padding ?? 6
    const outer = { x: b.x - pad, y: b.y - pad, width: b.width + pad * 2, height: b.height + pad * 2 }
    const cx = b.x + b.width / 2
    const cy = b.y + b.height / 2
    switch (m.marker.type) {
      case 'box':
        parts.push(`<rect x="${String(outer.x)}" y="${String(outer.y)}" width="${String(outer.width)}" height="${String(outer.height)}" rx="${String(Math.round(4 * scale))}" fill="none" stroke="${colour}" stroke-width="${String(t)}"/>`)
        break
      case 'circle':
        parts.push(`<ellipse cx="${String(cx)}" cy="${String(cy)}" rx="${String(outer.width / 2 + pad)}" ry="${String(outer.height / 2 + pad)}" fill="none" stroke="${colour}" stroke-width="${String(t)}"/>`)
        break
      case 'highlight':
        parts.push(
          `<path fill="rgba(0,0,0,0.55)" fill-rule="evenodd" d="M${String(view.x)} ${String(view.y)}h${String(view.width)}v${String(view.height)}h${String(-view.width)}Z M${String(outer.x)} ${String(outer.y)}v${String(outer.height)}h${String(outer.width)}v${String(-outer.height)}Z"/>`,
          `<rect x="${String(outer.x)}" y="${String(outer.y)}" width="${String(outer.width)}" height="${String(outer.height)}" rx="${String(Math.round(4 * scale))}" fill="none" stroke="${colour}" stroke-width="${String(t)}"/>`,
        )
        break
      case 'blur':
        defs.push(`<clipPath id="c${String(i)}"><rect x="${String(b.x)}" y="${String(b.y)}" width="${String(b.width)}" height="${String(b.height)}"/></clipPath><filter id="f${String(i)}" x="0" y="0" width="100%" height="100%"><feGaussianBlur stdDeviation="${String(Math.round(8 * scale))}"/></filter>`)
        parts.push(`<g clip-path="url(#c${String(i)})"><rect x="${String(b.x)}" y="${String(b.y)}" width="${String(b.width)}" height="${String(b.height)}" fill="#808080"/><image href="data:${image.mediaType};base64,${image.data}" x="0" y="0" width="${String(image.width)}" height="${String(image.height)}" filter="url(#f${String(i)})"/></g>`)
        break
      case 'arrow': {
        const side = m.marker.side ?? room(b)
        const length = 90 * scale
        const end = { left: { x: b.x - pad, y: cy }, right: { x: b.x + b.width + pad, y: cy }, above: { x: cx, y: b.y - pad }, below: { x: cx, y: b.y + b.height + pad } }[side]
        const start = { left: { x: end.x - length, y: end.y - length * 0.35 }, right: { x: end.x + length, y: end.y - length * 0.35 }, above: { x: end.x - length * 0.35, y: end.y - length }, below: { x: end.x - length * 0.35, y: end.y + length } }[side]
        const angle = Math.atan2(end.y - start.y, end.x - start.x)
        const head = 18 * scale
        const w = (a: number): string => `${String(end.x - head * Math.cos(angle + a))},${String(end.y - head * Math.sin(angle + a))}`
        const lineEnd = { x: end.x - head * 0.7 * Math.cos(angle), y: end.y - head * 0.7 * Math.sin(angle) }
        parts.push(
          `<line x1="${String(start.x)}" y1="${String(start.y)}" x2="${String(lineEnd.x)}" y2="${String(lineEnd.y)}" stroke="${colour}" stroke-width="${String(t + 1)}" stroke-linecap="round"/>`,
          `<polygon points="${String(end.x)},${String(end.y)} ${w(0.45)} ${w(-0.45)}" fill="${colour}"/>`,
        )
        if (m.marker.text !== undefined) {
          const { width: w, height: h } = calloutSize(m.marker.text, scale)
          const x = side === 'left' ? start.x - w : side === 'right' ? start.x : start.x - w / 2
          const y = side === 'above' ? start.y - h : side === 'below' ? start.y : start.y - h / 2
          const box = { x: Math.max(view.x + 2, Math.min(view.x + view.width - w - 2, x)), y: Math.max(view.y + 2, Math.min(view.y + view.height - h - 2, y)), width: w, height: h }
          placed.push(box)
          parts.push(calloutAt(m.marker.text, box.x, box.y, colour, scale))
        }
        break
      }
      case 'number': {
        numbers += 1
        const text = (m.marker.text ?? String(numbers)).slice(0, 3)
        const r = 15 * scale
        const d = r * 2
        const gap = 4 * scale
        const spot = choose(
          b,
          {
            left: { x: b.x - pad - gap - d, y: cy - r, width: d, height: d },
            right: { x: b.x + b.width + pad + gap, y: cy - r, width: d, height: d },
            above: { x: cx - r, y: b.y - pad - gap - d, width: d, height: d },
            below: { x: cx - r, y: b.y + b.height + pad + gap, width: d, height: d },
          },
          m.marker.side,
        )
        placed.push(spot)
        const x = Math.max(view.x + r + 2, Math.min(view.x + view.width - r - 2, spot.x + r))
        const y = Math.max(view.y + r + 2, Math.min(view.y + view.height - r - 2, spot.y + r))
        parts.push(
          `<circle cx="${String(x)}" cy="${String(y)}" r="${String(r)}" fill="${colour}" stroke="#ffffff" stroke-width="${String(Math.max(2, Math.round(2 * scale)))}"/>`,
          `<text x="${String(x)}" y="${String(y)}" fill="#ffffff" font-family="Segoe UI, Arial, sans-serif" font-weight="700" font-size="${String(Math.round(16 * scale))}" text-anchor="middle" dominant-baseline="central">${escapeXml(text)}</text>`,
        )
        break
      }
      case 'label': {
        const text = m.marker.text ?? m.name ?? ''
        const { width: w, height: h } = calloutSize(text, scale)
        const gap = 10 * scale
        const spot = choose(
          b,
          {
            left: { x: b.x - pad - gap - w, y: cy - h / 2, width: w, height: h },
            right: { x: b.x + b.width + pad + gap, y: cy - h / 2, width: w, height: h },
            above: { x: cx - w / 2, y: b.y - pad - gap - h, width: w, height: h },
            below: { x: cx - w / 2, y: b.y + b.height + pad + gap, width: w, height: h },
          },
          m.marker.side,
        )
        const x = Math.max(view.x + 2, Math.min(view.x + view.width - w - 2, spot.x))
        const y = Math.max(view.y + 2, Math.min(view.y + view.height - h - 2, spot.y))
        placed.push({ x, y, width: w, height: h })
        parts.push(calloutAt(text, x, y, colour, scale))
        break
      }
    }
  }
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(view.width)}" height="${String(view.height)}" viewBox="${String(view.x)} ${String(view.y)} ${String(view.width)} ${String(view.height)}">` +
    (defs.length > 0 ? `<defs>${defs.join('')}</defs>` : '') +
    `<image href="data:${image.mediaType};base64,${image.data}" x="0" y="0" width="${String(image.width)}" height="${String(image.height)}"/>` +
    parts.join('') +
    '</svg>'
  return { svg, width: view.width, height: view.height }
}

function calloutSize(text: string, scale: number): { width: number; height: number } {
  const size = Math.round(15 * scale)
  const lines = wrap(text, 34)
  return { width: Math.max(...lines.map((l) => l.length)) * size * 0.56 + size * 1.2, height: lines.length * size * 1.3 + size * 0.8 }
}

/** A text box in the marker's colour, its top-left corner at x, y. */
function calloutAt(text: string, x: number, y: number, colour: string, scale: number): string {
  const size = Math.round(15 * scale)
  const lines = wrap(text, 34)
  const { width, height } = calloutSize(text, scale)
  const textColour = colour === COLOURS.yellow || colour === COLOURS.white ? '#111111' : '#ffffff'
  return (
    `<rect x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(height)}" rx="${String(Math.round(6 * scale))}" fill="${colour}" stroke="#ffffff" stroke-width="${String(Math.max(1, Math.round(1.5 * scale)))}"/>` +
    lines
      .map((line, n) => `<text x="${String(x + size * 0.6)}" y="${String(y + size * 0.4 + size * 1.3 * n + size)}" fill="${textColour}" font-family="Segoe UI, Arial, sans-serif" font-weight="600" font-size="${String(size)}">${escapeXml(line)}</text>`)
      .join('')
  )
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split(/\r?\n/)) {
    let line = ''
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line !== '' && line.length + 1 + word.length > width) {
        lines.push(line)
        line = word
      } else line = line === '' ? word : `${line} ${word}`
    }
    lines.push(line)
  }
  return lines.slice(0, 6)
}

interface Prepared {
  imagePath: string
  outPath: string
  extension: '.png' | '.svg'
  exists: boolean
  outsideWorkspace: boolean
  size: { width: number; height: number; mediaType: string }
  bytes: Buffer
  markers: ResolvedMarker[]
  crop?: Box
  controls: Box[]
}

async function prepare(params: AnnotateParams, context: ToolExecutionContext): Promise<Prepared | { problem: string }> {
  const source = await resolveToolPath(context, params.image)
  if (!source.ok) return { problem: source.message }
  const extension = path.extname(params.path).toLowerCase()
  if (extension !== '.png' && extension !== '.svg') return { problem: `"${params.path}" must end in .png or .svg.` }
  const out = await resolveToolPath(context, params.path, { write: true })
  if (!out.ok) return { problem: out.message }
  if (path.resolve(out.realPath).toLowerCase() === path.resolve(source.realPath).toLowerCase()) return { problem: 'Save the marked-up picture under another name: the screenshot itself is kept as it was taken.' }
  let bytes: Buffer
  try {
    bytes = await fs.readFile(source.realPath)
  } catch {
    return { problem: `"${params.image}" could not be read.` }
  }
  const size = imageSize(bytes)
  if (size === undefined) return { problem: `"${params.image}" is not a PNG or JPEG picture.` }
  if (bytes.length > 25 * 1024 * 1024) return { problem: `"${params.image}" is larger than 25 MB.` }
  let elements: ScreenElement[] = []
  try {
    elements = (JSON.parse(await fs.readFile(elementsFileFor(source.realPath), 'utf8')) as CaptureRecord).elements ?? []
  } catch {
    // No control list: only positions can be given.
  }
  const markers = resolveMarkers(params.markers, elements, size)
  if ('problem' in markers) return markers
  let crop: Box | undefined
  if (params.crop !== undefined) {
    const c = params.crop
    let area: Box
    if (c.target !== undefined) {
      const found = findTarget(c.target, elements)
      if ('problem' in found) return { problem: `Crop: ${found.problem}` }
      const pad = c.padding ?? 120
      area = { x: found.x - pad, y: found.y - pad, width: found.width + pad * 2, height: found.height + pad * 2 }
    } else if (c.x !== undefined && c.y !== undefined && c.width !== undefined && c.height !== undefined) {
      area = { x: c.x, y: c.y, width: c.width, height: c.height }
    } else return { problem: 'Crop: give a target or x, y, width and height.' }
    const x = Math.max(0, Math.round(area.x))
    const y = Math.max(0, Math.round(area.y))
    crop = { x, y, width: Math.min(size.width - x, Math.round(area.width + Math.min(0, area.x))), height: Math.min(size.height - y, Math.round(area.height + Math.min(0, area.y))) }
    if (crop.width < 8 || crop.height < 8) return { problem: 'Crop: that area is outside the picture.' }
  }
  const exists = await context.fs.exists(out.realPath)
  if (exists && params.overwrite !== true) return { problem: `"${params.path}" already exists. Choose another name, or pass overwrite: true.` }
  return { imagePath: source.realPath, outPath: out.realPath, extension, exists, outsideWorkspace: out.outsideWorkspace === true, size, bytes, markers, controls: elements.map((e) => ({ x: e.x, y: e.y, width: e.width, height: e.height })), ...(crop !== undefined ? { crop } : {}) }
}

export function createAnnotateImageTool(): Tool<AnnotateParams> {
  return {
    name: 'annotate_image',
    group: 'edit',
    description:
      'Mark up a screenshot for a tutorial: a red box around the button to click, numbered steps, arrows, text callouts, ' +
      'dimming everything but one area, or blurring private details - then save it as PNG or SVG (the screenshot itself is ' +
      'kept). Point each marker at a control by its name from screen_capture’s list (`target`), which places it exactly; ' +
      'use x/y/width/height only for what has no name. `crop` keeps just the part that matters.',
    parametersSchema: annotateSchema,

    async preview(params, context): Promise<ToolPreview> {
      const ready = await prepare(params, context)
      if ('problem' in ready) return { kind: 'text', text: ready.problem }
      return {
        kind: 'diff',
        path: params.path,
        before: '',
        after: [
          `${path.basename(ready.imagePath)} (${String(ready.size.width)}×${String(ready.size.height)})${ready.crop ? `, cropped to ${String(ready.crop.x)},${String(ready.crop.y)} ${String(ready.crop.width)}×${String(ready.crop.height)}` : ''}`,
          ...ready.markers.map((m, i) => `${String(i + 1)}. ${m.marker.type} in ${m.colour} around ${m.name ?? 'the area'} at ${String(Math.round(m.box.x))},${String(Math.round(m.box.y))} ${String(Math.round(m.box.width))}×${String(Math.round(m.box.height))}${m.marker.text !== undefined ? `: "${m.marker.text}"` : ''}`),
        ].join('\n'),
        note: `Saves a marked-up ${ready.extension === '.png' ? 'PNG' : 'SVG'}; the screenshot is not changed.${ready.exists ? ' REPLACES the file already there.' : ''}`,
        ...(ready.outsideWorkspace ? { outsideWorkspace: true } : {}),
      }
    },

    async execute(params, context): Promise<ToolResult> {
      const ready = await prepare(params, context)
      if ('problem' in ready) return { content: ready.problem, isError: true, path: params.path }
      const picture = annotationSvg({ data: ready.bytes.toString('base64'), mediaType: ready.size.mediaType, width: ready.size.width, height: ready.size.height }, ready.markers, ready.crop, ready.controls)
      let bytes: Uint8Array
      if (ready.extension === '.png') {
        const png = await context.rasterize?.({ ...picture, scale: 1 })
        if (png === undefined || 'error' in png) {
          return { content: `Nothing was saved: ${png?.error ?? 'a PNG is drawn by the chat window, and none is open here.'} Save it with a .svg path instead, or try again with the chat open.`, isError: true, path: params.path }
        }
        bytes = png.bytes
      } else bytes = new TextEncoder().encode(picture.svg)
      await fs.mkdir(path.dirname(ready.outPath), { recursive: true })
      await fs.writeFile(ready.outPath, bytes)
      await recordWrite(context, ready.outPath)
      return {
        content:
          `Saved ${ready.outPath} (${String(picture.width)}×${String(picture.height)}, ${String(Math.max(1, Math.round(bytes.length / 1024)))} KB) with ` +
          `${ready.markers.map((m) => `${m.marker.type} around ${m.name ?? `${String(Math.round(m.box.x))},${String(Math.round(m.box.y))}`}`).join('; ')}. Tell the user where it is.`,
        path: params.path,
      }
    },
  }
}
