import type { ArtifactInfo, ArtifactList } from '../artifacts/types.js'
import type { HubGitCounts } from '../jupyter/hubGit.js'
import type { Strategy, StrategyExchange, StrategyProgress } from '../strategy/strategy.js'
import type { ObserversConfig } from '../config/schema.js'
import type { ObserverPanelState } from '../observers/hub.js'
import type { MessageQuote, Reaction } from './feedback.js'
import type { CheckpointView } from './checkpoints.js'
import type { FormField } from '../tools/askUserForm.js'
import type { ExpertSavings } from '../expert/savings.js'
import type { ApprovableGroup, WorkspaceApprovals } from '../approval/policy.js'
import type { McpPlatform } from '../mcp/forms.js'
import type { IndexProgress, IndexResult } from '../rag/indexer.js'
import type { SearchLogEntry } from '../rag/searchLog.js'
import type { Schedule } from '../schedule/types.js'
import type { ExpertPricing } from '../expert/pricing.js'
import type { ResolvedVariable, SessionVariable } from '../session/variables.js'
import type { CredentialSummary } from '../secrets/credentials.js'
import type { LanguageServerStatus, LspSettings } from '../lsp/manager.js'
import type { PythonStatus } from '../python/manager.js'
import type { McpServerConfig, McpServerState, McpToolPermission } from '../mcp/types.js'
import type { ApprovalDecision } from '../approval/types.js'
import type { CommandRules, UsageStoreConfig, VectorStoreKind } from '../config/schema.js'
import type { UsageDashboard, UsageScope } from '../usage/dashboard.js'
import type { UsageProfile } from '../usage/store.js'
import type { JuniorAssessment } from '../expert/assessment.js'
import type { WireFormat } from '../providers/types.js'
import type { ToolGroup, ToolPreview } from '../tools/types.js'

/**
 * Non-secret Apigee settings, safe to send toward the UI. Note the absence of the secret.
 *
 * Optional fields are explicitly `| undefined` throughout this file: these values come
 * from zod `.optional()` schemas, which under `exactOptionalPropertyTypes` produce exactly
 * that, and a form field cleared to empty legitimately sends `undefined`.
 */
/**
 * The long-running builds that report progress and can be stopped.
 *
 * Named once because it was written out in four places and had drifted within the hour of the
 * fourth being added: `teamSkills` could report progress and could not be cancelled, so its Stop
 * button would have compiled and done nothing.
 */
/**
 * What a hand-run search can be pointed at.
 *
 * Named once and shared with the UI, so a target added here cannot be offered by a picker the
 * host does not handle - which would be a dropdown entry that silently does nothing.
 */
import type { DatasetConfig } from '../dataset/types.js'
import type { ChartSpec } from '../charts/types.js'
import type { DiagramSpec } from '../diagrams/types.js'

/** Settings → Agents → Decision model (config `decisionModel`). */
/** Settings -> Appearance -> Text: the chat font, the code font and the text size in pixels. */
export interface FontSettings {
  family?: string
  codeFamily?: string
  size?: number
}

/** See `docsIndexHealth`. */
export interface DocsIndexHealthInfo {
  state: 'ok' | 'failed'
  at: number
  reason: string
  error?: string
  count?: number
  embedded?: number
  attempts?: number
  retryAt?: number
}

/** Settings → Search → Reranker (config `reranker`). */
export interface RerankerSettings {
  profileId?: string | undefined
  model?: string | undefined
  endpoint?: string | undefined
  exactUrl?: boolean | undefined
  minScore?: number | undefined
  candidates?: number | undefined
  docs?: boolean | undefined
  teamSkills?: boolean | undefined
  codebase?: boolean | undefined
  picks?: boolean | undefined
  /** With no decision model, the least score for the reranker alone to suggest a skill or tool (default 0.5). */
  pickScore?: number | undefined
  /**
   * A request format the assistant set up from the deployment's documentation (setup_decision_model / setup_reranker).
   * Shown in the panel; a panel save keeps it unless `clearFormat` is sent.
   */
  format?: { path: string; source?: string | undefined } | undefined
  clearFormat?: boolean | undefined
}

/** What Test reranker found: the sample texts in the order the reranker put them, with scores. */
export interface RerankerTestResult {
  ok: boolean
  query: string
  order: { text: string; score: number; expectedFirst: boolean }[]
  endpoint?: string
  error?: string
  ms: number
}

/** Settings → Agents → Vision model (config `visionModel`, vision/vision.ts). */
export interface VisionModelSettings {
  profileId?: string | undefined
  model?: string | undefined
  observerCheck?: boolean | undefined
  checksPerTurn?: number | undefined
}

/** Settings → Agents → Sub-agents (config `subAgents`, agents/subAgents.ts). */
export interface SubAgentSettingsView {
  enabled?: boolean | undefined
  models?: 'choose' | 'main' | 'roles' | undefined
  profiles?: string[] | undefined
  maxAtOnce?: number | undefined
  canWrite?: boolean | undefined
  maxSteps?: number | undefined
}

/** Settings → Agents → Speech model (config `speechModel`, speech/speech.ts). */
export interface SpeechModelSettings {
  profileId?: string | undefined
  model?: string | undefined
  endpoint?: 'auto' | 'transcriptions' | 'chat' | undefined
  language?: string | undefined
  tidy?: boolean | undefined
}

/** What Test speech model found: whether the endpoint accepts audio (a second of silence). */
export interface SpeechTestResult {
  ok: boolean
  via?: 'transcriptions' | 'chat'
  text?: string
  error?: string
  ms: number
}

/** What Test vision model found: whether it named the colour of a plain test picture. */
export interface VisionTestResult {
  ok: boolean
  answer?: string
  error?: string
  ms: number
  /** Whether the answer named the colour actually drawn. */
  sawIt?: boolean
}

export interface DecisionModelSettings {
  profileId?: string | undefined
  model?: string | undefined
  endpoint?: string | undefined
  routing?: boolean | undefined
  routeThreshold?: number | undefined
  judgeLoops?: boolean | undefined
  loopThreshold?: number | undefined
  firstPass?: boolean | undefined
  firstPassThreshold?: number | undefined
  scoreHandOvers?: boolean | undefined
  suggestRoles?: boolean | undefined
  newTopics?: boolean | undefined
  triageAlerts?: boolean | undefined
  suggestThreshold?: number | undefined
  /**
   * A request format the assistant set up from the deployment's documentation (setup_decision_model / setup_reranker).
   * Shown in the panel; a panel save keeps it unless `clearFormat` is sent.
   */
  format?: { path: string; source?: string | undefined } | undefined
  clearFormat?: boolean | undefined
}

/** One sample question asked by Test decision model, and what was read from the answer. */
export interface DecisionTestResult {
  question: string
  expected: string
  ok: boolean
  source: 'systemone' | 'format' | 'json' | 'logprobs' | 'none'
  probabilities?: Record<string, number>
  error?: string
  raw: string
  ms: number
}

export type AtlassianProductId = 'confluence' | 'jira' | 'bitbucket' | 'jenkins' | 'autosys'

/**
 * One Atlassian product's block as the settings panel edits it: every field present, empty meaning
 * unset. `defaults` holds the product's own fields by config key — `defaultSpace` for Confluence,
 * `defaultProject` for Jira, `defaultProject` and `defaultRepo` for Bitbucket — so one panel
 * component serves all three.
 */
export interface AtlassianSettingsView {
  enabled: boolean
  baseUrl: string
  caFile: string
  rejectUnauthorized: boolean
  /** Read access only: the tools that change things on this site are left out (`atlassian/readOnly.ts`). */
  readOnly?: boolean
  /** Bitbucket only: sign in with git's saved sign-in for the site instead of a token. */
  useGitCredentials?: boolean
  defaults: Record<string, string>
}

/** What the Atlassian tab is told about one product. Never the token (invariant 7). */
export interface AtlassianProductStatus {
  settings: AtlassianSettingsView
  hasToken: boolean
  /** AutoSys only: its API-gateway sign-in. Secrets appear only as whether one is stored. */
  gateway?: AutosysGatewayView
}

/**
 * AutoSys through an API gateway (Apigee): a token from `tokenUrl` with a client id and secret,
 * sent to the AutoSys API. Header and token-parameter maps travel as `Name: value` / `key=value`
 * lines, which is how they are typed.
 */
export interface AutosysGatewaySettings {
  enabled: boolean
  tokenUrl: string
  clientId: string
  scope: string
  grantType: string
  /** Client id and secret as form fields or as an HTTP Basic header on the token request. */
  clientAuthentication: 'body' | 'header'
  tokenPath: string
  expiresInPath: string
  tokenHeaderName: string
  tokenHeaderPrefix: string
  extraHeaders: string
  extraTokenParams: string
  /** Also send the AutoSys username and password as Basic, in `basicHeaderName` (blank = Authorization). */
  sendBasic: boolean
  basicHeaderName: string
  certFile: string
  keyFile: string
  pfxFile: string
  useGlobalClientCertificate: boolean
}

export interface AutosysGatewayView extends AutosysGatewaySettings {
  hasClientSecret: boolean
  hasPassphrase: boolean
  /** A pasted value for the Basic header is stored, so the username and password are not used. */
  hasBasicValue?: boolean
}

/** The gateway's secrets, write-only (invariant 7). */
export type AutosysGatewaySecret = 'clientSecret' | 'passphrase' | 'basicValue'

/**
 * A skill's place in the team pool. `indexed`, `stale` (sent, changed since), `missing` (never
 * sent); `private` - kept to yourself and not in the pool; `withdraw` - kept to yourself but an
 * earlier copy is still there, taken back by the next Send.
 */
export type TeamSkillState = 'indexed' | 'stale' | 'missing' | 'private' | 'withdraw'

/** The team repository's settings as the panel edits them. */
export interface TeamRepoSettings {
  enabled: boolean
  project: string
  repo: string
  branch: string
  folder: string
  syncMinutes: number
}

/** How the last team-repository sync went. */
export interface TeamRepoStatus {
  at: number
  branch?: string
  branchCreated?: string
  pushed: string[]
  pulled: string[]
  removed: string[]
  conflicts: { path: string; reason: string }[]
  /** Newer in the repository, unchanged here - waiting on the bucket or a pull, not a clash. */
  behind?: string[]
  deletedHere: string[]
  error?: string
}

/**
 * "Delete everywhere" for one skill or tool: exactly what would be removed, shown before anything is
 * (invariant 8). The confirmation sends it back; the host re-checks every entry before acting.
 */
export interface DeleteEverywherePlan {
  kind: 'skill' | 'tool'
  name: string
  /** Files and folders on this computer. */
  local: string[]
  /** Objects in S3 bucket folders, as listed from each bucket. */
  buckets: { connectionId: string; prefix?: string | undefined; label: string; keys: string[] }[]
  /** Files in the team repository, replaced by a deletion marker. */
  repo: string[]
  repoLabel?: string | undefined
  /** What will not be removed, and why. */
  notes: string[]
  error?: string | undefined
}

/** The check before S3 bucket folders are switched off in favour of the team repository. */
export interface TeamRepoRetire {
  /** Checked and nothing is missing: the switch may be pressed. */
  ready: boolean
  /** The bucket folders that would be switched off. */
  folders: string[]
  covered: { skills: number; tools: number }
  /** Why it is not ready, one line each. */
  problems: string[]
  checking?: boolean
  /** Set once they were switched off. */
  done?: string
}

export type ProbeTarget = 'codebase' | 'docs' | 'mail' | 'data' | 'teamSkills'

export type IndexingKind =
  'codebase' | 'docs' | 'skills' | 'tools' | 'mail' | 'teamSkills' | 'dataset'

export interface ApigeeSummary {
  tokenUrl?: string | undefined
  clientAuthentication?: 'body' | 'header' | undefined
  extraTokenParams?: Record<string, string> | undefined
  extraHeaders?: Record<string, string> | undefined
  grantType?: string | undefined
  clientId?: string | undefined
  scope?: string | undefined
  tokenHeaderName?: string | undefined
  tokenHeaderPrefix?: string | undefined
  tokenPath?: string | undefined
  expiresInPath?: string | undefined
  fallbackExpirySeconds?: number | undefined
  refreshSkewSeconds?: number | undefined
}

/** One role as the Agents tab shows it. */
export interface AgentRoleState {
  role: string
  name: string
  summary: string
  /** Absent when nobody is assigned, which is how a role is switched off. */
  kind?: 'cli' | 'profile' | 'webchat'
  profileId?: string
  /** The model from that provider for this role, when not the profile's own. */
  model?: string
  /** Who answers, for display. */
  label: string
  available: boolean
  reason?: string
  /** The prompt in force, edited or not. */
  prompt: string
  /**
   * True when that is the default rather than an edit.
   *
   * Sent rather than compared in the panel: the default lives in core and the panel would need
   * its own copy to compare against, which is one fact in two places and the copy that goes
   * stale is the one that decides whether Reset is offered.
   */
  promptIsDefault: boolean
  /**
   * True for a role the user invented, which is the only kind that can be deleted.
   *
   * Sent rather than derived from a list of built-in names in the panel — that list is core's,
   * and a copy of it in the UI is one more thing to go stale the day a sixth built-in appears.
   */
  custom?: boolean
  /** Whether this specialist may read and search the workspace. See `AgentRoleInfo.usesTools`. */
  usesTools: boolean
  /** Whether it may change things, each change approved. See `AgentRoleInfo.canWrite`. */
  canWrite: boolean
  /** Whether the role is in play. A switched-off role keeps everything it was configured with. */
  enabled: boolean
  /** This seat's thinking override. Absent means the profile decides. */
  thinking?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
}

/** Addresses and fields of a gateway's own (`providers/endpoints.ts`). Nothing here is a secret. */
export interface EndpointsInput {
  chatUrl?: string | undefined
  modelsUrl?: string | undefined
  modelsList?: string | undefined
  modelId?: string | undefined
  extraBody?: Record<string, unknown> | undefined
  source?: string | undefined
}

/** Cert *paths* are not secrets (§15) — only the passphrase is, and it never crosses. */
export interface CertSummary {
  certDir?: string | undefined
  certFile?: string | undefined
  keyFile?: string | undefined
  pfxFile?: string | undefined
  caFile?: string | undefined
}

export interface ModelCapabilityInput {
  contextWindow?: number | undefined
  supportsVision?: boolean | undefined
  supportsTools?: boolean | undefined
  /** How this model's thinking can be adjusted, when the built-in rule is wrong. */
  thinking?: 'levels' | 'onoff' | 'none' | undefined
}

/**
 * Connection trust for a profile: an extra CA, and whether to verify the server
 * certificate at all. Not a secret — a CA path and a boolean — so it crosses the bridge
 * freely, unlike the passphrase in `CertSummary`.
 */
export interface ConnectionTlsInput {
  caFile?: string | undefined
  /** Client certificate. Absent inherits whatever is set globally. */
  certFile?: string | undefined
  keyFile?: string | undefined
  pfxFile?: string | undefined
  /** `false` means "accept any certificate". Absent means verify, which is the default. */
  rejectUnauthorized?: boolean | undefined
  /** `false` withholds the global client certificate from this one connection. */
  useGlobalClientCertificate?: boolean | undefined
}

/**
 * The Network tab: TLS material every connection inherits, plus the directory relative
 * filenames resolve against.
 *
 * Paths and booleans only. The key passphrase is a secret and travels write-only —
 * `passphrase` carries a new value up, `hasPassphrase` reports back down (invariant 7).
 */
export interface NetworkSettingsInput {
  certDir?: string | undefined
  tls: ConnectionTlsInput
  /** Absent leaves the stored passphrase untouched; empty string clears it. */
  passphrase?: string | undefined
}

/** The http_request proxy as the panel sees it: addresses without passwords, and whether one is stored. */
export interface ProxySummary {
  http?: string | undefined
  https?: string | undefined
  noProxy?: string | undefined
  httpHasPassword: boolean
  httpsHasPassword: boolean
}

export interface NetworkSettingsSummary {
  certDir?: string | undefined
  tls: ConnectionTlsInput
  hasPassphrase: boolean
  proxy?: ProxySummary
  /** Why the last proxy save was refused. */
  proxyError?: string
  /** Reported so the UI can say where relative filenames will resolve to. */
  workspaceRoot?: string | undefined
}

/**
 * Never carries a secret value — invariant 7. The `has*` booleans only say whether one is
 * set, so the UI can render "Set — replace?" without ever round-tripping the value.
 */
