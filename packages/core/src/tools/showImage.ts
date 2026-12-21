import { promises as fs } from 'node:fs'
import path from 'node:path'

import { SHOW_IMAGE_SUCCESS, SHOW_IMAGE_TOOL, showImageSchema, type ShowImageParams } from './showImageCall.js'
import { resolveToolPath } from './paths.js'
import type { Tool, ToolExecutionContext, ToolResult } from './types.js'

/**
 * Pictures shown to the user in the chat (asked for: "in general it should be able to display images, for ex: when a
 * screen is captured if it wants to show it to me, it should be able to display it in the chat").
 *
 * The call is the record, as a chart's is: the transcript draws the pictures from the call's paths, so a reopened chat
 * shows them again, and nothing is copied into the conversation. The picture is read when it is drawn, by the host,
 * under the same rules as `read_file` (the workspace, the folders it may read, the deny list) - see the bridge's
 * `requestLocalImage`. Showing a picture sends nothing to the model.
 */

/** Image types a chat shows. */
export const SHOWN_IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
}

/** Bytes: a screenshot of a large monitor is a few megabytes; more is not a picture for a chat. */
export const MAX_SHOWN_IMAGE_BYTES = 25 * 1024 * 1024

export function shownImageType(file: string): string | undefined {
  return SHOWN_IMAGE_TYPES[path.extname(file).toLowerCase()]
}

export interface ShowImageOptions {
  /** A skill's folder by name (only skills that are loaded), for `skill`. */
  skillFolder: (name: string) => string | undefined
  /** Told the pictures a call showed, so the chat may draw one the user allowed just once (outside every folder). */
  onShown?: (realPaths: string[]) => void
}

/**
 * Where a shown picture is, checked: an image type, not too large, and readable under `read_file`'s rules. The bridge's
 * `requestLocalImage` calls this too, so what the tool accepted is what the chat can draw. Exported for that.
 */
export async function locateShownImage(
  context: ToolExecutionContext,
  src: string,
  skillFolder: string | undefined,
): Promise<{ ok: true; realPath: string; mediaType: string; bytes: number } | { ok: false; problem: string }> {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(src) && !/^file:/i.test(src)) {
    return { ok: false, problem: 'Pictures from the web are not fetched - Light Code contacts nothing it was not set up to.' }
  }
  const type = shownImageType(src)
  if (type === undefined) return { ok: false, problem: `"${path.basename(src)}" is not a picture (png, jpg, gif, webp, bmp or svg).` }
  // A skill's picture is looked for in that skill's folder only: nothing to ask about, nowhere else to reach.
  let within = context
  if (skillFolder !== undefined) {
    within = { ...context, workspaceRoot: skillFolder, readRoots: [skillFolder] }
    delete within.requestPathAccess
    delete within.reach
  }
  const resolved = await resolveToolPath(within, src.replace(/^file:\/\/\/?/i, ''))
  if (!resolved.ok) return { ok: false, problem: resolved.message }
  const stat = await fs.stat(resolved.realPath).catch(() => undefined)
  if (stat === undefined || !stat.isFile()) return { ok: false, problem: `There is no picture at ${resolved.realPath}.` }
  if (stat.size > MAX_SHOWN_IMAGE_BYTES) return { ok: false, problem: `${path.basename(resolved.realPath)} is ${String(Math.round(stat.size / 1024 / 1024))} MB - too large to show.` }
  return { ok: true, realPath: resolved.realPath, mediaType: type, bytes: stat.size }
}

export function createShowImageTool(options: ShowImageOptions): Tool<ShowImageParams> {
  return {
    name: SHOW_IMAGE_TOOL,
    group: 'always',
    description:
      'Show pictures to the user in the chat - a screenshot you took, a diagram or chart saved as an image, a skill\'s pictures. ' +
      'Pictures in your reply can also be written as ![caption](path). Nothing is sent to you; use look_at_image or screen_capture look to see one yourself.',
    parametersSchema: showImageSchema,
    async execute(params, context): Promise<ToolResult> {
      const folder = params.skill !== undefined ? options.skillFolder(params.skill) : undefined
      if (params.skill !== undefined && folder === undefined) return { content: `There is no skill called "${params.skill}".`, isError: true }
      const found: string[] = []
      for (const image of params.images) {
        const at = await locateShownImage(context, image.path, folder)
        if (!at.ok) return { content: `Nothing was shown: ${at.problem}`, isError: true }
        found.push(at.realPath)
      }
      options.onShown?.(found)
      return { content: `${SHOW_IMAGE_SUCCESS} ${found.join(', ')}. You do not see them; describe them only from what you know.` }
    },
  }
}

export { imageEntriesFromToolCall, SHOW_IMAGE_TOOL } from './showImageCall.js'
