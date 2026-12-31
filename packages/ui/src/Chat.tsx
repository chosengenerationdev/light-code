import { SubAgentsPanel } from './SubAgentsPanel.js'
import type { LearnedEntry, SubAgentRun } from '@light-code/core/browser'
import { StartupProgress } from './StartupProgress.js'
import { IndexHealthNotice } from './IndexHealthNotice.js'
import {
  PendingToolApprovals,
  type PendingToolApprovalsProps,
} from './PendingToolApprovals.js'
import type {
  ApprovalDecision,
  CheckpointView,
  ContextUsage,
  ImageAttachmentInput,
  ProfileSummary,
  DocsIndexHealthInfo,
} from '@light-code/core/browser'
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import { ApprovalPrompt, type PendingApproval } from './approval/ApprovalPrompt.js'
import { FormPrompt, type FormFieldValue, type PendingForm } from './FormPrompt.js'
import { Composer } from './Composer.js'
import { DecisionRouteNote, type DecisionRoute } from './DecisionRouteNote.js'
import type { StageFile } from './stagedFiles.js'
import type { Complete } from './completions.js'
import { MessageList, type DisplayMessage } from './MessageList.js'
import { FeedbackBanner, type MessageFeedback } from './MessageActions.js'
import type { MessageQuote } from '@light-code/core/browser'
import { PinnedPrompt } from './PinnedPrompt.js'
import { ExpertSpend } from './ExpertSpend.js'
import { TokenBar } from './TokenBar.js'
import { WorkingIndicator } from './WorkingIndicator.js'
import { UndoIcon } from './icons.js'
import { cls, colors, iconButtonStyle, fs } from './theme.js'

/**
 * How close to the bottom still counts as "at the bottom", in pixels.
 *
 * Not zero: a streaming reply grows the container between frames, so an exact comparison
 * decides the user has scrolled away when they have not moved at all.
 */
const FOLLOW_THRESHOLD_PX = 120

export interface ChatProps {
  /** The plan for this conversation, and how to change it. See `agent/plan.ts`. */
  plan: string
  /**
   * The plan's steps with their progress, resolved by the host.
   *
   * Not derived from `plan` here: the numbering is a contract with the assistant, which is
   * given the same numbers in its prompt, so a second reading of the plan in the UI would
   * eventually light up the wrong row.
   */
  planCheckpoints: CheckpointView[]
  /**
   * Python tools waiting to be read, rendered just above the composer.
   *
   * Placed there rather than in the transcript because it is **state, not an event**: it stays
   * until somebody deals with it, and a card scrolled away with yesterday's messages would be
   * exactly as unnoticed as the Settings tab it exists to replace.
   */
  pendingTools?: PendingToolApprovalsProps | undefined
  /** Specialists that can answer, for the `#` picker. */
  directRoles: { role: string; name: string; summary: string }[]
  onSetPlan: (plan: string) => void
  messages: DisplayMessage[]
  /** Reply and reaction controls on the assistant's messages. */
  feedback?: MessageFeedback | undefined
  /** Undo on a "Learned" line in the chat. */
  onUndoLearning?: ((learning: LearnedEntry) => void) | undefined
  replyTo?: MessageQuote | undefined
  onClearReply?: () => void
  isStreaming: boolean
  error: string | undefined
  pendingApproval: PendingApproval | undefined
  /** A form the assistant is waiting on. At most one, like an approval. */
  pendingForm: PendingForm | undefined
  onSubmitForm: (id: string, values: Record<string, FormFieldValue>) => void
  onDismissForm: (id: string) => void
  canRollback: boolean
  onSend: (text: string, images: ImageAttachmentInput[]) => void
  onCancel: () => void
  onDecideApproval: (id: string, decision: ApprovalDecision) => void
  onAlwaysAllow: (id: string, scope: 'tool' | 'command' | 'folder') => void
  onRollback: () => void
  usage: ContextUsage | undefined
  onForgetLimit?: (() => void) | undefined
  learnLimits?: boolean | undefined
  onSetLearnLimits?: ((value: boolean) => void) | undefined
  /** The token bar's Compact now. */
  onCompact?: (() => void) | undefined
  autoCompact?: boolean | undefined
  onSetAutoCompact?: ((value: boolean) => void) | undefined
  autoHandoff?: boolean | undefined
  onSetAutoHandoff?: ((value: boolean) => void) | undefined
  /** What the chat is still getting ready, for the bar over the message box. */
  startupWaiting?: readonly { label: string; since: number; full?: string | undefined }[] | undefined
  /** This chat's sub-agents, shown over the message box once one has been used. */
  subAgents?: readonly SubAgentRun[] | undefined
  /** The tool and skill search index's last update, shown when it failed (`IndexHealthNotice`). */
  docsHealth?: DocsIndexHealthInfo | undefined
  onRetryDocsIndex?: () => void
  onOpenSearchSettings?: () => void
  /** Agent team with a decision model: where it sent the message (`DecisionRouteNote`). */
  decisionRoute?: DecisionRoute | undefined
  onAnswerYourself?: ((role: string) => void) | undefined
  onDismissRoute?: (() => void) | undefined
  /** Hands a file the panel cannot read to the host. */
  stageFile?: StageFile | undefined
  /** Grey suggestions while typing; absent when `composerCompletion` is off. */
  complete?: Complete | undefined
  onPickFiles?: (() => void) | undefined
  addedFiles?: { paths: string[]; nonce: number } | undefined
  prefill?: { text: string; nonce: number } | undefined
  expertSpend: {
    usd: number
    consultations: number
    unpriced: number
    usage?: number
    exhausted?: boolean
    maxSpendUsd: number
    maxConsultations: number
    overridden: boolean
  }
  supportsVision: boolean
  mentionCandidates: string[]
  mentionAnsweredFor?: string | undefined
  onQueryMentions: (query: string) => void
  profiles: ProfileSummary[]
  activeProfileId: string | undefined
  onSelectProfile: (id: string) => void
  activeProfileModels?: readonly string[] | undefined
  onSelectModel?: (profileId: string, model: string) => void
  /** Whether the provider and model above are this chat's own, and the box that says so. */
  modelForThisChat?: boolean | undefined
  onSetModelForThisChat?: (own: boolean) => void
  modelSeesImages?: boolean | undefined
  imagesSetHere?: boolean | undefined
  onSetModelImages?: (value: boolean) => void
  /** The Thinking slider's steps for the selected model, weakest first; empty or absent hides it. */
  thinkingSteps?: ('off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max')[] | undefined
  thinkingLevel?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | undefined
  onSetThinking?: (level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null) => void
  onTranscribe?: ((data: string) => Promise<{ text?: string; error?: string; tidied?: boolean }>) | undefined
  expertEnabled: boolean
  /** Waiting to be folded into the turn, passed straight to the composer. */
  queued: { text: string; images?: number }[]
  onUnqueue: (index: number) => void
  searchConnections: { id: string; label: string }[]
  activeSearchId: string | undefined
  onSelectSearch: (id: string | undefined) => void
  /**
   * Which conversation this is. Changes when a task is opened or a new one started.
   *
   * The transcript needs to know, because opening an old conversation should land at its end
   * rather than its beginning — see the scroll effects below.
   */
  conversationKey: string
}

