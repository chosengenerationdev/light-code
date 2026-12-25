import { WebChatExchange, type WebChatProgressState } from './WebChatExchange.js'
import { Chart } from './charts/Chart.js'
import { Diagram } from './diagrams/Diagram.js'
import type { LearnedEntry, ToolCallSummary, TranscriptEntry } from '@light-code/core/browser'
import { useRef, useState, type ReactElement } from 'react'
import { MessageActions, type MessageFeedback } from './MessageActions.js'
import {
  AgentIcon,
  CheckIcon,
  ChevronIcon,
  CrossIcon,
  ExpertIcon,
  SpinnerIcon,
  UserIcon,
} from './icons.js'
import { MarkdownView } from './MarkdownView.js'
import { LocalImage } from './images/localImages.js'
import { agentColors, colors, fontFamily, fs } from './theme.js'

/**
 * A `TranscriptEntry` plus the one piece of state that only exists live. Defined as an
 * extension of the shared protocol type rather than a parallel shape, so a restored task
 * renders through exactly the same path as a streaming one.
 */
export type DisplayMessage =
  | (Extract<TranscriptEntry, { kind: 'text' }> & {
      /** True while an assistant message is still streaming in. */
      pending?: boolean
    })
  | (Extract<TranscriptEntry, { kind: 'reasoning' }> & { pending?: boolean })
  | (Extract<TranscriptEntry, { kind: 'tool' }> & {
      /** The web chat's answer so far, while this call waits for it. */
      webChatProgress?: WebChatProgressState
    })
  /*
   * A chart and its failure, both derived from the `show_chart` call in the transcript. Neither
   * is stored: they come back out of the messages on reload, like everything else here.
   */
  | Extract<TranscriptEntry, { kind: 'chart' }>
  | Extract<TranscriptEntry, { kind: 'chartError' }>
  /* A diagram and its failure, derived from `show_diagram` the same way. */
  | Extract<TranscriptEntry, { kind: 'diagram' }>
  | Extract<TranscriptEntry, { kind: 'diagramError' }>
  /* The Anti Hallucinator's note as the agent received it - shown as the reviewer's, never as yours. */
  | Extract<TranscriptEntry, { kind: 'observerNote' }>
  /* Pictures from show_image or returned by a tool, drawn on the assistant's side. */
  | Extract<TranscriptEntry, { kind: 'image' }>
  /* What the agent learned with `learn`, with Undo; `undone` once taken back. */
  | (Extract<TranscriptEntry, { kind: 'learned' }> & { undone?: boolean })

export interface MessageListProps {
  messages: DisplayMessage[]
  error: string | undefined
  /** Reply and reaction controls. Absent, messages render without them. */
  feedback?: MessageFeedback | undefined
  /** Undo on a "Learned" line. Absent, the line shows without it. */
  onUndoLearning?: ((learning: LearnedEntry) => void) | undefined
}

/**
 * A chat bubble, sided like a messaging app: the assistant on the left, you on the right.
 *
 * The side does the work the old "Assistant" / "You" labels did, which is why there is no
 * label — who said what is legible from across the room. The avatar stays because a wall of
 * bubbles with no anchor is harder to skim than it looks, and it carries the expert marker.
 *
 * `maxWidth: 85%` is what makes it read as a conversation rather than as full-width blocks
 * with a tint; a bubble that spans the pane has no side.
 */
/**
 * What to call whoever informed a reply.
 *
 * **Not "expert" when the role is missing.** That was the fallback, and it turned a dropped field
 * into a confident false statement: every reply read "informed by expert" whoever had actually
 * answered, which is exactly how the drop went unnoticed. A name this cannot know is left
 * unnamed — the same rule invariant 8 applies to an approval prompt, and the one
 * `search_codebase` applies to a hit it cannot place.
 */
function describeInformer(role: string | undefined): string {
  return role === undefined || role === 'unknown' ? 'a specialist' : role
}

/**
 * When a message was said, short: the time today, "Yesterday 14:05", a date this year, or the full date. Asked for:
 * "add date and time stamp in messages". The full date and time is on hover.
 */
