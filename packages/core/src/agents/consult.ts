import type { ObservedEvent } from '../observers/events.js'
import type { ChatMessage, ChatProvider, ToolDefinition } from '../providers/types.js'
import { ALWAYS_ASK_TOOLS } from '../approval/policy.js'
import type { Tool, ToolExecutionContext } from '../tools/types.js'
import { ASK_CLAUDE_TOOL, LEGACY_ASK_EXPERT_TOOL } from '../tools/askExpert.js'

/**
 * A consultation that can look things up for itself.
 *
 * ## Why a specialist needed this
 *
 * It was one request with no tools: it knew only what the assistant pasted into the question. That
 * makes a reviewer guess at the code around a change, and a librarian answer about skills it has
 * never read. The Claude CLI expert has had `Read`, `Grep` and `Glob` since §12b for exactly this
 * reason, and gathering its own context is most of why its advice is better.
 *
 * ## Read-only, and that is the whole security story
 *
 * The tools offered here are the read group and nothing else — no edit, no command, no MCP, no
 * Python. A specialist cannot change the workspace, so there is nothing for an approval gate to
 * protect and nothing a prompt-injected instruction inside a file could make it *do*. §12b rejected
 * the full-agent alternative for the CLI expert on the same grounds, and this keeps that line.
 *
 * Those reads are **not** put through the approval gate, which is a deliberate difference from the
 * main loop. The CLI expert's own reads are not either — it holds Claude's tools in its own
 * process, outside this product's gate entirely. Prompting the user mid-consultation for each file
 * a reviewer wants would train them to click through prompts, which is worse than the thing it
 * would be protecting. Confinement and the path deny list still apply: they live inside the tools
 * themselves, and these are the same tool objects the assistant uses.
 *
 * ## Why it must answer when it runs out
 *
 * A specialist that spent its budget exploring and returned an error has cost a round trip and
 * given nothing. Told to answer with what it has, it returns something usable and says it was cut
 * short — which the asker can act on, or ask again with more context.
 */
export const CONSULT_MAX_STEPS = 5

/** The groups a specialist may use. Read only, and nothing that reaches outside this machine. */
const ALLOWED_GROUPS = new Set(['read'])

/**
 * Tools a specialist may call.
 *
 * Filtered by group rather than by name, so a read tool added later is available without anybody
 * remembering — and, more importantly, a tool added to a *different* group never becomes available
 * by being forgotten about here. The exclusions are the consultation tools themselves: letting a
 * specialist consult a specialist is a loop with a bill attached.
 */
export function toolsForConsultation(
  all: readonly Tool[],
  /**
   * Names allowed past the group filter, each of which **must** be approval-gated below.
   *
   * One entry today: `write_skill`, for the librarian. A name here that is not in
   * `ALWAYS_ASK_TOOLS` would put an ungated write in the one path that asks nobody, so
   * `consultBoundary.test.ts` checks that every extra is always-ask.
   */
  extra: ReadonlySet<string> = new Set<string>(),
): Tool[] {
  return all.filter(
    (tool) =>
      (ALLOWED_GROUPS.has(tool.group) || extra.has(tool.name)) &&
      tool.name !== 'ask_agent' &&
      tool.name !== ASK_CLAUDE_TOOL &&
      tool.name !== LEGACY_ASK_EXPERT_TOOL,
  )
}

export interface ConsultationResult {
  advice: string
  /** How many tool calls it made, for the log. */
  steps: number
  /** True when it hit the cap and was asked to answer with what it had. */
  truncated: boolean
}

export interface ConsultationOptions {
  /**
   * Asked before any tool in `ALWAYS_ASK_TOOLS`. Absent means such a tool is refused.
   *
   * Deliberately not on `ToolExecutionContext`: it belongs to *this* consultation, and putting it
   * on the shared context would hand an approver to every other caller of these tools.
   */
  /** Each tool call, its approval and result, for the Auditor (`ObserverHub.event`), labelled by the caller. */
  observe?: (event: ObservedEvent) => void
  approve?: (tool: Tool, args: unknown) => Promise<boolean>
  provider: ChatProvider
  prompt: string
  tools: readonly Tool[]
  definitions: readonly ToolDefinition[]
  context: ToolExecutionContext
  maxSteps?: number
  signal?: AbortSignal | undefined
  /** Reports each lookup, so a consultation is not a silent gap in the log. */
  onStep?: (name: string) => void
  /**
   * Tokens spent on each request, for the work's token record (agentic workspace) and the usage dashboard: the
   * provider's count when it reports one, else an estimate from the characters sent and received.
   */
  onUsage?: (counted: { inputTokens: number; outputTokens: number; cachedTokens?: number; estimated: boolean }) => void
}

