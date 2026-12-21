import { z } from 'zod'

import { runFastFs } from './fastFs.js'
import { describeElements, type ScreenElement } from './screenshots.js'
import type { Tool, ToolPreview, ToolResult } from './types.js'

/**
 * Walking through Fire Code's and Light Code's own screens for a tutorial (asked for: "tools for fire code or light
 * code to click and traverse through its own buttons and tabs like rpa so that i can capture pictures and annotate the
 * same for tutorial purposes" - and, asked whether it should reach any program: "i just need to build tutorial about
 * firecode or light code").
 *
 * The helper (`screen.rs`, actions `controls` and `act`) does the work, and the limits are there, not here:
 *
 * - **Only Fire Code, Fire Open Code and VS Code windows** (by the program's file name, never the title). Any other
 *   program is refused by name. The user's choice.
 * - **UI Automation's own action first** - Invoke, Toggle, SelectionItem, ExpandCollapse, the default action. A real
 *   mouse click only when the control offers none (or a mouse action is asked for), and only after the window is in
 *   front and the point is checked to belong to that window and that control; anything on top is refused.
 * - **Nothing is typed**, ever.
 *
 * `ui_action` asks every time (command group; "Always allow" is the user's to give - the user's choice), and its
 * approval names the window and the control the helper actually found, chosen by the same rule the action uses
 * (invariant 8), not what the model asked for. Never in a scheduled run: nobody would be watching the screen.
 */

export const UI_ACTIONS = ['press', 'select', 'toggle', 'expand', 'collapse', 'scroll', 'focus', 'click', 'rightClick', 'hover'] as const

/** "button:Settings" → role and name, the convention annotate_image's `target` uses. Exported for tests. */
export function splitTarget(target: string, role?: string): { name: string; role?: string } {
  const at = target.indexOf(':')
  if (role === undefined && at > 0 && at < 24 && /^[a-z ]+$/i.test(target.slice(0, at))) {
    return { name: target.slice(at + 1).trim(), role: target.slice(0, at).trim() }
  }
  return { name: target.trim(), ...(role !== undefined && role.trim() !== '' ? { role: role.trim() } : {}) }
}

const WHAT: Record<(typeof UI_ACTIONS)[number], string> = {
  press: 'Presses',
  select: 'Selects',
  toggle: 'Toggles',
  expand: 'Expands',
  collapse: 'Collapses',
  scroll: 'Scrolls into view',
  focus: 'Moves the keyboard focus to',
  click: 'Clicks, with the mouse,',
  rightClick: 'Right-clicks, with the mouse,',
  hover: 'Moves the mouse over',
}

const actionSchema = z.object({
  action: z.enum(UI_ACTIONS).optional().describe(
    'What to do. "press" (default) presses a button, tab, link or menu item - its own accessibility action, or a checked mouse click when it has none. ' +
      '"select" a list item or tab, "toggle" a check box or switch, "expand"/"collapse" a group or drop-down, "scroll" it into view, "focus" it. ' +
      '"click", "rightClick" (to open a context menu) and "hover" (to show a tooltip) use the real mouse, checked first.',
  ),
  window: z.string().min(1).describe('The window: its title or part of it, e.g. "Fire Code" or "Visual Studio Code". Only Fire Code, Fire Open Code and VS Code windows can be used.'),
  target: z.string().min(1).describe('The control by its name as ui_controls or screen_capture listed it, e.g. "Settings", or "tab item:Alerts" to give its role too.'),
  role: z.string().optional().describe('Its role, when the name alone matches several (e.g. "button", "tab item").'),
  index: z.number().int().min(1).max(200).optional().describe('Which one, top to bottom, when several still match (1 = the top one).'),
  settleMs: z.number().int().min(0).max(5000).optional().describe('How long to wait afterwards for the screen to change before answering (default 500 ms). Take the screenshot after this.'),
})
export type UiActionParams = z.infer<typeof actionSchema>

interface DryAnswer {
  ok?: boolean
  error?: unknown
  control?: { name: string; role: string; enabled?: boolean; screen?: { x: number; y: number; width: number; height: number } }
  window?: { title: string; process: string }
}

function request(params: UiActionParams, dry: boolean): Record<string, unknown> {
  const target = splitTarget(params.target, params.role)
  return {
    op: 'screen',
    action: 'act',
    window: params.window,
    do: params.action ?? 'press',
    target: { ...target, ...(params.index !== undefined ? { index: params.index } : {}) },
    ...(params.settleMs !== undefined ? { settleMs: params.settleMs } : {}),
    ...(dry ? { dry: true } : {}),
  }
}

