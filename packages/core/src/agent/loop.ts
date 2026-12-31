import { CONTINUE_PROMPT, looksUnfinished, MAX_CONTINUE_NUDGES } from './unfinished.js'
import { requiresApproval, type ApprovalGate } from '../approval/types.js'
import { repairUnansweredToolCalls } from './repairHistory.js'
import type { Checkpoint, ShadowGit } from '../checkpoints/shadowGit.js'
import { applyReportedUsage, calibrate, calibrationFor, computeBreakdown, estimateTokens, promptTokensFromError, scaleBreakdown, type TokenBreakdown } from '../context/budget.js'
import { ALLOWANCE, compactHistory, isContextOverflow, isSummaryMessage, shouldCompact, type CompactionOptions } from '../context/compact.js'
import { dropSupersededReads } from '../context/supersede.js'
import { dropEvictedDocs } from '../context/evict.js'
import { CODE_MODE } from '../modes/builtin.js'
import { toolsForMode } from '../modes/resolve.js'
import type { Mode } from '../modes/types.js'
import type { ChatProvider, ChatStreamOptions, ImageAttachment, ToolCall } from '../providers/types.js'
import type { RequestSize } from '../providers/modelLimits.js'
import { contextWindowFromError } from '../providers/models.js'
import { takeWhy, toToolDefinitions } from '../tools/registry.js'
import { CALL_TOOL_NAME, callToolParamsSchema } from '../tools/callTool.js'
import type { Tool, ToolExecutionContext, ToolPreview, ToolRegistry, ToolResult } from '../tools/index.js'
import type { Conversation } from './messages.js'
import { truncateToolResult, type TruncationStore } from './truncate.js'
import { TOOL_IMAGES_PREFIX } from '../history/transcript.js'
import { isTransientError, retryDelayMs, waitUnlessAborted } from './transient.js'

export interface AgentTurnEvents {
  onTextChunk(text: string): void
  /**
   * The model's own reasoning, where the provider exposes it.
   *
   * Deliberately **not** added to the conversation: it is not part of the answer, and
   * feeding a reasoning trace back as assistant content on the next turn both wastes
   * context and confuses models that did not produce it in that form.
   */
  onReasoningChunk?(text: string): void
  /** The last `text` sent through `onTextChunk` was thinking: it leaves the reply for the reasoning. */
  onTextWasReasoning?(text: string): void
  onToolCall(toolCall: ToolCall): void
  onToolResult(toolCall: ToolCall, result: ToolResult): void
  /** `question` when the turn ended by asking the user something: it is now waiting for them. */
  onDone(ending?: 'question'): void
  onError(message: string): void
  /** Fired once per task, the first time an edit is about to happen. */
  onCheckpoint?(checkpoint: Checkpoint): void
  /** Per-request token accounting for the UI (§12: "instrument it"). */
  onContextUpdate?(breakdown: TokenBreakdown, supersededCount: number, compactedCount: number): void
  /** One model request's tokens - the provider's count, or an estimate when it gave none (`estimated`). */
  onUsage?(usage: { inputTokens: number; outputTokens: number; cachedTokens?: number; estimated: boolean }): void
  /** Fired when history was summarised, so the UI can say so rather than silently losing detail. */
  onCompacted?(summarisedCount: number): void
  /** A queued message has entered the conversation; the UI moves it out of the queue. */
  onQueuedMessageConsumed?(text: string): void
  /**
   * The model announced an action, called nothing, and was asked once to go ahead.
   *
   * Reported rather than silent: an extra request was spent, and if this fires on every turn
   * the model or the prompt is at fault and the log is where that becomes visible.
   */
  onNudgedToContinue?(): void
  /**
   * A request failed in a way worth trying again, and will be sent again after `delayMs`. Whatever
   * this attempt had already streamed is void: the next one starts its answer from the beginning,
   * so a live view should clear it rather than show the start of the reply twice.
   */
  onRetry?(info: RetryInfo): void
  /**
   * How long a request was, and whether the provider took it: the host remembers what that says about the model
   * (`providers/modelLimits.ts`) and answers with the window to go by from now on, when it changed.
   */
  onRequestSize?(size: RequestSize): { contextWindow: number; contextWindowKnown?: boolean } | undefined
  /**
   * The approval gate answered - with the literal preview the user was, or would have been, shown. For the
   * Auditor (`observers/`): what was approved is ground truth, what the model said it would do is not.
   */
  onApproval?(toolCall: ToolCall, info: { toolName: string; group: string; preview: ToolPreview; decision: 'approve' | 'deny' }): void
  /** The call never reached its tool: unknown, outside the mode, or malformed. The reason as the model is told it. */
  onToolRefused?(toolCall: ToolCall, reason: string): void
  /** An observer's note joined the conversation (`drainObserverNotes`). */
  onObserverNote?(text: string): void
  /** A message from another agent joined the conversation (`drainAgentMessages`). */
  onAgentMessage?(text: string): void
}

export interface RetryInfo {
  /** Which retry this is, from 1. */
  retry: number
  maxRetries: number
  delayMs: number
  /** What went wrong, in the provider's words or the stall watchdog's. */
  reason: string
}

export interface RunAgentTurnOptions {
  /**
   * A reminder of what the agent learned in earlier chats that bears on this step (`memory/reminders.ts`), put in front of
   * the step's result. Undefined, or an empty answer: nothing added.
   */
  reminderForStep?: (toolName: string, params: Record<string, unknown>, result: ToolResult) => Promise<string | undefined>

