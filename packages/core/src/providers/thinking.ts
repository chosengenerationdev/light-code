import { modelIdentity } from './families.js'
import { clampThinking, qwenAlwaysThinks, thinkingStepsFor } from './thinkingControl.js'
import type { WireFormat } from './types.js'

/**
 * How hard a model should think, expressed once and translated per wire format.
 *
 * ## Why it is not a single parameter
 *
 * Every vendor spells this differently, and none of them accept each other's spelling:
 * OpenAI takes `reasoning_effort`, Anthropic a `thinking` block with a token budget, Gemini a
 * `thinkingConfig`, and vLLM or SGLang serving Qwen3 take `chat_template_kwargs.enable_thinking`.
 * §11 names schema translation across providers as a silent-failure source; this is the same
 * hazard with a louder failure, because an unrecognised top-level field is usually a 400 rather
 * than something quietly ignored — on *every* request, not just hard ones.
 *
 * ## Why nothing is sent unless it was asked for
 *
 * `undefined` means send nothing at all, which is exactly what every request did before this
 * existed. That is the only setting that cannot break a gateway nobody has tested against, so it
 * stays the default, and turning it on is a deliberate act against a gateway the user knows.
 *
 * ## Why the OpenAI case asks rather than guesses
 *
 * The other three wire formats are unambiguous. "OpenAI-compatible" is not: the same endpoint
 * shape is served by OpenAI itself, by vLLM, by SGLang and by a dozen corporate gateways, and
 * `reasoning_effort` and `chat_template_kwargs` are not interchangeable. Guessing would mean a
 * setting that breaks every request against half the deployments it is offered on, so the profile
 * says which — and the UI explains the choice rather than hiding it behind a heuristic.
 */
/**
 * Weakest to strongest. `minimal`, `xhigh` and `max` exist because the families use them: Gemini 3 Flash's minimal,
 * Gemini 4's xhigh, GLM's max. Which a model takes is `thinkingStepsFor`'s (providers/thinkingControl.ts).
 */
export type ThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/**
 * Which parameter an OpenAI-compatible endpoint understands.
 *
 * `effort` is OpenAI's own and is what most gateways fronting reasoning models accept.
 * `qwen` is the chat-template switch vLLM and SGLang expose for Qwen3 and its relatives.
 */
export type ThinkingStyle = 'effort' | 'qwen'

export interface ThinkingSettings {
  level: ThinkingLevel
  /** Only consulted for the OpenAI wire format; the others are unambiguous. */
  style?: ThinkingStyle | undefined
}

/**
 * Token budgets for the two formats that take a number.
 *
 * Round numbers chosen to be obviously approximate rather than tuned — there is no measurement
 * behind them and pretending otherwise would invite somebody to treat them as calibrated. What
 * matters is the ordering and that `high` is generous enough to be worth choosing.
 */
const BUDGETS: Record<Exclude<ThinkingLevel, 'off'>, number> = {
  minimal: 1_024,
  low: 2_048,
  medium: 8_192,
  high: 24_576,
  xhigh: 32_768,
  max: 32_768,
}

/**
 * Qwen's thinking cap per level, sent as vLLM's `thinking_token_budget`. High has none: it is Qwen thinking as it does
 * by default, which is also what "On" meant before the levels - so a High saved then means the same now.
 */
const QWEN_BUDGETS: Partial<Record<ThinkingLevel, number>> = { minimal: 512, low: 2_048, medium: 8_192 }

/** Gemini 3 and later name their levels; 2.5 and earlier take a budget. */
function geminiNamesLevels(model: string | undefined): boolean {
  if (model === undefined) return false
  const who = modelIdentity(model)
  return who.family === 'gemini' && (who.version === undefined || who.version >= 3)
}

/**
 * Adds the right field to a request body, or nothing at all.
 *
 * Mutates the body it is given, matching how the adapters already assemble one, and returns
 * nothing so that no caller mistakes it for a pure translation it can apply twice.
 */
