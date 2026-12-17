import { z } from 'zod'
import type { Tool, ToolPreview, ToolResult } from './types.js'
import { DECISION_PLACEHOLDERS, decisionFormatProblem, type DecisionFormat } from '../decision/decide.js'
import { RERANK_PLACEHOLDERS, rerankFormatProblem, type RerankFormat } from '../rerank/rerank.js'

/**
 * Setting up the decision model and the reranker with the assistant, from a team's own documentation (asked for: a
 * decision model answered HTTP 422 because its gateway wanted a payload of its own, and the user had internal pages
 * saying what it is). Two tools each:
 *
 * - `test_decision_model_format` / `test_reranker_format` (read group): send a few sample questions with a proposed
 *   payload - or the current setup - and show exactly what the server answered. Nothing is saved, so the assistant can
 *   try, read the server's complaint, and try again without asking each time. They reach only the profile's own base URL.
 * - `setup_decision_model` / `setup_reranker` (edit, always asks, never in a schedule): choose the profile and model,
 *   and save a payload - only one that the same live test has just answered, re-run at save time. The approval shows
 *   the setting before and after and the test's results (invariant 8: the server, not the documentation, is the proof).
 *
 * A payload is JSON with placeholders (providers/requestFormat.ts); bodies arrive as JSON text because several models
 * send a nested object as text anyway.
 */

export interface DecisionTestLine {
  question: string
  expected: string
  ok: boolean
  /** Probabilities read, when it answered. */
  probabilities?: Record<string, number> | undefined
  error?: string | undefined
  raw: string
}

export interface RerankTestOutcome {
  ok: boolean
  /** The texts in the order the reranker put them, with scores. */
  order: { text: string; score: number; expectedFirst: boolean }[]
  where?: string | undefined
  error?: string | undefined
}

export interface ModelSetupDeps {
  /** Profiles that can be used (OpenAI-compatible), by id and label. */
  profiles: () => Promise<{ id: string; label: string; baseUrl: string; model: string }[]>
  decision: {
    current: () => Promise<{ profileId?: string | undefined; model?: string | undefined; endpoint?: string | undefined; format?: (DecisionFormat & { source?: string | undefined }) | undefined }>
    /** The sample questions, asked of `profileId` (else the chosen one) with `format` (undefined = as set up now). */
    test: (choice: { profileId?: string | undefined; model?: string | undefined; format?: DecisionFormat | undefined }) => Promise<DecisionTestLine[]>
    save: (choice: { profileId: string; model?: string | undefined; format?: (DecisionFormat & { source?: string | undefined }) | undefined; clearFormat: boolean }) => Promise<void>
  }
  reranker: {
    current: () => Promise<{ profileId?: string | undefined; model?: string | undefined; endpoint?: string | undefined; format?: (RerankFormat & { source?: string | undefined }) | undefined }>
    test: (choice: { profileId?: string | undefined; model?: string | undefined; format?: RerankFormat | undefined }) => Promise<RerankTestOutcome>
    save: (choice: { profileId: string; model?: string | undefined; format?: (RerankFormat & { source?: string | undefined }) | undefined; clearFormat: boolean }) => Promise<void>
  }
}

const bodyText = z.string().max(20_000)
const common = {
  profile: z.string().max(200).optional().describe('The provider profile to use, by its label or id (Settings → Providers). Omit to keep the one chosen now.'),
  model: z.string().max(200).optional().describe("A model on that profile's server, when not the profile's own model."),
  path: z
    .string()
    .max(200)
    .optional()
    .describe('Where to send it: a path added to the profile\'s base URL, such as /v1/systemone, or "" for the base URL itself. Give it with body.'),
  body: bodyText.optional().describe('The request body as JSON text, with {{placeholders}} (listed in the tool description). Omit to use the current setup.'),
  source: z.string().max(300).optional().describe('Where the format came from (a page title or URL, a file), kept with the setting.'),
}