  /**
   * How long this tool may take, in seconds, or undefined to leave it to whatever runs it.
   *
   * Resolved by the host from the most specific setting that applies — see `tools/timeouts.ts`.
   * Enforced here rather than in each kind of tool, so a tool added later is covered without
   * knowing this exists.
   */
  timeoutForTool?: (toolName: string) => number | undefined
  signal?: AbortSignal
  /** Default 25 — configurable per CLAUDE.md §5. */
  maxIterations?: number
  /** When provided, oversized tool results are capped and stored for re-reading (§12). */
  truncationStore?: TruncationStore
  /** Omitted means every tool runs unapproved — only valid for tests and headless runs. */
  approvalGate?: ApprovalGate
  /** Omitted means no checkpoint is taken (e.g. git unavailable). */
  shadowGit?: ShadowGit
  /** Restricts which tool groups are available. Defaults to Code (everything). */
  mode?: Mode
  /**
   * The active model's context window, from the capability table (§9). Compaction and the
   * token breakdown both need it; omitted disables both rather than guessing a size.
   */
  contextWindow?: number
  /**
   * False when `contextWindow` is the conservative guess for a model the table does not know.
   *
   * Reported: "Light Code is missing a lot of context from the chat history". Every unrecognised
   * id - a gateway alias, any model newer than the table - was compacted against a 32k guess, so
   * history was summarised a few steps in and only the last dozen messages survived verbatim, on
   * models with windows ten times that size. A guessed window now only feeds the token bar; the
   * history is shortened when the provider itself says it is too long (the overflow path below),
   * which is the one signal that is never a guess. Omitted means known.
   */
  contextWindowKnown?: boolean
  /**
   * Which provider and model the token estimate is calibrated for (`context/budget.ts`): their reported counts
   * correct the 4-characters estimate for later requests. Usually "<base url>|<model>".
   */
  usageKey?: string
  /** Overrides for when compaction triggers and how much stays verbatim. */
  compaction?: CompactionOptions
  /** Set false to disable compaction entirely for this turn. */
  compactionEnabled?: boolean
  /**
   * Whether the loop may compact *by itself* - near the limit, or when the provider refuses an
   * over-long conversation. False leaves it to the user ("Compact now"), which is what the bridge
   * passes unless `autoCompact` is switched on. Omitted means yes, for callers that predate it.
   */
  autoCompact?: boolean
  /**
   * Hand off to a new chat rather than compact (asked for: a switch that "should auto handoff to new session when
   * context limit is hit"). Called, in place of compacting, when the conversation nears the window or the provider
   * refuses it as too long; the turn then ends quietly and the host writes the handoff, whose new chat carries on.
   * Only consulted while `autoCompact` is off.
   */
  onContextFull?: () => void
  /** Whether handing off now would help; false leaves the chat to its ordinary message. Asked each time. */
  mayHandOff?: () => boolean
  /**
   * Seconds a model request may go without sending anything at all - text, reasoning, a tool call,
   * even its response headers - before it is treated as stalled, stopped and sent again. 0 turns
   * the watchdog off.
   *
   * Reported: a prompt "stays in thinking even for 2656 seconds". A connection a gateway or proxy
   * dropped without closing never errors and never ends, so the loop waited on it for ever with the
   * spinner saying "working". A model that is genuinely thinking streams reasoning, or at least
   * keep-alives, long before this.
   */
  stallSeconds?: number
  /** How many times a failed or stalled request is sent again before the error is shown. */
  retries?: number
  /** The wait before retry `n` (from 1). For tests; the default grows from 2s to 25s. */
  retryDelayMs?: (retry: number) => number
  /** Images attached to this user message. */
  images?: ImageAttachment[]
  /**
   * Whether the model accepts images, from the capability table (§9). Decides whether images a
   * tool returns are shown to it or reported as not shown. Omitted means no.
   */
  supportsVision?: boolean
  /**
   * When the model does not accept images but a vision model is set (vision/vision.ts): saves images a tool returned
   * and gives back a sentence naming the saved files and `look_at_image`, put in the result instead of "not shown".
   */
  stashImages?: (images: { mediaType: string; data: string; label: string }[], source: string) => Promise<string | undefined>
  /**
   * Pulls anything the user typed while this turn was running.
   *
   * Called at a **turn boundary inside the loop** — after a tool result has been recorded
   * and before the next model call — never mid-tool-call. Returning an empty array is the
   * normal case and costs nothing.
   */
  /**
   * Anything typed while this turn was running, taken in one go.
   *
   * Entries rather than strings, because a queued message can carry images and a screenshot that
   * arrives without its text — or text without its screenshot — is worse than either alone.
   */
  drainQueuedMessages?: () => { text: string; images?: ImageAttachment[] }[]
  /**
   * The Anti Hallucinator's notes, taken at the same boundary as queued messages - as one labelled message,
   * or undefined when there is none.
   *
   * Kept apart from `drainQueuedMessages` on purpose: a message the user types resets the step budget, because
   * somebody typing is evidence that this is not an unattended loop. A reviewer's note is not that evidence,
   * and resetting on it would let an automatic process keep a turn running indefinitely.
   */
  drainObserverNotes?: () => string | undefined
  /**
   * Messages passed on from other agents (the agentic workspace's chats settling shared files), at the same boundary.
   * Like observer notes, they do not reset the step budget: another agent writing is not somebody at the keyboard.
   */
  drainAgentMessages?: () => string | undefined
}

const DEFAULT_MAX_ITERATIONS = 25
/** Five minutes of complete silence. Generous: a reasoning model streams its thinking, or pings. */
export const DEFAULT_STALL_SECONDS = 300
export const DEFAULT_RETRIES = 3

function stallDescription(seconds: number): string {
  const label = seconds >= 120 && seconds % 60 === 0 ? `${String(seconds / 60)} minutes` : `${String(seconds)} seconds`
  return `The model sent nothing for ${label}`
}

interface StreamOutcome {
  text: string
  /** The thinking that came with it, kept with a tool call (`Conversation.addAssistantMessage`). */
  reasoning?: string
  /** The prompt's real size, when the provider said. */
  usage?: { inputTokens: number; outputTokens?: number; cachedTokens?: number }
  toolCall?: ToolCall
  /** Further calls in the same message, by name: not run (one call per message, §5). */
  extraCalls?: string[]
  error?: string
  /** The watchdog stopped it: nothing arrived for `stallSeconds`. */
  stalled: boolean
}

/**
 * Reads one streamed response, live, with a watchdog on silence.
 *
 * The request gets its own abort signal, chained to the turn's, so a stall can stop *this*
 * request without cancelling the turn. The wait for each chunk is raced against the watchdog
 * rather than trusting the adapter to notice the abort, because the failure being fixed is exactly
 * a read that never returns.
 */
