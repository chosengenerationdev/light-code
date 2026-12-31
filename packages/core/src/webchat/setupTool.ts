import { z } from 'zod'

import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import type { ChromeAccess } from './chrome.js'
import { webChatSize } from './driver.js'
import { describePlace, findingOf, readStudiedReply, studyWebChat, type WebChatStudy } from './models.js'
import { backendOf, canChooseModel, followsPage, setupFor, webChatModels, type ModelPlace, type WebChatSetup } from './setup.js'

/**
 * The assistant working out the web chat's setup by itself - asked for: "provide a way for agent to study and fix it if
 * needed". `study_web_chat` looks and sends nothing; `setup_web_chat` changes what was found wrong, as approved, tries it
 * with one short question and puts the old setup back when that fails.
 *
 * What it can never change: the page, and the site of the backend address. Those the user approved (`guard.ts`).
 */
export interface WebChatSetupDeps {
  setup(): Promise<WebChatSetup | undefined>
  /** Every rule in `guard.ts`, and Chrome being here; the sentence saying what is wrong. */
  problem(): Promise<string | undefined>
  chrome(): ChromeAccess | undefined
  save(setup: WebChatSetup): Promise<void>
  /** One short question with the setup as saved. */
  test(model: string | undefined, signal?: AbortSignal): Promise<{ text: string; note?: string }>
  redact(text: string): string
}

const studySchema = z.object({
  picker: z.string().min(1).max(80).optional().describe('Words on the control that opens the list of models, when the page has one the search did not recognise.'),
  reply: z.number().int().positive().optional().describe('Read one reply from the last study\'s list of what the page loaded, by its number, instead of studying again.'),
})

const setupSchema = z.object({
  models: z.array(z.string().min(1).max(200)).max(200).optional().describe('Every model a chat may pick, by the name the request (or the page\'s picker) uses.'),
  model: z.string().max(200).optional().describe('The model to use from now on; an empty string for the one it was captured with. It stops following the page.'),
  followPage: z.boolean().optional().describe('true: use whichever model the user has selected on the web chat page, looked at before each question.'),
  modelIn: z
    .enum(['request', 'field', 'address', 'page'])
    .optional()
    .describe('Where the model is named. request: a field Light Code recognises (the default). field: another field of the JSON body, given by field. address: a piece of the backend address, given by address. page: not in the request, so it is chosen in the page\'s own picker before each question.'),
  field: z.string().max(300).optional().describe('With modelIn "field": the path in the request body, dots between names and indexes, e.g. "options.engine".'),
  address: z.string().min(2).max(200).optional().describe('With modelIn "address": the exact text in the backend address that is the model.'),
  picker: z.string().max(80).optional().describe('With modelIn "page": words on the control that opens the list, only when the page has several.'),
  contextTokens: z.number().int().min(0).max(10_000_000).optional().describe('How many tokens the web chat takes, from its documentation or the user. 0 removes the size set.'),
  answerKind: z.enum(['json', 'sse', 'text']).optional().describe('How it replies, only when its answers are read wrongly.'),
  answerField: z.string().max(300).optional().describe('Where the answer is in each reply or event, e.g. "choices.0.delta.content".'),
  answerMode: z.enum(['delta', 'cumulative']).optional().describe('sse: each event adds to the answer (delta) or repeats it so far (cumulative).'),
  test: z.boolean().optional().describe('Ask one short question to check it, and undo the change if that fails. Default true.'),
})
type SetupParams = z.infer<typeof setupSchema>

const toPath = (text: string): (string | number)[] => text.split('.').filter((part) => part.length > 0).map((part) => (/^\d+$/.test(part) ? Number(part) : part))

const NOT_SET_UP = 'The web chat is not set up: the user captures it once in Settings → Agents → Web chat.'

