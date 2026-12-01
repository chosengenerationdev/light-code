/**
 * Tool calls a model wrote into its reply as text, because the server's tool-call parser did not turn them into
 * function calls.
 *
 * Asked for: GLM, Kimi and Qwen making better use of Light Code. All three are self-hosted behind vLLM or SGLang,
 * where tool calling works only when the server was started with the right parser for the model (`--tool-call-parser
 * hermes` / `glm45` / `kimi_k2`) - and a server started with the wrong one, or none, returns the model's own markup as
 * ordinary text. That used to read as the model describing a step and stopping: the reply ended, nothing ran, and the
 * user had to say "go on". Each family's markup is recognised here and turned back into the call it was:
 *
 * - **Qwen / Hermes**: `<tool_call>{"name": "...", "arguments": {...}}</tool_call>`
 * - **GLM 4.5 and later**: `<tool_call>name<arg_key>k</arg_key><arg_value>v</arg_value>...</tool_call>`
 * - **Kimi K2**: `<|tool_calls_section_begin|><|tool_call_begin|>functions.name:0<|tool_call_argument_begin|>{...}<|tool_call_end|>...`
 *
 * Only when the stream produced **no** function call, and only for a name among the tools offered on that request -
 * so ordinary text that happens to mention `<tool_call>` is never run, and a request without tools is untouched. What
 * comes out is an ordinary tool call: the approval gate shows it and decides, exactly as for one the server parsed.
 */
import type { StreamChunk, ToolCall } from './types.js'

export interface RecoveredCall {
  name: string
  arguments: string
}

/** Every recognisable call in `text` whose name is in `names`, in order. Arguments come back as JSON text. */
export function recoverTextToolCalls(text: string, names: ReadonlySet<string>): RecoveredCall[] {
  if (names.size === 0) return []
  const found: RecoveredCall[] = []
  const accept = (name: string, args: Record<string, unknown> | undefined): void => {
    const clean = name.trim().replace(/^functions\./, '').replace(/:\d+$/, '')
    if (args === undefined || clean.length === 0) return
    if (names.has(clean)) {
      found.push({ name: clean, arguments: JSON.stringify(args) })
      return
    }
    /*
     * A name not offered on this request, while call_tool is: most MCP and Python tools are hidden behind the
     * dispatcher (section 12) and models call them by name after search_docs. Sent through call_tool, which the loop
     * unwraps into that tool - its own approval and group - or refuses as unknown. Only a well-formed tool name.
     */
    if (names.has('call_tool') && /^[A-Za-z0-9_.-]{1,128}$/.test(clean)) {
      found.push({ name: 'call_tool', arguments: JSON.stringify({ name: clean, arguments: args }) })
    }
  }

  // Kimi K2's section markers.
  for (const match of text.matchAll(/<\|tool_call_begin\|>\s*([^<\s]+?)\s*<\|tool_call_argument_begin\|>([\s\S]*?)<\|tool_call_end\|>/g)) {
    accept(match[1] ?? '', objectFrom(match[2] ?? ''))
  }
  if (found.length > 0) return found

  for (const match of text.matchAll(/<tool_call>([\s\S]*?)<\/tool_call>/g)) {
    const inner = (match[1] ?? '').trim()
    if (inner.startsWith('{')) {
      // Qwen / Hermes: one JSON object with name and arguments (an object, or JSON text).
      const call = objectFrom(inner)
      if (call === undefined || typeof call['name'] !== 'string') continue
      const args = call['arguments'] ?? call['parameters'] ?? {}
      accept(call['name'], typeof args === 'string' ? objectFrom(args) : isObject(args) ? args : undefined)
      continue
    }
    // GLM: the name, then key/value pairs. A value that parses as JSON (a number, an object, true) is taken as such.
    const nameEnd = inner.search(/<arg_key>|\n/)
    const name = (nameEnd === -1 ? inner : inner.slice(0, nameEnd)).trim()
    const args: Record<string, unknown> = {}
    for (const pair of inner.matchAll(/<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/g)) {
      const key = (pair[1] ?? '').trim()
      if (key.length === 0) continue
      args[key] = valueFrom(pair[2] ?? '')
    }
    accept(name, args)
  }
  return found
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objectFrom(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text.trim())
    return isObject(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function valueFrom(raw: string): unknown {
  const text = raw.trim()
  if (/^(-?\d+(\.\d+)?|true|false|null|\{[\s\S]*\}|\[[\s\S]*\])$/.test(text)) {
    try {
      return JSON.parse(text) as unknown
    } catch {
      // Not JSON after all: kept as written.
    }
  }
  // A string value keeps its own whitespace inside, but not the line breaks the template puts around it.
  return raw.replace(/^\n/, '').replace(/\n$/, '')
}

/**
 * Passes a provider's stream through, and when it ends having produced text but no function call, yields the calls
 * recovered from that text before `done`. `onRecovered` reports them (the log), so a server missing its parser is
 * visible to whoever looks.
 */
export async function* withTextToolCalls(
  stream: AsyncGenerator<StreamChunk>,
  names: ReadonlySet<string>,
  onRecovered?: (calls: RecoveredCall[]) => void,
): AsyncGenerator<StreamChunk> {
  let text = ''
  let sawCall = false
  for await (const chunk of stream) {
    if (chunk.type === 'text') text += chunk.text
    if (chunk.type === 'toolCall') sawCall = true
    if (chunk.type === 'done' && !sawCall && names.size > 0 && /<tool_call>|<\|tool_call_begin\|>/.test(text)) {
      const calls = recoverTextToolCalls(text, names)
      if (calls.length > 0) {
        onRecovered?.(calls)
        for (const [index, call] of calls.entries()) {
          const toolCall: ToolCall = { id: `text_call_${String(Date.now())}_${String(index)}`, name: call.name, arguments: call.arguments }
          yield { type: 'toolCall', toolCall }
        }
      }
    }
    yield chunk
  }
}
