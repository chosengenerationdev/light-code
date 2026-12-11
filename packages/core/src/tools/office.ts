import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { z } from 'zod'
import { mailAttachmentsRoot } from '../documents/dropped.js'
import { documentKindFor, extractDocument } from '../documents/extract.js'

import type { OfficeBridge } from '../office/bridge.js'
import { annotateHtmlBody } from '../office/mailFormat.js'
import { resolveToolPath } from './paths.js'
import type { Tool, ToolPreview, ToolResult } from './types.js'

/**
 * Tools for the Excel and Outlook already running on this machine.
 *
 * ## The shape of the feature
 *
 * These attach to a **live application**, not to a file. That is the request — "connect with a
 * running or open excel session", "list open excel connections for user to select" — and it is
 * also the only way to answer the question people actually have, which is about a workbook they
 * are looking at, with unsaved edits, mid-investigation.
 *
 * Choosing *which* session needs no bespoke UI: `excel_sessions` lists what is open and the
 * model asks with `ask_user_form`, which already renders a themed dropdown.
 *
 * ## What is read and what is written
 *
 * Everything here is `read` except `excel_write_macro` and `excel_write_range`, which are
 * `edit` **and** always ask
 * (see `ALWAYS_ASK_TOOLS`). Writing VBA into a workbook is writing code that runs on the user's
 * machine with their identity — the same class of act as creating a Python tool, and section 13
 * requires a human to see the source. It is also never granted to a scheduled run.
 *
 * ## Nothing is saved
 *
 * A macro write changes the in-memory project and leaves the workbook dirty. Saving someone's
 * open file from underneath them is a larger act than editing a module, and they may well want
 * to run it before keeping it. The tool result says so explicitly.
 */

/** Shared by `officeVba.ts`, which holds the debugging half of the same feature. */
export interface OfficeToolOptions {
  bridge: OfficeBridge
  /** How long a walk of Outlook's folders may take before it answers with what it has (the request limit, less a margin). */
  budgetMs?: () => number
}

const workbookField = z
  .string()
  .optional()
  .describe('Workbook name from excel_sessions. Omit for whichever workbook is active.')

const sheetField = z.string().optional().describe('Sheet name. Omit for the active sheet.')

/** Formats a value for the model without lying about its type. */
function renderCell(cell: Record<string, unknown>): string {
  const where = `${String(cell.sheet ?? '')}${cell.sheet === undefined ? '' : '!'}${String(cell.address)}`
  if (cell.kind === 'range') return renderRange(where, cell)

  const parts = [where]
  parts.push(`displays "${String(cell.text ?? '')}"`)
  if (cell.formula !== undefined) parts.push(`formula ${String(cell.formula)}`)
  else if (cell.value !== null && cell.value !== undefined) parts.push(`value ${JSON.stringify(cell.value)}`)
  return parts.join(', ')
}

/**
 * A block of cells feeding a formula, described rather than listed.
 *
 * The worker summarises a multi-cell precedent instead of expanding it — the reasoning is in
 * `Invoke-ExcelTrace`, and it is about a `=SUM(A1:A2000)` costing 2000 nodes. What matters here is
 * that the summary must not read like a cell whose text happens to be blank, or the model will
 * report the range as empty. So it is rendered in its own shape, leading with the count.
 *
 * The error addresses come first among the details because they are almost always the answer: a
 * total showing #DIV/0! is explained by naming the one cell in two thousand that is broken.
 */
function renderRange(where: string, node: Record<string, unknown>): string {
  const cells = Number(node.cells ?? 0)
  const parts = [`${where} (${String(cells)} cells feeding this)`]

  const errors = Number(node.errors ?? 0)
  if (errors > 0) {
    const listed = Array.isArray(node.errorCells) ? (node.errorCells as string[]) : []
    const shown = listed.join('; ')
    parts.push(
      listed.length < errors
        ? `${String(errors)} in error, including ${shown}`
        : `${String(errors)} in error: ${shown}`,
    )
  }

  const counts: string[] = []
  if (Number(node.numbers ?? 0) > 0) counts.push(`${String(node.numbers)} numeric`)
  if (Number(node.texts ?? 0) > 0) counts.push(`${String(node.texts)} text`)
  if (Number(node.blanks ?? 0) > 0) counts.push(`${String(node.blanks)} blank`)
  if (counts.length > 0) parts.push(counts.join(', '))

  if (node.min !== undefined && node.min !== null) {
    parts.push(`range ${JSON.stringify(node.min)} to ${JSON.stringify(node.max)}`)
  }
  return parts.join('; ')
}

const openSchema = z.object({
  path: z.string().min(1).describe('Full path to the workbook, e.g. "C:\\\\reports\\\\March.xlsx".'),
  readOnly: z
    .boolean()
    .optional()
    .describe('Open without taking a write lock. Default true, which is right for investigating.'),
})

/**
 * Opens a named workbook, starting Excel if it is not already running.
 *
 * ## Why this one is allowed to launch Excel when nothing else is
 *
 * Every other tool here refuses to start Excel, because answering "the spreadsheet I have open"
 * with a second invisible copy holding a file lock is worse than saying "open it first". That rule
 * is about a *guess*. Here the user has named a file, so there is nothing to guess at — and
 * refusing would only mean they open it by hand and ask again.
 *
 * ## What it will not do
 *
 * Macros are disabled while the file opens, so investigating a workbook cannot execute anything it
 * carries; running a macro stays a separate, separately approved act. It opens read-only by
 * default, so the user's own copy is never locked out. And the path goes through the same
 * confinement, deny list and out-of-workspace prompt as `read_file` — a workbook is usually
 * outside the workspace, which is exactly the case that machinery exists for.
 */