const decisionSchema = z.object({
  ...common,
  yesnoBody: bodyText.optional().describe('A different JSON body for yes/no questions, if the server wants one; otherwise body is used.'),
  scoreBody: bodyText.optional().describe('A different JSON body for score questions, if the server wants one; otherwise body is used.'),
  probabilities: z
    .string()
    .max(200)
    .optional()
    .describe('Dotted path in the answer to the probabilities: an object keyed by option key (or yes/no, true/false, level number), or a list in option order. Example: answers.q.probabilities'),
  yes: z.string().max(200).optional().describe('Dotted path to the probability of "yes" for yes/no questions, when the server gives one number. Example: answers.q.noul'),
  key: z
    .string()
    .max(100)
    .optional()
    .describe('When probabilities is a list of objects: the field in each naming its option or level, e.g. value or label. Default: the first of key, value, label, option, name, choice, level, id.'),
  probability: z.string().max(100).optional().describe('When probabilities is a list of objects: the field in each holding its probability. Default: probability, prob, p, score or confidence.'),
})
type DecisionParams = z.infer<typeof decisionSchema>
const decisionSetupSchema = decisionSchema.extend({
  clearFormat: z.boolean().optional().describe('true: forget a saved payload and go back to automatic (D3\'s /v1/systemone, then chat completions).'),
})
type DecisionSetupParams = z.infer<typeof decisionSetupSchema>

const rerankSchema = z.object({
  ...common,
  scores: z.string().max(200).optional().describe('Dotted path to a list of scores in the order of the texts. Example: scores'),
  results: z.string().max(200).optional().describe('Dotted path to a list of {index, score} objects. Example: results'),
  index: z.string().max(100).optional().describe('In each result, the field holding the text\'s position (default "index").'),
  score: z.string().max(100).optional().describe('In each result, the field holding its score (default "score"; relevance_score is also read).'),
})
type RerankParams = z.infer<typeof rerankSchema>
const rerankSetupSchema = rerankSchema.extend({
  clearFormat: z.boolean().optional().describe('true: forget a saved payload and go back to trying the usual reranker APIs.'),
})
type RerankSetupParams = z.infer<typeof rerankSetupSchema>

function parseBody(text: string | undefined, what: string): Record<string, unknown> | undefined {
  if (text === undefined || text.trim() === '') return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error(`${what} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${what} must be a JSON object.`)
  return parsed as Record<string, unknown>
}

async function profileIdFor(deps: ModelSetupDeps, wanted: string | undefined, current: string | undefined): Promise<string | undefined> {
  if (wanted === undefined || wanted.trim() === '') return current
  const profiles = await deps.profiles()
  const key = wanted.trim().toLowerCase()
  const found = profiles.find((p) => p.id.toLowerCase() === key) ?? profiles.find((p) => p.label.toLowerCase() === key)
  if (found === undefined) throw new Error(`No OpenAI-compatible provider profile is called "${wanted}". There are: ${profiles.map((p) => p.label).join(', ') || 'none'}.`)
  return found.id
}

/** The decision format the parameters describe, or undefined when they give none (the current setup is used). */
function decisionFormatFrom(params: DecisionParams): DecisionFormat | undefined {
  const body = parseBody(params.body, 'body')
  if (body === undefined) {
    if (params.yesnoBody !== undefined || params.scoreBody !== undefined || params.probabilities !== undefined || params.yes !== undefined || params.key !== undefined || params.probability !== undefined) throw new Error('Give body as well: the payload is described as a whole.')
    return undefined
  }
  const yesnoBody = parseBody(params.yesnoBody, 'yesnoBody')
  const scoreBody = parseBody(params.scoreBody, 'scoreBody')
  const format: DecisionFormat = {
    path: params.path ?? '',
    body,
    ...(yesnoBody !== undefined ? { yesnoBody } : {}),
    ...(scoreBody !== undefined ? { scoreBody } : {}),
    response: {
      ...(params.probabilities !== undefined ? { probabilities: params.probabilities } : {}),
      ...(params.yes !== undefined ? { yes: params.yes } : {}),
      ...(params.key !== undefined ? { key: params.key } : {}),
      ...(params.probability !== undefined ? { probability: params.probability } : {}),
    },
  }
  const problem = decisionFormatProblem(format)
  if (problem !== undefined) throw new Error(problem)
  return format
}

