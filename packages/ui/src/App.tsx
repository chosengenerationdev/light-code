import type { DatasetStatus } from './settings/CustomDataTab.js'
import { localDraft, setDraftSink } from './Composer.js'
import { CUSTOM_ROLE_LIMIT, composeUserText, skillAliases, type MessageQuote, type Reaction, branchLabel } from '@light-code/core/browser'
import type { CredentialSummary, SchedulerStatus, FontSettings, DocsIndexHealthInfo, SubAgentRun } from '@light-code/core/browser'
import type { LanguageServersState } from './settings/LanguageServersSection.js'
import type { S3Mirror } from './settings/S3Section.js'
import type {
  AtlassianProductId,
  AtlassianProductStatus,
  CheckpointView,
  IndexRenamesMessage,
  ProjectMessage,
  ProjectStampMessage,
  CommandRules,
  ProbeTarget,
} from '@light-code/core/browser'

/** The settings message, named once so the shell block does not have to be written out again. */
type SettingsMessage = Extract<HostToUiMessage, { type: 'settings' }>
import {
  DEFAULT_MODE_ID,
  type ApprovalDecision,
  type HostToUiMessage,
  type TeamSkillState,
  type ProfileInput,
  type ProfileSummary,
  type ApprovableGroup,
  type ContextUsage,
  type ImageAttachmentInput,
  type IndexProgress,
  type IndexResult,
  type TaskListEntry,
  type SearchConnectionInput,
  type SearchConnectionSummary,
  type SearchLogEntry,
  type Schedule,
  type ScheduleToolInfo,
  type McpPlatform,
  type McpServerConfig,
  type McpServerState,
  type NetworkSettingsSummary,
  type PythonSettings,
  type ToolCatalogueEntry,
  type PythonStatus,
  type McpToolPermission,
  type TestConnectionStep,
  type Transport,
  type UiToHostMessage,
  type WorkspaceApprovals,
  type ResolvedVariable,
  type SessionVariable,
} from '@light-code/core/browser'
import { useCallback, useEffect, useRef, useState, type ReactElement, useMemo } from 'react'
import { stageFileWith } from './stagedFiles.js'
import { completeWith } from './completions.js'
import { Chat } from './Chat.js'
import { ExpertBudget } from './ExpertBudget.js'
import type { PendingApproval } from './approval/ApprovalPrompt.js'
import { OpenCodeCompanion, type OpenCodeState } from './OpenCodeCompanion.js'
import type { PendingForm } from './FormPrompt.js'
import type { DisplayMessage } from './MessageList.js'
import { describeDocsResult } from './settings/SettingsPanel.js'
import type { MailFolderNode } from './settings/FolderTree.js'
import type { IndexingProgressState } from './settings/IndexingProgress.js'
import type { MailStatusState } from './settings/OutlookTab.js'
import { ModeSelector } from './ModeSelector.js'
import { Select } from './Select.js'
import type { DecisionRoute } from './DecisionRouteNote.js'
import { StrategyButton } from './StrategyEditor.js'
import { ArtifactsButton, ArtifactsPanel } from './ArtifactsButton.js'
import { Guide } from './guide/Guide.js'
import type { ReviewItem } from './settings/ReviewsTab.js'
import { SettingsPanel } from './settings/SettingsPanel.js'
import { CredentialsContext } from './settings/CredentialPicker.js'
import type { SkillsTabProps, TeamSkillsResult } from './settings/SkillsTab.js'
import type { ExpertState } from './settings/ExpertTab.js'
import type { SearchIndex } from './settings/SearchTab.js'
import type { EmbedderState } from './settings/IndexingSection.js'
import { HistoryList } from './history/HistoryList.js'
import { BackIcon, ExportSourceIcon, HandoffIcon, HelpIcon, HistoryIcon, NewTaskIcon, SettingsIcon } from './icons.js'
import { disabledWhen } from './disabledWhen.js'
import { HandoffProgress, type HandoffPhase } from './HandoffProgress.js'
import {
  applyAccent,
  applyFont,
  applyAgentColor,
  applyAgentColors,
  applyExpert,
  DEFAULT_ACCENT,
  DEFAULT_EXPERT,
} from './styles.js'
import { filesInPage, pickTextFile, saveExport, setFilesInPage } from './settings/shareFiles.js'
import { createLocalImages, LocalImagesProvider } from './images/localImages.js'
import { colors, fontFamily, iconButtonStyle, primaryButtonStyle, fs } from './theme.js'
import { FileEditor, type EditorFile, type FileEditorProps } from './FileEditor.js'
import { installButtonFeedback } from './buttonFeedback.js'
import { svgToPng } from './diagrams/rasterize.js'
import { blobToBase64, downloadFile, SaveFileContext, type SaveFile, type SaveOutcome } from './diagrams/saveFile.js'

export interface AppProps {
  transport: Transport
}

type View = 'chat' | 'settings' | 'history' | 'guide'

/** What the host reports about session variables. Absent where the host has no such concept. */
interface VariablesState {
  user: SessionVariable[]
  admin: SessionVariable[]
  resolved: ResolvedVariable[]
  adminIds: string[]
  canEditAdmin: boolean
  /** More than one person uses this host — see `VariablesTabProps.shared`. */
  shared: boolean
}

/** If the last message is still streaming, finalize it (drop the `pending` flag) in place. */
function finalizePendingMessage(messages: DisplayMessage[]): DisplayMessage[] {
  // Reasoning can still be pending anywhere in the list, not only at the end, because the
  // answer for the same step is appended after it.
  const settled = messages.map((message) =>
    message.kind === 'reasoning' && message.pending === true
      ? ({ kind: 'reasoning', content: message.content } satisfies DisplayMessage)
      : message,
  )
  const last = settled[settled.length - 1]
  if (last === undefined || last.kind !== 'text' || !last.pending) return settled
  return [
    ...settled.slice(0, -1),
    {
      kind: 'text',
      role: last.role,
      content: last.content,
      ...(last.expertInformed === true ? { expertInformed: true } : {}),
      // Carried with the flag rather than left behind: a live reply would otherwise be neutral
      // until a reload, which is the shape of bug the chart rendering already taught once.
      ...(last.informedBy !== undefined ? { informedBy: last.informedBy } : {}),
    },
  ]
}

/** What the Agents tab renders, straight off the `agents` message. */
type AgentsState = Extract<HostToUiMessage, { type: 'agents' }>

