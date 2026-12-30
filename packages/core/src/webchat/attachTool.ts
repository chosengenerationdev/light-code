import path from 'node:path'

import { z } from 'zod'

import { resolveToolPath } from '../tools/paths.js'
import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import { MAX_WEB_CHAT_FILES, prepareQuestion } from './files.js'

const schema = z.object({
  paths: z.array(z.string().min(1)).min(1).max(MAX_WEB_CHAT_FILES).describe('The files, relative to the workspace root or whole.'),
})

/**
 * `view_files`: offered only while the web chat drives the chat. The model asks for a file and gets it attached to its next
 * message - the only way it can look at a picture, a scanned PDF or anything else that is not text.
 */
export function createViewFilesTool(attach: (paths: string[]) => void): Tool<z.infer<typeof schema>> {
  return {
    name: 'view_files',
    group: 'read',
    description: 'Have files attached to your next message so that you can look at them yourself: pictures, PDFs, Office documents, anything read_file cannot show you as text. They stay attached until this piece of work is finished. For text and code use read_file.',
    parametersSchema: schema,
    async preview(params, context): Promise<ToolPreview> {
      try {
        const { listed } = await prepareQuestion({ question: '', files: params.paths }, context)
        return { kind: 'text', text: `Uploaded to your organisation's web chat, whole:\n${listed.map((file) => `- ${file}`).join('\n')}` }
      } catch (error) {
        return { kind: 'text', text: `Nothing will be attached. ${error instanceof Error ? error.message : String(error)}` }
      }
    },
    async execute(params, context): Promise<ToolResult> {
      try {
        // Read once here for its checks: there, a file, not too large, and allowed.
        await prepareQuestion({ question: '', files: params.paths }, context)
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
      const paths: string[] = []
      for (const requested of params.paths) {
        const resolved = await resolveToolPath(context, requested)
        if (resolved.ok) paths.push(resolved.realPath)
      }
      attach(paths)
      return { content: `Attached to your next message: ${paths.map((file) => path.basename(file)).join(', ')}. If one is listed there as not attached, say so and do not guess what is in it.` }
    },
  }
}
