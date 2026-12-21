import { z } from 'zod'

import type { ShownImage } from '../agent/protocol.js'

/** `show_image`'s name and arguments, without Node: the transcript reads calls with these. */
export const SHOW_IMAGE_TOOL = 'show_image'

export const SHOW_IMAGE_SUCCESS = 'Shown to the user:'

export const showImageSchema = z.object({
  images: z
    .array(
      z.object({
        path: z.string().min(1).describe('The picture: a path relative to the workspace or absolute, e.g. "tutorial/01-settings.png". With skill, relative to that skill, e.g. "images/step-1.png".'),
        caption: z.string().optional().describe('A line under it, e.g. "Step 1 - open Settings".'),
      }),
    )
    .min(1)
    .max(12)
    .describe('Pictures to show, in order.'),
  skill: z.string().optional().describe("Show a skill's own pictures: the paths are then relative to that skill's folder."),
})
export type ShowImageParams = z.infer<typeof showImageSchema>

/** A `show_image` call as transcript pictures, or undefined when it is not one (or did not succeed). */
export function imageEntriesFromToolCall(name: string, rawArguments: string, result: string | undefined): ShownImage[] | undefined {
  if (name !== SHOW_IMAGE_TOOL || result === undefined || !result.startsWith(SHOW_IMAGE_SUCCESS)) return undefined
  try {
    const parsed = showImageSchema.safeParse(JSON.parse(rawArguments.length > 0 ? rawArguments : '{}'))
    if (!parsed.success) return undefined
    return parsed.data.images.map((image) => ({
      src: image.path,
      ...(image.caption !== undefined && image.caption.trim() !== '' ? { caption: image.caption.trim() } : {}),
      ...(parsed.data.skill !== undefined ? { skill: parsed.data.skill } : {}),
    }))
  } catch {
    return undefined
  }
}

