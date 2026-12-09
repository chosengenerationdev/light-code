import { modelIdentity, type ModelIdentity } from './families.js'
import type { ThinkingLevel } from './thinking.js'
import type { WireFormat } from './types.js'

/**
 * Which thinking levels a model can be given - the steps of the Thinking slider beside the model picker, bottom to top.
 *
 * Asked for twice: first "automatically not show this for the models which don't support thinking", then "the
 * vertical slider should show more options to increase the effort ... according to how the model name starts with",
 * and "for unknown models you can still keep on or off". So the steps are each family's own, from its documentation
 * (checked December 2026), recognised by how the model's name starts (the part after the last `/` or `:`):
 *
 * - **gemini**: 2.5 takes a thinking budget, and only Flash can switch it off (Off/Low/Medium/High; Pro Low/Medium/
 *   High). Gemini 3 and later always think, at named levels that differ by model: 3 Pro Low/High; 3.1 Pro Low/Medium/
 *   High; Flash and Flash-Lite Minimal/Low/Medium/High (3.8 Flash without Minimal); Gemini 4 Low/Medium/High, and Extra
 *   high on Neon and Hydrogen.
 * - **glm**: 4.5 to 5.1 switch thinking on or off. 5.2 adds reasoning_effort - Off, High, Max (Z.ai maps low and medium
 *   to high). 5.3 and later always think, at Low, High or Max.
 * - **qwen**: Qwen 3, 3.5 and 3.6 switch it on or off, and a thinking budget makes Low and Medium (vLLM's
 *   thinking_token_budget). The Thinking builds of 2507 and QwQ always think: Low, Medium, High. Instruct-2507 and the
 *   Coder builds never do.
 * - **kimi**: K2, K2.5 and K2.6 switch thinking on or off (chat_template_kwargs). K3 and later always think, with
 *   reasoning_effort Low, High or Max (Moonshot's docs). K2-Thinking always thinks, with nothing to adjust.
 * - A GLM or Kimi with no version in its name (`glm-latest`, a gateway alias): every step either generation takes -
 *   Off, Low, High, Max - since "latest" may be either; a server that refuses a field it does not know is asked again
 *   without it (`openai.ts`).
 * - Claude, OpenAI's reasoning models and gpt-oss: Off/Low/Medium/High as before. Gemma 4: on or off.
 * - Anything else: On or Off, as asked. Nothing is sent unless the user moves the slider ("Model default").
 *
 * Names are read loosely (`modelIdentity`): case, separators, prefixes and tags do not matter, so `GLM_5_3`,
 * `office-glm-latest` and `qwen3:32b` are recognised.
 *
 * The profile's per-model correction (Settings → Providers, "Thinking can be adjusted") still wins: none hides the
 * slider, onoff gives On/Off, levels gives the family's levels (Off/Low/Medium/High for a family with none).
 */
export type ThinkingControl = 'levels' | 'onoff' | 'none'

/** Every level there is, weakest first. */
export const THINKING_ORDER: readonly ThinkingLevel[] = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

const ON_OFF: ThinkingLevel[] = ['off', 'high']
const CLASSIC: ThinkingLevel[] = ['off', 'low', 'medium', 'high']

/** The model's own name, lower case, from its family's name on (`zai-org/GLM-5.3` → `glm-5.3`). */
export function modelName(model: string): string {
  return modelIdentity(model).name
}

function geminiSteps(who: ModelIdentity): ThinkingLevel[] {
  const { name, version: v } = who
  const pro = /pro/.test(name)
  const flash = /flash/.test(name)
  if (v === undefined) {
    // An alias with no version ("gemini-pro-latest", a gateway's "gemini"): a current model, which always thinks.
    if (/vision|ultra/.test(name)) return []
    return flash ? ['minimal', 'low', 'medium', 'high'] : ['low', 'medium', 'high']
  }
  if (v < 2.5) return []
  if (v < 3) return pro ? ['low', 'medium', 'high'] : ['off', 'low', 'medium', 'high']
  if (v < 4) {
    if (pro) return v === 3 ? ['low', 'high'] : ['low', 'medium', 'high']
    if (flash) return v >= 3.8 ? ['low', 'medium', 'high'] : ['minimal', 'low', 'medium', 'high']
    return ['low', 'medium', 'high']
  }
  return /neon|hydrogen/.test(name) ? ['low', 'medium', 'high', 'xhigh'] : ['low', 'medium', 'high']
}

/** Every step a GLM or Kimi takes in either generation: for a name with no version, which may be either. */
const UNVERSIONED: ThinkingLevel[] = ['off', 'low', 'high', 'max']

