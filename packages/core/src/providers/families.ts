/**
 * Which model family an id names, and its version - for prompt guidance (`agent/modelGuidance.ts`), the thinking switch
 * and slider (`thinking.ts`, `thinkingControl.ts`) and interleaved reasoning (`openai.ts`). One reading of a model id,
 * so the three cannot disagree.
 *
 * **Loose on purpose** (asked for: "it should not match model name with exact name, it should do some fuzzy kind of
 * matching"). Case and separators do not matter, and the family's name may sit anywhere in the id at a word boundary:
 * a publisher or gateway prefix (`zai-org/GLM-5.3`, `office-qwen3`, `local:glm-latest`), an Ollama tag (`qwen3:32b`)
 * and spellings like `GLM_5_3`, `glm-5-3` or `GLM5p3` are all read. When two families appear the first wins, so a
 * distilled model is its own family (`DeepSeek-R1-Distill-Qwen-32B` is DeepSeek). A size (`-32b`, `-4b`) is never read
 * as a minor version. An id with no family name in it at all - a bare gateway alias - is recognised by nothing.
 */
export type ModelFamilyId = 'gemini' | 'glm' | 'qwen' | 'kimi' | 'gemma' | 'claude' | 'openai' | 'deepseek'

export interface ModelIdentity {
  family?: ModelFamilyId
  /** The id from the family's name on, lower case (`qwen3:32b`, `glm-latest`, `kimi-k2.5`): for variant words. */
  name: string
  /** 5.3 for `glm-5.3`, `GLM_5_3` or `GLM5p3`; 2.5 for `kimi-k2.5`; undefined for `glm-latest`. */
  version?: number
}

const FAMILY_TOKENS: [RegExp, ModelFamilyId][] = [
  [/(?:^|[^a-z])(gemini)/, 'gemini'],
  [/(?:^|[^a-z])((?:chat)?glm)/, 'glm'],
  [/(?:^|[^a-z])(qwq|qwen)/, 'qwen'],
  // "moonshotai/" is the publisher, not a model: its Kimi is found after it.
  [/(?:^|[^a-z])(kimi|moonshot(?!ai))/, 'kimi'],
  [/(?:^|[^a-z])(gemma)/, 'gemma'],
  [/(?:^|[^a-z])(claude)/, 'claude'],
  [/(?:^|[^a-z])(deepseek)/, 'deepseek'],
  [/(?:^|[^a-z])(gpt-?5|gpt-?oss|o[134](?=$|[^a-z0-9]))/, 'openai'],
]

/** Major and minor after the family's name; a size (`-32b`, `qwq-32b`) is never read as either. */
const VERSION = /^[a-z]+[-_ .]?(?:k|v)?(\d{1,2})(?!\d|[bkm](?![a-z]))(?:(?:[._-]|p)(\d{1,2})(?!\d|[bkm](?![a-z])))?/

export function modelIdentity(model: string): ModelIdentity {
  const id = model.trim().toLowerCase()
  let best: { at: number; family: ModelFamilyId } | undefined
  for (const [pattern, family] of FAMILY_TOKENS) {
    const match = pattern.exec(id)
    if (match === null) continue
    const at = match.index + match[0].length - (match[1]?.length ?? 0)
    if (best === undefined || at < best.at) best = { at, family }
  }
  if (best === undefined) return { name: id.split(/[/:]/).pop() ?? id }
  const name = id.slice(best.at)
  const found = VERSION.exec(name)
  const version = found === null ? undefined : Number.parseFloat(`${found[1] ?? '0'}.${found[2] ?? '0'}`)
  return { family: best.family, name, ...(version !== undefined && Number.isFinite(version) ? { version } : {}) }
}

/** The open families self-hosted at the office, with their own chat templates and tool-call markup. */
export type OpenModelFamily = 'GLM' | 'Kimi' | 'Qwen' | 'Gemma'

const OPEN: Partial<Record<ModelFamilyId, OpenModelFamily>> = { glm: 'GLM', kimi: 'Kimi', qwen: 'Qwen', gemma: 'Gemma' }

/** GLM, Kimi, Qwen or Gemma from a model id, read loosely (`modelIdentity`). */
export function openModelFamily(model: string): OpenModelFamily | undefined {
  const family = modelIdentity(model).family
  return family === undefined ? undefined : OPEN[family]
}