function rerankFormatFrom(params: RerankParams): RerankFormat | undefined {
  const body = parseBody(params.body, 'body')
  if (body === undefined) {
    if (params.scores !== undefined || params.results !== undefined) throw new Error('Give body as well: the payload is described as a whole.')
    return undefined
  }
  const format: RerankFormat = {
    path: params.path ?? '',
    body,
    response: {
      ...(params.scores !== undefined ? { scores: params.scores } : {}),
      ...(params.results !== undefined ? { results: params.results } : {}),
      ...(params.index !== undefined ? { index: params.index } : {}),
      ...(params.score !== undefined ? { score: params.score } : {}),
    },
  }
  const problem = rerankFormatProblem(format)
  if (problem !== undefined) throw new Error(problem)
  return format
}

function describeDecisionTest(lines: readonly DecisionTestLine[]): string {
  return lines
    .map((line) => {
      const head = `${line.ok ? 'ANSWERED' : 'FAILED'} - ${line.question} (expected ${line.expected})`
      if (!line.ok) return `${head}\n  ${line.error ?? 'no answer'}${line.raw !== '' ? `\n  server's reply: ${line.raw.slice(0, 600)}` : ''}`
      const probs = Object.entries(line.probabilities ?? {})
        .sort((a, b) => b[1] - a[1])
        .map(([k, p]) => `${k} ${p.toFixed(2)}`)
        .join(', ')
      return `${head}\n  probabilities: ${probs}`
    })
    .join('\n')
}

function describeRerankTest(outcome: RerankTestOutcome): string {
  if (!outcome.ok) return `FAILED - ${outcome.error ?? 'no scores'}`
  const first = outcome.order[0]
  return [
    `ANSWERED${outcome.where !== undefined ? ` at ${outcome.where}` : ''}${first?.expectedFirst === true ? ' - the right text first' : ' - but the expected text was NOT first'}:`,
    ...outcome.order.map((o) => `  ${o.score.toFixed(3)}  ${o.text.slice(0, 80)}`),
  ].join('\n')
}

/** How a body shapes the items of a list: the server's own item shape, written by the assistant as data. */
const SHAPING =
  'The shape is yours to write: follow the documentation exactly, including the shape of each item in a list. ' +
  '{"$each": "<list>", "as": <one item>} makes a list, one item per entry; {"$object": "<list>", "key": "{{key}}", "value": <one entry>} makes an object keyed per entry. ' +
  "Inside, the entry's own fields are placeholders, with {{item}} (the entry) and {{index}}. " +
  'Example: "choices": {"$each": "choices", "as": {"value": "{{key}}", "description": "{{description}}"}}, "levels": {"$each": "score_levels", "as": {"label": "{{label}}", "description": "{{description}}"}}. ' +
  'If the answer is a list of objects, say which field names the option (key) and which holds the probability (probability), unless they are the usual names. '

const DECISION_ABOUT =
  `Placeholders a body may use: ${Object.entries(DECISION_PLACEHOLDERS)
    .map(([k, v]) => `{{${k}}} (${v})`)
    .join('; ')}. A string that is exactly "{{name}}" becomes the value whatever its type; inside a longer string it becomes text. ` +
  SHAPING +
  'D3 (vllm-sr) documents: POST /v1/systemone with {"model": "{{model}}", "state": "{{state}}", "questions": {"q": {"type": "{{type}}", "instructions": "{{question}}", "criteria": "{{criteria}}"}}}, ' +
  'answered with answers.q.probabilities (choice and score) and answers.q.noul (probability of yes).'

const RERANK_ABOUT = `Placeholders a body may use: ${Object.entries(RERANK_PLACEHOLDERS)
  .map(([k, v]) => `{{${k}}} (${v})`)
  .join('; ')}. ${SHAPING}Common shapes: {"model": "{{model}}", "query": "{{query}}", "documents": "{{documents}}", "top_n": "{{count}}"} answered with results [{index, relevance_score}]; ` +
  'TEI {"query": "{{query}}", "texts": "{{documents}}"} answered with a list of {index, score}.'

