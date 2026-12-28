import type { ReactElement } from 'react'

import type { HostToUiMessage, ToolCallSummary } from '@light-code/core/browser'

import { CheckIcon, CrossIcon, SpinnerIcon } from './icons.js'
import { MarkdownView } from './MarkdownView.js'
import { colors, fontFamily, fs } from './theme.js'

export type WebChatProgressState = Omit<Extract<HostToUiMessage, { type: 'webChatProgress' }>, 'type'>

/** "45 s", "12 min 5 s". */
function took(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? `${String(seconds)} s` : `${String(Math.floor(seconds / 60))} min ${String(seconds % 60)} s`
}

/**
 * A consultation of the web chat, always open in the chat (asked for: "make the ask web chat interaction be always
 * visible in the chat"): what was sent, whole, and the answer - as it is written while the call runs, and afterwards.
 * An ordinary tool block hides both behind a click.
 */
export function WebChatExchange(props: { toolCall: ToolCallSummary; progress?: WebChatProgressState | undefined }): ReactElement {
  const { toolCall, progress } = props
  const pending = toolCall.result === undefined
  const failed = toolCall.isError === true
  const question = toolCall.webChat?.question || progress?.question || ''
  const answer = pending ? progress?.text : toolCall.webChat?.answer
  // Not an answer: still thinking when the wait ran out, turned down, or an error. Said in the result's own words.
  const said = !pending && answer === undefined ? toolCall.result : undefined
  const status = !pending
    ? undefined
    : progress === undefined
      ? 'waiting for you to approve it, or being sent'
      : progress.phase === 'queued'
        ? `waiting for another chat's question to finish (${took(progress.elapsedMs)})`
        : `${progress.phase === 'attaching' ? 'attaching the files' : progress.phase === 'answering' ? 'writing its answer' : 'thinking'} (${took(progress.elapsedMs)})`

  return (
    <div
      className="lc-in-left"
      data-testid="web-chat-exchange"
      style={{
        margin: '6px 10px 6px 40px',
        borderRadius: 10,
        border: `1px solid ${failed ? colors.error : colors.border}`,
        padding: '8px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        fontFamily,
        fontSize: fs(12),
        color: colors.foreground,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <strong>{question.length > 0 ? 'Asked the web chat' : "Reading the web chat's answer"}</strong>
        {status !== undefined && (
          <span role="status" style={{ color: colors.muted, fontSize: fs(11) }}>
            {status}
          </span>
        )}
        <span
          title={pending ? 'Running' : failed ? 'Failed' : 'Done'}
          aria-label={pending ? 'Running' : failed ? 'Failed' : 'Done'}
          style={{ display: 'flex', marginLeft: 'auto', color: failed ? colors.error : pending ? colors.muted : 'var(--vscode-testing-iconPassed, #3fb950)' }}
        >
          {pending ? <SpinnerIcon /> : failed ? <CrossIcon /> : <CheckIcon />}
        </span>
      </div>
      {question.length > 0 && (
        <div className="lc-scroll" data-testid="web-chat-question" style={{ maxHeight: 180, overflowY: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: colors.muted, borderLeft: `2px solid ${colors.border}`, paddingLeft: 8 }}>
          {question}
        </div>
      )}
      {toolCall.webChat?.files !== undefined && <div style={{ color: colors.muted, wordBreak: 'break-word' }}>With {toolCall.webChat.files.join(', ')}</div>}
      {answer !== undefined && answer.length > 0 && (
        <div data-testid="web-chat-answer" data-copy-root="" style={{ wordBreak: 'break-word' }}>
          <MarkdownView text={answer} />
        </div>
      )}
      {said !== undefined && <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', ...(failed ? { color: colors.error } : {}) }}>{said}</div>}
    </div>
  )
}