/** The setup as asked, or why it cannot be. */
export function changedSetup(before: WebChatSetup, params: SetupParams): { setup: WebChatSetup } | { problem: string } {
  const next: WebChatSetup = { ...before }
  if (params.modelIn !== undefined) {
    let place: ModelPlace | undefined
    if (params.modelIn === 'field') {
      const path = toPath(params.field ?? '')
      if (path.length === 0) return { problem: 'modelIn "field" needs field: its path in the request body.' }
      if (before.request.encoding !== 'json') return { problem: 'Its request is not JSON, so it has no fields.' }
      let node: unknown
      try {
        node = JSON.parse(before.request.body)
      } catch {
        return { problem: 'Its captured request could not be read. The user has to capture it again.' }
      }
      for (const key of path.slice(0, -1)) node = (node as Record<string | number, unknown> | null | undefined)?.[key]
      if (node === null || typeof node !== 'object') return { problem: `The request has no "${path.slice(0, -1).join('.')}" for the model to go in.` }
      const now = (node as Record<string | number, unknown>)[path.at(-1) as string | number]
      if (typeof now === 'string' && now.includes('LIGHT_CODE_QUESTION')) return { problem: 'That field holds the question.' }
      if (now !== undefined && now !== null && typeof now !== 'string') return { problem: 'That field does not hold a name.' }
      place = { in: 'body', path }
      if (typeof now === 'string') next.model = now
    } else if (params.modelIn === 'address') {
      const text = params.address ?? ''
      const address = new URL(backendOf({ ...before, modelPlace: undefined }))
      if (text.length < 2 || !`${address.pathname}${address.search}`.includes(text)) return { problem: `The backend address ${address.href} does not hold "${text}" after its site.` }
      place = { in: 'url', text }
      next.model = decodeURIComponent(text)
    } else if (params.modelIn === 'page') place = { in: 'page', ...(params.picker !== undefined && params.picker.length > 0 ? { picker: params.picker } : {}) }
    if (place === undefined) delete next.modelPlace
    else next.modelPlace = place
  }
  if (params.models !== undefined) next.models = [...new Set(params.models.map((name) => name.trim()).filter((name) => name.length > 0))]
  if (params.model !== undefined) {
    if (params.model.trim().length === 0) delete next.modelOverride
    else next.modelOverride = params.model.trim()
    next.followPage = false
  }
  if (params.followPage !== undefined) next.followPage = params.followPage
  if (next.followPage === true && !canChooseModel(next)) return { problem: "The page's model can only be followed once it is known how a model is asked for: say so with modelIn." }
  if (next.modelOverride !== undefined && !canChooseModel(next) && next.captured?.[next.modelOverride] === undefined) return { problem: 'Its request does not name a model, so say where the model is chosen with modelIn.' }
  if (params.contextTokens !== undefined) setContextTokens(next, params.contextTokens)
  if (params.answerKind !== undefined || params.answerField !== undefined || params.answerMode !== undefined) {
    const path = params.answerField === undefined ? before.response.path : toPath(params.answerField)
    const mode = params.answerMode ?? before.response.mode
    next.response = { kind: params.answerKind ?? before.response.kind, ...(path !== undefined ? { path } : {}), ...(mode !== undefined ? { mode } : {}) }
  }
  return { setup: next }
}

/** A size the user states: what was found out before is set aside, and found out again if it turns out too large. */
export function setContextTokens(setup: WebChatSetup, tokens: number | undefined): void {
  if (tokens === undefined || tokens < 1000) delete setup.contextTokens
  else {
    setup.contextTokens = Math.min(10_000_000, Math.round(tokens))
    delete setup.maxChars
    delete setup.limits
  }
}

function describeSetup(setup: WebChatSetup): string[] {
  const size = webChatSize(setup)
  return [
    `Page: ${setup.pageUrl}`,
    `Backend: ${setup.request.method} ${backendOf(setup)}`,
    `Model: ${setup.modelOverride ?? setup.model ?? 'the one it was captured with'}${followsPage(setup) ? ' (follows the one selected on the page)' : ''}; ${describePlace(setup.modelPlace, setup)}`,
    `Models a chat may pick: ${webChatModels(setup).join(', ') || 'none known'}`,
    `Context limit: ${size.from === 'guess' ? 'not known' : `${String(size.tokens)} tokens (${size.from})`}`,
    `Answer read from: ${setup.response.kind}${setup.response.path !== undefined ? ` ${setup.response.path.join('.')}` : ''}${setup.response.mode !== undefined ? ` (${setup.response.mode})` : ''}`,
  ]
}

export function createStudyWebChatTool(deps: WebChatSetupDeps): Tool<z.infer<typeof studySchema>> {
  return {
    name: 'study_web_chat',
    group: 'mcp',
    description:
      "Look at the organisation's web chat page to find out how it works: which models it offers and how its request names one, what the page loaded, and how it is set up here. Sends the web chat nothing. Use it when the web chat's models are not listed, its model cannot be changed, or its answers are read wrongly; then fix it with setup_web_chat.",
    parametersSchema: studySchema,
    async preview(params): Promise<ToolPreview> {
      const setup = await deps.setup()
      if (setup === undefined) return { kind: 'text', text: NOT_SET_UP }
      return {
        kind: 'text',
        text:
          params.reply !== undefined
            ? `Reads reply ${String(params.reply)} that the web chat page in your Chrome already loaded from ${new URL(setup.pageUrl).origin} or its approved backend. The chat's model sees its text, without any sign-in. Nothing is sent to the web chat.`
            : `Looks at ${setup.pageUrl} in your Chrome: the replies the page loaded from its own site and the approved backend, and its model picker, which is opened and closed. The page may be opened again. Nothing is sent to the web chat.`,
      }
    },
    async execute(params): Promise<ToolResult> {
      const setup = await deps.setup()
      if (setup === undefined) return { content: NOT_SET_UP, isError: true }
      const problem = await deps.problem()
      const chrome = deps.chrome()
      if (problem !== undefined || chrome === undefined) return { content: problem ?? 'Its Chrome is not connected here.', isError: true }
      try {
        if (params.reply !== undefined) return { content: deps.redact((await readStudiedReply(chrome, setup, params.reply)).slice(0, 10_000)) || 'That reply is empty.' }
        const study = await studyWebChat(chrome, setup, params.picker !== undefined ? { picker: params.picker } : {})
        return { content: deps.redact(describeStudy(setup, study)) }
      } catch (error) {
        return { content: `The web chat page could not be studied: ${error instanceof Error ? error.message : String(error)}`, isError: true }
      }
    },
  }
}