export function Chat(props: ChatProps): ReactElement {
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  /*
   * Whether the reader was at the bottom *before* the latest change, kept from scroll events.
   *
   * Reported from Fire Code: a chat woken from sleep opened at its first message. The follow rule
   * used to measure the distance from the bottom *after* rendering - and a woken chat receives its
   * whole transcript in one message, so an empty container that was at the bottom became one that
   * was screens away, and the rule concluded the reader had scrolled up. Asking where they were
   * before the content arrived is the question the rule always meant.
   */
  const atBottomRef = useRef(true)
  const [promptOutOfView, setPromptOutOfView] = useState(false)

  /*
   * Open a conversation at its end, not its beginning.
   *
   * Reported: "when i switch between chat sessions, vertical scroll bar always goes back to
   * top, instead it should be pointing the latest chat". There was no scrolling here at all —
   * a fresh container starts at zero, so every restored transcript opened on its oldest
   * message and the newest was however many screens below.
   *
   * `useLayoutEffect`, so the jump happens before the browser paints. In an effect it would
   * paint the top first and visibly snap. `behavior: 'auto'` overrides the container's CSS
   * `scroll-behavior: smooth`, which would otherwise animate a scroll the user never asked
   * for, through the whole history, on every switch.
   */
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (root === null) return
    atBottomRef.current = true
    root.scrollTo({ top: root.scrollHeight, behavior: 'auto' })
  }, [props.conversationKey])

  /*
   * Follow new content, but only for someone already at the bottom.
   *
   * Someone who has scrolled up is reading something, and yanking them back down as a reply
   * streams in is the behaviour every chat window gets wrong once. The threshold is generous
   * because a reply can add a line between two frames.
   */
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (root === null) return
    if (atBottomRef.current) root.scrollTo({ top: root.scrollHeight, behavior: 'auto' })
  }, [props.messages, props.pendingApproval, props.pendingForm])

  /*
   * And follow growth no message announces: code highlighted after it rendered, a picture that
   * loaded, the pane itself being resized - Fire Code lays out a hidden chat at a different size
   * from the one it is shown at. Absent where the platform lacks ResizeObserver (tests).
   */
  useEffect(() => {
    const root = scrollRef.current
    const content = contentRef.current
    if (root === null || content === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current) root.scrollTo({ top: root.scrollHeight, behavior: 'auto' })
    })
    observer.observe(content)
    observer.observe(root)
    return () => observer.disconnect()
  }, [])

  const onScroll = (): void => {
    const root = scrollRef.current
    if (root === null) return
    atBottomRef.current = root.scrollHeight - root.scrollTop - root.clientHeight <= FOLLOW_THRESHOLD_PX
  }

  /** The newest thing the user asked, for the pin. */
  const latestPrompt = (() => {
    for (let index = props.messages.length - 1; index >= 0; index--) {
      const message = props.messages[index]
      if (message?.kind === 'text' && message.role === 'user') return message.content
    }
    return undefined
  })()

  /*
   * Watches whether the newest user message is still on screen.
   *
   * An observer rather than scroll arithmetic: `scroll` fires continuously and would need
   * measuring on every frame, while this reports only the transition that matters. Scoped to
   * the scroll container as root, so it answers "visible in the transcript" rather than
   * "visible in the window", which differ the moment the panel is short.
   *
   * Re-established whenever the message list changes, because the marked element is a
   * different node after each turn.
   */
  useEffect(() => {
    const root = scrollRef.current
    const target = root?.querySelector('[data-lc-latest-prompt]')
    if (root === null || target === null || target === undefined) {
      setPromptOutOfView(false)
      return
    }
    if (typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry !== undefined) setPromptOutOfView(!entry.isIntersecting)
      },
      { root, threshold: 0 },
    )
    observer.observe(target)
    return () => observer.disconnect()
  }, [props.messages])

  const revealPrompt = (): void => {
    scrollRef.current
      ?.querySelector('[data-lc-latest-prompt]')
      ?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }

  /**
   * What to say the model is doing, or undefined when it is not working.
   *
   * Suppressed once text is actually streaming: the words arriving are their own evidence
   * of progress, and an indicator underneath them is just clutter. It stays up while a
   * tool runs, because that is the other stretch with nothing to look at.
   */
  const lastCall = props.messages[props.messages.length - 1]
  /*
   * Read from the role the host decided, not from the tool's name.
   *
   * Testing for `ask_expert` here missed every `ask_agent` call — so asking the reviewer showed
   * "Running ask_agent" in the accent colour, while asking the expert showed "Consulting the
   * expert" in coral. The third place in this codebase to decide authorship by name, and the
   * third to get it wrong.
   */
  const consultingRole =
    lastCall?.kind === 'tool' && lastCall.toolCall.result === undefined
      ? lastCall.toolCall.consultingRole
      : undefined
  const consulting = consultingRole !== undefined

  const workingLabel = ((): string | undefined => {
    if (!props.isStreaming) return undefined
    // An approval prompt is on screen and waiting for the user — nothing is working. A form is
    // the same situation: saying "Working…" over a control someone has to fill in is a lie
    // about who is holding the turn up.
    if (props.pendingApproval !== undefined || props.pendingForm !== undefined) return undefined

    const last = props.messages[props.messages.length - 1]
    if (last?.kind === 'tool' && last.toolCall.result === undefined) {
      // Named rather than generic: a consultation can take half a minute, and "Running
      // ask_expert" does not tell you that something else is doing the thinking.
      // Named rather than generic, and named *specifically*: "Consulting the reviewer" says
      // which half-minute pause this is, where "Consulting the expert" would be wrong.
      return consulting
        ? `Consulting the ${consultingRole === 'unknown' ? 'specialist' : consultingRole}`
        : `Running ${last.toolCall.name}`
    }
    if (last?.kind === 'text' && last.role === 'assistant' && last.pending === true)
      return undefined
    if (last?.kind === 'reasoning' && last.pending === true) return undefined
    return 'Thinking'
  })()

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/*
        Only once the real message has scrolled away. Rendering it unconditionally would print
        the same sentence twice whenever the conversation still fits, which is most of them.
      */}
      {promptOutOfView && latestPrompt !== undefined && (
        <PinnedPrompt text={latestPrompt} onReveal={revealPrompt} />
      )}
      <div
        ref={scrollRef}
        className="lc-scroll"
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollBehavior: 'smooth' }}
        onScroll={onScroll}
      >
        <div ref={contentRef}>
        <MessageList messages={props.messages} error={props.error} feedback={props.feedback} onUndoLearning={props.onUndoLearning} />
        {workingLabel !== undefined && (
          <WorkingIndicator
            label={workingLabel}
            variant={consulting ? 'expert' : 'default'}
            {...(consultingRole !== undefined ? { role: consultingRole } : {})}
          />
        )}
        {props.pendingApproval !== undefined && (
          <ApprovalPrompt
            approval={props.pendingApproval}
            onDecide={props.onDecideApproval}
            onAlwaysAllow={props.onAlwaysAllow}
          />
        )}
        {props.pendingForm !== undefined && (
          <FormPrompt
            form={props.pendingForm}
            onSubmit={props.onSubmitForm}
            onDismiss={props.onDismissForm}
          />
        )}
        </div>
      </div>
      {props.canRollback && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 10px',
            borderTop: `1px solid ${colors.border}`,
            color: colors.muted,
            fontSize: fs(11),
            flexShrink: 0,
          }}
        >
          <span>Files were changed this task.</span>
          {/* Icon plus tooltip, like the rest of the chrome. The tooltip is deliberately
              explicit about scope — "Undo" alone would not say it reverts the whole task. */}
          <button
            type="button"
            className={cls.button}
            title="Undo all changes made during this task"
            aria-label="Undo all changes made during this task"
            style={iconButtonStyle('secondary')}
            onClick={props.onRollback}
          >
            <UndoIcon size={14} />
          </button>
        </div>
      )}
      {props.pendingTools !== undefined && <PendingToolApprovals {...props.pendingTools} />}
      <ExpertSpend {...props.expertSpend} />
      <TokenBar
        usage={props.usage}
        onCompact={props.onCompact}
        onForgetLimit={props.onForgetLimit}
        learnLimits={props.learnLimits}
        onSetLearnLimits={props.onSetLearnLimits}
        busy={props.isStreaming}
        autoCompact={props.autoCompact}
        onSetAutoCompact={props.onSetAutoCompact}
        autoHandoff={props.autoHandoff}
        onSetAutoHandoff={props.onSetAutoHandoff}
      />
      <StartupProgress waiting={props.startupWaiting ?? []} />
      <SubAgentsPanel runs={props.subAgents ?? []} />
      <IndexHealthNotice health={props.docsHealth} onRetry={() => props.onRetryDocsIndex?.()} {...(props.onOpenSearchSettings !== undefined ? { onOpenSettings: props.onOpenSearchSettings } : {})} />
      <DecisionRouteNote route={props.decisionRoute} busy={props.isStreaming} onAnswerYourself={(role) => props.onAnswerYourself?.(role)} onDismiss={() => props.onDismissRoute?.()} />
      <FeedbackBanner
        replyTo={props.replyTo}
        onClearReply={() => props.onClearReply?.()}
        pendingCount={props.feedback?.pendingKeys.size ?? 0}
        isStreaming={props.isStreaming}
      />
      <Composer
        plan={props.plan}
        planCheckpoints={props.planCheckpoints}
        directRoles={props.directRoles}
        onSetPlan={props.onSetPlan}
        isStreaming={props.isStreaming}
        onSend={props.onSend}
        onCancel={props.onCancel}
        supportsVision={props.supportsVision}
        mentionCandidates={props.mentionCandidates}
        mentionAnsweredFor={props.mentionAnsweredFor}
        onQueryMentions={props.onQueryMentions}
        profiles={props.profiles}
        activeProfileId={props.activeProfileId}
        onSelectProfile={props.onSelectProfile}
        activeProfileModels={props.activeProfileModels}
        {...(props.onSelectModel !== undefined ? { onSelectModel: props.onSelectModel } : {})}
        modelForThisChat={props.modelForThisChat}
        {...(props.onSetModelForThisChat !== undefined ? { onSetModelForThisChat: props.onSetModelForThisChat } : {})}
        modelSeesImages={props.modelSeesImages}
        imagesSetHere={props.imagesSetHere}
        {...(props.onSetModelImages !== undefined ? { onSetModelImages: props.onSetModelImages } : {})}
        thinkingSteps={props.thinkingSteps}
        thinkingLevel={props.thinkingLevel}
        {...(props.onSetThinking !== undefined ? { onSetThinking: props.onSetThinking } : {})}
        onTranscribe={props.onTranscribe}
        expertEnabled={props.expertEnabled}
        queued={props.queued}
        onUnqueue={props.onUnqueue}
        searchConnections={props.searchConnections}
        activeSearchId={props.activeSearchId}
        onSelectSearch={props.onSelectSearch}
        stageFile={props.stageFile}
        complete={props.complete}
        onPickFiles={props.onPickFiles}
        addedFiles={props.addedFiles}
        prefill={props.prefill}
      />
    </div>
  )
}