export function messageTime(at: number, now: number = Date.now()): { short: string; full: string } {
  const when = new Date(at)
  const today = new Date(now)
  const time = when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  const full = when.toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const startOf = (d: Date): number => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(today) - startOf(when)) / 86_400_000)
  if (days === 0) return { short: time, full }
  if (days === 1) return { short: `Yesterday ${time}`, full }
  const date = when.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(when.getFullYear() !== today.getFullYear() ? { year: 'numeric' } : {}) })
  return { short: `${date} ${time}`, full }
}

function TextBlock(props: {
  role: 'user' | 'assistant'
  content: string
  /** When it was said; absent on chats saved before times were kept. */
  at?: number | undefined
  expertInformed?: boolean | undefined
  /** Which specialist informed it. Absent falls back to the neutral expert family. */
  informedBy?: string | undefined
  /** Marks the newest user message, so Chat can tell whether it is still on screen. */
  isLatestPrompt?: boolean
  /** Offered on a finished assistant reply only: a half-streamed one is not a thing to point at yet. */
  actions?: { key: string; feedback: MessageFeedback } | undefined
  /** Pictures the user attached (`data:` URIs), shown in the bubble they were sent with. */
  images?: string[] | undefined
}): ReactElement {
  const isAssistant = props.role === 'assistant'
  const bubbleRef = useRef<HTMLDivElement>(null)
  const informed = agentColors(props.informedBy)

  const avatar = (
    <span
      title={isAssistant ? 'Assistant' : 'You'}
      aria-label={isAssistant ? 'Assistant' : 'You'}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 22,
        height: 22,
        borderRadius: '50%',
        flexShrink: 0,
        marginTop: 2,
        // The assistant wears the accent; you get the editor's own surface. Reinforces the
        // side rather than competing with it.
        background: isAssistant ? colors.accentGradient : colors.secondaryButtonBackground,
        color: isAssistant ? colors.accentContrast : colors.muted,
        border: isAssistant ? 'none' : `1px solid ${colors.border}`,
      }}
    >
      {isAssistant ? <AgentIcon size={12} /> : <UserIcon size={12} />}
    </span>
  )

  return (
    <div
      className={isAssistant ? 'lc-in-left' : 'lc-in-right'}
      {...(props.isLatestPrompt === true ? { 'data-lc-latest-prompt': 'true' } : {})}
      style={{
        display: 'flex',
        gap: 8,
        margin: '8px 10px',
        // Reversed for you, so the avatar sits on the outside on both sides.
        flexDirection: isAssistant ? 'row' : 'row-reverse',
        alignItems: 'flex-start',
      }}
    >
      {avatar}
      <div
        style={{
          maxWidth: '85%',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: isAssistant ? 'flex-start' : 'flex-end',
        }}
      >
      <div
        ref={bubbleRef}
        className="lc-bubble"
        style={{
          maxWidth: '100%',
          padding: '8px 12px',
          background: isAssistant ? colors.assistantBubble : colors.accentGradient,
          color: isAssistant ? colors.foreground : colors.accentContrast,
          // The squared-off corner points at the speaker — the tail, without drawing one.
          borderRadius: isAssistant ? '14px 14px 14px 4px' : '14px 14px 4px 14px',
          boxShadow: isAssistant ? 'none' : `0 1px 8px ${colors.accentRing}`,
          /*
           * Only the user's side keeps `pre-wrap`. An assistant reply is rendered markdown, and
           * each block sets its own spacing — leaving it here would double every blank line.
           */
          ...(isAssistant ? {} : { whiteSpace: 'pre-wrap' as const }),
          wordBreak: 'break-word',
          fontFamily,
        }}
      >
        {/*
         * A marker, not a costume. These are the *primary* model's words, written after it
         * consulted the expert — so the message keeps its own bubble and gains a small
         * attribution line. Painting it in Claude's colour would claim Claude wrote it.
         */}
        {props.expertInformed === true && (
          <span
            title={`Written after consulting the ${describeInformer(props.informedBy)}. These are not that model's words — expand the consultation above for those.`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              marginBottom: 5,
              fontSize: fs(10),
              letterSpacing: 0.2,
              padding: '1px 6px 1px 4px',
              borderRadius: 8,
              /*
               * The specialist's own colour, not the expert's.
               *
               * The chip says *who* the primary model listened to, and with five of them a single
               * colour makes a review and a test plan look like the same voice. It stays a marker
               * rather than a costume: the bubble is still the assistant's, because these are the
               * primary model's words written *after* advice, and painting the whole message
               * would claim the specialist wrote it.
               */
              background: isAssistant ? informed.soft : 'rgba(255, 255, 255, 0.18)',
              color: isAssistant ? informed.edge : colors.accentContrast,
            }}
          >
            <ExpertIcon size={11} />
            informed by {describeInformer(props.informedBy)}
          </span>
        )}
        {/*
         * Rendered for the assistant, left alone for you.
         *
         * Formatting what the user typed would be surprising: they can see their own message
         * and did not ask for their asterisks to disappear. The model, on the other hand,
         * writes markdown whether or not anything renders it.
         */}
        {(props.images ?? []).length > 0 && (
          <span data-lc-sent-images="" style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: props.content.length > 0 ? 6 : 0, whiteSpace: 'normal' }}>
            {(props.images ?? []).map((src, index) => (
              <span key={index} style={{ width: 140, maxWidth: '100%' }}>
                <LocalImage src={src} alt={`Attached picture ${String(index + 1)}`} maxHeight={110} />
              </span>
            ))}
          </span>
        )}
        {isAssistant ? <MarkdownView text={props.content} /> : props.content}
        {props.actions !== undefined && (
          <MessageActions
            messageKey={props.actions.key}
            content={props.content}
            source="message"
            containerRef={bubbleRef}
            feedback={props.actions.feedback}
          />
        )}
      </div>
      {props.at !== undefined && (
        <time
          dateTime={new Date(props.at).toISOString()}
          title={messageTime(props.at).full}
          data-lc-message-time=""
          style={{ fontSize: fs(10), color: colors.muted, margin: '2px 6px 0', userSelect: 'none' }}
        >
          {messageTime(props.at).short}
        </time>
      )}
      </div>
    </div>
  )
}