export function App(props: AppProps): ReactElement {
  // Pictures on disk, asked of the host once each and kept for the page's life (images/localImages.tsx).
  const localImages = useMemo(() => createLocalImages(props.transport), [props.transport])
  const [view, setView] = useState<View>('chat')
  const [requestedTab, setRequestedTab] = useState<{ tab: string; nonce: number }>()
  /*
   * What the guide button does, answered by the host rather than assumed. VS Code opens its
   * own Get Started page; a browser has none, so the UI shows the tour itself.
   */
  const [guide, setGuide] = useState<{ native: boolean; mediaBase?: string }>({ native: true })
  /** Whether this host ships its own source as a zip — the VS Code extension does. */
  const [exportsSource, setExportsSource] = useState(false)
  const [picksFiles, setPicksFiles] = useState(false)
  // The host has a Save dialog, so the panel's Save buttons go through it (`diagrams/saveFile.ts`).
  const [savesFiles, setSavesFiles] = useState(false)
  /** The Strategy window opens as an editor tab here (VS Code). */
  const [strategyInEditor, setStrategyInEditor] = useState(false)
  // Fire Open Code: this page is the companion beside OpenCode, not a chat (OpenCodeCompanion.tsx).
  const [openCodeMode, setOpenCodeMode] = useState(false)
  const [openCodeState, setOpenCodeState] = useState<OpenCodeState | undefined>(undefined)
  const openCodeModeRef = useRef(false)
  openCodeModeRef.current = openCodeMode
  /**
   * Fire Open Code's Files button over OpenCode (the page hears it as `lc-show-files`): the same Files list as the chat
   * header's, shown in the panel. Mentioning a file puts `@path` into OpenCode's box, not this page's.
   */
  const [openCodeFiles, setOpenCodeFiles] = useState(false)
  useEffect(() => {
    const show = (): void => setOpenCodeFiles(true)
    window.addEventListener('lc-show-files', show)
    return () => window.removeEventListener('lc-show-files', show)
  }, [])
  /** A skill or tool open in the panel's own editor (hosts with no editor - Fire Code, the browser). */
  const [editorFile, setEditorFile] = useState<EditorFile | undefined>(undefined)
  const [editorSaved, setEditorSaved] = useState<FileEditorProps['saved']>(undefined)
  /** A handoff to a new chat in progress, or how the last one ended (until dismissed). */
  const [handoff, setHandoff] = useState<{ phase: HandoffPhase; written?: number; message?: string } | undefined>(undefined)
  const [hostModels, setHostModels] = useState(false)
  /** The branch this workspace is on, and the repository when it is a branch folder of one. */
  const [branch, setBranch] = useState<{ name: string; of?: string } | undefined>(undefined)
  const [addedFiles, setAddedFiles] = useState<{ paths: string[]; nonce: number } | undefined>(undefined)
  const [prefill, setPrefill] = useState<{ text: string; nonce: number } | undefined>(undefined)
  /*
   * Undefined until a host answers `requestVariables`. The VS Code bridge does not handle that
   * message, so the tab never appears there — the capability announces itself rather than being
   * declared in two places that can disagree.
   */
  const [variables, setVariables] = useState<VariablesState>()
  /** Undefined until a host answers `requestReviews`, so the extension never shows the tab. */
  const [reviews, setReviews] = useState<{ items: ReviewItem[]; canDecide: boolean }>()
  /** Which profile writes Python tool source. Undefined means the chat model does. */
  const [programmingProfileId, setProgrammingProfileId] = useState<string>()
  const [allowProgrammingProfile, setAllowProgrammingProfile] = useState(false)
  /** What this session is, according to the host. Absent in the extension, which has one user. */
  const [session, setSession] = useState<{
    role: 'admin' | 'user'
    shared: boolean
    displayName: string
    sharedProfileIds: string[]
  }>()
  const [messages, setMessages] = useState<DisplayMessage[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const [error, setError] = useState<string | undefined>(undefined)
  const [profiles, setProfiles] = useState<ProfileSummary[]>([])
  const [providerDrafts, setProviderDrafts] = useState<{ drafts: ProfileSummary[]; agentCanFix: boolean }>({ drafts: [], agentCanFix: false })
  /** The active provider's model list, for the model dropdown under the message box. */
  const [activeModels, setActiveModels] = useState<{ profileId: string; models: string[] } | undefined>(undefined)
  const [activeProfileId, setActiveProfileId] = useState<string | undefined>(undefined)
  /** This chat's own provider and model; undefined follows `activeProfileId`, which every chat shares. */
  const [chatModel, setChatModel] = useState<{ profileId: string; model: string } | undefined>(undefined)
  const chatProfileId = chatModel?.profileId ?? activeProfileId
  const [profilesLoaded, setProfilesLoaded] = useState(false)
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | undefined>(undefined)
  const [pendingForm, setPendingForm] = useState<PendingForm | undefined>(undefined)
  const [canRollback, setCanRollback] = useState(false)
  const [modeId, setModeId] = useState<string>(DEFAULT_MODE_ID)
  const [approvals, setApprovals] = useState<WorkspaceApprovals>({})
  const [maxIterations, setMaxIterations] = useState(25)
  const [unlimitedSteps, setUnlimitedSteps] = useState(false)
  const [composerCompletion, setComposerCompletion] = useState(false)
  const [decisionLabel, setDecisionLabel] = useState<string | undefined>(undefined)
  // Who makes the chat's skill and tool picks: the decision model, else the reranker.
  const [picksBy, setPicksBy] = useState<string | undefined>(undefined)
  const [decisionRoute, setDecisionRoute] = useState<DecisionRoute | undefined>(undefined)
  const [chatPicks, setChatPicks] = useState<'off' | 'skills' | 'tools' | 'both'>('off')
  const [autoCompact, setAutoCompact] = useState(false)
  const [autoHandoff, setAutoHandoff] = useState(false)
  const [learnLimits, setLearnLimits] = useState(true)
  const [startupWaiting, setStartupWaiting] = useState<{ label: string; since: number; full?: string | undefined }[]>([])
  const [subAgents, setSubAgents] = useState<SubAgentRun[]>([])
  const [docsHealth, setDocsHealth] = useState<DocsIndexHealthInfo | undefined>(undefined)
  const [connectionRetry, setConnectionRetry] = useState({ stallSeconds: 300, retries: 3 })
  const [accentColor, setAccentColor] = useState(DEFAULT_ACCENT)
  const [readRoots, setReadRoots] = useState<string[]>([])
  /** The user's own command rules — global, unlike `approvals`. */
  const [commandRules, setCommandRules] = useState<CommandRules>({})
  /** The shell the host resolved, so Approvals can state it rather than guess. */
  const [commandShell, setCommandShell] = useState<SettingsMessage['shell'] | undefined>(undefined)
  /** Why an approval did not take, per tool, so the row can say so rather than a toast. */
  const [pythonApprovalProblems, setPythonApprovalProblems] = useState<Record<string, string>>({})
  /**
   * Tools whose approval is under way (`working`) or has succeeded but not yet reached the status
   * (`done`, hidden). Cleared when the host's closing `pythonApprovalProblems` arrives, which is
   * posted after the refreshed status, so nothing reappears in between.
   */
  /** Settings → Project. */
  const [project, setProject] = useState<ProjectMessage | undefined>(undefined)
  const [projectStamp, setProjectStamp] = useState<ProjectStampMessage | undefined>(undefined)
  const [indexRenames, setIndexRenames] = useState<IndexRenamesMessage | undefined>(undefined)
  /** An install started from the approval card, and how it went. */
  const [pythonInstall, setPythonInstall] = useState<
    { running: boolean; packages: string[]; error?: string; installed?: string[] } | undefined
  >(undefined)
  const [pythonApproving, setPythonApproving] = useState<Record<string, 'working' | 'done'>>({})
  const [expertColor, setExpertColor] = useState(DEFAULT_EXPERT)
  /**
   * The team, as the host resolved it.
   *
   * Undefined until the first `agents` message, which is why the panel renders an empty roster
   * rather than nothing: a tab that appears blank while a reply is in flight reads as broken.
   */
  const [agents, setAgents] = useState<AgentsState>({
    type: 'agents',
    roles: [],
    profiles: [],
    cliAvailable: false,
    budgetMatters: false,
    claudeSeated: false,
    claudeAllowed: true,
    teamGuidance: '',
    defaultTeamGuidance: '',
    teamGuidanceIsDefault: true,
    colors: {},
  })
  const [expertSpend, setExpertSpend] = useState<{
    usd: number
    consultations: number
    unpriced: number
    usage?: number
    exhausted?: boolean
    maxSpendUsd: number
    maxConsultations: number
    overridden: boolean
    estimate?: { consultations?: number; usd?: number }
  }>({
    usd: 0,
    consultations: 0,
    unpriced: 0,
    maxSpendUsd: 0,
    maxConsultations: 0,
    overridden: false,
  })
  const [dispatcher, setDispatcher] = useState<{
    enabled: boolean
    hiddenTools: number
    skills: boolean
    hiddenSkills: number
    docsIndex?: string
  }>({
    // Matches the shipped default, so the checkbox does not flick off and back on while the
    // host's first `dispatcher` message is in flight.
    enabled: true,
    hiddenTools: 0,
    skills: true,
    hiddenSkills: 0,
  })
  const [docsIndexing, setDocsIndexing] = useState(false)
  const [searchLog, setSearchLog] = useState<SearchLogEntry[]>([])
  /*
   * Keyed by target, because one shared value was rendered by three panels.
   *
   * A mail search run from the Outlook tab showed its output under Skills and under Tools too.
   * That is worse than untidy: a result under the wrong heading reads as an answer about that
   * index. The message carries its own target now, so each panel takes only what is its own.
   */
  const [searchProbes, setSearchProbes] = useState<
    Partial<Record<ProbeTarget, { query: string; text: string; error?: string }>>
  >({})
  const [probeRunning, setProbeRunning] = useState<Partial<Record<ProbeTarget, boolean>>>({})

  /*
   * Deletes the key rather than setting it to undefined.
   *
   * `exactOptionalPropertyTypes` draws a real distinction between "absent" and "present and
   * undefined", and only the first is what a cleared result is.
   */
  const clearProbe = (target: ProbeTarget): void =>
    setSearchProbes((current) => {
      const next = { ...current }
      delete next[target]
      return next
    })
  const [docsResult, setDocsResult] = useState<
    { indexed?: number; index?: string; error?: string } | undefined
  >(undefined)
  const [mcpServers, setMcpServers] = useState<McpServerState[]>([])
  const [mcpJson, setMcpJson] = useState('{\n  "mcpServers": {}\n}')
  const [mcpWarnings, setMcpWarnings] = useState<Record<string, string[]>>({})
  const [mcpSaveError, setMcpSaveError] = useState<string | undefined>(undefined)
  const [mcpConfigs, setMcpConfigs] = useState<Record<string, McpServerConfig>>({})
  const [mcpPlatform, setMcpPlatform] = useState<McpPlatform>('posix')
  const [mcpSavedTick, setMcpSavedTick] = useState(0)
  const [pickedPath, setPickedPath] = useState<{ purpose: string; path: string } | undefined>(
    undefined,
  )
  const [pythonProbe, setPythonProbe] = useState<
    { interpreter?: string; venvDir?: string; detail: string } | undefined
  >(undefined)
  const [models, setModels] = useState<string[]>([])
  const [modelsWarning, setModelsWarning] = useState<string | undefined>(undefined)
  const [modelsLoading, setModelsLoading] = useState(false)
  const [testRunning, setTestRunning] = useState(false)
  const [testResult, setTestResult] = useState<
    { ok: boolean; steps: TestConnectionStep[] } | undefined
  >(undefined)
  const [tasks, setTasks] = useState<TaskListEntry[]>([])
  const [activeTaskId, setActiveTaskId] = useState<string | undefined>(undefined)
  const [usage, setUsage] = useState<ContextUsage | undefined>(undefined)
  const [supportsVision, setSupportsVision] = useState(false)
  // The Images box beside the model picker (per model): what the model itself does, and whether the user set it.
  const [modelImages, setModelImages] = useState<{ sees: boolean; setHere: boolean } | undefined>(undefined)
  // The Thinking slider beside the model picker (per model): what can be adjusted, and the level set now.
  // Speech to text: a speech model is set and this window may record (the microphone button).
  const [speechReady, setSpeechReady] = useState(false)
  const transcriptions = useRef(new Map<string, (answer: { text?: string; error?: string; tidied?: boolean }) => void>())
  const [modelThinking, setModelThinking] = useState<{ control: 'levels' | 'onoff' | 'none'; steps: ('off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max')[]; level?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' } | undefined>(undefined)
  const [expertEnabled, setExpertEnabled] = useState(false)
  const [expert, setExpert] = useState<ExpertState | undefined>(undefined)
  const [network, setNetwork] = useState<NetworkSettingsSummary | undefined>(undefined)
  const [mentionCandidates, setMentionCandidates] = useState<string[]>([])
  // Which query those candidates answer, so "nothing matches" is said only once the answer is in.
  const [mentionAnsweredFor, setMentionAnsweredFor] = useState<string | undefined>(undefined)
  const [queued, setQueued] = useState<{ text: string; images?: number }[]>([])
  /** The part of an earlier message the next one answers. Cleared once sent. */
  const [replyTo, setReplyTo] = useState<MessageQuote | undefined>(undefined)
  /** Reactions given in this conversation, by message key, with the quote each points at. */
  const [reactions, setReactions] = useState<Record<string, { reaction: Reaction; quote: MessageQuote }>>({})
  /** Which of them the host still holds — the rest have reached the assistant. */
  const [pendingFeedbackKeys, setPendingFeedbackKeys] = useState<string[]>([])
  const [searchConnections, setSearchConnections] = useState<SearchConnectionSummary[]>([])
  const [activeSearchId, setActiveSearchId] = useState<string | undefined>(undefined)
  const [searchIndexes, setSearchIndexes] = useState<SearchIndex[]>([])
  const [searchIndexesWarning, setSearchIndexesWarning] = useState<string | undefined>(undefined)
  const [searchTestResult, setSearchTestResult] = useState<
    { ok: boolean; detail: string } | undefined
  >(undefined)
  const [searchSavedTick, setSearchSavedTick] = useState(0)
  const [storeSync, setStoreSync] = useState<
    { running: boolean; copied?: number; error?: string; fromLabel?: string } | undefined
  >(undefined)
  const [embedder, setEmbedder] = useState<EmbedderState | undefined>(undefined)
  const [indexProgress, setIndexProgress] = useState<IndexProgress | undefined>(undefined)
  const [indexResult, setIndexResult] = useState<
    { result?: IndexResult; error?: string } | undefined
  >(undefined)
  /** The outcome of joining an existing index to the team alias. */
  const [aliasResult, setAliasResult] = useState<
    { alias?: string; index?: string; attributed?: number; error?: string } | undefined
  >(undefined)
  /** State of mail indexing, refreshed whenever the host reports it. */
  const [mailStatus, setMailStatus] = useState<MailStatusState | undefined>(undefined)
  const [datasets, setDatasets] = useState<{
    datasets: DatasetStatus[]
    tools: { name: string; description: string; kind: 'python' | 'mcp' }[]
    stores: { id: string; label: string }[]
    defaultStoreLabel: string
    semantic: boolean
    guidance: string
  }>({
    datasets: [],
    tools: [],
    stores: [],
    defaultStoreLabel: 'none',
    semantic: false,
    guidance: '',
  })
  /** The mailbox tree, so folders are ticked rather than typed. */
  const [mailTree, setMailTree] = useState<{
    folders: MailFolderNode[]
    error?: string
    loading: boolean
    incomplete?: boolean
  }>({
    folders: [],
    loading: false,
  })
  /** What a long-running index is doing. One slot: only one runs at a time in practice. */
  const [indexingProgress, setIndexingProgress] = useState<IndexingProgressState | undefined>(
    undefined,
  )
  /** The outcome of publishing this machine's skills to the team collection. */
  const [teamSkillsResult, setTeamSkillsResult] = useState<
    TeamSkillsResult | undefined
  >(undefined)
  /**
   * A live check of which locally-authored skills currently have a matching document in the
   * team collection. Undefined until asked for, so a stale answer from a previous workspace or
   * an earlier publish is never shown as current.
   */
  const [teamSkillsStatus, setTeamSkillsStatus] = useState<
    { name: string; state: TeamSkillState }[] | undefined
  >(undefined)
  const [teamSkillsStatusError, setTeamSkillsStatusError] = useState<string | undefined>(undefined)
  const [teamSkillsStatusLoading, setTeamSkillsStatusLoading] = useState(false)
  /** Confluence, Jira and Bitbucket as the host reports them. Tokens never arrive — only whether one is stored. */
  const [atlassian, setAtlassian] = useState<Record<AtlassianProductId, AtlassianProductStatus> | undefined>(undefined)
  const [atlassianSavedTicks, setAtlassianSavedTicks] = useState<Partial<Record<AtlassianProductId, number>>>({})
  const [atlassianTests, setAtlassianTests] = useState<
    Partial<Record<AtlassianProductId, { ok: boolean; detail: string; diagnostics?: string }>>
  >({})
  const [atlassianTesting, setAtlassianTesting] = useState<Partial<Record<AtlassianProductId, boolean>>>({})
  const [embedderModels, setEmbedderModels] = useState<string[]>([])
  const [embedderModelsWarning, setEmbedderModelsWarning] = useState<string | undefined>(undefined)
  const [embedderModelsLoading, setEmbedderModelsLoading] = useState(false)
  const [embedderSavedTick, setEmbedderSavedTick] = useState(0)
  /** The bucket-delete confirmation, while one is open. Whole message, never unpacked.
   * See the note on `share` below for the shape of bug that costs. */
  const [bucketDeletePlan, setBucketDeletePlan] = useState<
    Extract<HostToUiMessage, { type: 'bucketSkillDeletePlan' }> | undefined
  >(undefined)
  /**
   * The export or import chooser, while one is open.
   *
   * Kept as the whole message rather than as separate pieces, because that is what the
   * panel renders and splitting it is how a field added to the protocol goes missing.
   */
  const [share, setShare] = useState<Extract<HostToUiMessage, { type: 'shareSections' }> | undefined>(
    undefined,
  )
  const [pythonStatus, setPythonStatus] = useState<PythonStatus | undefined>(undefined)
  /**
   * Sources fetched for the pending-approval card, keyed by tool name.
   *
   * Held here rather than in the card so they survive it re-rendering as the status changes —
   * approving one tool re-posts the whole status, and a source fetched a moment ago must not have
   * to be fetched again for the tools still on the list.
   */
  const [pythonSources, setPythonSources] = useState<
    Record<string, { source?: string; problem?: string }>
  >({})
  /**
   * Everything the panel knows about S3.
   *
   * Held whole rather than unpacked field by field — the defect this file carries a comment about
   * in two other places, where a field added to the protocol was silently dropped on the way to a
   * panel and the feature looked broken with the host perfectly correct.
   */
  const [s3, setS3] = useState<Extract<HostToUiMessage, { type: 's3' }> | undefined>(undefined)
  const [pythonSettings, setPythonSettings] = useState<PythonSettings | undefined>(undefined)
  /**
   * Pictures fetched from skills, keyed `skill/image`.
   *
   * Kept here rather than in the tab so they survive Settings being closed and reopened — the tab
   * unmounts, and a cache inside it would make somebody fetch the same screenshot every visit.
   */
  const [skillImages, setSkillImages] = useState<Record<string, { dataUri?: string; problem?: string }>>({})
  const [skills, setSkills] = useState<Extract<HostToUiMessage, { type: 'skills' }>['skills']>(
    [],
  )
  const [skillIssues, setSkillIssues] = useState<{ filePath: string; detail: string }[]>([])
  const [skillKeepPrivate, setSkillKeepPrivate] = useState<string[]>([])
  const [skillDefaults, setSkillDefaults] = useState<Record<string, Record<string, string>>>({})
  const [skillsDir, setSkillsDir] = useState<string | undefined>(undefined)
  const [schedules, setSchedules] = useState<Schedule[]>([])
  const [scheduleTools, setScheduleTools] = useState<ScheduleToolInfo[]>([])
  const [scheduleSkills, setScheduleSkills] = useState<{ name: string; description: string }[]>([])
  /** What the open project has chosen for itself. Nothing until the host says otherwise. */
  /** Whether this host lets the user pick a theme, and which one they picked. */
  const [themeChoice, setThemeChoice] = useState<{
    choosesTheme: boolean
    theme?: 'system' | 'light' | 'dark'
  }>({ choosesTheme: false })
  /** Who sets the theme and accent instead of this panel (Fire Code), if anyone. */
  const [appearanceFrom, setAppearanceFrom] = useState<string | undefined>(undefined)
  const [font, setFont] = useState<FontSettings | undefined>(undefined)
  const [accentInherited, setAccentInherited] = useState(false)
  /** Saved credentials from Fire Code; undefined where the host has none to offer. */
  const [credentials, setCredentials] = useState<CredentialSummary[] | undefined>(undefined)
  /** Language servers for after-edit diagnostics, as the host reports them. */
  const [lsp, setLsp] = useState<LanguageServersState | undefined>(undefined)
  /**
   * Whether this host offers Excel, Outlook and the mail index.
   *
   * Defaults to true so nothing disappears while the first `settings` message is in flight — a
   * tab that appears a moment after the panel opens is less alarming than one that vanishes.
   */
  /**
   * The plan for the open conversation, as the host holds it.
   *
   * Held here rather than in the composer so it survives the composer being re-rendered, and so a
   * task switch can replace it — the host posts `plan` whenever the conversation changes.
   */
  const [plan, setPlan] = useState('')
  /*
   * The plan's steps with their progress, exactly as the host resolved them.
   *
   * Held whole rather than unpacked field by field. `App.tsx` rebuilding a host message piece by
   * piece is the bug shape this file has produced more than once — most recently dropping
   * `informedBy` from four places — and a list assigned wholesale cannot lose a field.
   */
  const [planCheckpoints, setPlanCheckpoints] = useState<CheckpointView[]>([])
  const [offersOffice, setOffersOffice] = useState(true)
  /** The global tool timeout, when one is set. Undefined leaves each tool at its own default. */
  const [toolTimeoutSeconds, setToolTimeoutSeconds] = useState<number | undefined>(undefined)
  const [projectSettings, setProjectSettings] = useState<{
    workspaceOpen: boolean
    overridden: string[]
  }>({
    workspaceOpen: false,
    overridden: [],
  })
  const [toolCatalogue, setToolCatalogue] = useState<{
    tools: ToolCatalogueEntry[]
    dispatcher: boolean
    office: { supported: boolean; excel: boolean; outlook: boolean; teams?: boolean }
  }>({
    tools: [],
    dispatcher: false,
    // Assumed unsupported until the host says otherwise, so the toggles never appear enabled
    // on a machine that cannot honour them.
    office: { supported: false, excel: false, outlook: false },
  })
  const [schedulerState, setSchedulerState] = useState<SchedulerStatus | undefined>(undefined)
  const [runningScheduleId, setRunningScheduleId] = useState<string | undefined>(undefined)
  const [skillExtraDirs, setSkillExtraDirs] = useState<string[]>([])
  const [openCodeSkillDirs, setOpenCodeSkillDirs] = useState<string[]>([])
  // What the user typed, not the resolved absolute path — the field must round-trip a
  // relative entry as the relative entry, or saving would silently rewrite it.
  const [skillConfiguredDir, setSkillConfiguredDir] = useState('')

  // A button that sent work to the host shows it is working until the host answers (`buttonFeedback.ts`).
  useEffect(() => installButtonFeedback(props.transport), [props.transport])

  useEffect(() => {
    const unsubscribe = props.transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'textChunk') {
        // `message.text` is the full accumulated response so far, not a delta — see
        // protocol.ts. The in-progress assistant message lives directly in `messages`
        // (updated in place via its `pending` flag) rather than in separate state, so
        // there's no hand-off moment between "streaming" and "final" for a bug to hide in.
        setMessages((prev) => {
          const last = prev[prev.length - 1]
          const continuing = message.separate !== true && last?.kind === 'text' && last.role === 'assistant' && last.pending === true
          const updated: DisplayMessage = {
            kind: 'text',
            role: 'assistant',
            content: message.text,
            pending: true,
            // When the reply began, kept while it streams; the saved one carries the time it was recorded.
            at: continuing && last.at !== undefined ? last.at : Date.now(),
            ...(message.expertInformed === true ? { expertInformed: true } : {}),
            // The role travels with the flag. Copying one and not the other is how this file
            // dropped every field added to the expert message once before (CLAUDE.md), and it is
            // what made every reply read "informed by expert" whoever had answered.
            ...(message.informedBy !== undefined ? { informedBy: message.informedBy } : {}),
          }
          // `separate`: a control tool's answer after text the model wrote — keep that text.
          if (message.separate === true) return [...finalizePendingMessage(prev), updated]
          if (last?.kind === 'text' && last.role === 'assistant' && last.pending) {
            return [...prev.slice(0, -1), updated]
          }
          return [...prev, updated]
        })
      } else if (message.type === 'reasoningChunk') {
        // Cumulative like textChunk, and updated in place so a long trace does not append
        // a new block per delta. Reasoning precedes the answer for this step, so it lands
        // before any pending assistant text rather than after it.
        setMessages((all) => {
          const prev = message.replacesText === true ? all.filter((m) => !(m.kind === 'text' && m.role === 'assistant' && m.pending === true)) : all
          const index = prev.findIndex((m) => m.kind === 'reasoning' && m.pending === true)
          const updated: DisplayMessage = {
            kind: 'reasoning',
            content: message.text,
            pending: true,
          }
          if (index === -1) return [...prev, updated]
          return [...prev.slice(0, index), updated, ...prev.slice(index + 1)]
        })
      } else if (message.type === 'toolCall') {
        setMessages((prev) => [
          ...finalizePendingMessage(prev),
          {
            kind: 'tool',
            toolCall: message.toolCall,
            ...(message.expertInformed === true ? { expertInformed: true } : {}),
            // The role travels with the flag. Copying one and not the other is how this file
            // dropped every field added to the expert message once before (CLAUDE.md), and it is
            // what made every reply read "informed by expert" whoever had answered.
            ...(message.informedBy !== undefined ? { informedBy: message.informedBy } : {}),
          },
        ])
      } else if (message.type === 'learned') {
        // learn's line takes its tool block's place, as show_image's pictures do.
        setMessages((prev) => {
          const entry: DisplayMessage = { kind: 'learned', learning: message.learning }
          const at = prev.findIndex((m) => m.kind === 'tool' && m.toolCall.id === message.callId)
          if (at === -1) return [...finalizePendingMessage(prev), entry]
          return [...prev.slice(0, at), entry, ...prev.slice(at + 1)]
        })
      } else if (message.type === 'learningUndone') {
        setMessages((prev) => prev.map((m) => (m.kind === 'learned' && m.learning.id === message.id && m.learning.scope === message.scope ? { ...m, undone: true } : m)))
      } else if (message.type === 'image') {
        // show_image's pictures take its tool block's place; a tool's own pictures follow its result.
        setMessages((prev) => {
          const entry: DisplayMessage = { kind: 'image', images: message.images, ...(message.from !== undefined ? { from: message.from } : {}) }
          const at = message.callId === undefined ? -1 : prev.findIndex((m) => m.kind === 'tool' && m.toolCall.id === message.callId)
          if (at === -1) return [...finalizePendingMessage(prev), entry]
          return [...prev.slice(0, at), entry, ...prev.slice(at + 1)]
        })
      } else if (message.type === 'webChatProgress') {
        // The web chat's answer as it is written, in the call that is waiting for it.
        setMessages((prev) => {
          const at = prev.map((m) => m.kind === 'tool' && m.toolCall.result === undefined).lastIndexOf(true)
          const entry = prev[at]
          if (entry?.kind !== 'tool') return prev
          const { type: _type, ...progress } = message
          void _type
          return [...prev.slice(0, at), { ...entry, webChatProgress: progress }, ...prev.slice(at + 1)]
        })
      } else if (message.type === 'toolResult') {
        // Replace the pending entry for this call rather than appending a second one.
        setMessages((prev) => {
          const entry: DisplayMessage = {
            kind: 'tool',
            toolCall: message.toolCall,
            ...(message.expertInformed === true ? { expertInformed: true } : {}),
            // The role travels with the flag. Copying one and not the other is how this file
            // dropped every field added to the expert message once before (CLAUDE.md), and it is
            // what made every reply read "informed by expert" whoever had answered.
            ...(message.informedBy !== undefined ? { informedBy: message.informedBy } : {}),
          }
          const index = prev.findIndex(
            (m) => m.kind === 'tool' && m.toolCall.id === message.toolCall.id,
          )
          if (index === -1) return [...prev, entry]
          return [...prev.slice(0, index), entry, ...prev.slice(index + 1)]
        })
      } else if (message.type === 'formRequest') {
        setMessages(finalizePendingMessage)
        // Assigned whole. Copying field by field is how every field added later gets silently
        // dropped on the last hop — it has happened here before.
        setPendingForm(message)
      } else if (message.type === 'approvalRequest') {
        setMessages(finalizePendingMessage)
        // Assigned whole, for the reason given for the form just above: a field copied by hand is a
        // field the next addition forgets.
        const { type: _type, ...approval } = message
        void _type
        setPendingApproval(approval)
      } else if (message.type === 'addContextFiles') {
        // From the picker or the editor's "Add to Light Code chat": back to the chat to see them.
        setAddedFiles({ paths: message.paths, nonce: Date.now() })
        setView('chat')
      } else if (message.type === 'composerDraft') {
        // Only into an empty box: this page's own draft, when it has one, is the newer.
        if (message.text.trim().length > 0 && localDraft().trim().length === 0) setPrefill({ text: message.text, nonce: Date.now() })
      } else if (message.type === 'openCode') {
        const { type: _type, ...state } = message
        void _type
        setOpenCodeState(state)
      } else if (message.type === 'prefillComposer' && openCodeModeRef.current) {
        // Fire Open Code: OpenCode's prompt box holds it; the person reads it and sends it there.
        props.transport.post({ type: 'openCodePrefill', text: message.text } satisfies UiToHostMessage)
      } else if (message.type === 'prefillComposer') {
        // Fire Code's "Start a chat" from an alert: the box holds it, the user sends it.
        setPrefill({ text: message.text, nonce: Date.now() })
        setView('chat')
      } else if (message.type === 'openSettings') {
        /*
         * The walkthrough asking to be shown a tab. It arrives as a normal host message so
         * the same path serves any future caller — nothing about it is walkthrough-specific.
         */
        props.transport.post({ type: 'requestProfiles' } satisfies UiToHostMessage)
        setRequestedTab({ tab: message.tab, nonce: Date.now() })
        setView('settings')
      } else if (message.type === 'hostRole') {
        /*
         * Sent once at the top of the event stream by the Node host. It was added when the two
         * URLs were, and nothing read it until now — which is worth noticing: a message nobody
         * consumes is indistinguishable from one nobody sends.
         */
        setSession({
          role: message.role,
          shared: message.shared,
          displayName: message.displayName,
          sharedProfileIds: message.sharedProfileIds,
        })
      } else if (message.type === 'reviews') {
        setReviews({ items: message.items, canDecide: message.canDecide })
      } else if (message.type === 'credentials') {
        setCredentials(message.credentials)
      } else if (message.type === 'lsp') {
        setLsp({ provider: message.provider, settings: message.settings, languages: message.languages })
      } else if (message.type === 'variables') {
        setVariables({
          user: message.user,
          admin: message.admin,
          resolved: message.resolved,
          adminIds: message.adminIds,
          canEditAdmin: message.canEditAdmin,
          shared: message.shared !== false,
        })
      } else if (message.type === 'settings') {
        setModeId(message.modeId)
        setProgrammingProfileId(message.programmingProfileId)
        setAllowProgrammingProfile(message.allowProgrammingProfile)
        setOffersOffice(message.offersOffice !== false)
        setAppearanceFrom(message.appearanceFrom)
        setAccentInherited(message.accentInherited === true)
        setThemeChoice({
          choosesTheme: message.choosesTheme === true,
          ...(message.theme === undefined ? {} : { theme: message.theme }),
        })
        setToolTimeoutSeconds(message.toolTimeoutSeconds)
        setExportsSource(message.exportsSource === true)
        setPicksFiles(message.picksFiles === true)
        setSavesFiles(message.savesFiles === true)
        setFilesInPage(message.filesInPage === true)
        setStrategyInEditor(message.strategyInEditor === true)
        setOpenCodeMode(message.openCode === true)
        setHostModels(message.hostModels === true)
        setBranch(
          message.workspaceBranch === undefined
            ? undefined
            : { name: message.workspaceBranch, ...(message.branchFolderOf !== undefined ? { of: message.branchFolderOf } : {}) },
        )
        setGuide({
          native: message.nativeGuide,
          ...(message.guideMediaBase !== undefined ? { mediaBase: message.guideMediaBase } : {}),
        })
        setApprovals(message.approvals)
        setMaxIterations(message.maxIterations)
        setUnlimitedSteps(message.unlimitedSteps === true)
        setComposerCompletion(message.composerCompletion === true)
        setDecisionLabel(message.decisionLabel)
        setPicksBy(message.picksBy)
        setAutoCompact(message.autoCompact === true)
        setAutoHandoff(message.autoHandoff === true)
        setLearnLimits(message.learnContextLimits !== false)
        setConnectionRetry({ stallSeconds: message.stallSeconds, retries: message.retries })
        setAccentColor(message.accentColor)
        setReadRoots(message.readRoots)
        setCommandRules(message.commandRules)
        setCommandShell(message.shell)
        setExpertColor(message.expertColor)
        // Applied straight to the document root rather than threaded through props: the
        // stylesheet reads the CSS variables, and it cannot read React state.
        applyAccent(message.accentColor)
        applyExpert(message.expertColor)
        setFont(message.font)
        applyFont(message.font ?? {})
      } else if (message.type === 'mcp') {
        setMcpServers(message.servers)
        setMcpJson(message.json)
        setMcpWarnings(message.warnings)
        setMcpConfigs(message.configs)
        setMcpPlatform(message.platform)
        setMcpSaveError(undefined)
      } else if (message.type === 'mcpSaveError') {
        setMcpSaveError(message.message)
      } else if (message.type === 'checkpointAvailable') {
        setCanRollback(true)
      } else if (message.type === 'rolledBack') {
        setCanRollback(false)
      } else if (message.type === 'done') {
        setMessages(finalizePendingMessage)
        setPendingApproval(undefined)
        setIsStreaming(false)
      } else if (message.type === 'hostTurnStarted') {
        // Another codebase's agent asked this chat something: its turn runs as if sent from here, with Stop.
        setError(undefined)
        setIsStreaming(true)
      } else if (message.type === 'handoffProgress') {
        // A finished handoff needs no panel: the new chat, opening with the handoff, is the result.
        setHandoff(message.phase === 'done' ? undefined : { phase: message.phase, ...(message.written !== undefined ? { written: message.written } : {}), ...(message.message !== undefined ? { message: message.message } : {}) })
        // The new chat's first turn started by itself: shown running, with Stop, as if it had been sent from here.
        if (message.phase === 'done' && message.continuing === true) {
          setError(undefined)
          setIsStreaming(true)
        }
      } else if (message.type === 'editorFile') {
        setEditorSaved(undefined)
        setEditorFile({ path: message.path, name: message.name, content: message.content, mtimeMs: message.mtimeMs })
      } else if (message.type === 'editorSaved') {
        setEditorSaved(message)
      } else if (message.type === 'error') {
        // An approval that threw never sends its closing message; the rows must not stay busy.
        setPythonApproving({})
        // A late error must not erase text that already streamed in successfully —
        // finalize whatever arrived, and show the error alongside it, not instead of it.
        setMessages(finalizePendingMessage)
        setPendingApproval(undefined)
        setError(message.message)
        setIsStreaming(false)
      } else if (message.type === 'profiles') {
        setProfiles(message.profiles)
        setProviderDrafts({ drafts: message.drafts ?? [], agentCanFix: message.agentCanFix === true })
        setActiveProfileId(message.activeProfileId)
        setChatModel(message.chatModel)
        setProfilesLoaded(true)
      } else if (message.type === 'profileSaved') {
        setView('chat')
      } else if (message.type === 'models') {
        setModels(message.models)
        setModelsWarning(message.warning)
        setModelsLoading(false)
      } else if (message.type === 'testConnectionResult') {
        setTestResult({ ok: message.ok, steps: message.steps })
        setTestRunning(false)
      } else if (message.type === 'contextUsage') {
        setUsage(message.usage)
      } else if (message.type === 'streamRetry') {
        /*
         * The failed attempt's partial answer and thinking are dropped - the retry writes them again
         * from the start - and a line says what happened, so a pause is never mistaken for a hang.
         */
        setMessages((prev) => [
          ...prev.filter(
            (m) =>
              !((m.kind === 'reasoning' || (m.kind === 'text' && m.role === 'assistant')) && m.pending === true),
          ),
          {
            kind: 'text',
            role: 'assistant',
            content: `[${(message.reason.split('\n')[0] ?? 'The request failed').slice(0, 200).replace(/\.$/, '')}. Retrying in ${String(message.delaySeconds)}s (retry ${String(message.retry)} of ${String(message.maxRetries)}).]`,
          },
        ])
      } else if (message.type === 'turnTiming') {
        // A reply that took long to start: where the time went, so it can be read here (logs may not leave the office).
        setMessages((prev) => [...prev, { kind: 'text', role: 'assistant', content: `[${message.text}]` }])
      } else if (message.type === 'compacted') {
        // Say so rather than letting detail vanish silently mid-session.
        setMessages((prev) => [
          ...prev,
          {
            kind: 'text',
            role: 'assistant',
            content: `[${message.summarisedCount} earlier messages were summarised to stay within the context window. The full transcript is still saved.]`,
          },
        ])
      } else if (message.type === 'search') {
        setSearchConnections(message.connections)
        setActiveSearchId(message.activeConnectionId)
      } else if (message.type === 'searchIndexes') {
        setSearchIndexes(message.indexes)
        setSearchIndexesWarning(message.warning)
      } else if (message.type === 'searchTestResult') {
        setSearchTestResult({ ok: message.ok, detail: message.detail })
      } else if (message.type === 'queued') {
        setQueued(message.messages)
      } else if (message.type === 'pendingFeedback') {
        setPendingFeedbackKeys(message.keys)
      } else if (message.type === 'queuedMessageConsumed') {
        // Enters the transcript as an ordinary user turn — which is what it became in the
        // conversation, so a reopened task renders it identically.
        setMessages((prev) => [
          ...finalizePendingMessage(prev),
          { kind: 'text', role: 'user', content: message.text, at: Date.now() },
        ])
      } else if (message.type === 'chatSkillToolPicks') {
        setChatPicks(message.value)
      } else if (message.type === 'decisionRoute') {
        setDecisionRoute(message.role === undefined && message.note === undefined ? undefined : message)
      } else if (message.type === 'startupProgress') {
        setStartupWaiting(message.waiting)
      } else if (message.type === 'subAgentRuns') {
        setSubAgents(message.runs)
      } else if (message.type === 'docsIndexHealth') {
        setDocsHealth(message.health)
      } else if (message.type === 'rasterizeSvg') {
        const { requestId } = message
        void svgToPng(message.svg, message.width, message.height, message.scale)
          .then(blobToBase64)
          .then(
            (base64) => props.transport.post({ type: 'rasterizedSvg', requestId, base64 } satisfies UiToHostMessage),
            (error: unknown) => props.transport.post({ type: 'rasterizedSvg', requestId, error: error instanceof Error ? error.message : String(error) } satisfies UiToHostMessage),
          )
      } else if (message.type === 'mentionCandidates') {
        if (latestMentionQuery.current === undefined || message.query === latestMentionQuery.current) {
          setMentionCandidates(message.paths)
          setMentionAnsweredFor(message.query)
        }
      } else if (message.type === 'capabilities') {
        setSupportsVision(message.supportsVision)
        // Another model chosen, or its limit learned: the bar measures against that from now on, not from the next request.
        setUsage((prev) => (prev === undefined || message.contextWindow <= 0 ? prev : { ...prev, contextWindow: message.contextWindow, windowFrom: message.windowFrom }))
        setModelImages(message.modelSeesImages === undefined ? undefined : { sees: message.modelSeesImages, setHere: message.imagesSetHere === true })
        setSpeechReady(message.speechReady === true)
        setModelThinking(
          message.thinkingControl === undefined
            ? undefined
            : {
                control: message.thinkingControl,
                // An older host sends no steps: the control's own.
                steps: message.thinkingSteps ?? (message.thinkingControl === 'levels' ? ['off', 'low', 'medium', 'high'] : message.thinkingControl === 'onoff' ? ['off', 'high'] : []),
                ...(message.thinkingLevel !== undefined ? { level: message.thinkingLevel } : {}),
              },
        )
      } else if (message.type === 'pathPicked') {
        setPickedPath({ purpose: message.purpose, path: message.path })
      } else if (message.type === 'pythonEnvProbe') {
        setPythonProbe({
          ...(message.interpreter !== undefined ? { interpreter: message.interpreter } : {}),
          ...(message.venvDir !== undefined ? { venvDir: message.venvDir } : {}),
          detail: message.detail,
        })
      } else if (message.type === 'tools') {
        // Assigned whole. Unpacking field by field is how every field added later gets
        // silently dropped on the last hop — it has happened in this file before.
        setToolCatalogue(message)
      } else if (message.type === 'schedules') {
        setScheduleSkills(message.skills)
        setSchedules(message.schedules)
        setScheduleTools(message.tools)
        setRunningScheduleId(message.runningId)
        setSchedulerState(message.scheduler)
      } else if (message.type === 'searchLog') {
        setSearchLog(message.entries)
      } else if (message.type === 'chart') {
        /*
         * Appended as its own entry, exactly as a restored transcript derives it.
         *
         * The host decides what is a chart, using the same function the transcript uses — this
         * only places it. Deciding again here is what made a live chart render as nothing.
         */
        setMessages((prev) => [
          ...prev.filter(
            (entry) =>
              !(
                entry.kind === 'text' &&
                entry.role === 'assistant' &&
                entry.pending === true &&
                entry.content.length === 0
              ),
          ),
          {
            kind: 'chart',
            chart: message.chart,
            ...(message.expertInformed === true ? { expertInformed: true } : {}),
            // The role travels with the flag. Copying one and not the other is how this file
            // dropped every field added to the expert message once before (CLAUDE.md), and it is
            // what made every reply read "informed by expert" whoever had answered.
            ...(message.informedBy !== undefined ? { informedBy: message.informedBy } : {}),
          },
        ])
      } else if (message.type === 'chartError') {
        setMessages((prev) => [...prev, { kind: 'chartError', message: message.message }])
      } else if (message.type === 'observerNote') {
        setMessages((prev) => [...prev, { kind: 'observerNote', content: message.text, ...(message.from !== undefined ? { from: message.from } : {}) }])
      } else if (message.type === 'diagram') {
        // Placed exactly as a chart is, and for the same reason: the host decided this was a
        // diagram with the same function the transcript uses, so this only puts it on screen.
        setMessages((prev) => [
          ...prev.filter(
            (entry) =>
              !(
                entry.kind === 'text' &&
                entry.role === 'assistant' &&
                entry.pending === true &&
                entry.content.length === 0
              ),
          ),
          {
            kind: 'diagram',
            diagram: message.diagram,
            ...(message.expertInformed === true ? { expertInformed: true } : {}),
            ...(message.informedBy !== undefined ? { informedBy: message.informedBy } : {}),
          },
        ])
      } else if (message.type === 'diagramError') {
        setMessages((prev) => [...prev, { kind: 'diagramError', message: message.message }])
      } else if (message.type === 'searchProbe') {
        setSearchProbes((current) => ({
          ...current,
          [message.target]: {
            query: message.query,
            text: message.text,
            ...(message.error !== undefined ? { error: message.error } : {}),
          },
        }))
        setProbeRunning((current) => ({ ...current, [message.target]: false }))
      } else if (message.type === 'dispatcher') {
        setDispatcher({
          enabled: message.enabled,
          hiddenTools: message.hiddenTools,
          skills: message.skills,
          hiddenSkills: message.hiddenSkills,
          ...(message.docsIndex !== undefined ? { docsIndex: message.docsIndex } : {}),
        })
      } else if (message.type === 'projectSettings') {
        // Assigned whole, like every other message here — copying fields is how a field added
        // later is silently dropped on the last hop.
        setProjectSettings(message)
      } else if (message.type === 'docsIndexed') {
        setDocsIndexing(false)
        setDocsResult({
          ...(message.indexed !== undefined ? { indexed: message.indexed } : {}),
          ...(message.index !== undefined ? { index: message.index } : {}),
          ...(message.error !== undefined ? { error: message.error } : {}),
        })
      } else if (message.type === 'expertSpend') {
        setExpertSpend({
          usd: message.usd,
          consultations: message.consultations,
          unpriced: message.unpriced,
          ...(message.usage !== undefined ? { usage: message.usage } : {}),
          ...(message.exhausted !== undefined ? { exhausted: message.exhausted } : {}),
          maxSpendUsd: message.maxSpendUsd,
          maxConsultations: message.maxConsultations,
          overridden: message.overridden,
          ...(message.estimate !== undefined ? { estimate: message.estimate } : {}),
        })
      } else if (message.type === 'mcpServerSaved') {
        setMcpSavedTick((tick) => tick + 1)
      } else if (message.type === 'embedder') {
        /*
         * Assigned whole, never field by field.
         *
         * It was unpacked one field at a time, and it had already drifted: the host sent
         * `indexAlias` and `skillsAlias` and this dropped both on the floor. Saving a team alias
         * therefore wrote it to disk correctly, and the panel never heard - so the button never
         * flipped to "saved", the Publish step stayed disabled, and pressing Save looked like it
         * did nothing at all.
         *
         * This is the same defect as the expert message (CLAUDE.md, "the bug shape that keeps
         * costing the most time") and it recurred here for the same reason: a field-by-field copy
         * silently discards whatever is added to the protocol next. `App.embedderMessage.test.ts`
         * reads this file and fails on the shape rather than waiting for the symptom.
         */
        // `type` is the discriminant and is not part of the state; everything else is, whether
        // or not this file has been taught its name.
        const { type: embedderDiscriminant, ...embedderState } = message
        void embedderDiscriminant
        setEmbedder(embedderState)
      } else if (message.type === 'skillImage') {
        setSkillImages((current) => ({
          ...current,
          [`${message.skill}/${message.image}`]: {
            ...(message.dataUri !== undefined ? { dataUri: message.dataUri } : {}),
            ...(message.problem !== undefined ? { problem: message.problem } : {}),
          },
        }))
      } else if (message.type === 'skills') {
        setSkills(message.skills)
        setSkillIssues(message.issues)
        setSkillKeepPrivate(message.keepPrivate ?? [])
        setSkillDefaults(message.skillDefaults ?? {})
        setSkillsDir(message.skillsDir)
        setSkillExtraDirs(message.extraDirs)
        setOpenCodeSkillDirs(message.openCodeSkillDirs ?? [])
      } else if (message.type === 's3') {
        setS3(message)
      } else if (message.type === 'python') {
        setPythonStatus(message.status)
        setPythonSettings(message.settings)
      } else if (message.type === 'embedderModels') {
        setEmbedderModels(message.models)
        setEmbedderModelsWarning(message.warning)
        setEmbedderModelsLoading(false)
      } else if (message.type === 'pythonToolSource') {
        setPythonSources((current) => ({
          ...current,
          [message.name]: {
            ...(message.source !== undefined ? { source: message.source } : {}),
            ...(message.problem !== undefined ? { problem: message.problem } : {}),
          },
        }))
      } else if (message.type === 'pythonApprovalProblems') {
        // Replaced wholesale, never merged: an empty map is how a row that has since been fixed
        // stops showing the reason it failed last time.
        setPythonApprovalProblems(message.problems)
        setPythonApproving({})
      } else if (message.type === 'pythonApprovalProgress') {
        setPythonApproving((current) => {
          const next = { ...current }
          if (message.approved) next[message.name] = 'done'
          else delete next[message.name]
          return next
        })
      } else if (message.type === 'bucketSkillDeletePlan') {
        setBucketDeletePlan(message)
      } else if (message.type === 'shareSections') {
        /*
         * Assigned whole rather than unpacked field by field.
         *
         * The handover notes name this exact shape as the bug that survived three rounds of
         * inspection: `App.tsx` unpacked the expert message field by field, so every field added
         * to the protocol was silently dropped on the way to the panel.
         */
        // A panel's own export or import (the decision model's, the reranker's) is shown in that panel.
        if (message.only === undefined) setShare(message)
      } else if (message.type === 'embedderSaved') {
        setEmbedderSavedTick((tick) => tick + 1)
      } else if (message.type === 'indexProgress') {
        setIndexProgress(message.progress)
      } else if (message.type === 'outlookFolders') {
        setMailTree({
          folders: message.folders ?? [],
          loading: false,
          ...(message.error !== undefined ? { error: message.error } : {}),
          ...(message.incomplete === true ? { incomplete: true } : {}),
        })
      } else if (message.type === 'indexingProgress') {
        setIndexingProgress({
          kind: message.kind,
          phase: message.phase,
          running: message.running,
          ...(message.done !== undefined ? { done: message.done } : {}),
          ...(message.total !== undefined ? { total: message.total } : {}),
          ...(message.detail !== undefined ? { detail: message.detail } : {}),
        })
      } else if (message.type === 'datasetStatus') {
        setDatasets({
          datasets: message.datasets,
          tools: message.tools,
          stores: message.stores,
          defaultStoreLabel: message.defaultStoreLabel,
          semantic: message.semantic,
          guidance: message.guidance,
        })
      } else if (message.type === 'mailStatus') {
        setMailStatus({
          enabled: message.enabled,
          available: message.available,
          folders: message.folders,
          syncMinutes: message.syncMinutes,
          retentionMonths: message.retentionMonths,
          indexed: message.indexed,
          ...(message.oldest !== undefined ? { oldest: message.oldest } : {}),
          ...(message.newest !== undefined ? { newest: message.newest } : {}),
          sizeBytes: message.sizeBytes,
          semantic: message.semantic,
          ...(message.storeId !== undefined ? { storeId: message.storeId } : {}),
          stores: message.stores,
          ...(message.busy !== undefined ? { busy: message.busy } : {}),
          ...(message.lastResult !== undefined ? { lastResult: message.lastResult } : {}),
        })
      } else if (message.type === 'transcription') {
        const resolve = transcriptions.current.get(message.id)
        transcriptions.current.delete(message.id)
        resolve?.({
          ...(message.text !== undefined ? { text: message.text } : {}),
          ...(message.error !== undefined ? { error: message.error } : {}),
          ...(message.tidied === true ? { tidied: true } : {}),
        })
      } else if (message.type === 'teamSkillsPublished') {
        // Whole, so a field added to the report reaches the panel.
        const { type: _type, ...result } = message
        void _type
        setTeamSkillsResult(result)
      } else if (message.type === 'project') {
        setProject(message)
      } else if (message.type === 'projectStamp') {
        setProjectStamp(message)
      } else if (message.type === 'indexRenames') {
        setIndexRenames(message)
      } else if (message.type === 'pythonInstall') {
        setPythonInstall(message)
      } else if (message.type === 'atlassian') {
        setAtlassian(message.products)
      } else if (message.type === 'atlassianSaved') {
        setAtlassianSavedTicks((ticks) => ({ ...ticks, [message.product]: (ticks[message.product] ?? 0) + 1 }))
      } else if (message.type === 'atlassianTest') {
        setAtlassianTesting((testing) => ({ ...testing, [message.product]: false }))
        setAtlassianTests((tests) => ({
          ...tests,
          [message.product]: {
            ok: message.ok,
            detail: message.detail,
            ...(message.diagnostics !== undefined ? { diagnostics: message.diagnostics } : {}),
          },
        }))
      } else if (message.type === 'teamSkillsIndexStatus') {
        setTeamSkillsStatusLoading(false)
        setTeamSkillsStatus(message.entries)
        setTeamSkillsStatusError(message.error)
      } else if (message.type === 'teamAliasAttached') {
        setAliasResult({
          ...(message.alias !== undefined ? { alias: message.alias } : {}),
          ...(message.index !== undefined ? { index: message.index } : {}),
          ...(message.attributed !== undefined ? { attributed: message.attributed } : {}),
          ...(message.error !== undefined ? { error: message.error } : {}),
        })
      } else if (message.type === 'indexResult') {
        setIndexProgress(undefined)
        setIndexResult({
          ...(message.result !== undefined ? { result: message.result } : {}),
          ...(message.error !== undefined ? { error: message.error } : {}),
        })
      } else if (message.type === 'storeSync') {
        setStoreSync({
          running: message.running,
          ...(message.copied !== undefined ? { copied: message.copied } : {}),
          ...(message.error !== undefined ? { error: message.error } : {}),
          ...(message.fromLabel !== undefined ? { fromLabel: message.fromLabel } : {}),
        })
      } else if (message.type === 'searchConnectionSaved') {
        setSearchSavedTick((tick) => tick + 1)
      } else if (message.type === 'network') {
        setNetwork(message.settings)
      } else if (message.type === 'plan') {
        setPlan(message.plan)
      } else if (message.type === 'planProgress') {
        setPlanCheckpoints(message.checkpoints)
      } else if (message.type === 'agents') {
        /*
         * The whole message, not field by field.
         *
         * CLAUDE.md records what happened the last time a panel's state was unpacked one field at
         * a time: every field added afterwards was silently dropped on the way through, the host
         * was correct, the protocol was correct, and the panel quietly discarded the answer.
         */
        setAgents(message)
        // Applied immediately so a colour change is visible without a round trip through save.
        // The roles in the message, so a user-defined one gets a colour of its own rather
        // than falling through to the expert's.
        applyAgentColors(
          message.colors,
          message.roles.map((entry) => entry.role),
        )
      } else if (message.type === 'expert') {
        /*
         * Everything except the discriminant, rather than a hand-copied list.
         *
         * This used to name each field, and every field added since was silently dropped here —
         * the measured price, whether the plan reports cost, the measuring step, the keep-alive
         * setting. The bridge sent them, the panel never saw them, and the symptom was a button
         * that appeared to do nothing while the log said it had worked.
         *
         * The whole message is assigned: it is a variable rather than a fresh literal, so the
         * extra `type` is accepted and carrying it costs nothing.
         */
        setExpert(message)
        // The composer badge means "usable", not merely "switched on".
        setExpertEnabled(message.enabled && message.available)
      } else if (message.type === 'tasks') {
        setTasks(message.tasks)
        setActiveTaskId(message.activeTaskId)
      } else if (message.type === 'taskRestored') {
        // A wholesale replacement, not a merge: this arrives on panel load and when a task
        // is opened, and in both cases the previous transcript is no longer what's shown.
        setMessages(message.entries)
        setActiveTaskId(message.taskId)
        // Keys are positions in *this* transcript; the last one's reactions mean nothing here.
        setReactions({})
        setReplyTo(undefined)
        setError(undefined)
        setPendingApproval(undefined)
        setIsStreaming(false)
        // The rollback point belongs to the session that took it, not to the transcript.
        setCanRollback(false)
      }
    })

    /*
     * The draft is kept by the host as well, half a second after typing pauses, and asked for once: a host that
     * restarted on a new port gives this page fresh storage, and the draft must not go with the old one.
     */
    let draftTimer: ReturnType<typeof setTimeout> | undefined
    setDraftSink((text) => {
      clearTimeout(draftTimer)
      draftTimer = setTimeout(() => props.transport.post({ type: 'saveComposerDraft', text } satisfies UiToHostMessage), 500)
    })
    props.transport.post({ type: 'requestComposerDraft' } satisfies UiToHostMessage)

    // Fetch once on mount so the fresh-install CTA (or the chat) can render correctly
    // without the user having to open Settings first.
    props.transport.post({ type: 'requestProfiles' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestSettings' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestStartupProgress' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestSubAgentRuns' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestDocsIndexHealth' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestChatSkillToolPicks' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestMcp' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestExpert' } satisfies UiToHostMessage)
    /*
     * Without this the Agents tab renders its initial empty state for ever: no roles, no
     * providers to assign, and Claude reported as absent — which is what was reported, three
     * symptoms of one missing line. `agentsRequested.test.ts` reads this file, because a request
     * that is never sent is invisible to any test of the thing that would have answered it.
     */
    props.transport.post({ type: 'requestAgents' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestPlan' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestSearch' } satisfies UiToHostMessage)
    /*
     * Also what starts the mail timer, if it is configured. The panel opening is the first
     * moment the bridge is reliably alive with settings loaded, which is the same signal MCP
     * uses to connect - so nothing that reads mail is started at editor startup.
     */
    props.transport.post({ type: 'requestMailStatus' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestDatasetStatus' } satisfies UiToHostMessage)
    // Asked for alongside the search state, since that is the tab that shows it.
    props.transport.post({ type: 'requestProjectSettings' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestNetwork' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestPython' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestSkills' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestS3' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestAtlassian' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestProject' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestSchedules' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestTools' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestVariables' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestCredentials' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestLsp' } satisfies UiToHostMessage)
    props.transport.post({ type: 'requestReviews' } satisfies UiToHostMessage)

    return unsubscribe
  }, [props.transport])

  /*
   * The active provider's models, for the dropdown beside it under the message box: asked for again whenever the
   * provider changes. A gateway with no list answers empty, and the dropdown then shows the current model alone.
   */
  useEffect(() => {
    if (chatProfileId === undefined) return undefined
    const id = chatProfileId
    const unsubscribe = props.transport.onMessage((raw) => {
      const message = raw as HostToUiMessage
      if (message.type === 'profileModels' && message.profileId === id) setActiveModels({ profileId: id, models: message.models })
    })
    props.transport.post({ type: 'requestProfileModels', profileId: id } satisfies UiToHostMessage)
    return unsubscribe
  }, [props.transport, chatProfileId])

  const openSettings = (): void => {
    const outgoing: UiToHostMessage = { type: 'requestProfiles' }
    props.transport.post(outgoing)
    setView('settings')
  }

  const send = (text: string, images: ImageAttachmentInput[]): void => {
    if (isStreaming) {
      // Queued host-side: the loop consumes it mid-turn, and this webview can be destroyed
      // and rebuilt at any moment, so it cannot be the one holding the queue.
      /*
       * Images go with it.
       *
       * They were dropped here: a screenshot pasted into a message sent mid-turn reached nothing,
       * silently, and the model was then asked about a picture it had never been given.
       */
      props.transport.post({
        type: 'queueMessage',
        text,
        ...(images.length > 0 ? { images } : {}),
        ...(replyTo !== undefined ? { replyTo } : {}),
      } satisfies UiToHostMessage)
      setReplyTo(undefined)
      return
    }
    setError(undefined)
    // The transcript shows what the user typed, mentions unexpanded — the host attaches
    // the file contents on the way to the model, and echoing them here would bury the
    // question under the source it refers to.
    /*
     * Composed with the function the host uses, from the reactions the host still holds, so the
     * live bubble reads exactly as the saved transcript will after a reload.
     */
    const pendingReactions = pendingFeedbackKeys.flatMap((key) => (reactions[key] !== undefined ? [reactions[key]] : []))
    const composed = composeUserText(text, { replyTo, reactions: pendingReactions })
    // The pictures go in the bubble they were sent with, as the saved chat shows them after a reload.
    const pictures = images.map((image) => `data:${image.mediaType};base64,${image.data}`)
    setMessages((prev) => [...prev, { kind: 'text', role: 'user', content: composed, at: Date.now(), ...(pictures.length > 0 ? { images: pictures } : {}) }])
    setIsStreaming(true)
    const outgoing: UiToHostMessage = {
      type: 'sendMessage',
      text,
      ...(images.length > 0 ? { images } : {}),
      ...(replyTo !== undefined ? { replyTo } : {}),
    }
    props.transport.post(outgoing)
    setReplyTo(undefined)
  }

  const feedback = {
    reactions: Object.fromEntries(Object.entries(reactions).map(([key, value]) => [key, value.reaction])),
    pendingKeys: new Set(pendingFeedbackKeys),
    onReply: (quote: MessageQuote) => setReplyTo(quote),
    onReact: (key: string, reaction: Reaction | undefined, quote: MessageQuote) => {
      setReactions((prev) => {
        const next = { ...prev }
        if (reaction === undefined) delete next[key]
        else next[key] = { reaction, quote }
        return next
      })
      props.transport.post({
        type: 'reactToMessage',
        key,
        quote,
        ...(reaction !== undefined ? { reaction } : {}),
      } satisfies UiToHostMessage)
    },
  }

  const unqueue = (index: number): void => {
    props.transport.post({ type: 'unqueueMessage', index } satisfies UiToHostMessage)
  }

  /**
   * The query the picker is showing results for. Answers arrive out of order - each keystroke
   * sends one, and a search for `ab` can finish after the one for `abc` - so only the answer to
   * the latest question may replace the list. Otherwise a slow, stale answer wins.
   */
  const latestMentionQuery = useRef<string | undefined>(undefined)
  // One per panel: it listens only while a file is being read.
  const [stageFile] = useState(() => stageFileWith(props.transport))
  const [complete] = useState(() => completeWith(props.transport))
  const queryMentions = (query: string): void => {
    latestMentionQuery.current = query
    props.transport.post({ type: 'requestMentionCandidates', query } satisfies UiToHostMessage)
  }

  const cancel = (): void => {
    const outgoing: UiToHostMessage = { type: 'cancel' }
    props.transport.post(outgoing)
  }

  const decideApproval = (id: string, decision: ApprovalDecision): void => {
    setPendingApproval(undefined)
    props.transport.post({ type: 'approvalResponse', id, decision } satisfies UiToHostMessage)
  }

  const alwaysAllow = (id: string, scope: 'tool' | 'command' | 'folder'): void => {
    setPendingApproval(undefined)
    props.transport.post({ type: 'approvalResponseAlways', id, scope } satisfies UiToHostMessage)
  }

  const changeMode = (nextModeId: string): void => {
    setModeId(nextModeId)
    props.transport.post({ type: 'setMode', modeId: nextModeId } satisfies UiToHostMessage)
  }

  const setAutoApprove = (group: ApprovableGroup, enabled: boolean): void => {
    props.transport.post({ type: 'setAutoApprove', group, enabled } satisfies UiToHostMessage)
  }
  const revokeTool = (toolName: string): void => {
    props.transport.post({ type: 'revokeAllowedTool', toolName } satisfies UiToHostMessage)
  }
  const revokeCommand = (command: string): void => {
    props.transport.post({ type: 'revokeAllowedCommand', command } satisfies UiToHostMessage)
  }
  const openHistory = (): void => {
    props.transport.post({ type: 'requestTasks' } satisfies UiToHostMessage)
    setView('history')
  }
  const openTask = (id: string): void => {
    props.transport.post({ type: 'openTask', id } satisfies UiToHostMessage)
    // Switch immediately rather than waiting for `taskRestored`; the host replaces the
    // transcript when it arrives, and leaving the user staring at the list feels broken.
    setView('chat')
  }
  const newTask = (): void => {
    props.transport.post({ type: 'newTask' } satisfies UiToHostMessage)
    setView('chat')
  }
  const deleteTask = (id: string): void => {
    props.transport.post({ type: 'deleteTask', id } satisfies UiToHostMessage)
  }

  const requestModels = (profile: ProfileInput): void => {
    setModelsLoading(true)
    setModelsWarning(undefined)
    props.transport.post({ type: 'requestModels', profile } satisfies UiToHostMessage)
  }
  const runTestConnection = (profile: ProfileInput): void => {
    setTestRunning(true)
    setTestResult(undefined)
    props.transport.post({ type: 'testConnection', profile } satisfies UiToHostMessage)
  }
  /** Results belong to the profile that produced them; opening another must not inherit them. */
  const resetProviderProbes = (): void => {
    setModels([])
    setModelsWarning(undefined)
    setModelsLoading(false)
    setTestResult(undefined)
    setTestRunning(false)
  }
  /*
   * One object, handed to both tabs.
   *
   * The Skills tab manages the connections and the Python tab only picks one, but they read the
   * same list and post the same messages — built here so the two cannot drift into disagreeing
   * about what is configured.
   */
  const s3Props =
    s3 === undefined
      ? undefined
      : {
          connections: s3.connections,
          problems: s3.problems,
          onSaveConnection: (
            connection: {
              id?: string
              label: string
              bucket: string
              region: string
              accessKeyId: string
              endpoint?: string
              pathStyle?: boolean
              prefix?: string
              readOnly?: boolean
            },
            secret: string,
            sessionToken: string,
          ) =>
            props.transport.post({
              type: 'saveS3Connection',
              connection,
              // Empty means "leave the stored one alone", never "clear it" — the field is
              // write-only across the bridge, so a blank box is what a set key looks like.
              ...(secret.trim().length > 0 ? { secret } : {}),
              ...(sessionToken.trim().length > 0 ? { sessionToken } : {}),
            } satisfies UiToHostMessage),
          onDeleteConnection: (id: string) =>
            props.transport.post({ type: 'deleteS3Connection', id } satisfies UiToHostMessage),
        }

  const skillsS3 =
    s3Props === undefined || s3 === undefined
      ? undefined
      : {
          ...s3Props,
          mirrors: s3.skills,
          folders: s3.skillsFolders,
          ...(s3.lastSkillsSync !== undefined ? { lastSync: s3.lastSkillsSync } : {}),
          onSaveMirrors: (mirrors: S3Mirror[]) =>
            props.transport.post({
              type: 'saveS3Mirrors',
              kind: 'skills',
              mirrors,
            } satisfies UiToHostMessage),
          onSync: () => props.transport.post({ type: 'syncS3', kind: 'skills' } satisfies UiToHostMessage),
        }

  const toolsS3 =
    s3Props === undefined || s3 === undefined
      ? undefined
      : {
          ...s3Props,
          mirrors: s3.tools,
          folders: s3.toolsFolders,
          ...(s3.lastToolsSync !== undefined ? { lastSync: s3.lastToolsSync } : {}),
          onSaveMirrors: (mirrors: S3Mirror[]) =>
            props.transport.post({
              type: 'saveS3Mirrors',
              kind: 'tools',
              mirrors,
            } satisfies UiToHostMessage),
          onSync: () => props.transport.post({ type: 'syncS3', kind: 'tools' } satisfies UiToHostMessage),
        }

  /** The team skills panel's state and actions: shown in Settings → Project, read by the Skills tab. */
  const skillsTeam: SkillsTabProps['team'] = {
    // Both spellings, merged by the one function that owns them — a config written
    // before the list existed still reads back as a one-name list.
    aliases: skillAliases({ embedder } as never),
    // Resolved host-side; the panel only reports it, because it is derived rather
    // than chosen and `embedder.indexName` is where it is changed.
    ...(embedder?.skillsIndexName !== undefined
      ? { collection: embedder.skillsIndexName }
      : {}),
    onSaveAliases: (aliases: string[]) =>
      props.transport.post({
        type: 'saveSkillsAlias',
        aliases,
      } satisfies UiToHostMessage),
    onPublish: (keepPrivate: string[], all?: boolean) => {
      setTeamSkillsResult(undefined)
      props.transport.post({ type: 'publishTeamSkills', keepPrivate, ...(all === true ? { all: true } : {}) } satisfies UiToHostMessage)
    },
    skillNames: skills.map((skill) => skill.name),
    keepPrivate: skillKeepPrivate,
    onSaveSelection: (keepPrivate: string[]) =>
      props.transport.post({ type: 'saveTeamSkillSelection', keepPrivate } satisfies UiToHostMessage),
    onClear: () => {
      setTeamSkillsResult(undefined)
      props.transport.post({ type: 'clearTeamSkills' } satisfies UiToHostMessage)
    },
    onStop: () =>
      props.transport.post({
        type: 'cancelIndexing',
        kind: 'teamSkills',
      } satisfies UiToHostMessage),
    publishing: indexingProgress?.kind === 'teamSkills' && indexingProgress.running,
    progress: indexingProgress?.kind === 'teamSkills' ? indexingProgress : undefined,
    result: teamSkillsResult,
    status: teamSkillsStatus,
    statusError: teamSkillsStatusError,
    statusLoading: teamSkillsStatusLoading,
    onRefreshStatus: () => {
      setTeamSkillsStatusLoading(true)
      setTeamSkillsStatusError(undefined)
      props.transport.post({ type: 'requestTeamSkillsIndexStatus' } satisfies UiToHostMessage)
    },
    // Keyed by its own target, so it never shows the docs probe's result or vice versa.
    probe: { running: probeRunning.teamSkills === true, result: searchProbes.teamSkills },
    onProbe: (query: string, target: ProbeTarget) => {
      setProbeRunning((current) => ({ ...current, [target]: true }))
      props.transport.post({
        type: 'runSearchProbe',
        query,
        target,
      } satisfies UiToHostMessage)
    },
    onClearProbe: () => clearProbe('teamSkills'),
  }

  const searchProps = {
    connections: searchConnections,
    activeConnectionId: activeSearchId,
    indexes: searchIndexes,
    ...(searchIndexesWarning !== undefined ? { indexesWarning: searchIndexesWarning } : {}),
    ...(searchTestResult !== undefined ? { testResult: searchTestResult } : {}),
    savedTick: searchSavedTick,
    onSave: (connection: SearchConnectionInput) => {
      setError(undefined)
      props.transport.post({ type: 'saveSearchConnection', connection } satisfies UiToHostMessage)
    },
    onDelete: (id: string) =>
      props.transport.post({ type: 'deleteSearchConnection', id } satisfies UiToHostMessage),
    onSyncFrom: (fromId: string) => {
      setStoreSync({ running: true })
      props.transport.post({ type: 'syncVectorStore', fromId } satisfies UiToHostMessage)
    },
    ...(storeSync !== undefined ? { sync: storeSync } : {}),
    onSetActive: (id: string | undefined, forProject?: boolean) =>
      props.transport.post({
        type: 'setActiveSearchConnection',
        id,
        ...(forProject === true ? { forProject: true } : {}),
      } satisfies UiToHostMessage),
    project: projectSettings,
    onClearProject: () =>
      props.transport.post({ type: 'clearProjectSettings' } satisfies UiToHostMessage),
    onListIndexes: (connection: SearchConnectionInput) =>
      props.transport.post({ type: 'requestSearchIndexes', connection } satisfies UiToHostMessage),
    onTest: (connection: SearchConnectionInput) => {
      setSearchTestResult(undefined)
      props.transport.post({ type: 'testSearchConnection', connection } satisfies UiToHostMessage)
    },
    indexing: {
      embedder,
      profiles,
      connectionLabel: searchConnections.find((connection) => connection.id === activeSearchId)
        ?.label,
      progress: indexProgress,
      lastResult: indexResult,
      models: embedderModels,
      modelsWarning: embedderModelsWarning,
      modelsLoading: embedderModelsLoading,
      savedTick: embedderSavedTick,
      onRequestModels: (profileId: string) => {
        // Cleared first so a stale catalogue from the previous profile is never shown
        // against the new one.
        setEmbedderModels([])
        setEmbedderModelsWarning(undefined)
        setEmbedderModelsLoading(true)
        props.transport.post({ type: 'requestEmbedderModels', profileId } satisfies UiToHostMessage)
      },
      onSaveEmbedder: (profileId: string, model: string, dimensions: number) => {
        setError(undefined)
        // The model only. Names and aliases are omitted — which the host reads as "unchanged" —
        // because they are edited in Settings → Project now.
        props.transport.post({ type: 'saveEmbedder', profileId, model, dimensions } satisfies UiToHostMessage)
      },
      onStartIndexing: () => {
        setIndexResult(undefined)
        props.transport.post({ type: 'startIndexing' } satisfies UiToHostMessage)
      },
      onClearIndex: () =>
        props.transport.post({ type: 'clearCodebaseIndex' } satisfies UiToHostMessage),
      onCancelIndexing: () =>
        props.transport.post({ type: 'cancelIndexing' } satisfies UiToHostMessage),
    },
    dispatcher: {
      enabled: dispatcher.enabled,
      hiddenTools: dispatcher.hiddenTools,
      skills: dispatcher.skills,
      hiddenSkills: dispatcher.hiddenSkills,
      ...(dispatcher.docsIndex !== undefined ? { docsIndex: dispatcher.docsIndex } : {}),
      indexing: docsIndexing,
      ...(docsResult !== undefined ? { result: docsResult } : {}),
      // Semantic matching needs both a place to put vectors and something to make them with.
      retrievalReady: activeSearchId !== undefined && embedder?.model !== undefined,
      onToggle: (enabled: boolean) => {
        setDispatcher((current) => ({ ...current, enabled }))
        props.transport.post({ type: 'setDispatcher', enabled } satisfies UiToHostMessage)
      },
      onToggleSkills: (enabled: boolean) => {
        setDispatcher((current) => ({ ...current, skills: enabled }))
        props.transport.post({ type: 'setSkillRetrieval', enabled } satisfies UiToHostMessage)
      },
      onIndexDocs: (kind?: 'tool' | 'skill') => {
        setDocsResult(undefined)
        setDocsIndexing(true)
        props.transport.post({
          type: 'indexDocs',
          ...(kind === undefined ? {} : { kind }),
        } satisfies UiToHostMessage)
      },
      onClearDocsIndex: () => {
        setDocsResult(undefined)
        setDocsIndexing(true)
        props.transport.post({ type: 'clearDocsIndex' } satisfies UiToHostMessage)
      },
    },
    activity: {
      entries: searchLog,
      probe: searchProbes.docs,
      probeRunning: probeRunning.docs === true,
      onProbe: (query: string, target: ProbeTarget) => {
        clearProbe(target)
        setProbeRunning((current) => ({ ...current, [target]: true }))
        props.transport.post({ type: 'runSearchProbe', query, target } satisfies UiToHostMessage)
      },
      onClear: () => props.transport.post({ type: 'clearSearchLog' } satisfies UiToHostMessage),
      // Local state: the result was never stored host-side, so dismissing it is a UI concern.
      onClearProbe: () => clearProbe('docs'),
    },
  }

  const saveExpert = (
    enabled: boolean,
    path: string,
    model: string,
    limits: { maxSpendUsd: number; maxConsultations: number },
  ): void => {
    props.transport.post({
      type: 'setExpert',
      enabled,
      ...(path.length > 0 ? { path } : {}),
      ...(model.length > 0 ? { model } : {}),
      maxSpendUsd: limits.maxSpendUsd,
      maxConsultations: limits.maxConsultations,
    } satisfies UiToHostMessage)
  }
  const saveMcpServer = (
    name: string,
    previousName: string | undefined,
    config: McpServerConfig,
  ): void => {
    setError(undefined)
    props.transport.post({
      type: 'saveMcpServer',
      name,
      ...(previousName !== undefined ? { previousName } : {}),
      config,
    } satisfies UiToHostMessage)
  }
  /** Opens a skill or Python tool in a real editor tab, where an edit actually saves. */
  const openManagedFile = (filePath: string): void => {
    props.transport.post({ type: 'openManagedFile', path: filePath } satisfies UiToHostMessage)
  }
  const browseForPath = (request: {
    purpose: string
    kind: 'file' | 'folder'
    extensions?: string[]
  }): void => {
    // Cleared first so picking the same path twice in a row still registers as a change.
    setPickedPath(undefined)
    props.transport.post({ type: 'browseForPath', ...request } satisfies UiToHostMessage)
  }
  const detectPython = (venvDir: string, script: string): void => {
    props.transport.post({ type: 'probePythonEnv', venvDir, script } satisfies UiToHostMessage)
  }
  const deleteMcpServer = (name: string): void => {
    props.transport.post({ type: 'deleteMcpServer', name } satisfies UiToHostMessage)
  }
  const saveMcp = (json: string): void => {
    props.transport.post({ type: 'saveMcpServers', json } satisfies UiToHostMessage)
  }
  const restartMcp = (name: string): void => {
    props.transport.post({ type: 'restartMcpServer', name } satisfies UiToHostMessage)
  }
  const setMcpServerEnabled = (name: string, enabled: boolean): void => {
    props.transport.post({ type: 'setMcpServerEnabled', name, enabled } satisfies UiToHostMessage)
  }
  const connectMcp = (name: string): void => {
    props.transport.post({ type: 'connectMcpServer', name } satisfies UiToHostMessage)
  }
  const setMcpToolPermission = (
    server: string,
    tool: string,
    permission: McpToolPermission,
  ): void => {
    props.transport.post({
      type: 'setMcpToolPermission',
      server,
      tool,
      permission,
    } satisfies UiToHostMessage)
  }

  /**
   * The props for "bring them in from another folder", for either kind.
   *
   * One builder rather than two blocks, because the two differ only in a word - and two copies of
   * one fact is the defect this repository has paid for more than any other.
   */
  const migrateProps = (
    kind: 'skills' | 'tools',
    s3: { mirrors?: { enabled?: boolean | undefined; publish?: boolean | undefined }[] } | undefined,
  ): {
    destination?: string
    onMigrate: (from: string) => void
    onBrowse: () => void
    picked?: string
    canPublishAll: boolean
    onPublishAll: () => void
  } => {
    const purpose = `migrate-${kind}`
    const destination =
      kind === 'skills' ? skillsDir : pythonStatus?.toolsDir
    return {
      ...(destination !== undefined ? { destination } : {}),
      onMigrate: (from: string) =>
        props.transport.post({ type: 'migrateFolder', kind, from } satisfies UiToHostMessage),
      onBrowse: () => browseForPath({ purpose, kind: 'folder' }),
      ...(pickedPath?.purpose === purpose ? { picked: pickedPath.path } : {}),
      // Offered only where there is somewhere to publish to, rather than shown and failing.
      canPublishAll:
        s3?.mirrors?.some((mirror) => mirror.enabled === true && mirror.publish === true) === true,
      onPublishAll: () =>
        props.transport.post({ type: 'publishAllToBucket', kind } satisfies UiToHostMessage),
    }
  }

  const rollback = (): void => {
    props.transport.post({ type: 'rollback' } satisfies UiToHostMessage)
  }

  const saveProfile = (input: ProfileInput): void => {
    props.transport.post({ type: 'saveProfile', profile: input } satisfies UiToHostMessage)
  }
  const duplicateProfile = (id: string): void => {
    props.transport.post({ type: 'duplicateProfile', id } satisfies UiToHostMessage)
  }
  const deleteProfile = (id: string): void => {
    props.transport.post({ type: 'deleteProfile', id } satisfies UiToHostMessage)
  }
  const setActiveProfile = (id: string): void => {
    props.transport.post({ type: 'setActiveProfile', id } satisfies UiToHostMessage)
  }
  /*
   * Both buttons now *ask*, and the chooser appears when the host answers.
   *
   * Export used to write the whole file immediately and import used to read and save in one act,
   * so the first sight of what a colleague's file contained was your own settings already
   * replaced. See `config/share.ts`.
   */
  const exportConfig = (): void => {
    setShare(undefined)
    setShareNote(undefined)
    props.transport.post({ type: 'requestShareSections' } satisfies UiToHostMessage)
  }
  // The file's text, where the page read it (no Open dialog in this host): sent again with the import.
  const importContent = useRef<string | undefined>(undefined)
  const [shareNote, setShareNote] = useState<string | undefined>(undefined)
  const importConfig = (): void => {
    setShare(undefined)
    setShareNote(undefined)
    importContent.current = undefined
    if (filesInPage()) {
      void pickTextFile().then((file) => {
        if (file === undefined) return
        importContent.current = file.content
        props.transport.post({ type: 'previewImport', content: file.content, fileName: file.name } satisfies UiToHostMessage)
      })
      return
    }
    props.transport.post({ type: 'previewImport' } satisfies UiToHostMessage)
  }
  const confirmShare = (selected: string[], seatProviders: Record<string, string> = {}): void => {
    if (share === undefined) return
    props.transport.post(
      share.direction === 'export'
        ? ({ type: 'exportConfig', sections: selected } satisfies UiToHostMessage)
        : ({
            type: 'importConfig',
            sections: selected,
            // The file the preview opened, so nobody is made to find it twice.
            ...(share.path !== undefined ? { path: share.path } : {}),
            ...(importContent.current !== undefined ? { content: importContent.current } : {}),
            // A seat held with one of the importer's own providers; the model name stays the file's.
            ...(Object.keys(seatProviders).length > 0 ? { seatProviders } : {}),
          } satisfies UiToHostMessage),
    )
    setShare(undefined)
  }

  const handoffRunning = handoff !== undefined && handoff.phase !== 'failed' && handoff.phase !== 'cancelled'
  const hasNoProviders = profilesLoaded && profiles.length === 0

  /*
   * Saving a file the panel made. Through the host's Save dialog where it has one - a webview and
   * Fire Code's window ignore a download link - and as a browser download otherwise. Each request
   * waits for its own answer; one that never comes resolves as an error after a minute, so a button
   * cannot stay on "Saving…" for ever.
   */
  const saveFile: SaveFile = useCallback(
    async (name: string, blob: Blob): Promise<SaveOutcome> => {
      if (!savesFiles) return await downloadFile(name, blob)
      const requestId = `save-${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`
      const base64 = await blobToBase64(blob)
      return await new Promise<SaveOutcome>((resolve) => {
        const timer = setTimeout(() => {
          stop()
          resolve({ error: 'No answer from Light Code about the save. Try again.' })
        }, 60_000)
        const stop = props.transport.onMessage((raw) => {
          const message = raw as HostToUiMessage
          if (message.type !== 'fileSaved' || message.requestId !== requestId) return
          clearTimeout(timer)
          stop()
          resolve(
            message.error !== undefined
              ? { error: message.error }
              : message.path !== undefined
                ? { path: message.path }
                : { cancelled: true },
          )
        })
        props.transport.post({ type: 'saveFile', requestId, name, base64 } satisfies UiToHostMessage)
      })
    },
    [savesFiles, props.transport],
  )

  // An export this host could not save itself (no Save dialog): saved here. A seat panel's own (`only`) is that panel's.
  useEffect(
    () =>
      props.transport.onMessage((raw) => {
        const message = raw as HostToUiMessage
        if (message.type !== 'exportFile' || message.only !== undefined) return
        void saveExport(saveFile, message).then(setShareNote)
      }),
    [props.transport, saveFile],
  )

  // Python tools waiting for review: shown in the chat, and in Fire Open Code's companion beside OpenCode.
  const pendingToolsProps = {
              /*
               * Derived from the status the panel already has, so the card appears when a sync
               * brings something down and clears itself when the list empties. `invalid` is
               * excluded because approving a file that does not load would pin broken code, and
               * `shadowed`/`declined` are not waiting on anybody.
               */
              tools: (pythonStatus?.issues ?? [])
                .filter(
                  (issue) =>
                    (issue.kind === 'unapproved' || issue.kind === 'hash-mismatch') &&
                    pythonApproving[issue.name] !== 'done',
                )
                .map((issue) => ({
                  name: issue.name,
                  filePath: issue.filePath,
                  kind: issue.kind as 'unapproved' | 'hash-mismatch',
                })),
              sources: pythonSources,
              problems: pythonApprovalProblems,
              approving: Object.keys(pythonApproving).filter((name) => pythonApproving[name] === 'working'),
              missingPackages: pythonStatus?.missingPackages,
              canInstallPackages: pythonStatus?.canInstallPackages === true,
              install: pythonInstall,
              onInstall: (packages: string[]) => {
                setPythonInstall({ running: true, packages })
                props.transport.post({ type: 'installPythonPackages', packages } satisfies UiToHostMessage)
              },
              approvalProgress: {
                done: Object.values(pythonApproving).filter((state) => state === 'done').length,
                total: Object.keys(pythonApproving).length,
              },
              onRequestSource: (name: string) =>
                props.transport.post({
                  type: 'requestPythonToolSource',
                  name,
                } satisfies UiToHostMessage),
              onApprove: (names: string[]) => {
                // Said at once: each approval loads the tool, which takes seconds apiece.
                setPythonApproving((current) => ({
                  ...current,
                  ...Object.fromEntries(names.map((name) => [name, 'working' as const])),
                }))
                props.transport.post({
                  type: 'approvePythonTools',
                  names,
                } satisfies UiToHostMessage)
              },
              onDecline: (names: string[]) =>
                props.transport.post({
                  type: 'declinePythonTools',
                  names,
                } satisfies UiToHostMessage),
            }

  return (
    <SaveFileContext.Provider value={saveFile}>
    <LocalImagesProvider value={localImages}>
    {editorFile !== undefined && (
      <FileEditor
        // A different file is a fresh editor, not this one's text under another name.
        key={editorFile.path}
        file={editorFile}
        saved={editorSaved}
        onSave={(content, mtimeMs) => {
          setEditorSaved(undefined)
          props.transport.post({ type: 'saveEditorFile', path: editorFile.path, content, mtimeMs } satisfies UiToHostMessage)
        }}
        onClose={() => {
          setEditorFile(undefined)
          setEditorSaved(undefined)
        }}
      />
    )}
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        boxSizing: 'border-box',
        background: colors.background,
        color: colors.foreground,
        fontFamily,
        fontSize: fs(13),
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          borderBottom: `1px solid ${colors.border}`,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/*
            The branch under the name, small: which branch a window works on is the first thing to know when
            several are open. A long one is trimmed (a leading Jira key is kept whole); the full name is on hover.
          */}
          <span style={{ display: 'flex', flexDirection: 'column', lineHeight: 1.15 }}>
            <strong>{openCodeMode ? 'Fire Code' : 'Light Code'}</strong>
            {branch !== undefined && (
              <span
                title={`Branch ${branch.name}${branch.of !== undefined ? ` - a branch folder of ${branch.of}` : ''}`}
                style={{ fontSize: fs(10), color: colors.muted, maxWidth: 220, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}
              >
                {branchLabel(branch.name)}
              </span>
            )}
          </span>
          {view === 'chat' && !openCodeMode && (
            <ModeSelector
              modeId={modeId}
              disabled={isStreaming}
              onChange={changeMode}
              teamAvailable={agents.roles.some((role) => role.kind !== undefined && role.available)}
            />
          )}
          {/*
            This chat's skill-and-tool picks by the decision model, in any mode - switched on here, per chat, and kept by a
            chat started from it. Only once a decision model is set up (Settings → Agents).
          */}
          {view === 'chat' && !openCodeMode && picksBy !== undefined && (
            <Select
              compact
              value={chatPicks}
              ariaLabel="What the decision model picks for each request in this chat"
              title={`What ${picksBy} picks for each request in this chat, as advice to the assistant. A new chat started from this one keeps it. Skills only is quicker, and a good skill names its tools.`}
              options={[
                { value: 'off', label: 'Picks: off' },
                { value: 'skills', label: 'Picks: skills' },
                { value: 'tools', label: 'Picks: tools' },
                { value: 'both', label: 'Picks: skills & tools' },
              ]}
              onChange={(value) => {
                const next = value as 'off' | 'skills' | 'tools' | 'both'
                setChatPicks(next)
                props.transport.post({ type: 'setChatSkillToolPicks', value: next } satisfies UiToHostMessage)
              }}
            />
          )}
          {/* Agent team with a decision model (Settings → Agents): said in the header, so it is clear when it is on. */}
          {view === 'chat' && modeId === 'agent-team' && decisionLabel !== undefined && (
            <span style={{ fontSize: fs(11), color: 'var(--vscode-descriptionForeground)', whiteSpace: 'nowrap' }} title="A decision model picks the specialist for each message (Settings → Agents → Decision model).">
              decisions by {decisionLabel}
            </span>
          )}
          {/* Agent team mode's flow chart of how the specialists are used (`StrategyEditor.tsx`). */}
          {/* In every mode once a specialist is assigned: a strategy in use applies to the chat, whatever the mode. */}
          {view === 'chat' && agents.roles.some((role) => role.kind !== undefined && role.available) && <StrategyButton transport={props.transport} inEditor={strategyInEditor} onAsk={(text) => setPrefill({ text, nonce: Date.now() })} />}
          {/*
            Beside the mode selector because choosing Junior mode and deciding what the expert
            may spend are the same thought, and both belong to this conversation rather than to
            the application.
          */}
          {/*
            Absent where the expert is a provider profile.
            Nothing meters a profile per call, so a spend figure would be a zero that reads as
            "this has cost you nothing yet" rather than "nothing is counting" — and a cap over
            it would look like protection while binding on nothing.
          */}
          {view === 'chat' && agents.budgetMatters && (
            <ExpertBudget
              enabled={expertEnabled}
              modeId={modeId}
              usd={expertSpend.usd}
              consultations={expertSpend.consultations}
              maxSpendUsd={expertSpend.maxSpendUsd}
              maxConsultations={expertSpend.maxConsultations}
              overridden={expertSpend.overridden}
              {...(expertSpend.estimate !== undefined ? { estimate: expertSpend.estimate } : {})}
              {...(expertSpend.usage !== undefined ? { usage: expertSpend.usage } : {})}
              {...(expertSpend.exhausted !== undefined ? { exhausted: expertSpend.exhausted } : {})}
              onSetLimits={(limits) =>
                props.transport.post({
                  type: 'setTaskExpertLimits',
                  ...limits,
                } satisfies UiToHostMessage)
              }
            />
          )}
        </div>
        {view === 'chat' ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              type="button"
              aria-label="New task"
              title={isStreaming ? 'A reply is running. Stop it before starting a new task.' : 'New task'}
              style={iconButtonStyle('ghost', isStreaming)}
              disabled={isStreaming}
              onClick={newTask}
            >
              <NewTaskIcon />
            </button>
            <button
              type="button"
              aria-label="New chat with a handoff"
              style={iconButtonStyle('ghost', isStreaming || handoffRunning || messages.length === 0)}
              {...disabledWhen(
                [isStreaming, 'A reply is running. Wait for it to finish, or press Stop, before handing over.'],
                [handoffRunning, 'A handoff is already being written.'],
                [messages.length === 0, 'This chat is empty, so there is nothing to hand over.'],
                { enabledTitle: 'New chat with a handoff - the assistant writes up this chat (goal, decisions, what is done, next steps) and a new chat starts from it. A clean start, instead of compacting.' },
              )}
              onClick={() => {
                setHandoff({ phase: 'gathering' })
                props.transport.post({ type: 'startHandoff' } satisfies UiToHostMessage)
              }}
            >
              <HandoffIcon />
            </button>
            {/* The files in the folder the agent works in, and what this chat made or changed (`ArtifactsButton.tsx`). */}
            <ArtifactsButton transport={props.transport} onMention={(path) => setAddedFiles({ paths: [path], nonce: Date.now() })} />
            <button
              type="button"
              aria-label="History"
              title="History"
              style={iconButtonStyle('ghost')}
              onClick={openHistory}
            >
              <HistoryIcon />
            </button>
            <button
              type="button"
              aria-label="Settings"
              title="Settings"
              style={iconButtonStyle('ghost')}
              onClick={openSettings}
            >
              <SettingsIcon />
            </button>
            {/*
              The guide lives in the main header, not inside Settings.

              Putting it behind the gear meant you had to already be somewhere specific to find
              out where anything is — help that is only reachable once you have navigated is
              help for people who no longer need it.
            */}
            <button
              type="button"
              aria-label="Guide"
              title="Open the guide"
              style={iconButtonStyle('ghost')}
              onClick={() => {
                if (guide.native) {
                  props.transport.post({ type: 'openWalkthrough' } satisfies UiToHostMessage)
                  return
                }
                setView('guide')
              }}
            >
              <HelpIcon />
            </button>
            {/*
              Beside the guide, asked for there: somebody who cannot reach GitHub at work takes the
              project with them as a zip that opens in VS Code and builds as it stands.
            */}
            {exportsSource && (
              <button
                type="button"
                aria-label="Export source code"
                title="Export the Light Code source code as a zip — a project you can open in VS Code and build"
                style={iconButtonStyle('ghost')}
                onClick={() => props.transport.post({ type: 'exportSource' } satisfies UiToHostMessage)}
              >
                <ExportSourceIcon />
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            aria-label="Back"
            title="Back"
            style={iconButtonStyle('ghost')}
            onClick={() => setView('chat')}
          >
            <BackIcon />
          </button>
        )}
      </div>
      {/*
        Errors are rendered here, outside the view switch, because they can arrive while any
        view is open. They used to be shown only inside `Chat`, so a failed save in Settings
        set the state and displayed nothing at all — the form simply closed and the change
        was gone, with the explanation sitting in a variable nobody rendered.
      */}
      {error !== undefined && view !== 'chat' && (
        <div
          role="alert"
          style={{
            margin: '8px 12px 0',
            padding: '8px 10px',
            fontSize: fs(12),
            borderRadius: 4,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            color: 'var(--vscode-inputValidation-errorForeground, var(--vscode-foreground))',
            background: 'var(--vscode-inputValidation-errorBackground, transparent)',
            border:
              '1px solid var(--vscode-inputValidation-errorBorder, var(--vscode-errorForeground))',
          }}
        >
          <span style={{ flex: 1 }}>{error}</span>
          <button
            type="button"
            aria-label="Dismiss"
            onClick={() => setError(undefined)}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              padding: 0,
            }}
          >
            ✕
          </button>
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {view === 'guide' ? (
          <Guide
            {...(guide.mediaBase !== undefined ? { mediaBase: guide.mediaBase } : {})}
            onClose={() => setView('chat')}
            onOpenTab={(tab) => {
              // The same path the host's own message takes, so a tab reached from the guide and
              // a tab reached from a walkthrough button land identically.
              props.transport.post({ type: 'requestProfiles' } satisfies UiToHostMessage)
              setRequestedTab({ tab, nonce: Date.now() })
              setView('settings')
            }}
          />
        ) : view === 'settings' ? (
          <CredentialsContext.Provider value={credentials}>
          <SettingsPanel
            {...(requestedTab !== undefined ? { requestedTab } : {})}
            transport={props.transport}
            profiles={profiles}
            activeProfileId={activeProfileId}
            onSave={saveProfile}
            onDuplicate={duplicateProfile}
            onDelete={deleteProfile}
            onSetActive={setActiveProfile}
            onExport={exportConfig}
            onImport={importConfig}
            {...(share !== undefined ? { share } : {})}
            onConfirmShare={confirmShare}
            shareNote={shareNote}
            onCancelShare={() => setShare(undefined)}
            drafts={providerDrafts.drafts}
            agentCanFix={providerDrafts.agentCanFix}
            {...(session !== undefined ? { sharedProfileIds: session.sharedProfileIds } : {})}
            onRequestModels={requestModels}
            onTestConnection={runTestConnection}
            onEditingChange={resetProviderProbes}
            models={models}
            {...(modelsWarning !== undefined ? { modelsWarning } : {})}
            modelsLoading={modelsLoading}
            testRunning={testRunning}
            {...(testResult !== undefined ? { testResult } : {})}
            approvals={approvals}
            onSetAutoApprove={setAutoApprove}
            onRevokeTool={revokeTool}
            onRevokeCommand={revokeCommand}
            maxIterations={maxIterations}
            unlimitedSteps={unlimitedSteps}
            composerCompletion={composerCompletion}
            onSetComposerCompletion={(value) => {
              setComposerCompletion(value)
              props.transport.post({ type: 'setComposerCompletion', value } satisfies UiToHostMessage)
            }}
            readRoots={readRoots}
            onSetReadRoots={(roots) =>
              props.transport.post({ type: 'setReadRoots', roots } satisfies UiToHostMessage)
            }
            commandRules={commandRules}
            onSetCommandRules={(rules) =>
              props.transport.post({ type: 'setCommandRules', rules } satisfies UiToHostMessage)
            }
            modeId={modeId}
            {...(commandShell !== undefined ? { commandShell } : {})}
            accentColor={accentColor}
            onSetAccentColor={(value) => {
              // Applied locally first so dragging through swatches is instant; config catches
              // up on the round trip and re-confirms it.
              setAccentColor(value)
              applyAccent(value)
              props.transport.post({ type: 'setAccentColor', value } satisfies UiToHostMessage)
            }}
            agents={{
              ...agents,
              onAssign: (role, assignment) =>
                props.transport.post({
                  type: 'setAgentRole',
                  role,
                  ...(assignment !== undefined ? { assignment } : {}),
                } satisfies UiToHostMessage),
              onSetPrompt: (role, prompt) =>
                props.transport.post({
                  type: 'setAgentPrompt',
                  role,
                  // Absent resets to the default, which is not the same as an empty prompt.
                  ...(prompt !== undefined ? { prompt } : {}),
                } satisfies UiToHostMessage),
              onSetBudget: (matters) =>
                props.transport.post({ type: 'setAgentBudget', matters } satisfies UiToHostMessage),
              onSetClaudeUse: (allowed) =>
                props.transport.post({ type: 'setClaudeUse', allowed } satisfies UiToHostMessage),
              onSetTeamGuidance: (guidance) =>
                props.transport.post({
                  type: 'setTeamGuidance',
                  ...(guidance !== undefined ? { guidance } : {}),
                } satisfies UiToHostMessage),
              onSaveCustomRole: (role) =>
                props.transport.post({
                  type: 'saveCustomRole',
                  ...role,
                } satisfies UiToHostMessage),
              onDeleteCustomRole: (id) =>
                props.transport.post({ type: 'deleteCustomRole', id } satisfies UiToHostMessage),
              onSetRoleTools: (role, usesTools) =>
                props.transport.post({
                  type: 'setRoleTools',
                  role,
                  usesTools,
                } satisfies UiToHostMessage),
              onSetRoleWrite: (role, canWrite) =>
                props.transport.post({
                  type: 'setRoleWrite',
                  role,
                  canWrite,
                } satisfies UiToHostMessage),
              onSetRoleEnabled: (role, enabled) =>
                props.transport.post({
                  type: 'setRoleEnabled',
                  role,
                  enabled,
                } satisfies UiToHostMessage),
              onSetRoleThinking: (role, level) =>
                props.transport.post({
                  type: 'setRoleThinking',
                  role,
                  // Absent clears the override rather than storing a level.
                  ...(level !== undefined ? { level } : {}),
                } satisfies UiToHostMessage),
              /*
               * The cap comes from core rather than being repeated here.
               *
               * The form states it before a save can fail on it, and a second copy in the UI is
               * the one that would go stale the day it changes — the shape this codebase pays
               * for most often.
               */
              customRoleLimit: CUSTOM_ROLE_LIMIT,
            }}
            onSetAgentColor={(role, hex) => {
              // Applied locally as well as saved, so the change is instant rather than waiting
              // for the round trip a settings reply would take — the same rule the theme follows.
              setAgents((current) => ({ ...current, colors: { ...current.colors, [role]: hex } }))
              applyAgentColor(role, hex)
              props.transport.post({
                type: 'setAgentColor',
                role,
                color: hex,
              } satisfies UiToHostMessage)
            }}
            expertColor={expertColor}
            onSetExpertColor={(value) => {
              setExpertColor(value)
              applyExpert(value)
              props.transport.post({ type: 'setExpertColor', value } satisfies UiToHostMessage)
            }}
            offersOffice={offersOffice}
            hostModels={hostModels}
            {...(themeChoice.choosesTheme ? { choosesTheme: true } : {})}
            font={font}
            {...(appearanceFrom !== undefined
              ? {
                  appearanceFrom,
                  accentInherited,
                  onInheritAccent: () =>
                    props.transport.post({ type: 'inheritAccentColor' } satisfies UiToHostMessage),
                }
              : {})}
            {...(themeChoice.theme === undefined ? {} : { theme: themeChoice.theme })}
            onSetTheme={(theme) => {
              // Applied locally as well as saved, so the change is instant rather than waiting
              // for the round trip that a settings reply would take.
              setThemeChoice((current) => ({ ...current, theme }))
              props.transport.post({ type: 'setTheme', theme } satisfies UiToHostMessage)
            }}
            onSetMaxIterations={(value) =>
              props.transport.post({ type: 'setMaxIterations', value } satisfies UiToHostMessage)
            }
            onSetUnlimitedSteps={(value) => {
              setUnlimitedSteps(value)
              props.transport.post({ type: 'setUnlimitedSteps', value } satisfies UiToHostMessage)
            }}
            stallSeconds={connectionRetry.stallSeconds}
            retries={connectionRetry.retries}
            onSetConnectionRetry={(stallSeconds, retries) =>
              props.transport.post({ type: 'setConnectionRetry', stallSeconds, retries } satisfies UiToHostMessage)
            }
            mcpServers={mcpServers}
            mcpJson={mcpJson}
            mcpWarnings={mcpWarnings}
            mcpSaveError={mcpSaveError}
            mcpConfigs={mcpConfigs}
            mcpPlatform={mcpPlatform}
            mcpSavedTick={mcpSavedTick}
            mcpPythonProbe={pythonProbe}
            onDetectPython={detectPython}
            onBrowse={browseForPath}
            pickedPath={pickedPath}
            onSaveMcpServer={saveMcpServer}
            onDeleteMcpServer={deleteMcpServer}
            onDuplicateMcpServer={(name: string) =>
              props.transport.post({ type: 'duplicateMcpServer', name } satisfies UiToHostMessage)
            }
            onSaveMcp={saveMcp}
            onRestartMcp={restartMcp}
            onSetMcpServerEnabled={setMcpServerEnabled}
            onSetMcpToolPermission={setMcpToolPermission}
            onSetMcpToolTimeout={(server, tool, seconds) =>
              props.transport.post({
                type: 'setMcpToolTimeout',
                server,
                tool,
                ...(seconds === undefined ? {} : { seconds }),
              } satisfies UiToHostMessage)
            }
            onConnectMcp={connectMcp}
            expert={expert}
            onSaveExpert={saveExpert}
            onAssessJunior={(profileId) =>
              props.transport.post({
                type: 'assessJunior',
                // Absent means the model in the chat, which is what the picker's first entry says.
                ...(profileId !== undefined ? { profileId } : {}),
              } satisfies UiToHostMessage)
            }
            onMeasureCost={() =>
              props.transport.post({ type: 'measureExpertCost' } satisfies UiToHostMessage)
            }
            onClearPricing={() =>
              props.transport.post({ type: 'clearExpertPricing' } satisfies UiToHostMessage)
            }
            onSetKeepAlive={(enabled) =>
              props.transport.post({
                type: 'setExpertKeepAlive',
                enabled,
              } satisfies UiToHostMessage)
            }
            onClearAssessment={(model, profileLabel) =>
              props.transport.post({
                type: 'clearAssessment',
                // Both or neither: a subject is a model *through a profile*, and half of one
                // would forget whichever entry happened to match first.
                ...(model !== undefined && profileLabel !== undefined
                  ? { model, profileLabel }
                  : {}),
              } satisfies UiToHostMessage)
            }
            onRecheckExpert={() => {
              // Cleared first so the tab visibly restarts rather than showing a stale answer.
              setExpert(undefined)
              props.transport.post({ type: 'requestExpert' } satisfies UiToHostMessage)
            }}
            search={searchProps}
            skills={{
              s3: skillsS3,
              migrate: migrateProps('skills', skillsS3),
              skillImages,
              onPreviewBucketDelete: (name: string, sourceDir: string) =>
                props.transport.post({
                  type: 'previewBucketSkillDelete',
                  name,
                  sourceDir,
                } satisfies UiToHostMessage),
              onDeleteFromBucket: (name: string, sourceDir: string, keys: string[]) =>
                props.transport.post({
                  type: 'deleteSkillFromBucket',
                  name,
                  sourceDir,
                  keys,
                } satisfies UiToHostMessage),
              ...(bucketDeletePlan !== undefined ? { bucketDeletePlan } : {}),
              onCancelBucketDelete: () => setBucketDeletePlan(undefined),
              onRequestSkillImage: (skill: string, image: string) =>
                props.transport.post({
                  type: 'requestSkillImage',
                  skill,
                  image,
                } satisfies UiToHostMessage),
              team: skillsTeam,
              skills,
              skillDefaults,
              onSaveSkillDefaults: (skill: string, values: Record<string, string>) =>
                props.transport.post({ type: 'saveSkillDefaults', skill, values } satisfies UiToHostMessage),
              issues: skillIssues,
              skillsDir,
              extraDirs: skillExtraDirs,
              openCodeSkillDirs,
              configuredDir: skillConfiguredDir,
              onOpenFile: openManagedFile,
              onOpenStandingSkill: () =>
                props.transport.post({ type: 'openStandingSkill' } satisfies UiToHostMessage),
              onOpenCodebaseInstructions: () =>
                props.transport.post({ type: 'openCodebaseInstructions' } satisfies UiToHostMessage),
              // The button sits here because this is where a skill changes. It reindexes skills
              // only: a run that also swept tools would invite the question of what it touched.
              onReindex: () => {
                setDocsResult(undefined)
                setDocsIndexing(true)
                props.transport.post({ type: 'indexDocs', kind: 'skill' } satisfies UiToHostMessage)
              },
              probe: { running: probeRunning.docs === true, result: searchProbes.docs },
              onProbe: (query: string, target: ProbeTarget) => {
                clearProbe(target)
                setProbeRunning((current) => ({ ...current, [target]: true }))
                props.transport.post({
                  type: 'runSearchProbe',
                  query,
                  target,
                } satisfies UiToHostMessage)
              },
              onClearProbe: () => clearProbe('docs'),
              onClearIndex: () => {
                setDocsResult(undefined)
                props.transport.post({
                  type: 'clearDocsIndex',
                  kind: 'skill',
                } satisfies UiToHostMessage)
              },
              indexProgress: indexingProgress?.kind === 'skills' ? indexingProgress : undefined,
              onStopIndexing: () =>
                props.transport.post({
                  type: 'cancelIndexing',
                  kind: 'skills',
                } satisfies UiToHostMessage),
              indexing: docsIndexing,
              indexResult:
                docsResult === undefined
                  ? undefined
                  : docsResult.error !== undefined
                    ? `Failed: ${docsResult.error}`
                    : `Indexed ${String(docsResult.indexed ?? 0)} entries.`,
              onDelete: (name) =>
                props.transport.post({ type: 'deleteSkillFile', name } satisfies UiToHostMessage),
              onSaveDirs: (dir: string, paths: string[] | undefined) => {
                setSkillConfiguredDir(dir)
                props.transport.post({
                  type: 'saveSkillDirs',
                  dir,
                  ...(paths !== undefined ? { paths } : {}),
                } satisfies UiToHostMessage)
              },
            }}
            schedules={{
              schedules,
              tools: scheduleTools,
              skills: scheduleSkills,
              runningId: runningScheduleId,
              onSave: (schedule) =>
                props.transport.post({ type: 'saveSchedule', schedule } satisfies UiToHostMessage),
              onDelete: (id) =>
                props.transport.post({ type: 'deleteSchedule', id } satisfies UiToHostMessage),
              onDuplicate: (id) =>
                props.transport.post({ type: 'duplicateSchedule', id } satisfies UiToHostMessage),
              onToggle: (id, enabled) =>
                props.transport.post({
                  type: 'setScheduleEnabled',
                  id,
                  enabled,
                } satisfies UiToHostMessage),
              onRunNow: (id) =>
                props.transport.post({ type: 'runScheduleNow', id } satisfies UiToHostMessage),
              // The same candidates the composer uses; the host does not care who asked.
              mentionCandidates,
              onQueryMentions: queryMentions,
              // The same path the host already opens skills and Python tools through, confined to the
              // folders those things live in - a report is one more file the user asked to see.
              onOpenReport: (reportPath: string) =>
                props.transport.post({
                  type: 'openManagedFile',
                  path: reportPath,
                } satisfies UiToHostMessage),
              onOpenRun: (taskId: string, title: string) =>
                props.transport.post({
                  type: 'openScheduleRun',
                  taskId,
                  title,
                } satisfies UiToHostMessage),
              scheduler: schedulerState,
              onRestartScheduler: () =>
                props.transport.post({ type: 'restartScheduler' } satisfies UiToHostMessage),
              onDeleteRun: (id, at) =>
                props.transport.post({
                  type: 'deleteScheduleRun',
                  id,
                  at,
                } satisfies UiToHostMessage),
              onClearRuns: (id) =>
                props.transport.post({
                  type: 'clearScheduleRuns',
                  ...(id === undefined ? {} : { id }),
                } satisfies UiToHostMessage),
            }}
            customData={{
              datasets: datasets.datasets,
              tools: datasets.tools,
              stores: datasets.stores,
              defaultStoreLabel: datasets.defaultStoreLabel,
              semantic: datasets.semantic,
              guidance: datasets.guidance,
              progress: indexingProgress?.kind === 'dataset' ? indexingProgress : undefined,
              probe: { running: probeRunning.data === true, result: searchProbes.data },
              onProbe: (query: string, target: ProbeTarget) => {
                clearProbe(target)
                setProbeRunning((current) => ({ ...current, [target]: true }))
                props.transport.post({
                  type: 'runSearchProbe',
                  query,
                  target,
                } satisfies UiToHostMessage)
              },
              onClearProbe: () => clearProbe('data'),
              /*
               * Asks for both, because the tab shows both: the tool list it offers as collectors,
               * and the record counts beside each dataset. One button, one round trip.
               */
              onRefresh: () => {
                props.transport.post({ type: 'requestTools' } satisfies UiToHostMessage)
                props.transport.post({ type: 'requestDatasetStatus' } satisfies UiToHostMessage)
              },
              onSave: (dataset) =>
                props.transport.post({ type: 'saveDataset', dataset } satisfies UiToHostMessage),
              onDelete: (id: string) =>
                props.transport.post({ type: 'deleteDataset', id } satisfies UiToHostMessage),
              onSync: (id: string) =>
                props.transport.post({ type: 'syncDataset', id } satisfies UiToHostMessage),
              onClear: (id: string, resync: boolean) =>
                props.transport.post({
                  type: 'clearDataset',
                  id,
                  resync,
                } satisfies UiToHostMessage),
              onStop: () =>
                props.transport.post({ type: 'cancelIndexing' } satisfies UiToHostMessage),
            }}
            outlook={{
              status: mailStatus,
              onSave: (settings) =>
                props.transport.post({
                  type: 'saveMailSettings',
                  ...settings,
                } satisfies UiToHostMessage),
              onSyncNow: () => props.transport.post({ type: 'syncMail' } satisfies UiToHostMessage),
              onPrune: () => props.transport.post({ type: 'pruneMail' } satisfies UiToHostMessage),
              tree: mailTree,
              progress: indexingProgress?.kind === 'mail' ? indexingProgress : undefined,
              onRefreshFolders: () => {
                setMailTree((current) => ({ ...current, loading: true }))
                // Forced only once there is something on screen: the first load comes from
                // the cache, which is what makes opening the tab instant.
                props.transport.post({
                  type: 'requestOutlookFolders',
                  force: mailTree.folders.length > 0,
                } satisfies UiToHostMessage)
              },
              onClear: (resync: boolean) =>
                props.transport.post({ type: 'clearMailIndex', resync } satisfies UiToHostMessage),
              probe: { running: probeRunning.mail === true, result: searchProbes.mail },
              onProbe: (query: string, target: ProbeTarget) => {
                clearProbe(target)
                setProbeRunning((current) => ({ ...current, [target]: true }))
                props.transport.post({
                  type: 'runSearchProbe',
                  query,
                  target,
                } satisfies UiToHostMessage)
              },
              onClearProbe: () => clearProbe('mail'),
              onRefreshDays: (days: number) =>
                props.transport.post({ type: 'refreshMail', days } satisfies UiToHostMessage),
              onStop: () =>
                props.transport.post({
                  type: 'cancelIndexing',
                  kind: 'mail',
                } satisfies UiToHostMessage),
            }}
            project={{
              project,
              stamp: projectStamp,
              renames: indexRenames,
              team: skillsTeam,
              aliasResult,
              onAttachTeamAlias: () => {
                setAliasResult(undefined)
                props.transport.post({ type: 'attachTeamAlias' } satisfies UiToHostMessage)
              },
              onSaveNaming: (naming) => props.transport.post({ type: 'saveProjectNaming', ...naming } satisfies UiToHostMessage),
              onSaveName: (name) => props.transport.post({ type: 'saveProjectName', name } satisfies UiToHostMessage),
              onSaveSearchScope: (scope) => props.transport.post({ type: 'saveProjectSearchScope', scope } satisfies UiToHostMessage),
              onStamp: (apply, labels) => {
                setProjectStamp((current) => (apply && current !== undefined ? { ...current, running: true } : current))
                props.transport.post({ type: 'runProjectStamp', apply, ...(labels !== undefined ? { labels } : {}) } satisfies UiToHostMessage)
              },
              onRenames: (apply) => {
                setIndexRenames((current) => (apply && current !== undefined ? { ...current, running: true } : current))
                props.transport.post({ type: 'runIndexRenames', apply } satisfies UiToHostMessage)
              },
            }}
            atlassian={{
              transport: props.transport,
              products: atlassian,
              savedTicks: atlassianSavedTicks,
              tests: atlassianTests,
              testing: atlassianTesting,
              onSave: (product, settings, token, gateway) => {
                setAtlassianTests((tests) => ({ ...tests, [product]: undefined }))
                props.transport.post({
                  type: 'saveAtlassian',
                  product,
                  settings,
                  ...(token !== undefined ? { token } : {}),
                  ...(gateway !== undefined
                    ? {
                        gateway: {
                          settings: gateway.settings,
                          ...(gateway.clientSecret !== undefined ? { clientSecret: gateway.clientSecret } : {}),
                          ...(gateway.passphrase !== undefined ? { passphrase: gateway.passphrase } : {}),
                          ...(gateway.basicValue !== undefined ? { basicValue: gateway.basicValue } : {}),
                        },
                      }
                    : {}),
                } satisfies UiToHostMessage)
              },
              onClearToken: (product) =>
                props.transport.post({ type: 'clearAtlassianToken', product } satisfies UiToHostMessage),
              onClearGatewaySecret: (which) =>
                props.transport.post({ type: 'clearAutosysGatewaySecret', which } satisfies UiToHostMessage),
              onTest: (product) => {
                setAtlassianTesting((testing) => ({ ...testing, [product]: true }))
                setAtlassianTests((tests) => ({ ...tests, [product]: undefined }))
                props.transport.post({ type: 'testAtlassian', product } satisfies UiToHostMessage)
              },
            }}
            tools={{
              ...toolCatalogue,
              docsIndex: {
                enabled: dispatcher.enabled,
                retrievalReady: activeSearchId !== undefined && embedder?.model !== undefined,
                indexing: docsIndexing,
                result: describeDocsResult(docsResult),
              },
              onIndexDocs: () =>
                props.transport.post({ type: 'indexDocs', kind: 'tool' } satisfies UiToHostMessage),
              probe: { running: probeRunning.docs === true, result: searchProbes.docs },
              onProbe: (query: string, target: ProbeTarget) => {
                clearProbe(target)
                setProbeRunning((current) => ({ ...current, [target]: true }))
                props.transport.post({
                  type: 'runSearchProbe',
                  query,
                  target,
                } satisfies UiToHostMessage)
              },
              onClearProbe: () => clearProbe('docs'),
              onRefreshTools: () =>
                props.transport.post({ type: 'requestTools' } satisfies UiToHostMessage),
              onClearDocs: () => {
                setDocsResult(undefined)
                props.transport.post({
                  type: 'clearDocsIndex',
                  kind: 'tool',
                } satisfies UiToHostMessage)
              },
              progress: indexingProgress?.kind === 'tools' ? indexingProgress : undefined,
              onStopIndexing: () =>
                props.transport.post({
                  type: 'cancelIndexing',
                  kind: 'tools',
                } satisfies UiToHostMessage),
              ...(toolTimeoutSeconds === undefined ? {} : { toolTimeoutSeconds }),
              onSetToolTimeoutFor: (name: string, seconds?: number) =>
                props.transport.post({
                  type: 'setToolTimeoutFor',
                  name,
                  ...(seconds === undefined ? {} : { seconds }),
                } satisfies UiToHostMessage),
              onSetToolTimeout: (seconds?: number) =>
                props.transport.post({
                  type: 'setToolTimeout',
                  ...(seconds === undefined ? {} : { seconds }),
                } satisfies UiToHostMessage),
              lsp,
              onSaveLsp: (settings) => props.transport.post({ type: 'saveLsp', settings } satisfies UiToHostMessage),
              onRefreshLsp: () => props.transport.post({ type: 'requestLsp' } satisfies UiToHostMessage),
              onSetOffice: (excel, outlook, teams) => {
                setToolCatalogue((current) => ({
                  ...current,
                  office: { ...current.office, excel, outlook, teams },
                }))
                props.transport.post({
                  type: 'setOffice',
                  excel,
                  outlook,
                  teams,
                } satisfies UiToHostMessage)
              },
            }}
            {...(reviews !== undefined
              ? {
                  reviews: {
                    ...reviews,
                    onDecide: (id: string, approved: boolean, reason?: string) =>
                      props.transport.post({
                        type: 'decideReview',
                        id,
                        approved,
                        ...(reason !== undefined ? { reason } : {}),
                      } satisfies UiToHostMessage),
                  },
                }
              : {})}
            {...(variables !== undefined
              ? {
                  variables: {
                    ...variables,
                    onSaveUser: (next) =>
                      props.transport.post({
                        type: 'saveUserVariables',
                        variables: next,
                      } satisfies UiToHostMessage),
                    onSaveAdmin: (next) =>
                      props.transport.post({
                        type: 'saveAdminVariables',
                        variables: next,
                      } satisfies UiToHostMessage),
                    onSaveAdminIds: (ids) =>
                      props.transport.post({ type: 'saveAdminIds', ids } satisfies UiToHostMessage),
                  },
                }
              : {})}
            python={{
              s3: toolsS3,
              /*
               * Only profiles that exist can be offered. A picker listing something deleted would
               * let someone choose a profile the generator then warns about on every settings load.
               */
              /*
               * Only where the host offers it. The extension declares nothing, so the picker is
               * absent there rather than present and inert — the same rule the Variables and
               * Review tabs follow.
               */
              ...(allowProgrammingProfile
                ? {
                    programming: {
                      profiles: profiles.map((profile) => ({
                        id: profile.id,
                        label: profile.label,
                      })),
                      selectedId: programmingProfileId,
                      onSelect: (id) =>
                        props.transport.post({
                          type: 'setProgrammingProfile',
                          id,
                        } satisfies UiToHostMessage),
                    },
                  }
                : {}),
              status: pythonStatus,
              settings: pythonSettings,
              migrate: migrateProps('tools', toolsS3),
              onBrowse: browseForPath,
              pickedPath,
              onOpenFile: openManagedFile,
              // The exact copy: two folders can hold one name, and only one of them was clicked.
              onDeleteTool: (name: string, filePath: string) =>
                props.transport.post({ type: 'deletePythonTool', name, filePath } satisfies UiToHostMessage),
              onDeclineTool: (name: string) =>
                props.transport.post({ type: 'declinePythonTools', names: [name] } satisfies UiToHostMessage),
              onApproveTool: (name: string) =>
                props.transport.post({ type: 'approvePythonTool', name } satisfies UiToHostMessage),
              onRestoreTool: (name: string) =>
                props.transport.post({ type: 'restorePythonTool', name } satisfies UiToHostMessage),
              onSave: (settings) =>
                /*
                 * Every field, always — empty included.
                 *
                 * **`venvPath` was simply absent from this message.** The tab collected it, and
                 * this dropped it on the floor: the field had never worked, and because the host
                 * wrote the whole `python` block from what arrived, saving anything at all erased
                 * a virtualenv configured by hand. Reported as a venv disappearing after an
                 * update, which is when somebody next opened the tab and pressed Save.
                 *
                 * Omitting an *empty* field is the second half of the same mistake. The host
                 * merges now, so absent means "leave it alone" — which would make clearing a box
                 * do nothing at all. Sent empty, it means "remove this", and the two are
                 * different things the message has to be able to say.
                 */
                props.transport.post({
                  type: 'setPython',
                  dynamicTools: settings.dynamicTools,
                  uvPath: settings.uvPath,
                  toolsDir: settings.toolsDir,
                  venvPath: settings.venvPath,
                  interpreterPath: settings.interpreterPath,
                  libraryFolders: settings.libraryFolders,
                  bannedCalls: settings.bannedCalls,
                  timeoutSeconds: settings.timeoutSeconds,
                  indexUrl: settings.indexUrl,
                  offline: settings.offline,
                  // Same reasoning as `venvPath` above, which was dropped here once and cost a
                  // user their configured virtualenv: every field the tab collects is sent.
                  env: settings.env,
                } satisfies UiToHostMessage),
            }}
            network={{
              ...(network !== undefined ? { settings: network } : { settings: undefined }),
              onSave: (settings) =>
                props.transport.post({ type: 'saveNetwork', settings } satisfies UiToHostMessage),
              onSaveProxy: (proxy) => props.transport.post({ type: 'saveProxy', ...proxy } satisfies UiToHostMessage),
            }}
          />
          </CredentialsContext.Provider>
        ) : view === 'history' ? (
          <HistoryList
            tasks={tasks}
            activeTaskId={activeTaskId}
            onOpen={openTask}
            onDelete={deleteTask}
            onNew={newTask}
          />
        ) : openCodeMode ? (
          <>
          {openCodeFiles ? (
            <ArtifactsPanel
              transport={props.transport}
              onClose={() => setOpenCodeFiles(false)}
              onMention={(path) => window.dispatchEvent(new CustomEvent('lc-opencode-mention', { detail: path }))}
            />
          ) : null}
          <OpenCodeCompanion
            transport={props.transport}
            state={openCodeState}
            pendingApproval={pendingApproval}
            onDecideApproval={decideApproval}
            onAlwaysAllow={alwaysAllow}
            pendingForm={pendingForm}
            onSubmitForm={(id, values) => {
              setPendingForm(undefined)
              props.transport.post({ type: 'formResponse', id, submitted: true, values } satisfies UiToHostMessage)
            }}
            onDismissForm={(id) => {
              setPendingForm(undefined)
              props.transport.post({ type: 'formResponse', id, submitted: false, values: {} } satisfies UiToHostMessage)
            }}
            pendingTools={pendingToolsProps}
            handoff={handoff}
            onDismissHandoff={() => setHandoff(undefined)}
            onSetAutoHandoff={(value) => {
              setAutoHandoff(value)
              props.transport.post({ type: 'setAutoHandoff', value } satisfies UiToHostMessage)
              props.transport.post({ type: 'requestOpenCode' } satisfies UiToHostMessage)
            }}
            onOpenSettings={(tab) => {
              openSettings()
              if (tab !== undefined) setRequestedTab({ tab, nonce: Date.now() })
            }}
            plan={plan}
            planCheckpoints={planCheckpoints}
            onSetPlan={(next) => {
              setPlan(next)
              props.transport.post({ type: 'setPlan', plan: next } satisfies UiToHostMessage)
            }}
            notes={messages
              .flatMap((message) => (message.kind === 'observerNote' && message.from === undefined ? [message.content] : []))
              .reverse()}
          />
          </>
        ) : hasNoProviders ? (
          <div style={{ padding: 20, textAlign: 'center' }}>
            <p style={{ color: colors.muted }}>No provider configured yet.</p>
            <button type="button" style={primaryButtonStyle(false)} onClick={openSettings}>
              Configure a Provider
            </button>
          </div>
        ) : (
          <>
          {handoff !== undefined && (
            <HandoffProgress
              phase={handoff.phase}
              written={handoff.written}
              message={handoff.message}
              onCancel={() => props.transport.post({ type: 'cancelHandoff' } satisfies UiToHostMessage)}
              onDismiss={() => setHandoff(undefined)}
            />
          )}
          <Chat
            /*
             * Identifies the conversation so the transcript can open at its end. A new,
             * unsaved chat has no id yet, and 'new' is a stable stand-in for it - without one
             * every keystroke would look like a conversation change and re-pin the scroll.
             */
            plan={plan}
            planCheckpoints={planCheckpoints}
            pendingTools={pendingToolsProps}
            /*
             * Only specialists that can actually answer, and derived from the same roles message
             * the Agents tab renders — so the picker cannot offer somebody the host would then
             * refuse. A role nobody is assigned to is not addressable.
             */
            directRoles={agents.roles
              .filter((role) => role.available && role.enabled)
              .map((role) => ({ role: role.role, name: role.name, summary: role.summary }))}
            onSetPlan={(next) => {
              // Optimistic, then confirmed by the host's own `plan` message — the strip must not
              // lag a click behind the thing it describes.
              setPlan(next)
              props.transport.post({ type: 'setPlan', plan: next } satisfies UiToHostMessage)
            }}
            conversationKey={activeTaskId ?? 'new'}
            messages={messages}
            isStreaming={isStreaming}
            error={error}
            pendingApproval={pendingApproval}
            pendingForm={pendingForm}
            onSubmitForm={(id, values) => {
              setPendingForm(undefined)
              props.transport.post({
                type: 'formResponse',
                id,
                submitted: true,
                values,
              } satisfies UiToHostMessage)
            }}
            onDismissForm={(id) => {
              setPendingForm(undefined)
              props.transport.post({
                type: 'formResponse',
                id,
                submitted: false,
                values: {},
              } satisfies UiToHostMessage)
            }}
            canRollback={canRollback}
            onSend={send}
            feedback={feedback}
            onUndoLearning={(learning) => props.transport.post({ type: 'undoLearning', id: learning.id, scope: learning.scope } satisfies UiToHostMessage)}
            replyTo={replyTo}
            onClearReply={() => setReplyTo(undefined)}
            onCancel={cancel}
            onDecideApproval={decideApproval}
            onAlwaysAllow={alwaysAllow}
            onRollback={rollback}
            usage={usage}
            onCompact={() => props.transport.post({ type: 'compactConversation' } satisfies UiToHostMessage)}
            learnLimits={learnLimits}
            onSetLearnLimits={(value) => {
              setLearnLimits(value)
              props.transport.post({ type: 'setLearnContextLimits', value } satisfies UiToHostMessage)
            }}
            onForgetLimit={() => props.transport.post({ type: 'forgetModelLimit' } satisfies UiToHostMessage)}
            autoCompact={autoCompact}
            onSetAutoCompact={(value) => {
              setAutoCompact(value)
              props.transport.post({ type: 'setAutoCompact', value } satisfies UiToHostMessage)
            }}
            autoHandoff={autoHandoff}
            onSetAutoHandoff={(value) => {
              setAutoHandoff(value)
              props.transport.post({ type: 'setAutoHandoff', value } satisfies UiToHostMessage)
            }}
            startupWaiting={startupWaiting}
            subAgents={subAgents}
            docsHealth={docsHealth}
            onRetryDocsIndex={() => props.transport.post({ type: 'retryDocsIndex' } satisfies UiToHostMessage)}
            onOpenSearchSettings={() => {
              openSettings()
              setRequestedTab({ tab: 'search', nonce: Date.now() })
            }}
            decisionRoute={decisionRoute}
            onDismissRoute={() => setDecisionRoute(undefined)}
            onAnswerYourself={(role) => {
              props.transport.post({ type: 'queueMessage', text: `Answer this request yourself - do not consult ${role} for it.` } satisfies UiToHostMessage)
              setDecisionRoute(undefined)
            }}
            stageFile={stageFile}
            complete={composerCompletion ? complete : undefined}
            onPickFiles={
              picksFiles ? () => props.transport.post({ type: 'pickContextFiles' } satisfies UiToHostMessage) : undefined
            }
            addedFiles={addedFiles}
            prefill={prefill}
            expertSpend={expertSpend}
            supportsVision={supportsVision}
            mentionCandidates={mentionCandidates}
            mentionAnsweredFor={mentionAnsweredFor}
            onQueryMentions={queryMentions}
            // Settings keeps the profiles as saved; only what is shown under the message box is this chat's.
            profiles={chatModel === undefined ? profiles : profiles.map((profile) => (profile.id === chatModel.profileId ? { ...profile, model: chatModel.model } : profile))}
            activeProfileId={chatProfileId}
            onSelectProfile={(id) => {
              if (chatModel === undefined) setActiveProfile(id)
              else if (id !== chatModel.profileId) props.transport.post({ type: 'setChatModel', value: { profileId: id } } satisfies UiToHostMessage)
            }}
            activeProfileModels={activeModels !== undefined && activeModels.profileId === chatProfileId ? activeModels.models : undefined}
            onSelectModel={(id, model) =>
              props.transport.post(
                (chatModel === undefined ? { type: 'setProfileModel', id, model } : { type: 'setChatModel', value: { profileId: id, model } }) satisfies UiToHostMessage,
              )
            }
            modelForThisChat={chatModel !== undefined}
            onSetModelForThisChat={(own) => {
              const current = profiles.find((profile) => profile.id === chatProfileId) ?? profiles[0]
              if (own && current === undefined) return
              props.transport.post({ type: 'setChatModel', value: own && current !== undefined ? { profileId: current.id, model: current.model } : null } satisfies UiToHostMessage)
            }}
            modelSeesImages={modelImages?.sees}
            imagesSetHere={modelImages?.setHere}
            onSetModelImages={(value) => props.transport.post({ type: 'setModelImages', value } satisfies UiToHostMessage)}
            thinkingSteps={modelThinking?.steps}
            thinkingLevel={modelThinking?.level}
            onSetThinking={(level) => props.transport.post({ type: 'setModelThinking', level } satisfies UiToHostMessage)}
            onTranscribe={
              speechReady
                ? (data) =>
                    new Promise((resolve) => {
                      const id = `speech-${String(Date.now())}-${String(Math.random()).slice(2, 8)}`
                      transcriptions.current.set(id, resolve)
                      // A host that never answers must not leave the button spinning.
                      setTimeout(() => {
                        if (transcriptions.current.delete(id)) resolve({ error: 'The speech model did not answer within three minutes.' })
                      }, 180_000)
                      props.transport.post({ type: 'transcribeAudio', id, data } satisfies UiToHostMessage)
                    })
                : undefined
            }
            expertEnabled={expertEnabled}
            queued={queued}
            onUnqueue={unqueue}
            searchConnections={searchConnections.map((connection) => ({
              id: connection.id,
              label: connection.label,
            }))}
            activeSearchId={activeSearchId}
            onSelectSearch={(id) =>
              props.transport.post({
                type: 'setActiveSearchConnection',
                id,
              } satisfies UiToHostMessage)
            }
          />
          </>
        )}
      </div>
    </div>
    </LocalImagesProvider>
    </SaveFileContext.Provider>
  )
}