async function consumeStream(
  provider: ChatProvider,
  messages: Parameters<ChatProvider['streamChat']>[0],
  streamOptions: ChatStreamOptions,
  stallSeconds: number,
  events: AgentTurnEvents,
): Promise<StreamOutcome> {
  const controller = new AbortController()
  const outer = streamOptions.signal
  const forward = (): void => controller.abort()
  if (outer?.aborted === true) controller.abort()
  else outer?.addEventListener('abort', forward, { once: true })

  const iterator = provider.streamChat(messages, { ...streamOptions, signal: controller.signal })[Symbol.asyncIterator]()
  const outcome: StreamOutcome = { text: '', stalled: false }
  let finished = false
  try {
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const next = iterator.next()
      const step =
        stallSeconds > 0
          ? await Promise.race([
              next,
              new Promise<'stalled'>((resolve) => {
                timer = setTimeout(() => resolve('stalled'), stallSeconds * 1000)
              }),
            ])
          : await next
      clearTimeout(timer)
      if (step === 'stalled') {
        outcome.stalled = true
        controller.abort()
        // Not awaited: the read it would wait behind is the one that never returns.
        next.catch(() => undefined)
        void iterator.return?.(undefined).catch(() => undefined)
        finished = true
        break
      }
      if (step.done === true) {
        finished = true
        break
      }
      const chunk = step.value
      if (chunk.type === 'text') {
        outcome.text += chunk.text
        events.onTextChunk(chunk.text)
      } else if (chunk.type === 'reasoning') {
        outcome.reasoning = (outcome.reasoning ?? '') + chunk.text
        events.onReasoningChunk?.(chunk.text)
      } else if (chunk.type === 'textWasReasoning') {
        if (chunk.text.length === 0 || !outcome.text.endsWith(chunk.text)) continue
        outcome.text = outcome.text.slice(0, -chunk.text.length)
        outcome.reasoning = (outcome.reasoning ?? '') + chunk.text
        events.onTextWasReasoning?.(chunk.text)
      } else if (chunk.type === 'toolCall') {
        // "One tool call per assistant message" (CLAUDE.md §5) — ignore extras defensively.
        if (outcome.toolCall === undefined) outcome.toolCall = chunk.toolCall
        else (outcome.extraCalls ??= []).push(chunk.toolCall.name)
      } else if (chunk.type === 'usage') {
        outcome.usage = { inputTokens: chunk.inputTokens, ...(chunk.outputTokens !== undefined ? { outputTokens: chunk.outputTokens } : {}), ...(chunk.cachedTokens !== undefined ? { cachedTokens: chunk.cachedTokens } : {}) }
      } else if (chunk.type === 'error') {
        outcome.error = chunk.error
      } else if (chunk.type === 'done') {
        break
      }
    }
  } finally {
    outer?.removeEventListener('abort', forward)
    if (!finished) await iterator.return?.(undefined).catch(() => undefined)
  }
  return outcome
}
/**
 * Tool calls that report rather than act, and so do not consume the step budget.
 *
 * Deliberately tiny and deliberately not "every read-only tool": a `read_file` is work — it is how
 * a model loops on something it cannot get right, which is the failure the cap catches. What
 * belongs here is a call that changes no state the agent can then react to.
 */
const BOOKKEEPING_TOOLS: ReadonlySet<string> = new Set(['plan_progress'])

/** How many such calls a single turn may have refunded before the cap applies to them too. */
const MAX_REFUNDED_STEPS = 20

/**
 * The text a dismissed `ask_user_form` returns, which is *not* an answer.
 *
 * Matched rather than flagged because the tool already says this in one place and a second
 * representation of the same fact is the shape this project has paid for most. If the wording
 * changes, `stepBudget.test.ts` fails rather than the distinction quietly disappearing.
 */
const FORM_DISMISSED = 'The user dismissed the form without answering.'

/**
 * How many times a form may buy back the step budget in one turn.
 *
 * Unbounded for a typed message — the model cannot produce one, so every reset costs a human a
 * keystroke and a runaway loop is impossible. A form is different: the *model* decides to ask,
 * so an unbounded reset would let it hold a turn open indefinitely by asking again whenever it
 * ran low. Five is enough for any real conversation and short of a loop.
 */
const MAX_FORM_RESETS = 5

const MAX_CONSECUTIVE_MISTAKES = 3

/**
 * Builds the message list for one request: compact if the window demands it, then drop
 * superseded reads, then report the breakdown.
 *
 * Ordering matters. Compaction runs first because it can remove whole turns, and there is
 * no point superseding a read that is about to be summarised away. Superseding runs on
 * every request rather than being written back, so the full result stays in the transcript.
 */
/** What a request's prompt was estimated at, before calibration - kept to calibrate against the real count. */
interface RequestMeter {
  /** Set when the conversation is near the window and the host hands off instead of compacting. */
  contextFull?: boolean
  estimated: number
  breakdown?: TokenBreakdown
  dropped: number
}

async function prepareModelMessages(
  conversation: Conversation,
  provider: ChatProvider,
  tools: ReturnType<typeof toToolDefinitions>,
  options: RunAgentTurnOptions,
  events: AgentTurnEvents,
  meter?: RequestMeter,
): Promise<ReturnType<Conversation['toModelMessages']>> {
  const contextWindow = options.contextWindow ?? 0
  const ratio = calibrationFor(options.usageKey ?? '')
  /*
   * Repaired on the way out, so a conversation broken before this fix existed heals when it is
   * reopened rather than staying unusable for ever. See `repairHistory.ts`.
   */
  let messages = repairUnansweredToolCalls(conversation.toModelMessages())

  // Handing off instead: say so to the loop and leave the history alone.
  if (
    options.onContextFull !== undefined &&
    options.autoCompact === false &&
    options.compactionEnabled !== false &&
    contextWindow > 0 &&
    options.contextWindowKnown !== false &&
    meter !== undefined
  ) {
    const estimated = scaleBreakdown(computeBreakdown(messages, tools, contextWindow), ratio).total
    // On size alone: unlike compacting, a handoff needs no stretch of older messages to work on.
    if (shouldCompact(messages, estimated, contextWindow, { ...(options.compaction ?? {}), minimumToCompact: 0 }) && (options.mayHandOff?.() ?? true)) meter.contextFull = true
  }

  if (
    options.compactionEnabled !== false &&
    options.autoCompact !== false &&
    contextWindow > 0 &&
    options.contextWindowKnown !== false
  ) {
    // Calibrated: the raw estimate undercounts code, JSON and logs, and compaction must not wait for the refusal.
    const estimated = scaleBreakdown(computeBreakdown(messages, tools, contextWindow), ratio).total
    if (shouldCompact(messages, estimated, contextWindow, options.compaction ?? {})) {
      const result = await compactHistory(messages, provider, {
        // Keep recent history by size as well as by count, so a long window keeps a long tail.
        keepRecentTokens: Math.floor(contextWindow * 0.35),
        ...(options.compaction ?? {}),
      })
      if (result.compacted) {
        const summary = result.messages.find(isSummaryMessage)
        if (summary !== undefined) {
          // `summarisedCount` counts non-system messages, which is exactly what
          // `applyCompaction` measures against.
          conversation.applyCompaction(summary, conversation.compactedCount() + result.summarisedCount)
          events.onCompacted?.(result.summarisedCount)
          messages = repairUnansweredToolCalls(conversation.toModelMessages())
        }
      }
    }
  }

  const superseded = dropSupersededReads(messages)
  /*
   * Eviction runs after superseding, and the order is irrelevant to the result — both replace
   * a tool message's content in place and neither reads the other's output. Kept in this order
   * because superseding is the cheaper, always-on pass.
   */
  const evicted = dropEvictedDocs(superseded.messages)
  const raw = computeBreakdown(evicted.messages, tools, contextWindow)
  if (meter !== undefined) {
    meter.estimated = raw.total
    meter.breakdown = raw
    meter.dropped = superseded.supersededCount + evicted.evictedCount
  }
  // Reported as one number: the UI's question is "how much was dropped", and splitting
  // "superseded" from "released" would be a distinction the reader cannot act on.
  events.onContextUpdate?.(
    scaleBreakdown(raw, ratio),
    superseded.supersededCount + evicted.evictedCount,
    conversation.compactedCount(),
  )

  return evicted.messages
}