export function createExcelOpenTool(options: OfficeToolOptions): Tool<z.infer<typeof openSchema>> {
  return {
    name: 'excel_open_workbook',
    group: 'read',
    description:
      'Open a workbook by full path so it can be investigated, starting Excel if it is not already ' +
      'running. Use this when the user names a file rather than talking about a spreadsheet they ' +
      'already have open — otherwise call excel_sessions. Opens read-only and with macros ' +
      'disabled, so it changes nothing and runs nothing. Once it is open, excel_read_range and ' +
      'excel_trace_cell work on it as normal.',
    parametersSchema: openSchema,
    async execute(params, context): Promise<ToolResult> {
      /*
       * Inside the try, because resolving a path can itself fail in ways that are not a
       * confinement decision - a share that refuses even to be resolved being the one that
       * prompted this. A raw errno thrown out of a tool is the shape that reached a user as
       * 'not permitted' with no prompt and no explanation.
       */
      let workbookPath: string
      try {
        const resolved = await resolveToolPath(context, params.path)
        if (!resolved.ok) return { content: resolved.message, isError: true }
        workbookPath = resolved.realPath
      } catch (error) {
        return { content: `Could not work out where "${params.path}" is: ${message(error)}`, isError: true }
      }

      try {
        const result = await options.bridge.request<{
          workbook: string
          fullName: string
          sheets: string[]
          opened: boolean
          started: boolean
          readOnly: boolean
        }>({ op: 'excel.open', path: workbookPath, ...(params.readOnly === undefined ? {} : { readOnly: params.readOnly }) })

        const how = result.opened
          ? result.started
            ? 'Started Excel and opened'
            : 'Opened'
          : 'Already open in Excel:'
        return {
          content: [
            `${how} ${result.workbook}${result.readOnly ? ' (read-only)' : ''}`,
            `  ${result.fullName}`,
            `  sheets: ${result.sheets.join(', ')}`,
            '',
            /*
             * Only claimed when this actually did the opening. A workbook the user already
             * had open was opened by them, under their own macro settings - saying otherwise
             * would be a confident false assurance about whether code has run.
             */
            ...(result.opened
              ? ['Macros were disabled while it opened, so nothing in the file has run.']
              : ['This was already open, so your own Excel settings applied rather than ours.']),
            'Use excel_read_range to see data and excel_trace_cell to find where a value comes from.',
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

interface ExcelDiagnosis {
  excelProcesses: number
  windowTitles?: string[]
  weAreElevated?: boolean | null
  getActiveObject: string
  rotExcelDocuments: number
  instancesReached: number
  instances: {
    instance: number
    version?: string
    acceptingCalls?: boolean
    rejectionCode?: string
    workbooks?: string[]
    workbooksUnreadable?: boolean
    vbaAccessible?: boolean
  }[]
  advice: string[]
}

/**
 * Reports why Excel automation is, or is not, working here.
 *
 * The failures that remain are environmental, and an environment cannot be reproduced from a
 * report that says it did not work. This answers the questions that have actually had to be
 * asked — is Excel running, how many of it, can each be reached, is it accepting calls this
 * instant, is the VBA object model exposed, are we and Excel at the same privilege level — and
 * ends with the conclusion rather than leaving it to be inferred.
 *
 * Changes nothing, and is specifically safe to run while Excel is mid-edit, which is a state it
 * reports rather than failing on.
 */
export function createExcelDiagnoseTool(options: OfficeToolOptions): Tool<Record<string, never>> {
  return {
    name: 'excel_diagnose',
    group: 'read',
    description:
      'Explain why Excel tools are failing: how many Excel instances are running, which can be ' +
      'reached, whether one is busy or mid-edit, and whether macros are accessible. Use it when ' +
      'any other Excel tool behaves unexpectedly, and before telling the user something is wrong ' +
      'with their spreadsheet.',
    parametersSchema: z.object({}),
    async execute(): Promise<ToolResult> {
      try {
        const report = await options.bridge.request<ExcelDiagnosis>({ op: 'excel.diagnose' })

        const lines = [
          `Excel processes running: ${String(report.excelProcesses)}`,
          `Instances this can reach: ${String(report.instancesReached)}`,
          `Direct attach: ${report.getActiveObject}`,
          `Workbooks registered with Windows: ${String(report.rotExcelDocuments)}`,
          ...(report.weAreElevated === true
            ? ['This process is running elevated — Excel must be too, or they cannot see each other.']
            : []),
          '',
        ]

        for (const instance of report.instances) {
          lines.push(
            `Instance ${String(instance.instance)}${instance.version === undefined ? '' : ` (Excel ${instance.version})`}:`,
          )
          lines.push(
            `  accepting calls: ${instance.acceptingCalls === true ? 'yes' : `no${instance.rejectionCode === undefined ? '' : ` (${instance.rejectionCode})`}`}`,
          )
          lines.push(
            `  workbooks: ${
              instance.workbooksUnreadable === true
                ? 'unreadable — likely Protected View'
                : (instance.workbooks ?? []).join(', ') || 'none'
            }`,
          )
          if (instance.vbaAccessible !== undefined) {
            lines.push(`  VBA project reachable: ${instance.vbaAccessible ? 'yes' : 'no'}`)
          }
        }

        return {
          content: [...lines, '', 'What this means:', ...report.advice.map((entry) => `- ${entry}`)].join('\n'),
        }
      } catch (error) {
        /*
         * A diagnosis that cannot run is itself the most informative result available: it means
         * the PowerShell worker did not start, which is a different problem from Excel refusing.
         */
        return {
          content:
            `The diagnosis could not run: ${message(error)}\n` +
            'That points at the PowerShell worker rather than at Excel — Office integration may be ' +
            'switched off in Settings → Tools, or this may not be Windows.',
          isError: true,
        }
      }
    },
  }
}

export function createExcelSessionsTool(options: OfficeToolOptions): Tool<Record<string, never>> {
  return {
    name: 'excel_sessions',
    group: 'read',
    description:
      'List the workbooks currently open in Excel on this machine, with their sheets. Call this ' +
      'first when the user asks about "the spreadsheet I have open" — then confirm which one ' +
      'with ask_user_form if more than one is listed.',
    parametersSchema: z.object({}),
    async execute(): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbooks: {
            name: string
            fullName: string
            saved: boolean
            sheets: string[]
            active: boolean
            instance?: number
            readOnly?: boolean
          }[]
          instances?: number
        }>({ op: 'excel.sessions' })

        if (result.workbooks.length === 0) {
          return { content: 'Excel is running but has no workbook open.' }
        }
        return {
          content: [
            `${String(result.workbooks.length)} workbook(s) open` +
              /*
               * Said when there is more than one, because it changes what the user is looking
               * at: two Excel windows each have their own "active" workbook, and two workbooks
               * can share a name.
               */
              `${(result.instances ?? 1) > 1 ? ` across ${String(result.instances ?? 1)} separate Excel windows` : ''}:`,
            ...result.workbooks.map((workbook) => {
              const several = (result.instances ?? 1) > 1
              // "(active)" on every row is what listing several instances naively produces, and
              // it reads as a contradiction. Qualified by window when there is more than one.
              const active = workbook.active
                ? several
                  ? ` (active in window ${String(workbook.instance ?? 1)})`
                  : ' (active)'
                : ''
              const where = several ? `  window: ${String(workbook.instance ?? 1)}` : undefined
              // An unsaved workbook's FullName *is* its name, so printing it as a path invites
              // the model to try opening a file that does not exist.
              const location = workbook.fullName === workbook.name ? undefined : `  path: ${workbook.fullName}`

              return [
                `- ${workbook.name}${active}${workbook.readOnly === true ? ' [read-only]' : ''}`,
                ...(location === undefined ? ['  never saved to disk'] : [location]),
                ...(where === undefined ? [] : [where]),
                // Stated because it changes what is safe to suggest: an unsaved workbook holds
                // edits that exist nowhere else.
                `  ${workbook.saved ? 'saved' : 'HAS UNSAVED CHANGES'}`,
                `  sheets: ${workbook.sheets.join(', ')}`,
              ].join('\n')
            }),
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const readRangeSchema = z.object({
  workbook: workbookField,
  sheet: sheetField,
  range: z.string().min(1).describe('An A1 range, e.g. "B2:D20" or a single cell "C7".'),
})

export function createExcelReadRangeTool(options: OfficeToolOptions): Tool<z.infer<typeof readRangeSchema>> {
  return {
    name: 'excel_read_range',
    group: 'read',
    description:
      'Read cells from an open workbook: what each displays, its underlying value, and its ' +
      'formula if it has one. Use it to see data; use excel_trace_cell to find out why a cell ' +
      'holds what it does.',
    parametersSchema: readRangeSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          sheet: string
          workbook: string
          cells: Record<string, unknown>[]
        }>({ op: 'excel.readRange', ...params })

        return {
          content: [
            `${result.workbook} / ${result.sheet} / ${params.range}`,
            '',
            ...result.cells.map((cell) => renderCell(cell)),
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const traceSchema = z.object({
  workbook: workbookField,
  sheet: sheetField,
  cell: z.string().min(1).describe('The cell to explain, e.g. "D14".'),
  depth: z
    .number()
    .int()
    .min(1)
    .max(6)
    .optional()
    .describe('How many steps back to follow. Default 3, which reaches the cause of most errors.'),
})

export function createExcelTraceTool(options: OfficeToolOptions): Tool<z.infer<typeof traceSchema>> {
  return {
    name: 'excel_trace_cell',
    group: 'read',
    description:
      'Explain why a cell holds the value it does: its formula, the cells feeding it, their ' +
      'values and formulas, following the chain back. This is the tool for "where does this ' +
      'number come from" and for finding the source of an error like #REF! or #DIV/0!. ' +
      'A block of cells feeding a formula is summarised rather than listed, and any cells in ' +
      'error inside it are named — so tracing a bad total usually points straight at the one ' +
      'broken cell without needing to read the range.',
    parametersSchema: traceSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbook: string
          start: string
          nodes: Record<string, unknown>[]
          truncated?: boolean
        }>({ op: 'excel.trace', ...params })

        if (result.nodes.length === 0) {
          return { content: `Nothing found at ${result.start} — the cell may be empty.` }
        }

        const lines = result.nodes.map((node) => {
          const indent = '  '.repeat(Number(node.depth ?? 0))
          const feeds = Array.isArray(node.feeds) && node.feeds.length > 0 ? ` <- ${(node.feeds as string[]).join(', ')}` : ''
          return `${indent}${renderCell(node)}${feeds}`
        })

        return {
          content: [
            `Tracing ${result.start} in ${result.workbook}, from the cell back to its sources:`,
            '',
            ...lines,
            '',
            'Indentation is distance from the starting cell. A cell with no formula is raw input,',
            'so an unexpected value there is a data problem rather than a formula problem.',
            'A line giving a cell count is a block feeding a formula, summarised rather than listed;',
            'any cells in error within it are named, and those are usually the cause.',
            ...(result.truncated === true
              ? [
                  '',
                  'The trace stopped at its node limit, so this is a partial picture. Trace one of the',
                  'cells above directly, or use a smaller depth, to follow a particular branch further.',
                ]
              : []),
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

export function createExcelListMacrosTool(options: OfficeToolOptions): Tool<{ workbook?: string | undefined }> {
  return {
    name: 'excel_list_macros',
    group: 'read',
    description: 'List the VBA modules in an open workbook, with their sizes.',
    parametersSchema: z.object({ workbook: workbookField }),
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbook: string
          modules: { name: string; type: string; lines: number }[]
        }>({ op: 'excel.listMacros', ...params })

        if (result.modules.length === 0) return { content: `${result.workbook} contains no VBA modules.` }
        return {
          content: [
            `VBA in ${result.workbook}:`,
            ...result.modules.map((module) => `- ${module.name} (${module.type}, ${String(module.lines)} lines)`),
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const SAVEABLE_EXTENSIONS = ['.xlsx', '.xlsm', '.xlsb', '.xls', '.csv', '.txt']

/**
 * The extension, or undefined when there is none this can save as.
 *
 * Checked here as well as in the worker so the *approval prompt* can say it, rather than the user
 * approving a create that was always going to fail. The worker keeps its own check because it is
 * the thing that maps an extension to a format number and must never guess.
 */
function unsupportedExtension(target: string): string | undefined {
  const dot = target.lastIndexOf('.')
  const extension = dot === -1 ? '' : target.slice(dot).toLowerCase()
  if (SAVEABLE_EXTENSIONS.includes(extension)) return undefined
  return extension === ''
    ? `"${target}" has no file extension, so Excel cannot tell what to write. Use one of ${SAVEABLE_EXTENSIONS.join(', ')}.`
    : `Excel cannot save as "${extension}". Use one of ${SAVEABLE_EXTENSIONS.join(', ')}.`
}

const createSchema = z.object({
  path: z
    .string()
    .min(1)
    .describe('Full path for the new workbook, e.g. "C:\\\\reports\\\\March.xlsx".'),
  sheets: z
    .array(z.string().min(1))
    .max(50)
    .optional()
    .describe(
      'Sheet names, in order. The first replaces the default sheet rather than being added ' +
        'beside it. Omit for a single default sheet.',
    ),
  overwrite: z
    .boolean()
    .optional()
    .describe('Replace a file that is already there. Default false, and refused without it.'),
})

/**
 * Creates a workbook on disk.
 *
 * ## Why this one saves, when nothing else here does
 *
 * Every other write leaves the workbook dirty so the user can look and close without keeping it.
 * That rule exists to protect *their* file and their unsaved edits; a workbook that did not exist
 * a moment ago has neither. And the request was to create files — an untitled `Book1` on screen is
 * not a file anybody can be handed, so it would be the feature not working.
 *
 * ## What it refuses
 *
 * Writing over an existing file, unless `overwrite` says so in as many words. Excel's own SaveAs
 * will do it silently once the alerts are suppressed, and "make me the March report" landing on
 * February's is not a mistake that announces itself.
 *
 * ## Where it may write
 *
 * Through `resolveToolPath` with `write: true`, so the workspace is the boundary — the same rule
 * `write_to_file` follows, and for the same reason: checkpoints snapshot the workspace, so a file
 * created outside it would have no rollback at all. Somebody who wants a workbook on a share saves
 * a copy there with `excel_save_workbook`, which is a separate decision they make explicitly.
 */
export function createExcelCreateTool(
  options: OfficeToolOptions,
): Tool<z.infer<typeof createSchema>> {
  return {
    name: 'excel_create_workbook',
    group: 'edit',
    description:
      'Create a new Excel workbook at a path, optionally with named sheets, and save it. Starts ' +
      'Excel if it is not running and leaves the workbook open, so excel_write_range can fill it ' +
      'in next. Refuses to replace an existing file unless overwrite is set.',
    parametersSchema: createSchema,

    async preview(params): Promise<ToolPreview> {
      return {
        kind: 'text',
        text: [
          `Create a new workbook at ${params.path}.`,
          params.sheets === undefined || params.sheets.length === 0
            ? 'One default sheet.'
            : `Sheets: ${params.sheets.join(', ')}`,
          params.overwrite === true
            ? 'REPLACES the file at that path if one is already there.'
            : 'Refuses if a file is already there.',
          unsupportedExtension(params.path) ?? '',
          '',
          'The file is written to disk immediately and left open in Excel.',
        ]
          .filter((line) => line !== '')
          .join('\n'),
      }
    },

    async execute(params, context): Promise<ToolResult> {
      const unsupported = unsupportedExtension(params.path)
      if (unsupported !== undefined) return { content: unsupported, isError: true }

      let target: string
      try {
        // `write: true`: creating a file is an edit, and an edit outside the workspace has no
        // checkpoint behind it.
        const resolved = await resolveToolPath(context, params.path, { write: true })
        if (!resolved.ok) return { content: resolved.message, isError: true }
        target = resolved.realPath
      } catch (error) {
        return {
          content: `Could not work out where "${params.path}" is: ${message(error)}`,
          isError: true,
        }
      }

      try {
        const result = await options.bridge.request<{
          workbook: string
          fullName: string
          sheets: string[]
          started: boolean
          replaced: boolean
        }>({
          op: 'excel.create',
          path: target,
          ...(params.sheets === undefined ? {} : { sheets: params.sheets }),
          ...(params.overwrite === undefined ? {} : { overwrite: params.overwrite }),
        })

        return {
          content: [
            `${result.started ? 'Started Excel and created' : 'Created'} ${result.workbook}${result.replaced ? ' (replaced the file that was there)' : ''}`,
            `  ${result.fullName}`,
            `  sheets: ${result.sheets.join(', ')}`,
            '',
            'It is saved and open. Use excel_write_range to fill it in, then excel_save_workbook',
            'to save those changes — a range write on its own leaves the workbook unsaved.',
          ].join('\n'),
          path: result.fullName,
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const saveSchema = z.object({
  workbook: workbookField,
  path: z
    .string()
    .optional()
    .describe(
      'Full path to save a copy to. Omit to save the workbook where it already lives. The ' +
        'extension decides the format, so saving as .csv really does write CSV.',
    ),
  overwrite: z
    .boolean()
    .optional()
    .describe('Replace a file already at `path`. Default false, and refused without it.'),
})

/**
 * Saves an open workbook, in place or to a new path.
 *
 * ## Why saving is its own tool
 *
 * `excel_write_range` and `excel_write_macro` deliberately leave the workbook dirty, so the escape
 * hatch from a bad write is to close without saving. Folding a save into them would take that
 * away, and it is the only undo this product has over somebody else's spreadsheet. So saving is a
 * separate act, approved separately — which is also what makes "fill this in and save it" two
 * decisions rather than one.
 *
 * ## Saving in place is not confined to the workspace, and saving a copy is
 *
 * These are different acts. Saving in place writes back to a file the user opened themselves,
 * wherever it lives — refusing would make the tool useless for the workbook somebody is actually
 * looking at, which is on a share more often than not, and it creates nothing new. Saving *a copy*
 * names a new path, which is a write to somewhere of the model's choosing, and that goes through
 * `resolveToolPath` like every other.
 */
export function createExcelSaveTool(options: OfficeToolOptions): Tool<z.infer<typeof saveSchema>> {
  return {
    name: 'excel_save_workbook',
    group: 'edit',
    description:
      'Save an open workbook to disk, or save a copy to another path. Every other Excel write ' +
      'leaves the workbook unsaved on purpose, so call this when the user wants the changes kept. ' +
      'The extension of a new path decides the format.',
    parametersSchema: saveSchema,

    async preview(params): Promise<ToolPreview> {
      const which = params.workbook ?? 'the active workbook'
      if (params.path === undefined) {
        return {
          kind: 'text',
          text: [
            `Save ${which} over the file it was opened from.`,
            '',
            'This is the point of no return for the edits made so far — until now they existed',
            'only in the open workbook and closing without saving would have discarded them.',
          ].join('\n'),
        }
      }
      return {
        kind: 'text',
        text: [
          `Save ${which} to ${params.path}.`,
          params.overwrite === true
            ? 'REPLACES the file at that path if one is already there.'
            : 'Refuses if a file is already there.',
          unsupportedExtension(params.path) ?? '',
          '',
          'The open workbook becomes this new file; the original is left as it was on disk.',
        ]
          .filter((line) => line !== '')
          .join('\n'),
      }
    },

    async execute(params, context): Promise<ToolResult> {
      let target: string | undefined
      if (params.path !== undefined) {
        const unsupported = unsupportedExtension(params.path)
        if (unsupported !== undefined) return { content: unsupported, isError: true }
        try {
          const resolved = await resolveToolPath(context, params.path, { write: true })
          if (!resolved.ok) return { content: resolved.message, isError: true }
          target = resolved.realPath
        } catch (error) {
          return {
            content: `Could not work out where "${params.path}" is: ${message(error)}`,
            isError: true,
          }
        }
      }

      try {
        const result = await options.bridge.request<{
          workbook: string
          fullName: string
          savedAs: boolean
          wasDirty: boolean
          replaced: boolean
        }>({
          op: 'excel.save',
          ...(params.workbook === undefined ? {} : { workbook: params.workbook }),
          ...(target === undefined ? {} : { path: target }),
          ...(params.overwrite === undefined ? {} : { overwrite: params.overwrite }),
        })

        return {
          content: [
            result.savedAs
              ? `Saved ${result.workbook} to ${result.fullName}${result.replaced ? ' (replaced the file that was there)' : ''}.`
              : `Saved ${result.workbook} to ${result.fullName}.`,
            /*
             * Said plainly, because it is the one case where the user's mental model and what
             * happened can differ: asking to save a workbook nobody had changed is not a failure,
             * but reporting it as an ordinary save would leave somebody believing an edit they
             * expected to have been made was written.
             */
            result.wasDirty ? '' : 'It had no unsaved changes, so nothing on disk changed.',
          ]
            .filter((line) => line !== '')
            .join('\n'),
          path: result.fullName,
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const sheetsSchema = z.object({
  workbook: workbookField,
  action: z
    .enum(['list', 'add', 'rename', 'delete', 'copy', 'move'])
    .describe('What to do. "list" changes nothing and is the safe way to see what is there.'),
  sheet: z
    .string()
    .optional()
    .describe('The sheet to act on — for rename, delete, copy and move. The new name for "add".'),
  newName: z
    .string()
    .optional()
    .describe('The new name, for "rename". For "copy", what to call the copy.'),
  position: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('1-based tab position, for "add" and "move". Omit to append at the end.'),
})

/**
 * The sheets of a workbook: list, add, rename, delete, copy, move.
 *
 * ## One tool, six actions
 *
 * CLAUDE.md section 17 prefers fewer general tools, and here that is not only about prompt size.
 * These are six verbs over one noun sharing every argument, and a model choosing between six
 * near-identical tool descriptions chooses worse than one choosing between six named actions —
 * the descriptions are what it discriminates on, and they would differ by a single word.
 *
 * ## Nothing here saves, and `delete` is still an edit
 *
 * A structural change is exactly as reversible as a cell write — close without saving — and it
 * should not be *less* reversible because it happened to be a sheet. But `delete` discards data
 * that is not in the transcript and cannot be reconstructed from it, which is why the approval
 * says what is on the sheet rather than only its name.
 */
export function createExcelSheetsTool(
  options: OfficeToolOptions,
): Tool<z.infer<typeof sheetsSchema>> {
  return {
    name: 'excel_sheets',
    // `edit` as a whole, including `list`. Groups gate a tool, not a call: splitting the read out
    // would mean two tools, which is what this deliberately is not. Listing is cheap to approve
    // and the preview says plainly that it changes nothing.
    group: 'edit',
    description:
      'Manage the sheets of an open workbook: list, add, rename, delete, copy or move them. Use ' +
      'action "list" to see what is there before changing anything. The workbook is left unsaved, ' +
      'so call excel_save_workbook to keep the change.',
    parametersSchema: sheetsSchema,

    async preview(params): Promise<ToolPreview> {
      const which = params.workbook ?? 'the active workbook'
      if (params.action === 'list') {
        return { kind: 'text', text: `List the sheets of ${which}. Changes nothing.` }
      }

      const lines: string[] = []
      switch (params.action) {
        case 'add':
          lines.push(`Add a sheet called "${params.sheet ?? ''}" to ${which}.`)
          break
        case 'rename':
          lines.push(`Rename "${params.sheet ?? ''}" to "${params.newName ?? ''}" in ${which}.`)
          break
        case 'copy':
          lines.push(
            `Copy "${params.sheet ?? ''}" in ${which}${params.newName === undefined ? '' : ` as "${params.newName}"`}.`,
          )
          break
        case 'move':
          lines.push(`Move "${params.sheet ?? ''}" to position ${String(params.position ?? 1)} in ${which}.`)
          break
        case 'delete':
          lines.push(`DELETE the sheet "${params.sheet ?? ''}" from ${which}.`)
          break
      }

      if (params.action === 'delete') {
        /*
         * What is on the sheet, read live for the prompt.
         *
         * Invariant 8 applied to the thing being destroyed: "delete Sheet3" tells the user nothing
         * about whether Sheet3 is empty or holds the source data for every formula in the file.
         * A failure to read it must not block the approval — it degrades to saying so, because a
         * preview that throws would become a delete nobody was asked about.
         */
        try {
          const used = await options.bridge.request<{
            cells: { address: string; value: unknown; text?: string }[]
            range?: string
          }>({
            op: 'excel.readRange',
            ...(params.workbook === undefined ? {} : { workbook: params.workbook }),
            ...(params.sheet === undefined ? {} : { sheet: params.sheet }),
            range: 'A1:H12',
          })
          const filled = used.cells.filter(
            (cell) => cell.value !== null && cell.value !== undefined && String(cell.value) !== '',
          )
          lines.push(
            '',
            filled.length === 0
              ? 'The top-left of that sheet is empty.'
              : `--- what is on it (top-left corner) ---\n${filled
                  .slice(0, 40)
                  .map((cell) => `${cell.address}: ${String(cell.text ?? cell.value)}`)
                  .join('\n')}`,
          )
        } catch {
          lines.push('', 'Could not read what is on that sheet.')
        }
        lines.push(
          '',
          'Formulas elsewhere that reference this sheet will become #REF! and cannot be undone',
          'by renaming it back.',
        )
      }

      lines.push('', 'The workbook is left unsaved, so nothing reaches disk until it is saved.')
      return { kind: 'text', text: lines.join('\n') }
    },

    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbook: string
          action: string
          before: string[]
          sheets: string[]
          saved: boolean
        }>({
          op: 'excel.sheets',
          action: params.action,
          ...(params.workbook === undefined ? {} : { workbook: params.workbook }),
          ...(params.sheet === undefined ? {} : { sheet: params.sheet }),
          ...(params.newName === undefined ? {} : { newName: params.newName }),
          ...(params.position === undefined ? {} : { position: params.position }),
        })

        if (params.action === 'list') {
          return {
            content: `${result.workbook} has ${String(result.sheets.length)} sheet(s): ${result.sheets.join(', ')}`,
          }
        }

        return {
          content: [
            `${result.workbook} sheets are now: ${result.sheets.join(', ')}`,
            `  (was: ${result.before.join(', ')})`,
            '',
            result.saved
              ? 'The workbook reports no unsaved changes.'
              : 'The workbook is NOT saved; call excel_save_workbook to keep this.',
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const macroSchema = z.object({
  workbook: workbookField,
  module: z.string().min(1).describe('Module name from excel_list_macros.'),
})

const readMacroSchema = macroSchema.extend({
  /**
   * The line the user is asking about.
   *
   * VBA reports a failure by highlighting a line in the editor, so "it fails on line 47" is how
   * people describe a problem. Answering that means the numbering has to be the *same* numbering
   * they are reading, which is the module's own — hence counting from the first line of the
   * module, blank lines and comments included, exactly as the VBA editor does.
   */
  aroundLine: z
    .number()
    .int()
    .min(1)
    .optional()
    .describe('Show the module around this line — use it when the user names the line that fails.'),
  context: z.number().int().min(1).max(200).optional().describe('Lines either side of aroundLine. Default 25.'),
})

export function createExcelReadMacroTool(options: OfficeToolOptions): Tool<z.infer<typeof readMacroSchema>> {
  return {
    name: 'excel_read_macro',
    group: 'read',
    description:
      'Read the VBA source of one module in an open workbook, with line numbers matching what the ' +
      'VBA editor shows. Pass aroundLine when the user says which line fails, to see that part of ' +
      'the module with its surroundings.',
    parametersSchema: readMacroSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const { aroundLine, context, ...request } = params
        const result = await options.bridge.request<{ workbook: string; module: string; code: string }>({
          op: 'excel.readMacro',
          ...request,
        })

        const all = result.code.split(/\r?\n/)
        const span = context ?? 25
        const from = aroundLine === undefined ? 1 : Math.max(1, aroundLine - span)
        const to = aroundLine === undefined ? all.length : Math.min(all.length, aroundLine + span)

        if (aroundLine !== undefined && aroundLine > all.length) {
          // Said rather than shown as an empty window: a line past the end usually means the wrong
          // module, and silently returning nothing would send the investigation the wrong way.
          return {
            content:
              `${result.module} has only ${String(all.length)} lines, so line ${String(aroundLine)} is not in it. ` +
              'The failure may be in a different module — excel_list_macros shows them all.',
            isError: true,
          }
        }

        // Numbered, and marked at the line asked about. A model counting lines in a blob of text
        // gets it wrong, and being wrong about *which* line fails is worse than not knowing.
        const numbered = all
          .slice(from - 1, to)
          .map((line, index) => {
            const number = from + index
            const marker = number === aroundLine ? '>>' : '  '
            return `${marker}${String(number).padStart(4)} | ${line}`
          })
          .join('\n')

        return {
          content: [
            `' ${result.workbook} / ${result.module}` +
              (aroundLine === undefined
                ? ` (${String(all.length)} lines)`
                : ` — lines ${String(from)}-${String(to)} of ${String(all.length)}, around line ${String(aroundLine)}`),
            '',
            numbered,
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}


const writeRangeSchema = z.object({
  workbook: z.string().optional().describe('Which open workbook. Defaults to the active one.'),
  sheet: z.string().optional().describe('Which sheet. Defaults to the active one.'),
  cell: z
    .string()
    .describe('The top-left cell to start writing at, such as "A1". The block extends right and down from there.'),
  values: z
    .array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()])))
    .min(1)
    .describe(
      'Rows of cell contents, every row the same width. A string starting with "=" is written as a ' +
        'formula and Excel calculates it; anything else is written as a plain value.',
    ),
})

/**
 * Writing into the workbook that is open in front of somebody.
 *
 * The Office tools were read-and-diagnose for their first several releases, which answered "why is
 * this cell wrong" and could not answer "put some sample data in and show me a VLOOKUP". The only
 * route was to write a VBA module and run it: two approvals, a macro left behind in the workbook,
 * and a Trust Center setting most people do not have switched on.
 *
 * ## Why it is `edit` and always asks
 *
 * It changes work somebody has not saved, and there is no undo that this product controls. That
 * puts it in the same bracket as `write_to_file` rather than the read tools around it, and in
 * `ALWAYS_ASK_TOOLS` so no category toggle can wave it through.
 *
 * ## The preview is a diff, not a description
 *
 * Invariant 8 applied to a spreadsheet: the approval shows what is in those cells *now* beside
 * what would replace them, read live from the workbook. What people actually need protecting from
 * here is not a wrong formula - it is the row of data they had forgotten was underneath.
 *
 * ## The workbook is left unsaved
 *
 * Exactly as `excel_write_macro` does. Nothing reaches disk until the user saves it themselves,
 * so the escape hatch from a bad write is to close without saving.
 */
export function createExcelWriteRangeTool(
  options: OfficeToolOptions,
): Tool<z.infer<typeof writeRangeSchema>> {
  return {
    name: 'excel_write_range',
    group: 'edit',
    description:
      'Write a block of values or formulas into an open workbook, starting at a cell. Rows of ' +
      'equal width; a string beginning with "=" becomes a formula Excel calculates. The workbook ' +
      'is left unsaved so the user can look at the result before keeping it.',
    parametersSchema: writeRangeSchema,
    async preview(params): Promise<ToolPreview> {
      const width = params.values[0]?.length ?? 0
      const target = `${params.values.length} row(s) x ${String(width)} column(s) from ${params.cell}`
      const proposed = params.values
        .map((row) => row.map((cell) => (cell === null ? '' : String(cell))).join(' | '))
        .join('\n')

      /*
       * The current contents are read for the prompt, so the user sees what is being replaced.
       * A failure to read them must not block the approval - it degrades to saying so, because a
       * preview that throws would otherwise become an edit nobody was asked about.
       */
      let existing = 'Could not read the current contents of that range.'
      try {
        const current = await options.bridge.request<{
          cells: { address: string; value: unknown; text?: string }[]
        }>({
          op: 'excel.readRange',
          ...(params.workbook !== undefined ? { workbook: params.workbook } : {}),
          ...(params.sheet !== undefined ? { sheet: params.sheet } : {}),
          range: rangeFor(params.cell, params.values.length, width),
        })
        const filled = current.cells.filter(
          (cell) => cell.value !== null && cell.value !== undefined && String(cell.value) !== '',
        )
        existing =
          filled.length === 0
            ? 'Those cells are all empty.'
            : filled.map((cell) => `${cell.address}: ${String(cell.text ?? cell.value)}`).join('\n')
      } catch {
        // Left as the sentence above.
      }

      return {
        kind: 'text',
        text: [
          `Write ${target} into ${params.sheet ?? 'the active sheet'} of ${params.workbook ?? 'the active workbook'}.`,
          '',
          '--- what is there now ---',
          existing,
          '',
          '--- what will replace it ---',
          proposed,
          '',
          'The workbook stays open and unsaved, so nothing reaches disk until the user saves it.',
        ].join('\n'),
      }
    },
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbook: string
          sheet: string
          range: string
          written: number
          overwritten: { address: string; was: string }[]
          cells: { address: string; value: unknown }[]
        }>({ op: 'excel.writeRange', ...params })

        /*
         * The computed values are reported, not assumed. A formula that lands as #N/A or #REF! is
         * exactly what somebody needs told - it looks like success from here otherwise, and the
         * error sits in the sheet unnoticed.
         */
        const errors = result.cells.filter((cell) => String(cell.value).startsWith('#'))
        const sample = result.cells
          .slice(0, 40)
          .map((cell) => `${cell.address}: ${cell.value === null ? '' : String(cell.value)}`)
          .join('\n')

        return {
          content: [
            `Wrote ${String(result.written)} cell(s) to ${result.sheet}!${result.range} in ${result.workbook}.`,
            result.overwritten.length > 0
              ? `Replaced ${String(result.overwritten.length)} cell(s) that had contents.`
              : 'Every target cell was empty.',
            errors.length > 0
              ? `${String(errors.length)} cell(s) evaluated to an error: ${errors.map((cell) => `${cell.address} ${String(cell.value)}`).join(', ')}`
              : '',
            '',
            sample,
            result.cells.length > 40 ? `...and ${String(result.cells.length - 40)} more` : '',
            '',
            'The workbook is NOT saved; tell the user to save it in Excel if they want to keep it.',
          ]
            .filter((line) => line !== '')
            .join('\n'),
          isError: false,
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

/**
 * The A1 range a block starting at `cell` would cover.
 *
 * Computed here rather than asked of Excel, because the preview needs it *before* anything is
 * written and a round trip to resolve an address is a cross-process call for arithmetic.
 */
export function rangeFor(cell: string, rows: number, columns: number): string {
  const match = /^\$?([A-Za-z]+)\$?(\d+)$/.exec(cell.trim())
  // Not a plain cell reference - hand it back untouched and let Excel reject it by its own rules,
  // rather than guessing at a shape this does not understand.
  if (match === null) return cell
  const startColumn = columnNumber(match[1] ?? 'A')
  const startRow = Number(match[2])
  return `${match[1]?.toUpperCase() ?? 'A'}${String(startRow)}:${columnLetters(startColumn + columns - 1)}${String(startRow + rows - 1)}`
}

function columnNumber(letters: string): number {
  let total = 0
  for (const character of letters.toUpperCase()) {
    total = total * 26 + (character.charCodeAt(0) - 64)
  }
  return total
}

function columnLetters(column: number): string {
  let remaining = column
  let letters = ''
  while (remaining > 0) {
    const remainder = (remaining - 1) % 26
    letters = String.fromCharCode(65 + remainder) + letters
    remaining = Math.floor((remaining - 1) / 26)
  }
  return letters
}

const writeMacroSchema = macroSchema.extend({
  code: z.string().describe('The complete new contents of the module. It replaces what is there.'),
})

export function createExcelWriteMacroTool(options: OfficeToolOptions): Tool<z.infer<typeof writeMacroSchema>> {
  return {
    name: 'excel_write_macro',
    group: 'edit',
    description:
      'Replace the VBA source of a module in an open workbook. The whole module is replaced, so ' +
      'read it first and send back the complete text. The workbook is left unsaved so the user ' +
      'can run it before keeping it.',
    parametersSchema: writeMacroSchema,
    /**
     * The approval shows the code that will be installed, in full.
     *
     * Ground truth (invariant 8): what is rendered is the exact string that will be written, not
     * the model's description of it. This is the sharpest surface in the feature — VBA runs on
     * the user's machine as them, and a macro is not something anybody reviews later.
     */
    async preview(params) {
      return {
        kind: 'text',
        text: [
          `Replace VBA module "${params.module}" in ${params.workbook ?? 'the active workbook'}.`,
          '',
          'The workbook stays open and unsaved, so nothing reaches disk until the user saves it.',
          'This code will run with their identity when the macro is invoked.',
          '',
          '--- new contents ---',
          params.code,
        ].join('\n'),
      }
    },
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          workbook: string
          module: string
          linesBefore: number
          linesAfter: number
        }>({ op: 'excel.writeMacro', ...params })

        return {
          content:
            `Replaced ${result.module} in ${result.workbook} — ${String(result.linesBefore)} lines became ` +
            `${String(result.linesAfter)}. The workbook is NOT saved; tell the user to save it in Excel ` +
            'once they are happy, or the change is lost when they close it.',
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const foldersSchema = z.object({
  depth: z.number().int().min(1).max(8).optional().describe('How far to descend into sub-folders. Default 2.'),
  /**
   * Item counts, off by default because they are the expensive part.
   *
   * On Exchange in online mode counting a folder's items is a server round trip each, and doing
   * it for a few hundred folders is what made this time out in real use.
   */
  counts: z.boolean().optional().describe('Include how many items each folder holds. Slow on a large mailbox.'),
})

/**
 * Folders in tree order - each folder followed by its own sub-folders - whatever order Outlook's walk found them in
 * (breadth-first since it got a time budget). Compared folder by folder, so `Inbox\\Sub` sits under `Inbox` and before
 * `Inbox2`, which a plain string sort would not do.
 */
export function folderTreeOrder<T extends { path: string }>(folders: readonly T[]): T[] {
  const parts = (folder: T): string[] => folder.path.split('\\').map((part) => part.toLowerCase())
  return [...folders].sort((a, b) => {
    const x = parts(a)
    const y = parts(b)
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      if (x[i] !== y[i]) return (x[i] as string) < (y[i] as string) ? -1 : 1
    }
    return x.length - y.length
  })
}

export function createOutlookFoldersTool(options: OfficeToolOptions): Tool<z.infer<typeof foldersSchema>> {
  return {
    name: 'outlook_folders',
    group: 'read',
    description:
      'List the mail folders in the local Outlook, including sub-folders, with the full path to ' +
      'each. Pass a path from here to outlook_search to search one folder. Goes two levels deep ' +
      'by default; raise depth for a deeply filed mailbox, but expect it to take longer.',
    parametersSchema: foldersSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          folders: { name: string; path: string; depth: number; items?: number; unread?: number }[]
          depth: number
          truncated: boolean
          incomplete?: boolean
          skipped?: string[]
        }>({ op: 'outlook.folders', ...params, ...(options.budgetMs !== undefined ? { budgetMs: options.budgetMs() } : {}) })

        if (result.folders.length === 0) return { content: 'Outlook is running but reports no mail folders.' }
        return {
          content: [
            'Mail folders (the full path is what outlook_search wants):',
            ...(result.truncated
              ? ['(list truncated — this mailbox has more folders than are shown; narrow with depth)']
              : []),
            ...(result.incomplete === true
              ? [
                  '(partial - Outlook answered slowly, so the walk stopped at its time limit; every mailbox\'s top levels come first. ' +
                    'A folder not shown can still be searched by its full path with outlook_search.)',
                ]
              : []),
            ...((result.skipped ?? []).length > 0 ? [`(not walked: ${(result.skipped ?? []).join(', ')} - public folders are very slow to list)`] : []),
            ...folderTreeOrder(result.folders).map(
              (folder) =>
                // Indented by depth so the shape of the tree is visible, but every line still
                // carries the whole path: a nested name on its own is not something you can pass
                // back, and that was the gap - a sub-folder was reachable but undiscoverable.
                `${'  '.repeat(Math.max(0, folder.depth - 1))}- ${folder.path}` +
                (folder.items === undefined ? '' : ` (${String(folder.items)} items)`) +
                (folder.unread === undefined || folder.unread === 0 ? '' : ` (${String(folder.unread)} unread)`),
            ),
          ].join('\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const searchSchema = z.object({
  folder: z
    .string()
    .optional()
    .describe('Full folder path from outlook_folders, e.g. "you@example.com\\Inbox\\Projects". Omit for the inbox.'),
  from: z.string().optional().describe('Match part of the sender address.'),
  subject: z.string().optional().describe('Match part of the subject.'),
  contains: z.string().optional().describe('Match text in the subject or body.'),
  since: z.string().optional().describe('Only messages received on or after this date, e.g. "2026-03-01".'),
  /**
   * The other end of a date range — what finding *old* mail needs.
   *
   * Without it a search for March started from today and read its way back through every message
   * since, which on a large mailbox ran past the timeout and was reported as Outlook being busy.
   * With both ends Outlook filters the range itself.
   */
  until: z
    .string()
    .optional()
    .describe('Only messages received on or before this date, e.g. "2026-03-31". With since, a date range — the way to find old mail.'),
  oldestFirst: z.boolean().optional().describe('Return the oldest matches first instead of the newest.'),
  /**
   * The one people actually reach for: "anything in the last two hours".
   *
   * Wins over `since` when both are given. A relative window is the more specific request, and
   * asking the model to convert one into the other invites an off-by-a-timezone.
   */
  withinMinutes: z
    .number()
    .int()
    .min(1)
    .max(20160)
    .optional()
    .describe('Only messages received in the last N minutes - 50 for the last 50 minutes, 120 for two hours.'),
  limit: z.number().int().min(1).max(100).optional().describe('How many to return. Default 25.'),
})

export function createOutlookSearchTool(options: OfficeToolOptions): Tool<z.infer<typeof searchSchema>> {
  return {
    name: 'outlook_search',
    group: 'read',
    description:
      'Searches the LIVE Outlook application, newest first. USE ONLY WHEN THE USER HAS ASKED ' +
      'FOR IT EXPLICITLY - for anything else use search_mail, which reads the index and is far ' +
      'faster. This one talks to Outlook over COM: it is slow, it competes with the user for ' +
      'the application, and on a large mailbox it can time out. It is the right tool when the ' +
      'user says to check Outlook directly, when a folder has never been indexed, or when they ' +
      'need something newer than the last sync. Give a folder path from outlook_folders to ' +
      'search one folder, withinMinutes for a recent window (two hours is 120), and limit for ' +
      'how many to return. FOR OLD MAIL give a date range - since and until - so Outlook filters ' +
      'it rather than reading back from today; old mail is often in an Archive folder or an ' +
      'Online Archive mailbox rather than the Inbox, so check outlook_folders for those. Returns ' +
      'subject, sender, date and a short preview - use outlook_read_email with the returned id ' +
      'for the full message.',
    parametersSchema: searchSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const result = await options.bridge.request<{
          folder: string
          matches: { entryId: string; subject: string; from: string; received: string; unread: boolean; preview: string }[]
          scanned?: number
          stoppedEarly?: boolean
        }>({ op: 'outlook.search', ...params })

        // Said, because "nothing matched" after looking at 2,000 of 40,000 messages is not "none".
        const stopped =
          result.stoppedEarly === true
            ? `Stopped after looking at ${String(result.scanned ?? 0)} messages without filling the request. Narrow it with a date range (since and until), a sender or a subject, or search the folder the mail is likely in.`
            : undefined
        if (result.matches.length === 0) {
          return { content: [`No messages in ${result.folder} matched.`, ...(stopped !== undefined ? [stopped] : [])].join(' ') }
        }
        return {
          content: [
            `${String(result.matches.length)} message(s) in ${result.folder}:`,
            ...(stopped !== undefined ? [stopped] : []),
            '',
            ...result.matches.map((match) =>
              [
                `### ${match.subject}`,
                `from ${match.from} on ${match.received}${match.unread ? ' (unread)' : ''}`,
                `id: ${match.entryId}`,
                match.preview.trim(),
              ].join('\n'),
            ),
          ].join('\n\n'),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

const readEmailSchema = z.object({
  entryId: z.string().min(1).describe('The id from outlook_search.'),
  attachments: z
    .boolean()
    .optional()
    .describe('Also read the attachments (default true): their text for PDF, Word, Excel, HTML, attached emails and text files; pictures are shown to the model when it can see.'),
})

/** Text-like attachments read as they are; anything not listed and not a known document is only named. */
const TEXT_ATTACHMENT = /\.(txt|csv|tsv|log|json|xml|md|sql|ya?ml|ini|cfg|conf|py|js|ts|java|cs|sh|ps1|bat|cmd|r|properties)$/i
const IMAGE_ATTACHMENT: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif' }
const ATTACHMENT_TEXT_CAP = 30_000

/**
 * Reads what an email carries, not just its name. Reported: "when an email is read, it should be
 * able to read its attachments too" - the list of file names was all there was, and the model then
 * asked the user to save each one and say where. Saved to a temporary folder (never the workspace),
 * read with the same extractors `read_file` uses, and capped per attachment.
 */
async function readAttachments(
  saved: { name: string; size: number; path: string | null; skipped: string | null }[],
): Promise<{ text: string; images: NonNullable<ToolResult['images']> }> {
  const parts: string[] = []
  const images: NonNullable<ToolResult['images']> = []
  for (const attachment of saved) {
    if (attachment.path === null) {
      parts.push(`--- Attachment: ${attachment.name} (not read: ${attachment.skipped ?? 'not saved'}) ---`)
      continue
    }
    const lower = attachment.name.toLowerCase()
    const extension = lower.slice(lower.lastIndexOf('.'))
    try {
      const bytes = await fs.readFile(attachment.path)
      const media = IMAGE_ATTACHMENT[extension]
      if (media !== undefined) {
        if (bytes.length <= 4 * 1024 * 1024) images.push({ label: attachment.name, mediaType: media, data: bytes.toString('base64') })
        parts.push(`--- Attachment: ${attachment.name} (a picture${bytes.length <= 4 * 1024 * 1024 ? ', shown below' : ', too large to show'}) ---`)
        continue
      }
      const kind = documentKindFor(attachment.path)
      if (kind === 'text' && !TEXT_ATTACHMENT.test(lower)) {
        parts.push(`--- Attachment: ${attachment.name} (${formatSize(bytes.length)}; not a format Light Code reads - saved at ${attachment.path}) ---`)
        continue
      }
      const extracted = extractDocument(attachment.path, bytes)
      const text = extracted.text.length > ATTACHMENT_TEXT_CAP ? `${extracted.text.slice(0, ATTACHMENT_TEXT_CAP)}\n… (cut here; the whole file is at ${attachment.path})` : extracted.text
      parts.push(`--- Attachment: ${attachment.name} (${extracted.kind}, ${formatSize(bytes.length)}) ---`, text)
    } catch (error) {
      parts.push(`--- Attachment: ${attachment.name} (could not be read: ${error instanceof Error ? error.message : String(error)}) ---`)
    }
  }
  return { text: parts.join('\n'), images }
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

export function createOutlookReadTool(options: OfficeToolOptions): Tool<z.infer<typeof readEmailSchema>> {
  return {
    name: 'outlook_read_email',
    group: 'read',
    description:
      'Read one message in full, by the id returned from outlook_search - including the text of its attachments ' +
      '(PDF, Word, Excel, attached emails, text and CSV) and any pictures. Pass attachments: false to skip them.',
    parametersSchema: readEmailSchema,
    async execute(params): Promise<ToolResult> {
      try {
        const readAttached = params.attachments !== false
        const saveDir = readAttached
          ? path.join(mailAttachmentsRoot(), createHash('sha256').update(params.entryId).digest('hex').slice(0, 16))
          : undefined
        const result = await options.bridge.request<{
          subject: string
          from: string
          fromAddress: string
          to: string
          cc: string
          received: string
          body: string
          html: string | null
          attachments: string[]
          saved?: { name: string; size: number; path: string | null; skipped: string | null }[]
        }>({ op: 'outlook.read', entryId: params.entryId, ...(saveDir !== undefined ? { saveDir } : {}) })
        const attached = readAttached && (result.saved ?? []).length > 0 ? await readAttachments(result.saved ?? []) : undefined

        /*
         * The formatted body wins when there is one.
         *
         * Plain text loses colour, and colour in a work email is often the point of it: the red
         * line is the failure, the highlighted cell is the one that changed. Flattened, they all
         * read the same. `annotateHtmlBody` keeps the text readable and marks only what departs
         * from the default, so an ordinary message reads exactly as it did before.
         */
        const annotated =
          result.html === null || result.html.length === 0 ? undefined : annotateHtmlBody(result.html)

        return {
          content: [
            `Subject: ${result.subject}`,
            `From: ${result.from} <${result.fromAddress}>`,
            `To: ${result.to}`,
            ...(result.cc.length > 0 ? [`Cc: ${result.cc}`] : []),
            `Received: ${result.received}`,
            ...(result.attachments.length > 0 ? [`Attachments: ${result.attachments.join(', ')}`] : []),
            ...(annotated === undefined || annotated.colours.length === 0
              ? []
              : [
                  // Explained once at the top, rather than left to be inferred from the first
                  // bracket the reader meets halfway down a paragraph.
                  `Formatting: parts of this message are marked like [red: text]. Used here: ${annotated.colours.join(', ')}.`,
                ]),
            '',
            // Falls back to the plain body when there is no HTML, which is what a plain-text
            // sender produces — and losing the message to gain formatting would be absurd.
            annotated === undefined || annotated.text.length === 0 ? result.body : annotated.text,
            ...(attached !== undefined ? ['', attached.text] : []),
          ].join('\n'),
          ...(attached !== undefined && attached.images.length > 0 ? { images: attached.images } : {}),
        }
      } catch (error) {
        return { content: message(error), isError: true }
      }
    },
  }
}

/** Errors from COM are already phrased for a human by the worker; anything else is unexpected. */
function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