export function applyThinking(
  body: Record<string, unknown>,
  wireFormat: WireFormat,
  settings: ThinkingSettings | undefined,
  maxTokens?: number | undefined,
  /** The model id: for GLM and Kimi on the OpenAI wire format with no style chosen (see below). */
  model?: string,
): void {
  if (settings === undefined) return
  /*
   * A level this model cannot take becomes its nearest step: a level kept from before its steps were known, or set on
   * another model with the same profile, must not reach a server as a value it refuses (GLM 5.3 errors on "medium").
   */
  const level = model !== undefined ? clampThinking(settings.level, thinkingStepsFor(model, wireFormat)) : settings.level

  if (wireFormat === 'anthropic') {
    if (level === 'off') return
    /*
     * Anthropic requires the budget to be *less* than `max_tokens`, and rejects the request
     * otherwise. Clamped rather than trusted: the two settings are edited in different places and
     * nothing stops somebody setting a small max and a high level, which would otherwise be a 400
     * pointing at a field they had not touched.
     */
    const ceiling = maxTokens !== undefined ? Math.max(1_024, maxTokens - 1_024) : Infinity
    body.thinking = {
      type: 'enabled',
      budget_tokens: Math.min(BUDGETS[level], ceiling),
    }
    return
  }

  if (wireFormat === 'gemini') {
    if (geminiNamesLevels(model)) {
      // Gemini 3 and later always think, at a named level; there is no off to send.
      if (level === 'off') return
      body.thinkingConfig = { thinkingLevel: level === 'max' ? 'high' : level }
      return
    }
    // Gemini 2.5: a budget. Zero is how it is told not to think, so `off` is a value rather than an omission.
    body.thinkingConfig = {
      thinkingBudget: level === 'off' ? 0 : BUDGETS[level],
    }
    return
  }

  const who = model !== undefined ? modelIdentity(model) : undefined
  const name = who?.name
  const qwen = who?.family === 'qwen'
  /*
   * Qwen: the switch, and below High a thinking budget (vLLM's `thinking_token_budget`). A server that does not know
   * the budget ignores it or refuses it once - the refusal is remembered and the budget no longer sent
   * (providers/openai.ts) - so Low and Medium degrade to On rather than breaking the chat.
   */
  const qwenThinking = (): void => {
    if (name === undefined || !qwenAlwaysThinks(name)) body.chat_template_kwargs = { enable_thinking: level !== 'off' }
    const budget = level === 'off' ? undefined : QWEN_BUDGETS[level]
    if (budget !== undefined && (qwen || name === undefined)) body.thinking_token_budget = budget
  }

  if (settings.style === 'qwen') {
    qwenThinking()
    return
  }

  /*
   * No style chosen: each family the way its servers understand it. vLLM and SGLang switch GLM, Kimi, Qwen and Gemma
   * with a chat-template variable and ignored reasoning_effort for them; GLM 5.2 and later also take reasoning_effort
   * (Z.ai's levels), and Google's OpenAI layer maps reasoning_effort to Gemini's levels. An explicit style still wins.
   */
  if (settings.style === undefined && model !== undefined && who !== undefined) {
    const on = level !== 'off'
    const version = who.version
    if (who.family === 'kimi') {
      // K2-Thinking always thinks; K3 and later always think, at reasoning_effort low, high or max.
      if (/thinking/.test(who.name)) return
      if (version !== undefined && version >= 3) {
        if (on) body.reasoning_effort = level
        return
      }
      /*
       * K2.x: on or off in its chat template. Both names are sent: vLLM's Kimi template reads enable_thinking and its
       * reasoning parser reads thinking, and the two disagreeing leaves the answer empty (vllm#43728). A name with no
       * version may be K3, so it also gets the effort when on.
       */
      body.chat_template_kwargs = { thinking: on, enable_thinking: on }
      if (version === undefined && on) body.reasoning_effort = level
      return
    }
    if (who.family === 'gemma') {
      body.chat_template_kwargs = { enable_thinking: on }
      return
    }
    if (qwen) {
      qwenThinking()
      return
    }
    if (who.family === 'glm') {
      // 5.3 and later always think: Z.ai refuses a request that switches them off, so the switch is not sent. A name
      // with no version (glm-latest) gets both; a server refusing one by name is asked again without it.
      if (version === undefined || version < 5.3) body.chat_template_kwargs = { enable_thinking: on }
      if ((version === undefined || version >= 5.2) && on) body.reasoning_effort = level
      return
    }
    if (who.family === 'gemini') {
      // "none" switches Gemini 2.5 Flash off; Gemini 3 and later are never offered off.
      body.reasoning_effort = on ? level : 'none'
      return
    }
    if (who.family !== 'openai' && who.family !== 'claude') {
      /*
       * A model this table does not know (or DeepSeek's hybrid): the switch the open servers read, and the effort when
       * on. A server refusing either by name is asked again without it (`openai.ts`).
       */
      body.chat_template_kwargs = { enable_thinking: on }
      if (on) body.reasoning_effort = level
      return
    }
  }

  // `effort`, the default for the OpenAI wire format.
  if (level === 'off') return
  body.reasoning_effort = level
}

/** What the UI says a level does, which differs by wire format and is worth not guessing at. */
export function describeThinking(wireFormat: WireFormat, style: ThinkingStyle | undefined): string {
  if (wireFormat === 'anthropic' || wireFormat === 'gemini') {
    return 'Sent as a thinking budget — a bigger allowance at each step up.'
  }
  return style === 'qwen'
    ? 'Sent as enable_thinking for vLLM or SGLang, with a thinking budget (thinking_token_budget) below High.'
    : 'Sent as reasoning_effort, which OpenAI and most gateways fronting a reasoning model accept - or, for GLM, Kimi ' +
        'and Qwen, as their own chat-template switch (with reasoning_effort for GLM 5.2 and later, and a thinking ' +
        'budget for Qwen below High).'
}
