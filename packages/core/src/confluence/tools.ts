import { z } from 'zod'

import {
  attachmentsSchema,
  describeUploads,
  diagramsSchema,
  formatSize,
  prepareUploads,
  type PreparedFile,
} from '../atlassian/uploads.js'
import { markdownToStorage } from '../markdown/confluence.js'
import { featurePageStorage, type SetupSummary } from '../overview/featurePage.js'
import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import type { ConfluenceClient } from './client.js'

/**
 * Searching, reading and writing Confluence pages.
 *
 * ## Three tools, not seven
 *
 * Search, read, and write — where write creates a page or updates one depending on whether it is
 * given a page id, and carries its attachments with it. §17 prefers fewer, more general tools, and
 * "create", "update" and "attach" as separate tools would be three descriptions differing by a word
 * for what a person experiences as one act: *put this page up*.
 *
 * ## What the approval shows (invariant 8)
 *
 * Writing is `edit`, and in `ALWAYS_ASK_TOOLS`: it publishes under the user's name to people who
 * will read it as theirs, and there is no undo this product owns. The preview is computed, never
 * relayed — for an update, the page's **current** body is fetched and diffed against the new one;
 * for a new page, the whole body is shown as new. Every attachment is listed with the file it
 * comes from and its size, and every diagram with its node count, because a picture uploaded
 * alongside a page is part of what is being published.
 *
 * ## Diagrams
 *
 * Rendered by the same `layoutDiagram` + `diagramSvg` pair `show_diagram` uses, with the fixed
 * light palette rather than the editor's theme — the page is read by people in a browser, not in
 * this editor. Every label is escaped by `diagramSvg`, so a diagram cannot carry markup.
 */

export interface ConfluenceToolOptions {
  /** Built per call, so a rotated token or changed site applies to the next request. */
  client: () => Promise<ConfluenceClient>
  /** Space key used when a new page names none. */
  defaultSpace?: string | undefined
  /** This computer's providers and connections - names and addresses, never a credential - for the overview page. */
  setupSummary?: () => Promise<SetupSummary>
}

/** The two built-in pages: one about Light Code, one about Fire Code. */
export const OVERVIEW_TEMPLATES = { 'light-code-overview': 'light', 'fire-code-overview': 'fire' } as const
type OverviewTemplate = keyof typeof OVERVIEW_TEMPLATES
const OVERVIEW_TITLES: Record<OverviewTemplate, string> = {
  'light-code-overview': 'Light Code: features and getting started',
  'fire-code-overview': 'Fire Code: features and getting started',
}

/** At most this many pictures per read, each no larger than this: providers cap both. */
const MAX_IMAGES = 6
const MAX_IMAGE_BYTES = 3_500_000

const STORAGE_GUIDE =
  'Body is Confluence storage format (XHTML): <h1>-<h3>, <p>, <ul>/<ol>/<li>, <table><tbody><tr><th>/<td>, ' +
  '<strong>, <code>, <a href="...">. Every tag must be closed. Useful macros: ' +
  '<ac:structured-macro ac:name="info"><ac:rich-text-body><p>…</p></ac:rich-text-body></ac:structured-macro> ' +
  '(also "note", "tip", "warning"); ' +
  '<ac:structured-macro ac:name="code"><ac:parameter ac:name="language">json</ac:parameter>' +
  '<ac:plain-text-body><![CDATA[…]]></ac:plain-text-body></ac:structured-macro>; ' +
  '<ac:structured-macro ac:name="toc"/>; ' +
  '<ac:structured-macro ac:name="expand"><ac:parameter ac:name="title">…</ac:parameter><ac:rich-text-body>…</ac:rich-text-body></ac:structured-macro>. ' +
  'Show an attached image or diagram with <ac:image ac:width="800"><ri:attachment ri:filename="NAME"/></ac:image>; ' +
  'link a downloadable attachment with <ac:link><ri:attachment ri:filename="NAME"/></ac:link>.'

// ---------------------------------------------------------------------------------------------

