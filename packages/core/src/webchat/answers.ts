/**
 * What the web chat has answered in this chat, whole and as written, so it can be put into files without the assistant
 * copying it out again (asked for: "ways for web chat to give contents that can be streamed to local agent which use
 * local tools to create documents"). Pure; the tools are in `tool.ts`.
 */

export interface CodeBlock {
  language: string
  /** A file name given on the fence line (```python report.py, ```report.md), when there is one. */
  file?: string
  content: string
}

/** The fenced blocks of a Markdown answer, in order. A block nobody closed (an answer cut short) runs to the end. */
export function codeBlocks(text: string): CodeBlock[] {
  const blocks: CodeBlock[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i += 1) {
    const open = /^(\s*)(`{3,}|~{3,})\s*(.*)$/.exec(lines[i] ?? '')
    if (open === null || (open[2]!.startsWith('`') && open[3]!.includes('`'))) continue
    const indent = open[1]!.length
    const fence = open[2]!
    const body: string[] = []
    for (i += 1; i < lines.length; i += 1) {
      const line = lines[i] ?? ''
      const close = /^\s*(`{3,}|~{3,})\s*$/.exec(line)
      if (close !== null && close[1]![0] === fence[0] && close[1]!.length >= fence.length) break
      body.push(line.slice(0, indent).trim() === '' ? line.slice(indent) : line)
    }
    const words = open[3]!.trim().split(/\s+/).filter((word) => word.length > 0)
    const named = words.map((word) => word.replace(/^(file|path|title|filename)[:=]/i, '').replace(/^["']|["']$/g, '')).find((word) => /^[\w./\\ -]+\.[A-Za-z0-9]{1,8}$/.test(word))
    const language = words[0] !== undefined && words[0] !== named ? words[0] : ''
    blocks.push({ language, ...(named !== undefined ? { file: named } : {}), content: `${body.join('\n')}\n` })
  }
  return blocks
}

/** One line on an answer: its size, and its blocks by number - what `save_web_chat_answer` takes. */
export function describeAnswer(text: string): string {
  const blocks = codeBlocks(text)
  const size = `${text.length.toLocaleString('en-US')} characters`
  if (blocks.length === 0) return size
  const listed = blocks.slice(0, 20).map((block, index) => {
    const about = [block.file, block.language, `${String(block.content.split('\n').length - 1)} lines`].filter((part) => part !== undefined && part !== '')
    return `${String(index + 1)}: ${about.join(', ')}`
  })
  return `${size}, ${String(blocks.length)} code block${blocks.length === 1 ? '' : 's'} - ${listed.join('; ')}${blocks.length > 20 ? '; …' : ''}`
}

export interface WebChatAnswer {
  question: string
  text: string
}

/** This chat's answers, newest last; the last twenty. */
export class WebChatAnswers {
  private readonly kept: WebChatAnswer[] = []

  add(answer: WebChatAnswer): void {
    this.kept.push(answer)
    if (this.kept.length > 20) this.kept.shift()
  }

  /** 1 is the latest, 2 the one before. */
  recent(back = 1): WebChatAnswer | undefined {
    return this.kept.at(-back)
  }

  get count(): number {
    return this.kept.length
  }

  clear(): void {
    this.kept.length = 0
  }
}

/** The first line of a web chat result; what follows the blank line after it is the answer (`webChatExchange`). */
export function answerHeading(model: string | undefined, text: string, note: string | undefined): string {
  return `The web chat (${model ?? 'its model'}) answered - ${describeAnswer(text)}.${note !== undefined ? ` ${note}` : ''} save_web_chat_answer writes it, or one block, to a file exactly as written.`
}

/** A web chat question with its answer, as the chat shows it. */
export interface WebChatExchange {
  question: string
  answer?: string
  /** The names of the files sent with it. */
  files?: string[]
}

/**
 * The question and answer in a tool call, when it was one to the web chat - directly, or a specialist whose seat the
 * web chat holds. The one owner of that question: a running turn and a reopened chat must show the same thing.
 */
export function webChatExchange(name: string, args: unknown, result: string | undefined): WebChatExchange | undefined {
  const given = args !== null && typeof args === 'object' ? (args as { question?: unknown; files?: unknown }) : {}
  const question = typeof given.question === 'string' ? given.question : ''
  const named = Array.isArray(given.files) ? given.files.filter((file): file is string => typeof file === 'string').map((file) => file.split(/[\\/]/).at(-1) ?? file) : []
  const files = name === 'ask_web_chat' && named.length > 0 ? { files: named } : {}
  const direct = name === 'ask_web_chat' || name === 'read_web_chat'
  const answered = result !== undefined && result.startsWith('The web chat (')
  if (!direct && !(name === 'ask_agent' && answered)) return undefined
  if (result === undefined || !answered) return { question, ...files }
  const body = result.indexOf('\n\n')
  let answer = body < 0 ? '' : result.slice(body + 2)
  if (!direct) {
    // What ask_agent adds after the specialist's words is for the assistant.
    const trailer = answer.lastIndexOf('\n\n---\n\n')
    if (trailer >= 0) answer = answer.slice(0, trailer)
  }
  return { question, answer, ...files }
}