function glmSteps(who: ModelIdentity): ThinkingLevel[] {
  const v = who.version
  if (v === undefined) return who.name.startsWith('chatglm') ? [] : UNVERSIONED
  if (v < 4.5) return []
  if (v < 5.2) return ON_OFF
  if (v < 5.3) return ['off', 'high', 'max']
  return ['low', 'high', 'max']
}

function kimiSteps(who: ModelIdentity): ThinkingLevel[] {
  if (/thinking/.test(who.name)) return []
  const v = who.version
  if (v === undefined) return who.name.startsWith('moonshot') ? [] : UNVERSIONED
  if (v >= 3) return ['low', 'high', 'max']
  if (v >= 2) return ON_OFF
  return []
}

/** A Qwen build that always thinks: the Thinking builds of 2507, and QwQ. */
export function qwenAlwaysThinks(name: string): boolean {
  return /^qwq/.test(name) || (/^qwen/.test(name) && /thinking/.test(name))
}

function qwenSteps(who: ModelIdentity): ThinkingLevel[] {
  const { name, version: v } = who
  if (qwenAlwaysThinks(name)) return ['low', 'medium', 'high']
  if (/coder/.test(name)) return []
  if (/instruct/.test(name) && /2507/.test(name)) return []
  if (v !== undefined && v < 3) return []
  return CLASSIC
}

/** The steps for a model by its name alone, before any correction. */
function naturalSteps(model: string): ThinkingLevel[] {
  const id = model.toLowerCase()
  const who = modelIdentity(model)
  switch (who.family) {
    case 'gemini':
      return geminiSteps(who)
    case 'glm':
      return glmSteps(who)
    case 'qwen':
      return qwenSteps(who)
    case 'kimi':
      return kimiSteps(who)
    case 'gemma':
      // Gemma 4 has a thinking mode (enable_thinking in its chat template); Gemma 1-3 do not.
      return who.version !== undefined && who.version < 4 ? [] : ON_OFF
    case 'deepseek':
      // R1 and the reasoner always think.
      return /r1|reasoner/.test(who.name) ? [] : ON_OFF
    case 'claude':
      // Extended thinking from 3.7 on (Sonnet/Opus/Haiku 4 and later).
      return /claude-3-(5|haiku|opus|sonnet)|claude-(instant|2)/.test(id) && !/3-7/.test(id) ? [] : CLASSIC
    case 'openai':
      return CLASSIC
    default:
      // Anything else: on or off (asked for), sent only once the user moves the slider.
      return ON_OFF
  }
}

/** The slider's steps for this model, weakest first; empty hides the slider. */
export function thinkingStepsFor(model: string, wireFormat: WireFormat, override?: ThinkingControl): ThinkingLevel[] {
  if (wireFormat === 'vscode-lm') return []
  if (override === 'none') return []
  if (override === 'onoff') return ON_OFF
  const natural = naturalSteps(model)
  if (override === 'levels') return natural.length > 0 && !sameSteps(natural, ON_OFF) ? natural : CLASSIC
  return natural
}

function sameSteps(a: readonly ThinkingLevel[], b: readonly ThinkingLevel[]): boolean {
  return a.length === b.length && a.every((step, i) => step === b[i])
}

/** The kind of control, for the per-model correction and older callers: none, a plain On/Off, or levels. */
export function thinkingControlFor(model: string, wireFormat: WireFormat, override?: ThinkingControl): ThinkingControl {
  const steps = thinkingStepsFor(model, wireFormat, override)
  return steps.length === 0 ? 'none' : sameSteps(steps, ON_OFF) ? 'onoff' : 'levels'
}

/**
 * A level as this model can take it: itself when it is one of the steps, else the nearest step - upward on a tie, so
 * a Medium set before a model offered only Low/High asks for more thinking rather than less. A level kept from another
 * model, or from before a model's steps were known, so never reaches a server as a value it refuses.
 */
export function clampThinking(level: ThinkingLevel, steps: readonly ThinkingLevel[]): ThinkingLevel {
  if (steps.length === 0 || steps.includes(level)) return level
  const at = THINKING_ORDER.indexOf(level)
  let best = steps[0] ?? level
  let distance = Infinity
  for (const step of steps) {
    const d = Math.abs(THINKING_ORDER.indexOf(step) - at)
    if (d < distance || (d === distance && THINKING_ORDER.indexOf(step) > THINKING_ORDER.indexOf(best))) {
      best = step
      distance = d
    }
  }
  return best
}

/** The levels the slider offers for a kind of control, bottom to top (older callers). */
export function thinkingSteps(control: ThinkingControl): ThinkingLevel[] {
  if (control === 'levels') return CLASSIC
  if (control === 'onoff') return ON_OFF
  return []
}