const searchSchema = z.object({
  query: z
    .string()
    .min(1)
    .describe('Words to look for, or a full CQL query (e.g. `space = TEAM and label = onboarding`).'),
  space: z.string().optional().describe('Limit to one space key. Ignored when `query` is already CQL.'),
  limit: z.number().int().min(1).max(50).optional().describe('How many results. Default 10.'),
})

/** A query is treated as CQL when it uses CQL's operators; otherwise it is searched as text. */
function toCql(query: string, space: string | undefined): string {
  if (/[=~]|\border by\b/i.test(query)) return query
  const text = `text ~ "${query.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const inSpace = space !== undefined && space.trim().length > 0 ? ` and space = "${space.trim()}"` : ''
  return `type = page and ${text}${inSpace}`
}

export function createConfluenceSearchTool(options: ConfluenceToolOptions): Tool<z.infer<typeof searchSchema>> {
  return {
    name: 'confluence_search',
    group: 'read',
    description:
      'Search Confluence pages by words or CQL. Returns titles, ids, spaces and links. Use it to ' +
      'find an existing page before writing a new one, so an update goes to the right page ' +
      'instead of creating a near-duplicate.',
    parametersSchema: searchSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const client = await options.client()
        const pages = await client.search(toCql(params.query, params.space), params.limit ?? 10)
        if (pages.length === 0) return { content: `No Confluence pages match: ${params.query}` }
        return {
          content: [
            `${String(pages.length)} page(s):`,
            ...pages.map((page) => `- ${page.title}  (id ${page.id}, space ${page.spaceKey ?? '?'})  ${page.url}`),
          ].join('\n'),
        }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------

const readSchema = z.object({
  pageId: z.string().optional().describe('The page id, from confluence_search or a page URL.'),
  space: z.string().optional().describe('With `title`, find a page by its exact title in this space.'),
  title: z.string().optional().describe('With `space`: the exact page title.'),
  images: z
    .boolean()
    .optional()
    .describe('Also fetch the images attached to the page so you can look at them. Default false.'),
  imageNames: z
    .array(z.string())
    .max(MAX_IMAGES)
    .optional()
    .describe('Only these attachments, by name. Implies images.'),
})

/** Formats a model can look at, on every provider this product speaks. SVG is read as text. */
const VIEWABLE = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export function createConfluenceReadPageTool(options: ConfluenceToolOptions): Tool<z.infer<typeof readSchema>> {
  return {
    name: 'confluence_read_page',
    group: 'read',
    description:
      'Read a Confluence page: its title, version, location, attachments and body in storage ' +
      'format. Set images to also look at the pictures on it (diagrams attached as SVG come back ' +
      'as their source). Read a page before updating it — confluence_write_page replaces the ' +
      'whole body, so an edit must start from what is there now.',
    parametersSchema: readSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const client = await options.client()
        let page
        if (params.pageId !== undefined) {
          page = await client.getPage(params.pageId.trim())
        } else {
          const space = params.space ?? options.defaultSpace
          if (space === undefined || params.title === undefined) {
            return {
              content: 'Give a pageId, or a title together with a space (no default space is configured).',
              isError: true,
            }
          }
          page = await client.findPage(space, params.title)
          if (page === undefined) return { content: `No page titled "${params.title}" in space ${space}.` }
        }
        /*
         * Attachments are always listed: replacing an image means attaching a file under the
         * *same name*, and the name is otherwise buried in the body's markup.
         */
        const attachments = await client.listAttachments(page.id).catch(() => [])
        const wanted =
          params.imageNames !== undefined
            ? new Set(params.imageNames.map((name) => name.toLowerCase()))
            : params.images === true
              ? undefined
              : new Set<string>()
        const picked = attachments.filter(
          (attachment) =>
            attachment.mediaType.startsWith('image/') &&
            (wanted === undefined || wanted.has(attachment.name.toLowerCase())),
        )

        const images: NonNullable<ToolResult['images']> = []
        const svgText: string[] = []
        const skipped: string[] = []
        for (const attachment of picked) {
          if (images.length >= MAX_IMAGES) {
            skipped.push(`${attachment.name} (more than ${String(MAX_IMAGES)} images — ask for it by name)`)
            continue
          }
          if (attachment.size > MAX_IMAGE_BYTES) {
            skipped.push(`${attachment.name} (${formatSize(attachment.size)}, too large to show)`)
            continue
          }
          try {
            const bytes = await client.download(attachment.download)
            if (attachment.mediaType === 'image/svg+xml') {
              // SVG is text, and a model reads a diagram's labels and structure better from its
              // source than from pixels. Capped: a pathological SVG can be megabytes of paths.
              svgText.push(`--- ${attachment.name} (SVG source) ---`, bytes.toString('utf8').slice(0, 20_000))
            } else if (VIEWABLE.has(attachment.mediaType)) {
              images.push({ label: attachment.name, mediaType: attachment.mediaType, data: bytes.toString('base64') })
            } else {
              skipped.push(`${attachment.name} (${attachment.mediaType} cannot be shown to a model)`)
            }
          } catch (error) {
            skipped.push(`${attachment.name} (${error instanceof Error ? error.message : String(error)})`)
          }
        }

        const listed =
          attachments.length === 0
            ? ['No attachments.']
            : [
                'Attachments (replace one by attaching a file with the same name):',
                ...attachments.map(
                  (attachment) => `- ${attachment.name}  (${attachment.mediaType}, ${formatSize(attachment.size)})`,
                ),
              ]
        return {
          content: [
            `Title: ${page.title}`,
            `Id: ${page.id}   Version: ${String(page.version)}   Space: ${page.spaceKey ?? '?'}`,
            ...(page.ancestors.length > 0 ? [`Under: ${page.ancestors.join(' › ')}`] : []),
            `Link: ${page.url}`,
            '',
            ...listed,
            ...(images.length > 0
              ? [`Showing ${String(images.length)} image(s): ${images.map((image) => image.label).join(', ')}.`]
              : []),
            ...(skipped.length > 0 ? [`Not shown: ${skipped.join('; ')}`] : []),
            '',
            'Body (storage format):',
            page.body,
            ...(svgText.length > 0 ? ['', ...svgText] : []),
          ].join('\n'),
          ...(images.length > 0 ? { images } : {}),
        }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}

// ---------------------------------------------------------------------------------------------

const writeSchema = z.object({
  pageId: z.string().optional().describe('Update this page. Omit to create a new page.'),
  space: z.string().optional().describe('Space key for a new page. Defaults to the configured space.'),
  title: z.string().min(1).max(255).optional().describe('Required for a new page. Omit to keep the current title.'),
  parentId: z.string().optional().describe('Create the new page under this page id.'),
  body: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The complete page body in storage format — or give `markdown` instead; one of the two is required ' +
        'for a new page. Omit both when updating to change only ' +
        `attachments, e.g. to replace an image by attaching one with the same name. ${STORAGE_GUIDE}`,
    ),
  markdown: z
    .string()
    .min(1)
    .optional()
    .describe(
      'The page body as Markdown - the same Markdown you write in the chat - instead of `body`. Prefer it: ' +
        'headings, lists, links, **bold**, `code`, ``` fenced code ``` (shown in the Confluence code macro), ' +
        '> quotes and | tables | with a header row all come out as they look in the chat. Use `body` instead ' +
        'only for what Markdown cannot say - info/note panels, expand blocks, images on the page, a table of ' +
        'contents. Give one of the two, not both.',
    ),
  attachments: attachmentsSchema('page', 'Refer to them in the body by name.'),
  diagrams: diagramsSchema,
  /*
   * Flat on purpose: several models send a nested object as JSON text, and a template that worked with one model and
   * not another is exactly the compatibility problem a built-in page must not have.
   */
  template: z
    .enum(['light-code-overview', 'fire-code-overview'])
    .optional()
    .describe(
      'A built-in page about Light Code (light-code-overview) or Fire Code (fire-code-overview): what it does, what only it ' +
        'does, and how to start, from its own handbook and designed for Confluence. Use it - instead of body or markdown - ' +
        'whenever asked for a page describing Light Code or Fire Code or onboarding people to it. The title defaults to ' +
        '"Light Code: features and getting started" (or Fire Code).',
    ),
  includeMySetup: z
    .boolean()
    .optional()
    .describe('With template: list this computer’s model providers (name, address, model, kind of sign-in - never a key) and connections, so colleagues can set up the same.'),
  notes: z
    .string()
    .max(20_000)
    .optional()
    .describe('With template: Markdown for the "In our organisation" box - install sources, gateway and certificate steps, who to ask - taken from the internal wiki pages you read or from the user. Only facts from those sources.'),
  sources: z.array(z.string().max(1000)).max(10).optional().describe('With template: the wiki pages the notes came from, each a title and its link, as "Title | link".'),
  contact: z.string().max(300).optional().describe('With template: who to ask, if the user said.'),
  onboarding: z.boolean().optional().describe('With template: include "Get started" (default true).'),
})

type WriteParams = z.infer<typeof writeSchema>

/** "Title | https://..." (or just an address, or just a title) as a link for the page's sources line. */
function parseSource(text: string): { title: string; url: string } {
  const [left = '', right] = text.split('|').map((part) => part.trim())
  if (right !== undefined) return { title: left || right, url: right }
  return /^https?:\/\//i.test(left) ? { title: left, url: left } : { title: left, url: '' }
}

/** The page as storage format: the overview template built, `markdown` converted, or `body` as written. Only one. */
async function withStorageBody(input: WriteParams, setupSummary: (() => Promise<SetupSummary>) | undefined): Promise<WriteParams> {
  const given = [input.body, input.markdown, input.template].filter((x) => x !== undefined).length
  if (given > 1) throw new Error(input.template === undefined ? 'Give the page as markdown or as body, not both.' : 'Give the page as one of template, markdown or body - not more than one.')
  if (input.template !== undefined) {
    const { template, includeMySetup, notes, sources, contact, onboarding, ...rest } = input
    const setup = includeMySetup === true && setupSummary !== undefined ? await setupSummary() : undefined
    const body = featurePageStorage({
      products: OVERVIEW_TEMPLATES[template],
      ...(onboarding !== undefined ? { onboarding } : {}),
      ...(setup !== undefined ? { setup } : {}),
      ...(notes !== undefined ? { notes } : {}),
      ...(sources !== undefined ? { sources: sources.map(parseSource) } : {}),
      ...(contact !== undefined ? { contact } : {}),
    })
    return { ...rest, body, ...(rest.pageId === undefined && rest.title === undefined ? { title: OVERVIEW_TITLES[template] } : {}) }
  }
  if (input.markdown === undefined) return input
  const { markdown, ...rest } = input
  return { ...rest, body: markdownToStorage(markdown) }
}

const REPLACES_ON_PAGE = 'REPLACES the attachment of this name on the page'

function describeFiles(files: readonly PreparedFile[], existingNames: readonly string[]): string {
  return describeUploads(files, existingNames, REPLACES_ON_PAGE)
}

export function createConfluenceWritePageTool(options: ConfluenceToolOptions): Tool<WriteParams> {
  return {
    name: 'confluence_write_page',
    group: 'edit',
    description:
      'Create a Confluence page, or update one when given its pageId, with optional attached files ' +
      'and drawn diagrams. A body replaces the whole page, so read an existing page first and edit ' +
      'from its current body. To replace an image, give the pageId and attach a file or diagram ' +
      'with exactly the same name as the existing attachment — the body can then be left out. ' +
      'Write the page as `markdown`, just as you would in the chat, so it looks the same on the page. ' +
      'Make pages easy to scan: a short summary first, headings, tables for settings, info/note ' +
      'panels for warnings (those need `body`), code blocks for anything to copy, and a diagram where a picture ' +
      'explains the structure faster than prose. Always shown to the user before anything is ' +
      'published. For a page about Light Code or Fire Code themselves - features, or onboarding colleagues - give ' +
      'template "light-code-overview" or "fire-code-overview" instead of a body: it is built from their own handbook. For onboarding, ' +
      'read the internal wiki pages the user names (confluence_read_page) and pass what matters as notes, and set ' +
      'includeMySetup to list this computer’s providers.' +
      /*
       * The default space is stated, not only applied. A model that does not know one is set asks
       * the user which space to use — a question the user already answered in Settings. Fixed for
       * the session like every description (§12): it changes only when the setting does.
       */
      (options.defaultSpace !== undefined
        ? ` New pages go to space ${options.defaultSpace} unless the user asks for another — leave space out for that.`
        : ' No default space is configured, so a new page needs a space key; ask the user if they have not given one.'),
    parametersSchema: writeSchema,

    async preview(input, context): Promise<ToolPreview> {
      // The converted page, so what is approved is what is published.
      const params = await withStorageBody(input, options.setupSummary)
      const prepared = await prepareUploads(params, context)
      if (params.pageId !== undefined) {
        // The real current page, so the user approves a change to what is actually there.
        const client = await options.client()
        const current = await client.getPage(params.pageId.trim())
        const existing = await client.listAttachments(current.id).catch(() => [])
        const files = prepared.ok
          ? describeFiles(prepared.files, existing.map((attachment) => attachment.name))
          : `Attachments cannot be prepared: ${prepared.message}`
        const title = params.title ?? current.title
        if (params.body === undefined) {
          // Attachments only: the text is untouched, so there is no diff to show — only the files.
          return {
            kind: 'text',
            text: `Confluence page "${current.title}" (${current.url}). The page text is left as it is.\n${files}`,
          }
        }
        return {
          kind: 'diff',
          path: `Confluence: ${current.title} (${current.url})`,
          before: current.body,
          after: params.body,
          note:
            (title !== current.title ? `Renamed to "${title}". ` : '') +
            `Version ${String(current.version)} → ${String(current.version + 1)}. ${files}`,
        }
      }
      const files = prepared.ok ? describeFiles(prepared.files, []) : `Attachments cannot be prepared: ${prepared.message}`
      if (params.body === undefined || params.title === undefined) {
        return { kind: 'text', text: 'A new page needs a title and a body; this call will be refused.' }
      }
      const space = params.space ?? options.defaultSpace ?? '(no space given)'
      return {
        kind: 'diff',
        path: `Confluence: new page "${params.title}" in ${space}${params.parentId !== undefined ? ` under page ${params.parentId}` : ''}`,
        before: '',
        after: params.body,
        note: files,
      }
    },

    async execute(input, context): Promise<ToolResult> {
      try {
        const params = await withStorageBody(input, options.setupSummary)
        const prepared = await prepareUploads(params, context)
        if (!prepared.ok) return { content: prepared.message, isError: true }
        const client = await options.client()

        let page
        if (params.pageId !== undefined) {
          const current = await client.getPage(params.pageId.trim())
          const title = params.title ?? current.title
          // Attachments only, with the title unchanged: no new version of the text is written.
          page =
            params.body === undefined && title === current.title
              ? current
              : await client.updatePage({
                  id: current.id,
                  title,
                  body: params.body ?? current.body,
                  version: current.version,
                })
        } else {
          if (params.title === undefined || params.body === undefined) {
            return { content: 'A new page needs both a title and a body.', isError: true }
          }
          const space = params.space ?? options.defaultSpace
          if (space === undefined) {
            return {
              content: 'No space was given and no default space is configured (Settings → DevOps → Confluence).',
              isError: true,
            }
          }
          page = await client.createPage({
            spaceKey: space,
            title: params.title,
            body: params.body,
            parentId: params.parentId,
          })
        }

        /*
         * After the page, because an attachment needs a page to belong to. The body's
         * `ri:attachment` references resolve when the page is viewed, so the order is invisible to
         * readers. A failure here is reported without undoing the page: the text is published and
         * correct, and saying which file did not make it is more use than pretending nothing did.
         */
        const failed: string[] = []
        for (const file of prepared.files) {
          try {
            await client.attach(page.id, file)
          } catch (error) {
            failed.push(`${file.name}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }

        return {
          content: [
            `${params.pageId !== undefined ? 'Updated' : 'Created'} "${page.title}" (id ${page.id}).`,
            `Link: ${page.url}`,
            ...(prepared.files.length > 0
              ? [`Attached ${String(prepared.files.length - failed.length)} of ${String(prepared.files.length)} file(s).`]
              : []),
            ...(failed.length > 0 ? ['Not attached:', ...failed.map((line) => `- ${line}`)] : []),
          ].join('\n'),
          ...(failed.length > 0 ? { isError: true } : {}),
        }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}