type PreparedCall =
  | { ok: true; tool: Tool; params: Record<string, unknown>; why?: string }
  | { ok: false; result: ToolResult }

/**
 * Rewrites a `call_tool` invocation into the call it stands for.
 *
 * Done here, before anything else in `prepareToolCall`, so that the checkpoint, the approval
 * gate, mode filtering and the command allowlist downstream all see the **inner** tool. If
 * dispatch happened inside `call_tool.execute` instead, approving `call_tool` once would
 * approve every hidden tool behind it — see `tools/callTool.ts`.
 */
function unwrapDispatch(toolCall: ToolCall): { ok: true; call: ToolCall } | { ok: false; result: ToolResult } {
  if (toolCall.name !== CALL_TOOL_NAME) return { ok: true, call: toolCall }

  let outer: unknown
  try {
    outer = JSON.parse(toolCall.arguments.length > 0 ? toolCall.arguments : '{}')
  } catch (error) {
    return {
      ok: false,
      result: {
        content: `call_tool received malformed JSON arguments: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      },
    }
  }

  /*
   * The other tool's arguments sent as JSON text instead of an object - common with open models (GLM, Kimi, Qwen),
   * and what Gemini is told to send. Read as the object it spells, so an MCP or Python tool reached through the
   * dispatcher is not refused over the shape of its wrapper.
   */
  if (typeof outer === 'object' && outer !== null && typeof (outer as { arguments?: unknown }).arguments === 'string') {
    const text = ((outer as { arguments: string }).arguments).trim()
    try {
      outer = { ...outer, arguments: text.length === 0 ? {} : (JSON.parse(text) as unknown) }
    } catch {
      // Left as it was: the schema check below says what is wrong with it.
    }
  }
  const parsed = callToolParamsSchema.safeParse(outer)
  if (!parsed.success) {
    return {
      ok: false,
      result: {
        content: `Invalid arguments for call_tool: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        isError: true,
      },
    }
  }

  if (parsed.data.name === CALL_TOOL_NAME) {
    // No recursion. A self-referential dispatch has no legitimate use and is the obvious way
    // to try to confuse the unwrap into producing a call the gate never inspected.
    return { ok: false, result: { content: 'call_tool cannot call itself.', isError: true } }
  }

  return {
    ok: true,
    // The id is kept so the tool result still answers the call the provider made — every
    // provider rejects a transcript with an unanswered tool call.
    call: { ...toolCall, name: parsed.data.name, arguments: JSON.stringify(parsed.data.arguments ?? {}) },
  }
}

/** Resolves and validates a tool call without running it, so approval sees real params. */
function prepareToolCall(original: ToolCall, registry: ToolRegistry, mode: Mode): PreparedCall {
  const unwrapped = unwrapDispatch(original)
  if (!unwrapped.ok) return { ok: false, result: unwrapped.result }
  const toolCall = unwrapped.call
  const viaDispatch = toolCall !== original

  const tool = registry.get(toolCall.name)
  if (tool === undefined) {
    return {
      ok: false,
      result: {
        content: viaDispatch
          ? `call_tool could not find a tool named "${toolCall.name}". Use search_docs to get the exact name.`
          : `Unknown tool "${toolCall.name}".`,
        isError: true,
      },
    }
  }

  // Defence in depth: the tool was already withheld from the system prompt, but earlier
  // turns in the history may still reference it after a mid-session mode switch.
  if (!mode.groups.includes(tool.group)) {
    return {
      ok: false,
      result: {
        content: `"${tool.name}" is not available in ${mode.name} mode.`,
        isError: true,
      },
    }
  }

  let params: unknown
  try {
    params = JSON.parse(toolCall.arguments.length > 0 ? toolCall.arguments : '{}')
  } catch (error) {
    return {
      ok: false,
      result: {
        content: `Tool "${toolCall.name}" received malformed JSON arguments: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      },
    }
  }

  /*
   * The reason comes off before validation.
   *
   * Every tool advertises `why`, and no tool declares it — so leaving it in would fail a strict
   * schema, and passing it on would send an MCP server a property it never asked for. Taken here,
   * once, on the single path from a model's call to a tool's arguments.
   */
  const { why, rest } = takeWhy((params ?? {}) as Record<string, unknown>)
  params = rest

  const parsed = tool.parametersSchema.safeParse(params)
  if (!parsed.success) {
    return {
      ok: false,
      result: {
        content: `Invalid arguments for "${toolCall.name}": ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
        isError: true,
      },
    }
  }

  return { ok: true, tool, params: parsed.data as Record<string, unknown>, ...(why === undefined ? {} : { why }) }
}

interface CheckpointTracker {
  hasCheckpoint(): boolean
  markCheckpointTaken(): void
}

/**
 * Everything between "the model asked for a tool" and "it happened": validate, snapshot
 * before the first edit, ask the user, then run it. Ordering matters — validation must
 * precede approval so the preview reflects the real parameters, and the checkpoint must
 * precede execution so there is something to roll back to.
 */
