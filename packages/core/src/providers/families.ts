/**
 * The open model families self-hosted at the office (GLM, Kimi, Qwen), recognised by how the model's name **starts**,
 * ignoring case: `glm…`, `kim…`, `qwen…`. Asked for in those words, so a new version (GLM 6, Qwen 4, a "-fp8" build)
 * is recognised without anybody listing it. The name is the part after the last `/` or `:`, so a gateway's or
 * publisher's prefix (`zai-org/GLM-5.3`, `moonshotai/Kimi-K2.5`, `local:qwen3.8`) does not hide it.
 *
 * Used for their prompt guidance (`agent/modelGuidance.ts`), their thinking switch (`thinking.ts`) and interleaved
 * reasoning (`openai.ts`). A gateway alias that hides the name entirely is not recognised, and gets what every model gets.
 */
export type OpenModelFamily = 'GLM' | 'Kimi' | 'Qwen'

const PREFIXES: [string, OpenModelFamily][] = [
  ['glm', 'GLM'],
  ['kim', 'Kimi'],
  ['qwen', 'Qwen'],
]

/** GLM, Kimi or Qwen from a model id, by how its name starts, case-insensitive. */
export function openModelFamily(model: string): OpenModelFamily | undefined {
  const name = (model.trim().split(/[/:]/).pop() ?? '').toLowerCase()
  return PREFIXES.find(([prefix]) => name.startsWith(prefix))?.[1]
}
