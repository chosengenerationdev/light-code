import { openModelFamily } from './families.js'
import type { WireFormat } from './types.js'

/**
 * Whether a model's thinking can be adjusted, and how - for the Thinking slider beside the model picker (asked for:
 * "automatically not show this for the models which don't support thinking/reasoning level").
 *
 * - `levels`: a depth to choose - Off, Low, Medium, High (OpenAI's reasoning models, Claude's thinking budget,
 *   Gemini 2.5 and later).
 * - `onoff`: thinking on or off and nothing between (Qwen 3 and later, GLM 4.5 and later, Kimi K2.5).
 * - `none`: nothing to adjust - a model that never thinks, or one that always does (DeepSeek R1, QwQ, Kimi
 *   K2-thinking). The slider is hidden.
 *
 * By model family, not a list of versions, so a new release is recognised; an id nothing here knows is `none`, since
 * sending a thinking field a server does not expect can be refused. The profile's "Thinking control" correction
 * (Settings → Providers, per model) wins over all of it.
 */
export type ThinkingControl = 'levels' | 'onoff' | 'none'

export function thinkingControlFor(model: string, wireFormat: WireFormat, override?: ThinkingControl): ThinkingControl {
  if (override !== undefined) return override
  if (wireFormat === 'vscode-lm') return 'none'
  const id = model.toLowerCase()
  const name = id.split(/[/:]/).pop() ?? id

  // Models that always think: nothing to switch.
  if (/deepseek-(r1|reasoner)|(^|[^a-z])qwq|kimi-k2-thinking/.test(id)) return 'none'

  // Claude: extended thinking from 3.7 on (Sonnet/Opus/Haiku 4 and later).
  if (/claude/.test(id)) return /claude-3-(5|haiku|opus|sonnet)|claude-(instant|2)/.test(id) && !/3-7/.test(id) ? 'none' : 'levels'

  // Gemini: a thinking budget from 2.5 on.
  if (/gemini/.test(id)) return /gemini-(1\.|2\.0|pro-vision|exp-1)/.test(id) ? 'none' : 'levels'

  // OpenAI's reasoning models, and gpt-oss (reasoning_effort on vLLM too).
  if (/(^|[^a-z])(o1|o3|o4)(-|$)|gpt-5|gpt-oss/.test(id)) return 'levels'

  const family = openModelFamily(model)
  if (family === 'Qwen') {
    // Qwen 3 and later switch thinking on or off, except the coder and "instruct" builds, which do not think.
    if (/coder|instruct|vl-|qwen2|qwen-(max|plus|turbo|vl)/.test(name) && !/thinking/.test(name)) return 'none'
    return /qwen(3|4|5)/.test(name) ? 'onoff' : 'none'
  }
  if (family === 'GLM') return /glm-?(4\.[5-9]|[5-9])/.test(name) ? 'onoff' : 'none'
  if (family === 'Kimi') return /k2[.-]5|k[3-9]/.test(name) ? 'onoff' : 'none'

  return 'none'
}

/** The levels the slider offers, bottom to top. */
export function thinkingSteps(control: ThinkingControl): ('off' | 'low' | 'medium' | 'high')[] {
  if (control === 'levels') return ['off', 'low', 'medium', 'high']
  if (control === 'onoff') return ['off', 'high']
  return []
}