async function runOneToolCall(
  toolCall: ToolCall,
  registry: ToolRegistry,
  context: ToolExecutionContext,
  options: RunAgentTurnOptions,
  events: AgentTurnEvents,
  checkpoints: CheckpointTracker,
  mode: Mode,
): Promise<ToolResult> {
  const prepared = prepareToolCall(toolCall, registry, mode)
  if (!prepared.ok) {
    events.onToolRefused?.(toolCall, prepared.result.content)
    return prepared.result
  }

  const { tool, params } = prepared

  /*
   * Snapshot before the *first* edit of the task, not before every one — CLAUDE.md §8.
   * A failed snapshot must not silently proceed: the user would think they can roll back.
   *
   * `commandsEdit` widens what counts as the first edit, and only for a mode that says its edits
   * arrive as commands (Auto). Without it the checkpoint would be taken before an `apply_diff`
   * that mode rarely reaches, so the Rollback button would be present and cover nothing — which
   * is worse than its absence, because somebody would rely on it.
   */
  const mayEdit = tool.group === 'edit' || (mode.commandsEdit === true && tool.group === 'command')
  if (mayEdit && !checkpoints.hasCheckpoint() && options.shadowGit !== undefined) {
    try {
      const checkpoint = await options.shadowGit.snapshot()
      checkpoints.markCheckpointTaken()
      events.onCheckpoint?.(checkpoint)
    } catch (error) {
      return {
        content: `Could not create a checkpoint before editing, so the ${tool.group === 'command' ? 'command was not run' : 'edit was not attempted'}: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      }
    }
  }

  if (options.approvalGate !== undefined && requiresApproval(tool.group)) {
    let preview: ToolPreview
    try {
      preview =
        tool.preview !== undefined
          ? await tool.preview(params, context)
          : { kind: 'text', text: JSON.stringify(params, null, 2) }
    } catch (error) {
      // A preview that throws must not become an implicit approval.
      preview = { kind: 'text', text: `Could not preview this action: ${error instanceof Error ? error.message : String(error)}` }
    }

    const decision = await options.approvalGate.requestApproval({
      id: toolCall.id,
      toolName: tool.name,
      group: tool.group,
      preview,
      // A tool that must ask every time (a Python tool's `__always_ask__ = True`): no standing grant applies.
      ...(tool.alwaysAsk === true ? { alwaysAsk: true } : {}),
    })
    events.onApproval?.(toolCall, { toolName: tool.name, group: tool.group, preview, decision })

    if (decision === 'deny') {
      // Told to the model as a normal tool result rather than aborting the turn, so it can
      // choose a different approach instead of the conversation simply stopping.
      return { content: `The user denied permission to run "${tool.name}".`, isError: true }
    }
  }

  const result = await runWithTimeout(tool, params, context, options)
  if (options.reminderForStep === undefined) return result
  /*
   * What the agent learned that bears on this step, given at the step (asked for: "it only works well, if agent is being
   * reminded at the right time"). Before the output, so cutting a long result never cuts the reminder; a failure to
   * look costs only the reminder.
   */
  const reminder = await options.reminderForStep(tool.name, params, result).catch(() => undefined)
  return reminder === undefined || reminder.length === 0 ? result : { ...result, content: `${reminder}\n\n${result.content}` }
}

/**
 * One tool call outside a turn, on exactly the path a turn uses: `call_tool` unwrapped, arguments validated, the
 * computed preview shown to the approval gate, the tool's own time limit. For Fire Open Code, where OpenCode runs the
 * conversation and asks us to run one of our tools (`opencode/`). No checkpoint: OpenCode keeps its own snapshots.
 */
export async function runToolCallOutsideTurn(
  toolCall: ToolCall,
  registry: ToolRegistry,
  context: ToolExecutionContext,
  mode: Mode,
  options: { approvalGate?: ApprovalGate; timeoutForTool?: (name: string) => number | undefined },
  events: Pick<AgentTurnEvents, 'onApproval' | 'onToolRefused'> = {},
): Promise<ToolResult> {
  const turnOptions = {
    ...(options.approvalGate !== undefined ? { approvalGate: options.approvalGate } : {}),
    ...(options.timeoutForTool !== undefined ? { timeoutForTool: options.timeoutForTool } : {}),
  } as RunAgentTurnOptions
  return runOneToolCall(toolCall, registry, context, turnOptions, events as AgentTurnEvents, { hasCheckpoint: () => true, markCheckpointTaken: () => undefined }, mode)
}

/**
 * Runs a tool under its own time limit, if it has one.
 *
 * ## Why the loop, rather than each kind of tool
 *
 * Every kind had its own limit and nothing had a limit it did not implement itself — a built-in
 * tool, or any tool added later, could hang a turn forever with nothing to stop it. Enforcing it
 * here means one place decides, and a tool written next year is covered without knowing this
 * exists.
 *
 * ## Why it aborts rather than only stops waiting
 *
 * A promise race abandons the wait and leaves the work running: the ripgrep process keeps
 * scanning, the command keeps writing files. So the timeout **aborts the tool's signal**, which
 * every long-running tool here already honours, and only then reports. What cannot be cancelled
 * is at least bounded — the turn continues instead of stopping forever — and the result says so
 * rather than implying the work was undone.
 */
/** How long a tool is given to stop by itself once Stop is pressed, before the turn stops waiting for it. */
export const STOP_GRACE_MS = 3000

/**
 * Stop always stops the turn. A tool is asked to stop through its signal and given `STOP_GRACE_MS`; one that is still
 * running then (it cannot be interrupted, or it ignores the signal) is left to finish in the background and the turn
 * ends with that said. Waiting for it was what made Stop take minutes, or need Fire Code closed and opened again.
 */
export function untilStopped(tool: Tool, running: Promise<ToolResult>, signal: AbortSignal | undefined, graceMs = STOP_GRACE_MS): Promise<ToolResult> {
  if (signal === undefined) return running
  return new Promise<ToolResult>((resolve, reject) => {
    let grace: ReturnType<typeof setTimeout> | undefined
    const onAbort = (): void => {
      grace = setTimeout(() => {
        resolve({
          content: `Stopped by the user. "${tool.name}" did not stop when asked and may still finish in the background; anything it changed has not been undone.`,
          isError: true,
        })
      }, graceMs)
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
    running.then(resolve, reject).finally(() => {
      if (grace !== undefined) clearTimeout(grace)
      signal.removeEventListener('abort', onAbort)
    })
  })
}

async function runWithTimeout(
  tool: Tool,
  params: Record<string, unknown>,
  context: ToolExecutionContext,
  options: RunAgentTurnOptions,
): Promise<ToolResult> {
  const seconds = options.timeoutForTool?.(tool.name)
  if (seconds === undefined) return untilStopped(tool, tool.execute(params, context), context.signal)

  const controller = new AbortController()
  // Chained to the turn's own signal, so cancelling the turn still cancels the tool.
  const outer = context.signal
  const abortFromOuter = (): void => controller.abort()
  if (outer !== undefined) {
    if (outer.aborted) controller.abort()
    else outer.addEventListener('abort', abortFromOuter, { once: true })
  }

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, seconds * 1000)

  try {
    return await untilStopped(tool, tool.execute(params, { ...context, signal: controller.signal }), outer)
  } catch (error) {
    if (!timedOut) throw error
    return {
      content:
        `"${tool.name}" was still running after ${String(seconds)}s and was stopped. ` +
        'Raise its timeout in Settings → Tools if this is normal for it, or narrow what you asked ' +
        'it to do. Anything it had already changed has not been undone.',
      isError: true,
    }
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', abortFromOuter)
    /*
     * A tool that ignores its signal resolves normally after the deadline. Reported as a timeout
     * anyway would be a lie about what happened, so its result stands - the limit bounded the
     * *turn's* attention, which is what a hung tool actually costs.
     */
  }
}

/**
 * Multi-step: send the user message, stream the response, execute at most one tool
 * call per assistant message, feed the result back, and repeat until the model calls
 * `attempt_completion`/`ask_followup_question`, answers in plain text, hits the
 * iteration cap, or fails consecutively on the same file. See CLAUDE.md §5.
 */
export async function runAgentTurn(
  provider: ChatProvider,
  conversation: Conversation,
  userMessage: string,
  toolRegistry: ToolRegistry,
  toolContext: ToolExecutionContext,
  events: AgentTurnEvents,
  options: RunAgentTurnOptions = {},
): Promise<void> {
  conversation.addUserMessage(userMessage, options.images)

  const maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS
  /*
   * Reporting progress is not a step of work, so it does not spend the budget for work.
   *
   * The cap exists to stop a model looping on a failing edit. `plan_progress` cannot loop on
   * anything — it moves a marker in a panel — and a planned task calls it twice per checkpoint, so
   * a six-step plan was spending twelve of twenty-five steps saying what it was about to do. That
   * is the plan feature taxing the work it is supposed to organise, and it lands as "stopped after
   * 25 steps" halfway through something perfectly healthy.
   *
   * Refunded rather than exempted, and the refunds are themselves bounded: a model that called
   * nothing but `plan_progress` would otherwise never be stopped at all, which is the one thing a
   * cap is for. Worst case the turn gets `maxIterations + MAX_REFUNDED_STEPS`.
   */
  let refunded = 0
  /*
   * The step cap counts work done *unattended*.
   *
   * It exists to stop a model looping on something it cannot get right while nobody is watching.
   * Somebody typing mid-turn is direct evidence that this is not that situation: they are
   * watching, and they have just changed what the work is. Charging the new instruction for the
   * twenty steps spent before it was given is counting the wrong thing — the user asked for this
   * in exactly those terms.
   *
   * It cannot be gamed, either. The model has no way to produce a user message, so every reset
   * costs a person a keystroke.
   */
  let formResets = 0
  const mistakeCounts = new Map<string, number>()
  let continueNudges = 0
  const mode = options.mode ?? CODE_MODE
  // Filtered before definitions are built: an excluded tool never reaches the system
  // prompt, so the model is never told it exists (§8).
  const tools = toToolDefinitions(toolsForMode(toolRegistry, mode))
  let checkpointTaken = false
  // One forced compaction per turn when the provider says the conversation is too long.
  let compactedForOverflow = false

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    const streamOptions: ChatStreamOptions = { tools }
    if (options.signal !== undefined) streamOptions.signal = options.signal

    // What the model sees is derived per request; the conversation itself keeps the full
    // record (§12, and the Phase 6b rule that compaction must not destroy stored history).
    const meter: RequestMeter = { estimated: 0, dropped: 0 }
    const modelMessages = await prepareModelMessages(conversation, provider, tools, options, events, meter)
    if (meter.contextFull === true && options.onContextFull !== undefined) {
      options.onContextFull()
      events.onDone()
      return
    }

    /*
     * One request, sent again when it fails in a way a second attempt usually gets past - a dropped
     * connection, a 502 from a restarting gateway, an overload, or a stream that went silent. See
     * `transient.ts` for what counts. Only while nothing has been decided: a completed tool call is
     * kept, never re-requested. Text already shown is cleared through `onRetry`, because the next
     * attempt writes the answer again from the start.
     */
    const stallSeconds = options.stallSeconds ?? DEFAULT_STALL_SECONDS
    const maxRetries = Math.max(0, options.retries ?? DEFAULT_RETRIES)
    // A function, not a captured boolean: the turn can be cancelled during the wait below.
    const cancelled = (): boolean => options.signal?.aborted === true
    let outcome: StreamOutcome
    for (let retry = 0; ; retry++) {
      outcome = await consumeStream(provider, modelMessages, streamOptions, stallSeconds, events)
      if (cancelled() || outcome.toolCall !== undefined || retry >= maxRetries) break
      const failure = outcome.stalled ? stallDescription(stallSeconds) : outcome.error
      if (failure === undefined || (!outcome.stalled && !isTransientError(failure))) break
      const delayMs = (options.retryDelayMs ?? retryDelayMs)(retry + 1)
      events.onRetry?.({ retry: retry + 1, maxRetries, delayMs, reason: failure })
      await waitUnlessAborted(delayMs, options.signal)
      if (cancelled()) break
    }

    const assistantText = outcome.text
    const toolCall: ToolCall | undefined = outcome.toolCall
    let streamError: string | undefined = outcome.error
    /*
     * The real size of what was just sent: shown instead of the estimate, and used to correct the estimate for the
     * next request. From the provider's count, or from a refusal that states it ("your prompt contains at least N
     * input tokens") - reported as the bar reading 175k of 262k while the gateway refused for length.
     */
    const tooLong = streamError !== undefined && isContextOverflow(streamError)
    const reportedInput = outcome.usage?.inputTokens ?? (tooLong ? promptTokensFromError(streamError ?? '') : undefined)
    if (reportedInput !== undefined && meter.breakdown !== undefined) calibrate(options.usageKey ?? '', meter.estimated, reportedInput)
    /*
     * What this says about the model's window. A refusal that names the real one is the one fact about it that is never
     * a guess - a self-hosted model's limit is whatever its server was started with - and one that names nothing still
     * says it is smaller than what was sent. Used for the rest of this turn; the host remembers it for later chats.
     */
    let resized = false
    const resize = (window: number, known: boolean): void => {
      if (window === options.contextWindow && known === (options.contextWindowKnown !== false)) return
      options.contextWindow = window
      options.contextWindowKnown = known
      resized = true
    }
    const statedWindow = tooLong ? contextWindowFromError(streamError ?? '') : undefined
    if (statedWindow !== undefined) resize(statedWindow, true)
    // An allowance ("token limit per minute") is about how often, not how long.
    if (tooLong ? !ALLOWANCE.test(streamError ?? '') : streamError === undefined && reportedInput !== undefined) {
      const sent = reportedInput ?? (meter.breakdown === undefined ? 0 : scaleBreakdown(meter.breakdown, calibrationFor(options.usageKey ?? '')).total)
      const now = events.onRequestSize?.({ tokens: sent, counted: reportedInput !== undefined, refused: tooLong, ...(statedWindow !== undefined ? { stated: statedWindow } : {}) })
      if (now !== undefined) resize(now.contextWindow, now.contextWindowKnown !== false)
    }
    if (meter.breakdown !== undefined && (reportedInput !== undefined || resized)) {
      const sized = { ...meter.breakdown, contextWindow: options.contextWindow ?? meter.breakdown.contextWindow }
      events.onContextUpdate?.(
        reportedInput !== undefined ? applyReportedUsage(sized, { inputTokens: reportedInput }) : scaleBreakdown(sized, calibrationFor(options.usageKey ?? '')),
        meter.dropped,
        conversation.compactedCount(),
      )
    }
    // Tokens burned by this request, for the usage dashboard: counted, or estimated when the provider is silent.
    if (outcome.usage !== undefined) {
      events.onUsage?.({ inputTokens: outcome.usage.inputTokens, outputTokens: outcome.usage.outputTokens ?? estimateTokens(assistantText), ...(outcome.usage.cachedTokens !== undefined ? { cachedTokens: outcome.usage.cachedTokens } : {}), estimated: outcome.usage.outputTokens === undefined })
    } else if (streamError === undefined && meter.breakdown !== undefined) {
      const output = estimateTokens(assistantText) + (toolCall !== undefined ? estimateTokens(toolCall.name + toolCall.arguments) : 0)
      events.onUsage?.({ inputTokens: scaleBreakdown(meter.breakdown, calibrationFor(options.usageKey ?? '')).total, outputTokens: output, estimated: true })
    }
    if (outcome.stalled && !cancelled()) {
      streamError =
        `${stallDescription(stallSeconds)}, so the request was stopped` +
        (maxRetries > 0 ? ` (tried ${String(maxRetries + 1)} times)` : '') +
        '. The gateway may be overloaded, or the connection dropped without saying so. Send your message ' +
        'again to retry. If this model genuinely thinks for longer than that without streaming anything, raise ' +
        '"Give up on a silent reply after" in Settings → Approvals.'
    }

    /*
     * Reported: "provide a way to compact when the token limit is reached". Compaction normally runs
     * from an estimate against the model's known window - and a gateway alias with an unknown or
     * smaller window, or an estimate that undercounts, means the provider refuses first. That used
     * to end the chat for good: every retry sent the same too-long history. Now the refusal itself
     * triggers compaction, once, and the same request is sent again.
     */
    const handsOff = options.onContextFull !== undefined && (options.mayHandOff?.() ?? true)
    if (
      streamError !== undefined &&
      // A line said before the refusal ("Not attached: ...") does not make it an answer.
      (assistantText.length === 0 || handsOff) &&
      toolCall === undefined &&
      options.autoCompact === false &&
      isContextOverflow(streamError)
    ) {
      if (options.onContextFull !== undefined && handsOff) {
        options.onContextFull()
        events.onDone()
        return
      }
      events.onError(
        `${streamError}

The conversation is longer than this model accepts. Press **Compact now** under the ` +
          'token bar to summarise the older part (the saved transcript keeps everything), then send again - or ' +
          'tick "Compact automatically" there to have this done for you. Or press **New chat with a handoff** (beside + at the top): ' +
          'the assistant writes up this chat - goal, decisions, what is done, next steps - and a new chat starts from it, ' +
          'a clean start that keeps the thread.',
      )
      return
    }

    if (
      streamError !== undefined &&
      assistantText.length === 0 &&
      toolCall === undefined &&
      !compactedForOverflow &&
      options.compactionEnabled !== false &&
      isContextOverflow(streamError)
    ) {
      compactedForOverflow = true
      const messages = repairUnansweredToolCalls(conversation.toModelMessages())
      const result = await compactHistory(messages, provider, { ...(options.compaction ?? {}), keepRecent: 4 })
      const summary = result.compacted ? result.messages.find(isSummaryMessage) : undefined
      if (summary !== undefined) {
        conversation.applyCompaction(summary, conversation.compactedCount() + result.summarisedCount)
        events.onCompacted?.(result.summarisedCount)
        iteration -= 1
        continue
      }
      events.onError(
        `${streamError}\n\nThe conversation is longer than this model accepts, and it could not be shortened enough ` +
          '(the most recent messages, or one very large tool result, are too big on their own). Press **New chat with a handoff** ' +
          '(beside + at the top): the assistant writes up this chat and a new chat starts from it, so the work carries on. ' +
          'Or start an empty chat with +, or choose a model with a larger context window.',
      )
      return
    }

    if (streamError !== undefined) {
      // A late error must not discard text the model already sent this turn.
      if (assistantText.length > 0) conversation.addAssistantMessage(assistantText)
      events.onError(streamError)
      return
    }

    if (toolCall === undefined) {
      if (assistantText.length === 0) {
        events.onError(
          'The provider finished without returning any text. Check the base URL and model name, and that the endpoint supports streaming chat completions.',
        )
        return
      }

      conversation.addAssistantMessage(assistantText)

      /*
       * "I'll create the skill. Let me write something realistic." — and then nothing.
       *
       * Ending the turn on plain text is right for an answer and wrong for an announcement, and
       * the two are indistinguishable to the loop without looking at the words. A model that
       * narrates its intent and drops the tool call leaves the user staring at a promise, unable
       * to tell whether the work failed or was never attempted — which is exactly the silent
       * ending reported against every release so far.
       *
       * So it gets asked once to go ahead. `looksUnfinished` explains why a heuristic is
       * acceptable here and nowhere near the edit path.
       */
      if (continueNudges < MAX_CONTINUE_NUDGES && looksUnfinished(assistantText)) {
        continueNudges++
        conversation.addUserMessage(CONTINUE_PROMPT)
        events.onNudgedToContinue?.()
        continue
      }

      events.onDone()
      return
    }

    conversation.addAssistantMessage(assistantText, [toolCall], outcome.reasoning)
    events.onToolCall(toolCall)

    /*
     * A throw here must not escape, because the call is already in the conversation.
     *
     * The assistant message goes in *before* the tool runs — it has to, or the record would lose
     * what was attempted whenever something went wrong afterwards. So anything that escapes
     * between the two leaves a call with no result, and every provider rejects that history from
     * then on: the reported symptom was a chat that answered every later message with an HTTP 400
     * about tool_call_ids, permanently, with starting a new chat the only way out.
     *
     * `runOneToolCall` returns an error result for the failures it knows about. This covers the
     * ones it does not — a tool throwing rather than returning, a failure inside the truncation
     * store — by turning them into the same thing: a result the model can read and respond to.
     * Identical in shape to how a denial is handled, and for the same reason.
     */
    let result: ToolResult
    try {
      result = await runOneToolCall(toolCall, toolRegistry, toolContext, options, events, {
        hasCheckpoint: () => checkpointTaken,
        markCheckpointTaken: () => {
          checkpointTaken = true
        },
      }, mode)
    } catch (error) {
      result = {
        content:
          `"${toolCall.name}" failed: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      }
    }
    // The conversation gets the capped text; the UI event carries the full result so the
    // user still sees everything that actually happened.
    const pictures = result.images ?? []
    const capped =
      options.truncationStore !== undefined
        ? (await truncateToolResult(result.content, options.truncationStore, undefined, { dataframe: toolRegistry.get('dataframe') !== undefined })).content
        : result.content
    /*
     * Said in the result when the pictures cannot be shown, so the model does not describe an
     * image it never saw — the failure the queued-attachment gate exists for, from the other side.
     */
    const stashed =
      pictures.length > 0 && options.supportsVision !== true && options.stashImages !== undefined
        ? await options.stashImages(pictures, toolCall.name).catch(() => undefined)
        : undefined
    const shown =
      pictures.length > 0 && options.supportsVision !== true
        ? stashed !== undefined
          ? `${capped}\n\n(${stashed})`
          : `${capped}\n\n(${String(pictures.length)} image(s) were fetched but not shown: the current model does not accept images.)`
        : capped
    /*
     * Said, so a model that sent several calls at once (Gemini does) does not go on as if they all ran.
     * Only ever adds a line when there were extras; a single call reads exactly as before.
     */
    const extras = outcome.extraCalls ?? []
    const forModel =
      extras.length > 0
        ? `${shown}\n\n(Only ${toolCall.name} ran. ${extras.join(', ')} ${extras.length === 1 ? 'was' : 'were'} not run: make one tool call per message, then the next after its result.)`
        : shown
    conversation.addToolResultMessage(toolCall.id, forModel)
    /*
     * Straight after the result, so the call/result pair is intact — the same place queued user
     * messages join, and for the same reason. Labelled as coming from the tool: nobody typed it,
     * and a picture on a wiki page is as much untrusted input as the page's text.
     */
    if (pictures.length > 0 && options.supportsVision === true) {
      conversation.addUserMessage(
        `${TOOL_IMAGES_PREFIX}${toolCall.name}, not typed by the user: ${pictures.map((picture) => picture.label).join(', ')}]`,
        pictures.map((picture) => ({ mediaType: picture.mediaType, data: picture.data })),
      )
    }
    events.onToolResult(toolCall, result)

    // Anything the user typed while this was running joins the conversation now, so the
    // model sees it before deciding its next step rather than after it has finished.
    // Here specifically: the tool result is recorded, so the call/result pair is intact and
    // no provider sees an unanswered tool_use.
    const queued = options.drainQueuedMessages?.() ?? []
    for (const message of queued) {
      conversation.addUserMessage(message.text, message.images)
      events.onQueuedMessageConsumed?.(message.text)
    }
    /*
     * A fresh budget from here, because from here it is a different instruction.
     *
     * `-1` rather than `0`: the loop's own increment runs next, so this lands on 0 and the turn
     * gets the whole allowance again — the same trick the refund above uses.
     */
    if (queued.length > 0) {
      iteration = -1
      refunded = 0
    }
    // After the user's own words, so a reviewer's note never reads as the reply to them; no budget reset.
    const observerNote = options.drainObserverNotes?.()
    if (observerNote !== undefined && observerNote.length > 0) {
      conversation.addUserMessage(observerNote)
      events.onObserverNote?.(observerNote)
    }
    const agentMessage = options.drainAgentMessages?.()
    if (agentMessage !== undefined && agentMessage.length > 0) {
      conversation.addUserMessage(agentMessage)
      events.onAgentMessage?.(agentMessage)
    }

    if (toolCall.name === 'attempt_completion' || toolCall.name === 'ask_followup_question') {
      events.onDone(toolCall.name === 'ask_followup_question' ? 'question' : undefined)
      return
    }

    // Given back after the call has been recorded, so a refunded step is still in the transcript
    // and still visible to the user — it is the budget it does not spend, not the history.
    if (BOOKKEEPING_TOOLS.has(toolCall.name) && refunded < MAX_REFUNDED_STEPS) {
      refunded += 1
      iteration -= 1
    }

    /*
     * An answered form is a user interaction too, and resets the budget for the same reason.
     *
     * A *dismissed* one does not. Declining to answer is not somebody redirecting the work, and
     * treating it as such would hand a turn a fresh twenty-five steps for a dialog nobody filled
     * in — which is the unattended case the cap is for, wearing the costume of the attended one.
     */
    if (
      toolCall.name === 'ask_user_form' &&
      result.isError !== true &&
      !result.content.startsWith(FORM_DISMISSED) &&
      formResets < MAX_FORM_RESETS
    ) {
      formResets += 1
      iteration = -1
      refunded = 0
    }

    if (result.path !== undefined) {
      if (result.isError === true) {
        const count = (mistakeCounts.get(result.path) ?? 0) + 1
        mistakeCounts.set(result.path, count)
        if (count >= MAX_CONSECUTIVE_MISTAKES) {
          events.onError(`Stopped after ${count} consecutive failed attempts on "${result.path}".`)
          return
        }
      } else {
        mistakeCounts.set(result.path, 0)
      }
    }
  }

  /*
   * Deliberately says the work survives. The cap exists to stop a model looping on a failing
   * edit, and hitting it during legitimate long work reads as a crash unless the message
   * says otherwise — the transcript is intact and another message resumes from here.
   */
  events.onError(
    `Stopped after ${maxIterations} steps since your last message. Nothing is lost — send another message ` +
      `(for example "continue") to carry on from here. Raise the limit in Settings → Approvals ` +
      'if this task legitimately needs more.',
  )
}
