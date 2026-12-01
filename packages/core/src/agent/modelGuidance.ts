import { openModelFamily, type OpenModelFamily } from '../providers/families.js'
import { isGeminiModel } from '../providers/geminiCompat.js'

export { openModelFamily, type OpenModelFamily }

/**
 * A few lines for a model family whose habits differ from what the rest of the prompt assumes.
 *
 * Asked for ahead of Gemini arriving at the office: tools and documentation that Gemini uses well. The
 * prompt and the tool descriptions are written for every model; these are the places Gemini is known to
 * go its own way with function calling, each answered in its own terms.
 *
 * Then asked for again for the open models self-hosted at the office - GLM, Kimi and Qwen ("optimize so that
 * GLM 5.3, Kimi and Qwen can make better use of it"). They are served by vLLM or SGLang, whose tool-call parsers
 * turn the model's own markup into function calls; their known slips are writing the markup into the reply,
 * stopping after saying what they will do, losing exact text in apply_diff, and long thinking that repeats the
 * plan. The section names those, nothing else. `openModelFamily` decides who gets it, by the model id.
 *
 * Fixed for a session (the model is), so it sits in the cached prefix without varying it.
 */
export function modelGuidance(model: string | undefined, baseUrl?: string): string | undefined {
  if (model === undefined) return undefined
  if (isGeminiModel(model, baseUrl)) return geminiGuidance()
  const family = openModelFamily(model)
  return family === undefined ? undefined : openModelGuidance(family)
}

function openModelGuidance(family: OpenModelFamily): string {
  return [
    `## Working with these tools (${family})`,
    '',
    '- Call tools only through the function-calling interface. Never write a call into your reply as',
    '  text, XML or JSON (no `<tool_call>` blocks, no `functions.read_file:0`): written out, nothing runs.',
    '- **One tool call per message.** Only the first runs; make the next after you have its result.',
    '- Use the parameter names exactly as each tool declares them. For `call_tool`, `arguments` is an',
    '  object holding the other tool\'s own parameters.',
    '- When you say you will do something, do it in the same message with a tool call. The task ends',
    '  only when you call attempt_completion; a message with no tool call ends your turn and the user',
    '  has to prompt you again.',
    '- Read a file with read_file before editing it. For apply_diff, copy the SEARCH text exactly from',
    '  the latest read_file output, without its line numbers; indentation, quotes and blank lines must match.',
    '  If an edit is refused, read the file again rather than retrying from memory.',
    '- Find files with list_files or search_files before naming them. Do not invent paths, tool names',
    '  or command options.',
    '- Keep your thinking short and do not repeat the plan in it at every step; act on it.',
  ].join('\n')
}

function geminiGuidance(): string {
  return [
    '## Working with these tools (Gemini)',
    '',
    '- Call a tool only through function calling. Never write a call out as text or as code',
    '  (no `default_api.read_file(...)`, no ```tool_code blocks): written out, nothing runs.',
    '- **One function call per response.** Only the first one runs; send the next after you have',
    '  its result. Do not plan several calls ahead and assume they ran.',
    '- Use the parameter names exactly as the tool declares them, with the declared types. A',
    '  parameter described as "JSON text" takes a JSON string - for `call_tool`, `arguments` is',
    '  the other tool\'s arguments as JSON text, for example `{"path": "src/app.ts"}`.',
    '- Read a description\'s limits ("Default: …", "Minimum …", "One of: …") as part of the schema.',
    '- When you say you will do something, do it in the same response with a function call.',
    '  The task is finished only when you call attempt_completion; a reply with no call ends your',
    '  turn and the user has to prompt you again.',
    '- For apply_diff, copy the SEARCH text exactly from the latest read_file output, without the',
    '  line numbers read_file shows. Whitespace and quotes must match.',
    '- Find files with list_files or search_files before naming them. Do not invent paths.',
  ].join('\n')
}