export function createModelSetupTools(deps: ModelSetupDeps): Tool[] {
  const testDecision: Tool<DecisionParams> = {
    name: 'test_decision_model_format',
    group: 'read',
    description:
      "Try a request format on the decision model (Settings → Agents → Decision model) and see exactly what its server answers, without saving anything. Use it when the decision model's Test fails (an HTTP 400/422, or no probabilities), working from the deployment's documentation - ask the user for it, or read it with read_file or confluence_read_page. Omit body to test the current setup. Iterate with the server's replies, then save with setup_decision_model. " +
      DECISION_ABOUT,
    parametersSchema: decisionSchema,
    preview(params): Promise<ToolPreview> {
      return Promise.resolve({ kind: 'text', text: `Send three sample questions to the decision model${params.body !== undefined ? ` with this payload:\n${params.body}` : ' as it is set up now'}. Nothing is saved.` })
    },
    async execute(params): Promise<ToolResult> {
      try {
        const current = await deps.decision.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        if (profileId === undefined) return { content: 'No decision model profile is chosen. Name one with profile.', isError: true }
        const format = decisionFormatFrom(params)
        const lines = await deps.decision.test({ profileId, model: params.model ?? current.model, format })
        const ok = lines.every((line) => line.ok)
        return { content: `${describeDecisionTest(lines)}\n\n${ok ? 'Every question was answered: save it with setup_decision_model.' : 'Not every question was answered. Read the server\'s reply above and adjust the payload or paths.'}`, isError: !ok }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  const setupDecision: Tool<DecisionSetupParams> = {
    name: 'setup_decision_model',
    group: 'edit',
    description:
      'Set up the decision model: choose its provider profile and model, and save a request format of its deployment\'s own - only after test_decision_model_format answered every question with it. The same test runs again before saving, and nothing is saved if it fails. clearFormat goes back to automatic. ' +
      DECISION_ABOUT,
    parametersSchema: decisionSetupSchema,
    async preview(params): Promise<ToolPreview> {
      try {
        const current = await deps.decision.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        const format = params.clearFormat === true ? undefined : decisionFormatFrom(params)
        const before = current.format !== undefined ? JSON.stringify({ path: current.format.path, body: current.format.body, response: current.format.response }, null, 2) : 'automatic'
        const after = params.clearFormat === true ? 'automatic' : format !== undefined ? JSON.stringify(format, null, 2) : before
        const lines = profileId === undefined ? [] : await deps.decision.test({ profileId, model: params.model ?? current.model, format: params.clearFormat === true ? undefined : (format ?? current.format) })
        return {
          kind: 'text',
          text: [
            `Decision model: profile ${profileId ?? '(none)'}${(params.model ?? current.model) !== undefined ? `, model ${params.model ?? current.model ?? ''}` : ''}`,
            `Request format before:\n${before}`,
            `Request format after:\n${after}`,
            params.source !== undefined ? `From: ${params.source}` : '',
            'Live test with that setup:',
            lines.length > 0 ? describeDecisionTest(lines) : '(no profile to test)',
            lines.length > 0 && lines.every((l) => l.ok) ? 'It will be saved.' : 'It will NOT be saved: the test does not pass.',
          ]
            .filter((line) => line !== '')
            .join('\n\n'),
        }
      } catch (error) {
        return { kind: 'text', text: `This will be refused: ${error instanceof Error ? error.message : String(error)}` }
      }
    },
    async execute(params): Promise<ToolResult> {
      try {
        const current = await deps.decision.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        if (profileId === undefined) return { content: 'Name the provider profile for the decision model with profile.', isError: true }
        const format = params.clearFormat === true ? undefined : decisionFormatFrom(params)
        const model = params.model ?? current.model
        const lines = await deps.decision.test({ profileId, model, format: params.clearFormat === true ? undefined : (format ?? current.format) })
        if (!lines.every((line) => line.ok)) return { content: `Not saved - the live test failed:\n${describeDecisionTest(lines)}`, isError: true }
        await deps.decision.save({
          profileId,
          model,
          format: format !== undefined ? { ...format, ...(params.source !== undefined ? { source: params.source } : {}) } : undefined,
          clearFormat: params.clearFormat === true,
        })
        return { content: `Saved. The decision model answered every test question:\n${describeDecisionTest(lines)}` }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  const testRerank: Tool<RerankParams> = {
    name: 'test_reranker_format',
    group: 'read',
    description:
      "Try a request format on the reranker (Settings → Search → Reranker) and see what its server answers, without saving. Use it when Test reranker fails, working from the deployment's documentation (ask the user for it, or read it). Omit body to test the current setup. Then save with setup_reranker. " +
      RERANK_ABOUT,
    parametersSchema: rerankSchema,
    preview(params): Promise<ToolPreview> {
      return Promise.resolve({ kind: 'text', text: `Ask the reranker to score four sample texts${params.body !== undefined ? ` with this payload:\n${params.body}` : ' as it is set up now'}. Nothing is saved.` })
    },
    async execute(params): Promise<ToolResult> {
      try {
        const current = await deps.reranker.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        if (profileId === undefined) return { content: 'No reranker profile is chosen. Name one with profile.', isError: true }
        const outcome = await deps.reranker.test({ profileId, model: params.model ?? current.model, format: rerankFormatFrom(params) })
        return { content: `${describeRerankTest(outcome)}${outcome.ok ? '\n\nSave it with setup_reranker.' : ''}`, isError: !outcome.ok }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  const setupRerank: Tool<RerankSetupParams> = {
    name: 'setup_reranker',
    group: 'edit',
    description:
      "Set up the reranker: choose its provider profile and model, and save a request format of its deployment's own - only after test_reranker_format scored the texts with it. The test runs again before saving. clearFormat goes back to trying the usual reranker APIs. " +
      RERANK_ABOUT,
    parametersSchema: rerankSetupSchema,
    async preview(params): Promise<ToolPreview> {
      try {
        const current = await deps.reranker.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        const format = params.clearFormat === true ? undefined : rerankFormatFrom(params)
        const before = current.format !== undefined ? JSON.stringify({ path: current.format.path, body: current.format.body, response: current.format.response }, null, 2) : 'automatic'
        const after = params.clearFormat === true ? 'automatic' : format !== undefined ? JSON.stringify(format, null, 2) : before
        const outcome = profileId === undefined ? undefined : await deps.reranker.test({ profileId, model: params.model ?? current.model, format: params.clearFormat === true ? undefined : (format ?? current.format) })
        return {
          kind: 'text',
          text: [
            `Reranker: profile ${profileId ?? '(none)'}${(params.model ?? current.model) !== undefined ? `, model ${params.model ?? current.model ?? ''}` : ''}`,
            `Request format before:\n${before}`,
            `Request format after:\n${after}`,
            params.source !== undefined ? `From: ${params.source}` : '',
            'Live test with that setup:',
            outcome !== undefined ? describeRerankTest(outcome) : '(no profile to test)',
            outcome?.ok === true ? 'It will be saved.' : 'It will NOT be saved: the test does not pass.',
          ]
            .filter((line) => line !== '')
            .join('\n\n'),
        }
      } catch (error) {
        return { kind: 'text', text: `This will be refused: ${error instanceof Error ? error.message : String(error)}` }
      }
    },
    async execute(params): Promise<ToolResult> {
      try {
        const current = await deps.reranker.current()
        const profileId = await profileIdFor(deps, params.profile, current.profileId)
        if (profileId === undefined) return { content: 'Name the provider profile for the reranker with profile.', isError: true }
        const format = params.clearFormat === true ? undefined : rerankFormatFrom(params)
        const model = params.model ?? current.model
        const outcome = await deps.reranker.test({ profileId, model, format: params.clearFormat === true ? undefined : (format ?? current.format) })
        if (!outcome.ok) return { content: `Not saved - the live test failed:\n${describeRerankTest(outcome)}`, isError: true }
        await deps.reranker.save({
          profileId,
          model,
          format: format !== undefined ? { ...format, ...(params.source !== undefined ? { source: params.source } : {}) } : undefined,
          clearFormat: params.clearFormat === true,
        })
        return { content: `Saved.\n${describeRerankTest(outcome)}` }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }

  return [testDecision as Tool, setupDecision as Tool, testRerank as Tool, setupRerank as Tool]
}