export async function runConsultation(options: ConsultationOptions): Promise<ConsultationResult> {
  const limit = options.maxSteps ?? CONSULT_MAX_STEPS
  const messages: ChatMessage[] = [{ role: 'user', content: options.prompt }]
  const byName = new Map(options.tools.map((tool) => [tool.name, tool]))

  let steps = 0
  for (;;) {
    const atCap = steps >= limit
    let text = ''
    let call: { id: string; name: string; arguments: string } | undefined
    let reported: { inputTokens: number; outputTokens: number; cachedTokens?: number } | undefined

    for await (const chunk of options.provider.streamChat(messages, {
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
      /*
       * The tools are withdrawn on the final pass, not merely discouraged.
       *
       * A model asked politely to stop looking things up will sometimes look one more thing up,
       * and then there is no turn left to answer in. Removing them makes answering the only
       * available move.
       */
      ...(atCap || options.definitions.length === 0 ? {} : { tools: [...options.definitions] }),
    })) {
      if (chunk.type === 'text') text += chunk.text
      else if (chunk.type === 'toolCall' && call === undefined) {
        call = {
          id: chunk.toolCall.id,
          name: chunk.toolCall.name,
          arguments: chunk.toolCall.arguments,
        }
      } else if (chunk.type === 'usage') {
        reported = {
          inputTokens: chunk.inputTokens,
          outputTokens: chunk.outputTokens ?? 0,
          ...(chunk.cachedTokens !== undefined ? { cachedTokens: chunk.cachedTokens } : {}),
        }
      } else if (chunk.type === 'error') {
        throw new Error(chunk.error)
      }
    }
    if (options.onUsage !== undefined) {
      if (reported !== undefined) options.onUsage({ ...reported, estimated: false })
      else {
        const sent = JSON.stringify(messages).length
        const received = text.length + (call !== undefined ? call.name.length + call.arguments.length : 0)
        options.onUsage({ inputTokens: Math.ceil(sent / 4), outputTokens: Math.ceil(received / 4), estimated: true })
      }
    }

    if (call === undefined) return { advice: text, steps, truncated: atCap && steps > 0 }

    messages.push({ role: 'assistant', content: text, toolCalls: [call] })
    options.onStep?.(call.name)
    steps += 1

    messages.push({ role: 'tool', toolCallId: call.id, content: await runConsultTool(call.name, call.arguments, byName, options) })

    if (steps >= limit) {
      messages.push({
        role: 'user',
        content:
          'That is all the looking up you can do. Answer now with what you have, and say plainly ' +
          'what you could not check.',
      })
    }
  }
}

/**
 * One tool call a specialist made, run under the consultation's rules, answered as the text it is shown. Shared by
 * `runConsultation` and the Rust specialist processes (`roleProcess.ts`), so the two cannot disagree about what
 * runs unasked: reads, and nothing else; every other tool goes to `approve` - the user's approval gate - and is
 * refused when there is nobody to ask. Failures are answers too: "that file is not there" is often what it needed.
 */
export async function runConsultTool(
  name: string,
  argumentsText: string,
  byName: ReadonlyMap<string, Tool>,
  options: Pick<ConsultationOptions, 'approve' | 'context' | 'observe'>,
): Promise<string> {
  const content = await runConsultToolInner(name, argumentsText, byName, options)
  options.observe?.({ kind: 'toolResult', at: Date.now(), tool: name, ok: !/^(That failed:|You have no "|The user did not approve|Those arguments are not valid)/.test(content), text: content })
  return content
}

async function runConsultToolInner(
  name: string,
  argumentsText: string,
  byName: ReadonlyMap<string, Tool>,
  options: Pick<ConsultationOptions, 'approve' | 'context' | 'observe'>,
): Promise<string> {
  options.observe?.({ kind: 'toolCall', at: Date.now(), tool: name, args: argumentsText })
  const tool = byName.get(name)
  if (tool === undefined) {
    // A specialist reaching for a tool it lacks has misjudged what it has: said so, with what it can use.
    return `You have no "${name}". You can use: ${[...byName.keys()].join(', ') || 'nothing here'}. Anything else, recommend and the assistant will do it.`
  }
  try {
    const parsed = tool.parametersSchema.safeParse(JSON.parse(argumentsText || '{}'))
    /*
     * Anything that is not a plain read is asked about. The group is the honest test: the consultation filter
     * admits `read` and nothing else, so any other group arrived through an explicit extra and is privileged by
     * definition - a tool added to the read group later stays free, one added anywhere else is gated. With no
     * approver it is refused, the direction `requestPathAccess` fails in when there is nobody to answer.
     */
    const free = tool.group === 'read' && !ALWAYS_ASK_TOOLS.has(tool.name)
    const permitted = free || (options.approve !== undefined && (await options.approve(tool, parsed.data)))
    // The approval itself is recorded by the gate (`approveForAgent` -> the loop's onApproval path) only for the chat's
    // agent; a specialist's is said here, so the record shows who was refused or allowed what.
    if (!free) options.observe?.({ kind: 'approval', at: Date.now(), tool: tool.name, decision: permitted ? 'approved' : 'denied', preview: argumentsText })
    const result = !permitted
      ? { content: `The user did not approve ${tool.name}. Say what you would have done and why, and let the assistant put it to them instead.` }
      : parsed.success
        ? await tool.execute(parsed.data as never, options.context)
        : { content: `Those arguments are not valid: ${parsed.error.issues.map((i) => i.message).join('; ')}` }
    return String(result.content)
  } catch (error) {
    // A failed lookup is information, not the end of the consultation.
    return `That failed: ${error instanceof Error ? error.message : String(error)}`
  }
}