function describeStudy(setup: WebChatSetup, study: WebChatStudy): string {
  const lists = study.lists.slice(0, 5).map(
    ({ from, models }) =>
      `From ${from}:\n${models
        .slice(0, 60)
        .map((model) => `- ${Object.entries(model.fields).map(([field, value]) => `${field}: ${value}`).join(' | ')}${model.tokens !== undefined ? ` | ${String(model.tokens)} tokens` : ''}`)
        .join('\n')}`,
  )
  return [
    '## As it is set up now',
    ...describeSetup(setup),
    `Its request body (the question goes where the marker is):\n${setup.request.body.slice(0, 6000)}`,
    '## Lists of models the page loaded',
    ...(lists.length > 0 ? lists : ['none recognised']),
    "## Model pickers on the page",
    ...(study.pickers.length > 0 ? study.pickers.map((picker) => `- "${picker.label}": ${picker.options.length > 0 ? picker.options.join(' | ') : 'opened nothing that could be read'}`) : ['none recognised (say which control with picker)']),
    '## What the page loaded from its own site and backend',
    ...(study.requests.length > 0 ? study.requests.slice(-60).map((request) => `- ${String(request.id)}: ${request.method} ${request.url.slice(0, 300)} [${request.status}]`) : ['nothing on record']),
    ...(study.problems.length > 0 ? ['## Could not be looked at', ...study.problems] : []),
    '## What this says',
    findingOf(setup, study).said,
    'Read one of the replies above with reply. Change the setup with setup_web_chat.',
  ].join('\n')
}

export function createSetupWebChatTool(deps: WebChatSetupDeps): Tool<SetupParams> {
  return {
    name: 'setup_web_chat',
    group: 'edit',
    description:
      "Fix how the organisation's web chat is set up: the models a chat may pick, the one in use, where the model is named, its context limit, and where its answer is read. Study it first with study_web_chat; use only names seen there or given by the user or the documentation. One short question then checks it, and the change is undone if that fails. The page and backend site cannot be changed.",
    parametersSchema: setupSchema,
    async preview(params): Promise<ToolPreview> {
      const before = await deps.setup()
      if (before === undefined) return { kind: 'text', text: NOT_SET_UP }
      const changed = changedSetup(before, params)
      if ('problem' in changed) return { kind: 'text', text: `Nothing will change. ${changed.problem}` }
      const now = describeSetup(before)
      const next = describeSetup(changed.setup)
      return {
        kind: 'text',
        text:
          `The web chat's setup, for every chat on this computer:\n\n${next.map((line, index) => (line === now[index] ? `  ${line}` : `- ${now[index] ?? ''}\n+ ${line}`)).join('\n')}` +
          (params.test === false ? '' : `\n\nThen one question is sent to it to check: "${TEST_QUESTION}". If no answer comes, the setup is put back as it was.`),
      }
    },
    async execute(params, context): Promise<ToolResult> {
      const before = await deps.setup()
      if (before === undefined) return { content: NOT_SET_UP, isError: true }
      const changed = changedSetup(before, params)
      if ('problem' in changed) return { content: `Nothing was changed. ${changed.problem}`, isError: true }
      await deps.save(changed.setup)
      const saved = describeSetup(changed.setup).slice(2).join('\n')
      if (params.test === false) return { content: `Saved, not checked.\n${saved}` }
      const problem = await deps.problem()
      if (problem !== undefined) return { content: `Saved, but it could not be checked: ${problem}\n${saved}` }
      try {
        const answer = await deps.test(setupFor(changed.setup).modelOverride, context.signal)
        return { content: `Saved, and it answers: "${answer.text.slice(0, 400)}"${answer.note !== undefined ? `\n${answer.note}` : ''}\nWhat a model says about its own name is not proof; the note above, if any, says whether the choice went through.\n${saved}` }
      } catch (error) {
        await deps.save(before)
        return { content: `It did not answer with this setup, so it was put back as it was: ${error instanceof Error ? error.message : String(error)}`, isError: true }
      }
    },
  }
}

export const TEST_QUESTION = 'Which model are you? Reply with its name only.'