const monospace = 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))'

/**
 * Shows the literal tool name, arguments, and result — ground truth, never the model's
 * description of what it intends to do (invariant 8). Collapsed by default to keep the
 * transcript readable; this is a visibility surface, not the Phase 4 approval gate.
 */
function ToolBlock(props: {
  toolCall: ToolCallSummary
  expertInformed?: boolean | undefined
}): ReactElement {
  const [expanded, setExpanded] = useState(false)
  const { toolCall } = props
  const pending = toolCall.result === undefined
  /*
   * Decided by the host, not here.
   *
   * `arguments` is a *display* string, so the role could not be read back out of it even if this
   * wanted to — and a second derivation is how the live path and a restored transcript come to
   * disagree, which is exactly what happened with charts.
   */
  const isConsultation = toolCall.consultingRole !== undefined
  const voice = agentColors(toolCall.consultingRole)

  /*
   * A consultation is the one block whose *result* is another model's words, so it is the one
   * block that gets the expert's colour rather than Light Code's. Everything else here —
   * including a tool call that merely followed the expert's advice — stays neutral, because
   * dressing the primary model's own work in Claude's colour would misattribute it.
   */
  const edge =
    toolCall.isError === true ? colors.error : isConsultation ? voice.edge : colors.border

  return (
    <div
      className="lc-in-left"
      style={{
        // Indented to the width of an avatar plus its gap, so tool activity lines up under
        // the assistant's bubbles rather than starting a third column.
        margin: '6px 10px 6px 40px',
        borderRadius: 10,
        border: `1px solid ${edge}`,
        background: isConsultation ? voice.soft : pending ? colors.accentSoft : 'transparent',
        ...(isConsultation ? { boxShadow: `0 0 0 3px ${voice.soft}` } : {}),
        overflow: 'hidden',
        transition: 'background-color 190ms ease',
      }}
    >
      <button
        type="button"
        className="lc-btn"
        aria-expanded={expanded}
        title={expanded ? 'Hide details' : 'Show details'}
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          width: '100%',
          padding: '6px 10px',
          background: 'transparent',
          border: 'none',
          color: colors.foreground,
          cursor: 'pointer',
          fontFamily,
          fontSize: fs(12),
          textAlign: 'left',
        }}
      >
        <span
          style={{
            display: 'flex',
            color: colors.muted,
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform 190ms cubic-bezier(0.22, 0.85, 0.28, 1)',
          }}
        >
          <ChevronIcon />
        </span>
        {/* The consultation itself gets the expert mark; work that merely followed one gets
            it in a quieter position, so the two are distinguishable. */}
        {isConsultation && (
          <span
            title="Expert consultation — answered by Claude"
            aria-label="Expert consultation, answered by Claude"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              borderRadius: '50%',
              flexShrink: 0,
              background: voice.gradient,
              color: voice.contrast,
            }}
          >
            <ExpertIcon size={11} />
          </span>
        )}
        <span style={{ fontFamily: monospace, color: isConsultation ? voice.edge : undefined }}>
          {toolCall.name}
        </span>
        {/*
          What the call is for, beside the name.

          A bare tool name says what happened and nothing about why, and most models emit no
          assistant text alongside a call - so the transcript read as a list of verbs. This is the
          model's own stated reason, shown in the collapsed row where it is actually useful.

          Truncated rather than wrapped: the row is a heading, and a model that writes a paragraph
          here should not push the status icon off the end. The full text is the title.
        */}
        {toolCall.why !== undefined && (
          <span
            title={toolCall.why}
            style={{
              color: colors.muted,
              fontFamily,
              fontSize: fs(11),
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {toolCall.why}
          </span>
        )}
        {!isConsultation && props.expertInformed === true && (
          <span
            title="Following expert advice"
            aria-label="Following expert advice"
            style={{ display: 'flex', color: colors.expert }}
          >
            <ExpertIcon size={12} />
          </span>
        )}
        {/* Status as an icon; the word is the tooltip. */}
        <span
          title={pending ? 'Running' : toolCall.isError === true ? 'Failed' : 'Done'}
          aria-label={pending ? 'Running' : toolCall.isError === true ? 'Failed' : 'Done'}
          style={{
            display: 'flex',
            marginLeft: 'auto',
            color:
              toolCall.isError === true
                ? colors.error
                : pending
                  ? colors.muted
                  : 'var(--vscode-testing-iconPassed, #3fb950)',
          }}
        >
          {pending ? <SpinnerIcon /> : toolCall.isError === true ? <CrossIcon /> : <CheckIcon />}
        </span>
      </button>
      {expanded && (
        <div style={{ padding: '0 10px 8px', fontSize: fs(12), fontFamily: monospace }}>
          <div style={{ color: colors.muted, marginBottom: 2 }}>Arguments</div>
          <pre style={{ margin: '0 0 8px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {toolCall.arguments}
          </pre>
          {toolCall.result !== undefined && (
            <>
              <div
                style={{ color: isConsultation ? colors.expert : colors.muted, marginBottom: 2 }}
              >
                {isConsultation ? "Claude's answer" : 'Result'}
              </div>
              <pre
                className={isConsultation ? 'lc-scroll' : undefined}
                style={{
                  margin: 0,
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: 300,
                  overflowY: 'auto',
                  // The one pane in the product containing another model's prose verbatim, so
                  // it is ruled off in that model's colour rather than left looking like ours.
                  ...(isConsultation
                    ? {
                        borderLeft: `2px solid ${colors.expert}`,
                        paddingLeft: 8,
                        fontFamily: fontFamily,
                        fontSize: fs(12),
                      }
                    : {}),
                }}
              >
                {toolCall.result}
              </pre>
            </>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The model's own reasoning, where the provider exposes it: DeepSeek's `reasoning_content`,
 * Anthropic's `thinking`, Gemini's thought parts.
 *
 * Collapsed by default and visually quieter than the answer, because it is working-out
 * rather than output — useful when you want to know *why* it did something, noise when you
 * do not. Expanding is sticky per block, so a long trace does not force scrolling past it.
 */
function ReasoningBlock(props: {
  content: string
  pending?: boolean | undefined
  actions?: { key: string; feedback: MessageFeedback } | undefined
}): ReactElement {
  const [expanded, setExpanded] = useState(false)
  const thinkingRef = useRef<HTMLPreElement>(null)

  return (
    <div className="lc-in-left" style={{ margin: '4px 10px 4px 40px' }}>
      <button
        type="button"
        className="lc-btn"
        aria-expanded={expanded}
        title={expanded ? 'Hide the reasoning' : 'Show the reasoning'}
        onClick={() => setExpanded(!expanded)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: 'none',
          borderRadius: 6,
          color: colors.muted,
          cursor: 'pointer',
          padding: '2px 6px 2px 2px',
          fontFamily,
          fontSize: fs(11),
          fontStyle: 'italic',
        }}
      >
        <span
          style={{
            display: 'flex',
            transform: expanded ? 'rotate(90deg)' : 'none',
            transition: 'transform 190ms cubic-bezier(0.22, 0.85, 0.28, 1)',
          }}
        >
          <ChevronIcon />
        </span>
        <span>{props.pending === true ? 'Thinking…' : 'Thought process'}</span>
      </button>
      {expanded && (
        <pre
          ref={thinkingRef}
          style={{
            margin: '2px 0 0 14px',
            padding: 8,
            borderLeft: `2px solid ${colors.border}`,
            color: colors.muted,
            fontFamily: monospace,
            fontSize: fs(11),
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            maxHeight: 320,
            overflowY: 'auto',
          }}
        >
          {props.content}
        </pre>
      )}
      {/* Only once it can be read: reacting to thinking you have not seen is a guess. */}
      {expanded && props.pending !== true && props.actions !== undefined && (
        <div style={{ marginLeft: 14 }}>
          <MessageActions
            messageKey={props.actions.key}
            content={props.content}
            source="reasoning"
            containerRef={thinkingRef}
            feedback={props.actions.feedback}
          />
        </div>
      )}
    </div>
  )
}

/** Pictures shown to the user: the assistant's side of the chat, each with its caption, from a tool when one sent them. */
function ShownImages(props: { images: { src: string; caption?: string; skill?: string }[]; from?: string | undefined }): ReactElement {
  return (
    <div className="lc-in-left" data-lc-shown-images="" style={{ margin: '8px 10px 8px 40px', maxWidth: 'calc(100% - 50px)' }}>
      {props.from !== undefined && <div style={{ color: colors.muted, fontSize: fs(10), marginBottom: 2 }}>From {props.from}</div>}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {props.images.map((image, index) => (
          <LocalImage key={index} src={image.src} {...(image.caption !== undefined ? { caption: image.caption, alt: image.caption } : {})} {...(image.skill !== undefined ? { skill: image.skill } : {})} />
        ))}
      </div>
    </div>
  )
}

export function MessageList(props: MessageListProps): ReactElement {
  /*
   * The newest user message, marked so `Chat` can observe whether it has scrolled away. Found
   * by index rather than by a flag on the message, because `DisplayMessage` is the shared
   * transcript shape and a rendering concern has no business in it.
   */
  let latestPromptIndex = -1
  for (let index = props.messages.length - 1; index >= 0; index--) {
    const message = props.messages[index]
    if (message?.kind === 'text' && message.role === 'user') {
      latestPromptIndex = index
      break
    }
  }

  return (
    <div role="log" aria-live="polite">
      {props.messages.map((message, index) =>
        message.kind === 'tool' && (message.toolCall.webChat !== undefined || message.webChatProgress !== undefined) ? (
          <WebChatExchange key={index} toolCall={message.toolCall} progress={message.webChatProgress} />
        ) : message.kind === 'tool' ? (
          <ToolBlock
            key={index}
            toolCall={message.toolCall}
            expertInformed={message.expertInformed}
          />
        ) : message.kind === 'image' ? (
          <ShownImages key={index} images={message.images} from={message.from} />
        ) : message.kind === 'learned' ? (
          <LearnedLine key={index} learning={message.learning} undone={message.undone === true} onUndo={props.onUndoLearning} />
        ) : message.kind === 'diagram' ? (
          <Diagram key={index} diagram={message.diagram} />
        ) : message.kind === 'diagramError' ? (
          /* Said rather than skipped, for the reason the chart failure is. */
          <div key={index} style={{ color: colors.error, fontSize: fs(11), margin: '8px 0' }}>
            The diagram could not be drawn: {message.message}
          </div>
        ) : message.kind === 'chart' ? (
          <Chart key={index} chart={message.chart} />
        ) : message.kind === 'chartError' ? (
          /*
           * Said rather than skipped.
           *
           * A refused chart leaves the model believing it drew something, so a silent gap would
           * make the conversation read as though a picture were on screen. The reason is shown
           * because it is almost always a fixable mistake — a series that does not line up with
           * its categories — and naming it is what lets the next attempt be right.
           */
          <div
            key={index}
            style={{
              border: `1px solid ${colors.border}`,
              borderRadius: 6,
              padding: 10,
              margin: '8px 0',
              fontSize: fs(11),
              color: colors.muted,
            }}
          >
            <strong style={{ color: colors.foreground }}>Chart not drawn.</strong> {message.message}
          </div>
        ) : message.kind === 'observerNote' ? (
          <div
            key={index}
            style={{
              borderLeft: `3px solid ${colors.expert}`,
              padding: '6px 10px',
              margin: '8px 0',
              fontSize: fs(11),
              color: colors.muted,
              whiteSpace: 'pre-wrap',
            }}
          >
            <strong style={{ color: colors.foreground }}>{message.from ?? 'Anti Hallucinator'}</strong> (sent to the agent, not from you)
            {'\n'}
            {message.from !== undefined ? message.content.split('\n').slice(1).join('\n').trim() : observerNoteBody(message.content)}
          </div>
        ) : message.kind === 'reasoning' ? (
          <ReasoningBlock
            key={index}
            content={message.content}
            pending={message.pending}
            actions={props.feedback === undefined ? undefined : { key: String(index), feedback: props.feedback }}
          />
        ) : (
          <TextBlock
            key={index}
            role={message.role}
            content={message.content}
            at={message.at}
            expertInformed={message.expertInformed}
            informedBy={message.informedBy}
            images={message.images}
            isLatestPrompt={index === latestPromptIndex}
            actions={
              props.feedback !== undefined && message.role === 'assistant' && message.pending !== true
                ? { key: String(index), feedback: props.feedback }
                : undefined
            }
          />
        ),
      )}
      {props.error !== undefined && (
        <div
          role="alert"
          className="lc-fade-up"
          style={{
            padding: '8px 12px',
            margin: '6px 10px 6px 40px',
            borderRadius: 10,
            border: `1px solid ${colors.error}`,
            color: colors.error,
            fontFamily,
            fontSize: fs(12),
          }}
        >
          {props.error}
        </div>
      )}
    </div>
  )
}

/** The note's points without its framing lines: the label above already says who it is from. */
function observerNoteBody(content: string): string {
  const lines = content.split('\n')
  return lines.filter((line) => line.startsWith('- ')).join('\n') || content
}

/**
 * What the agent learned, as one line in the chat (asked for: "No prompt, shown in chat"): it asks nobody before keeping
 * a learning, so this is where the user sees it and can take it back. Settings -> Project -> Memory lists them all.
 */
function LearnedLine(props: { learning: LearnedEntry; undone: boolean; onUndo?: ((learning: LearnedEntry) => void) | undefined }): ReactElement {
  const { learning, undone } = props
  const where = learning.scope === 'codebase' ? 'this codebase' : 'everywhere'
  return (
    <div
      data-testid="learned-line"
      style={{
        display: 'flex',
        alignItems: 'baseline',
        gap: 8,
        margin: '6px 0',
        padding: '4px 8px',
        borderLeft: `3px solid ${colors.accent}`,
        fontSize: fs(12),
        color: undone ? colors.muted : colors.foreground,
      }}
    >
      <span style={{ flex: 1, textDecoration: undone ? 'line-through' : undefined }}>
        <strong>{learning.added ? 'Learned' : 'Already learned'}</strong> <span style={{ color: colors.muted }}>({where})</span>: {learning.text}
      </span>
      {undone ? (
        <span style={{ color: colors.muted, fontSize: fs(11) }}>Taken back</span>
      ) : learning.added && props.onUndo !== undefined ? (
        <button
          type="button"
          title="Forget this - the agent will not be reminded of it again"
          onClick={() => props.onUndo?.(learning)}
          style={{ background: 'transparent', border: `1px solid ${colors.border}`, borderRadius: 4, color: colors.foreground, cursor: 'pointer', fontSize: fs(11), padding: '1px 8px' }}
        >
          Undo
        </button>
      ) : null}
    </div>
  )
}