/** What the approval shows: the window and control found, in words. Exported for tests. */
export function describeAction(params: UiActionParams, answer: DryAnswer): string {
  const action = params.action ?? 'press'
  if (answer.ok !== true || answer.control === undefined) {
    return `${WHAT[action]} "${params.target}" in "${params.window}" - but it cannot be done: ${String(answer.error ?? 'the control was not found')}`
  }
  const c = answer.control
  const where = c.screen !== undefined ? ` at ${String(c.screen.x)},${String(c.screen.y)} on screen` : ''
  const mouse = action === 'click' || action === 'rightClick' || action === 'hover'
  return (
    `${WHAT[action]} the ${c.role || 'control'} "${c.name}"${where} in the window "${answer.window?.title ?? params.window}" (${answer.window?.process ?? 'program unknown'}).` +
    (c.enabled === false ? ' It is disabled, so this will be refused.' : '') +
    (mouse
      ? ' The window is brought to the front and the mouse is moved there - only if nothing else covers that point.'
      : action === 'press'
        ? ' Through its accessibility action; if it has none, a checked mouse click.'
        : '') +
    ' Nothing is typed.'
  )
}

export function createUiActionTool(options: { helper: () => string | undefined }): Tool<UiActionParams> {
  return {
    name: 'ui_action',
    group: 'command',
    description:
      'Press, select, toggle, expand, scroll to, hover or click one control in a Fire Code, Fire Open Code or VS Code window - to walk ' +
      'through their screens for a tutorial, taking a screenshot (screen_capture) after each step and marking it up (annotate_image). ' +
      'Name the control as ui_controls or screen_capture listed it. One control per call; the user approves each. Other programs are ' +
      'refused, and it never types text.',
    parametersSchema: actionSchema,

    async preview(params, context): Promise<ToolPreview> {
      const helper = options.helper()
      if (helper === undefined) return { kind: 'text', text: 'Controls are used by the Rust helper, which is not available here.' }
      const answer = (await runFastFs(helper, { ...request(params, true), op: 'screenAct' }, context.signal).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))) as DryAnswer
      return { kind: 'text', text: describeAction(params, answer) }
    },

    async execute(params, context): Promise<ToolResult> {
      const helper = options.helper()
      if (helper === undefined) return { content: 'Controls are used by the Rust helper, which is not available here.', isError: true }
      const answer = await runFastFs(helper, { ...request(params, false), op: 'screenAct' }, context.signal)
      if (answer.ok !== true) return { content: `Nothing was done: ${String(answer.error)}`, isError: true }
      const control = answer.control as { name: string; role: string }
      const window = answer.window as { title: string; process: string }
      return {
        content:
          `${String(answer.did)[0]?.toUpperCase() ?? ''}${String(answer.did).slice(1)}: the ${control.role || 'control'} "${control.name}" in "${window.title}". ` +
          'Take a screenshot now (screen_capture) to show the result, or ui_controls to see what is there now.',
      }
    },
  }
}

const listSchema = z.object({
  window: z.string().min(1).describe('The window: its title or part of it. Only Fire Code, Fire Open Code and VS Code windows.'),
  filter: z.string().optional().describe('Only controls whose name contains this (case ignored).'),
})
export type UiControlsParams = z.infer<typeof listSchema>

export function createUiControlsTool(options: { helper: () => string | undefined }): Tool<UiControlsParams> {
  return {
    name: 'ui_controls',
    group: 'read',
    description:
      'List the named controls - buttons, tabs, menu items, links, fields - of a Fire Code, Fire Open Code or VS Code window, with where each is, ' +
      'so ui_action can use one by name. Reads only; clicks nothing and takes no picture.',
    parametersSchema: listSchema,
    async execute(params, context): Promise<ToolResult> {
      const helper = options.helper()
      if (helper === undefined) return { content: 'Controls are read by the Rust helper, which is not available here.', isError: true }
      const answer = await runFastFs(helper, { op: 'screenAct', action: 'controls', window: params.window }, context.signal)
      if (answer.ok !== true) return { content: `The controls could not be read: ${String(answer.error)}`, isError: true }
      const window = answer.window as { title: string; process: string; width: number; height: number; minimized: boolean }
      const all = (answer.elements as ScreenElement[] | undefined) ?? []
      const wanted = params.filter?.trim().toLowerCase()
      const shown = wanted === undefined || wanted === '' ? all : all.filter((e) => e.name.toLowerCase().includes(wanted))
      return {
        content:
          `"${window.title}" (${window.process}, ${String(window.width)}×${String(window.height)}${window.minimized ? ', minimised - an action restores it' : ''}): ` +
          `${String(shown.length)} control(s)${wanted ? ` named like "${params.filter ?? ''}"` : ''}. Positions are within the window.\n` +
          describeElements(shown),
      }
    },
  }
}