export interface ProfileSummary {
  id: string
  /** An unfinished provider: what still has to be filled in. */
  missing?: string[]
  label: string
  wireFormat: WireFormat
  baseUrl: string
  model: string
  authType: 'none' | 'apiKey' | 'tokenCommand' | 'header' | 'apigeeMtls'
  /**
   * Whether a credential is actually resolvable — not merely whether config names one.
   *
   * For an `env:` reference that means the variable is set *right now*, in this process. A
   * launcher that forgot to export it is the likeliest failure of the whole arrangement, and
   * reporting it as "Set" would hide the one thing worth seeing.
   */
  hasApiKey: boolean
  /** Set when the key comes from the environment, so the panel can name the variable. */
  apiKeyEnvVar?: string
  /**
   * The configured auth headers.
   *
   * Not a leak (invariant 7): a `valueRef` is a *reference* — a store key or a variable name —
   * never the credential. A header name is exactly the part somebody needs to be able to see.
   */
  authHeaders?: { name: string; valueRef: string; prefix?: string | undefined }[] | undefined
  /** The configured token command, so the form can render and round-trip it. */
  tokenCommand?: TokenCommandInput
  hasClientSecret: boolean
  hasCertPassphrase: boolean
  apigee?: ApigeeSummary
  endpoints?: EndpointsInput
  certs?: CertSummary
  modelCapabilities?: ModelCapabilityInput
  /** Corrections for every model the user corrected on this profile, by model id. */
  modelOverrides?: Record<string, ModelCapabilityInput>
  connectionTls?: ConnectionTlsInput
  /** The configured thinking level and parameter style. Neither is a secret. */
  thinking?: { level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'; style?: 'effort' | 'qwen' | undefined }
}

/**
 * A token fetched by running a program, as the panel edits it.
 *
 * Deliberately the same fields as the config file's `tokenCommand`, so the form is a *shape* over
 * the one mechanism rather than a second one. `env` is absent on purpose: it is somewhere a secret
 * could be typed, and secrets do not go in config (§15).
 */
export interface TokenCommandInput {
  /** argv. Nothing is shell-parsed, so a path with a space is one element. */
  command: string[]
  // `| undefined` throughout: these mirror a zod-inferred type, and under
  // `exactOptionalPropertyTypes` "absent" and "present and undefined" are different types.
  cwd?: string | undefined
  tokenPath?: string | undefined
  expiresInPath?: string | undefined
  fallbackExpirySeconds?: number | undefined
  refreshSkewSeconds?: number | undefined
  timeoutSeconds?: number | undefined
  headerName?: string | undefined
  headerPrefix?: string | undefined
}

/**
 * What a save carries from the form: `id` undefined means "create new". Every secret field
 * empty means "no change" — the UI cannot send back a value it was never given.
 */
export interface ProfileInput {
  id?: string
  /** Keep it even though the address or model is missing, as an unfinished provider. A finished one is saved as usual. */
  unfinished?: boolean
  label: string
  wireFormat: WireFormat
  baseUrl: string
  model: string
  authType: 'none' | 'apiKey' | 'tokenCommand' | 'header' | 'apigeeMtls'
  apiKey: string
  /**
   * Present when `authType` is `tokenCommand`.
   *
   * Not write-only like `apiKey`: a command is not a secret, it is a *description of how to get
   * one*, and the panel cannot let you edit what it is never shown. The token it produces never
   * crosses the bridge (invariant 7).
   */
  tokenCommand?: TokenCommandInput
  /** Present when `authType` is `header`. A value typed here is stored and replaced by a ref. */
  authHeaders?: { name: string; valueRef: string; prefix?: string | undefined }[]
  apigee?: ApigeeSummary
  endpoints?: EndpointsInput
  /** Write-only, like `apiKey`. */
  clientSecret?: string
  certs?: CertSummary
  /** Write-only. */
  certPassphrase?: string
  modelCapabilities?: ModelCapabilityInput
  modelOverrides?: Record<string, ModelCapabilityInput>
  connectionTls?: ConnectionTlsInput
  /**
   * How hard this model thinks, and which parameter says so.
   *
   * `style` is the load-bearing half and the reason this had to reach the UI: OpenAI-compatible
   * endpoints are not one thing. OpenAI itself takes `reasoning_effort`; vLLM and SGLang serving
   * Qwen3 take `chat_template_kwargs.enable_thinking`, and neither accepts the other. Sending the
   * wrong one is a 400 on *every* request, not a hint quietly ignored on the hard ones.
   */
  thinking?: { level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'; style?: 'effort' | 'qwen' }
}

/**
 * One rendered entry of a conversation. Shared by the live stream and a restored task, so
 * a reopened transcript looks identical to the one that was live.
 */
export type TranscriptEntry =
  /**
   * `expertInformed` marks work that followed a consultation: the model acted on advice
   * rather than reasoning alone. Worth distinguishing, because it tells you which decisions
   * to scrutinise differently — and which ones you paid for.
   */
  | {
      kind: 'text'
      role: 'user' | 'assistant'
      content: string
      expertInformed?: boolean
      informedBy?: string
      /** When it was said (ms since 1970); absent on chats saved before times were kept. */
      at?: number
      /** Pictures the user attached, as `data:` URIs - shown in the bubble they were sent with. */
      images?: string[]
    }
  /**
   * Pictures shown in the chat: from `show_image` (paths, fetched on demand), or returned by a tool (`data:` URIs).
   * Derived from the messages like a chart, so a reopened chat shows them again.
   */
  | { kind: 'image'; images: ShownImage[]; from?: string; expertInformed?: boolean; informedBy?: string }
  /** Something the agent learned with `learn`, derived from the call so a reopened chat shows it too. */
  | { kind: 'learned'; learning: LearnedEntry }
  /** The model's reasoning for a step. Rendered collapsed — it is context, not the answer. */
  | { kind: 'reasoning'; content: string }
  | { kind: 'tool'; toolCall: ToolCallSummary; expertInformed?: boolean; informedBy?: string }
  /**
   * A chart, derived from the `show_chart` call that produced it.
   *
   * Derived rather than stored, which is the same rule §6b applies to the whole transcript: the
   * messages are the record, and everything rendered comes back out of them. A chart kept
   * alongside would be a second copy to drift, and would vanish on reload.
   *
   * `invalid` carries the reason when a call could not be read as a chart. Rendering nothing
   * would leave a silent gap where the model believes it drew something.
   */
  | { kind: 'chart'; chart: ChartSpec; expertInformed?: boolean; informedBy?: string }
  | { kind: 'diagram'; diagram: DiagramSpec; expertInformed?: boolean; informedBy?: string }
  | { kind: 'chartError'; message: string }
  | { kind: 'diagramError'; message: string }
  /** The Anti Hallucinator's note as it joined the conversation (`observers/events.ts` `noteForAgent`). */
  | { kind: 'observerNote'; content: string; from?: string }

/** Enough to render the history list without loading every transcript. */
export interface TaskListEntry {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

/** A configured OpenSearch connection, as the UI sees it. Credentials never cross (§15). */
export interface SearchConnectionSummary {
  id: string
  label: string
  /** Which backend it speaks. Older configs predate the field and are OpenSearch. */
  kind: VectorStoreKind
  url: string
  /** Fire Code's local Qdrant: its address is found at each use, so `url` is a placeholder. */
  local?: boolean
  /** For reference only: searched, never written to. */
  readOnly?: boolean
  defaultIndex?: string
  caFile?: string
  rejectUnauthorized?: boolean
  hasUsername: boolean
  hasPassword: boolean
  limits?: SearchQueryLimits | undefined
}

/** What is saved under `python` in config, as opposed to what was resolved from it. */
export interface PythonSettings {
  /** A Python to borrow when there is no uv. Distinct from `venvPath`, which names one to manage. */
  interpreterPath?: string
  /** Folders of the user's own libraries and their DLLs, for `python_library`. */
  libraryFolders?: string[]
  /** Functions and modules no tool may use (`python.bannedCalls`). */
  bannedCalls?: string[]
  dynamicTools: 'off' | 'on'
  uvPath?: string
  toolsDir?: string
  venvPath?: string
  indexUrl?: string
  offline?: boolean
  timeoutSeconds?: number
  /**
   * Environment variables every tool runs with, as the tab edits them.
   *
   * `hasValue` rather than the value for a secret one — invariant 7 is absolute, and a masked
   * value round-tripped from the host is a value that crossed the bridge. The form says
   * "Set — replace?" over it, exactly as `SecretField` does for an API key.
   */
  env?: PythonEnvVariable[]
}

/** One declared variable. A secret's value never crosses toward the UI. */
export interface PythonEnvVariable {
  name: string
  /** The literal value, present only when this is not a secret. */
  value?: string
  secret: boolean
  /** For a secret: whether storage actually holds one. False means it needs typing in. */
  hasValue?: boolean
}

/**
 * One tool, as the Tools view shows it.
 *
 * `advertised` is the field that earns its place: with the dispatcher on, MCP and Python tools
 * are registered but kept out of the prompt and reached through `call_tool`. They remain fully
 * callable — hiding the *advertisement* is a prompt-size measure and never a permission — so a
 * view that did not say which were hidden would make a shorter prompt look like a shorter tool
 * list, which is the misreading the dispatcher invites.
 */
export interface ToolCatalogueEntry {
  name: string
  description: string
  group: ToolGroup
  /** Where it came from, so the view groups by the thing the user actually configures. */
  source: 'built-in' | 'mcp' | 'python'
  /** The MCP server it belongs to, when `source` is `mcp`. */
  server?: string
  /** False when it is registered but kept out of the system prompt. */
  advertised: boolean
  /**
   * Seconds this tool may take, as actually resolved — its own limit, its server's, or the
   * global one. Undefined means nothing has been set and whatever runs it decides.
   *
   * Resolved rather than raw, so the row shows the number that will apply instead of leaving
   * the user to work out which of three settings wins.
   */
  timeoutSeconds?: number
  /** True when that number came from this tool's own setting rather than from a wider one. */
  timeoutIsOwn?: boolean
}

/** Guard rails against a query that could hurt a production cluster. */
export interface SearchQueryLimits {
  maxHits?: number | undefined
  timeoutSeconds?: number | undefined
  terminateAfter?: number | undefined
  maxIndexes?: number | undefined
  defaultLookbackHours?: number | undefined
  maxFieldChars?: number | undefined
}

/** What a save carries. Empty credential fields mean "unchanged", as everywhere else. */
export interface SearchConnectionInput {
  id?: string
  label: string
  kind?: VectorStoreKind
  url: string
  defaultIndex?: string
  caFile?: string
  rejectUnauthorized?: boolean
  username?: string
  password?: string
  readOnly?: boolean
  limits?: SearchQueryLimits | undefined
}

/** One line per step of load-certs → get-token → list-models (§10). */
export interface TestConnectionStep {
  step: 'certificates' | 'token' | 'models'
  /** `note` is a step that did not succeed and is not a problem. See `TestStepResult`. */
  status: 'ok' | 'failed' | 'skipped' | 'note'
  detail: string
}

/** A tool invocation and its outcome, rendered inline in the chat transcript. */
export interface ToolCallSummary {
  id: string
  name: string
  /** Pretty-printed arguments — ground truth, not the model's description of them (invariant 8). */
  arguments: string
  /**
   * One sentence on what this call is for, when the model supplied one.
   *
   * Every tool advertises a `why`, so the transcript can say "reading config.json — checking
   * which gateway is configured" rather than a bare name. It is the model's own account of its
   * intent, which is why it is shown *beside* the arguments and never instead of them:
   * invariant 8 is about the approval prompt showing what will happen, and a stated reason is
   * not that.
   */
  why?: string
  /** The question and answer of a consultation of the web chat, shown open in the chat. See `webchat/answers.ts`. */
  webChat?: { question: string; answer?: string; files?: string[] }
  /**
   * Which specialist this call consults, when it consults one.
   *
   * Decided by `consultationFromToolCall` and carried here rather than re-derived in the panel:
   * `arguments` above is a *display* string, so the role cannot be read back out of it, and a
   * second derivation is how the live path and a restored transcript come to disagree.
   *
   * `unknown` where a call named no readable role — attributed to nobody rather than to the
   * expert, because saying Claude answered when something else did is worse than saying nothing.
   */
  consultingRole?: string
  result?: string
  isError?: boolean
}

/** One tool as the schedule picker sees it: enough to list and group, nothing more. */
export interface ScheduleToolInfo {
  name: string
  description: string
  group: string
}

/** Shared by packages/ui and apps/vscode so both sides agree on the wire shape. */
/** An image the user attached in the composer. Base64, no `data:` prefix. */
/**
 * A picture in the chat. `src` is a `data:` URI, or a path the host reads when the picture is drawn (relative to the
 * workspace, or to the skill named by `skill`) - under the same folder rules and deny list as reading a file.
 */
export interface ShownImage {
  src: string
  caption?: string
  skill?: string
}

/** A learning as the chat shows it: what, where it applies, and the id Undo takes back. */
export interface LearnedEntry {
  id: string
  scope: 'codebase' | 'everywhere'
  text: string
  /** False when the same point was already kept: nothing new, so nothing to undo. */
  added: boolean
}

export interface ImageAttachmentInput {
  mediaType: string
  data: string
  /** Shown in the composer so the user can tell two screenshots apart. */
  name: string
}

/** Live token accounting for the context bar (§12: "instrument it"). */
export interface ContextUsage {
  system: number
  toolDefinitions: number
  history: number
  results: number
  total: number
  contextWindow: number
  /** Where that window comes from (`providers/modelLimits.ts`); with 'guess' and 'atLeast' the real one is not known. */
  windowFrom?: 'set' | 'learned' | 'reported' | 'table' | 'atLeast' | 'guess' | undefined
  /** True when these are character-based estimates rather than provider-reported. */
  estimated: boolean
  /** How many superseded file reads were dropped from this request. */
  supersededCount: number
  /** How many messages the model no longer sees verbatim. */
  compactedCount: number
  /** 0–1, when the provider reports cache figures. */
  cacheHitRate?: number
}

/** One installed add-on, as the MCP tab lists it (`addons/discover.ts`). */
export interface AddonView {
  package: string
  version: string
  displayName: string
  description?: string
  /** The package folder, and the server script that would run - shown before enabling. */
  dir: string
  main: string
  /** The MCP server it runs as: tools appear as `<server>__<tool>`. */
  server: string
  /** available: installed, not enabled. updated: enabled at `enabledVersion`, off until enabled again. */
  state: 'available' | 'enabled' | 'updated'
  enabledVersion?: string
  /** Its own settings tab, when it declares one: the tab's title, and its icon as an SVG data URI. */
  pageTitle?: string
  icon?: string
  pageProblem?: string
  /**
   * While enabled: whether it is running, why not, and its recent log. Its server is not on the MCP
   * tab, so this is where somebody looks when it will not start.
   */
  status?: 'idle' | 'connecting' | 'ready' | 'failed' | 'disabled'
  error?: string
  logs?: string[]
}

/** An add-on's own settings tab, as the panel renders it. Secrets appear only as "set" or not. */
export interface AddonPageView {
  package: string
  displayName: string
  icon?: string
  page: import('../addons/page.js').AddonPage
  state: 'available' | 'enabled' | 'updated'
  values: Record<string, unknown>
  /** The add-on's own secret fields that have a value stored. */
  secretsSet: string[]
  records: { id: string; values: Record<string, unknown>; secretsSet: string[] }[]
  /**
   * The tools it gives the assistant, as it reports them while running, with each one's Always / Ask
   * / Never. Empty while it is not enabled or not started. Panel-only tools are not among them.
   */
  tools: { name: string; server: string; tool: string; description: string; permission: 'always' | 'ask' | 'never' }[]
}

export type UiToHostMessage =
  /** Fire Open Code's companion panel: its state, the model chosen for OpenCode, text for OpenCode's prompt box. */
  | { type: 'requestOpenCode' }
  | { type: 'setOpenCodeModel'; profileId: string; model: string }
  | { type: 'openCodePrefill'; text: string }
  /** Fire Open Code: a handoff of OpenCode's current session into a new one. */
  | { type: 'openCodeHandoff' }
  /** Fire Open Code: a new, empty OpenCode conversation for this chat (the window's New session button). */
  | { type: 'openCodeNewSession' }
  /**
   * Fire Open Code: a picture pasted into OpenCode's terminal, base64. Saved by the host, which answers with what to
   * paste into OpenCode (`opencodePastedImage`). `web`: it was given to OpenCode's web page, showing that model.
   */
  | { type: 'opencodePasteImage'; requestId: string; data: string; mediaType: string; web?: { model?: string } }
  /** MCP servers set up elsewhere on this machine, and copying chosen ones into this codebase's settings. */
  | { type: 'requestMcpOnboarding' }
  | { type: 'importMcpServers'; items: { file: string; name: string; as?: string }[] }  /** An installed add-on's own settings tab. */
  | { type: 'requestAddonPage'; package: string }
  /**
   * Adds (no `id`) or changes one record on an add-on's tab. `secrets` are written to secret storage
   * and never stored with the values; a secret field left out is unchanged, one in `clearSecrets` removed.
   */
  | { type: 'saveAddonRecord'; package: string; id?: string; values: Record<string, unknown>; secrets: Record<string, string>; clearSecrets?: string[] }
  | { type: 'deleteAddonRecord'; package: string; id: string }
  /** The add-on's own fields (not a record's). */
  | { type: 'saveAddonValues'; package: string; values: Record<string, unknown>; secrets: Record<string, string>; clearSecrets?: string[] }
  /** A record's button: runs one of the add-on's own tools about that record. */
  | { type: 'runAddonAction'; package: string; id: string; tool: string }
  /** Lists installed add-ons, looking in every folder again. */
  | { type: 'requestAddons' }
  /** Enables the installed add-on with this package name, at its installed version. */
  | { type: 'enableAddon'; package: string }
  /** Removes an add-on's server entry. The package stays installed. */
  | { type: 'removeAddon'; server: string }
  /** The folders looked in besides npm's global folder. */
  | { type: 'saveAddonFolders'; folders: string[] }
  /** `replyTo` is the part of an earlier message being answered — see `agent/feedback.ts`. */
  | { type: 'sendMessage'; text: string; images?: ImageAttachmentInput[]; replyTo?: MessageQuote }
  /** Ask the host to resolve `@` mentions for autocomplete as the user types. */
  | { type: 'requestMentionCandidates'; query: string }
  /** Fire Code's commit dialog: write a commit message for what has changed in the workspace. */
  | { type: 'suggestCommitMessage' }
  /** Fire Code's git panel, for a JupyterHub codebase: the repository is on the hub, so git runs there. */
  | { type: 'hubGit'; op: 'status' | 'commit' | 'pull'; message?: string }
  /** The token bar's Compact now: summarise older messages to free context. */
  | { type: 'compactConversation' }
  /**
   * The message being typed, kept by the host too (reported: after the agent restarted, what had been typed was gone -
   * the page's own storage belongs to its address, and a restarted host has a new port). Empty text removes it.
   */
  | { type: 'saveComposerDraft'; text: string }
  | { type: 'requestComposerDraft' }
  /** The composer's "Add files to context": ask the editor for a multi-select file list. */
  | { type: 'pickContextFiles' }
  /**
   * Save a file the panel made (a diagram as SVG or PNG) where the user chooses, through the host's
   * own Save dialog. A webview and Fire Code's window ignore a browser download link, so the Save
   * buttons did nothing there. `base64` is the bytes; answered with `fileSaved`.
   */
  | { type: 'saveFile'; requestId: string; name: string; base64: string }
  /** The PNG a `rasterizeSvg` asked for, or why the page could not draw it. */
  | { type: 'rasterizedSvg'; requestId: string; base64?: string; error?: string }
  /**
   * A dropped or attached file the panel cannot read itself (too big, or not text: PDF, Office,
   * an Outlook message). `data` is base64. Answered with `attachmentStaged` carrying the same id.
   */
  | { type: 'stageAttachment'; id: string; name: string; data: string }
  | { type: 'cancel' }
  /**
   * Typed while a turn was running. Folded in at the next safe point in the loop.
   *
   * Carries images for the same reason `sendMessage` does. Without them a screenshot pasted into
   * a message typed mid-turn was dropped on the way to the queue, silently — the text arrived and
   * the picture it was about did not, which reads as the model ignoring what it was shown.
   */
  | { type: 'queueMessage'; text: string; images?: ImageAttachmentInput[]; replyTo?: MessageQuote }
  /**
   * A reaction on a reply or a thought process. Held host-side and delivered with the next user
   * message, or at the next step of a running turn — never a turn of its own. `reaction` absent
   * withdraws one not yet delivered. `key` is the panel's handle for the message.
   */
  | { type: 'reactToMessage'; key: string; reaction?: Reaction; quote: MessageQuote }
  /** Removed before it was consumed. */
  | { type: 'unqueueMessage'; index: number }
  | { type: 'approvalResponse'; id: string; decision: ApprovalDecision }
  /**
   * The filled-in form, or a dismissal.
   *
   * Values arrive as raw strings and booleans and are coerced host-side against the field
   * types: the UI validating is for the user's benefit, not the model's guarantee.
   */
  /**
   * A submitted form. `string[]` is the multichoice case.
   *
   * Still only *input*: section 6b's rule holds, and acting on any of this goes through the
   * approval gate on its own terms. A filled-in form is never a permission.
   */
  | {
      type: 'formResponse'
      id: string
      submitted: boolean
      values: Record<string, string | boolean | string[]>
    }
  /** Approve *and* remember, so this exact command / this tool stops prompting here. */
  | { type: 'approvalResponseAlways'; id: string; scope: 'tool' | 'command' | 'folder' }
  | { type: 'rollback' }
  | { type: 'requestSettings' }
  | { type: 'setProgrammingProfile'; id: string }
  /*
   * Session variables. **Handled by the Node host, not the bridge** — whose variable wins is a
   * question only a shared server has, and the bridge is shared with the extension where it does
   * not. The shapes live here because this is where the UI's protocol is defined.
   */
  | { type: 'requestVariables' }
  /** Fire Code's saved credentials, for the settings pickers. Other hosts do not answer. */
  | { type: 'requestCredentials' }
  /** The language servers panel. */
  | { type: 'requestLsp' }
  | { type: 'saveLsp'; settings: LspSettings }
  /* The review queue. Administrator-only except for listing, which shows an author their own. */
  | { type: 'requestReviews' }
  | { type: 'decideReview'; id: string; approved: boolean; reason?: string }
  | { type: 'saveUserVariables'; variables: SessionVariable[] }
  | { type: 'saveAdminVariables'; variables: SessionVariable[] }
  | { type: 'saveAdminIds'; ids: string[] }
  | { type: 'requestTasks' }
  | { type: 'openTask'; id: string }
  | { type: 'deleteTask'; id: string }
  /** Start a fresh conversation; the current one is already saved. */
  | { type: 'newTask' }
  | { type: 'setMode'; modeId: string }
  | { type: 'setAutoApprove'; group: ApprovableGroup; enabled: boolean }
  | { type: 'setMaxIterations'; value: number }
  | { type: 'setAutoCompact'; value: boolean }
  /** Hand off to a new chat by itself when the context limit is reached (`autoHandoff`). */
  | { type: 'setAutoHandoff'; value: boolean }
  /** Forget the context limit learned for this chat's model, so it is found out again. */
  | { type: 'forgetModelLimit' }
  /** Learn and use each model's real context limit (`learnContextLimits`). */
  | { type: 'setLearnContextLimits'; value: boolean }
  /** Let a chat's replies run without a step limit (`unlimitedSteps`). */
  | { type: 'setUnlimitedSteps'; value: boolean }
  /** Suggestions in grey while typing (`composerCompletion`). */
  | { type: 'setComposerCompletion'; value: boolean }
  /** The rest of what is being typed, from the chat's model; answered by `completion` with the same id. */
  | { type: 'requestCompletion'; id: string; text: string }
  /** Settings → Agents → Decision model: what is set, and the profiles to pick from. */
  | { type: 'requestDecisionModel' }
  | { type: 'saveDecisionModel'; settings: DecisionModelSettings }
  | { type: 'requestReranker' }
  /** Settings -> Project -> Memory: the codebase's remembered guidance (memory/store.ts). */
  | { type: 'requestCodebaseMemory' }
  /** The models a saved profile's provider offers, for a seat's model picker (providers/seat.ts). */
  | { type: 'requestProfileModels'; profileId: string }
  /** Whether the tool and skill search index is current (`docsIndexHealth`), and a run now. */
  | { type: 'requestDocsIndexHealth' }
  | { type: 'retryDocsIndex' }
  /** Settings -> Appearance -> Suggestions while typing: which model suggests, and why the last one did not appear. */
  | { type: 'requestCompletionSettings' }
  | { type: 'setCompletionProfile'; profileId?: string; model?: string }
  /** The Auditor's report on which roles and models took part in this chat. */
  | { type: 'requestAuditRolesReport' }
  /** `scope` absent means this codebase's memory, as before the memory applied everywhere too. */
  | { type: 'addCodebaseMemory'; text: string; scope?: 'codebase' | 'everywhere' }
  | { type: 'editCodebaseMemory'; id: string; text: string; scope?: 'codebase' | 'everywhere' }
  | { type: 'deleteCodebaseMemory'; id: string; scope?: 'codebase' | 'everywhere' }
  /** The chat's Undo on something the agent learned (`learned`). */
  | { type: 'undoLearning'; id: string; scope: 'codebase' | 'everywhere'; callId?: string }
  | { type: 'setLearningSearch'; value: boolean }
  | { type: 'setCodebaseMemoryEnabled'; value: boolean }
  | { type: 'saveReranker'; settings: RerankerSettings }
  | { type: 'testReranker' }
  /** Two sample questions to the decision model, answered by `decisionModelTest`. */
  | { type: 'testDecisionModel' }
  | { type: 'requestVisionModel' }
  | { type: 'saveVisionModel'; settings: VisionModelSettings }
  /** One plain picture shown to the vision model, answered by `visionModelTest`. */
  | { type: 'testVisionModel' }
  | { type: 'requestSpeechModel' }
  | { type: 'requestSubAgents' }
  /** Settings → Search → Local Qdrant (platform/node/localQdrant.ts). */
  | { type: 'requestLocalQdrant' }
  /** Settings → Search → Storage: how full each OpenSearch connection is, and what the local Qdrant takes. */
  | { type: 'requestStorageUsage' }
  | { type: 'localQdrantAction'; action: 'saveSettings' | 'start' | 'stop' | 'add' | 'useForMail'; storageDir?: string; idleMinutes?: number }
  | { type: 'saveSubAgents'; settings: SubAgentSettingsView }
  | { type: 'saveSpeechModel'; settings: SpeechModelSettings }
  /** A second of silence sent to the speech model, answered by `speechModelTest`. */
  | { type: 'testSpeechModel' }
  /** A recording from the microphone button: 16 kHz mono WAV, base64. Answered by `transcription` with the same id. */
  | { type: 'transcribeAudio'; id: string; data: string }
  /** This chat: the decision model picks the skill and tool for each request (saved with the chat, carried on). */
  | { type: 'setChatSkillToolPicks'; value: 'off' | 'skills' | 'tools' | 'both' }
  | { type: 'requestChatSkillToolPicks' }
  /** Settings → Agents → Web chat (`webchat/`): consulting the internal web chat through the user's Chrome. */
  | { type: 'requestWebChat' }
  | { type: 'startWebChatCapture'; pageUrl: string; server: string }
  /** Which Chrome DevTools MCP server is the web chat's: only that one is used and withheld from the assistant. */
  | { type: 'setWebChatServer'; server: string }
  | { type: 'sendWebChatPhrase' }
  /** The user approves the backend address the capture found: only that one is used afterwards. */
  | { type: 'confirmWebChatCapture'; index: number }
  | { type: 'cancelWebChatCapture' }
  /** `models`: other models it has, for any chat to pick; absent leaves the list as it is. */
  | { type: 'setWebChatModel'; model?: string; models?: string[]; /** The one selected on the web chat page, whatever it is. */ follow?: boolean }
  /** How many tokens it takes, for every model of it; absent: not known. */
  | { type: 'setWebChatSize'; tokens?: number }
  /** Looks at the web chat page for the models it offers and how one is asked for (`webchat/models.ts`). */
  | { type: 'findWebChatModels' }
  /** Minutes to wait for an answer; absent for the default. */
  | { type: 'setWebChatWait'; minutes?: number }
  /** A site the chat page uploads files to: allowed, or not (no longer). */
  | { type: 'setWebChatUpload'; origin: string; allow: boolean }
  | { type: 'clearWebChat' }
  /** Adds what the web chat needs to that Chrome DevTools server's entry (Settings → MCP) and restarts it. */
  | { type: 'fixWebChatServer'; server: string }
  /** Which Chrome that server uses: the person's own (--autoConnect) or one it starts. */
  | { type: 'setWebChatChrome'; server: string; mode: 'own' | 'started' }
  /** Asks the web chat one fixed question both ways - direct to the approved address, and through the chat window. */
  /** `file`: attach a small file through the chat window, instead of asking both ways. */
  /** `coding`: whether it can drive a chat (`webchat/codingTest.ts`). */
  | { type: 'testWebChat'; file?: boolean; coding?: boolean }
  /** Makes the web chat the model of this chat, adding it to the providers the first time. The press is the user's approval. */
  | { type: 'useWebChatAsModel' }
  /** The page asks what the chat is still getting ready, when it loads. */
  | { type: 'requestStartupProgress' }
  | { type: 'requestSubAgentRuns' }
  /** Settings → Skills → Read-only skills: folders and vector-store indexes (`skills/readOnlyIndex.ts`). */
  | { type: 'requestReadOnlySkills' }
  /** The indexes (collections) on one saved search connection, offered when choosing a read-only skills index. */
  | { type: 'requestReadOnlySkillIndexes'; storeId: string }
  | { type: 'saveReadOnlySkills'; folders: string[]; indexes: { storeId: string; index: string }[] }
  | { type: 'syncReadOnlySkills' }
  | { type: 'setConnectionRetry'; stallSeconds: number; retries: number }
  /** Folders tools may read outside the workspace. Replaces the whole list. */
  | { type: 'setReadRoots'; roots: string[] }
  /**
   * The user's command rules, replaced as a whole.
   *
   * One message for both lists and both built-in switches, because they are edited together on
   * one panel and saving them separately would let a half-applied change sit there looking
   * complete — the two lists are read as a pair on every command.
   */
  | { type: 'setCommandRules'; rules: CommandRules }
  /**
   * Copy skills or Python tools in from a folder that used to hold them.
   *
   * Changing `skills.dir` or `python.toolsDir` left everything behind, and starting to use a
   * bucket published only what was written *next* - so a folder of existing skills stayed
   * invisible. Nothing is moved, nothing is overwritten; see `migrate/folders.ts`.
   */
  | { type: 'migrateFolder'; kind: 'skills' | 'tools'; from: string }
  /** Fire Open Code: copies the user's OpenCode skills into Light Code - theirs alone, or the team's. Originals untouched. */
  | { type: 'adoptOpenCodeSkills'; audience: 'me' | 'team' }
  /** Settings -> Providers -> Import from OpenCode: what the user's own OpenCode has, against what is here. */
  | { type: 'requestOpenCodeSetup' }
  /** Brings in the ticked ones: added, never replacing anything here, and never changing OpenCode's own files. */
  | { type: 'importOpenCodeSetup'; providers: string[]; servers: string[]; skills: string[]; audience: 'me' | 'team' }
  /** Puts a request in the message box: write these OpenCode tools (TypeScript) as Python tools. */
  | { type: 'convertOpenCodeTools'; files: string[] }
  /** Upload every skill or tool already here to the bucket folder marked for publishing. */
  | { type: 'publishAllToBucket'; kind: 'skills' | 'tools' }
  /** Cosmetic; persisted in config so it survives a reload and follows the user. */
  | { type: 'setAccentColor'; value: string }
  /**
   * Go back to the embedding app's accent instead of one of this panel's own. Only Fire Code
   * acts on it - its page intercepts it, with `setAccentColor`, and keeps the choice per codebase
   * rather than in a config file that may be linked to VS Code. Offered only where `appearanceFrom`
   * is set, so no other host is ever sent one.
   */
  | { type: 'inheritAccentColor' }
  | { type: 'setExpertColor'; value: string }
  /**
   * Light or dark in the browser, or follow the browser's own setting.
   *
   * Only meaningful for the Node host — inside VS Code the editor's theme is the answer. It
   * exists because `prefers-color-scheme` follows the *browser's* appearance setting rather than
   * the operating system's, so a corporate Edge pinned to light leaves someone with no way to
   * get a dark UI and no clue why.
   */
  | { type: 'setTheme'; theme: 'system' | 'light' | 'dark' }
  /**
   * The chat font, code font and text size (Settings -> Appearance). Each field present is set; null puts it back to
   * the editor's own; absent leaves it.
   */
  | { type: 'setFont'; family?: string | null; codeFamily?: string | null; size?: number | null }
  /** The font families installed on this machine, for the font pickers (`systemFonts`). */
  | { type: 'requestSystemFonts' }
  /** The global tool timeout in seconds, or undefined to go back to each tool's own default. */
  | { type: 'setToolTimeout'; seconds?: number }
  /** A limit for one tool, by the name the model calls. Undefined clears it. */
  | { type: 'setToolTimeoutFor'; name: string; seconds?: number }
  | { type: 'revokeAllowedTool'; toolName: string }
  | { type: 'revokeAllowedCommand'; command: string }
  | { type: 'requestMcp' }
  /** The raw `mcpServers` JSON from the editor, validated host-side before saving. */
  | { type: 'saveMcpServers'; json: string }
  /** One server from the form editor. A `previousName` that differs means a rename. */
  | { type: 'saveMcpServer'; name: string; previousName?: string; config: McpServerConfig }
  | { type: 'deleteMcpServer'; name: string }
  /** Look on disk for the interpreter of a virtualenv, or for a venv beside a script. */
  | { type: 'probePythonEnv'; venvDir: string; script: string }
  /**
   * Open a native file or folder picker. `purpose` is opaque to the host and echoed back
   * verbatim, so one dialog serves every path field in the settings UI without the host
   * needing to know which form is open.
   */
  | { type: 'browseForPath'; purpose: string; kind: 'file' | 'folder'; extensions?: string[] }
  | { type: 'restartMcpServer'; name: string }
  | { type: 'connectMcpServer'; name: string }
  | { type: 'setMcpServerEnabled'; name: string; enabled: boolean }
  | { type: 'setMcpToolPermission'; server: string; tool: string; permission: McpToolPermission }
  /**
   * A timeout for one tool, in seconds. `undefined` clears it and the server's applies again.
   *
   * Per tool because a server's single number is the wrong shape for the common case: twenty
   * quick lookups and one report that takes four minutes. Raising the server-wide limit to suit
   * the slow one means a genuinely hung quick call hangs for four minutes too.
   */
  | { type: 'setMcpToolTimeout'; server: string; tool: string; seconds?: number }
  | { type: 'requestProfiles' }
  | { type: 'requestSearch' }
  | { type: 'saveSearchConnection'; connection: SearchConnectionInput }
  | { type: 'deleteSearchConnection'; id: string }
  /**
   * `forProject` stores the choice against the open workspace instead of as the default.
   *
   * Still written to *user* config, keyed by path — invariant 5 is about who writes a value, not
   * about whether it may vary by project. Without this the mechanism existed and nothing could
   * reach it, which from the outside is the same as not having it.
   */
  | { type: 'setActiveSearchConnection'; id: string | undefined; forProject?: boolean }
  /** Fetches the index list for a connection, saved or as currently typed. */
  | { type: 'requestSearchIndexes'; connection: SearchConnectionInput }
  | { type: 'testSearchConnection'; connection: SearchConnectionInput }
  /** Indexing is user-started, never model-started: it is the largest egress in the product. */
  | { type: 'startIndexing' }
  /**
   * Joins an index that already exists to the team alias, without re-indexing it.
   *
   * For the install that indexed before aliases existed. Re-embedding an entire repository to
   * gain a label would be an absurd price for a string, so this attaches the alias and fills in
   * the missing attribution in place.
   */
  | { type: 'attachTeamAlias' }
  /**
   * Publishes this machine's skills to the team's shared collection.
   *
   * An explicit act rather than a side effect of the documentation reindex. Sharing what you
   * have taught your own assistant is a decision, and one people should be able to make once
   * and repeat when they have something worth sending — not something that happens because a
   * tool list changed.
   */
  | {
      type: 'publishTeamSkills'
      /**
       * The skills to keep to yourself, as ticked when the button was pressed. Saved first, then
       * everything else is sent and any earlier copy of these is taken back. Absent: the saved choice.
       */
      keepPrivate?: string[]
      /**
       * Send every skill again, changed or not. Otherwise only new and edited skills are embedded and sent (and every
       * skill when the embedding model changed since the last send, since its old vectors no longer compare).
       */
      all?: boolean
    }
  /** The team repository for skills and tools: its settings, or a sync now. */
  | { type: 'requestTeamRepo' }
  | { type: 'saveTeamRepo'; settings: TeamRepoSettings }
  | { type: 'syncTeamRepo' }
  /** Check that the repository holds everything the S3 bucket folders do, and on `confirm` switch them off. */
  | { type: 'retireS3Buckets'; confirm: boolean }
  /** List what "Delete everywhere" would remove for a skill or tool; changes nothing. */
  | { type: 'previewDeleteEverywhere'; kind: 'skill' | 'tool'; name: string }
  /** Remove exactly what the plan listed - re-checked by the host. A person presses this; no tool sends it. */
  | { type: 'deleteEverywhere'; plan: DeleteEverywherePlan }
  /** Which skills stay out of the team pool, saved as ticked (no sending). */
  | { type: 'saveTeamSkillSelection'; keepPrivate: string[] }
  /** One skill's placeholder defaults, replacing what was stored for it; empty removes them. */
  | { type: 'saveSkillDefaults'; skill: string; values: Record<string, string> }
  /**
   * Removes everything this machine published to the shared skills pool.
   *
   * Scoped to your own collection, never to the alias: colleagues publish to theirs, so this
   * cannot reach their copies even where two people named a skill the same thing.
   */
  | { type: 'clearTeamSkills' }
  /**
   * Whether each locally-authored skill currently has a matching document in the team
   * collection — a live check against the store rather than a stored label, for the reason
   * §12e checks locality against the filesystem rather than an owner field: a status that could
   * go stale silently is worse than one nobody asked for.
   */
  | { type: 'requestTeamSkillsIndexStatus' }
  /** Collects new mail now, rather than waiting for the timer. */
  | { type: 'syncMail' }
  /** Drops indexed mail older than the configured retention, and its vectors. */
  | { type: 'pruneMail' }
  /** Throws away the whole mail index, vectors first. `resync` starts collecting again after. */
  | { type: 'clearMailIndex'; resync?: boolean }
  | { type: 'requestDatasetStatus' }
  | { type: 'saveDataset'; dataset: DatasetConfig }
  | { type: 'deleteDataset'; id: string }
  | { type: 'syncDataset'; id: string }
  /** Throws one dataset away. `resync` runs the collector again straight after. */
  | { type: 'clearDataset'; id: string; resync?: boolean }
  /**
   * Re-reads the last `days` of mail, replacing what is already held.
   *
   * The repair for a window that came out wrong. An ordinary sync cannot do it: it skips what it
   * already has, which is what makes it cheap and is exactly why it can never fix a gap.
   */
  | { type: 'refreshMail'; days: number }
  | { type: 'requestMailStatus' }
  /**
   * Checks one folder path against the live mailbox before it is added.
   *
   * A typo in a folder name is otherwise invisible until the sync runs and quietly indexes
   * nothing, which is the sort of failure that gets noticed weeks later.
   */
  | { type: 'validateMailFolder'; path: string }
  /** The mailbox folder tree, for picking rather than typing. */
  | { type: 'requestOutlookFolders'; depth?: number; force?: boolean }
  /**
   * Stops a running index or sync.
   *
   * One message for every kind rather than one per feature: they all read something large and
   * slow, and a user who wants to stop one wants to stop whichever is running.
   */
  | { type: 'cancelIndexing'; kind?: IndexingKind }
  | {
      type: 'saveMailSettings'
      enabled: boolean
      folders: string[]
      includeSubfolders: boolean
      syncMinutes: number
      retentionMonths: number
      /**
       * Which vector store mail is embedded into. Empty means "the active one".
       *
       * Chosen here rather than in Search because it is the decision people most want to make
       * differently: team code in a shared cluster, mail in a container on their own machine.
       */
      storeId?: string
    }
  /** Names the pool. Empty removes it, which turns team skill search back off. */
  /**
   * Names the shared skills pool answers to, most specific first. Empty removes them.
   *
   * A list for the same reason the codebase one is: a skill pool can be a squad's and the whole
   * department's at once, and which one `search_team_skills` defaults to is the first.
   */
  /** Adds or updates one bucket. `secret` absent means "leave the stored one alone". */
  | {
      type: 'saveS3Connection'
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
      }
      secret?: string
      sessionToken?: string
    }
  | { type: 'deleteS3Connection'; id: string }
  /**
   * Replaces the whole list of bucket folders for one kind.
   *
   * The whole list rather than one row: the panel edits it as a list, and sending a single entry
   * back would need an index both sides agreed about, which is one more thing to drift.
   */
  | {
      type: 'saveS3Mirrors'
      kind: 'skills' | 'tools'
      mirrors: {
        connectionId: string
        prefix?: string | undefined
        enabled?: boolean | undefined
        publish?: boolean | undefined
      }[]
    }
  /** Fetches now, rather than waiting for the next panel open. */
  | { type: 'syncS3'; kind: 'skills' | 'tools' }
  | { type: 'requestS3' }
  | { type: 'saveSkillsAlias'; aliases: string[] }
  /**
   * Rebuilds the documentation index. `kind` narrows it to tools or skills only.
   *
   * Separate because the two halves change for different reasons: adding an MCP server, or
   * writing a skill. The buttons sit where each of those happens rather than in one place that
   * does both and leaves you wondering what it touched.
   */
  | { type: 'indexDocs'; kind?: 'tool' | 'skill' }
  /** Removes every per-project override, so this project follows the defaults again. */
  | { type: 'clearProjectSettings' }
  | { type: 'requestProjectSettings' }
  /** Excel, Outlook and Teams, off by default. Windows only. */
  | { type: 'setOffice'; excel: boolean; outlook: boolean; teams?: boolean }
  | { type: 'requestAtlassian' }
  /**
   * `token` is write-only (invariant 7): absent or blank keeps what is stored, and clearing it is
   * its own message so a save about a default can never wipe the token on the way past.
   */
  /**
   * `gateway` is AutoSys's API-gateway sign-in, saved in the same act as the site address so one
   * Save covers the panel; the host applies it after the site settings, never concurrently.
   */
  | {
      type: 'saveAtlassian'
      product: AtlassianProductId
      settings: AtlassianSettingsView
      token?: string
      gateway?: { settings: AutosysGatewaySettings; clientSecret?: string; passphrase?: string; basicValue?: string }
    }
  | { type: 'clearAtlassianToken'; product: AtlassianProductId }
  /** Blank secrets mean "keep the stored one" (invariant 7); removing is its own message. */
  | { type: 'saveAutosysGateway'; gateway: AutosysGatewaySettings; clientSecret?: string; passphrase?: string; basicValue?: string }
  | { type: 'clearAutosysGatewaySecret'; which: AutosysGatewaySecret }
  | { type: 'testAtlassian'; product: AtlassianProductId }
  /**
   * Creates the standing-instructions skill and opens it, or just opens it if it exists.
   *
   * A button rather than an editor: the body is markdown the user will want to keep working on,
   * and the editor they already have is better than anything a settings panel could offer.
   */
  | { type: 'openStandingSkill' }
  /** Opens this codebase's instructions (`agent/codebaseInstructions.ts`), creating the file empty. */
  | { type: 'openCodebaseInstructions' }
  /** Empties the documentation index, so nothing stale can be matched. */
  /**
   * Empties the documentation index, or just one kind of it.
   *
   * `kind` matters as much here as it does on `indexDocs`, and for the same reason: tools and
   * skills share one collection, so an unscoped clear pressed on the Tools tab would delete every
   * skill as well. That is the defect `rag/partialIndex.test.ts` was written for.
   */
  | { type: 'clearDocsIndex'; kind?: 'tool' | 'skill' }
  /** Throws away the codebase index and its manifest, so the next run rebuilds from nothing. */
  | { type: 'clearCodebaseIndex' }
  /** Copies this workspace's index from another store into the active one, vectors and all. */
  | { type: 'syncVectorStore'; fromId: string }
  /** Settings → Project. See `config/project.ts`. */
  | { type: 'requestProject' }
  /** Settings → Project → Auditor and Anti Hallucinator (`observers/`). */
  | { type: 'requestObservers' }
  /** The whole `observers` block, saved for the open project. Checked host-side against the schema. */
  | { type: 'saveObservers'; observers: unknown }
  /** Stops both observer processes and starts them again with fresh contexts. */
  | { type: 'restartObservers' }
  /** Opens the newest audit journal file. */
  | { type: 'openAuditFolder' }
  /** Team admins and owners' approval (`team/admins.ts`). */
  | { type: 'requestTeam' }
  /** The admin field as typed: Windows user ids, comma or line separated. Refused host-side for a non-admin. */
  | { type: 'saveTeamAdmins'; ids: string }
  | { type: 'decideTeamReview'; id: string; decision: 'approved' | 'rejected'; reason?: string }
  /** Agent team strategies (`strategy/strategy.ts`): the library, and the one this chat uses. */
  | { type: 'requestStrategies' }
  /** Saved into the library (checked against the schema host-side); `use` also puts it to use in this chat. */
  | { type: 'saveStrategy'; strategy: unknown; use?: boolean }
  | { type: 'deleteStrategy'; id: string }
  /** A library strategy for this chat, or none. */
  /**
   * Puts a strategy to use in this chat: one from the library by `id`, or - a new Fire Code tab taking the strategy of the
   * tab it was opened from - the `strategy` itself, which may carry contracts that chat agreed. Neither: stop using one.
   */
  | { type: 'useStrategy'; id?: string; strategy?: unknown }
  /** Opens the Strategy window as an editor tab (`HostUi.openStrategyWindow`). */
  | { type: 'openStrategyWindow' }
  /** From the Strategy tab: put this question in the chat's message box. */
  | { type: 'askInChat'; text: string }
  /** Empty clears it, and the folder name is used again. Saved for this project only. */
  | { type: 'saveProjectName'; name: string }
  /** The default scope of skill and tool searches, for this project. */
  | { type: 'saveProjectSearchScope'; scope: 'project' | 'author' | 'all' }
  /**
   * Settings → Project's shared names. Each field is three-valued: absent leaves it alone, empty
   * clears it, anything else sets it — so saving one box never disturbs another.
   */
  | {
      type: 'saveProjectNaming'
      owner?: string
      indexPrefix?: string
      indexName?: string
      indexAliases?: string[]
    }
  /** Lists the indexes a project name renames; `apply` copies them. */
  | { type: 'runIndexRenames'; apply: boolean }
  /** Lists skills and tools missing an author or project; `apply` writes them in. */
  /**
   * `apply` writes version and time to project files, and author/project only to the files named
   * in `labels` — the rows the user ticked, with the values they chose. Nothing else is guessed.
   */
  | { type: 'runProjectStamp'; apply: boolean; labels?: { filePath: string; author?: string; project?: string }[] }
  /** Installs packages into the tools' Python environment, from a button the user pressed. */
  | { type: 'installPythonPackages'; packages: string[] }
  /** Run a query by hand, exactly as the model would, to judge what the index returns. */
  | { type: 'runSearchProbe'; query: string; target: ProbeTarget }
  | { type: 'clearSearchLog' }
  | { type: 'setDispatcher'; enabled: boolean }
  | { type: 'setSkillRetrieval'; enabled: boolean }
  | {
      type: 'saveEmbedder'
      profileId: string
      model: string
      dimensions: number
      indexName?: string
      /** Front of every derived index name. Empty restores the default. */
      indexPrefix?: string
      /**
       * Shared names covering the whole team's indexes, most specific first. Empty removes them.
       *
       * A list because an index may belong to several circles at once — a squad, a department,
       * everyone — and each is a level of sharing. The first is what `scope: "team"` means when
       * the assistant does not name one, so the order is the user's answer to "which is the
       * ordinary one" and is preserved rather than sorted.
       */
      indexAliases?: string[]
    }
  /**
   * Lists models for an already-saved profile.
   *
   * Separate from `requestModels`, which rebuilds a profile from an unsaved form. Here the
   * profile is on disk with its credentials already resolved, and the UI could not
   * reconstruct it anyway — secrets are write-only across this bridge (invariant 7).
   */
  | { type: 'requestEmbedderModels'; profileId: string }
  | { type: 'requestSkills' }
  /**
   * One picture from a skill, fetched when somebody looks at it.
   *
   * On demand rather than with the skill list: the bytes cross the bridge as a `data:` URI, and
   * shipping every picture of every skill so a panel can show a row of file names would be
   * megabytes for something most people never open.
   */
  | { type: 'requestSkillImage'; skill: string; image: string }
  /** A picture on disk, for the chat or a skill's preview (`ShownImage`). */
  | { type: 'requestLocalImage'; src: string; skill?: string }
  /** A skill's text, for its preview in Settings -> Skills (pictures drawn in place). */
  | { type: 'requestSkillBody'; skill: string }
  /** Pictures the user chose for a skill in Settings -> Skills: added the way `add_skill_images` adds them. */
  | { type: 'addSkillImages'; skill: string; images: { name: string; data: string; alt: string; description?: string }[] }
  | { type: 'requestSchedules' }
  /** The whole tool catalogue, for the read-only Tools view. */
  | { type: 'requestTools' }
  /** Reopen the host's onboarding. Ignored where the host has none. */
  | { type: 'openWalkthrough' }
  | { type: 'saveSchedule'; schedule: Schedule }
  | { type: 'deleteSchedule'; id: string }
  | { type: 'setScheduleEnabled'; id: string; enabled: boolean }
  | { type: 'runScheduleNow'; id: string }
  /** Restarts the timer by hand, for when it is reported as stopped. */
  /**
   * Raises or lowers the expert budget for this chat only.
   *
   * Omit both to drop back to the configured default. Deliberately not persisted: an override
   * belongs to the conversation that needed it, and a raised ceiling that quietly outlived its
   * task would be a limit nobody set.
   */
  | { type: 'setTaskExpertLimits'; maxSpendUsd?: number; maxConsultations?: number }
  /**
   * Runs the probes through a model, then asks the expert to grade the answers. Costs money.
   *
   * `profileId` names which model to put through them; absent means the active one. Naming it
   * matters for the question this feature exists to answer - which of the models on a gateway
   * should review and which should write - because switching the active profile four times to
   * find out is how people stop finding out.
   */
  | { type: 'assessJunior'; profileId?: string }
  | { type: 'measureExpertCost' }
  | { type: 'setExpertKeepAlive'; enabled: boolean }
  | { type: 'clearExpertPricing' }
  /** Forgets one assessment, or every one when no subject is named. */
  | { type: 'clearAssessment'; model?: string; profileLabel?: string }
  | { type: 'restartScheduler' }
  /** Clears a schedule's remembered runs. Omit `id` to clear every schedule's. */
  | { type: 'clearScheduleRuns'; id?: string }
  /** Removes one remembered run, identified by when it started. */
  | { type: 'deleteScheduleRun'; id: string; at: number }
  /** Opens a past run's transcript in an editor tab rather than the sidebar. */
  | { type: 'openScheduleRun'; taskId: string; title: string }
  /** The user removing one directly. The model's own delete goes through the approval gate. */
  | { type: 'deleteSkillFile'; name: string }
  /** Opens a skill or Python tool file in an editor tab, where it can actually be edited. */
  | { type: 'openManagedFile'; path: string }
  /** The Files panel (`ArtifactsButton.tsx`): the workspace's files, newest first, with what this chat wrote. */
  | { type: 'requestArtifacts' }
  /** One file's details, read when its row is opened. The path is workspace-relative and re-confined host-side. */
  | { type: 'describeArtifact'; path: string }
  /** Open a file with its usual program, or show it in its folder. Only offered where the host can (`artifacts.opens`). */
  | { type: 'openArtifact'; path: string; how: 'open' | 'reveal' }
  /**
   * The panel's own editor saving a skill or tool. `mtimeMs` is when the file was read for editing:
   * a file changed on disk since then is not overwritten.
   */
  | { type: 'saveEditorFile'; path: string; content: string; mtimeMs: number }
  /** Start a new chat from a handoff the model writes of this one (agent/handoff.ts). */
  | { type: 'startHandoff' }
  | { type: 'cancelHandoff' }
  /**
   * `filePath` names the exact copy. Without it the host used to delete `<tools folder>/<name>.py`
   * whichever row was clicked — so a Delete on a second, shadowed copy of a working tool would
   * have removed the working one and its approval instead.
   */
  | { type: 'deletePythonTool'; name: string; filePath?: string }
  /**
   * Re-pins a hand-edited tool to its current contents.
   *
   * Editing a `.py` outside the model's own update tool leaves it refused on a hash mismatch —
   * which is the pin working as designed (§13). Without a way to say "yes, that was me", the
   * only route back is asking the model to rewrite a file the user has already fixed.
   */
  | { type: 'approvePythonTool'; name: string }
  /**
   * Approves several at once, after their sources have been shown.
   *
   * A separate message rather than a loop of the single one, so the host reports a single outcome
   * — "4 approved, 1 could not be loaded" — instead of the panel receiving five results and having
   * to decide what happened.
   */
  | { type: 'approvePythonTools'; names: string[] }
  /**
   * Says no to a tool, for the bytes it has right now.
   *
   * Nothing is deleted: the file stays and the decline is what hides it, so `restorePythonTool`
   * undoes it with nothing to fetch again. A changed version comes back on its own, because the
   * decline is pinned to the source that was read.
   */
  | { type: 'declinePythonTools'; names: string[] }
  /** Undoes a decline, which is how somebody recovers from saying no by mistake. */
  | { type: 'restorePythonTool'; name: string }
  /** Fetches one tool's source so the chat can show it before anybody approves it. */
  | { type: 'requestPythonToolSource'; name: string }
  /** Replaces the whole skills folder configuration. Empty `dir` restores the default. */
  /** `paths` absent: the read-only folders are left as they are (they are edited under Read-only skills). */
  | { type: 'saveSkillDirs'; dir: string; paths?: string[] }
  | { type: 'requestPython' }
  /** Pull the team's bucket tool folders and the team repository now, so new tools are offered for approval. */
  | { type: 'checkTeamTools' }
  | {
      type: 'setPython'
      dynamicTools: 'off' | 'on'
      uvPath?: string
      /** Where tools live. Empty restores `.lightcode/tools` in the workspace. */
      toolsDir?: string
      /**
       * The environment to run tools in. Empty restores automatic selection.
       *
       * Accepts a venv directory or an interpreter path — a user who knows which Python they
       * want usually has the `python.exe` to hand, not the folder two levels above it.
       */
      venvPath?: string
      /**
       * A Python to run tools with directly, when there is no uv and no virtualenv.
       *
       * Separate from `venvPath` because the two answer different questions: that one names an
       * environment to manage, this one names an interpreter to borrow — and borrowing means
       * nothing is installed into it.
       */
      interpreterPath?: string
      /** Folders of the user's own libraries and DLLs. Empty clears them. */
      libraryFolders?: string[]
      /** Functions and modules no tool may use. Empty clears the list. */
      bannedCalls?: string[]
      timeoutSeconds?: number
      indexUrl?: string
      offline?: boolean
      /**
       * The complete set of variables, or absent to leave them alone.
       *
       * Complete rather than a delta because removal has to be expressible, and a message that
       * can only add is one where deleting a variable silently does nothing. A secret whose
       * `value` is undefined keeps the value already in storage — the form was never given it,
       * so it cannot send it back.
       */
      env?: { name: string; value?: string; secret: boolean }[]
    }
  | { type: 'requestNetwork' }
  /** The usage dashboard for a range; also pushes what this machine has not sent yet. */
  | { type: 'requestUsage'; scope: UsageScope; from: number; to: number; timezoneOffsetMinutes?: number }
  /**
   * Collection settings. `store` absent means automatic (`usage/auto.ts`); `stopped` switches collection
   * off on this machine; `userInfoTool` names the tool that answers "who is this user". Validated host-side.
   */
  | { type: 'saveUsageSettings'; stopped: boolean; store?: UsageStoreConfig; userInfoTool?: string }
  | { type: 'saveNetwork'; settings: NetworkSettingsInput }
  /**
   * The http_request proxy. Each URL may carry user:password; the host moves the password into secret
   * storage. A URL with a username and no password keeps the stored password; empty clears that proxy.
   */
  | { type: 'saveProxy'; http: string; https: string; noProxy: string }
  | { type: 'requestExpert' }
  | {
      type: 'setAgentRole'
      role: string
      /** Absent unassigns the role, which is how a specialist is switched off. */
      assignment?: { kind: 'cli' | 'profile' | 'webchat'; profileId?: string; model?: string }
    }
  /** Whether the Claude command line may be used at all. */
  | { type: 'setClaudeUse'; allowed: boolean }
  | {
      type: 'setAgentPrompt'
      role: string
      /** Absent resets it to the default, which is not the same as setting it to empty. */
      prompt?: string
    }
  | { type: 'setAgentBudget'; matters: boolean }
  | {
      type: 'setTeamGuidance'
      /** Absent resets to the default. */
      guidance?: string
    }
  | { type: 'setAgentColor'; role: string; color: string }
  /** Creates or updates a user-defined role. The id is fixed once created. */
  | {
      type: 'saveCustomRole'
      id: string
      name: string
      summary: string
      prompt: string
      usesTools: boolean
      canWrite: boolean
    }
  /** Removes one, along with its assignment. Built-in roles are refused. */
  | { type: 'deleteCustomRole'; id: string }
  /** Turns a role's workspace access on or off, overriding its default. */
  | { type: 'setRoleTools'; role: string; usesTools: boolean }
  /** Turns a role's ability to change things on or off. Every change is still approved. */
  | { type: 'setRoleWrite'; role: string; canWrite: boolean }
  /** Switches a role in or out of play, keeping everything it was configured with. */
  | { type: 'setRoleEnabled'; role: string; enabled: boolean }
  /** How hard this seat should think. Absent level clears the override. */
  | { type: 'setRoleThinking'; role: string; level?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' }
  | { type: 'requestAgents' }
  /** Sets the plan for the open chat. Empty clears it. */
  | { type: 'setPlan'; plan: string }
  | { type: 'requestPlan' }
  /** Opens the progress panel. Answered with 'planProgress'. */
  | { type: 'requestPlanProgress' }
  | {
      type: 'setExpert'
      enabled: boolean
      path?: string
      model?: string
      maxSpendUsd?: number
      maxConsultations?: number
      /**
       * Which profile answers as the expert, where the host consults one.
       *
       * Empty means none chosen, which leaves the expert unavailable rather than falling back to
       * the chat model — the point of an expert is a *second* opinion, and quietly asking the
       * model that is already stuck would produce advice with nothing to distrust about it.
       */
      profileId?: string
    }
  | { type: 'saveProfile'; profile: ProfileInput }
  | { type: 'duplicateProfile'; id: string }
  /** Copies a server entry under a new name. Secrets stay as references — see the bridge. */
  | { type: 'duplicateMcpServer'; name: string }
  | { type: 'duplicateSchedule'; id: string }
  | { type: 'deleteProfile'; id: string }
  | { type: 'setActiveProfile'; id: string; forProject?: boolean }
  /**
   * The model a provider profile uses, from the dropdown beside the provider under the message box - the same change
   * as editing the profile's Model in Settings -> Providers.
   */
  | { type: 'setProfileModel'; id: string; model: string }
  /** This chat's own provider and model (no `model`: the profile's own), or null to follow the choice every chat shares. */
  | { type: 'setChatModel'; value: { profileId: string; model?: string } | null }
  /** The Images box beside the model picker: whether the active profile's current model reads images. */
  | { type: 'setModelImages'; value: boolean }
  /** The Thinking slider beside the model picker: the current model's level, or null to send nothing. */
  | { type: 'setModelThinking'; level: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max' | null }
  /**
   * Fetch the provider's catalogue for the profile currently *in the form* — which may be
   * unsaved — so the user can pick a model before committing. Secrets stay host-side: the
   * form sends its id (for a saved profile's stored secret) plus whatever it has typed.
   */
  | { type: 'requestModels'; profile: ProfileInput }
  | { type: 'testConnection'; profile: ProfileInput }
  /**
   * What is in this machine's config, section by section, for the export chooser.
   *
   * Asked for separately from `exportConfig` because the counts are what somebody decides on —
   * "3 providers, 2 MCP servers" rather than a list of category names — and those can only be
   * read host-side.
   */
  /**
   * What removing a skill from its bucket would delete. Lists; changes nothing.
   *
   * Separate from the delete because this is the one destructive act in `s3/` and the
   * confirmation has to show the literal objects — invariant 8 applied to a delete.
   */
  | { type: 'previewBucketSkillDelete'; name: string; sourceDir: string }
  /** Deletes exactly the keys the user was shown. See `s3/remove.ts`. */
  | { type: 'deleteSkillFromBucket'; name: string; sourceDir: string; keys: string[] }
  /** `only`: just these sections - a panel exporting its own (the decision model's, the reranker's). */
  | { type: 'requestShareSections'; only?: string[] }
  /** `sections` omitted means every section, which is what the old whole-file export did. */
  /** `only`: a seat panel's own export, echoed on `exportFile` so that panel saves it. */
  | { type: 'exportConfig'; sections?: string[]; only?: string[] }
  /** Save the project's source archive (the header button). */
  | { type: 'exportSource' }
  /**
   * Opens a file and says what is in it, without saving anything.
   *
   * The import used to read and save in one act, so the first sight of what a colleague's file
   * contained was the settings already changed. Splitting it is the whole of the "show what is
   * going to be imported" half of the request.
   */
  /** `only`: just these sections of the file, for a panel importing its own. */
  /** `content`: the file read by the page, where the host has no Open dialog (Fire Code, the browser, JetBrains). */
  | { type: 'previewImport'; only?: string[]; content?: string; fileName?: string }
  /**
   * Applies a previewed file. `path` names the file the preview opened, so the user is not asked
   * to find it twice — and `sections` is what they ticked.
   */
  /** `seatProviders`: a seat section's id to one of the importer's own providers, holding it instead of the one carried. */
  | { type: 'importConfig'; path?: string; content?: string; sections?: string[]; seatProviders?: Record<string, string> }

/** One way of asking the web chat, as the Test button tried it. */
export interface WebChatTestResult {
  way: 'direct' | 'window' | 'file' | 'memory' | 'tools' | 'long'
  ok: boolean
  /** The answer (start of it), or why it failed. */
  text: string
  ms: number
  /** For the chat window: whether the answer came from the backend's reply or off the screen. */
  from?: 'reply' | 'screen'
  /** What the reply was made of - field names and sizes, never its text - to diagnose an answer read from the wrong place. */
  shape?: string
}

/**
 * Why a skill went to the team pool: not there yet, its text differs, Send all again, a changed embedding model, or the
 * pool could not be read at all.
 */
export type TeamSkillSendReason = 'new' | 'changed' | 'asked' | 'model' | 'unread'

/** One thing found in the user's OpenCode setup (opencode/importSetup.ts). A key's value is never in it. */
export interface OpenCodeSetupItem {
  id: string
  name: string
  /** The address or command, the model, where the key is. */
  detail: string
  /** It came with the project folder rather than from the user's own OpenCode settings: not ticked at first. */
  fromProject: boolean
  state: 'new' | 'present' | 'clash' | 'cannot'
  note?: string
}

export type HostToUiMessage =
  /**
   * Fire Open Code: what to paste into OpenCode for a pasted picture - its saved path (OpenCode attaches it) or a line
   * naming it for `look_at_image` when OpenCode's model cannot see pictures. `error` when it could not be saved.
   * `native`: the web page should attach it itself.
   */
  | { type: 'opencodePastedImage'; requestId: string; text?: string; error?: string; native?: boolean }
  /** Fire Open Code's companion: OpenCode's current session (todo list, size, model) and the providers for the picker. */
  | {
      type: 'openCode'
      attached: boolean
      session?: {
        id: string
        title?: string
        status: string
        todos: { content: string; status: string; priority: string }[]
        model?: { providerID: string; modelID: string }
        contextTokens?: number
        contextWindow?: number
      }
      providers: { profileId: string; label: string; providerId: string; models: string[]; warning?: string; unusable?: string }[]
      chosen?: { profileId: string; model: string }
      autoHandoff: boolean
    }
  | {
      type: 'mcpOnboarding'
      sources: {
        label: string
        file: string
        servers: { name: string; summary: string; present: boolean; nameTaken: boolean; unresolvable: string[]; secrets: string[]; missingSecrets?: string[] }[]
      }[]
    }
  | { type: 'mcpOnboardingResult'; ok: boolean; message: string }
  | {
      type: 'openCodeSetup'
      /** False where there is no OpenCode setup to read (or the host is shared: it is not the user's computer). */
      available: boolean
      /** Fire Open Code: OpenCode itself already uses all of this; bringing it in is for Fire Code's own features. */
      inOpenCode: boolean
      files: string[]
      problems: string[]
      providers: OpenCodeSetupItem[]
      servers: OpenCodeSetupItem[]
      skills: OpenCodeSetupItem[]
      tools: { name: string; file: string }[]
      /** What the last import did, in sentences. */
      result?: { ok: boolean; lines: string[] }
    }
  | { type: 'artifacts'; list?: ArtifactList; error?: string; opens: { open: boolean; reveal: boolean } }
  | { type: 'artifactInfo'; path: string; info?: ArtifactInfo; error?: string }
  | { type: 'addonPage'; view?: AddonPageView; package: string; error?: string; saved?: boolean }
  | { type: 'addonActionResult'; package: string; id: string; tool: string; ok: boolean; text: string }
  | {
      type: 'addons'
      addons: AddonView[]
      /** Packages carrying the label that cannot be used, and why. */
      problems: { dir: string; package?: string; problem: string }[]
      /** Enabled add-ons no longer installed: their servers stay off. */
      missing: { server: string; package: string; version: string }[]
      /** Configured folders, and npm's global folders, which are always looked in. */
      folders: string[]
      defaultFolders: string[]
      /** A refusal from enabling or saving, for the panel to show. */
      error?: string
    }
  /**
   * `text` is the FULL accumulated response so far, not just the latest delta.
   * `postMessage` delivery isn't guaranteed — sending cumulative state makes each
   * message self-correcting, so one dropped message doesn't corrupt everything after it.
   */
  | {
      type: 'textChunk'
      text: string
      expertInformed?: boolean
      informedBy?: string
      /**
       * Starts a new bubble instead of updating the one streaming. Set for a control tool's
       * result that follows text the model already wrote, which it must not overwrite.
       */
      separate?: boolean
    }
  /** Cumulative reasoning for the current step, same self-correcting rule as `textChunk`. */
  /** `replacesText`: the reply being written was thinking, and leaves the transcript for this. */
  | { type: 'reasoningChunk'; text: string; replacesText?: boolean }
  | { type: 'toolCall'; toolCall: ToolCallSummary; expertInformed?: boolean; informedBy?: string }
  /**
   * A chart drawn during the turn, so it appears as it happens rather than only after a reload.
   *
   * Built by the same `chartFromToolCall` the transcript uses. Two decisions about what counts as
   * a chart is precisely the drift that made this necessary.
   */
  | { type: 'chart'; chart: ChartSpec; expertInformed?: boolean; informedBy?: string }
  /** A diagram to draw. The spec, not a picture: the panel lays it out in the current theme. */
  | { type: 'diagram'; diagram: DiagramSpec; expertInformed?: boolean; informedBy?: string }
  | { type: 'diagramError'; message: string }
  | { type: 'chartError'; message: string }
  /** The Anti Hallucinator's note joined the conversation; the chat shows it as the reviewer's. */
  | { type: 'observerNote'; text: string; from?: string }
  | ObserversMessage
  | TeamMessage
  | StrategiesMessage
  | { type: 'strategyResult'; ok: boolean; message: string }
  /** The answer to a save or a decision, shown where it was made. */
  | { type: 'teamResult'; ok: boolean; message: string }
  /** A save of the observers' settings was refused - shown on the panel, not in the chat. */
  | { type: 'observersError'; message: string }
  | {
      type: 'toolResult'
      toolCall: ToolCallSummary
      expertInformed?: boolean
      informedBy?: string
    }
  /** Ground truth for the approval prompt — invariant 8. The UI renders only `preview`. */
  /** A form the assistant is waiting on. Rendered in the transcript, like an approval. */
  | {
      type: 'formRequest'
      id: string
      title: string
      description?: string
      fields: FormField[]
    }
  | {
      type: 'approvalRequest'
      id: string
      toolName: string
      group: ToolGroup
      preview: ToolPreview
      alwaysScope?: 'folder'
      /** A specialist of the agent team asked, not the main agent: its name, for the prompt. */
      requestedBy?: string
      /**
       * This tool asks every time, whatever is allowed — it changes something shared or runs code
       * (`ALWAYS_ASK_TOOLS`). The prompt offers no "Always allow" for it.
       */
      alwaysAsk?: boolean
    }
  /** A rollback point now exists; the UI can offer to undo back to it. */
  /**
   * Opens Settings on a named tab.
   *
   * Exists for the walkthrough: telling someone a setting is "in the MCP tab" is weaker
   * than putting them in it, and a guide that only describes navigation is the thing they
   * have to translate rather than follow.
   */
  | { type: 'openSettings'; tab: string }
  /**
   * Which door this session came through. **Sent only by the Node host**, never by the bridge.
   *
   * The shape lives here because this is where the UI's protocol is defined, but core stays
   * ignorant of roles deliberately: a second user is a concept only one host has, and teaching
   * the bridge about it would put it in the extension too, where it means nothing.
   */
  | {
      type: 'hostRole'
      role: 'admin' | 'user'
      shared: boolean
      displayName: string
      /**
       * Profiles the administrator provides, which this session may use but not change.
       *
       * Sent as ids rather than a flag on the profile itself: "not yours" is a fact about the
       * session, not about the profile, and the same profile is editable in the administrator's
       * own view. Without this the panel offers Edit on something whose edit is silently
       * discarded on save.
       */
      sharedProfileIds: string[]
    }
  /**
   * Both scopes, and the resolution between them.
   *
   * `resolved` is what a command will actually see: `scope` names the winner and
   * `overriddenUserValue` carries the loser, so the panel can show a user their own value beside
   * the administrator's that displaced it rather than pretending it does not exist.
   *
   * Sent only by the Node host. Its absence is what tells the UI not to offer the tab.
   */
  | {
      type: 'reviews'
      items: {
        id: string
        kind: 'python-tool' | 'skill'
        name: string
        content: string
        existingContent: string
        authorName: string
        submittedAt: number
        status: 'pending' | 'approved' | 'rejected'
        producedBy?: string
        decidedBy?: string
        reason?: string
      }[]
      /** False for an author looking at their own submissions. */
      canDecide: boolean
    }
  | {
      type: 'variables'
      user: SessionVariable[]
      admin: SessionVariable[]
      resolved: ResolvedVariable[]
      adminIds: string[]
      /** False when the administrator's half is read-only for this session. */
      canEditAdmin: boolean
      /**
       * Whether this host has more than one user. Without one there is no administrator and nobody
       * else, so the panel shows one person's variables and none of the server vocabulary - which
       * in Fire Code or a personal `npx` was pure confusion. Absent means shared, so a newer
       * panel talking to an older host keeps showing everything.
       */
      shared?: boolean
    }
  /** Saved credentials a secret field can use: labels and kinds, never values (invariant 7). */
  | { type: 'credentials'; credentials: CredentialSummary[] }
  /**
   * Diagnostics support: `host` when the host's own language support answers (VS Code), `servers` when
   * installed language servers are started here, `none` otherwise.
   */
  | { type: 'lsp'; provider: 'host' | 'servers' | 'none'; settings: LspSettings; languages: LanguageServerStatus[] }
  | { type: 'checkpointAvailable' }
  | { type: 'rolledBack' }
  /** A model request failed or went silent and is being sent again; what it had streamed is void. */
  | { type: 'streamRetry'; retry: number; maxRetries: number; delaySeconds: number; reason: string }
  /** Current mode plus this workspace's approval settings, for the Approvals/Modes UI. */
  | {
      type: 'settings'
      modeId: string
      approvals: WorkspaceApprovals
      maxIterations: number
      /** Whether history is compacted by itself near the limit. Off unless the user turned it on. */
      autoCompact: boolean
      /** Whether a chat near its context limit hands off to a new chat by itself. Off unless turned on. */
      autoHandoff: boolean
      learnContextLimits: boolean
      /** No step limit for this user's chat replies (scheduled runs keep theirs). */
      unlimitedSteps: boolean
      /** Grey suggestions while typing in the chat box, from the chat's model. Off unless turned on. */
      composerCompletion: boolean
      /** The decision model's profile label, when one is set up: Agent team shows "decisions by …". */
      decisionLabel?: string
      /**
       * Who picks a skill and tool for each request when the chat's Picks is on: the decision model, else the reranker
       * (when it is set up with picks not switched off). The header's Picks shows only when this is set.
       */
      picksBy?: string | undefined
      /** Seconds of silence before a model request is retried; 0 = never. */
      stallSeconds: number
      /** Retries for a failed or stalled model request. */
      retries: number
      /** The chosen chat font, code font and text size; absent fields are the editor's own (`ui.font*`). */
      font?: FontSettings
      accentColor: string
      /** The browser theme choice. Absent where the host has its own, as VS Code does. */
      theme?: 'system' | 'light' | 'dark'
      /** The global tool timeout in seconds, when one is set. */
      toolTimeoutSeconds?: number
      expertColor: string
      /** Folders tools may read beyond the workspace. Reading only — writes stay confined. */
      readRoots: string[]
      /**
       * The user's own command rules: what always asks, and what Auto mode may run unprompted.
       *
       * Both lists existed in the config schema and in the approval path from the day they were
       * added, and neither had anywhere to be edited — so the honest answer to "how do I add my
       * own rule" was "hand-edit `config.json`", which nobody was told either. Reported here
       * rather than with `approvals` because the two are scoped differently: approvals are per
       * workspace, these are global, since "never run `rm -rf` without asking me" is a statement
       * about how somebody works rather than about one project.
       */
      commandRules: CommandRules
      /**
       * The shell commands will really run in, and what is really on PATH.
       *
       * Reported rather than left to the panel to work out: the panel runs in a webview and has
       * no `process.platform`, no `%ComSpec%` and no PATH, so anything it displayed would be a
       * guess. Guessing this is what put "On Windows that is PowerShell" into Auto mode's prompt
       * while commands ran in cmd.exe.
       */
      shell: {
        /** How it is named to a person: "cmd.exe", "Windows PowerShell 5.1". */
        label: string
        kind: 'cmd' | 'powershell' | 'pwsh' | 'posix'
        /** What the user set, when they set one. Absent means the platform default. */
        configured?: string
        /** Command-line tools found on PATH, and those looked for and not found. */
        toolsPresent: string[]
        toolsMissing: string[]
      }
      /**
       * Which profile writes Python tool source, or absent when the chat model does.
       *
       * Reported with the rest of settings rather than with the profile list, because it is a
       * setting that happens to name a profile — the same shape as `activeProfileId`.
       */
      programmingProfileId?: string
      /** True where a different model may be nominated to write Python tool source. */
      allowProgrammingProfile: boolean
      /**
       * True when the host has onboarding of its own — VS Code's Get Started page.
       *
       * The UI needs this to decide what its guide button does, and asking the host is the only
       * honest way: `HostUi.openWalkthrough` is optional (§19), so a UI that always posted
       * `openWalkthrough` would render a button that silently does nothing everywhere it is not
       * implemented. That is exactly what shipped in 0.31.0 for the browser.
       */
      nativeGuide: boolean
      /** The host ships its own source as a zip; the header offers to save it. */
      exportsSource?: boolean
      /** The host is an editor with a file list to pick from; the composer offers "Add files". */
      picksFiles?: boolean
      /** The Strategy window opens as an editor tab here (VS Code). */
      /** Fire Open Code: this page is OpenCode's companion, not a chat of its own. */
      openCode?: boolean
      strategyInEditor?: boolean
      /** The host has a Save dialog of its own, so the panel saves files through it (`saveFile`). */
      savesFiles?: boolean
      /** No Save or Open dialog in this host: export and import files are handled by the page (`settings/shareFiles.ts`). */
      filesInPage?: boolean
      /** The git branch checked out in this workspace, shown under the chat's name. */
      workspaceBranch?: string
      /** Set when this workspace is a branch folder (a git worktree) of that repository. */
      branchFolderOf?: string
      /** GitHub Copilot is reachable through VS Code here, so the Copilot preset is offered. */
      hostModels?: boolean
      /** True where the host has no theme of its own, so the user picks one. */
      choosesTheme?: boolean
      /**
       * The app that sets this panel's theme and accent colour, when one does - Fire Code,
       * which gives every codebase's pane its own appearance. The panel then names it instead of
       * offering controls whose choice would be overridden. Role colours stay the panel's own.
       */
      appearanceFrom?: string
      /** With `appearanceFrom`: the accent is that app's, not one chosen for this codebase. */
      accentInherited?: boolean
      /**
       * Whether this host offers Excel, Outlook and the mail index.
       *
       * False makes the Outlook tab *absent* rather than present and explaining that the feature
       * is not available here — a tab whose only content is an apology teaches that the product
       * is bigger than it is, and it is the first thing anybody clicks.
       */
      offersOffice?: boolean
      /**
       * Where the in-app guide's diagrams are served from, without a trailing slash.
       *
       * Absent means there are none, and the guide renders as text rather than as fourteen
       * broken images.
       */
      guideMediaBase?: string
    }
  /** Server health plus the raw JSON the editor round-trips, and any spawn warnings. */
  | {
      type: 'mcp'
      servers: McpServerState[]
      json: string
      warnings: Record<string, string[]>
      /** Each server's stored entry, so the form can edit it without reparsing the JSON. */
      configs: Record<string, McpServerConfig>
      /** Decides the virtualenv interpreter path the form derives. */
      platform: McpPlatform
    }
  /** The write reached disk; the form closes on this rather than optimistically. */
  /**
   * What the expert has cost since the current task was opened.
   *
   * `unpriced` counts consultations the CLI reported no cost for. Kept separate rather than
   * folded in as zero, so a total is never quietly incomplete while looking exact.
   */
  | {
      type: 'expertSpend'
      usd: number
      consultations: number
      unpriced: number
      /** Keep-alive pings so far. Their cost is in the total; they are not consultations. */
      keepAlives: number
      /** 0..1 against the nearer of the two per-task limits; absent when neither is set. */
      usage?: number
      /** True once the expert has stopped being available for this task. */
      exhausted?: boolean
      /** The limits in force right now, whether from Settings or a per-chat override. */
      maxSpendUsd: number
      maxConsultations: number
      /** True when this chat is overriding the configured default. */
      overridden: boolean
      /**
       * The expert's own guess at the whole task, offered with its plan.
       *
       * A guess by a model about its own future behaviour, so the UI labels it as estimated
       * and never as a quote — the spend beside it is the number that is true.
       */
      estimate?: { consultations?: number; usd?: number }
    }
  /** Every search the model ran this session, newest first. */
  | { type: 'searchLog'; entries: SearchLogEntry[] }
  /** Schedules plus every tool that currently exists, so the picker can list them all. */
  | {
      type: 'tools'
      /**
       * Whether this host can reach Excel and Outlook, and whether the user has said yes.
       *
       * `supported` is the platform answer: on anything but Windows the toggles are shown
       * disabled with the reason, rather than offered and then failing.
       */
      office: { supported: boolean; excel: boolean; outlook: boolean; teams?: boolean }
      tools: ToolCatalogueEntry[]
      /** True when the dispatcher is on, so the view can explain why some are hidden. */
      dispatcher: boolean
    }
  | {
      type: 'schedules'
      schedules: Schedule[]
      tools: ScheduleToolInfo[]
      /** Every skill, so a schedule can name the ones it needs rather than searching. */
      skills: { name: string; description: string }[]
      runningId?: string
      /**
       * Whether the timer is ticking, and when it last did.
       *
       * Shown because the failure being diagnosed here was invisible: schedules sat in the
       * list looking armed while nothing was checking them. A last-checked time is the one
       * piece of evidence that distinguishes "not due yet" from "not running".
       */
      scheduler: SchedulerStatus
    }
  /** Result of a hand-run query. `text` is what the model would have been given. */
  /**
   * The result of a hand-run search.
   *
   * `target` is echoed back deliberately. Three panels render these now, and without it each one
   * had to guess whether the answer was meant for it — so a mail search appeared under Skills and
   * under Tools as well. A stale result under the wrong heading reads as an answer about that
   * index, which is worse than showing nothing.
   */
  | { type: 'searchProbe'; target: ProbeTarget; query: string; text: string; error?: string }
  /** Result of indexing the tool and skill documentation corpus. */
  | {
      type: 'docsIndexed'
      indexed?: number
      index?: string
      error?: string
      kind?: 'tool' | 'skill'
    }
  /**
   * What this project has chosen for itself, so the UI can show and clear it.
   *
   * Shown because a value that quietly differs here from everywhere else, with nothing saying
   * so, is worse than not being able to set one: the user is left wondering why the same product
   * behaves differently in two folders.
   */
  | { type: 'projectSettings'; workspaceOpen: boolean; overridden: string[] }
  /** Progress and outcome of copying one store into another. */
  | { type: 'storeSync'; running: boolean; copied?: number; error?: string; fromLabel?: string }
  | ProjectMessage
  | IndexRenamesMessage
  | ProjectStampMessage
  | { type: 'pythonInstall'; running: boolean; packages: string[]; error?: string; installed?: string[] }
  /** Whether tool schemas are being kept out of the prompt, and how many are hidden. */
  | {
      type: 'dispatcher'
      enabled: boolean
      hiddenTools: number
      /** Skill summaries are retrieved rather than listed. */
      skills: boolean
      /** How many skills that affects, so the panel can say what it is trading. */
      hiddenSkills: number
      docsIndex?: string
    }
  | { type: 'mcpServerSaved'; name: string }
  /**
   * What the probe found. An absent `interpreter` means nothing was found and `detail` says
   * why — the form still lets the path be typed in, so this never blocks configuring one.
   */
  | { type: 'pythonEnvProbe'; interpreter?: string; venvDir?: string; detail: string }
  /** Nothing is sent when the dialog is cancelled — a dismissed picker changes no field. */
  | { type: 'pathPicked'; purpose: string; path: string }
  /**
   * The team repository: its settings, whether it can be used (it needs the Bitbucket connection and its
   * token), why not, and how the last sync went. `saveError` is a refused save, shown on the panel.
   */
  | { type: 'deleteEverywherePlan'; plan: DeleteEverywherePlan }
  | { type: 'deleteEverywhereDone'; kind: 'skill' | 'tool'; name: string; ok: boolean; message: string }
  | { type: 'teamRepo'; settings: TeamRepoSettings; available: boolean; reason?: string; status?: TeamRepoStatus; syncing?: boolean; saveError?: string; bucketFolders?: string[]; retire?: TeamRepoRetire; savedIn?: { skills?: string | undefined; tools?: string | undefined } }
  /** How a `saveFile` went: `path` when written, `error` when not, neither when the dialog was cancelled. */
  | { type: 'fileSaved'; requestId: string; path?: string; error?: string }
  /** An export for the page to save, where the host has no Save dialog. `note` is what to say once it is saved. */
  | { type: 'exportFile'; fileName: string; content: string; note: string; only?: string[] }
  /** `save_picture` needs a PNG: the page draws this SVG (made by core, every label escaped) and answers `rasterizedSvg`. */
  | { type: 'rasterizeSvg'; requestId: string; svg: string; width: number; height: number; /** Pixels per unit: 2 (default) for charts and diagrams, 1 for a screenshot, which is already at full size. */ scale?: number }
  | { type: 'mcpSaveError'; message: string }
  /** `awaitingAnswer`: the turn ended with a question to the user (Fire Code marks the codebase as waiting). */
  | { type: 'done'; awaitingAnswer?: boolean }
  | { type: 'error'; message: string }
  /**
   * A skill or tool to edit in the panel - for hosts without an editor of their own (Fire Code, the
   * browser). Line endings are normalised to 
 here and restored on save, so CRLF files survive.
   */
  | { type: 'editorFile'; path: string; name: string; content: string; mtimeMs: number; eol: 'lf' | 'crlf' }
  /**
   * How a handoff is going, so a slow model never looks like a hung button: what it is doing, how much of
   * the note is written, and how it ended. `failed` and `cancelled` leave the current chat as it was.
   */
  /** `continuing` on `done`: the new chat's first turn has started by itself, so the panel shows it running. */
  /** A turn the host started by itself - another codebase's agent asked this chat something - shown running. */
  | { type: 'hostTurnStarted' }
  /**
   * What the chat is still getting ready, shown over the message box with how long each has taken (asked for: chats
   * took over 90 seconds to start, with nothing saying why). Empty when everything is ready.
   */
  | { type: 'startupProgress'; waiting: { label: string; since: number; full?: string }[] }
  /** The sub-agents this chat created and what each is doing, for the panel over the message box. */
  | { type: 'subAgentRuns'; runs: SubAgentRun[] }
  | { type: 'readOnlySkills'; folders: string[]; indexes: ReadOnlySkillIndexView[]; stores: { id: string; label: string; kind: string }[] }
  /** `error` with an empty list is normal on a cluster that denies listing: the name can still be typed. */
  | { type: 'readOnlySkillIndexes'; storeId: string; indexes: string[]; aliases?: string[]; error?: string }
  | { type: 'handoffProgress'; phase: 'gathering' | 'writing' | 'starting' | 'done' | 'failed' | 'cancelled'; written?: number; message?: string; continuing?: boolean }
  /** The answer to `saveEditorFile`. `conflict` means the file changed on disk after it was opened. */
  | { type: 'editorSaved'; path: string; ok: boolean; mtimeMs?: number; conflict?: boolean; message?: string }
  /** `chatModel` is set while this chat has a provider and model of its own; `activeProfileId` is always the shared one. */
  | { type: 'profiles'; profiles: ProfileSummary[]; activeProfileId: string | undefined; chatModel?: { profileId: string; model: string }; drafts?: ProfileSummary[]; agentCanFix?: boolean }
  | { type: 'profileSaved' }
  /** Settings → Providers could not save; the form stays open and shows why. */
  | { type: 'profileSaveProblem'; message: string }
  /**
   * `warning` set with an empty `models` is the normal case for a gateway that doesn't
   * publish a catalogue — the UI shows it beside a still-usable free-text field (§9).
   */
  | { type: 'models'; models: string[]; warning?: string }
  | { type: 'testConnectionResult'; ok: boolean; steps: TestConnectionStep[] }
  /** Past tasks for this workspace, newest first. */
  | { type: 'tasks'; tasks: TaskListEntry[]; activeTaskId: string | undefined }
  /** Live token accounting, posted before each request. */
  | { type: 'contextUsage'; usage: ContextUsage }
  /** History was summarised; the UI says so rather than silently losing detail. */
  /** A reply that took long to start: where the time went (agent/turnTiming.ts). Shown under the reply, not saved. */
  | { type: 'turnTiming'; text: string }
  | { type: 'compacted'; summarisedCount: number }
  /** The draft the host kept, for a page that has none of its own. */
  | { type: 'composerDraft'; text: string }
  /** The queue as the host holds it — the UI renders this rather than its own copy. */
  /**
   * What is waiting, for the composer to list.
   *
   * `images` is a count rather than the attachments: the panel only needs to say a message has
   * one, and sending the data back would be bytes across the bridge for something already on
   * screen.
   */
  | { type: 'queued'; messages: { text: string; images?: number }[] }
  /** Reactions still waiting to reach the assistant, by the panel's key. Empty once delivered. */
  | { type: 'pendingFeedback'; keys: string[] }
  /** A queued message entered the conversation; the UI shows it as an ordinary user turn. */
  | { type: 'queuedMessageConsumed'; text: string }
  /** Workspace-relative paths matching an `@` query, for composer autocomplete. */
  | { type: 'mentionCandidates'; query: string; paths: string[] }
  /** The message, or why there is none. Only a suggestion: the person edits it and commits. */
  | { type: 'commitMessageSuggestion'; text?: string; error?: string }
  /** The suggestion for `requestCompletion` `id`; empty when there is none. */
  | { type: 'completion'; id: string; text: string }
  | { type: 'decisionModel'; settings: DecisionModelSettings; profiles: { id: string; label: string }[]; label?: string; error?: string }
  | { type: 'reranker'; settings: RerankerSettings; profiles: { id: string; label: string }[]; label?: string; error?: string; saved?: boolean }
  | { type: 'rerankerTest'; result: RerankerTestResult }
  | { type: 'auditRolesReport'; text: string }
  | { type: 'profileModels'; profileId: string; models: string[]; model?: string; warning?: string }
  /**
   * The last update of the tool and skill search index on this codebase, by any window or chat. Absent `health` means
   * none has run. Shown above the message box when it failed.
   */
  | { type: 'docsIndexHealth'; health?: DocsIndexHealthInfo }
  /** Font families on this machine, sorted; `error` when they could not be read (typing a name still works). */
  | { type: 'systemFonts'; families: string[]; error?: string }
  | { type: 'completionSettings'; profileId?: string; model?: string; chatProfileId?: string; chatModel?: string; profiles: { id: string; label: string; model: string }[]; lastProblem?: string; lastOk?: { model: string; ms: number } }
  | {
      type: 'codebaseMemory'
      available: boolean
      enabled: boolean
      /** Whether the Anti Hallucinator is on - the one that adds to the memory. */
      guardOn: boolean
      entries: { id: string; text: string; from?: string; by: 'anti-hallucinator' | 'you' | 'agent'; at: number; uses: number; lastUsed?: number; scope?: 'codebase' | 'everywhere' }[]
      /** Whether this chat has a codebase (a workspace): without one, everything is kept for everywhere. */
      hasCodebase?: boolean
      /** Where learnings are searched by meaning (`learnings`), or why they are searched by words. */
      search?: { on: boolean; label?: string; problem?: string; needsEmbedder?: boolean }
      message?: string
    }
  | { type: 'decisionModelTest'; results: DecisionTestResult[] }
  /** `chatSeesImages`: the chat model reads images itself, so the vision model is not used for the chat now. */
  | { type: 'visionModel'; settings: VisionModelSettings; profiles: { id: string; label: string }[]; label?: string; chatSeesImages?: boolean; error?: string }
  | { type: 'visionModelTest'; result: VisionTestResult }
  | { type: 'speechModel'; settings: SpeechModelSettings; profiles: { id: string; label: string }[]; label?: string; error?: string }
  | { type: 'speechModelTest'; result: SpeechTestResult }
  /** How much room each OpenSearch connection has and what its indexes take, and the local Qdrant's folder size. */
  | {
      type: 'storageUsage'
      stores: {
        id: string
        label: string
        disk?: { total: number; available: number; used: number }
        nodes?: number
        indexBytes?: number
        indexCount?: number
        biggest?: { name: string; bytes: number }[]
        problems: string[]
        error?: string
      }[]
      localQdrant?: { folder: string; exists: boolean; bytes: number; files: number; partial: boolean; running: boolean; drive?: { total: number; available: number } }
      at: number
    }
  /** Fire Code's Qdrant on this machine: absent (`available: false`), or where it keeps its files and whether it runs. */
  | {
      type: 'localQdrant'
      available: boolean
      exe?: string
      running?: boolean
      url?: string
      storageDir?: string
      defaultStorageDir?: string
      runningStorageDir?: string
      lastUsed?: number
      idleMinutes?: number
      added?: boolean
      usedForMail?: boolean
      error?: string
      note?: string
    }
  /** The sub-agent setting, the providers it may name, and the models the assistant would be offered now. */
  | { type: 'subAgents'; settings: SubAgentSettingsView; profiles: { id: string; label: string }[]; choices: { id: string; label: string; hint?: string }[]; error?: string }
  /** The words for a recording, for the message box: tidied into a request when that is switched on. Never sent on its own. */
  | { type: 'transcription'; id: string; text?: string; tidied?: boolean; error?: string }
  | { type: 'chatSkillToolPicks'; value: 'off' | 'skills' | 'tools' | 'both' }
  | {
      type: 'webChat'
      /** False on a shared server: there is no personal folder to keep it in. */
      available: boolean
      /** `method`: the HTTP method; `via`: replay (Light Code sends the request) or window (typed into the chat window). */
      setup?: { pageUrl: string; backend: string; via: 'replay' | 'window'; method: string; model?: string; modelOverride?: string; /** The one selected on the page is used; `followProblem`: why it could not be told. */ follow: boolean; followProblem?: string; models: string[]; capturedModels: string[]; namesModel: boolean; /** Where the model is named, in words. */ place: string; size: { tokens: number; from: 'set' | 'learned' | 'reported' | 'table' | 'guess' }; /** The size set by the user. */ contextTokens?: number; fromPage: string[]; capturedAt: string; waitMinutes: number; uploadOrigins: string[]; uploadAsked: string[] }
      /** It drives this chat. */
      driving?: boolean
      /** Here the chat is OpenCode's (Fire Open Code), so it becomes the model OpenCode uses. */
      openCode?: boolean
      /** Every connected Chrome DevTools MCP server with what stops it being used for the web chat, and the one chosen. */
      /** `registry`: where an npx-started server downloads from (npm's own setting), shown to the user. */
      chrome: { servers: { name: string; problems: string[]; fixable?: boolean; mode?: 'own' | 'started' | 'address'; registry?: string }[]; chosen?: string }
      /** Why the web chat's address is not inside the network; empty when it is. */
      hostProblem?: string
      message?: string
    }
  /**
   * The web chat's answer as it is being written, for the call running in this chat: all of it each time.
   * `queued`: another chat's question is being answered first.
   */
  | { type: 'webChatProgress'; question: string; phase: 'queued' | 'attaching' | 'thinking' | 'answering'; text?: string; thoughts?: string; elapsedMs: number }
  | {
      type: 'webChatTest'
      /** Absent while running; one entry per way, in order: direct, then chat window. */
      results?: WebChatTestResult[]
      running?: WebChatTestResult['way']
    }
  | {
      type: 'webChatCapture'
      phase: 'waiting' | 'found' | 'failed'
      phrase?: string
      candidates?: { backend: string; method: string; model?: string; answerPreview: string; fromPage: string[]; window: boolean }[]
      refused?: string[]
      message?: string
    }
  /**
   * Where the decision model sent this message in Agent team mode, shown above the message box with a way to undo it.
   * Absent `role` clears it.
   */
  | { type: 'decisionRoute'; role?: string; name?: string; probability?: number; note?: string }
  | { type: 'hubGitResult'; op: 'status' | 'commit' | 'pull'; ok: boolean; text: string; counts?: HubGitCounts }
  /**
   * Files to add to the message being written, as `@` mentions - from the picker, or from the
   * editor's "Add to Light Code chat" menu. Workspace-relative where possible.
   */
  | { type: 'addContextFiles'; paths: string[] }
  /**
   * Text put in the message box for the user to send - Fire Code's "Start a chat" from a monitoring alert,
   * which opens a chat named after the alert with what is known about it. Never sent by itself.
   */
  | { type: 'prefillComposer'; text: string }
  /** The host's reading of a staged file: its text for the message, and where it was saved. */
  | { type: 'attachmentStaged'; id: string; name: string; path?: string; text?: string; error?: string }
  /** Whether the active model accepts images, from the capability table (§9). */
  /**
   * `supportsVision`: whether attaching images is offered (the model reads them, or a vision model does).
   * `modelSeesImages`: whether the model itself does; `imagesSetHere`: the user set that for this model (the Images box).
   */
  | {
      type: 'capabilities'
      supportsVision: boolean
      supportsTools: boolean
      contextWindow: number
      windowFrom?: ContextUsage['windowFrom']
      modelSeesImages?: boolean
      imagesSetHere?: boolean
      /** The Thinking slider: how this model's thinking can be adjusted ('none' hides it), and the level set now. */
      thinkingControl?: 'levels' | 'onoff' | 'none'
      /** The slider's steps for this model, weakest first; empty or absent hides it. */
      thinkingSteps?: ('off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max')[]
      thinkingLevel?: 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
      /** The microphone button: a speech model is set, and this host's page may use a microphone (not VS Code's panel). */
      speechReady?: boolean
    }
  /** Configured OpenSearch connections, and which one is live for this session. */
  | {
      type: 'search'
      connections: SearchConnectionSummary[]
      /** Undefined means search is off — the tools are not offered at all. */
      activeConnectionId: string | undefined
    }
  /** `warning` with an empty list is normal: `_cat/indices` is often denied (§9). */
  | {
      type: 'searchIndexes'
      indexes: { name: string; docsCount?: number; storeSize?: string }[]
      warning?: string
    }
  | { type: 'searchTestResult'; ok: boolean; detail: string }
  /** The save reached disk. The form stays open until this arrives, so a failure keeps the typed values. */
  | { type: 'searchConnectionSaved'; id: string }
  | { type: 'network'; settings: NetworkSettingsSummary }
  | {
      type: 'usage'
      settings: {
        /** Whether this machine is collecting now. */
        collecting: boolean
        /** Switched off here with `usage.enabled: false`. */
        stopped: boolean
        /** The store chosen by hand; absent when automatic. */
        store?: UsageStoreConfig
        /** The store in use and why - automatic or chosen. Absent when nothing suitable is configured. */
        effective?: { store: UsageStoreConfig; automatic: boolean; reason: string }
        userInfoTool?: string
        /** Tools that look like they answer "who is this user". */
        userInfoCandidates: string[]
        /** Skills that describe how to look a user up - used when no tool exists. */
        userInfoSkills: string[]
        /** The company directory, the primary source of names: reachable, how many people it has named, and how. */
        directory: { available: boolean; reason?: string; people: number; via?: string }
        /** This user's details as last recorded, if any. */
        profile?: UsageProfile
        /** The one-time import of existing conversations, once it has run. */
        backfill?: { tasks: number; events: number; via: 'rust' | 'node'; at: number }
      }
      /** The stores this machine could use, from what is already configured. */
      options: {
        s3: { id: string; label: string; bucket: string; readOnly?: boolean }[]
        vectorStores: { id: string; label: string; kind: VectorStoreKind }[]
      }
      /** Where the numbers came from, in words. */
      storeLabel?: string
      /** Why the store could not be used or written; the dashboard is drawn from what could be read. */
      storeProblem?: string
      dashboard?: UsageDashboard
      /** A refused save, said on the panel rather than in the chat. */
      saveError?: string
      saved?: boolean
    }
  /** The answer to `checkTeamTools`: what came down, in words. */
  | { type: 'teamToolsChecked'; ok: boolean; message: string }
  | {
      type: 'python'
      /** Resolved reality: which interpreter is in use, which tools loaded, what was refused. */
      status: PythonStatus
      /**
       * What is actually saved in config, as opposed to what was resolved from it.
       *
       * Sent because the tab had no other source for its own fields and rendered them empty on
       * every mount — so a saved setting looked lost, and re-saving from empty fields would
       * have quietly cleared it. `status` cannot serve here: it reports the interpreter that
       * *won*, which is usually not the one that was typed, and is a placeholder rather than a
       * value.
       */
      settings: PythonSettings
    }
  /**
   * The S3 buckets this install can reach, and where mirrored folders land.
   *
   * **No secret ever appears here** (invariant 7): `hasSecret` says whether one is stored, which
   * is what the form needs to render "Set — replace?" without the value crossing the bridge.
   */
  | {
      type: 's3'
      connections: {
        id: string
        label: string
        bucket: string
        region: string
        accessKeyId: string
        hasSecret: boolean
        endpoint?: string
        pathStyle?: boolean
        prefix?: string
        readOnly?: boolean
      }[]
      /** Connections that could not be used, and why. */
      problems: { label: string; problem: string }[]
      /**
       * Bucket folders skills are read from, in order.
       *
       * A list, mapping onto the split the local folders already have: any number of sources, and
       * one of them (`publish`) also receiving new skills.
       */
      skills: {
        connectionId: string
        prefix?: string | undefined
        enabled?: boolean | undefined
        publish?: boolean | undefined
      }[]
      /** The same for Python tools. Nothing publishes there — a tool is written locally. */
      tools: {
        connectionId: string
        prefix?: string | undefined
        enabled?: boolean | undefined
        publish?: boolean | undefined
      }[]
      /** The local folders, stated so nobody has to guess where a mirror went. */
      skillsFolders: string[]
      toolsFolders: string[]
      /** The last sync, as one line each. */
      lastSkillsSync?: string
      lastToolsSync?: string
    }
  | {
      type: 'localImage'
      src: string
      skill?: string
      dataUri?: string
      problem?: string
    }
  /** Pictures for the chat. `callId`: the show_image call they replace, drawn as pictures rather than a tool block. */
  | { type: 'image'; images: ShownImage[]; from?: string; callId?: string; expertInformed?: boolean; informedBy?: string }
  /** What the agent learned with `learn`, drawn in place of the tool block with Undo. */
  | { type: 'learned'; learning: LearnedEntry; callId: string }
  /** A learning was taken back (Undo here, or another way): the chat's line shows it. */
  | { type: 'learningUndone'; id: string; scope: 'codebase' | 'everywhere' }
  | { type: 'skillBody'; skill: string; body?: string; problem?: string }
  | { type: 'skillImagesAdded'; skill: string; added?: string[]; problem?: string }
  | {
      type: 'skillImage'
      skill: string
      image: string
      /** A `data:` URI, or undefined when it could not be read. */
      dataUri?: string
      problem?: string
    }
  | {
      type: 'skills'
      /**
       * `sourceDir` says which configured folder it came from — only the first is writable.
       * `always` marks a standing instruction: included in every session, in full, so the tab
       * can say so. A cost paid on every request should never be invisible.
       */
      skills: {
        name: string
        description: string
        filePath: string
        /** File names of the pictures kept with it, so the tab can offer them without fetching. */
        images?: string[]
        /**
         * Reference files kept with it — a template to fill in, a config to start from.
         *
         * Names only, and unlike the pictures there is no way to fetch the bytes: nothing in the
         * tab would show a workbook, and a preview is not what these are for. The tab lists them
         * so somebody can see what a skill carries, and opens the folder to touch them.
         */
        files?: string[]
        sourceDir?: string
        always?: boolean
        /** From the frontmatter: who wrote it, which project, which revision, and when. */
        author?: string
        project?: string
        version?: number
        updated?: string
        /**
         * Set when this skill came from a bucket mirror.
         *
         * Present so the tab can offer to delete it *there*, which is the only place it can be
         * deleted from — a mirror is a read-only extra on disk, so removing the local copy would
         * only have it reappear on the next sync. `canDelete` is false for a read-only connection,
         * with `reason` saying so rather than the button silently doing nothing.
         */
        bucket?: { label: string; canDelete: boolean; reason?: string }
        /** Placeholders found in its text (`{{name}}`, `<NAME>`), offered for defaults. */
        placeholders?: string[]
        /** Kept in the user's personal folder: "only me", never shared. */
        personal?: boolean
        /** Fire Open Code: one of the user's own OpenCode skills, read where it is and never changed. */
        openCode?: boolean
      }[]
      /** Fire Open Code: the user's OpenCode skill folders found, read-only, for "Copy into Light Code". */
      openCodeSkillDirs?: string[]
      /** Files that could not be offered, and why. Shown, not just logged. */
      issues: { filePath: string; detail: string }[]
      /** Skills this user keeps out of the team pool, by name (`teamSkills.keepPrivate`). */
      keepPrivate?: string[]
      /** This user's answers to skills' placeholders, by skill then placeholder (`skillDefaults`). */
      skillDefaults?: Record<string, Record<string, string>>
      /** Where skills are written. Undefined when no folder is open, so the tab can say why. */
      skillsDir?: string
      /** Additional read-only folders, in precedence order after `skillsDir`. */
      extraDirs: string[]
    }
  /** Kept apart from `models` so the provider form and this tab cannot overwrite each other. */
  | { type: 'embedderModels'; models: string[]; warning?: string }
  /**
   * The export chooser's contents, or an opened import file's.
   *
   * One message for both directions because it is the same question — what is in this config —
   * asked of two different configs. A second message shaped identically is the drift the handover
   * notes keep returning to.
   */
  | {
      type: 'shareSections'
      /** `export` describes this machine; `import` describes the file at `path`. */
      direction: 'export' | 'import'
      sections: {
        id: string
        label: string
        description: string
        present: boolean
        detail: string
        machineSpecific?: boolean
        offByDefault?: boolean
        /** Names of credentials the importing machine will have to supply. Never values. */
        secretRefs: string[]
        /** An import's model seat: the provider carried, the model, and the importer's own providers that can hold it. */
        seat?: {
          carried?: { id: string; label: string; baseUrl: string } | undefined
          model?: string | undefined
          mine: { id: string; label: string; baseUrl: string; model: string }[]
        }
      }[]
      /** Which to start ticked. */
      selected: string[]
      /** The file a preview opened, passed back with the import so it is not chosen twice. */
      path?: string
      /** Set when the chosen file could not be read or did not validate. */
      error?: string
      /** Asked for by a panel for its own sections only: that panel shows it, the Providers tab does not. */
      only?: string[]
    }
  /**
   * What a bucket skill delete would remove, for the confirmation.
   *
   * The keys are handed back with the confirmation so what runs is what was on screen. A
   * colleague adding a file in between means that file survives — the safe direction.
   */
  | {
      type: 'bucketSkillDeletePlan'
      name: string
      sourceDir: string
      /** The connection's own label, so the confirmation names where this is going to happen. */
      label: string
      keys: string[]
      error?: string
    }
  /**
   * One Python tool's source, for the pending-approval card in the chat.
   *
   * Fetched on demand rather than shipped with the status: most tools are already approved, and
   * sending every file every time the status changes would put the whole tools folder on the wire
   * for a card that is usually empty.
   */
  | { type: 'pythonToolSource'; name: string; source?: string; problem?: string }
  /**
   * Why an approval did not take, per tool.
   *
   * A tool that parses but fails to load - a missing dependency, an import that raises - is
   * reported `unapproved` and **can never be approved**, because pinning a tool that does not
   * load would have the registry certifying broken code. Correct, and until now invisible: the
   * row looked exactly like every other one, the reason went into a toast that scrolled past,
   * and the only thing left to do was press Approve again. Reported here so the row can say it.
   */
  | { type: 'pythonApprovalProblems'; problems: Record<string, string> }
  /**
   * One tool of an approval has been dealt with. Approving loads each tool into the worker, which
   * takes seconds apiece, and the panel used to say nothing until the last one finished — reported
   * as "I thought it was not working". So each row answers as its own tool is done.
   */
  | { type: 'pythonApprovalProgress'; name: string; approved: boolean }
  | { type: 'embedderSaved' }
  | { type: 'indexProgress'; progress: IndexProgress }
  /** Exactly one of `result` or `error`. Both absent would leave the UI spinning. */
  | { type: 'indexResult'; result?: IndexResult; error?: string }
  /** `attributed` is how many existing chunks gained an owner; 0 is a real answer, not a failure. */
  | {
      type: 'teamAliasAttached'
      alias?: string
      index?: string
      attributed?: number
      error?: string
    }
  | {
      type: 'teamSkillsPublished'
      count?: number
      collection?: string
      /** How many were removed, when this reports a clear rather than a publish. */
      cleared?: number
      /** On a publish: how many earlier copies of skills now kept private were taken back. */
      withdrawn?: number
      /** On a publish: how many were already in the pool exactly as they are here, so not sent again. */
      unchanged?: number
      /** On a publish: every skill was sent because the embedding model changed since the last send. */
      modelChanged?: boolean
      /** On a publish: each skill sent, and why. */
      sent?: { name: string; reason: TeamSkillSendReason }[]
      /** On a publish: the pool could not be read back fully, and what was done instead. */
      poolNote?: string
      error?: string
    }
  /**
   * One row per currently loaded skill — the same set `publishTeamSkills` sends, so a skill this
   * machine actually published is never structurally invisible to its own status check.
   */
  /** Never carries the token — only whether one is stored (invariant 7). */
  | { type: 'atlassian'; products: Record<AtlassianProductId, AtlassianProductStatus> }
  | { type: 'atlassianSaved'; product: AtlassianProductId }
  /**
   * Test connection's answer. `diagnostics` is every request it made and what came back - address,
   * status, headers, the start of the body - with credentials masked (`platform/httpTrace.ts`).
   */
  | { type: 'atlassianTest'; product: AtlassianProductId; ok: boolean; detail: string; diagnostics?: string }
  | {
      type: 'teamSkillsIndexStatus'
      /**
       * `indexed` — the team copy matches the file now. `stale` — sent, but the file has changed
       * since, so colleagues are reading an older version. `missing` — never sent.
       */
      entries?: { name: string; state: TeamSkillState }[]
      error?: string
    }
  | {
      type: 'datasetStatus'
      datasets: (DatasetConfig & {
        records: number
        sizeBytes: number
        oldest?: number
        newest?: number
        lastSyncedAt?: number
        busy?: boolean
        lastResult?: string
        /**
         * True when `lastResult` is a failure.
         *
         * Carried rather than guessed from the text: a sync that could not reach its source and a
         * sync that found nothing both end with a sentence, and shown alike the broken one reads
         * as the working one — which is how a dataset silently stops updating.
         */
        lastFailed?: boolean
        /** When that attempt was, which for a failure is the only timestamp that moves. */
        lastAttemptAt?: number
        storeLabel: string
      })[]
      /** False when there is no embedding model, so the tab can say search is on words only. */
      semantic: boolean
      /** Everything that could serve as a collector: Python tools and MCP tools. */
      tools: { name: string; description: string; kind: 'python' | 'mcp' }[]
      /** Every configured vector store, so a dataset can be pointed at one of them. */
      stores: { id: string; label: string }[]
      /**
       * What a dataset that names no store of its own will use, already resolved.
       *
       * Sent rather than left to the panel to work out: the fallback is `retrieval.stores.data`
       * and then the active connection, and a second implementation of that chain in the UI is
       * exactly the drift this project keeps paying for.
       */
      defaultStoreLabel: string
      /** The contract a collector must satisfy, so the tab can show it and the model can be told. */
      guidance: string
    }
  | {
      type: 'outlookFolders'
      folders?: { name: string; path: string; depth: number; unread?: number | null }[]
      /** When the mailbox was last walked, so the tab can say how fresh this is. */
      scannedAt?: number
      /** True when served from disk rather than freshly scanned. */
      cached?: boolean
      /** True when Outlook answered too slowly to list every folder: the top levels are here, Refresh tries again. */
      incomplete?: boolean
      error?: string
    }
  /**
   * What a long-running index is doing, and whether it can be stopped.
   *
   * Shared by every kind so one component renders them all. Without `total` the bar is
   * indeterminate, which is honest for a walk that has not finished counting.
   */
  | {
      type: 'indexingProgress'
      kind: IndexingKind
      phase: string
      done?: number
      total?: number
      detail?: string
      running: boolean
    }
  | {
      type: 'mailFolderValidated'
      /** What the user typed, so a late reply cannot be shown against a different entry. */
      requested: string
      ok: boolean
      /** The path as Outlook spells it. Stored in place of what was typed. */
      canonical?: string
      /** How it was found - exact, default mailbox, or matched elsewhere. */
      how?: string
      items?: number
      error?: string
      /** Near misses, because being told only that it does not exist invites another guess. */
      suggestions?: string[]
    }
  /**
   * State of mail indexing.
   *
   * `sizeBytes` is here because the user asked to be able to see it growing before deciding to
   * prune — a retention control with no indication of what it would reclaim is a guess.
   */
  | {
      type: 'mailStatus'
      enabled: boolean
      available: boolean
      folders: string[]
      includeSubfolders?: boolean
      syncMinutes: number
      retentionMonths: number
      indexed: number
      oldest?: number
      newest?: number
      sizeBytes: number
      semantic: boolean
      /** Which store mail goes to, and what is on offer, so the tab can render a picker. */
      storeId?: string
      stores: { id: string; label: string }[]
      busy?: boolean
      lastResult?: string
      error?: string
    }
  /** Embedder settings plus what the index currently holds, for Settings → Search. */
  | {
      type: 'embedder'
      profileId?: string
      model?: string
      dimensions?: number
      /** Undefined when no folder is open, so the UI can say why indexing is unavailable. */
      indexName?: string
      /** False means it was derived from the workspace path rather than chosen. */
      indexNameIsCustom?: boolean
      /** The configured prefix, absent when the default is in use. */
      indexPrefix?: string
      /**
       * The collections skills and tool documentation actually resolve to.
       *
       * Resolved, not configured — unlike `indexPrefix` above, which round-trips what was typed.
       * These are read-only in the UI: somebody needs to be able to match what Light Code writes
       * against what is in the cluster, which is the whole point of the derived name being
       * readable, and until now they were computed everywhere and shown nowhere.
       */
      skillsIndexName?: string
      docsIndexName?: string
      /** What the prefix falls back to, so the field can show it as a placeholder. */
      defaultIndexPrefix: string
      /** Shared name across the team's indexes, absent when team scope is not set up. */
      indexAlias?: string
      /** The same for skills, which is a separate decision from sharing code. */
      skillsAlias?: string
      /**
       * The further names, beyond the two above.
       *
       * Both spellings travel, because the panel shows one merged list and cannot merge what it
       * was not sent. `rag/aliases.ts` owns how they fit together — nothing else should combine
       * them, or the panel and the search will disagree about which circle is the default.
       */
      indexAliases?: string[]
      skillsAliases?: string[]
      indexedFiles: number
    }
  /** State of the Claude CLI expert: whether it is on, and whether it can actually run. */
  /**
   * The plan for the open chat, as the composer shows it.
   *
   * Sent on open and after every change, so the strip under the composer and the editor cannot
   * disagree about what the assistant has actually been told.
   */
  | { type: 'plan'; plan: string }
  /**
   * The plan's steps with their progress, which is what the progress panel renders.
   *
   * The **resolved views** travel rather than the raw progress record, so the panel never parses
   * a plan itself. Two readings of one plan -- the one the assistant is given and the one the
   * user watches -- is exactly the drift this codebase pays for most often, and the numbering is
   * a contract between them: 'plan_progress' takes these numbers.
   */
  | { type: 'planProgress'; checkpoints: CheckpointView[] }
  | {
      type: 'agents'
      /** Every role, in a fixed order, whether or not anybody is assigned to it. */
      roles: AgentRoleState[]
      /** What can be assigned. */
      profiles: { id: string; label: string }[]
      /** Whether the Claude CLI was found, so it can be offered as an assignment. */
      cliAvailable: boolean
      /** False when the user switched the Claude command line off. */
      claudeAllowed: boolean
      /** The web chat's name, once it is set up, so it can be given a seat. */
      webChat?: string
      /** Why it was not, when it was not — the same sentence the Expert tab used to show. */
      cliReason?: string
      /**
       * Whether to show anything about cost.
       *
       * Resolved by the host rather than read from config by the panel, because the *default*
       * depends on whether anything meters — which the panel cannot know. A cap over an
       * unmetered gateway would look like protection without being any.
       */
      budgetMatters: boolean
      /**
       * Whether any seat is held by the Claude command line.
       *
       * Separate from `budgetMatters`, which is a *choice* about whether to manage cost. This is
       * the fact underneath it: nothing here meters a gateway, so with no Claude seat there is no
       * spend to cap, and a cap over something nobody counts looks like protection without being
       * any. The whole budget section is hidden on this rather than rendered at zero.
       */
      claudeSeated: boolean
      /** The Agent team instruction as it will be used, and the default to reset to. */
      teamGuidance: string
      defaultTeamGuidance: string
      /** True when the guidance is the default, so the panel can offer Reset honestly. */
      teamGuidanceIsDefault: boolean
      /** A colour per role, filled in with the defaults for any not chosen. */
      colors: Record<string, string>
    }
  | {
      type: 'expert'
      /**
       * Which kind of expert this host has.
       *
       * `cli` is the Claude command line, with everything that follows from being charged per
       * call: a budget, a measured price, a savings figure, a resumable session. `profile` is a
       * configured provider profile, which has none of those and must not render controls for
       * them — a budget box over something nothing meters is a promise the product cannot keep.
       *
       * Absent means `cli`, so the extension is unaffected.
       */
      mode?: 'cli' | 'profile'
      /** In `profile` mode: which profile answers, and what there is to choose from. */
      profileId?: string
      profiles?: { id: string; label: string }[]
      enabled: boolean
      available: boolean
      path: string
      version?: string
      /** Why it cannot run, phrased for a human. */
      reason?: string
      model?: string
      /** Per-task ceilings. 0 means no limit. */
      maxSpendUsd: number
      maxConsultations: number
      /**
       * Whether this plan reports a per-consultation cost, once a consultation has said so.
       *
       * Undefined until then. A spend cap cannot bind on a plan that reports no cost, and a cap
       * that silently never fires is worse than no cap because it is believed.
       */
      reportsCost?: boolean
      /** What a consultation costs here, once measured. */
      pricing?: ExpertPricing
      /** Set while the measurement is running, so the button can say what it is doing. */
      measuringStep?: string
      /** Whether the cache is refreshed while a task is open. */
      keepAlive: boolean
      /** The expert's judgement of the model now active, when one has been made. */
      assessment?: JuniorAssessment
      /** Every model assessed, newest first, so several can be compared. */
      assessments?: JuniorAssessment[]
      /** Which seats the probes speak to, and what to look for in the answers. */
      seatFits?: { role: string; name: string; probes: string[]; lookFor: string }[]
      /** What the expert seat needs, which no short probe measures. */
      expertGuidance?: string
      /** Who grades the answers - the Claude CLI, or the profile in the expert seat. */
      assessor?: { label: string; available: boolean }
      /** True while probes are running, so the tab can show progress rather than nothing. */
      assessing?: boolean
      /** How far through the probes, for the same reason. */
      assessmentStep?: string
      /**
       * What Junior mode has cost and avoided, over three windows.
       *
       * Absent only if the log could not be read. `avoidedUsd` inside it may be undefined,
       * which means unmeasured — the panel must say so rather than showing zero.
       */
      savings?: ExpertSavings
    }
  /**
   * Replaces the whole transcript — sent when a task is reopened, and on panel load to
   * restore the task that was in progress. `entries` is empty for a new task.
   */
  | { type: 'taskRestored'; taskId: string | undefined; entries: TranscriptEntry[] }
  /** Open the Strategy window over the chat (the agentic workspace's "create a new strategy"; hosts without an editor tab). */
  | { type: 'showStrategyEditor' }

/** What this project is called, and what that name currently decides. */
/** The Strategy window: saved strategies, the one in use here, and the roles a step can be. */
export interface StrategiesMessage {
  type: 'strategies'
  library: Strategy[]
  active?: Strategy
  progress: StrategyProgress
  /** The step being carried out: the role consulted now (`running`), or the one that answered last. */
  current?: { role: string; running: boolean }
  /** Every role being consulted now - several at once in a parallel box. */
  runningRoles: string[]
  /** What passed between the specialists, oldest first: the user's view of what was agreed and why a loop went back. */
  exchanges: StrategyExchange[]
  /** Why the strategy in use cannot run as drawn - an unassigned role, a dangling connector. */
  problems: string[]
  roles: { id: string; name: string; summary: string; assigned: boolean; label?: string; ownProcess?: boolean }[]
  /** The specialists' processes in this chat. */
  processes: { role: string; generation: number; handoffs: number; tokens?: number; window: number; pid?: number }[]
  /** A decision model is set up (Settings → Agents): the window offers decision steps. */
  decisionModel?: boolean
  /** What this chat has the decision model pick: Fire Code carries it into a new tab with the strategy. */
  skillToolPicks?: 'skills' | 'tools' | 'both'
}

/** Settings → Project's Team admins panel and the Team reviews tab. */
export interface TeamMessage {
  type: 'team'
  /** This user's Windows user id, as everything here compares it. */
  me: string
  hasWorkspace: boolean
  available: boolean
  problem?: string
  index?: string
  admins?: { ids: string[]; by: string; at: number }
  canEditAdmins: boolean
  isAdmin: boolean
  /** Every review for an admin; otherwise those this user owns or sent. Pending first. */
  reviews: TeamReviewView[]
  /** The Team reviews tab: for admins, and for an owner with something to decide. */
  showTab: boolean
}

export interface TeamReviewView {
  id: string
  kind: 'skill' | 'tool'
  name: string
  /** Empty when nobody owns it: then only an admin decides. */
  owner: string
  by: string
  at: number
  status: 'pending' | 'approved' | 'rejected'
  content: string
  existingContent: string
  canDecide: boolean
  decidedBy?: string
  decidedAt?: number
  reason?: string
}

/** Settings → Project's Auditor and Anti Hallucinator panels. */
export interface ObserversMessage {
  type: 'observers'
  hasWorkspace: boolean
  /** As stored for this project. */
  config: ObserversConfig
  state: ObserverPanelState
  /** Profiles a model can be chosen from; `usable` false for one the observer process cannot call (Copilot). */
  profiles: { id: string; label: string; model: string; usable: boolean }[]
  /** Whether the Rust helper here has `watch`. Without it recording works and reviewing does not. */
  helper: boolean
  /** Whether any OpenSearch connection is configured. */
  opensearch: boolean
  /** The OpenSearch connections the record may go to, for the panel's picker. */
  stores?: { id: string; label: string }[]
  /** The connection and index (or alias) it goes to when none is chosen: the active OpenSearch one, light-code-audit-<user>. */
  defaultStoreId?: string
  defaultIndex?: string
}

export interface ProjectMessage {
  type: 'project'
  /** False when no folder is open: a project name has nothing to belong to. */
  hasWorkspace: boolean
  /** What the user typed, if anything. */
  configured?: string
  /** The folder's name, used when nothing is configured. */
  folder?: string
  /** Who new skills and tools are attributed to. */
  author?: string
  /** The codebase index as named now, when a search connection is set up. */
  indexName?: string
  /** `identity.owner` as typed; absent means the login name is used. */
  ownerConfigured?: string
  /** The operating system's user name, which is the author when nothing is typed. */
  loginName?: string
  indexPrefix?: string
  defaultIndexPrefix?: string
  /** Whether `indexName` was typed rather than derived. */
  indexNameIsCustom?: boolean
  skillsIndexName?: string
  docsIndexName?: string
  /** Team names for codebase indexes, most specific first. */
  codeAliases?: string[]
  /** The active store's kind: team names are OpenSearch-only. */
  storeKind?: string
  /** What skill and tool searches return by default here. */
  searchScope?: 'project' | 'author' | 'all'
}

export interface IndexRenamesMessage {
  type: 'indexRenames'
  running: boolean
  /** What would be (or is being) copied: old name → new name. */
  plans: { kind: 'codebase' | 'docs' | 'skills'; from: string; to: string }[]
  /** The search connection's label. */
  store?: string
  /** The index being written now, and how many documents so far. */
  current?: string
  copied?: number
  /** Finished copies, with the old names left in the cluster. */
  done?: { kind: string; from: string; to: string; copied: number }[]
  note?: string
  error?: string
}

/**
 * One file the labelling job found missing a label.
 *
 * Author and project are **never guessed**: files are mixed — a colleague's copied in, another
 * team's synced from the bucket — and whoever runs the job is not evidence of who wrote any of
 * them. Version and time are facts and are filled on their own; author and project only as the
 * user decides, row by row, with evidence offered where there is some.
 */
export interface ProjectStampEntry {
  kind: 'skill' | 'tool'
  name: string
  filePath: string
  /**
   * `bucket`: the local copy of a shared bucket folder, holding other people's files. Nothing there
   * is touched — not even the version — unless the row is ticked, because every change is uploaded.
   */
  location: 'project' | 'bucket'
  /** What the file already says. Never replaced. */
  current: { author?: string; project?: string }
  /** Filled without asking, outside the bucket: the next version number is 1, the time is the file's own. */
  automatic: { version?: number; updated?: string }
  /** Whether author and project can be added at all — false when the file already has both. */
  needsLabels: boolean
  /** Evidence for author and project, to confirm with a tick. Absent when there is none. */
  suggestion?: { author?: string; project?: string; source: string }
  /** For a tool: its approval is carried over, because only label lines change. */
  approved?: boolean
}

export interface ProjectStampMessage {
  type: 'projectStamp'
  running: boolean
  entries: ProjectStampEntry[]
  /** Files that could not be labelled because they live in a folder that is not ours to edit. */
  readOnly?: number
  done?: { written: number; uploaded: number; failed: string[] }
  note?: string
  error?: string
}

/**
 * The schedule timer as the Schedules tab shows it. `elsewhere` is a host started with
 * `runsSchedules: false` - a Fire Code chat after the first - whose schedules are run by
 * another process: not running here is correct there, and saying "nothing will fire" sent
 * somebody to press Restart, which started a second timer the flag exists to prevent.
 */
export interface SchedulerStatus {
  running: boolean
  lastTickAt?: number
  elsewhere?: boolean
}

/**
 * One sub-agent of this chat, as the panel over the message box shows it (asked for: "show in the chat ... how sub
 * agents are created and used"). From what ran - the job it was given, its model, each tool it used - never from what
 * the assistant said it would do.
 */
export interface SubAgentRun {
  /** Unique per run of a sub-agent; the same name run again is a new entry. */
  id: string
  name: string
  /** The model it runs on, as the Agents tab names it. */
  model: string
  job: string
  canWrite: boolean
  status: 'running' | 'done' | 'failed'
  startedAt: number
  endedAt?: number
  /** Tool calls so far, and the latest. */
  steps: number
  lastTool?: string
  inputTokens: number
  outputTokens: number
  /** The start of its report, or why it failed. */
  report?: string
}

/** A read-only skills index and how its last read went (Settings → Skills → Read-only skills). */
export interface ReadOnlySkillIndexView {
  storeId: string
  index: string
  skills?: number
  at?: number
  error?: string
  duplicates?: string[]
  syncing?: boolean
}
