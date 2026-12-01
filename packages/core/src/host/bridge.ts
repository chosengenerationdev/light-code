import { createHash, createPrivateKey, randomBytes, randomUUID } from 'node:crypto'
import { ApigeeMtlsAuthStrategy } from '../providers/auth/apigeeMtls.js'
import { AUTOSYS_BASIC_VALUE_REF, AUTOSYS_CLIENT_SECRET_REF, AUTOSYS_PASSPHRASE_REF, gatewayFromSettings, gatewayView, withBasicCredentials, withHeader } from '../atlassian/autosysGateway.js'
import type { WebChatTestResult, AddonView, AutosysGatewaySecret, AutosysGatewaySettings, DeleteEverywherePlan, TeamRepoRetire, TeamRepoSettings, TeamRepoStatus, TeamSkillState } from '../agent/protocol.js'
import type { HttpClient, TlsOptions } from '../platform/http.js'
import { watch as watchPath, type FSWatcher } from 'node:fs'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { listSkillImages, skillImageDataUri, SKILL_IMAGE_DIR } from '../skills/images.js'
import { listSkillFiles } from '../skills/files.js'
import { createHubRuntime, hubGuidance, withoutMissingImports } from '../jupyter/runtime.js'
import { FileMachineApprovals } from '../python/machineApprovals.js'
import { redact } from '../logging/redact.js'
import { cleanSuggestion, TYPE_AHEAD_MIN_CHARS, typeAheadMessages } from '../agent/typeAhead.js'
import { shortenPaths } from './startupPaths.js'
import { readWebChatSetup, webChatSetupFile, writeWebChatSetup, type WebChatSetup } from '../webchat/setup.js'
import { chromeMode, chromeServerProblems, fixChromeServer, webChatAddressProblem, withChromeMode } from '../webchat/guard.js'
import { replyShape } from '../webchat/answer.js'
import { askThroughWindow, askWebChat, isChromeDevToolsServer, runScript, selectWebChatPage, type ChromeAccess } from '../webchat/chrome.js'
import { candidatesFrom, capturePhrase, type CaptureCandidate, type CapturedRequest } from '../webchat/capture.js'
import { readCaptureScript, typePhraseScript, watchScript } from '../webchat/inpage.js'
import { createAskWebChatTool } from '../webchat/tool.js'
import { checkImageAnswer, createLookAtImageTool, imageExtension, pathsForSpecialistsNote, saveImages, savedImagesNote, testVisionModel, worthChecking, type VisionAnswer, type VisionModel } from '../vision/vision.js'
import { seatLabel, seatProfile as withSeatModel, withCapability, withProfileModel, withThinkingLevel } from '../providers/seat.js'
import { thinkingControlFor } from '../providers/thinkingControl.js'
import { DEFAULT_CANDIDATES, DEFAULT_MIN_SCORE, rerank, rerankEndpointProblem, reorder, type Reranking, type RerankerModel } from '../rerank/rerank.js'
import { decide, decisionEndpointProblem, DEFAULT_LOOP_THRESHOLD, DEFAULT_ROUTE_THRESHOLD, loopVerdict, type Decision, type DecisionModel, type DecisionQuestion } from '../decision/decide.js'
import { describeRoute, routedRole, routeQuestion } from '../decision/route.js'
import { DEFAULT_FIRST_PASS_THRESHOLD, describeStep, FIRST_PASS_QUESTION } from '../decision/firstPass.js'
import { DEFAULT_HANDOVER_THRESHOLD, describeSuggestions, handoverQuestion, isSkillToolPicks, newWorkQuestion, picked, roleSuggestion, skillQuestion, toolQuestion, triageQuestion, withRecentChat, type SkillToolPicks } from '../decision/more.js'
import type { ObservedEvent } from '../observers/events.js'
import type { DecisionModelSettings, DecisionTestResult, RerankerSettings } from '../agent/protocol.js'
import { compactHistory, isContextOverflow, isSummaryMessage } from '../context/compact.js'
import { repairUnansweredToolCalls } from '../agent/repairHistory.js'
import { RESUME_PROMPT, resumeDecision } from '../agent/resume.js'
import {
  addonServerEntry,
  addonState,
  defaultAddonFolders,
  discoverAddons,
  missingAddons,
  runnableServers,
  type Addon,
  type AddonProblem,
} from '../addons/discover.js'
import { addonDownloadsDir, deliveryFor, possibleSecretRefs } from '../addons/delivery.js'
import { addonSecretRef, cleanAddonValues, recordUpdateFrom, type AddonStoredSettings } from '../addons/page.js'
import {
  codebaseInstructionsPath,
  readCodebaseInstructions,
  renderCodebaseInstructions,
} from '../agent/codebaseInstructions.js'
import { addMemory, deleteMemory, editMemory, MEMORY_SHOWN_CHARS, MEMORY_SHOWN_MAX, memoryPath, noteMemoryUsed, readMemory, renderMemoryForAgent, renderMemoryForGuard, selectMemory, type MemoryEntry } from '../memory/store.js'
import { readToolCredential } from '../python/toolCredentials.js'
import type { CredentialSummary } from '../secrets/credentials.js'
import { cleanSkillDefaults, findPlaceholders, renderSkillDefaults, skillDefaultsReadNote } from '../skills/defaults.js'
import { createHubTools, describePull, type OtherHub } from '../jupyter/tools.js'
import { KernelSession } from '../jupyter/kernel.js'
import { hubGitCommitPush, hubGitDiff, hubGitPull, hubGitStatus } from '../jupyter/hubGit.js'
import { createHubBrowseTool, type BrowsableHub } from '../jupyter/browse.js'
import { JupyterClient } from '../jupyter/client.js'
import type { JupyterHubSpec } from '../jupyter/spec.js'

/** A URL's host, for a label; the text itself when it is not a URL. */
function hostLabel(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
import {
  applyImport,
  buildExport,
  defaultSelection,
  describeSections,
  SHARE_SECTIONS,
  type ShareSectionId,
} from '../config/share.js'
import os from 'node:os'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  droppedFilesRoot as droppedFilesRootDir,
  mailAttachmentsRoot as mailAttachmentsRootDir,
  stageDroppedFile,
} from '../documents/dropped.js'

import { buildAutoGuidance } from '../modes/autoGuidance.js'
import { describeMigration, planMigration, runMigration } from '../migrate/folders.js'
import { defaultPythonToolsDir, REGISTRY_FILE } from '../python/registry.js'
import { detectCommandTools, resolveShell, type CommandToolset } from '../platform/node/shell.js'
import { fastFsCapabilities } from '../platform/node/fireHelper.js'
import { agentWrites, artifactKey, describeArtifact, kindOf, listArtifacts } from '../artifacts/artifacts.js'
import { splitProxyLogin } from '../platform/proxy.js'
import { createPythonLibraryTool } from '../tools/pythonLibrary.js'
import { isOffloadable, offloadedCatalogue } from '../tools/offload.js'
import { createHttpTool } from '../tools/http.js'
import { negotiateRequest } from '../platform/node/negotiateHttp.js'
import { CONTINUE_PROMPT } from '../agent/unfinished.js'
import { composeHandoff, handoffFacts, handoffTranscript, HANDOFF_PROMPT } from '../agent/handoff.js'
import { searchMentions, type MentionIndex } from '../context/mentionSearch.js'
import { siblingMention } from '../context/mentions.js'
import { ChangeLedger, RecordedChanges } from '../checkpoints/changeLedger.js'
import { pruneEvents, summariseSavings, type ExpertEvent } from '../expert/savings.js'
import { OfficeBridge, officeSupported } from '../office/bridge.js'
import { createTeamsOpenChatTool } from '../office/teams.js'
import { buildTeamGuidance, DEFAULT_TEAM_GUIDANCE } from '../agents/guidance.js'
import { describeDirectedRoles, findDirectedRoles } from '../agents/direct.js'
import { PLAN_LIMIT } from '../agent/plan.js'
import {
  attributeConsultation,
  checkpointViews,
  markCheckpoint,
  progressSummary,
  pruneProgress,
  startsNewWork,
  type CheckpointView,
  type PlanProgress,
} from '../agent/checkpoints.js'
import {
  createPlanProgressTool,
  createUpdatePlanTool,
  type PlanAccess,
} from '../tools/planTools.js'
import {
  createCreateRoleTool,
  createDeleteRoleTool,
  createReadRolePromptTool,
  createUpdateRolePromptTool,
  type RolePromptAccess,
} from '../tools/roleTools.js'
import { buildAgentBriefing } from '../agents/briefing.js'
import { CONSULT_MAX_STEPS, runConsultation, runConsultTool, toolsForConsultation } from '../agents/consult.js'
import { toAnthropicTools, toGeminiTools, toOpenAITools } from '../providers/schema.js'
import { isGeminiModel } from '../providers/geminiCompat.js'
import { answerFromConversation, composeTaskMessage, createAskCodebaseAgentTool } from '../agents/codebaseAgents.js'
import { toToolDefinitions } from '../tools/registry.js'
import {
  allRoles,
  buildAgentPrompt,
  CUSTOM_ROLE_LIMIT,
  defaultPromptFor,
  isAgentRole,
  isColourableAgent,
  isValidRoleId,
  knownRoles,
  roleInfo,
  type CustomRoleDefinition,
} from '../agents/roles.js'
import { budgetMatters, resolveTeam, type ResolvedAgent } from '../agents/team.js'
import { aliasFields, aliasProblem, codebaseAliases, skillAliases } from '../rag/aliases.js'
import {
  deriveIndexName,
  DEFAULT_INDEX_PREFIX as DERIVED_INDEX_PREFIX,
} from '../rag/indexNaming.js'
import { EXPERT_GUIDANCE, SEAT_FITS } from '../agents/seats.js'
import { ASK_CLAUDE_TOOL } from '../tools/askExpert.js'
import type { Tool } from '../tools/types.js'
import { createEvaluateInDebugSessionTool, createReadDebugSessionTool } from '../tools/debugSession.js'
import { createExportConfigTool } from '../tools/exportConfig.js'
import { ConfluenceClient } from '../confluence/client.js'
import {
  BitbucketClient,
  createBitbucketPullRequestsTool,
  createBitbucketReadFileTool,
  createBitbucketReadPullRequestTool,
  createBitbucketMergePullRequestTool,
  createBitbucketWritePullRequestTool,
} from '../atlassian/bitbucket.js'
import { createJenkinsTools, JenkinsClient } from '../atlassian/jenkins.js'
import { AutosysClient, createAutosysTools, type AutosysPaths } from '../atlassian/autosys.js'
import { createAutosysAddressTools } from '../atlassian/autosysAddresses.js'
import { monitorToolRefusal } from '../monitoring/channel.js'
import { declaredToolCalls } from '../python/declaredCredentials.js'
import { MonitorHistoryStore, type CheckDocument, type MonitorRevision } from '../monitoring/history.js'
import { explainMessages } from '../monitoring/explain.js'
import { createMonitorCheckToolTool, createMonitorControlTool, createMonitorHistoryTool, createMonitorCreateTool, createMonitorShowTool, createMonitorStatusTool } from '../monitoring/tools.js'
import { toolsForAccess } from '../atlassian/readOnly.js'
import { isSafeSegment, isSafeTagName } from '../atlassian/bitbucket.js'
import { copySetupFiles, currentBranchOf, listWorktrees, mainCheckoutOf, setupMarkerFor } from '../git/worktrees.js'
import { checkCoverage, releaseFromRecord, repoFilesOf, repoPathFor, syncTeamRepo, TEAM_REPO_STATE_FILE, tombstoneInRepo, type TeamRepoFiles } from '../teamrepo/sync.js'
import { gitFileHistory, type FileHistory } from '../sharing/provenance.js'
import type { Problem } from '../usage/dashboard.js'
import { renderTrace, tracingHttpClient, type TraceEntry } from '../platform/httpTrace.js'
import { createJiraProjectTool, createJiraReadIssueTool, createJiraSearchTool, createJiraWriteIssueTool, JiraClient } from '../atlassian/jira.js'
import { ATLASSIAN_PRODUCTS, atlassianProduct } from '../atlassian/products.js'
import { AtlassianError, type AtlassianConnection } from '../atlassian/rest.js'
import type { AtlassianProductId, AtlassianProductStatus, AtlassianSettingsView, ProjectStampEntry } from '../agent/protocol.js'
import { clipQuote, composeUserText, type MessageQuote, type MessageReaction } from '../agent/feedback.js'
import {
  createConfluenceReadPageTool,
  createConfluenceSearchTool,
  createConfluenceWritePageTool,
} from '../confluence/tools.js'
import {
  createExcelOpenTool,
  createExcelDiagnoseTool,
  createExcelSessionsTool,
  createExcelReadRangeTool,
  createExcelTraceTool,
  createExcelListMacrosTool,
  createExcelReadMacroTool,
  createExcelWriteMacroTool,
  createExcelWriteRangeTool,
  createExcelCreateTool,
  createExcelSaveTool,
  createExcelSheetsTool,
  createOutlookFoldersTool,
  createOutlookSearchTool,
  createOutlookReadTool,
} from '../tools/office.js'
import { createExcelChartTool, createExcelPivotTool } from '../tools/excelCharts.js'
import { createDevopsSetupTool } from '../tools/devopsSetup.js'
import { createOutlookDraftTool } from '../tools/outlookDraft.js'
import {
  createExcelCheckMacroTool,
  createExcelEvaluateTool,
  createExcelCalculateTool,
  createExcelRunMacroTool,
} from '../tools/officeVba.js'
import { timeoutForTool, timeoutTargetFor } from '../tools/timeouts.js'
import {
  describeOverrides,
  overridesFor,
  OVERRIDABLE_KEYS,
  type WorkspaceOverrides,
} from '../config/workspaceOverrides.js'
import {
  coerceFormValue,
  type AskUserFormParams,
  type FormAnswer,
  type FormField,
  type FormValue,
} from '../tools/askUserForm.js'
import { confine, confineToAny, normalizeForComparison } from '../fs/confine.js'
import { isValidEnvName, pythonEnvEntries, pythonEnvSecretRef } from '../python/env.js'
import {
  approveTool,
  forgetTool,
  hashSource,
  isApprovedSource,
  isValidToolName,
  repinApproval,
  toolFileName,
} from '../python/registry.js'
import {
  attributionTimestamp,
  fillAttribution,
  missingAttribution,
  readAttribution,
  type Attribution,
} from '../sharing/attribution.js'
import { identityConfigSchema, observersConfigSchema, projectConfigSchema } from '../config/schema.js'
import { isTranscriptMessage } from './backgroundMessages.js'
import {
  ConfigManager,
  type SecretStore,
  Conversation,
  DiskTruncationStore,
  FetchHttpClient,
  Logger,
  RecordingTruncationStore,
  McpRegistry,
  PathDenylist,
  PolicyApprovalGate,
  riskyCommandRules,
  type RiskyCommandRule,
  ShadowGit,
  ToolRegistry,
  addToAllowlist,
  assertCertDirOutsideWorkspace,
  attachMentions,
  buildSystemPrompt,
  CONTROL_TOOLS,
  repeatsStreamedText,
  chartFromToolCall,
  diagramFromToolCall,
  consultationFromToolCall,
  toolCallSummary,
  createAuthStrategy,
  buildCodeGenerationPrompt,
  createChatProvider,
  mentionExcludes,
  PRICING_PROBE,
  pricingForPrompt,
  type ExpertPricing,
  type CodeGenerator,
  createAskExpertTool,
  createAskAgentTool,
  createAskAgentsTool,
  createRecallExpertTool,
  type ExpertConsultationRecord,
  createSearchOpensearchTool,
  createSearchCodebaseTool,
  createSearchDocsTool,
  SearchLog,
  createCallToolTool,
  createForgetDocsTool,
  PythonManager,
  type PythonStatus,
  createWriteSkillTool,
  createDeleteSkillTool,
  createUseSkillFileTool,
  loadSkills,
  renderSkillsForPrompt,
  renderSkillsHintForPrompt,
  renderAlwaysSkills,
  isValidSkillName,
  skillFileName,
  type Skill,
  Embedder,
  indexWorkspace,
  chunkSignatureFor,
  type IndexManifest,
  type IndexProgress,
  resolveConnectionTls,
  resolveS3,
  createS3Tools,
  mirrorFolder,
  removeSkillFromBucket,
  removeToolFromBucket,
  skillKeysInBucket,
  toolKeysInBucket,
  syncFromS3,
  uploadToS3,
  targetById,
  type ResolvedS3,
  vectorStoreTls,
  OpenSearchClient,
  createVectorSearcher,
  createVectorIndexWriter,
  type VectorSearcher,
  type VectorIndexWriter,
  createDefaultToolRegistry,
  detectClaudeCli,
  buildExpertBriefing,
  buildDocCorpus,
  MailStore,
  storeIdFor,
  type MailIndexConfig,
  syncMail,
  refreshMail,
  pruneMail,
  createScheduleFromChatTool,
  createSearchMailTool,
  createMailPatternsTool,
  createOpenEmailTool,
  createMailCoverageTool,
  createMailStatsTool,
  mayPythonToolCall,
  describeNestedCall,
  PYTHON_CALL_DENIED,
  createSearchDataTool,
  createCheckCollectorTool,
  DatasetStore,
  syncDataset,
  clearDataset,
  COLLECTOR_TOOL_GUIDANCE,
  type DatasetConfig,
  type HarvestedMessage,
  findTeamSkillsNamed,
  type TeamSkillsOptions,
  indexTeamSkills,
  searchTeamSkills,
  teamSkillPath,
  teamSkillText,
  createSearchTeamSkillsTool,
  parseDocEntryId,
  type DocEntryKind,
  createNotifyTool,
  createFastFsTools,
  fastFsGuidance,
  getDiagnosticsTool,
  LspManager,
  type DiagnosticsProvider,
  type LspSettings,
  parseNamespacedToolName,
  type ToolCatalogueEntry,
  syncVectorStores,
  ASSESSMENT_PROBES,
  buildAssessmentQuestion,
  consultExpert,
  allAssessments,
  assessmentFor,
  forgetAssessment,
  recordAssessment,
  type JuniorAssessment,
  type ProbeResult,
  checkExpertBudget,
  describeExpertBudget,
  type ExpertEstimate,
  expertBudgetUsage,
  type ExpertLimits,
  registryForSchedule,
  filterToolsForSchedule,
  skillsForSchedule,
  NEVER_AVAILABLE_TO_SCHEDULES,
  ScheduledApprovalGate,
  scheduledRunGuidance,
  scheduleAppliesHere,
  nextFireTime,
  isDue,
  MAX_REMEMBERED_RUNS,
  type Schedule,
  type ScheduleTrigger,
  createReadToolResultTool,
  deriveTitle,
  AGENT_TEAM_MODE,
  findMode,
  AUTO_MODE,
  listModels,
  listHostModels,
  testHostModels,
  type ListModelsResult,
  mcpServersSchema,
  venvPythonCandidates,
  VENV_DIR_NAMES,
  type McpServerConfig,
  namespacedToolName,
  parseConfig,
  redactTask,
  removeFromAllowlist,
  resolveActiveProfile,
  resolveMentions,
  resolveModelCapabilities,
  withReportedWindow,
  runAgentTurn,
  DEFAULT_RETRIES,
  DEFAULT_STALL_SECONDS,
  testConnection,
  toTranscript,
  validateProviderForm,
  type ApprovableGroup,
  type AuthStrategy,
  type AuthStrategyContext,
  type Auth,
  type Checkpoint,
  type ClaudeCliInfo,
  type OpenSearchConnection,
  type VectorStoreConfig,
  type HostToUiMessage,
  type ToolPreview,
  resolveSecretRef,
  describeSecretRef,
  type ProbeTarget,
  type IndexingKind,
  type ImageAttachmentInput,
  type CommandRules,
  type LightCodeConfig,
  dispatcherEnabled,
  skillRetrievalEnabled,
  type NetworkSettingsInput,
  type McpServersConfig,
  type McpToolPermission,
  type ProfileInput,
  type ProfileSummary,
  type SearchConnectionInput,
  type SearchConnectionSummary,
  type ProviderProfile,
  type RunAgentTurnOptions,
  type Task,
  type ToolExecutionContext,
  type UiToHostMessage,
  type WorkspaceApprovals,
} from '../index.js'
import { fileMcpToolCache, mcpToolCacheFile } from '../mcp/toolCache.js'
import { clearPendingSteering, pendingSteeringFile, readPendingSteering, writePendingSteering, type ChatSteering } from '../agent/chatSteering.js'
import { WebviewApprovalGate } from './approvalGate.js'
import type { HostServices } from './services.js'
import { NodeFileSystem } from '../platform/node/filesystem.js'
import { configuredProjectName, projectName, projectSlug } from '../config/project.js'
import type { DefaultSearchScope } from '../sharing/scope.js'
import { copyBookkeeping, copyIndex, hasDocuments, planIndexRenames, type IndexRename } from '../rag/renameIndexes.js'
import { probeVectorStore } from '../rag/serverKind.js'
import { walkFiles } from '../tools/nativeSearch.js'
import { NodeTerminal } from '../platform/node/terminal.js'
import { replaceFile } from '../platform/node/replaceFile.js'
import { listSystemFonts } from '../platform/node/systemFonts.js'
import { JsonTaskStore } from '../platform/node/taskStore.js'
import { UsageLog, usageDay, usageInstanceId, writeFileAtomically, type UsageEvent } from '../usage/events.js'
import type { ImageAttachment, ToolCall } from '../providers/types.js'
import type { ToolResult } from '../tools/types.js'
import { FolderShardStore, S3ShardStore, VectorShardStore, cleanProfile, shardSegment, type UsageHelper, type UsageProfile, type UsageShardStore } from '../usage/store.js'
import { pushUsage } from '../usage/push.js'
import { rollUpMonths } from '../usage/rollup.js'
import { computeDashboard, type InventoryItem, type UsageScope } from '../usage/dashboard.js'
import { chooseUsageStore, usageCollectionOn, type UsageStoreChoice } from '../usage/auto.js'
import { backfillFromTasks, backfillOnce } from '../usage/backfill.js'
import { createUsageStatsTool, type UsageData } from '../usage/statsTool.js'
import { RECORD_USER_PROFILE, createRecordUserProfileTool, userInfoSkillCandidates, userInfoToolCandidates, userProfileGuidance } from '../usage/profileTool.js'
import { lookupDirectory, profileFromPerson, type DirectoryPerson } from '../usage/directory.js'
import { runFastFs } from '../tools/fastFs.js'
import { LibraryReader } from '../library/snapshot.js'
import { AuditIndex, auditIndexName } from '../observers/auditIndex.js'
import { isObserverNote, noteForAgent, previewText } from '../observers/events.js'
import { ObserverHub, type ObserverSettings } from '../observers/hub.js'
import { newSessionId, pruneAudit, workspaceAuditFolder } from '../observers/journal.js'
import { ObserverAgent, type ObserverModelSpec, type ObserverRole, type ObserverStatus } from '../observers/process.js'
import { auditorPrompt, guardPrompt } from '../observers/prompts.js'
import { createReadAuditTool } from '../observers/tool.js'
import { RoleProcess } from '../agents/roleProcess.js'
import { branchChoice } from '../strategy/strategy.js'
import { afterConsult, answerForMain, askForMissing, handOverSources, SUMMARY_REQUEST, beforeConsult, contractCheck, describeStrategy, exchangeOf, MAX_EXCHANGES, strategyProblems, strategySchema, type Strategy, type StrategyExchange, type StrategyProgress } from '../strategy/strategy.js'
import { createStrategyHistoryTool } from '../strategy/historyTool.js'
import { createSetStrategyContractsTool } from '../strategy/contractsTool.js'
import { mayDecide, mayEditAdmins, normaliseUserId, parseUserIds, reviewNeeded, teamIndexName, TeamStore, windowsUserId, type AdminList, type TeamKind, type TeamReview } from '../team/admins.js'
import type { SkillToolContext } from '../skills/tools.js'
import type { UsageConfig, UsageStoreConfig } from '../config/schema.js'

/**
 * Secret keys are namespaced by profile so deleting a profile reliably deletes everything
 * it owns (§15) — orphans otherwise accumulate invisibly in the keychain.
 */
function apiKeyRefFor(profileId: string): string {
  return `profile:${profileId}:apiKey`
}
function clientSecretRefFor(profileId: string): string {
  return `profile:${profileId}:clientSecret`
}
function certPassphraseRefFor(profileId: string): string {
  return `profile:${profileId}:certPassphrase`
}
const SECRET_REFS_PER_PROFILE = [apiKeyRefFor, clientSecretRefFor, certPassphraseRefFor]

/** Cluster credentials, namespaced like a profile's so deleting one removes both (§15). */
function searchUserRefFor(id: string): string {
  return `search:${id}:username`
}
function searchPasswordRefFor(id: string): string {
  return `search:${id}:password`
}

/**
 * `hasApiKey` reflects whether the secret **actually exists in the store**, not merely
 * whether config claims an `apiKeyRef`. Those can diverge (a secret deleted or never
 * written leaves a dangling reference), and reporting the config's claim would show
 * "Set — leave blank to keep" for a key that isn't there — leaving the user no way to
 * fix it from the UI. Still never sends the value itself (invariant 7).
 */
async function toSummary(profile: ProviderProfile, secrets: SecretStore): Promise<ProfileSummary> {
  const summary: ProfileSummary = {
    id: profile.id,
    label: profile.label,
    wireFormat: profile.wireFormat,
    baseUrl: profile.baseUrl,
    model: profile.model,
    authType: profile.auth.type,
    hasApiKey:
      profile.auth.type === 'apiKey' &&
      (await resolveSecretRef(profile.auth.apiKeyRef, { secrets })) !== undefined,
    /*
     * The reference itself, when it names the environment.
     *
     * Sending it is not a secret leak (invariant 7) — a variable *name* is not its value, and the
     * user typed it. It is what lets the panel show "from $API_TOKEN" instead of an empty box that
     * reads as an unconfigured profile.
     */
    ...(profile.auth.type === 'apiKey' && describeSecretRef(profile.auth.apiKeyRef).kind === 'env'
      ? { apiKeyEnvVar: describeSecretRef(profile.auth.apiKeyRef).envVar as string }
      : {}),
    // Not a secret: a command describes how to *get* a credential. The token it produces never
    // crosses the bridge, and a form cannot edit what it is never shown.
    // References only — a store key or a variable name, never the credential (invariant 7).
    ...(profile.auth.type === 'header' ? { authHeaders: profile.auth.headers } : {}),
    ...(profile.auth.type === 'tokenCommand'
      ? {
          /*
           * `env` is dropped on the way out, deliberately.
           *
           * It is the one field here somebody might have put a credential in, and the panel has no
           * business rendering it. Dropping it from the summary rather than from the schema means a
           * hand-written one keeps working; the form simply never sees it, and never sends it back.
           */
          tokenCommand: ((whole) => {
            const { env, ...rest } = whole
            void env
            return rest
          })(profile.auth.tokenCommand),
        }
      : {}),
    hasClientSecret: false,
    hasCertPassphrase: false,
  }
  if (profile.modelCapabilities !== undefined) summary.modelCapabilities = profile.modelCapabilities
  if (profile.modelOverrides !== undefined) summary.modelOverrides = profile.modelOverrides
  // Not a secret, and the form cannot edit what it is never shown - the same reasoning that
  // seeds the token command rather than starting it blank.
  if (profile.thinking !== undefined) summary.thinking = profile.thinking
  // Not a secret: a path and a boolean. Only the passphrase is withheld (§15).
  if (profile.tls !== undefined) summary.connectionTls = profile.tls

  if (profile.auth.type === 'apigeeMtls') {
    // Every field below is non-secret: URLs, ids, header names, and cert *paths* (§15).
    // `clientSecretRef` and `passphraseRef` are deliberately reduced to booleans.
    const { clientSecretRef, ...apigee } = profile.auth.apigee
    const { passphraseRef, ...certs } = profile.auth.certs
    summary.apigee = apigee
    summary.certs = certs
    summary.hasClientSecret =
      clientSecretRef !== undefined && (await secrets.get(clientSecretRef)) !== undefined
    summary.hasCertPassphrase =
      passphraseRef !== undefined && (await secrets.get(passphraseRef)) !== undefined
  }
  return summary
}

/**
 * Drops empty strings so a cleared form field removes the key instead of persisting `""` —
 * an empty `tokenUrl` must fall back to the derived default, not override it with nothing.
 */
function stripEmpty<T extends object>(source: T): Partial<T> {
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' && value.trim().length === 0) continue
    if (value === undefined) continue
    result[key] = typeof value === 'string' ? value.trim() : value
  }
  return result as Partial<T>
}

/**
 * Wires a chat UI to the agent loop and the settings screens.
 *
 * Host-agnostic: everything platform-specific arrives through `HostServices`. The VS Code
 * extension and the Node server both call this, which is the whole point — a fix to the
 * approval gate or the MCP tab reaches both without being written twice.
 */
/** How often the schedule timer looks. A quarter of the shortest interval a schedule can use. */
const SCHEDULE_TICK_MS = 15_000

/**
 * How long a single scheduled run may hold the scheduler before it is presumed wedged.
 *
 * Generous on purpose — a real run doing real work can take many minutes, and cutting one
 * short is worse than being late. This exists only to stop one stuck run from disabling every
 * schedule permanently.
 */
const STUCK_RUN_MS = 30 * 60_000

/**
 * A live bridge. Outlives any one view, so a host can rebuild its UI without rebuilding this.
 */
export interface ChatBridge {
  /** Re-pushes state a freshly created view could not have received. */
  resync: () => void
  /**
   * Whether the schedule timer is still ticking, for an outside watchdog.
   *
   * The timer has now stopped twice for reasons that left no trace, so the host polls this
   * and restarts it rather than trusting it to stay up. A scheduler that silently dies is
   * indistinguishable from one with nothing to do, which is why both failures took so long
   * to see.
   */
  schedulerHealth: () => { running: boolean; lastTickAt?: number; runningScheduleId?: string }
  /** Restarts the timer. Safe at any time; idempotent while it is healthy. */
  restartScheduler: () => void
  /**
   * A commit message for the repository at `repositoryRoot` (default: the workspace), describing
   * what is staged when anything is and every change otherwise. Text for a person to read and
   * edit - nothing is committed by it. Rejects with a sentence saying why when it cannot.
   */
  writeCommitMessage: (repositoryRoot?: string) => Promise<string>
  dispose: () => void
}

export function wireChatBridge(services: HostServices): ChatBridge {
  const { transport, secrets, ui, workspaceRoot, storageDir } = services
  /*
   * The project a folder belongs to: the repository's main checkout when this folder is a branch folder (a
   * git worktree, git/worktrees.ts), else the folder itself. Per-project settings, "always allow" approvals
   * and codebase instructions are filed under it, so every branch of a repository shares them - the user's
   * choice when branch folders were built. The workspace (what the agent may touch) stays this folder.
   */
  const projectRoot = workspaceRoot !== undefined ? (mainCheckoutOf(workspaceRoot) ?? workspaceRoot) : undefined
  /** The branch checked out here, read once; shown under the chat's name. */
  const workspaceBranch = workspaceRoot !== undefined ? currentBranchOf(workspaceRoot) : undefined
  const machineApprovals =
    services.machineApprovalsFile !== undefined ? new FileMachineApprovals(services.machineApprovalsFile) : undefined
  // Where bucket folders are copied: shared by every codebase in Fire Code, so a tool approved once
  // is approved everywhere on this machine (approval lives in the folder's .registry.json).
  const mirrorRoot = services.mirrorRoot ?? storageDir
  /*
   * The user's own skills and tools, kept only on this machine and used in every project - the "Only me"
   * choice when one is created. Never uploaded, committed or sent to the team pool. Absent on a shared
   * server (`HostServices.personalDir`), where there is no one person to keep them for.
   */
  const personalSkillsDir = services.personalDir !== undefined ? path.join(services.personalDir, 'skills') : undefined
  const personalToolsDir = services.personalDir !== undefined ? path.join(services.personalDir, 'tools') : undefined
  const logger = new Logger({ level: 'debug', sink: services.logSink })
  /*
   * What the Rust helper answers, asked once. A host may be pointed at an installed Fire Code older than
   * this build (the extension uses Fire Code's helper when it finds one), and a tool whose operation the
   * helper lacks would only fail. Until the answer arrives every tool is offered.
   */
  let fastFsOps: ReadonlySet<string> | undefined
  // The same answer as a promise, for what must wait for it rather than assume (the observers' `watch`).
  const fastFsAnswered: Promise<ReadonlySet<string> | undefined> =
    services.fastFs === undefined
      ? Promise.resolve(undefined)
      : fastFsCapabilities(services.fastFs).then((answer) => {
          fastFsOps = answer?.ops ?? new Set()
          logger.info(`Rust helper ${services.fastFs ?? ''}: ${answer === undefined ? 'did not answer; its tools are off' : `version ${answer.version ?? 'unknown'}, ${String(answer.ops.size)} operations`}`)
          return fastFsOps
        })
  /*
   * The Auditor's record, for `read_audit_log` (`observers/tool.ts`). Up here, before anything can build a tool
   * registry; whether it is offered is settled by `applyObserverSettings` on the first settings load.
   */
  let observerIndex: AuditIndex | undefined
  let auditRecordExists = false
  const readAuditTool = createReadAuditTool({
    storageDir,
    workspace: workspaceRoot,
    workspaceId: workspaceRoot !== undefined ? workspaceAuditFolder(workspaceRoot) : undefined,
    index: () => observerIndex,
    task: () => activeTaskId,
  })
  // Given the open project, so per-project settings apply to every read without each call site
  // having to remember — one owner, as with every default in this file.
  const configManager = new ConfigManager(services.configStore, projectRoot)
  /*
   * The proxy environment is honoured here too, not only on the Node host.
   *
   * It was `new FetchHttpClient()` — no proxy support — so the extension ignored `HTTPS_PROXY`
   * entirely. On a corporate network that means anything not reachable directly simply fails, and
   * the failure is a DNS error naming a host the machine was never going to resolve. Reported
   * exactly that way against S3: "the host could not be resolved", from a network where nothing
   * external resolves without the proxy.
   *
   * Safe to turn on rather than a widening: `proxyForUrl` returns nothing for loopback and obeys
   * `NO_PROXY`, so a gateway that should be reached directly still is — provided it is listed
   * there, which is what that variable is for. A gateway reachable without a proxy on a machine
   * with `HTTPS_PROXY` set and no `NO_PROXY` is the one case this changes, and the fix for it is
   * the same variable every other tool on that machine already needs.
   */
  const httpClient = services.httpClient ?? new FetchHttpClient({ useEnvProxy: true })
  const conversation = new Conversation(
    workspaceRoot !== undefined ? buildSystemPrompt(workspaceRoot) : undefined,
  )

  // Wrapped so the current task knows which spilled results it owns — deleting a task has
  // to delete its spilled output, and only this layer sees the handles.
  // Refreshed whenever config is loaded (once per turn). Read synchronously by the spill
  // path, which cannot await a keychain lookup in the middle of writing a tool result.
  let cachedSecretValues: readonly string[] = []
  const droppedFilesRoot = droppedFilesRootDir()
  const mailAttachmentsRoot = mailAttachmentsRootDir()
  // One folder per session, so two windows dropping files of the same name never meet.
  const droppedFilesDir = path.join(droppedFilesRoot, randomUUID().slice(0, 8))
  const truncationStore = new RecordingTruncationStore(
    new DiskTruncationStore(path.join(storageDir, 'tool-results'), () => cachedSecretValues),
  )
  // Constructed here rather than injected: it needs the truncation store built just above,
  // and the JSON-file layout is host-agnostic. Storage *location* is the host's decision;
  // storage *format* is not.
  const taskStore = new JsonTaskStore(storageDir, truncationStore, logger)
  /*
   * Owns uv, the venv and the worker. Constructed unconditionally but inert until config
   * turns it on — §13 requires the feature not to exist until someone enables it, and an
   * inert object is easier to reason about than a conditionally-undefined one.
   */
  /*
   * Index bookkeeping ("everything up to here is embedded") is about the codebase and the store,
   * not about a chat - kept per chat, every new chat would re-embed the whole repository. Seeded
   * once from this chat's own folder, so an upgrade does not re-embed either.
   */
  const manifestsRoot = services.codebaseDir ?? storageDir
  /** What every chat on this codebase is told; see `agent/codebaseInstructions.ts`. */
  const codebaseInstructionsFile = codebaseInstructionsPath({ codebaseDir: services.codebaseDir, storageDir, workspaceRoot: projectRoot })
  /** The codebase's memory of the user's lasting corrections (`memory/store.ts`); beside the instructions, outside the repo. */
  const memoryFile = memoryPath({ codebaseDir: services.codebaseDir, storageDir, workspaceRoot: projectRoot })
  /** The entries as the Anti Hallucinator was last shown them, so its "M3" means the third of these. */
  let memoryShown: MemoryEntry[] = []
  const memoryOn = (config: LightCodeConfig): boolean => memoryFile !== undefined && config.observers?.antiHallucination?.memory !== false
  if (services.codebaseDir !== undefined) {
    const shared = path.join(services.codebaseDir, 'index-manifests')
    void fs
      .access(shared)
      .catch(() => fs.cp(path.join(storageDir, 'index-manifests'), shared, { recursive: true, errorOnExist: false, force: false }))
      .catch(() => undefined)
  }

  /*
   * Skill and tool folders read all at once - by the Rust helper where there is one, else in parallel by Node - and
   * unchanged files kept between loads (`library/snapshot.ts`; reported: loading took a minute and a half).
   */
  const libraryReader = new LibraryReader(
    () => (services.fastFs === undefined ? undefined : (request: object) => runFastFs(services.fastFs as string, request) as Promise<Record<string, unknown>>),
    (message) => logger.info(message),
  )

  const python: PythonManager = new PythonManager({
    workspaceRoot,
    storageDir,
    librarySnapshot: (dirs) => libraryReader.snapshot(dirs.map((dir) => ({ dir, kind: 'tools' as const }))),
    // The step Python is on, for the startup bar; a slow one is named in the log.
    onProgress: (step, tookMs) => {
      if (tookMs === undefined) startupStep('Python tools', step)
      else noteSlowStep(`Python tools: ${step}`, tookMs)
    },
    ...(personalToolsDir !== undefined ? { personalToolsDir, sharedWith: () => sharedWith('tools') } : {}),
    ...(services.codebaseDir !== undefined ? { venvRoot: services.codebaseDir } : {}),
    logger,
    // Fire Code: one review per tool's code on this machine, however many codebases hold it.
    ...(services.machineApprovalsFile !== undefined ? { machineApprovals: machineApprovals } : {}),
    onApprovedElsewhere: (names) =>
      ui.showInfo(
        `Approved here too, because the identical code was already approved in another codebase: ${names.map((n) => `py__${n}`).join(', ')}.`,
      ),
    // Fire Code: a tool reads a saved credential it declares (`python/toolCredentials.ts`).
    ...(services.savedCredentials !== undefined
      ? {
          readCredential: (name: string, caller: string): Promise<string | { username: string; password: string }> =>
            readToolCredential({
              name,
              caller,
              findTool: (tool: string): { filePath: string; hash: string } | undefined => python.findTool(tool),
              credentials: services.savedCredentials as () => Promise<readonly CredentialSummary[]>,
              secrets,
            }),
        }
      : {}),
    // Read at spawn, never held: a variable the user declared secret has its value fetched when
    // a child is about to start, so rotating it reaches the next worker with nothing to clear.
    secrets,
    /*
     * Publishes a new tool to the bucket folder marked for it.
     *
     * A closure over the cached config rather than a value, because the manager is constructed
     * once for the window and the mirrors can be reconfigured at any time — a value captured here
     * would keep publishing to whatever was set when the panel opened.
     *
     * The same split the skills folders have: any number of folders read from, exactly one written
     * to. Without that, "where did that tool go" has several answers.
     */
    attribution: () => cachedAttribution,
    onToolSaved: async (name: string, source: string) => {
      scheduleTeamRepoPush()
      const publishTo = cachedToolMirrors.find(
        (mirror) => mirror.enabled === true && mirror.publish === true,
      )
      if (publishTo === undefined) return
      const target = targetById(cachedS3, publishTo.connectionId)
      if (target === undefined || target.readOnly === true) return
      await uploadToS3({
        target,
        ...(publishTo.prefix !== undefined ? { prefix: publishTo.prefix } : {}),
        relative: `${name}.py`,
        contents: Buffer.from(source, 'utf8'),
      })
    },
    /*
     * Lets one Python tool call another, or an MCP tool.
     *
     * Here rather than in the Python package because this is the only place that can see all
     * three things the decision needs: the registry, the approval gate, and whether there is
     * anybody present to answer a prompt. `callPolicy.ts` holds the rule and the reasoning.
     */
    callTool: async (name, args, caller) => {
      const registry = currentToolRegistry()
      const tool = registry.get(name) ?? registry.get(`py__${name}`)
      if (tool === undefined) {
        throw new Error(
          `There is no tool called "${name}". Settings \u2192 Tools lists everything callable; an ` +
            'MCP tool is named with its server, like `filesystem__read_file`.',
        )
      }
      // What the calling tool declares it calls, read from its file as approved (a changed file declares nothing).
      const declared = await declaredCallsOf(caller)
      const isDeclared = declared.some((d) => d === tool.name || `py__${d}` === tool.name)

      /*
       * A Fire Code monitor's check, running with nobody there. Its Python tool may call what it declares
       * in __tool_calls__ - part of the approved bytes, so that is the approval - and only what a monitor
       * may run itself (`monitorToolRefusal`): reading, MCP and approved Python tools.
       *
       * The same rule when the agent tries a monitor in a chat (monitor_create, monitor_check_tool), not
       * the chat's per-call prompts: a check that passed in the chat by being approved call by call then
       * failed when Fire Code ran it in the background, which is the opposite of what trying it is for.
       */
      if (monitorRunContext !== undefined) {
        if (!isDeclared) {
          throw new Error(
            `${caller} calls "${tool.name}" without declaring it. Add it to the tool's __tool_calls__ list ` +
              `(e.g. __tool_calls__ = [${[...declared, tool.name].map((d) => JSON.stringify(d)).join(', ')}]); the tool is then approved again.`,
          )
        }
        const refusal = monitorToolRefusal(tool, tool.name)
        if (refusal !== undefined) throw new Error(refusal)
        const result = await tool.execute(args as never, monitorRunContext)
        if (result.isError === true) throw new Error(String(result.content))
        return result.content
      }
      if (!pythonNestedCallsAllowed) {
        throw new Error(
          'This run cannot call other tools from a Python tool: it is unattended, so nobody is ' +
            'here to approve one.',
        )
      }
      if (!mayPythonToolCall(tool.name, tool.group, isDeclared)) throw new Error(PYTHON_CALL_DENIED)

      /*
       * Approved exactly as the model's own call would be, showing the tool's own preview.
       *
       * Invariant 8 does not stop applying because the caller is a program rather than a model —
       * if anything it matters more, since nobody read the Python source as carefully as they
       * read a diff. The prompt names the asking tool, because "allow filesystem__write_file?"
       * with no indication of who wants it is the prompt people click through.
       */
      const context = pythonNestedContext
      if (context === undefined) {
        throw new Error('No turn is in progress, so there is nothing to run this against.')
      }

      /*
       * Previewed from the tool itself, never from anything the caller said about it.
       *
       * Invariant 8 does not stop applying because the caller is a program: if anything it
       * matters more, since nobody reads a Python file as carefully as they read a diff. A
       * preview that throws degrades to text rather than becoming implicit approval.
       */
      let preview: ToolPreview
      try {
        preview = (await tool.preview?.(args as never, context)) ?? {
          kind: 'text',
          text: `${tool.name}(${JSON.stringify(args, null, 2)})`,
        }
      } catch (error) {
        preview = {
          kind: 'text',
          text:
            `${tool.name}(${JSON.stringify(args, null, 2)})\n\n` +
            `Could not preview this: ${error instanceof Error ? error.message : String(error)}`,
        }
      }

      const decision = await approvalGate.requestApproval({
        id: `py-nested-${String(Date.now())}-${tool.name}`,
        toolName: tool.name,
        group: tool.group,
        preview: {
          ...preview,
          // Says who is asking. "Allow filesystem__write_file?" with no indication of who wants
          // it is exactly the prompt people click through.
          ...(preview.kind === 'text'
            ? { text: `${describeNestedCall(caller, tool.name)}\n\n${preview.text}` }
            : {}),
        },
      })
      if (decision !== 'approve') throw new Error(`The user did not allow "${tool.name}" to run.`)

      const result = await tool.execute(args as never, context)
      if (result.isError === true) throw new Error(String(result.content))
      return result.content
    },
    // Read at worker spawn, so a changed variable applies to the next worker rather than being
    // frozen at construction. Added to the allowlist in minimalPythonEnv, never a way past it.
    ...(services.sessionEnv !== undefined ? { sessionEnv: services.sessionEnv } : {}),
    ...(services.submitForReview !== undefined
      ? {
          submitForReview: (request: {
            name: string
            content: string
            existingContent: string
            producedBy?: string
          }) =>
            services.submitForReview?.({ kind: 'python-tool', ...request }) ?? Promise.resolve(''),
        }
      : {}),
    // A tool somebody else owns goes to them for approval (team admins, `team/admins.ts`).
    teamReview: teamReviewFor('tool'),
    /*
     * A resolver, not a generator: the tool's *parameters* change shape depending on whether one
     * is configured — specification versus source — so the answer is needed when the tool list is
     * built, not when it is called. Refreshed by `loadSettings`, which runs before every turn, so
     * changing the profile mid-session takes effect on the next message.
     */
    generateSource: () => cachedCodeGenerator,
    // A tool created, updated or deleted during a chat changes both the Python tab and the
    // documentation corpus. `postPython` refreshes the tab and schedules the reindex.
    onToolsChanged: () => {
      void postPython()
      // Same reasoning as MCP: a Python tool created after the panel opened must appear in
      // the schedule picker without the user reloading the window.
      void postSchedules()
      void postTools()
      /*
       * And in the collector picker, for exactly the same reason.
       *
       * This was missed when Custom data was added: `postTools` was pushed on every way the
       * catalogue can change and `postDatasetStatus` was not, so a collector written for a
       * dataset was absent from the list that exists to choose it. Reported as the tool list not
       * updating with what had just been added.
       */
      void postDatasetStatus()
    },
  })

  /**
   * The cluster's index names for the search tool's description - a network call, so kept for five
   * minutes and given five seconds: a slow cluster costs the model a hint, never a delayed reply.
   */
  const indexNames = new WeakMap<object, { at: number; names: Promise<string[]> }>()
  function indexNamesFor(client: { listIndexes(): Promise<{ name: string }[]> }): Promise<string[]> {
    const held = indexNames.get(client)
    if (held !== undefined && Date.now() - held.at < 5 * 60_000) return held.names
    const names = Promise.race([
      client.listIndexes().then((list) => list.map((i) => i.name)),
      new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 5_000).unref?.()),
    ]).catch(() => [] as string[])
    indexNames.set(client, { at: Date.now(), names })
    return names
  }

  /**
   * Waits for part of the setup, but not for minutes: past `seconds` the reply goes ahead with what is loaded, and the
   * rest arrives for the next message. Reported: a first reply waited 4 and a half minutes for skills and Python tools.
   */
  async function boundedWait(work: Promise<unknown>, label: string, seconds = 20): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = await Promise.race([
      work.then(
        () => false,
        (error: unknown) => {
          throw error
        },
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), seconds * 1000)
      }),
    ]).finally(() => clearTimeout(timer))
    if (late) logger.info(`[startup] replying without waiting longer for ${label} (still loading after ${String(seconds)}s)`)
  }

  /** A promise started ahead of where it is awaited: its failure is reported there, not as unhandled. */
  function early<T>(promise: Promise<T>): Promise<T> {
    promise.catch(() => undefined)
    return promise
  }

  /**
   * Python's setup, one at a time. The chat page's warm-up (`warmUp`) configures Python while
   * nobody is waiting, and a message sent meanwhile asks again; two at once could start two workers.
   */
  let pythonConfiguring: Promise<void> = Promise.resolve()
  function configurePython(config: LightCodeConfig): Promise<void> {
    const next = pythonConfiguring
      .catch(() => undefined)
      .then(() => python.configure({ ...(config.python ?? {}), ...pythonFolders(config) }))
    pythonConfiguring = next
    return next
  }

  /** Whether git runs, asked once (a process start each turn adds up); a "no" is asked again a minute later. */
  let gitCheck: { at: number; answer: Promise<boolean> } | undefined
  function gitAvailable(): Promise<boolean> {
    if (gitCheck === undefined || Date.now() - gitCheck.at > 60_000) {
      const answer = ShadowGit.isGitAvailable()
      gitCheck = { at: Date.now(), answer }
      void answer.then((ok) => {
        if (ok) gitCheck = { at: Number.POSITIVE_INFINITY, answer }
      })
    }
    return gitCheck.answer
  }

  /**
   * Skills, reloaded per turn.
   *
   * In the workspace beside the tools, for the same reason: a skill is prose the model
   * injects into its own future context, and plain markdown in git is the main thing
   * standing between that and an unreviewed instruction (§13).
   */
  const defaultSkillsDir =
    workspaceRoot !== undefined ? path.join(workspaceRoot, '.lightcode', 'skills') : undefined

  /**
   * Where skills are written, and the ordered list of folders they are read from.
   *
   * Both derive from config, so they are refreshed with everything else once per turn rather
   * than fixed when the bridge is constructed — a folder added in Settings has to take effect
   * without reloading the window.
   */
  let skillsDir = defaultSkillsDir
  /** The project's own skills folder, whether or not it is the one new skills are saved to. */
  let localSkillsDir = defaultSkillsDir
  let extraSkillDirs: string[] = []
  /** The mirrored bucket folders in the skill search path, one per configured source. */
  let mirroredSkillsDirs: string[] = []
  /**
   * Who new skills and tools are labelled with, and which project. Refreshed with the rest of
   * config each turn, so every writer reads the same answer — see `sharing/attribution.ts`.
   */
  let cachedAttribution: { author?: string | undefined; project?: string | undefined } = {}
  /** The usage dashboard's settings and the store collection uses (automatic or chosen). */
  let cachedUsage: UsageConfig | undefined
  let cachedUsageChoice: UsageStoreChoice | undefined
  let usageKicked = false
  /** This session has re-written its recent days once; see `pushUsage`'s `recheck`. */
  let usageRechecked = false
  /** When this session last rolled finished months up; see `rollUpMonths`. */
  let usageLastRollUp = 0
  /** Whether this user's details were recorded in the last 30 days; see `profileFresh`. */
  let cachedProfileFresh: boolean | undefined
  /** The company directory has been asked about this user (found, not listed, or unreachable). */
  let directoryChecked = false
  /** Every tool name the last turn's registry held, for finding a user-info tool. */
  let lastToolNames: string[] | undefined
  /** The default search scope from Settings -> Project; see `sharing/scope.ts`. */
  let cachedSearchScope: 'project' | 'author' | 'all' = 'project'
  /** The same for Python tools, reported so the tab can say where each landed. */
  let mirroredToolsDirs: string[] = []
  /** The skills mirrors as configured, so `write_skill` knows where to publish. */
  let cachedSkillMirrors: {
    connectionId: string
    prefix?: string | undefined
    enabled?: boolean | undefined
    publish?: boolean | undefined
  }[] = []
  /** And the same for Python tools, so `create_python_tool` knows where to publish. */
  let cachedToolMirrors: typeof cachedSkillMirrors = []
  /** One line about the last sync of each, for the panel. */
  let lastSync: { skills?: string; tools?: string } = {}

  /** Relative entries resolve against the workspace; absolute ones are taken as given. */
  function resolveSkillDir(entry: string): string | undefined {
    const trimmed = entry.trim()
    if (trimmed.length === 0) return undefined
    if (path.isAbsolute(trimmed)) return path.resolve(trimmed)
    return workspaceRoot === undefined ? undefined : path.resolve(workspaceRoot, trimmed)
  }

  /** The write folder first — it wins name collisions — then the read-only ones in order. */
  function skillSearchPath(): string[] {
    return [skillsDir, ...extraSkillDirs].filter((dir): dir is string => dir !== undefined)
  }

  let skills: Skill[] = []
  /**
   * The tool registry as the last turn built it, for briefing a specialist.
   *
   * A consultation happens inside a turn, but `consultAgent` is declared outside the closure that
   * builds the registry — so it is captured rather than rebuilt. Rebuilding would spawn MCP
   * connections and a Python worker for the sake of a list of names.
   */
  let agentBriefingTools: (() => readonly Tool[]) | undefined
  /**
   * The execution context a specialist's read-only lookups run in.
   *
   * The turn's own context, so confinement, the path deny list and the workspace root are exactly
   * what the assistant gets — rather than a second set of rules that could drift looser. Undefined
   * outside a turn, and then no tools are offered at all.
   */
  let consultationContext: (() => ToolExecutionContext) | undefined
  let skillIssues: { filePath: string; detail: string }[] = []
  const refreshSkills = async (): Promise<void> => {
    const dirs = skillSearchPath()
    if (dirs.length === 0) return
    const io = await libraryReader.snapshot(dirs.map((dir) => ({ dir, kind: 'skills' as const }))).catch(() => undefined)
    const loaded = await loadSkills(dirs, (dir, tookMs) => {
      if (tookMs === undefined) startupStep('Skills', `reading ${dir}`)
      else noteSlowStep(`Skills: reading ${dir}`, tookMs)
    }, io)
    startupStep('Skills', undefined)
    skills = loaded.skills
    skillIssues = loaded.issues
    // Logged when the list changes, not on every reload: a bucket sync reloads every few minutes,
    // and the same shadowing warnings repeated each time filled the log around a crash (reported).
    const signature = loaded.issues.map((issue) => `${issue.filePath}\u0000${issue.detail}`).join('\n')
    if (signature !== loggedSkillIssues) {
      loggedSkillIssues = signature
      for (const issue of loaded.issues) logger.warn(`skill ${issue.filePath}: ${issue.detail}`)
    }
  }
  let loggedSkillIssues = ''

  /*
   * Watches the skill folders, so a file dropped in appears without reopening anything.
   *
   * A skill is a markdown file people create in an editor, in a folder they can see — and the
   * panel only refreshed when it was asked to, so adding one and looking at the tab showed
   * nothing. There was no error to notice, which made it read as the skill being rejected.
   *
   * Watches the *directory*, not the files: a new file is the event that matters, and editors
   * save by replacing rather than writing in place, so a per-file watch would miss both.
   */
  let skillWatchers: FSWatcher[] = []
  let skillWatchTimer: ReturnType<typeof setTimeout> | undefined

  function stopWatchingSkills(): void {
    for (const watcher of skillWatchers) watcher.close()
    skillWatchers = []
    if (skillWatchTimer !== undefined) clearTimeout(skillWatchTimer)
    skillWatchTimer = undefined
  }

  function watchSkillFolders(): void {
    stopWatchingSkills()
    /*
     * The parent is watched as well as the folder itself.
     *
     * `fs.watch` on a path that does not exist throws, so before the first skill is written
     * there is nothing to watch — and the moment that matters most is the *first* one being
     * added. Watching `.lightcode` catches `skills/` coming into existence; watching the folder
     * catches everything after. Duplicates are harmless: the callback is debounced and the
     * reload is idempotent.
     */
    const dirs = skillSearchPath()
    for (const dir of [...dirs, ...dirs.map((entry) => path.dirname(entry))]) {
      try {
        skillWatchers.push(
          // Recursive, because a skill may be a folder with SKILL.md inside — a non-recursive
          // watch sees the folder appear and then never hears about the file written into it.
          watchPath(dir, { recursive: true }, () => {
            /*
             * Debounced. One save produces several events on every platform, and each one would
             * otherwise reload the skills and schedule a documentation reindex.
             */
            if (skillWatchTimer !== undefined) clearTimeout(skillWatchTimer)
            skillWatchTimer = setTimeout(() => {
              void postSkills()
              // A skill written or edited here reaches the team repository soon, not only at the next tick.
              scheduleTeamRepoPush()
            }, 300)
          }),
        )
      } catch {
        // The folder may not exist yet — a first skill creates it, and `postSkills` re-arms the
        // watch afterwards. Failing to watch must never stop skills being read.
      }
    }
  }

  async function postSkills(): Promise<void> {
    // The folder list lives in config and is refreshed here, not only per turn — otherwise
    // adding a folder in Settings would show no change until the next message.
    const skillsConfig = await loadSettings()
    await refreshSkills()
    post({
      type: 'skills',
      // `body` is deliberately dropped: only an `always` skill carries one, the tab says which
      // skill it is rather than showing the text, and there is no reason to put a whole standing
      // instruction on the wire twice.
      skills: await Promise.all(
        skills.map(async (skill) => {
          /*
           * Names only. The bytes are fetched when somebody opens one — shipping every picture of
           * every skill so the tab can print a row of file names would be megabytes for something
           * most people never look at.
           */
          const readdir = async (dir: string) => {
            const entries = await fs.readdir(dir, { withFileTypes: true })
            return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }))
          }
          const images = await listSkillImages(skill.filePath, { readdir })
          // Names only, same rule as the pictures — and here it is not even a choice, since a
          // template is measured in megabytes and nothing in the tab would show its contents.
          const files = await listSkillFiles(skill.filePath, { readdir })
          // Offered as boxes for defaults in the tab; a file that cannot be read offers none.
          const placeholders = findPlaceholders(await fs.readFile(skill.filePath, 'utf8').catch(() => ''))
          return {
            name: skill.name,
            description: skill.description,
            filePath: skill.filePath,
            ...(images.length > 0 ? { images } : {}),
            ...(files.length > 0 ? { files } : {}),
            ...(skill.sourceDir !== undefined ? { sourceDir: skill.sourceDir } : {}),
            ...(placeholders.length > 0 ? { placeholders } : {}),
            ...(isPersonalSkill(skill) ? { personal: true } : {}),
            ...(skill.always === true ? { always: true } : {}),
            ...(skill.author !== undefined ? { author: skill.author } : {}),
            ...(skill.project !== undefined ? { project: skill.project } : {}),
            ...(skill.version !== undefined ? { version: skill.version } : {}),
            ...(skill.updated !== undefined ? { updated: skill.updated } : {}),
            // Present only for a skill that came from a bucket; see `bucketFor`.
            ...(() => {
              const bucket = bucketFor(skill.sourceDir)
              return bucket === undefined ? {} : { bucket }
            })(),
          }
        }),
      ),
      issues: skillIssues,
      ...(skillsDir !== undefined ? { skillsDir } : {}),
      extraDirs: extraSkillDirs,
      keepPrivate: [...new Set([...(skillsConfig.teamSkills?.keepPrivate ?? []), ...skills.filter(isPersonalSkill).map((skill) => skill.name)])],
      skillDefaults: skillsConfig.skillDefaults ?? {},
    })
    // Skills are part of the corpus, so a written, deleted or relocated one makes the index
    // stale. Debounced and fingerprinted, so the usual case costs nothing.
    scheduleDocsReindex('skills changed')
    // Re-armed here rather than once at startup: the folder list can change, and the folder
    // itself may not have existed the first time this ran.
    watchSkillFolders()
  }

  /**
   * Opens a skill or Python tool in an editor tab.
   *
   * Confined to the folders those things live in. The path arrives from the UI, which only ever
   * sends one it was given — but "the UI would not do that" is not a boundary, and this opens a
   * file in the user's editor.
   */
  async function handleOpenManagedFile(filePath: string): Promise<void> {
    try {
      if (ui.openFile === undefined && ui.editsInPanel !== true) {
        ui.showWarning('This host cannot open files. The path is shown beside each entry.')
        return
      }
      // Skills, tools, and reports a scheduled run wrote. Confined: the path arrives from the UI, which
      // only ever sends one it was given, and "the UI would not do that" is not a boundary.
      const roots = managedRoots()
      if (roots.length === 0) return
      if (ui.editsInPanel === true) {
        await openInPanelEditor(filePath)
        return
      }
      const real = await confineToAny(path.resolve(filePath), roots)
      await ui.openFile?.(real)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Where a skill or tool may be opened from, and saved to: the folders those things live in. */
  function managedRoots(): string[] {
    return [
      python.toolsDirectory(),
      ...(skillsDir === undefined ? [] : [skillsDir]),
      ...extraSkillDirs.filter((dir): dir is string => dir !== undefined),
      path.join(storageDir, 'reports'),
      // Its own folder: nothing else lives there.
      ...(codebaseInstructionsFile === undefined ? [] : [path.dirname(codebaseInstructionsFile)]),
    ].filter((dir) => dir.length > 0)
  }

  /** Whether a file is mostly CRLF: the panel edits with \n and puts the file's own endings back on save. */
  function mostlyCrlf(text: string): boolean {
    const crlf = text.split('\r\n').length - 1
    return crlf > text.split('\n').length - 1 - crlf
  }

  /** The largest file the panel's editor opens. Skills and tools are pages; anything larger is not one. */
  const EDITOR_MAX_BYTES = 2 * 1024 * 1024

  /**
   * Opens a skill or tool in the panel's own editor - for a host with no editor (Fire Code, the browser),
   * where `openFile` could only show the text. Asked for: "i am not able to edit things like standing
   * instruction with in fire code". Confined exactly as `handleOpenManagedFile` is.
   */
  async function openInPanelEditor(filePath: string): Promise<void> {
    const real = await confineToAny(path.resolve(filePath), managedRoots())
    const stat = await fs.stat(real)
    if (stat.size > EDITOR_MAX_BYTES) throw new Error(`${path.basename(real)} is too large to edit here (${String(Math.round(stat.size / 1024))} KB).`)
    const raw = await fs.readFile(real, 'utf8')
    const crlf = mostlyCrlf(raw)
    post({ type: 'editorFile', path: real, name: path.basename(real), content: raw.split('\r\n').join('\n'), mtimeMs: stat.mtimeMs, eol: crlf ? 'crlf' : 'lf' })
  }

  /**
   * Saves from the panel's editor. Confined again (the path comes back from the UI, which is not a
   * boundary), written whole through a temporary file, and refused when the file changed on disk after
   * it was opened - another chat, the agent or a sync - rather than putting back what someone replaced.
   */
  async function handleSaveEditorFile(filePath: string, content: string, mtimeMs: number): Promise<void> {
    try {
      const real = await confineToAny(path.resolve(filePath), managedRoots())
      const current = await fs.stat(real).catch(() => undefined)
      if (current !== undefined && Math.abs(current.mtimeMs - mtimeMs) > 1) {
        post({
          type: 'editorSaved',
          path: real,
          ok: false,
          conflict: true,
          message: `${path.basename(real)} was changed on disk after you opened it. Copy your text, close the editor, and open it again to see the new version.`,
        })
        return
      }
      const before = current === undefined ? '' : await fs.readFile(real, 'utf8')
      const crlf = mostlyCrlf(before)
      await writeFileAtomically(real, crlf ? content.split('\r\n').join('\n').split('\n').join('\r\n') : content)
      const saved = await fs.stat(real)
      post({ type: 'editorSaved', path: real, ok: true, mtimeMs: saved.mtimeMs })
      // Skills are read per turn and listed in the tab; a tool's watcher sees the change and asks for review.
      await postSkills().catch(() => undefined)
    } catch (error) {
      post({ type: 'editorSaved', path: filePath, ok: false, message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Opens the standing-instructions skill, creating it from a template the first time.
   *
   * The `always: true` flag was shipped before anything in the UI could show or set it, which
   * made a feature that costs tokens on every request invisible and hand-edit-only. This is the
   * smallest honest fix: one button that puts the file in the editor the user already has, with
   * the frontmatter already correct, since getting `always: true` wrong silently does nothing.
   */
  async function handleOpenStandingSkill(): Promise<void> {
    if (skillsDir === undefined) {
      ui.showWarning('Open a folder first — skills live in the workspace.')
      return
    }

    const existing = skills.find((skill) => skill.always === true)
    if (existing !== undefined) {
      await handleOpenManagedFile(existing.filePath)
      return
    }

    const target = path.join(skillsDir, 'standing-instructions.md')
    try {
      await fs.mkdir(skillsDir, { recursive: true })
      // Never overwrite: a file already there is the user's, whatever its frontmatter says.
      await fs.writeFile(target, STANDING_SKILL_TEMPLATE, { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'EEXIST') {
        post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
        return
      }
    }
    await postSkills()
    await handleOpenManagedFile(target)
  }

  /**
   * Opens this codebase's instructions, creating the file empty the first time - in the editor, or
   * in the panel's own editor where there is none (Fire Code). Every chat on the codebase reads it
   * at its next message.
   */
  async function handleOpenCodebaseInstructions(): Promise<void> {
    if (codebaseInstructionsFile === undefined) {
      ui.showWarning('Open a folder first - codebase instructions belong to a codebase.')
      return
    }
    try {
      await fs.mkdir(path.dirname(codebaseInstructionsFile), { recursive: true })
      // Never overwrite: written by Fire Code's dialog, another chat, or the user.
      await fs.writeFile(codebaseInstructionsFile, '', { encoding: 'utf8', flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
        return
      }
    }
    await handleOpenManagedFile(codebaseInstructionsFile)
  }

  async function handleDeletePythonTool(name: string, filePath?: string): Promise<void> {
    try {
      const dir = python.toolsDirectory()
      if (dir.length === 0) return
      if (!isValidToolName(name)) throw new Error(`"${name}" is not a valid tool name.`)
      /*
       * The exact copy, when the panel names one.
       *
       * Without a path this deleted `<tools folder>/<name>.py` whichever row was clicked, so a
       * Delete on a shadowed second copy of a working tool would have removed the working tool and
       * its approval instead — the one outcome a delete button must never have.
       *
       * Only the writable folder is deleted from. A copy in a bucket mirror comes back with the
       * next sync, so deleting it here would appear to work and quietly undo itself; and removing
       * it from the bucket removes it for everyone, which is a different act with its own button.
       */
      const ownCopy = path.join(dir, toolFileName(name))
      if (filePath !== undefined) {
        const same = (a: string, b: string): boolean =>
          normalizeForComparison(path.resolve(a)) === normalizeForComparison(path.resolve(b))
        if (!same(filePath, ownCopy)) {
          const fromBucket = mirroredToolsDirs.some((mirror) => same(path.dirname(filePath), mirror))
          throw new Error(
            fromBucket
              ? `"${name}" at ${filePath} comes from a bucket folder, so deleting it here would be ` +
                  'undone by the next sync. Decline it to hide this version, or remove it from the ' +
                  'bucket to remove it for everyone.'
              : `${filePath} is not in the tools folder this machine writes to (${dir}), so it ` +
                  'was not deleted.',
          )
        }
      }
      await fs.rm(ownCopy, { force: true })
      // The registry entry goes too. Leaving it would re-approve the next file to appear under
      // that name without anyone looking at it.
      await forgetTool(dir, name)
      await python.refresh()
      await postPython()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Re-pins a tool to the file as it stands now.
   *
   * The hash pin refuses a tool whose source changed since approval (§13), which is exactly
   * right when a repository ships a modified `.py` and exactly infuriating when the user edited
   * it themselves. This is the "yes, that was me" path, and it deliberately runs the file
   * through the same validation a model-authored one gets — a tool that does not load must not
   * be pinned, or the pin would start certifying broken code.
   */
  /**
   * Approves one tool, returning what happened rather than telling the user.
   *
   * Split out so the bulk path can report a single outcome for several tools. Approving five
   * tools must not produce five toasts, and it must not stop at the first that will not load —
   * the other four are fine and the user needs to know which one is not.
   */
  async function approveOnePythonTool(name: string): Promise<string | undefined> {
    if (!isValidToolName(name)) return `"${name}" is not a valid tool name.`

    const onDisk = async (candidate: string): Promise<boolean> => {
      try {
        await fs.stat(candidate)
        return true
      } catch {
        return false
      }
    }
    let dir: string | undefined
    let filePath = ''
    for (const candidate of python.toolDirectories()) {
      const attempt = path.join(candidate, toolFileName(name))
      if (await onDisk(attempt)) {
        dir = candidate
        filePath = attempt
        break
      }
    }
    if (dir === undefined) return `no file for "${name}" in any configured tools folder`

    const source = await fs.readFile(filePath, 'utf8')
    const described = await python.describe(name, filePath)
    // A tool that does not load must not be pinned, or the pin starts certifying broken code.
    if (described === undefined) return `"${name}" could not be loaded, so it was not approved`

    await approveTool(dir, name, source, described)
    return undefined
  }

  /**
   * The folder skills or Python tools are kept in, resolved from **config**.
   *
   * Reported: "Upload all existing Python tools" answered "no local folder to copy from".
   * `python.toolDirectories()` was the source, and `PythonManager.configure` sets its `toolsDir`
   * only *after* returning early when dynamic tools are off - so with the feature switched off
   * the list was empty and anything asking where the files are got nothing.
   *
   * The deeper mistake was asking the wrong thing. Copying `.py` files in, or uploading them to a
   * bucket, does not need the Python runtime: the folder is a fact about configuration, and the
   * files are on disk whether or not a worker is running. `defaultPythonToolsDir` owns the
   * default so this cannot drift from what the manager uses.
   */
  async function managedFolderFor(kind: 'skills' | 'tools'): Promise<string | undefined> {
    if (kind === 'skills') return localSkillsDir
    const { config } = await configManager.load()
    return localToolsDir(config)
  }

  /** The project's own tools folder: the configured one, or `.lightcode/tools`. */
  function localToolsDir(config: LightCodeConfig): string | undefined {
    const configured = config.python?.toolsDir?.trim()
    if (configured !== undefined && configured.length > 0) return configured
    return workspaceRoot === undefined ? undefined : defaultPythonToolsDir(workspaceRoot)
  }

  function samePath(a: string | undefined, b: string | undefined): boolean {
    if (a === undefined || b === undefined) return false
    const norm = (value: string): string =>
      process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value)
    return norm(a) === norm(b)
  }

  /**
   * The bucket folder new skills or tools are saved in, when one is marked for it and can be
   * written. Its local mirror is the folder; the save is uploaded straight after.
   */
  function publishFolder(
    kind: 'skills' | 'tools',
    mirrors: readonly { connectionId: string; prefix?: string | undefined; enabled?: boolean | undefined; publish?: boolean | undefined }[],
  ): string | undefined {
    const marked = mirrors.find((mirror) => mirror.enabled === true && mirror.publish === true)
    if (marked === undefined) return undefined
    const target = targetById(cachedS3, marked.connectionId)
    if (target === undefined || target.readOnly === true) return undefined
    return mirrorFolder({
      storageDir: mirrorRoot,
      connectionId: marked.connectionId,
      kind,
      ...(marked.prefix !== undefined ? { prefix: marked.prefix } : {}),
    })
  }

  /**
   * Where Python tools are saved and read from, for every call to `python.configure`.
   *
   * One function because there are four such calls, and a fourth that forgot the bucket would put
   * the next tool back in the project folder — the report this answers. Same rule as skills: a
   * folder marked for publishing is the save folder unless `python.toolsDir` names one, and the
   * project folder stays readable so tools already there, and their approvals, keep working.
   */
  function pythonFolders(config: LightCodeConfig): { toolsDir?: string; extraToolDirs: string[] } {
    const configured = config.python?.toolsDir?.trim()
    const chosen = configured !== undefined && configured.length > 0
    const team = chosen ? undefined : teamRepoPlan(config)
    // A bucket folder marked "Publish" first; else, while the team repository is on, its own folder outside
    // the project (the same rule as skills - see loadSettings).
    const publish = chosen
      ? undefined
      : (publishFolder('tools', config.s3?.tools ?? []) ?? (team !== undefined && 'own' in team ? team.own.tools : undefined))
    // The host's own additions (Fire Code's monitoring executor reads every codebase's tools), read only and last.
    const personal = [...(personalToolsDir !== undefined ? [personalToolsDir] : [])]
    const added = services.extraToolDirs ?? []
    if (publish === undefined) return { extraToolDirs: [...personal, ...mirroredToolsDirs, ...added] }
    const local = localToolsDir(config)
    return {
      toolsDir: publish,
      extraToolDirs: [...personal, ...(local !== undefined ? [local] : []), ...mirroredToolsDirs.filter((dir) => !samePath(dir, publish)), ...added],
    }
  }

  /** Why there is nowhere, said in terms of what to do about it. */
  function noFolderMessage(kind: 'skills' | 'tools'): string {
    if (kind === 'skills') return 'There is no skills folder configured.'
    return workspaceRoot === undefined
      ? 'Open a folder first - Python tools live in the workspace so they can be code-reviewed.'
      : 'There is no Python tools folder configured.'
  }

  /**
   * Copies skills or Python tools in from a folder that used to hold them.
   *
   * Asked for: changing the folder left everything behind, and turning on a bucket published only
   * what was written next. Nothing is moved and nothing is overwritten - see `migrate/folders.ts`.
   *
   * **A copied Python tool arrives unapproved**, and that is not an oversight. Approval is
   * recorded per folder in that folder's own `.registry.json` (§13), which is what makes it
   * per-machine; the plan skips dotfiles so the old registry never travels. A tool appearing in a
   * folder must not become runnable because a file was copied there.
   */
  async function handleMigrateFolder(kind: 'skills' | 'tools', from: string): Promise<void> {
    try {
      const source = from.trim()
      if (source.length === 0) throw new Error('Name the folder to copy from.')

      const to = await managedFolderFor(kind)
      if (to === undefined || to.length === 0) throw new Error(noFolderMessage(kind))

      const plan = await planMigration({ from: source, to, kind })
      if (plan.copy.length === 0) {
        ui.showInfo(
          plan.skip.length > 0
            ? `Nothing to copy - all ${String(plan.skip.length)} are already here.`
            : `Nothing in ${source} to copy.`,
        )
        return
      }

      /*
       * Named, never counted. This is the same rule the approval prompts follow: "copy 12 files"
       * hides which twelve, and the whole risk of this operation is bringing in something you did
       * not mean to.
       */
      const shown = plan.copy.slice(0, 12).map((item) => item.name).join(', ')
      const more = plan.copy.length > 12 ? `, and ${String(plan.copy.length - 12)} more` : ''
      const confirmed = await ui.showActionMessage(
        `Copy into ${to}: ${shown}${more}.` +
          (plan.skip.length > 0 ? ` ${String(plan.skip.length)} already here and left alone.` : '') +
          (kind === 'tools' ? ' They will arrive unapproved, to be read before they can run.' : ''),
        'Copy',
        'info',
      )
      if (!confirmed) return

      const result = await runMigration(plan)
      if (kind === 'skills') await refreshSkills()
      else {
        await python.refresh()
        await postPython()
      }
      postSkills()
      const line = describeMigration(result, kind)
      if (result.failed.length > 0) ui.showWarning(line)
      else ui.showInfo(line)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Uploads everything already here to the bucket folder marked for publishing.
   *
   * `onSaved` and `onToolSaved` fire on a *write*, so turning a bucket on published only what you
   * wrote afterwards and a folder of existing skills stayed invisible to the team. This is the
   * one-off that closes that gap; it is a person pressing a button, never automatic.
   */
  async function handlePublishAllToBucket(kind: 'skills' | 'tools'): Promise<void> {
    try {
      const mirrors = kind === 'skills' ? cachedSkillMirrors : cachedToolMirrors
      const mirror = mirrors.find((each) => each.enabled === true && each.publish === true)
      if (mirror === undefined) {
        throw new Error(
          `No bucket folder is marked "Publish new … here" for ${kind === 'skills' ? 'skills' : 'Python tools'}.`,
        )
      }
      const target = targetById(cachedS3, mirror.connectionId)
      if (target === undefined || target.readOnly === true) {
        throw new Error('That connection is unusable or read-only, so nothing can be uploaded.')
      }

      const dir = await managedFolderFor(kind)
      if (dir === undefined || dir.length === 0) throw new Error(noFolderMessage(kind))

      const suffix = kind === 'skills' ? '.md' : '.py'
      let entries: string[] = []
      try {
        entries = (await fs.readdir(dir)).filter(
          (entry) => !entry.startsWith('.') && entry.toLowerCase().endsWith(suffix),
        )
      } catch {
        entries = []
      }
      if (entries.length === 0) {
        /*
         * "Nothing there" and "that folder does not exist" are different news, and only one
         * of them means you are looking in the wrong place.
         */
        const exists = await fs
          .stat(dir)
          .then(() => true)
          .catch(() => false)
        ui.showInfo(
          exists
            ? `Nothing in ${dir} to upload.`
            : `${dir} does not exist yet, so there is nothing to upload.`,
        )
        return
      }

      const confirmed = await ui.showActionMessage(
        `Upload ${String(entries.length)} file(s) to ${target.label}: ${entries.slice(0, 12).join(', ')}` +
          `${entries.length > 12 ? ', and more' : ''}.`,
        'Upload',
        'info',
      )
      if (!confirmed) return

      const failed: string[] = []
      let uploaded = 0
      for (const entry of entries) {
        try {
          await uploadToS3({
            target,
            ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
            relative: entry,
            contents: await fs.readFile(path.join(dir, entry)),
          })
          uploaded += 1
        } catch (error) {
          // Each on its own, so one locked file does not cost the rest - `handleSyncS3`'s rule.
          failed.push(`${entry} (${error instanceof Error ? error.message : String(error)})`)
        }
      }

      const line = `${String(uploaded)} uploaded.${failed.length > 0 ? ` Failed: ${failed.join('; ')}.` : ''}`
      if (failed.length > 0) ui.showWarning(line)
      else ui.showInfo(line)
      await postS3()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** One tool's source, so the chat can show it before anybody approves it. */
  async function handleRequestPythonToolSource(name: string): Promise<void> {
    try {
      if (!isValidToolName(name)) throw new Error(`"${name}" is not a valid tool name.`)
      for (const candidate of python.toolDirectories()) {
        const attempt = path.join(candidate, toolFileName(name))
        try {
          post({ type: 'pythonToolSource', name, source: await fs.readFile(attempt, 'utf8') })
          return
        } catch {
          // Next folder. A tool lives in exactly one of them.
        }
      }
      post({ type: 'pythonToolSource', name, problem: 'The file could not be found.' })
    } catch (error) {
      post({
        type: 'pythonToolSource',
        name,
        problem: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Approves several, after the chat has shown their sources.
   *
   * §13's requirement is that a human sees the source once, not that they press a button per file
   * — so a bulk action is legitimate exactly when the code was on screen, which is what the card
   * enforces by rendering every source before this can be reached.
   */
  async function handleApprovePythonTools(names: readonly string[]): Promise<void> {
    try {
      const problems: string[] = []
      /** Keyed by tool, so the row that failed can say why rather than a toast saying it once. */
      const perTool: Record<string, string> = {}
      let approved = 0
      /*
       * Deduplicated, because the panel lists one row per *file* and the same tool can sit in
       * two folders. Approving always records against the first folder holding it, so a repeated
       * name is the same act twice - and counting it twice reported "2 tool(s) approved" for one
       * tool, which is the sort of number somebody checks against the list and finds wrong.
       */
      for (const name of [...new Set(names)]) {
        const problem = await approveOnePythonTool(name)
        if (problem === undefined) approved += 1
        else {
          problems.push(problem)
          perTool[name] = problem
        }
        post({ type: 'pythonApprovalProgress', name, approved: problem === undefined })
      }

      await python.refresh()
      await postPython()
      /*
       * Posted every time, including when empty - that is what clears a stale reason from a row
       * that has since been fixed and approved. A message only sent on failure would leave the
       * last failure's text under a tool that is now fine.
       */
      post({ type: 'pythonApprovalProblems', problems: perTool })

      const summary = `${String(approved)} tool(s) approved.`
      if (problems.length === 0) ui.showInfo(summary)
      else ui.showWarning(`${summary} ${problems.join('; ')}.`)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Records a "no" against the bytes a tool has right now.
   *
   * **Deletes nothing.** A decline is a judgement made in a second and people make them by
   * mistake, so the file stays where it is and this entry is what hides it — which makes
   * `restorePythonTool` free, with nothing to fetch again. Pinned to the hash, so a version the
   * team publishes later comes back for review on its own: the earlier "no" was about code that
   * is no longer what is on offer.
   */
  async function handleDeclinePythonTools(names: readonly string[]): Promise<void> {
    try {
      const { config } = await configManager.load()
      const declined = { ...(config.python?.declinedTools ?? {}) }

      let recorded = 0
      for (const name of names) {
        if (!isValidToolName(name)) continue
        for (const candidate of python.toolDirectories()) {
          try {
            const source = await fs.readFile(path.join(candidate, toolFileName(name)), 'utf8')
            declined[name] = hashSource(source)
            recorded += 1
            break
          } catch {
            // Next folder.
          }
        }
      }

      await configManager.save('user', {
        ...config,
        python: { ...(config.python ?? {}), declinedTools: declined },
      })
      {
        const latest = (await configManager.load()).config
        await configurePython(latest)
      }
      await python.refresh()
      await postPython()
      ui.showInfo(
        `${String(recorded)} tool(s) declined. They are still on disk — restore one in Settings → Python.`,
      )
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Undoes a decline. The file never went anywhere, so this only removes the entry that hid it. */
  async function handleRestorePythonTool(name: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const declined = { ...(config.python?.declinedTools ?? {}) }
      delete declined[name]

      await configManager.save('user', {
        ...config,
        python: { ...(config.python ?? {}), declinedTools: declined },
      })
      {
        const latest = (await configManager.load()).config
        await configurePython(latest)
      }
      await python.refresh()
      await postPython()
      ui.showInfo(`"${name}" is back, waiting to be approved.`)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleApprovePythonTool(name: string): Promise<void> {
    try {
      if (!isValidToolName(name)) throw new Error(`"${name}" is not a valid tool name.`)

      /*
       * Searched across every folder, not just the writable one.
       *
       * A tool mirrored from a bucket arrives with no registry entry, so it is listed as
       * unapproved and this is the button that fixes it — approving into `toolsDir` instead would
       * write an entry in a folder that does not hold the file, and the tool would stay
       * unapproved with a registry claiming otherwise. Each folder keeps its own `.registry.json`,
       * which is what makes approvals per-machine and a synced change refuse itself.
       */
      const onDisk = async (candidate: string): Promise<boolean> => {
        try {
          await fs.stat(candidate)
          return true
        } catch {
          return false
        }
      }
      let dir: string | undefined
      let filePath = ''
      for (const candidate of python.toolDirectories()) {
        const attempt = path.join(candidate, toolFileName(name))
        if (await onDisk(attempt)) {
          dir = candidate
          filePath = attempt
          break
        }
      }
      if (dir === undefined) {
        throw new Error(`No file for "${name}" was found in any configured tools folder.`)
      }

      const source = await fs.readFile(filePath, 'utf8')
      const described = await python.describe(name, filePath)
      if (described === undefined) {
        throw new Error(
          `"${name}" could not be loaded, so it was not approved. Fix the file and try again.`,
        )
      }

      await approveTool(dir, name, source, described)
      await python.refresh()
      await postPython()
      ui.showInfo(`py__${name} approved as it stands now.`)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * The bucket mirror a skill folder belongs to, when it is one.
   *
   * Matched on the folder rather than carried around with the skill, because `mirrorFolder` is
   * deterministic — the same connection and prefix always give the same path — so the mapping is
   * a computation rather than a second piece of state that could disagree with the search path.
   */
  function mirrorForDir(sourceDir: string | undefined): {
    mirror: (typeof cachedSkillMirrors)[number]
    localDir: string
  } | undefined {
    if (sourceDir === undefined) return undefined
    const wanted = path.resolve(sourceDir).toLowerCase()
    for (const mirror of cachedSkillMirrors) {
      if (mirror.enabled !== true) continue
      const localDir = mirrorFolder({
        storageDir: mirrorRoot,
        connectionId: mirror.connectionId,
        kind: 'skills',
        ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
      })
      // Case-folded, per §16: Windows hands the same folder back spelled two ways.
      if (path.resolve(localDir).toLowerCase() === wanted) return { mirror, localDir }
    }
    return undefined
  }

  /** How the tab describes a skill's bucket, or undefined when it did not come from one. */
  function bucketFor(
    sourceDir: string | undefined,
  ): { label: string; canDelete: boolean; reason?: string } | undefined {
    const found = mirrorForDir(sourceDir)
    if (found === undefined) return undefined
    const target = targetById(cachedS3, found.mirror.connectionId)
    if (target === undefined) {
      // Named rather than omitted: a skill that is plainly from a bucket, with no way to act on
      // it and nothing saying why, reads as the feature being broken.
      return { label: found.mirror.connectionId, canDelete: false, reason: 'its connection is unusable' }
    }
    if (target.readOnly === true) {
      return { label: target.label, canDelete: false, reason: 'the connection is read-only' }
    }
    return { label: target.label, canDelete: true }
  }

  /**
   * What deleting a bucket skill would remove. Lists; changes nothing.
   *
   * The literal keys, because this is the one destructive act in `s3/` and a count would be a
   * description of what is about to happen rather than the thing itself (invariant 8).
   */
  async function handlePreviewBucketSkillDelete(name: string, sourceDir: string): Promise<void> {
    const fail = (error: string): void => {
      post({ type: 'bucketSkillDeletePlan', name, sourceDir, label: '', keys: [], error })
    }
    try {
      const found = mirrorForDir(sourceDir)
      if (found === undefined) {
        fail('That skill did not come from a bucket, so there is nothing to delete there.')
        return
      }
      const target = targetById(cachedS3, found.mirror.connectionId)
      if (target === undefined) {
        fail(`The connection "${found.mirror.connectionId}" is unusable — check its key in Settings.`)
        return
      }
      if (target.readOnly === true) {
        fail(`${target.label} is configured read-only, so nothing can be deleted from it.`)
        return
      }

      const keys = await skillKeysInBucket({
        target,
        ...(found.mirror.prefix !== undefined ? { prefix: found.mirror.prefix } : {}),
        name,
      })
      post({ type: 'bucketSkillDeletePlan', name, sourceDir, label: target.label, keys })
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }

  /**
   * Removes a skill from its bucket, and then the local mirrored copy.
   *
   * **In that order, and the local half is not optional.** The sync never deletes (see
   * `s3/sync.ts`, which explains why), so a skill removed from the bucket and left on disk would
   * keep loading, keep being indexed, and keep appearing in the tab for ever — with the bucket
   * saying it is gone. That is the worst of both: the colleague's copy vanishes and yours does not.
   *
   * The local removal is best-effort and reported rather than thrown. The authoritative copy is
   * already gone by then, and failing the whole operation over a locked file would say the delete
   * did not happen when it did.
   */
  async function handleDeleteSkillFromBucket(
    name: string,
    sourceDir: string,
    keys: string[],
  ): Promise<void> {
    try {
      const found = mirrorForDir(sourceDir)
      if (found === undefined) {
        throw new Error('That skill did not come from a bucket, so there is nothing to delete there.')
      }
      const target = targetById(cachedS3, found.mirror.connectionId)
      if (target === undefined) {
        throw new Error(`The connection "${found.mirror.connectionId}" is unusable — check its key in Settings.`)
      }

      const result = await removeSkillFromBucket({
        target,
        ...(found.mirror.prefix !== undefined ? { prefix: found.mirror.prefix } : {}),
        name,
        keys,
      })

      // Both layouts, because either could be what was there. `force` so the one that was not
      // present is not an error.
      let localProblem: string | undefined
      try {
        await fs.rm(path.join(found.localDir, `${name}.md`), { force: true })
        await fs.rm(path.join(found.localDir, name), { recursive: true, force: true })
      } catch (error) {
        localProblem = error instanceof Error ? error.message : String(error)
      }

      await postSkills()

      const parts = [`Removed ${String(result.removed.length)} object(s) from ${target.label}.`]
      if (result.failed.length > 0) {
        parts.push(
          `${String(result.failed.length)} could not be removed: ${result.failed
            .map((failure: { key: string; problem: string }) => `${failure.key} (${failure.problem})`)
            .join('; ')}`,
        )
      }
      /*
       * Reported rather than swallowed. A key refused here means the request did not match what
       * the preview computed — stale, or malformed — and silently deleting fewer objects than the
       * user agreed to would leave them believing the skill was gone.
       */
      if (result.rejected.length > 0) {
        parts.push(`${String(result.rejected.length)} were not this skill's and were left alone.`)
      }
      if (localProblem !== undefined) {
        parts.push(`The bucket copy is gone, but the local copy could not be removed: ${localProblem}`)
      }

      if (result.failed.length > 0 || localProblem !== undefined) ui.showWarning(parts.join(' '))
      else ui.showInfo(parts.join(' '))
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleDeleteSkillFile(name: string): Promise<void> {
    try {
      if (skillsDir === undefined) return
      // Same name rule the tool uses, so a hand-typed name cannot escape the directory.
      if (!isValidSkillName(name)) throw new Error(`"${name}" is not a valid skill name.`)

      /*
       * Only the write folder can be deleted from. The extras are shared or reference
       * material, and one person's assistant must not be able to remove a file everyone
       * else depends on.
       *
       * Said explicitly rather than left to `force: true`, which would report success while
       * deleting nothing — the skill would still be listed afterwards and the user would have
       * no idea why.
       */
      const existing = skills.find((skill) => skill.name === name)
      if (
        existing !== undefined &&
        existing.sourceDir !== undefined &&
        existing.sourceDir !== skillsDir &&
        // The user's own skills are theirs to delete.
        !samePath(existing.sourceDir, personalSkillsDir)
      ) {
        throw new Error(
          `"${name}" lives in ${existing.sourceDir}, which is a read-only skills folder. Delete the file there, or remove the folder in Settings.`,
        )
      }

      const from = existing?.sourceDir !== undefined && samePath(existing.sourceDir, personalSkillsDir) ? existing.sourceDir : skillsDir
      await fs.rm(path.join(from, skillFileName(name)), { force: true })
      await postSkills()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  const builtinTools = createDefaultToolRegistry()
  builtinTools.register(createReadToolResultTool(truncationStore))

  // Files read via read_file this session; write_to_file/apply_diff check this before
  // touching an existing file. Session-scoped, so it lives alongside the conversation.
  const readFiles = new Set<string>()
  /** When each read file was read - see `tools/readStamps.ts`. Cleared with `readFiles`. */
  const readStamps = new Map<string, string>()
  /** Files this task's edit tools changed, for a per-chat rollback in a shared codebase. */
  const changeLedger = services.changeLedger !== undefined ? new ChangeLedger(services.changeLedger.file, services.changeLedger.chat) : undefined
  // Each file this chat's tools change also goes to the codebase's shared ledger (Fire Code's chat tabs).
  const changedFiles = new RecordedChanges(changeLedger)
  const denylist = new PathDenylist()
  /** Certificates are re-read every request; without this the same warning would repeat. */
  const warnedExpiries = new Set<string>()

  /**
   * The Claude CLI expert, detected once per configured path. Spawning `claude --version`
   * on every turn would be wasteful, and the answer only changes when the user installs it
   * or edits the path.
   */
  let expertCli: ClaudeCliInfo | undefined
  let expertCliPath: string | undefined

  /**
   * Detects the Claude CLI once per configured path, and tells the Agents tab when it has.
   *
   * **One owner**, because there were two and they disagreed about when to run. The old one only
   * probed when `expert.enabled` was true — correct while the expert *was* the feature, and wrong
   * the moment Agents offered Claude as one choice among several: somebody who had never switched
   * the old feature on was told Claude was absent on a machine where it is installed. That is
   * exactly how it was reported.
   *
   * Probing is still not something that happens at startup. It happens when something asks — a
   * turn that needs the expert, or the Agents tab being opened — which is the same "panel open is
   * a signal of intent" rule §11 applies to MCP. `claude --version` is a local process that costs
   * nothing and spends nothing.
   */
  async function detectCli(configured: string): Promise<ClaudeCliInfo> {
    if (expertCli !== undefined && expertCliPath === configured) return expertCli
    expertCliPath = configured
    expertCli = await detectClaudeCli(configured)
    if (!expertCli.available) logger.warn('expert unavailable', expertCli.reason ?? '')
    /*
     * Pushed because detection is asynchronous and the panel asked before it finished.
     *
     * The Agents tab requests its state when it mounts, which is before any process has been
     * spawned and answered, so its first answer always says Claude is absent. Without this
     * nothing ever corrects it.
     */
    void postAgents()
    return expertCli
  }

  async function resolveExpert(config: LightCodeConfig): Promise<ClaudeCliInfo | undefined> {
    // Nothing is spawned for a *turn* unless the user turned it on (§13's opt-in posture). The
    // Agents tab probes on its own account, because being opened is the request.
    if (config.expert?.enabled !== true) return undefined
    const detected = await detectCli(config.expert.path ?? 'claude')
    return detected.available ? detected : undefined
  }

  /**
   * Messages typed while a turn is running. Held host-side rather than in the webview
   * because the loop consumes them mid-turn, and the webview can be destroyed and rebuilt
   * at any moment (it is whenever the view is hidden).
   */
  /**
   * Typed while a turn was running, waiting to be folded in.
   *
   * Entries rather than strings. It held only text, so a screenshot pasted into a message sent
   * mid-turn was dropped on the way in — the words arrived and the picture they were about did
   * not, which from the outside reads as the model ignoring what it was shown.
   */
  let queuedMessages: { text: string; images?: ImageAttachmentInput[] }[] = []

  /**
   * Reactions not yet delivered, by the panel's key for the message.
   *
   * Held here rather than in the panel because the webview can be torn down and rebuilt at any
   * moment, and a reaction that vanished with it would be feedback the user believes was given.
   * Delivered with the next user message, or at the next step of a running turn — never as a
   * turn of its own, which would spend a request on a thumbs-up.
   */
  const pendingReactions = new Map<string, MessageReaction>()

  function postPendingFeedback(): void {
    post({ type: 'pendingFeedback', keys: [...pendingReactions.keys()] })
  }

  /** Takes every pending reaction, for one delivery. */
  function takeReactions(): MessageReaction[] {
    if (pendingReactions.size === 0) return []
    const taken = [...pendingReactions.values()]
    pendingReactions.clear()
    postPendingFeedback()
    return taken
  }

  /** Never trust a quote's length from the panel: the host decides what reaches the model. */
  function boundedQuote(quote: MessageQuote | undefined): MessageQuote | undefined {
    if (quote === undefined || typeof quote.excerpt !== 'string' || quote.excerpt.trim().length === 0) return undefined
    return { excerpt: clipQuote(quote.excerpt), source: quote.source === 'reasoning' ? 'reasoning' : 'message' }
  }

  function postQueued(): void {
    post({
      type: 'queued',
      // A count, not the attachments: the composer only needs to say one is there, and sending
      // the bytes back for something already on screen would be waste.
      messages: queuedMessages.map((entry) => ({
        text: entry.text,
        ...(entry.images !== undefined && entry.images.length > 0
          ? { images: entry.images.length }
          : {}),
      })),
    })
  }

  let activeAbortController: AbortController | undefined
  /** The task's rollback point — the snapshot taken before its first edit. */
  let taskCheckpoint: Checkpoint | undefined

  /**
   * The task being worked on. Created lazily on the first user message, so merely opening
   * the panel never leaves an empty task in the history list.
   *
   * Remembered in `workspaceState` rather than in memory, so reloading the window or
   * restarting VS Code reopens the conversation that was in progress rather than the most
   * recent one — those differ the moment the user reopens an older task.
   */
  const ACTIVE_TASK_KEY = 'lightCode.activeTaskId'
  let activeTaskId: string | undefined = services.workspaceState.get(ACTIVE_TASK_KEY)
  /**
   * The plan the user set for the open chat.
   *
   * Held here and saved with the task, so reopening a conversation from history reopens what it
   * was for. A restored chat whose assistant had forgotten the plan would be worse than no plan:
   * the user would believe it was still bound by something it had never been told.
   */
  let activePlan: string | undefined
  /**
   * How far through the plan this chat is, keyed by checkpoint id.
   *
   * Beside the plan rather than derived from the transcript: "step 3 is done" is something the
   * assistant reports, and nothing in the message history states it in a form that could be read
   * back reliably. What is *not* stored here is the steps themselves — those are parsed from the
   * plan text on demand, so there is only ever one plan.
   */
  let activePlanProgress: PlanProgress = {}
  let activeTaskCreatedAt = Date.now()

  /** The plan's steps with their progress, as the panel and the protocol want them. */
  function planViews(): CheckpointView[] {
    return checkpointViews(activePlan, activePlanProgress)
  }

  function postPlanProgress(): void {
    post({ type: 'planProgress', checkpoints: planViews() })
  }

  /**
   * Replaces the plan, from either side: the user's editor or an approved `update_plan`.
   *
   * One function because the two must behave identically — progress pruned to the steps that
   * still exist, the task saved at once, and both the plan and the progress reposted. Written
   * twice, one of them would eventually forget the pruning and the panel would report a step
   * that is no longer in the plan as done.
   */
  /**
   * Whether a changed plan starts new work, asked of the decision model when the rule in `startsNewWork` says it does
   * not (a plan rewritten for another task while the old one was half done). Only ever adds a fresh start; without a
   * decision model, the rule alone decides as before.
   */
  async function newWorkByDecisionModel(previous: string | undefined, next: string | undefined): Promise<boolean> {
    if (cachedDecision?.profileId === undefined || cachedDecision.newTopics === false) return false
    if (previous === undefined || next === undefined || previous === next) return false
    const threshold = cachedDecision.loopThreshold ?? DEFAULT_LOOP_THRESHOLD
    const decision = await askDecisionModel('New topic', newWorkQuestion(previous, next), (d) => {
      const yes = d.probabilities?.['yes']
      return yes !== undefined && yes >= threshold ? 'new work: loops start again' : 'a revision: loops kept'
    })
    const yes = decision?.probabilities?.['yes']
    return decision?.ok === true && yes !== undefined && yes >= threshold
  }

  async function applyPlan(next: string | undefined): Promise<void> {
    const trimmed = next?.slice(0, PLAN_LIMIT).trim()
    const nextPlan = trimmed !== undefined && trimmed.length > 0 ? trimmed : undefined
    /*
     * A new topic in a chat that follows a strategy is a new run of that strategy (asked for: "each new topic should
     * respect that strategy"). Its loops start again, or the second topic would find the first one's back-and-forth
     * rounds used up and be refused. What passed between the specialists is kept - it is the chat's record.
     */
    if (activeStrategy !== undefined && (startsNewWork(activePlan, activePlanProgress, nextPlan) || (await newWorkByDecisionModel(activePlan, nextPlan)))) {
      strategyProgress = {}
      strategyLastRole = undefined
      resetHandOvers()
      void postStrategies()
    }
    activePlan = nextPlan
    activePlanProgress = pruneProgress(activePlan, activePlanProgress)
    /*
     * Saved immediately rather than at the end of the next turn.
     *
     * Somebody who sets a plan and then closes the window has still set a plan, and a plan that
     * survives only if you happen to send a message is one people would stop trusting after the
     * first time it vanished.
     */
    await persistActiveTask()
    post({ type: 'plan', plan: activePlan ?? '' })
    postPlanProgress()
  }

  /**
   * What the role-prompt tools are given.
   *
   * Writes through `saveAgents`, the same function the Agents tab uses, so a prompt changed from
   * the chat and one changed in Settings cannot end up doing different things — the reload and
   * the repost of the panel come with it for free. One owner, as everywhere else here.
   */
  const rolePromptAccess: RolePromptAccess = {
    list: () =>
      knownRoles(cachedAgentDefinitions).map((role) => ({
        role,
        name: roleInfo(role, cachedAgentDefinitions).name,
        assigned: cachedTeam.some((agent) => agent.role === role),
        edited: cachedAgentRoles?.[role]?.prompt !== undefined,
      })),
    current: (role) => {
      if (!isAgentRole(role, cachedAgentDefinitions)) return undefined
      return cachedAgentRoles?.[role]?.prompt ?? defaultPromptFor(role, cachedAgentDefinitions)
    },
    fallback: (role) =>
      isAgentRole(role, cachedAgentDefinitions)
        ? defaultPromptFor(role, cachedAgentDefinitions)
        : undefined,
    details: (role) => {
      if (!isAgentRole(role, cachedAgentDefinitions)) return undefined
      const info = roleInfo(role, cachedAgentDefinitions)
      return {
        id: role,
        name: info.name,
        summary: info.summary,
        prompt: cachedAgentRoles?.[role]?.prompt ?? info.prompt,
        // What a reset restores. `info.prompt` is the definition's for a custom role and the
        // shipped text for a built-in one, in both cases ignoring any edit on top.
        originalPrompt: info.prompt,
        usesTools: cachedAgentRoles?.[role]?.tools ?? info.usesTools,
        custom: cachedAgentDefinitions.some((definition) => definition.id === role),
      }
    },
    remove: async (role) => {
      await handleDeleteCustomRole(role)
    },
    create: async (role) => {
      // Through the same handler the tab uses, so the id rules, the cap and the error wording are
      // written once. A second validation path is a second set of rules to drift apart.
      await handleSaveCustomRole(role)
    },
    capacity: () => ({ used: cachedAgentDefinitions.length, limit: CUSTOM_ROLE_LIMIT }),
    save: async (role, prompt) => {
      await saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        const existing = roles[role] ?? { kind: 'profile' as const }
        if (prompt === undefined) {
          // Cleared rather than stored empty, so "reset to default" and "the user wrote nothing"
          // cannot both exist and mean different things to different readers.
          const rest = { ...existing }
          delete rest.prompt
          roles[role] = rest
        } else {
          roles[role] = { ...existing, prompt }
        }
        return { ...current, roles }
      })
    },
  }

  /**
   * What `update_plan` and `plan_progress` are given.
   *
   * The tools hold no state of their own: they are a door onto this closure, the same shape
   * `ask_agent` already uses. A tool that kept its own copy of the plan would be a second answer
   * to "what is the plan", and the first thing to disagree with the system prompt.
   */
  const planAccess: PlanAccess = {
    current: () => activePlan,
    save: async (nextPlan) => {
      await applyPlan(nextPlan)
    },
    mark: async (index, status) => {
      const updated = markCheckpoint(activePlan, activePlanProgress, index, status)
      if (updated === undefined) {
        const total = planViews().length
        return {
          ok: false,
          reason:
            total === 0
              ? 'There is no plan set for this conversation, so there is nothing to report against.'
              : `There is no step ${String(index)}. The plan has ${String(total)} steps, numbered 1 to ${String(total)}.`,
        }
      }
      activePlanProgress = updated
      await persistActiveTask()
      postPlanProgress()
      const views = planViews()
      return {
        ok: true,
        summary: `Step ${String(index)} is now ${status}. ${progressSummary(views)} steps complete.`,
      }
    },
  }

  async function setActiveTaskId(id: string | undefined): Promise<void> {
    activeTaskId = id
    await services.workspaceState.set(ACTIVE_TASK_KEY, id)
  }

  function post(message: HostToUiMessage): void {
    // Only conversation traffic is withheld — see `backgroundMessages.ts` for why this is a
    // deny list rather than the allow list it started as.
    if (backgroundRun && isTranscriptMessage(message.type)) {
      // Withheld from the screen, never from the record: an error here is the run failing, and
      // dropping it recorded a failed run as a success with nothing to say why.
      if (message.type === 'error') backgroundRunErrors.push(message.message)
      return
    }
    transport.post(message)
  }

  /** True while a scheduled run is using the conversation, so the UI is not written to. */
  let backgroundRun = false
  /** Errors a scheduled run raised while its conversation was hidden. See `post`. */
  let backgroundRunErrors: string[] = []

  /**
   * True while the *user's* turn is in flight.
   *
   * Distinct from `activeAbortController`, which a scheduled turn also sets. A schedule must
   * not start on top of someone who is mid-conversation, and this is the only thing that can
   * tell the two apart.
   */
  let userTurnRunning = false
  /*
   * A chat turn is between its start and its end-of-turn save (`agent/resume.ts`). Saved as `turnRunning`, so a
   * task reopened with it set was cut off. Separate from `userTurnRunning`, which is still true when that save runs.
   */
  let turnInFlight = false
  /** Automatic resumes after a crash, in a row, for the open task. Reset when a turn finishes. */
  let crashResumes = 0
  /** The reopened task was cut off mid-turn; consumed once, at start-up. */
  let restoredInterruptedTurn = false
  /**
   * The user's turn as a promise, and whether it has already told the panel it is done.
   *
   * `done` is posted from inside the turn, which then still saves the chat and tidies up. A press
   * in that gap - New chat with a handoff, straight after a reply - found the turn "still running"
   * and was refused for a reply the user could see had finished. Found by the handoff test failing
   * only on a loaded machine, which widens the gap.
   */
  let userTurnSettled: Promise<void> | undefined
  let userTurnWindingDown = false

  /** Set while a scheduled run is in flight, so a user message can wait for it rather than interleave. */
  let scheduledRunInFlight: Promise<void> | undefined
  /*
   * What a nested call from a Python tool needs, captured when a turn starts.
   *
   * The manager is built once, at bridge construction, but a nested call has to run against the
   * *current* turn's context — its abort signal, its read set, its session variables. Holding
   * them here is what lets one long-lived callback serve every turn without the manager knowing
   * anything about turns.
   */
  let pythonNestedContext: ToolExecutionContext | undefined
  /** False during an unattended run: nobody is there to approve a nested call. */
  let pythonNestedCallsAllowed = false

  /**
   * Approvals are keyed by workspace path but stored user-side (invariant 5) — a repo
   * must not be able to grant itself permissions via `.lightcode/config.json`.
   */
  /*
   * Scanned wide, shown narrow. The fetch limit is high enough that ranking has something to
   * choose from in a large repository, and bounded because this runs on every keystroke.
   */
  const MENTION_SCAN_LIMIT = 2000
  const MENTION_RESULT_LIMIT = 30

  /**
   * What the *currently running* schedule may call, or undefined in a chat.
   *
   * The tool registry — and the one `search_docs` inside it — is built before the run knows it
   * is a scheduled one, so this is read per call rather than captured. Set as a scheduled run
   * starts and cleared in its `finally`, alongside the conversation and task state the run
   * already snapshots and restores.
   */
  let scheduleToolAccess: ((toolName: string) => boolean) | undefined

  const approvalsKey = projectRoot ?? '__no_workspace__'

  /**
   * Finds this workspace's approvals however its path happens to be spelled.
   *
   * Approvals are stored under the workspace path, and on Windows the same folder legitimately
   * arrives as `d:\project` or `D:\project` depending on how the window was opened — with or
   * without a trailing separator, too. A JSON object key is an exact string, so the same
   * workspace could look like a different one between sessions and every "always allow" the
   * user had granted would silently stop applying. §16 is explicit that path comparison on
   * Windows must be case-insensitive; this is that rule reaching the one place that stored a
   * path as a key rather than comparing it.
   *
   * Reading tolerantly rather than rewriting the file: a rename on load would be a write on
   * every start, and two windows open on the same workspace would race to do it.
   */
  function comparableApprovalsKey(key: string): string {
    // `path.resolve` also drops a trailing separator, which is the other way one workspace
    // ends up with two spellings. The placeholder is left alone: resolving it would make the
    // key depend on the process's working directory, which is not stable between sessions.
    return key === '__no_workspace__' ? key : normalizeForComparison(path.resolve(key))
  }

  function approvalsFrom(
    stored: Record<string, WorkspaceApprovals> | undefined,
  ): WorkspaceApprovals {
    if (stored === undefined) return {}
    const exact = stored[approvalsKey]
    if (exact !== undefined) return exact
    const wanted = comparableApprovalsKey(approvalsKey)
    for (const [key, value] of Object.entries(stored)) {
      if (comparableApprovalsKey(key) === wanted) return value
    }
    return {}
  }
  // Cached so the policy gate can answer synchronously mid-turn without re-reading config.
  let cachedApprovals: WorkspaceApprovals = {}
  /** The risky-command rules in force: the user's, plus the built-in list unless switched off. */
  let cachedRiskyCommands: readonly RiskyCommandRule[] = riskyCommandRules()
  /** The safe-command lists, as configured. Whether they *apply* is the mode's business. */
  let cachedSafeCommands: { extra?: string[]; builtin?: boolean } = {}
  /**
   * The user's own rules, as written, for the panel that edits them.
   *
   * Separate from the two caches above because those are *resolved* — `cachedRiskyCommands` has
   * the built-in list already merged in, so showing it would offer somebody forty entries of ours
   * to delete and then save back as theirs.
   */
  let cachedCommandRules: CommandRules = {}
  /**
   * Which command-line tools this machine has, probed once.
   *
   * Once rather than per turn: it is a dozen filesystem lookups, the answer does not change
   * while the window is open, and it lands in the cached system-prompt prefix - which §12 needs
   * to be byte-stable for the session. Re-probing could make the prefix differ between turns
   * for no reason at all.
   */
  let probedTools: CommandToolset | undefined
  const commandToolset = (): CommandToolset => (probedTools ??= detectCommandTools())
  /** Mirrors config so the loop and the settings message agree without re-reading. */
  let cachedMaxIterations = 25
  let cachedAutoCompact = false
  let cachedAutoHandoff = false
  let cachedUnlimitedSteps = false
  let cachedComposerCompletion = false
  /** Settings → Agents → Decision model, and the label of its profile when one is set up and usable. */
  let cachedDecision: DecisionModelSettings | undefined
  /** Settings → Search → Reranker: the model when one is set up and usable, with its settings. */
  let cachedReranker: { model: RerankerModel; settings: RerankerSettings; label: string } | undefined
  let cachedDecisionLabel: string | undefined
  /** The mode of the turn running now: role suggestions are made in Agent team only. */
  let turnModeId: string | undefined
  /** This chat: what the decision model picks for each request - skills, tools or both. Saved with the chat, carried on. */
  let chatPicks: SkillToolPicks | undefined
  /** The suggestion being worked out for the chat box; a newer request stops it. */
  let completionAbort: AbortController | undefined
  /** Set by a turn that stopped at the context limit; the handoff starts once that turn has finished. */
  let handoffAtLimit = false
  let cachedStallSeconds = DEFAULT_STALL_SECONDS
  let cachedRetries = DEFAULT_RETRIES
  // Mirrors packages/ui's DEFAULT_ACCENT. Duplicated rather than imported because core
  // must not depend on the UI package; the UI is authoritative and this is only the value
  // sent before the user has chosen one.
  let cachedAccentColor = '#22C55E'
  /** Undefined until the user chooses; the browser then follows its own setting. */
  let cachedTheme: 'system' | 'light' | 'dark' | undefined
  /**
   * The stored appearance block, whole. `save` merges at the top level only, so each handler writing `ui` must carry the
   * keys it is not changing - rebuilding the block from the colours alone would erase the fonts.
   */
  function uiBlock(): NonNullable<LightCodeConfig['ui']> {
    return {
      accentColor: cachedAccentColor,
      expertColor: cachedExpertColor,
      ...(cachedTheme === undefined ? {} : { theme: cachedTheme }),
      ...(cachedFont.family !== undefined ? { fontFamily: cachedFont.family } : {}),
      ...(cachedFont.codeFamily !== undefined ? { codeFontFamily: cachedFont.codeFamily } : {}),
      ...(cachedFont.size !== undefined ? { fontSize: cachedFont.size } : {}),
    }
  }
  /** The chosen fonts and text size (`ui.fontFamily`, `ui.codeFontFamily`, `ui.fontSize`). */
  let cachedFont: { family?: string; codeFamily?: string; size?: number } = {}
  /**
   * The global tool timeout in seconds, when one is set.
   *
   * The fallback for every kind of tool: a per-tool limit wins, then a per-server one, then this.
   * It exists because "everything here is slow" is a property of the environment — a machine on a
   * slow network, a workbook on a share — rather than of any one tool, and there was nowhere to
   * say it once.
   */
  let cachedToolTimeoutSeconds: number | undefined
  /** Per-tool limits from `tools.timeouts`, keyed by the name the model calls. */
  let cachedToolTimeouts: Record<string, number> | undefined

  /** Whether a tool's limit is its own, rather than inherited from a server or the global one. */
  function ownTimeout(name: string): boolean {
    const target = timeoutTargetFor(name, mcpConfigs)
    return target.kind === 'mcp'
      ? mcpConfigs[target.server]?.toolTimeouts?.[target.tool] !== undefined
      : cachedToolTimeouts?.[target.name] !== undefined
  }

  /** One resolution, used by the loop and reported to the Tools tab, so they cannot disagree. */
  function toolTimeout(name: string): number | undefined {
    return timeoutForTool(name, {
      perTool: cachedToolTimeouts,
      global: cachedToolTimeoutSeconds,
      mcpServers: mcpConfigs,
    })
  }
  let cachedExpertColor = '#D97757'
  let cachedExpertLimits: ExpertLimits = {}
  /** The stored assessment, so the briefing can carry it without a config read per turn. */
  let cachedAssessment: JuniorAssessment | undefined
  /**
   * A ceiling for this chat only, overriding the configured default.
   *
   * Cleared with the task, like the spend it governs. One hard task deserving a bigger budget
   * is a real need; a raised ceiling that silently outlives it is a limit nobody set.
   */
  /**
   * Everything the expert has said in this task, kept so it can be re-read for nothing.
   *
   * Task-scoped like the session and the spend: advice about one piece of work is not advice
   * about the next, and offering it there would be worse than not having it.
   */
  /**
   * The Excel/Outlook helper, built on first use and never before.
   *
   * Constructing it spawns PowerShell, which is exactly the sort of thing section 11 says must
   * not happen because a panel opened. Enabling the feature registers the tools; calling one is
   * what starts the process.
   */
  let officeBridge: OfficeBridge | undefined
  function office(): OfficeBridge {
    officeBridge ??= new OfficeBridge({
      storageDir,
      logger,
      // Read per request, so raising the limit applies to the next call rather than after a
      // restart — which matters most when someone is raising it *because* a call just timed out.
      timeoutMs: () =>
        cachedToolTimeoutSeconds === undefined ? undefined : cachedToolTimeoutSeconds * 1000,
    })
    return officeBridge
  }

  let expertAdvice: ExpertConsultationRecord[] = []
  let taskExpertLimits: ExpertLimits | undefined
  /** The expert's estimate for this task, cleared with it. */
  let taskExpertEstimate: ExpertEstimate | undefined
  /** Non-empty while the junior is being assessed, for the progress line in the tab. */
  let assessmentStep: string | undefined

  function effectiveExpertLimits(): ExpertLimits {
    return taskExpertLimits ?? cachedExpertLimits
  }
  /**
   * Directories tools may read outside the workspace — a network share of logs, typically.
   *
   * Refreshed per turn with everything else, so adding one in Settings takes effect on the
   * next message rather than needing a reload.
   */
  let cachedReadRoots: string[] = []
  /** Language-server settings, read with the rest of the config. */
  let cachedLsp: LspSettings = {}
  /**
   * Diagnostics: the host's own (VS Code), or language servers started here (Node host, Fire Code,
   * PyCharm). Absent otherwise, and then neither the tool nor the after-edit report exists.
   */
  const anyDiagnostics: DiagnosticsProvider | undefined =
    services.diagnostics ??
    (services.languageServers === true && workspaceRoot !== undefined
      ? new LspManager(workspaceRoot, () => cachedLsp, storageDir, services.logSink)
      : undefined)

  /*
   * A JupyterHub codebase (`jupyter/`): the workspace is a copy of hub folders. Built once, with the
   * token read from the secret store on every call and TLS from the one resolver (§10), so a
   * replaced token or certificate applies at once.
   */
  /*
   * TLS for a hub connection, from the one resolver (§10). Shared by this codebase's own hub and by
   * the hubs `hub_browse` reaches beside it.
   */
  const hubTls = async (spec: JupyterHubSpec | undefined): Promise<TlsOptions | undefined> => {
    const { config } = await configManager.load()
    return resolveConnectionTls({
      ...(config.tls !== undefined ? { global: config.tls } : {}),
      connection: {
        ...(spec?.caFile !== undefined ? { caFile: spec.caFile } : {}),
        ...(spec?.rejectUnauthorized !== undefined ? { rejectUnauthorized: spec.rejectUnauthorized } : {}),
      },
      ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
      ...(config.tls?.passphraseRef !== undefined ? { passphrase: await secrets.get(config.tls.passphraseRef) } : {}),
      onPaths: (paths) => {
        void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(() => undefined)
      },
    })
  }
  const hub =
    services.jupyterHub !== undefined && workspaceRoot !== undefined
      ? createHubRuntime({
          spec: services.jupyterHub,
          root: workspaceRoot,
          http: httpClient,
          token: () => secrets.get(services.jupyterHub?.tokenRef ?? ''),
          tls: () => hubTls(services.jupyterHub),
        })
      : undefined
  /** Every hub `hub_browse` may look around: this codebase's own, then those of the codebases beside it. */
  const siblingHubClients = (services.siblingHubs ?? []).map(({ name, spec }) => ({
    name,
    spec,
    label: `${name}'s hub (${spec.user}@${hostLabel(spec.url)}${spec.server !== undefined ? `, server ${spec.server}` : ''})`,
    client: new JupyterClient(httpClient, spec, () => secrets.get(spec.tokenRef), () => hubTls(spec)),
  }))
  const browsableHubs: BrowsableHub[] = [
    ...(hub !== undefined ? [{ name: 'this', label: `${hub.label}, this codebase's hub`, client: hub.client }] : []),
    ...siblingHubClients.map(({ name, label, client }) => ({ name, label, client })),
  ]
  /*
   * The other codebases' hubs, for hub_run and hub_inspect with `hub` (asked for: inspect the libraries on another
   * codebase's named server). A kernel of this session's own on each, started only when first used and shut down
   * with the session - that codebase's chat and kernel are never touched.
   */
  const otherHubs: OtherHub[] = siblingHubClients.map(({ name, label, client, spec }) => ({ name, label, kernel: new KernelSession(client, spec.kernel) }))
  // A hub copy cannot see the hub's libraries, so "import could not be resolved" is always wrong there.
  const diagnosticsProvider: DiagnosticsProvider | undefined =
    hub !== undefined && anyDiagnostics !== undefined ? withoutMissingImports(anyDiagnostics) : anyDiagnostics
  let hubSyncTimer: ReturnType<typeof setInterval> | undefined
  let hubSyncStartup: ReturnType<typeof setTimeout> | undefined
  /** Fetches what changed on the hub now and every few minutes; never replaces a local change. */
  function startHubSync(): void {
    if (hub === undefined) return
    const run = (): void => {
      hub.mirror
        .pull()
        .then((result) => {
          const changed = result.fetched.length + result.removed.length + result.conflicts.length
          if (changed > 0 || result.failed.length > 0) logger.info('JupyterHub sync', describePull(result))
        })
        .catch((error: unknown) => logger.warn('JupyterHub sync failed', String(error)))
    }
    hubSyncStartup = setTimeout(run, 1_000)
    hubSyncTimer = setInterval(run, (hub.spec.syncMinutes ?? 5) * 60_000)
  }

  /**
   * Paths approved for this session only.
   *
   * "Allow once" means once per session, not once per call. A model reading the same log twice
   * would otherwise prompt twice, and a user clicking through repeats stops reading them —
   * which is how an approval prompt becomes a rubber stamp.
   */
  const sessionPathGrants = new Set<string>()

  /**
   * Asks whether a path outside every allowed root may be read.
   *
   * Goes through the same gate as a tool approval, so the prompt, the denial path and "always
   * allow" all behave as they do everywhere else. The preview shows the **resolved** path,
   * which is the ground truth invariant 8 asks for — the model's argument may be relative, or
   * a symlink pointing somewhere else entirely.
   */
  async function requestPathAccess(realPath: string): Promise<boolean> {
    const key = normalizeForComparison(realPath)
    if (sessionPathGrants.has(key)) return true

    const id = `path-${String(Date.now())}-${String(Math.random()).slice(2, 8)}`
    pendingPathApprovals.set(id, realPath)
    try {
      const decision = await userGate.requestApproval({
        id,
        // Named as what it is rather than as a tool: the user is granting access to a place,
        // and calling it `read_file` would make "always allow" read as something much wider.
        toolName: 'read a file outside the workspace',
        group: 'read',
        alwaysScope: 'folder',
        preview: {
          kind: 'text',
          text: [
            'The assistant wants to read a file outside this workspace:',
            '',
            realPath,
            '',
            'Allow reads only — it cannot write here whatever you choose.',
          ].join('\n'),
        },
      })
      if (decision !== 'approve') return false
      sessionPathGrants.add(key)
      return true
    } finally {
      pendingPathApprovals.delete(id)
    }
  }

  /** Which approval ids are path requests, so "always allow" knows to remember a folder. */
  const pendingPathApprovals = new Map<string, string>()

  /**
   * Forms the assistant is waiting on, by request id.
   *
   * Parked exactly as an approval is, and for the same reason: the turn genuinely cannot
   * continue until a person answers. Every path out of a turn settles these — a dismissal, a
   * cancelled turn, a disposed bridge — because a promise nobody will ever resolve is a turn
   * that hangs with no error and nothing to click.
   */
  const pendingForms = new Map<string, (answer: FormAnswer) => void>()
  /** The fields each pending form asked for, so the reply is coerced against them. */
  const pendingFormFields = new Map<string, readonly FormField[]>()

  function settleAllForms(): void {
    for (const resolve of pendingForms.values()) resolve({ submitted: false, values: {} })
    pendingForms.clear()
    pendingFormFields.clear()
  }

  async function requestForm(request: AskUserFormParams): Promise<FormAnswer> {
    const id = `form-${String(Date.now())}-${String(Math.random()).slice(2, 8)}`
    const answer = new Promise<FormAnswer>((resolve) => {
      pendingForms.set(id, resolve)
    })
    pendingFormFields.set(id, request.fields)
    post({
      type: 'formRequest',
      id,
      title: request.title,
      ...(request.description !== undefined ? { description: request.description } : {}),
      fields: request.fields,
    })
    try {
      return await answer
    } finally {
      pendingForms.delete(id)
      pendingFormFields.delete(id)
    }
  }

  /**
   * Turns a submitted form into typed values, refusing anything that does not fit its field.
   *
   * The form validates too, and that is for the user — but what reaches the model has to be
   * right regardless of what arrived over the bridge. An unanswered required field or a number
   * box holding letters comes back as a dismissal with the reason, not as a plausible value.
   */
  function answerFromResponse(
    fields: readonly FormField[],
    values: Record<string, string | boolean | string[]>,
  ): FormAnswer {
    const coerced: Record<string, FormValue> = {}
    for (const field of fields) {
      const result = coerceFormValue(field, values[field.name])
      if ('error' in result) {
        logger.warn(`form field rejected: ${result.error}`)
        return { submitted: false, values: {} }
      }
      coerced[field.name] = result.value
    }
    return { submitted: true, values: coerced }
  }

  /**
   * What the expert has cost since this task was opened.
   *
   * Scoped to the task rather than persisted, and the UI says so. Reconstructing a resumed
   * task's historical spend would mean parsing dollar figures back out of stored result text
   * — brittle, and wrong the moment that wording changes. A number that is *definitely* "this
   * session, this task" beats one that is quietly incomplete.
   *
   * `consultations` counts every attempt including failures; `usd` totals only the ones the
   * CLI priced, so `unpriced` records the gap rather than letting the total imply it is
   * complete when it is not.
   */
  /**
   * Every search the model ran this session.
   *
   * In memory and bounded. Retrieval is the one part of the product whose failures are quiet
   * — a search that returns confident neighbours for a query it misunderstood looks exactly
   * like one that worked — so the queries have to be visible somewhere to be judged at all.
   */
  const searchLog = new SearchLog(50, () =>
    post({ type: 'searchLog', entries: [...searchLog.list()] }),
  )

  let expertSpend = { usd: 0, consultations: 0, unpriced: 0, keepAlives: 0 }

  /**
   * The expert's conversation for the current task.
   *
   * Scoped to the task, not the workspace: consultations about one piece of work should build
   * on each other, and consultations about an unrelated task should not drag that history
   * along -- it would be paid for on every future call and would confuse the answer.
   */
  let expertSessionId: string | undefined

  function resetExpertSpend(): void {
    expertSpend = { usd: 0, consultations: 0, unpriced: 0, keepAlives: 0 }
    expertSessionId = undefined
    /*
     * A new task means a new session, so there is nothing left to keep warm. Without this the
     * timer would go on refreshing a session id that has just been discarded — spending on a
     * cache nothing will ever read.
     */
    stopKeepAlive()
    // Left in place: since a raised ceiling is now saved as the standing default, clearing it
    // here would make the next chat disagree with what the Expert tab says the budget is.
    expertAdvice = []
    taskExpertLimits = undefined
    taskExpertEstimate = undefined
    postExpertSpend()
  }

  function postExpertSpend(): void {
    const limits = effectiveExpertLimits()
    const usage = expertBudgetUsage(expertSpend, limits)
    post({
      type: 'expertSpend',
      ...expertSpend,
      ...(usage === undefined ? {} : { usage }),
      ...(checkExpertBudget(expertSpend, limits).allowed ? {} : { exhausted: true }),
      maxSpendUsd: limits.maxSpendUsd ?? 0,
      maxConsultations: limits.maxConsultations ?? 0,
      overridden: taskExpertLimits !== undefined,
      ...(taskExpertEstimate === undefined ? {} : { estimate: taskExpertEstimate }),
    })
  }

  /**
   * The durable record behind the savings figures, one JSON object per line.
   *
   * **Lines, not a JSON array.** An array means read-modify-write on every consultation, which
   * is precisely the shape that corrupted `config.json` (§15) — and this file is written from
   * inside a turn, where a cancelled run is normal rather than exceptional. An append is one
   * write, and a torn final line costs one event because every other line still parses.
   *
   * Held in memory as well, so the three windows can be summarised without a read per request.
   */
  const expertEventsPath = path.join(storageDir, 'expert-events.jsonl')
  let expertEvents: ExpertEvent[] | undefined
  /**
   * Set when a Junior-mode turn begins, cleared the moment the expert is consulted.
   *
   * So it is still true at the end only for a turn the cheap model handled alone — which is
   * exactly the turn worth counting.
   */
  let juniorTurnWithoutExpert = false

  async function loadExpertEvents(): Promise<ExpertEvent[]> {
    if (expertEvents !== undefined) return expertEvents
    try {
      const raw = await fs.readFile(expertEventsPath, 'utf8')
      const parsed: ExpertEvent[] = []
      for (const line of raw.split('\n')) {
        if (line.trim().length === 0) continue
        try {
          parsed.push(JSON.parse(line) as ExpertEvent)
        } catch {
          // One unreadable line — an interrupted append — must not cost the whole history.
        }
      }
      expertEvents = pruneEvents(parsed)
    } catch {
      expertEvents = []
    }
    return expertEvents
  }

  function appendExpertEvent(event: ExpertEvent): void {
    void (async () => {
      try {
        const events = await loadExpertEvents()
        events.push(event)
        await fs.mkdir(path.dirname(expertEventsPath), { recursive: true })
        await fs.appendFile(expertEventsPath, `${JSON.stringify(event)}\n`, 'utf8')
      } catch (error) {
        // A lost metric is not worth interrupting a turn over.
        logger.warn(`could not record expert spend: ${String(error)}`)
      }
    })()
  }

  function recordConsultation(info: { costUsd?: number; isError: boolean }): void {
    // This turn is no longer one the expert never saw.
    juniorTurnWithoutExpert = false
    expertSpend.consultations += 1
    if (info.costUsd !== undefined) expertSpend.usd += info.costUsd
    else expertSpend.unpriced += 1
    postExpertSpend()

    /*
     * `resumed` is read from whether a session existed *before* this call, which is what
     * decides whether a cold start was paid for. Taken from the id rather than from the mode,
     * because a resumed session is the thing that actually saved the money.
     */
    appendExpertEvent({
      at: Date.now(),
      kind: 'consultation',
      ...(info.costUsd !== undefined ? { usd: info.costUsd } : {}),
      resumed: expertSessionId !== undefined,
    })

    /*
     * What this plan does about pricing, learned from the answer rather than asked for.
     *
     * A failed consultation says nothing: it can return without a cost because it never got far
     * enough to have one, which is not the same as a plan that never prices anything.
     *
     * Written once. Re-writing config on every consultation would churn the file and its watcher
     * for a fact that does not change.
     */
    if (info.isError) return
    const learned = info.costUsd !== undefined
    if (cachedReportsCost === learned) return
    cachedReportsCost = learned
    void configManager
      .load()
      .then(async ({ config }) => {
        await configManager.save('user', {
          ...config,
          expert: { ...config.expert, reportsCost: learned },
        })
        await postExpert()
      })
      .catch(() => {
        // Not worth surfacing: the meter is already accurate for this session, and the only cost
        // of failing to persist is learning it again next time.
      })
  }
  let cachedModeId: string | undefined

  /** Rebuilt on every settings load, so a profile change reaches the next turn. */
  let cachedCodeGenerator: CodeGenerator | undefined
  /** Resolved with the rest of settings, so changing the profile takes effect on the next turn. */
  /**
   * The specialists, resolved once per settings load.
   *
   * Held rather than recomputed per call because the mode guidance and the tool both need the
   * same answer, and two resolutions of "who is the reviewer" would be two chances to disagree.
   */
  let cachedTeam: ResolvedAgent[] = []
  let cachedTeamGuidance: string | undefined
  let cachedAgentRoles: NonNullable<LightCodeConfig['agents']>['roles']
  let cachedAgentDefinitions: CustomRoleDefinition[] = []
  /**
   * Whether anything is counting what a consultation costs.
   *
   * Read by the prompt and by `ask_expert`'s description, so the advice about spending appears
   * only where there is spending to manage — telling a model to ration an unmetered gateway makes
   * it ask fewer questions for no benefit.
   */
  let cachedBudgetMatters = false
  /** Undefined means the defaults; an empty array means the user cleared the list. */
  let cachedMentionExcludes: string[] | undefined
  /** Undefined until a consultation has told us. See `recordConsultation`. */
  let cachedReportsCost: boolean | undefined
  /** Set while a measurement is running, so the panel can say what it is doing. */
  let measuringStep: string | undefined
  let cachedPricing: ExpertPricing | undefined
  let cachedKeepAlive = false
  let cachedProgrammingProfileId: string | undefined
  /** Mirrors config, because the registry is built synchronously and cannot await a load. */
  let cachedOffice: { excel?: boolean | undefined; outlook?: boolean | undefined; teams?: boolean | undefined } = {}
  /** The Atlassian blocks as last loaded, so the tool registry can decide without a file read. */
  let cachedConfluence: LightCodeConfig['confluence'] = undefined
  let cachedJira: LightCodeConfig['jira'] = undefined
  let cachedBitbucket: LightCodeConfig['bitbucket'] = undefined
  let cachedJenkins: LightCodeConfig['jenkins'] = undefined
  let cachedAutosys: LightCodeConfig['autosys'] = undefined
  /** Mirrors `mail`, for the same reason. */
  let cachedMail: MailIndexConfig = {}
  let cachedDatasets: DatasetConfig[] = []
  /**
   * Buckets this install can reach, rebuilt whenever settings are loaded.
   *
   * Cached rather than passed down, like the datasets above: building a client needs a secret,
   * which is async, and `currentToolRegistry` is synchronous on purpose so the tool block stays
   * byte-stable for a whole turn (§12).
   */
  let cachedS3: ResolvedS3 = { targets: [], problems: [] }
  /*
   * Names and counts for the system prompt, refreshed with the settings rather than read per
   * request: the prompt is built every turn and hitting the disk for every dataset each time
   * would be a file read per turn for something that changes on a timer.
   */
  let datasetSummaryForPrompt: { name: string; records: number }[] = []
  let cachedPythonEnabled = false
  const mailStore = new MailStore(storageDir)
  /** Set while a sync or prune runs, so two cannot overlap on one mailbox. */
  let mailBusy = false
  let mailTimer: ReturnType<typeof setInterval> | undefined
  /**
   * A stop switch per kind of index.
   *
   * Separate controllers rather than one, because these run independently: cancelling a mail
   * sync must not abort a codebase index that happens to be running, and a shared controller
   * would do exactly that while looking correct.
   */
  const indexingAborts = new Map<string, AbortController>()

  /** Starts a cancellable run, replacing any previous controller for that kind. */
  function beginIndexing(kind: string): AbortSignal {
    indexingAborts.get(kind)?.abort()
    const controller = new AbortController()
    indexingAborts.set(kind, controller)
    return controller.signal
  }

  function endIndexing(kind: string): void {
    indexingAborts.delete(kind)
  }

  /** Reports what a long run is doing. `running: false` is what clears the bar. */
  function reportIndexing(
    kind: IndexingKind,
    phase: string,
    extra: { done?: number; total?: number; detail?: string; running?: boolean } = {},
  ): void {
    post({
      type: 'indexingProgress',
      kind,
      phase,
      running: extra.running ?? true,
      ...(extra.done !== undefined ? { done: extra.done } : {}),
      ...(extra.total !== undefined ? { total: extra.total } : {}),
      ...(extra.detail !== undefined ? { detail: extra.detail } : {}),
    })
  }
  let mailLastResult: string | undefined

  /** Whether `look_at_image` is offered: a vision model is set and the chat model cannot see images (loadSettings). */
  let cachedVisionTool = false
  /** Whether a vision model is set at all: specialists get `look_at_image` then, and attached images are saved. */
  let cachedVisionSet = false
  async function loadSettings(): Promise<LightCodeConfig> {
    const { config } = await configManager.load()
    cachedApprovals = approvalsFrom(config.approvals)
    cachedRiskyCommands = riskyCommandRules(config.commands)
    // Reported to the panel exactly as stored, so what is shown is what the approval path reads.
    cachedCommandRules = config.commands ?? {}
    cachedSafeCommands = {
      ...(config.commands?.safe !== undefined ? { extra: config.commands.safe } : {}),
      ...(config.commands?.builtinSafe !== undefined
        ? { builtin: config.commands.builtinSafe }
        : {}),
    }
    cachedCodeGenerator = codeGeneratorFor(config)
    // look_at_image is offered only when a vision model is set and the chat model cannot see images itself.
    cachedVisionSet = visionModelFrom(config) !== undefined
    cachedVisionTool = (() => {
      if (!cachedVisionSet) return false
      try {
        const active = resolveActiveProfile(config)
        return !resolveModelCapabilities(active.model, active.modelCapabilities).supportsVision
      } catch {
        return false
      }
    })()

    /*
     * The team is resolved from config plus what was detected, in one place.
     *
     * `expertCli?.available` rather than "is a path configured": a role assigned to Claude on a
     * machine where it is not installed must report as unavailable rather than be offered and
     * fail, which is the rule every other tool here follows.
     */
    const teamContext = {
      config: config.agents,
      profiles: (config.profiles ?? []).map((profile) => ({
        id: profile.id,
        label: profile.label,
      })),
      cliAvailable: expertCli?.available === true,
    }
    cachedTeam = resolveTeam(teamContext)
    /*
     * The raw blocks as well as the resolved team, because the role-prompt tools need two things
     * `ResolvedAgent` deliberately loses: whether a prompt is the *user's* or the default (the
     * resolved one is just a string either way), and the roles that exist but nobody has been
     * assigned to. Refreshed here so there is one moment when all of it becomes current.
     */
    cachedAgentRoles = config.agents?.roles
    cachedAgentDefinitions = config.agents?.definitions ?? []
    cachedTeamGuidance = config.agents?.teamGuidance
    cachedBudgetMatters = budgetMatters(teamContext)
    cachedProgrammingProfileId = config.programmingProfileId
    cachedOffice = config.office ?? {}
    cachedConfluence = config.confluence
    cachedJira = config.jira
    cachedBitbucket = config.bitbucket
    cachedJenkins = config.jenkins
    cachedAutosys = config.autosys
    cachedMail = config.mail ?? {}
    cachedDatasets = config.datasets ?? []
    /*
     * Resolved here so the tools, the skills sync and the Python tools sync all see the same
     * answer — three features resolving their own credentials would be three chances to get the
     * endpoint or the prefix subtly different.
     */
    cachedS3 = await resolveS3({
      config: config.s3,
      http: httpClient,
      secrets,
      /*
       * Through the one global resolver, so a corporate root certificate reaches S3 exactly as it
       * reaches the gateway and the vector store. §10: do not add another place to configure a CA.
       */
      tls: await resolveConnectionTls({
        ...(config.tls !== undefined ? { global: config.tls } : {}),
        ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
        onPaths: (paths) => {
          void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(() => undefined)
        },
      }),
    })
    cachedPythonEnabled = config.python?.dynamicTools === 'on'
    datasetSummaryForPrompt = await Promise.all(
      cachedDatasets.map(async (dataset) => ({
        name: dataset.name,
        records: (await new DatasetStore(storageDir, dataset.id).load()).length,
      })),
    )
    cachedModeId = config.modeId
    cachedMaxIterations = config.maxIterations ?? 25
    cachedAutoCompact = config.autoCompact === true
    cachedAutoHandoff = config.autoHandoff === true
    cachedUnlimitedSteps = config.unlimitedSteps === true
    cachedComposerCompletion = config.composerCompletion === true
    cachedDecision = config.decisionModel
    cachedReranker = rerankerFrom(config)
    // The web chat's saved capture: read here so the Chrome server is withheld from the agent from the first message.
    await loadWebChat()
    cachedDecisionLabel = decisionModelFrom(config)?.label
    cachedStallSeconds = config.connection?.stallSeconds ?? DEFAULT_STALL_SECONDS
    cachedRetries = config.connection?.retries ?? DEFAULT_RETRIES
    cachedAccentColor = config.ui?.accentColor ?? '#22C55E'
    cachedTheme = config.ui?.theme
    cachedFont = {
      ...(config.ui?.fontFamily !== undefined ? { family: config.ui.fontFamily } : {}),
      ...(config.ui?.codeFontFamily !== undefined ? { codeFamily: config.ui.codeFontFamily } : {}),
      ...(config.ui?.fontSize !== undefined ? { size: config.ui.fontSize } : {}),
    }
    cachedToolTimeoutSeconds = config.tools?.timeoutSeconds
    cachedToolTimeouts = config.tools?.timeouts
    cachedExpertColor = config.ui?.expertColor ?? '#D97757'
    /*
     * The assessment that applies to the model now in the junior seat, chosen from everything
     * assessed rather than read from one slot. `allAssessments` owns the older single-field
     * shape, so this never has to know which shape the file is in.
     *
     * Tolerant of there being no profile at all, which `resolveActiveProfile` reports by
     * throwing. Every setting on this screen loads through here, so letting that escape means a
     * fresh install - the one state where nothing is configured yet - cannot open its settings.
     */
    const junior = ((): { model: string; label?: string } | undefined => {
      try {
        return resolveActiveProfile(config)
      } catch {
        return undefined
      }
    })()
    cachedAssessment =
      junior === undefined
        ? undefined
        : assessmentFor(allAssessments(config.expert ?? {}), junior.model, junior.label ?? junior.model)
    cachedReportsCost = config.expert?.reportsCost
    cachedPricing = config.expert?.pricing
    cachedKeepAlive = config.expert?.keepAlive === true
    // Switched off mid-task, the timer goes with it rather than waiting for its next tick.
    if (!cachedKeepAlive) stopKeepAlive()
    cachedExpertLimits = {
      ...(config.expert?.maxSpendUsd !== undefined
        ? { maxSpendUsd: config.expert.maxSpendUsd }
        : {}),
      ...(config.expert?.maxConsultations !== undefined
        ? { maxConsultations: config.expert.maxConsultations }
        : {}),
    }
    cachedMentionExcludes = config.filesystem?.excludeFromMentions
    cachedLsp = config.lsp ?? {}
    cachedReadRoots = (config.filesystem?.readRoots ?? [])
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
    cachedAttribution = { author: indexOwner(config), project: projectName(config, workspaceRoot) }
    cachedUsage = config.usage
    cachedUsageChoice = chooseUsageStore(config, cachedS3.targets)
    /*
     * Automatic means it starts without being asked: the first time a session sees a usable store,
     * the one-time import of past conversations and the first push run shortly after, not when the
     * first tool happens to be called.
     */
    if (!usageKicked && usageCollectionOn(config, cachedUsageChoice)) {
      usageKicked = true
      setTimeout(() => void pushUsageNow(), 15_000).unref?.()
    }
    // Known before the prompt is built, which cannot wait on a file.
    if (usageCollectionOn(config, cachedUsageChoice)) await profileFresh().catch(() => false)
    cachedSearchScope = config.project?.searchScope ?? 'project'
    localSkillsDir =
      (config.skills?.dir !== undefined ? resolveSkillDir(config.skills.dir) : undefined) ??
      defaultSkillsDir
    skillsDir = localSkillsDir
    extraSkillDirs = (config.skills?.paths ?? [])
      .map(resolveSkillDir)
      .filter((dir): dir is string => dir !== undefined)

    /*
     * A bucket folder joins the search path as one more read-only extra.
     *
     * This is the whole of what "keep skills in S3" changes. Nothing downstream — the loader, the
     * watcher, the tab, the documentation index, team publishing — learns that S3 exists; they see
     * a folder. Which is why indexing stays exactly as configured, as asked.
     *
     * Added whether or not the last sync worked: the files from the previous one are still there
     * and still valid, and dropping them because a refresh failed would take somebody's skills
     * away over a network blip.
     */
    cachedSkillMirrors = config.s3?.skills ?? []
    mirroredSkillsDirs = cachedSkillMirrors
      .filter((mirror) => mirror.enabled === true)
      .map((mirror) =>
        mirrorFolder({
          storageDir: mirrorRoot,
          connectionId: mirror.connectionId,
          kind: 'skills',
          ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
        }),
      )
    /*
     * A bucket folder marked for publishing is where new skills are *saved*, not just copied to.
     *
     * Reported: with a bucket chosen, new skills still appeared under `.lightcode/skills`. They
     * were written there and a copy uploaded, which is what "publish" meant — and not what
     * choosing a bucket to store skills in means to anybody. So the marked folder becomes the
     * writable one, unless a folder was chosen explicitly in `skills.dir`, which still wins.
     *
     * The project folder stays in the search path, read-only, so skills already there keep
     * loading until they are uploaded; the bucket copy wins a name they share.
     */
    const publishSkills = config.skills?.dir === undefined ? publishFolder('skills', cachedSkillMirrors) : undefined
    if (publishSkills !== undefined) {
      skillsDir = publishSkills
      extraSkillDirs.unshift(...(localSkillsDir !== undefined ? [localSkillsDir] : []))
    }
    extraSkillDirs.push(...mirroredSkillsDirs.filter((dir) => !samePath(dir, publishSkills)))

    cachedToolMirrors = config.s3?.tools ?? []
    mirroredToolsDirs = (config.s3?.tools ?? [])
      .filter((mirror) => mirror.enabled === true)
      .map((mirror) =>
        mirrorFolder({
          storageDir: mirrorRoot,
          connectionId: mirror.connectionId,
          kind: 'tools',
          ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
        }),
      )
    /*
     * The team repository's copy, read-only like a bucket folder: your own skills and tools still win a
     * name, an identical copy is silent, and a tool from it still needs approving here (§13).
     */
    const team = teamRepoPlan(config)
    cachedTeamRepoLabel = 'dirs' in team ? `${team.settings.project}/${team.settings.repo} (${team.settings.branch})` : undefined
    if ('dirs' in team) {
      extraSkillDirs.push(team.dirs.skills)
      mirroredToolsDirs.push(team.dirs.tools)
      /*
       * While the team repository is on, new skills are saved in its own folder, outside the project - asked
       * for: they are the team's, not this repository's, and must not land in its git. A folder chosen in
       * skills.dir, or a bucket folder marked "Publish", still wins. The project folder stays readable (and
       * is still committed), so what is already there keeps working.
       */
      if (config.skills?.dir === undefined && publishSkills === undefined) {
        skillsDir = team.own.skills
        extraSkillDirs.unshift(...(localSkillsDir !== undefined ? [localSkillsDir] : []))
      }
    }
    // The user's own skills, right after the save folder: theirs win a name over anything shared.
    if (personalSkillsDir !== undefined) extraSkillDirs.unshift(personalSkillsDir)

    // Starts, stops or restarts the Auditor and the Anti Hallucinator to match; nothing when unchanged.
    void applyObserverSettings(config).catch((error: unknown) => logger.warn(`observers: ${error instanceof Error ? error.message : String(error)}`))
    // The team index, so a write to somebody else's skill or tool is checked from the first turn.
    void resolveTeamStore(config).then((store) => (teamStore = store))
    return config
  }

  /**
   * Says so when a damaged config file was repaired from its backup.
   *
   * Recovery is deliberately not silent. Something wrote a file that could not be read, and a
   * user who is never told will not know a setting they changed just before it happened may
   * have gone with it — nor that the broken copy is still on disk if they want it.
   */
  function announceConfigRecovery(): void {
    const recovery = configManager.takeRecovery()
    if (recovery === undefined) return
    const where =
      recovery.quarantinedTo === undefined
        ? ''
        : ` The damaged file was kept as ${recovery.quarantinedTo}.`
    const message = `Your ${recovery.scope} settings file could not be read and was restored from the last good copy.${where} Anything changed immediately before this may need setting again.`
    logger.warn(message)
    post({ type: 'error', message })
  }

  /**
   * Everything a `settings` message says, built once.
   *
   * There were two of these, constructed separately, and they had already drifted: the theme
   * reached the one sent after saving approvals and not the one sent by `postSettings`, so a
   * theme the user picked was written to disk and reported back as unset. That is the third time
   * this shape has bitten — `hostCapabilities()` and `expertMessageFrom()` exist for the same
   * reason — and the fix is always the same: one constructor, and pass the whole thing.
   *
   * `approvals` is the one part a caller may override, because `saveApprovals` has the new value
   * in hand before the cache is refreshed.
   */
  function settingsMessageFrom(
    approvals: WorkspaceApprovals = cachedApprovals,
  ): Extract<HostToUiMessage, { type: 'settings' }> {
    return {
      type: 'settings',
      modeId: findMode(cachedModeId).id,
      approvals,
      maxIterations: cachedMaxIterations,
      autoCompact: cachedAutoCompact,
      autoHandoff: cachedAutoHandoff,
      unlimitedSteps: cachedUnlimitedSteps,
      composerCompletion: cachedComposerCompletion,
      ...(cachedDecisionLabel !== undefined ? { decisionLabel: cachedDecisionLabel } : {}),
      stallSeconds: cachedStallSeconds,
      retries: cachedRetries,
      accentColor: cachedAccentColor,
      expertColor: cachedExpertColor,
      ...(cachedTheme === undefined ? {} : { theme: cachedTheme }),
      ...(Object.keys(cachedFont).length > 0 ? { font: cachedFont } : {}),
      ...(cachedToolTimeoutSeconds === undefined
        ? {}
        : { toolTimeoutSeconds: cachedToolTimeoutSeconds }),
      readRoots: cachedReadRoots,
      commandRules: cachedCommandRules,
      /*
       * Ground truth, computed here where `%ComSpec%` and PATH exist. The panel cannot work any
       * of this out for itself, and a panel that guessed would be the same mistake the prompt
       * made.
       */
      shell: (() => {
        const resolved = resolveShell(cachedCommandRules.shell)
        const tools = commandToolset()
        return {
          label: resolved.label,
          kind: resolved.kind,
          ...(cachedCommandRules.shell !== undefined
            ? { configured: cachedCommandRules.shell }
            : {}),
          toolsPresent: tools.present,
          toolsMissing: tools.missing,
        }
      })(),
      ...(cachedProgrammingProfileId !== undefined
        ? { programmingProfileId: cachedProgrammingProfileId }
        : {}),
      ...hostCapabilities(),
    }
  }

  async function saveApprovals(next: WorkspaceApprovals): Promise<void> {
    const { config } = await configManager.load()
    await configManager.save('user', { approvals: { ...config.approvals, [approvalsKey]: next } })
    cachedApprovals = next
    post(settingsMessageFrom(next))
  }

  /**
   * The user's command rules, replaced as a whole.
   *
   * **User scope, never workspace** (invariant 5, and `commands` is on that list). A repository
   * able to write here would pre-*disarm* the check rather than pre-approve, and the first
   * anybody would know is a command that never stopped.
   *
   * Written as a whole rather than merged, because a list edited to remove an entry has no other
   * way to say so — a merge would make deletion impossible while looking like it had worked.
   * Empty lists and the default switches are dropped instead of stored, so a file somebody has
   * not touched stays empty rather than filling with the defaults written out.
   *
   * `loadSettings` then re-derives both caches, so the next command is judged by the new rules
   * rather than the next session being — which is when it matters, since the reason anybody edits
   * these is that a command just asked when it should not have, or did not when it should.
   */
  async function handleSetCommandRules(rules: CommandRules): Promise<void> {
    const risky = (rules.risky ?? [])
      .map((rule) => ({
        contains: rule.contains.trim(),
        ...(rule.reason !== undefined && rule.reason.trim().length > 0
          ? { reason: rule.reason.trim() }
          : {}),
        ...(rule.refuse === true ? { refuse: true } : {}),
      }))
      .filter((rule) => rule.contains.length > 0)
    const safe = (rules.safe ?? [])
      .map((prefix) => prefix.trim())
      .filter((prefix) => prefix.length > 0)

    const commands: CommandRules = {
      ...(risky.length > 0 ? { risky } : {}),
      ...(safe.length > 0 ? { safe } : {}),
      // Both default on, so only the switched-off case is worth recording.
      ...(rules.builtinRisky === false ? { builtinRisky: false } : {}),
      ...(rules.builtinSafe === false ? { builtinSafe: false } : {}),
    }

    await configManager.save('user', { commands })
    // Reloads the caches and reports back in one step, so the panel redraws from what was stored
    // rather than from what it sent.
    await postSettings()
  }

  /*
   * What the UI needs to know about the *host*, not the config.
   *
   * Derived from the services it was given rather than declared separately: a host that
   * implements `openWalkthrough` has native onboarding by definition, and one that does not is
   * telling the UI to render its own. Two ways of saying the same thing would eventually
   * disagree, and the failure is a button that does nothing.
   */
  /**
   * A picked file as a mention: workspace-relative with forward slashes, which is how the `@`
   * picker writes them and what the resolver confines; a file outside stays absolute.
   */
  function contextMentionPath(file: string): string {
    if (workspaceRoot === undefined) return file
    const relative = path.relative(workspaceRoot, file)
    return relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative)
      ? relative.split(path.sep).join('/')
      : file
  }

  function hostCapabilities(): {
    nativeGuide: boolean
    guideMediaBase?: string
    allowProgrammingProfile: boolean
    choosesTheme: boolean
    offersOffice: boolean
    exportsSource: boolean
    picksFiles: boolean
    savesFiles: boolean
    strategyInEditor: boolean
    hostModels: boolean
    workspaceBranch?: string
    branchFolderOf?: string
  } {
    return {
      // The branch this window or tab works on, shown under the chat's name; and the repository, when this
      // folder is one of its branch folders (git/worktrees.ts).
      ...(workspaceBranch !== undefined ? { workspaceBranch } : {}),
      ...(projectRoot !== undefined && workspaceRoot !== undefined && projectRoot !== workspaceRoot ? { branchFolderOf: path.basename(projectRoot) } : {}),
      // The GitHub Copilot preset, offered only where VS Code's models can be reached.
      hostModels: services.languageModels !== undefined,
      nativeGuide: ui.openWalkthrough !== undefined,
      exportsSource: services.sourceArchive !== undefined,
      picksFiles: ui.pickContextFiles !== undefined,
      savesFiles: ui.savesFiles === true,
      // The Strategy window opens as an editor tab where the host has one (VS Code).
      strategyInEditor: ui.openStrategyWindow !== undefined,
      /*
       * Whether this host has a theme of its own to follow.
       *
       * VS Code does — the editor's — so offering a light/dark choice there would be a control
       * that fights the editor. A browser does not, and `prefers-color-scheme` follows the
       * browser's own appearance setting rather than the operating system's, so a corporate Edge
       * pinned to light leaves someone with no way to get a dark UI. Derived from the same signal
       * as `nativeGuide`: a host with native onboarding is the host with a native theme.
       */
      choosesTheme: ui.openWalkthrough === undefined,
      /*
       * So the Outlook tab is *absent* rather than present and explaining itself.
       *
       * A tab that exists only to say the feature is not available here teaches that the product
       * is bigger than it is, and it is the first thing anybody clicks. Same rule the tools
       * follow: absent beats present-and-failing.
       */
      offersOffice: officeAvailable(),
      allowProgrammingProfile: services.allowProgrammingProfile === true,
      ...(services.guideMediaBase !== undefined ? { guideMediaBase: services.guideMediaBase } : {}),
    }
  }

  /**
   * Whether Excel, Outlook and the mail index exist in this host.
   *
   * Two questions in one place: is this Windows, and does this host want the feature. They were
   * one question asked in six places, which was fine while the answer was only ever the platform
   * — the moment a second term appeared, six call sites would have had to learn about it, and the
   * one that did not would have left a tab, a timer or a tool behind.
   */
  function officeAvailable(): boolean {
    return officeSupported() && services.offersOffice !== false
  }

  const userGate = new WebviewApprovalGate(post)
  // Policy answers what it can from settings; anything else falls through to the user.
  const approvalGate = new PolicyApprovalGate(
    userGate,
    () => cachedApprovals,
    // Read per request, so a rule added mid-session applies to the next command rather than
    // after a reload - which is when somebody adds one.
    () => cachedRiskyCommands,
    /*
     * Read per request too, and it depends on the **mode** rather than on config alone: switching
     * back from Auto must take the relaxation with it, in the same turn.
     */
    () => ({
      // `cachedModeId` rather than the turn-local mode: this closure outlives any one turn.
      enabled: findMode(cachedModeId).autoApproveSafeCommands === true,
      ...(cachedSafeCommands.extra !== undefined ? { extra: cachedSafeCommands.extra } : {}),
      ...(cachedSafeCommands.builtin !== undefined
        ? { builtin: cachedSafeCommands.builtin }
        : {}),
    }),
  )

  let mcpJson = '{\n  "mcpServers": {}\n}'
  /**
   * Mirrors what is on disk, so the form can edit one entry without reparsing the JSON.
   * Set together with `mcpJson` through `setMcpServersState` — two representations of the
   * same thing, kept in one place because that is exactly what drifts otherwise.
   */
  let mcpConfigs: McpServersConfig = {}

  function setMcpServersState(servers: McpServersConfig): void {
    mcpConfigs = servers
    mcpJson = JSON.stringify({ mcpServers: servers }, null, 2)
  }

  /*
   * What the chat is still getting ready, for the bar over the message box. The parts the warm-up starts are tracked by
   * name; MCP servers are read from the registry - only those still starting with no tools remembered from an earlier
   * session, since a server whose tools are remembered does not hold anything up.
   */
  const startupWaits = new Map<string, number>()
  /** What a part is doing now ("reading <folder>"), shown after its name. */
  const startupDetails = new Map<string, string>()
  function startupStep(label: string, detail: string | undefined): void {
    if (detail === undefined) startupDetails.delete(label)
    else startupDetails.set(label, detail)
    postStartupProgress()
  }
  /** One step that took long enough to matter, named in the log so a slow start can be traced to its cause. */
  function noteSlowStep(step: string, tookMs: number): void {
    if (tookMs >= 2_000) logger.info(`[startup] ${step} took ${(tookMs / 1000).toFixed(1)}s`)
  }
  const mcpStartingSince = new Map<string, number>()
  let lastStartupPosted = ''
  function postStartupProgress(force = false): void {
    const now = Date.now()
    let states: ReturnType<McpRegistry['states_']> = []
    try {
      states = mcp.states_()
    } catch {
      // Not constructed yet: nothing to report for MCP.
    }
    const blocking = new Set(states.filter((state) => state.enabled && state.status === 'connecting' && state.tools.length === 0).map((state) => state.name))
    for (const name of [...mcpStartingSince.keys()]) if (!blocking.has(name)) mcpStartingSince.delete(name)
    for (const name of blocking) if (!mcpStartingSince.has(name)) mcpStartingSince.set(name, now)
    const waiting = [
      ...[...mcpStartingSince].map(([name, since]) => ({ label: `MCP server "${name}" starting`, since })),
      ...[...startupWaits].map(([label, since]) => {
        const full = startupDetails.has(label) ? `${label} - ${startupDetails.get(label) ?? ''}` : label
        // Paths cut to their last two parts on the bar; the whole of it on hover.
        const short = shortenPaths(full)
        return { label: short, since, ...(short !== full ? { full } : {}) }
      }),
    ].sort((a, b) => a.since - b.since)
    const key = JSON.stringify(waiting)
    if (!force && key === lastStartupPosted) return
    lastStartupPosted = key
    post({ type: 'startupProgress', waiting })
  }
  function trackStartup<T>(label: string, work: Promise<T>): Promise<T> {
    startupWaits.set(label, Date.now())
    postStartupProgress()
    return work.finally(() => {
      startupWaits.delete(label)
      startupDetails.delete(label)
      postStartupProgress()
    })
  }

  const mcp = new McpRegistry(
    secrets,
    {
      onStateChanged: () => {
        postMcp()
        postStartupProgress()
        /*
         * The schedule tool picker is built from the live registry, and MCP servers connect
         * seconds *after* the panel opens — the UI asks for schedules once, on mount, so it
         * captured an empty MCP list and never heard again. That is why no MCP tool could be
         * ticked for a schedule. Re-posting on every state change covers connect, disconnect
         * and tools/list_changed alike.
         */
        void postSchedules()
        // Same reasoning: MCP servers connect seconds after the panel opens, so a catalogue
        // fetched once on mount would show an empty list for ever.
        void postTools()
        // And the collector picker, which offers MCP tools too.
        void postDatasetStatus()
        // Fires on connect, disconnect and tools/list_changed — every way the MCP half of
        // the corpus can change. Opening the panel fires several at once, which is what the
        // debounce is for.
        scheduleDocsReindex('MCP tools changed')
      },
    },
    logger,
    () => cachedApprovals.allowedTools ?? [],
    () => cachedToolTimeoutSeconds,
    // Read on every connect rather than cached: a stale answer here is a credential sent to a
    // repository's server, and failing to read the config at all is treated as "yes".
    async (name) => {
      try {
        return (await configManager.load()).workspaceMcpServers.includes(name)
      } catch {
        return true
      }
    },
    // Shared by every chat of a codebase in Fire Code (`codebaseDir`), so a chat starting after a crash or a
    // sleep offers the servers' tools at once instead of waiting for each to start (`mcp/toolCache.ts`).
    fileMcpToolCache(mcpToolCacheFile(services.codebaseDir ?? storageDir)),
    /*
     * HTTP servers go out through Light Code's own client, with the machine's certificate settings (Settings -> Network),
     * the server's own, and the Windows certificate store - the same in VS Code and Fire Code (reported: "unable to
     * verify the first certificate" in Fire Code for a server that worked in VS Code).
     */
    async (_name, server) => {
      if (httpClient.fetchFunction === undefined) return undefined
      const config = await loadSettings()
      const own = (server as { tls?: { caFile?: string; rejectUnauthorized?: boolean } }).tls
      const tls = await resolveConnectionTls({
        ...(config.tls !== undefined ? { global: config.tls } : {}),
        ...(own !== undefined ? { connection: { ...(own.caFile !== undefined ? { caFile: own.caFile } : {}), ...(own.rejectUnauthorized !== undefined ? { rejectUnauthorized: own.rejectUnauthorized } : {}) } } : {}),
        ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
        onPaths: (paths) => {
          void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(() => undefined)
        },
      })
      return httpClient.fetchFunction(tls ?? {})
    },
  )

  function postMcp(): void {
    const servers = mcp.states_()
    const warnings: Record<string, string[]> = {}
    for (const server of servers) warnings[server.name] = mcp.warningsFor(server.name)
    post({
      type: 'mcp',
      servers,
      json: mcpJson,
      warnings,
      configs: mcpConfigs,
      platform: process.platform === 'win32' ? 'win32' : 'posix',
    })
  }

  /**
   * Built-ins plus every enabled MCP tool, rebuilt per turn. MCP tools are ordinary
   * `Tool`s by this point, so mode filtering and the approval gate apply to them with
   * no special-casing.
   */
  /*
   * `http_request`: REST calls to hosts the user named (tools/http.ts has the reasoning). TLS goes through
   * the one resolver (§10: no fifth place for a CA), an Apigee token comes from a provider profile's own
   * strategy, and negotiate goes through Windows' HTTP stack where there is one.
   */
  const httpTool = createHttpTool({
    http: httpClient,
    secret: (name) => secrets.get(name),
    tls: async (files) => {
      const config = (await configManager.load()).config
      const passphraseRef = files.passphraseSecret ?? config.tls?.passphraseRef
      return resolveConnectionTls({
        ...(config.tls !== undefined ? { global: config.tls } : {}),
        connection: {
          ...(files.caFile !== undefined ? { caFile: files.caFile } : {}),
          ...(files.certFile !== undefined ? { certFile: files.certFile } : {}),
          ...(files.keyFile !== undefined ? { keyFile: files.keyFile } : {}),
          ...(files.pfxFile !== undefined ? { pfxFile: files.pfxFile } : {}),
        },
        ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
        ...(passphraseRef !== undefined ? { passphrase: await secrets.get(passphraseRef) } : {}),
        // A key file used for a request is as readable as any other configured one: deny it to the read tools.
        onPaths: (paths) => {
          void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(() => undefined)
        },
      })
    },
    profileAuth: async (nameOrId) => {
      const config = (await configManager.load()).config
      const profiles = config.profiles ?? []
      const profile =
        profiles.find((p) => p.id === nameOrId) ?? profiles.find((p) => p.label.toLowerCase() === nameOrId.toLowerCase())
      if (profile === undefined) {
        return { problem: `No provider profile is called "${nameOrId}". Profiles: ${profiles.map((p) => p.label).join(', ') || 'none'}.` }
      }
      return createAuthStrategy(profile.auth, buildAuthContext(config, profile))
    },
    ...(process.platform === 'win32' ? { negotiate: negotiateRequest } : {}),
    proxy: () => httpToolProxy(),
  })

  function currentToolRegistry(
    expert?: { cli: ClaudeCliInfo; model?: string },
    search?: { client: OpenSearchClient; store: VectorStoreConfig; indexes: string[] },
    codebase?: {
      searcher: VectorSearcher
      embedder: Embedder
      index: string
      connectionLabel: string
    },
    /** Retrieval for `search_docs`, when a store, an embedder and an indexed corpus exist. */
    docs?: { searcher: VectorSearcher; embedder: Embedder; index: string },
    /**
     * Hides MCP and Python schemas from the prompt, reachable through `call_tool` instead
     * (§12). Resolved once per turn like the mode, so the tool block stays byte-stable.
     */
    dispatcher = false,
    /**
     * Keeps skill summaries out of the prompt too, found with `search_docs` instead. Separate
     * from `dispatcher` because it is a separate trade — see `skillRetrievalEnabled`.
     */
    hideSkills = false,
    /**
     * The team's shared skills, when an alias is configured and reachable.
     *
     * Passed in rather than resolved here for the same reason `codebase` is: building it needs
     * an embedder and a connection, both of which are awaited, and this function is synchronous
     * so the tool block stays byte-stable for a whole turn (§12).
     */
    /*
     * The shape is `TeamSkillsOptions` itself rather than a copy of its fields. The copy had
     * already fallen behind — `collection` where the type now says `collections` — which is the
     * failure this project has paid for most, and a structural type is the version of it that
     * cannot happen.
     */
    teamSkills?: TeamSkillsOptions,
    /**
     * Semantic ranking for indexed mail, when a store and embedder exist.
     *
     * Optional in the strong sense: every temporal question — which is most of them — is
     * answered from the fact index alone, so mail search works completely without this. It only
     * reorders what the exact filters already produced.
     */
    mailSemantic?: { searcher: VectorSearcher; embedder: Embedder; collection: string },
    /** Ranking for custom datasets. Absent leaves `search_data` matching on words, which still works. */
    datasetSemanticForTools?: { searcher: VectorSearcher; embedder: Embedder; collection: string },
  ): ToolRegistry {
    const combined = new ToolRegistry()
    for (const tool of builtinTools.list()) combined.register(tool)
    /*
     * MCP and Python tools are the whole reason the dispatcher exists: a few servers can
     * contribute forty tools each, and their schemas sit at the front of every request.
     * Built-ins stay advertised — there are nine, the model needs them constantly, and
     * making it search for `read_file` would be absurd.
     *
     * `dispatchOnly` withholds the *advertisement*, never the capability: the mode filter and
     * the approval gate still apply exactly as before, because the loop unwraps `call_tool`
     * before either of them runs.
     */
    // The web chat's Chrome server is Light Code's own once the web chat is set up: the agent never gets its tools.
    // Only the server chosen for the web chat is withheld; any other Chrome server stays as the user had it.
    const chrome = webChatServer()
    mcp.reserve(chrome !== undefined ? [chrome] : [])
    for (const tool of mcp.enabledTools()) combined.register(tool, { dispatchOnly: dispatcher })
    // Offered only while the web chat's Chrome DevTools MCP server is connected, never on a shared server.
    if (chrome !== undefined && webChatFile !== undefined && cachedWebChat !== undefined) combined.register(createAskWebChatTool(webChatTool))
    // Images for a chat model that cannot see them, read by the vision model (vision/vision.ts).
    if (cachedVisionTool) combined.register(lookAtImageTool)
    /*
     * Python tools are adapted into the ordinary Tool interface, exactly as MCP tools are.
     * That is the design choice that matters: the loop, the approval gate and mode filtering
     * treat py__* like execute_command, with no special-casing upstream — so a model-authored
     * tool is approval-gated for free.
     *
     * The split is deliberate. The user's *generated* tools grow without bound, so they are
     * what the dispatcher hides. The three tools for *creating* them never grow, and hiding
     * those produced a reported failure: asked for a tool, the model wrote a plain .py file in
     * the workspace root, because `write_to_file` was advertised and `create_python_tool` was
     * not. A capability the model has to search for is one it will sometimes not search for.
     */
    for (const tool of python.managementTools()) combined.register(tool)
    /*
     * The doctor, offered whenever Python tools are. It is `read` and changes nothing, so it
     * costs a description and can save a scheduled sync failing at three in the morning for a
     * reason nobody would connect to the file they wrote last week.
     */
    if (cachedPythonEnabled) {
      combined.register(
        createCheckCollectorTool({
          has: (name) => combined.get(name) !== undefined,
          run: async (name, args) => {
            const tool = combined.get(name)
            if (tool === undefined) throw new Error(`No tool called ${name}.`)
            const result = await tool.execute(args as never, {} as never)
            if (result.isError === true) throw new Error(String(result.content))
            try {
              return JSON.parse(typeof result.content === 'string' ? result.content : '')
            } catch {
              // Returned as-is so the diagnosis can say "a string of N characters", which is
              // exactly the finding when somebody returned a report instead of records.
              return result.content
            }
          },
        }) as unknown as Parameters<typeof combined.register>[0],
      )
    }
    for (const tool of python.generatedTools())
      combined.register(tool, { dispatchOnly: dispatcher })
    /*
     * The two plan tools, always registered and always *advertised*.
     *
     * They used to follow the dispatcher, on the argument that hiding them cost nothing because
     * the plan guidance names them both. Reported from real use, and the argument was wrong in
     * the one place it mattered most: agent team mode opens by telling the model to propose the
     * expert's plan with `update_plan`, and with the dispatcher on that tool is not in the list
     * it can see. So it was instructed to call something invisible while `write_to_file` sat
     * right there — and it wrote the plan into a file, which looks like progress and is not. The
     * user had to stop it and say so.
     *
     * Naming a tool in guidance and hiding it from the tool block are not compatible. Being
     * reachable through `search_docs` is not the same as being reachable: it asks the model to
     * notice an absence, infer indirection, and spend a step on it, which is exactly what a model
     * under instruction to get on with the plan will not do.
     *
     * §12 permits this outright. What it forbids is the advertised set *varying* — and always
     * present is the most stable thing there is, strictly more stable than conditioning on the
     * dispatcher. The price is two tool definitions in every session, which against a plan
     * silently written to a file is not a price worth haggling over.
     *
     * Registered unconditionally rather than only when a plan exists, for the original reason:
     * making the registry a function of whether a plan is set would put the plan into the tool
     * block, which is the one thing §12 rules out.
     */
    combined.register(createUpdatePlanTool(planAccess))
    combined.register(createPlanProgressTool(planAccess))

    /*
     * Changing what a specialist is, from the chat.
     *
     * `dispatchOnly` like the plan tools: this is wanted in the rare conversation where somebody
     * says "the reviewer is too soft", and paying for two descriptions at the front of every
     * prompt to serve that would be the wrong trade (§12). The user asks in words; the dispatcher
     * finds it.
     */
    combined.register(createReadRolePromptTool(rolePromptAccess), { dispatchOnly: dispatcher })
    combined.register(createUpdateRolePromptTool(rolePromptAccess), { dispatchOnly: dispatcher })
    combined.register(createCreateRoleTool(rolePromptAccess), { dispatchOnly: dispatcher })
    combined.register(createDeleteRoleTool(rolePromptAccess), { dispatchOnly: dispatcher })
    // Offered whenever a folder is open. Unlike Python tools these need no interpreter —
    // a skill is markdown, so the only prerequisite is somewhere to put it.
    /*
     * Registered always, not only for schedules. An interactive session rarely needs it — the
     * user is already reading the reply — and the description says so; but a scheduled run is
     * built from this same registry, and a run that could not report would be pointless.
     */
    if (diagnosticsProvider !== undefined) combined.register(getDiagnosticsTool)
    combined.register(httpTool)
    // Only while collecting: there is nowhere to record the details otherwise.
    if (usageCollecting()) combined.register(recordUserProfileTool, { dispatchOnly: dispatcher })
    // The statistics themselves, for metrics the dashboard does not draw - only where there are any.
    // Advertised, not dispatch-only: "which skills do we use most" does not look like a reason to go searching
    // for a tool. With a documentation index it is offloaded like any family (tools/offload.ts).
    if (usageCollecting()) combined.register(usageStatsTool)
    // The Auditor's record, for analysis later - wherever there is one, whether or not it is still recording.
    if (auditRecordExists) combined.register(readAuditTool)
    // Fire Code's parallel file tools, where the host ships the helper.
    if (services.fastFs !== undefined) {
      for (const tool of createFastFsTools(services.fastFs, fastFsOps, { readResult: (handle) => truncationStore.read(handle, 0, Number.MAX_SAFE_INTEGER) }))
        combined.register(tool)
      // The quants' libraries in a pool of Python processes (no GIL between them); needs the helper's pool.
      if (fastFsOps === undefined || fastFsOps.has('pypool')) {
        combined.register(
          createPythonLibraryTool({
            exe: services.fastFs,
            launch: (requested) => python.libraryLaunch(requested),
            savedFolders: () => python.savedLibraryFolders(),
          }),
        )
      }
    }
    if (hub !== undefined || otherHubs.length > 0) {
      for (const tool of createHubTools(hub, otherHubs)) combined.register(tool)
    }
    if (services.codebaseAgents !== undefined && (services.siblings?.length ?? 0) > 0) {
      combined.register(createAskCodebaseAgentTool({ channel: services.codebaseAgents, codebases: services.siblings ?? [], depth: () => workingForDepth }))
    }
    const hubBrowse = createHubBrowseTool(browsableHubs)
    if (hubBrowse !== undefined) combined.register(hubBrowse)
    combined.register(
      createNotifyTool({
        notify: (message, level, details, reportFile) => {
          // A report the agent wrote as a file (an HTML one, say): opened as it is, not copied.
          if (reportFile !== undefined) {
            lastReportPath = reportFile
            services.desktopNotify?.({ message, level, reportPath: reportFile })
            void (async () => {
              const open = await ui.showActionMessage(message, 'Open report', level)
              if (open && ui.openFile !== undefined) await ui.openFile(reportFile)
            })()
            return
          }
          /*
           * A report goes to a document, because the toast cannot hold one. VS Code
           * notifications are a plain string plus buttons — no Markdown, no table, no colour —
           * so "rich notification" has to mean "a notification that opens something rich".
           */
          if (details !== undefined) {
            void (async () => {
              /*
               * Written to disk before the toast, not instead of it.
               *
               * The point of an unattended run is that nobody was watching. A notification is
               * gone by morning and an in-memory document dies with the window, so a report that
               * existed only in a closure was a report the user could not read — which is most
               * of the value of having the run at all. The file outlives both.
               */
              const saved = await saveReport(message, details)
              if (saved !== undefined) lastReportPath = saved
              services.desktopNotify?.({
                message,
                level,
                ...(saved !== undefined ? { reportPath: saved } : {}),
              })

              const open = await ui.showActionMessage(message, 'Open report', level)
              if (!open) return
              // The file when there is one, so what opens has a path the user can find again.
              if (saved !== undefined && ui.openFile !== undefined) await ui.openFile(saved)
              else await ui.openDocument({ title: message, content: details })
            })()
            return
          }
          /*
           * From a scheduled run the notification is the only thing the user will see, so it
           * carries a way into the transcript. Captured at call time rather than at
           * registration: the task id changes with every run, and the registry is rebuilt per
           * turn but the closure would otherwise still point at whatever was open when it was
           * built.
           */
          services.desktopNotify?.({ message, level })
          const taskId = runningScheduleId !== undefined ? activeTaskId : undefined
          if (taskId === undefined) {
            if (level === 'warning') ui.showWarning(message)
            else ui.showInfo(message)
            return
          }
          void openFromNotification(message, level, taskId)
        },
      }),
    )
    if (skillsDir !== undefined) {
      const context = {
        skillsDir,
        onChanged: refreshSkills,
        attribution: () => cachedAttribution,
        // "Only me": the user's own skills, never shared. Absent on a shared server.
        ...(personalSkillsDir !== undefined ? { personalSkillsDir, sharedWith: () => sharedWith('skills') } : {}),
        /*
         * Every loaded skill, so `use_skill_file` can reach a template in a read-only shared
         * folder. A closure over the live array rather than a copy: the folders are watched, and
         * a registry built once per turn would otherwise hold a list from before the last change.
         */
        listSkills: () => skills,
        /*
         * So a new skill can say "a colleague already has one of these".
         *
         * A callback rather than the searcher itself: an edit tool has no business holding a
         * corpus, and the read/write split `VectorSearcher` exists to preserve is not worth
         * spending for convenience here.
         */
        ...(teamSkills !== undefined
          ? { findTeamSkillsNamed: async (name: string) => findTeamSkillsNamed(teamSkills, name) }
          : {}),
        ...(services.submitForReview !== undefined
          ? {
              submitForReview: (request: {
                name: string
                content: string
                existingContent: string
              }) =>
                services.submitForReview?.({ kind: 'skill' as const, ...request }) ??
                Promise.resolve(''),
            }
          : {}),
        // A skill somebody else owns goes to them for approval (team admins, `team/admins.ts`).
        teamReview: teamReviewFor('skill'),
      }
      /*
       * Published back to the bucket when skills are kept in one.
       *
       * Absent unless the mirror is configured and the connection is writable, so writing is
       * unchanged for everyone else. A failure is reported in the tool result rather than failing
       * the write — the file is already on disk and correct.
       */
      /*
       * The one folder marked for publishing, of however many are read from.
       *
       * The same split the local folders already have: any number of places skills are read from,
       * one place new ones are saved. Without that, "where did that skill go" would have no
       * answer - or worse, several.
       */
      const publishTo = cachedSkillMirrors.find(
        (mirror) => mirror.enabled === true && mirror.publish === true,
      )
      const skillTarget =
        publishTo === undefined ? undefined : targetById(cachedS3, publishTo.connectionId)
      const mirrorPrefix = publishTo?.prefix
      const writeSkill = createWriteSkillTool({
        ...context,
        ...(skillTarget !== undefined && skillTarget.readOnly !== true
          ? {
              onSaved: async (name: string, content: string, relativePath: string) => {
                await uploadToS3({
                  target: skillTarget,
                  ...(mirrorPrefix !== undefined ? { prefix: mirrorPrefix } : {}),
                  relative: relativePath.length > 0 ? relativePath : `${name}.md`,
                  contents: Buffer.from(content, 'utf8'),
                })
              },
            }
          : {}),
      })
      combined.register(writeSkill)
      /*
       * Fire Code's monitoring, while it is on. A monitor is a skill, so it is written by this very
       * write_skill - the same folders, publishing and approval - and its tool is tried by the rule the
       * executor runs it by (`executeForMonitor`).
       */
      if (services.monitoring !== undefined) {
        const monitorOptions = {
          channel: services.monitoring,
          writeSkill,
          runTool: (name: string, args: Record<string, unknown>, toolContext: ToolExecutionContext) => executeForMonitor(name, args, toolContext),
          hasModule: async (module: string) => (await python.hasModules([module]))?.[module],
        }
        combined.register(createMonitorCreateTool(monitorOptions))
        combined.register(createMonitorStatusTool(monitorOptions))
        combined.register(createMonitorShowTool(monitorOptions))
        combined.register(createMonitorCheckToolTool(monitorOptions))
        combined.register(createMonitorHistoryTool(monitorOptions))
        combined.register(createMonitorControlTool(monitorOptions))
      }
      combined.register(createDeleteSkillTool(context))
      // Registered beside them because it is the same feature: a skill that carries a template
      // is worth nothing if there is no way to get the template out of it.
      combined.register(createUseSkillFileTool(context))
    }
    /*
     * Scheduling from the chat. Offered only where somebody can answer the form and where there
     * is a project to bind the job to — a schedule with no workspace fires in whichever project
     * happens to be open, which is the hazard §12d exists to close.
     */
    if (workspaceRoot !== undefined) {
      combined.register(
        createScheduleFromChatTool({
          /*
           * The host's own policy decides what a schedule may be granted, and it is applied by
           * filtering the live registry rather than by keeping a second list here. Two lists
           * would be two things to keep in step.
           */
          schedulableTools: () =>
            filterToolsForSchedule(combined.list(), {
              allowedTools: combined.list().map((entry) => entry.name),
            })
              .filter((entry) => entry.name !== 'schedule_prompt')
              .map((entry) => ({ name: entry.name, description: entry.description })),
          requestForm: async (fields, title) => {
            const answer = await requestForm({ title, fields })
            return answer.submitted ? answer.values : undefined
          },
          create: createScheduleFromProposal,
        }),
      )
    }
    /*
     * Offered only when there is a shared corpus to search. Registering it without one would
     * advertise a tool that always answers "nothing found", and the model would keep reaching
     * for it instead of reading the local skills it does have.
     */
    if (teamSkills !== undefined) {
      combined.register(createSearchTeamSkillsTool({ ...teamSkills, observer: searchLog, currentProject: currentProjectNames, defaultScope: defaultSearchScope, ...withReranking('teamSkills') }))
    }
    if (search !== undefined) {
      combined.register(
        createSearchOpensearchTool({
          client: search.client,
          connectionLabel: search.store.label,
          ...(search.store.defaultIndex !== undefined
            ? { defaultIndex: search.store.defaultIndex }
            : {}),
          availableIndexes: search.indexes,
          ...(search.store.limits !== undefined ? { limits: search.store.limits } : {}),
        }),
      )
    }
    /*
     * Offered only when an index could actually be searched: a connection, an embedder, and
     * an index name. Registering it without them would advertise a tool that always errors,
     * and the model would keep reaching for it instead of using search_files.
     */
    if (codebase !== undefined) {
      combined.register(createSearchCodebaseTool({ ...codebase, observer: searchLog, ...withReranking('codebase') }))
    }

    /*
     * Offered only once a dataset exists.
     *
     * Registering it against nothing would advertise a tool that always answers "no datasets
     * configured", and the model would keep reaching for it — the same argument that gates the
     * mail tools on indexing being switched on.
     */
    /*
     * Offered only when a bucket is configured, like every other connection-backed tool here.
     * Registering them against nothing would advertise four tools that always fail, and the model
     * would keep reaching for them.
     */
    for (const tool of createS3Tools(cachedS3.targets)) combined.register(tool)

    if (cachedDatasets.length > 0) {
      combined.register(
        createSearchDataTool({
          load: async () =>
            Promise.all(
              cachedDatasets.map(async (dataset) => ({
                id: dataset.id,
                name: dataset.name,
                records: await new DatasetStore(storageDir, dataset.id).load(),
              })),
            ),
          ...(datasetSemanticForTools !== undefined ? { semantic: datasetSemanticForTools } : {}),
        }),
      )
    }
    /*
     * `search_docs` is registered whenever the dispatcher is on, with or without a vector
     * store. Without one it matches names and descriptions from the live registry instead of
     * by meaning — and that fallback is load-bearing, not a nicety: hiding every MCP tool
     * behind a `search_docs` that did not exist would make them all permanently unreachable.
     */
    /*
     * Nothing is hidden unless there is something to hide.
     *
     * The dispatcher is on by default now, and the one case where it costs more than it saves
     * is a workspace with no MCP servers, no Python tools and no skills: `call_tool`,
     * `search_docs` and `forget_docs` carry their own descriptions, so registering them to
     * search an empty catalogue is pure loss. Conditioning on the catalogue removes that case
     * entirely rather than asking the user to notice it.
     *
     * `call_tool` and `search_docs` are decided separately because they answer to different
     * things: a workspace with skills but no MCP tools needs to *find* documentation without
     * needing an indirect way to *call* anything.
     */
    /*
     * Windows only, and off by default. Registered rather than advertised-and-failing: on any
     * other platform the tools are simply absent, which is the same rule mode filtering follows.
     */
    // Constructed only when something will use it: a bridge object built for a feature nobody
    // switched on is a disposal path that has to stay correct for no benefit.
    /*
     * Setting up a DevOps connection with the assistant (`tools/devopsSetup.ts`): offered whether or not anything is set
     * up, because setting it up is the point. Saved and tested through the panel's own functions.
     */
    if (services.sharedServer !== true) {
      combined.register(createDevopsSetupTool({ status: atlassianStatus, save: saveAtlassianSettings, test: testAtlassian }))
    }
    if (officeAvailable() && (cachedOffice.excel === true || cachedOffice.outlook === true)) {
      const officeOptions = { bridge: office() }
      if (cachedOffice.excel === true) {
        combined.register(createExcelSessionsTool(officeOptions))
        // Registered alongside sessions rather than behind a flag: the moment it is wanted is
        // the moment something else has already failed, and a tool nobody can reach then is
        // worth nothing.
        combined.register(createExcelDiagnoseTool(officeOptions))
        combined.register(createExcelOpenTool(officeOptions))
        combined.register(createExcelReadRangeTool(officeOptions))
        combined.register(createExcelTraceTool(officeOptions))
        combined.register(createExcelListMacrosTool(officeOptions))
        combined.register(createExcelReadMacroTool(officeOptions))
        combined.register(createExcelWriteMacroTool(officeOptions))
        combined.register(createExcelWriteRangeTool(officeOptions))
        combined.register(createExcelCreateTool(officeOptions))
        combined.register(createExcelSaveTool(officeOptions))
        combined.register(createExcelSheetsTool(officeOptions))
        combined.register(createExcelChartTool(officeOptions))
        combined.register(createExcelPivotTool(officeOptions))
        combined.register(createExcelCheckMacroTool(officeOptions))
        combined.register(createExcelEvaluateTool(officeOptions))
        combined.register(createExcelCalculateTool(officeOptions))
        combined.register(createExcelRunMacroTool(officeOptions))
      }
      if (cachedOffice.outlook === true) {
        /*
         * Mail investigation is offered only once indexing is switched on. Registering it
         * otherwise would advertise tools that always answer "nothing indexed", and the model
         * would keep reaching for them instead of `outlook_search`, which reads the live
         * mailbox and works immediately.
         */
        if (cachedMail.enabled === true) {
          const mailToolOptions = {
            loadRecords: () => mailStore.load(),
            // So `mail_coverage` can say whether a folder has been read all the way back,
            // rather than quoting its oldest indexed date as if that were the oldest message.
            loadBackfill: () => mailStore.loadBackfillState(),
            ...(mailSemantic !== undefined ? { semantic: mailSemantic } : {}),
          }
          combined.register(createSearchMailTool(mailToolOptions))
          combined.register(createMailPatternsTool(mailToolOptions))
          combined.register(createMailCoverageTool(mailToolOptions))
          combined.register(createMailStatsTool(mailToolOptions))
          combined.register(
            createOpenEmailTool({
              display: async (id: string) =>
                office().request<{ subject: string }>({ op: 'outlook.display', id }),
            }),
          )
        }
        combined.register(createOutlookFoldersTool(officeOptions))
        combined.register(createOutlookSearchTool(officeOptions))
        combined.register(createOutlookReadTool(officeOptions))
        /*
         * Registered with the rest of Outlook rather than behind the mail index, because it
         * does not read the mailbox at all - it composes. Gating it on indexing would make
         * "draft this email" unavailable to everybody who switched Outlook on and left the
         * index off, for a reason that has nothing to do with drafting.
         */
        combined.register(createOutlookDraftTool(officeOptions))
      }
    }
    // Teams needs no helper process: it hands a link to the installed client. Same switch block and
    // the same Windows-desktop rule as Excel and Outlook (absent on a shared server).
    if (officeAvailable() && cachedOffice.teams === true) combined.register(createTeamsOpenChatTool())

    /*
     * Debug-session reading, offered only when the host has one to give — the Node host and the
     * browser UI have no `vscode.debug` API, so `services.readDebugSession` is simply absent
     * there rather than present and always answering "nothing running". No settings toggle: it
     * only ever answers for a debugger the user personally started in this window, and it is
     * approval-gated exactly like `read_file`, which can see secrets too.
     */
    if (services.readDebugSession !== undefined) {
      combined.register(createReadDebugSessionTool({ read: services.readDebugSession }))
    }
    if (services.evaluateInDebugSession !== undefined) {
      combined.register(createEvaluateInDebugSessionTool({ evaluate: services.evaluateInDebugSession }))
    }

    /*
     * Confluence, once switched on and pointed at a site. Absent otherwise rather than present and
     * failing on every call. The client is built per call inside each tool, so a token replaced
     * in Settings applies to the next request without rebuilding the registry.
     */
    if (cachedConfluence?.enabled === true && cachedConfluence.baseUrl !== undefined) {
      const confluenceOptions = {
        client: confluenceClient,
        ...(cachedConfluence.defaultSpace !== undefined ? { defaultSpace: cachedConfluence.defaultSpace } : {}),
      }
      // A read-only connection registers its readers alone, each saying so (`atlassian/readOnly.ts`).
      for (const tool of toolsForAccess(
        [createConfluenceSearchTool(confluenceOptions), createConfluenceReadPageTool(confluenceOptions), createConfluenceWritePageTool(confluenceOptions)] as unknown as Tool<never>[],
        cachedConfluence.readOnly === true,
        'Confluence',
      )) {
        combined.register(tool)
      }
    }
    if (cachedJira?.enabled === true && cachedJira.baseUrl !== undefined) {
      const jiraOptions = {
        client: jiraClient,
        ...(cachedJira.defaultProject !== undefined ? { defaultProject: cachedJira.defaultProject } : {}),
      }
      for (const tool of toolsForAccess(
        [createJiraSearchTool(jiraOptions), createJiraReadIssueTool(jiraOptions), createJiraProjectTool(jiraOptions), createJiraWriteIssueTool(jiraOptions)] as unknown as Tool<never>[],
        cachedJira.readOnly === true,
        'Jira',
      )) {
        combined.register(tool)
      }
    }
    if (cachedJenkins?.enabled === true && cachedJenkins.baseUrl !== undefined) {
      for (const tool of toolsForAccess(
        createJenkinsTools({
          client: jenkinsClient,
          ...(cachedJenkins.defaultJob !== undefined ? { defaultJob: cachedJenkins.defaultJob } : {}),
        }),
        cachedJenkins.readOnly === true,
        'Jenkins',
      )) {
        combined.register(tool)
      }
    }
    if (cachedAutosys?.enabled === true && cachedAutosys.baseUrl !== undefined) {
      const autosysDefaults = {
        ...(cachedAutosys.defaultPattern !== undefined ? { defaultPattern: cachedAutosys.defaultPattern } : {}),
        ...(cachedAutosys.testJob !== undefined ? { testJob: cachedAutosys.testJob } : {}),
      }
      for (const tool of toolsForAccess(
        [
          ...createAutosysTools({ client: autosysClient, ...autosysDefaults }),
          // Finding and keeping the addresses this server answers at; saving is `edit`, so read-only leaves it out.
          ...createAutosysAddressTools({
            client: autosysClient,
            ...autosysDefaults,
            currentPaths: async () =>
              Object.fromEntries(
                Object.entries((await configManager.load()).config.autosys?.paths ?? {}).filter(([, value]) => value !== undefined),
              ) as Partial<AutosysPaths>,
            savePaths: saveAutosysPaths,
          }),
        ],
        cachedAutosys.readOnly === true,
        'AutoSys',
      )) {
        combined.register(tool)
      }
    }
    if (cachedBitbucket?.enabled === true && cachedBitbucket.baseUrl !== undefined) {
      const bitbucketOptions = {
        client: bitbucketClient,
        ...(cachedBitbucket.defaultProject !== undefined ? { defaultProject: cachedBitbucket.defaultProject } : {}),
        ...(cachedBitbucket.defaultRepo !== undefined ? { defaultRepo: cachedBitbucket.defaultRepo } : {}),
      }
      for (const tool of toolsForAccess(
        [
          createBitbucketPullRequestsTool(bitbucketOptions),
          createBitbucketReadPullRequestTool(bitbucketOptions),
          createBitbucketReadFileTool(bitbucketOptions),
          createBitbucketWritePullRequestTool(bitbucketOptions),
          createBitbucketMergePullRequestTool(bitbucketOptions),
        ] as unknown as Tool<never>[],
        cachedBitbucket.readOnly === true,
        'Bitbucket',
      )) {
        combined.register(tool)
      }
    }

    /*
     * The team export, for onboarding material. Hidden behind the dispatcher like the role tools:
     * wanted in the rare conversation that prepares a guide, and `search_docs` finds it then.
     */
    combined.register(
      createExportConfigTool({ loadConfig: async () => (await configManager.load()).config }),
      { dispatchOnly: dispatcher },
    )

    /*
     * With a documentation index, the integration tools leave the prompt too (tools/offload.ts): their
     * full documentation is in the index, and the prompt names them in `offloadedCatalogue`. Without
     * one they stay advertised exactly as before - the user's rule - because a name match alone is not
     * a reliable way to find a tool.
     */
    if (dispatcher && docs !== undefined) {
      for (const tool of combined.list()) if (isOffloadable(tool.name)) combined.register(tool, { dispatchOnly: true })
    }
    const hasHiddenTools = dispatcher && combined.dispatchOnlyList().length > 0
    const hasHiddenSkills = hideSkills && skills.length > 0
    if (hasHiddenTools) {
      combined.register(createCallToolTool())
    }
    if (dispatcher && (hasHiddenTools || hasHiddenSkills)) {
      // Registered with search_docs, never without it: releasing documentation only makes
      // sense where documentation is being retrieved.
      combined.register(createForgetDocsTool())
      combined.register(
        createSearchDocsTool({
          // Resolved per call, so a tool registered later in this same function is still
          // found, and so a schema is never served from a snapshot.
          listTools: () => combined.list(),
          listSkills: () => skills,
          currentProject: currentProjectNames,
          defaultScope: defaultSearchScope,
          // A hit for a tool this run cannot call is still worth returning — annotated, so the
          // run can say what it needed instead of being refused and reporting a failure.
          accessibleTo: (name) => scheduleToolAccess?.(name) ?? true,
          ...(docs !== undefined ? { retrieval: docs } : {}),
          observer: searchLog,
          indexNotice: docsIndexNotice,
          ...withReranking('docs'),
        }),
      )
    }
    /*
     * The whole team, behind one tool.
     *
     * Registered alongside the CLI expert below rather than instead of it: `ask_agent` names a
     * role and `ask_expert` is the established name the transcript, `recall_expert_advice` and
     * older guidance all refer to.
     */
    if (cachedTeam.some((agent) => agent.available)) {
      combined.register(
        createAskAgentTool({
          agents: () => cachedTeam,
          onAdvice: (record) => expertAdvice.push(record),
          consult: async (agent, request) => consultAgent(agent, request),
        }) as unknown as Tool<never>,
      )
      // Several at once - a strategy's parallel box - each specialist in its own process.
      combined.register(
        createAskAgentsTool({
          agents: () => cachedTeam,
          onAdvice: (record) => expertAdvice.push(record),
          consult: async (agent, request) => consultAgent(agent, request),
        }) as unknown as Tool<never>,
      )
    }
    if (activeStrategy !== undefined) {
      combined.register(strategyHistoryTool as unknown as Tool<never>)
      combined.register(strategyContractsTool as unknown as Tool<never>)
    }

    // Registered only when the CLI is actually runnable, so the model is never told about
    // a tool that would fail — the same rule mode filtering follows.
    if (expert !== undefined) {
      // Free by construction: it has no path to the CLI, only to what was already said.
      combined.register(createRecallExpertTool({ history: () => expertAdvice }))
      combined.register(
        createAskExpertTool({
          cli: expert.cli,
          budgetMatters: cachedBudgetMatters,
          ...(expert.model !== undefined ? { model: expert.model } : {}),
          onConsultation: recordConsultation,
          onAdvice: (record) => expertAdvice.push(record),
          // Read at call time, not captured: the user can raise the limit mid-task and the very
          // next consultation should honour it, without starting a new task to pick it up.
          budget: () => checkExpertBudget(expertSpend, effectiveExpertLimits()),
          /*
           * The measured cost goes with the budget, so the expert plans in this deployment's
           * units rather than from what it believes consultations cost in general.
           */
          budgetSummary: () =>
            describeExpertBudget(
              expertSpend,
              effectiveExpertLimits(),
              pricingForPrompt(cachedPricing),
            ),
          onEstimate: (estimate) => {
            taskExpertEstimate = estimate
            postExpertSpend()
          },
          session: {
            get: () => expertSessionId,
            set: (sessionId) => {
              expertSessionId = sessionId
              // Only ever refreshes a session a real consultation created.
              if (sessionId !== undefined && cachedKeepAlive) ensureKeepAlive()
            },
          },
          /*
           * Lazy, and reading `combined` — the registry it describes is still being built at
           * this point, and the expert must be told about tools registered after this line
           * as much as before it.
           */
          briefing: () =>
            buildExpertBriefing({
              ...(cachedAssessment === undefined ? {} : { juniorAssessment: cachedAssessment }),
              // `ask_expert` itself is excluded: telling the expert it can consult itself is
              // noise at best and a loop at worst.
              promptTools: combined.promptList().filter((tool) => tool.name !== ASK_CLAUDE_TOOL),
              dispatchOnlyTools: combined.dispatchOnlyList(),
              skills,
              retrievalAvailable: combined.get('search_docs') !== undefined,
            }),
        }),
      )
    }
    lastToolNames = combined.list().map((tool) => tool.name)
    return combined
  }

  /*
   * Add-ons (`addons/discover.ts`): installed packages that run an MCP server. Looked for again on
   * every sync, so one installed while the panel is open is found the next time settings load or
   * the MCP tab is opened.
   */
  let installedAddons: Addon[] = []
  let addonProblems: AddonProblem[] = []
  /**
   * Where each add-on keeps its data (trusted host keys, downloads): per codebase where several chats
   * share one (Fire Code), so a key trusted in one chat is not trusted afresh in the next.
   */
  const addonRoot = services.codebaseDir ?? storageDir

  /**
   * Why starting MCP servers failed when the panel opened, if it did. Kept to show on the Add-ons tab:
   * the log alone was all there was, and the add-on's tab never appeared with nothing saying why.
   */
  let mcpStartProblem: string | undefined

  /** An error as one line for the panel; with `stack`, its first frames too, for the log. */
  function describeFailure(error: unknown, stack = false): string {
    if (!(error instanceof Error)) return String(error)
    const code = (error as { code?: unknown }).code
    const head = `${error.message}${typeof code === 'string' && !error.message.includes(code) ? ` (${code})` : ''}`
    if (!stack || error.stack === undefined) return head
    return `${head}\n${error.stack.split('\n').slice(1, 6).join('\n')}`
  }

  /** The user's `.npmrc`, for where `npm i -g` puts packages when its prefix was changed. */
  function readUserNpmrc(): string | undefined {
    try {
      return readFileSync(process.env['NPM_CONFIG_USERCONFIG'] ?? path.join(os.homedir(), '.npmrc'), 'utf8')
    } catch {
      return undefined
    }
  }

  function addonFolders(config: LightCodeConfig): { configured: string[]; defaults: string[] } {
    return {
      configured: (config.addons?.folders ?? []).map((folder) => path.resolve(folder)),
      defaults: defaultAddonFolders(process.env, process.execPath, process.platform, readUserNpmrc()),
    }
  }

  async function rescanAddons(config: LightCodeConfig): Promise<void> {
    const folders = addonFolders(config)
    const found = await discoverAddons([...folders.configured, ...folders.defaults])
    installedAddons = found.addons
    addonProblems = found.problems
  }

  /**
   * Every change to the server set goes through here, so an add-on runs only at the version enabled,
   * only from the user's own settings, and from wherever it is installed on this machine.
   */
  async function configureMcp(servers: McpServersConfig): Promise<void> {
    const { config, workspaceMcpServers } = await configManager.load()
    // What each add-on's own tab holds, written where the add-on reads it, and its secrets as
    // references the MCP client resolves at start (`addons/delivery.ts`).
    const delivered = new Map<string, Record<string, string>>()
    for (const addon of installedAddons) {
      if (addon.page === undefined) continue
      const settings = config.addons?.settings?.[addon.package]
      // All of it inside the try: one add-on whose secret store or folder misbehaves must not stop
      // every MCP server starting - which is what "Could not start MCP servers" was.
      try {
        const stored = new Set<string>()
        for (const ref of possibleSecretRefs(addon, settings)) if ((await secrets.get(ref)) !== undefined) stored.add(ref)
        const delivery = deliveryFor(addonRoot, addon, settings, stored)
        await writeFileAtomically(delivery.file, JSON.stringify(delivery.contents, null, 2))
        await fs.mkdir(addonDownloadsDir(addonRoot, addon), { recursive: true })
        delivered.set(addon.package, delivery.env)
      } catch (error) {
        logger.warn(`Could not prepare the settings for add-on ${addon.package}: ${describeFailure(error)}`)
      }
    }
    await mcp.configure(
      runnableServers(
        servers,
        installedAddons,
        { execPath: process.execPath, electron: process.versions['electron'] !== undefined },
        workspaceMcpServers,
        (addon) => delivered.get(addon.package) ?? {},
      ),
    )
  }

  /** An installed add-on's own tab, as the panel shows it: values, and which secrets are set. */
  async function postAddonPage(pkg: string, extra: { error?: string; saved?: boolean } = {}): Promise<void> {
    const { config } = await configManager.load()
    const addon = installedAddons.find((candidate) => candidate.package === pkg)
    if (addon?.page === undefined) {
      post({ type: 'addonPage', package: pkg, error: `${pkg} is not installed, or has no settings of its own.` })
      return
    }
    const settings = config.addons?.settings?.[pkg]
    const isSet = async (recordId: string | undefined, fields: readonly { key: string; type: string }[]): Promise<string[]> => {
      const set: string[] = []
      for (const field of fields) {
        if (field.type === 'secret' && (await secrets.get(addonSecretRef(pkg, recordId, field.key))) !== undefined) set.push(field.key)
      }
      return set
    }
    post({
      type: 'addonPage',
      package: pkg,
      ...extra,
      view: {
        package: pkg,
        displayName: addon.displayName,
        ...(addon.icon !== undefined ? { icon: addon.icon } : {}),
        page: addon.page,
        state: addonState(addon, config.mcpServers ?? {}),
        values: settings?.values ?? {},
        secretsSet: await isSet(undefined, addon.page.fields ?? []),
        records: await Promise.all(
          (settings?.records ?? []).map(async (record) => ({ ...record, secretsSet: await isSet(record.id, addon.page?.records?.fields ?? []) })),
        ),
        tools: (mcp.states_().find((server) => server.name === addon.server)?.tools ?? []).map((tool) => ({
          name: tool.namespacedName,
          server: addon.server,
          tool: tool.name,
          description: tool.description,
          permission: tool.permission,
        })),
      },
    })
  }

  /** Writes an add-on's settings, then restarts it if it is running so its tools see them at once. */
  async function storeAddonSettings(addon: Addon, next: AddonStoredSettings): Promise<void> {
    const { config } = await configManager.load()
    const all = { ...(config.addons?.settings ?? {}), [addon.package]: next }
    await configManager.save('user', { addons: { ...(config.addons ?? {}), settings: all } })
    const reloaded = (await configManager.load()).config
    await configureMcp(reloaded.mcpServers ?? {})
    if (mcp.states_().some((server) => server.name === addon.server && server.status === 'ready')) {
      await mcp.restart(addon.server).catch(() => undefined)
    }
  }

  async function writeAddonSecrets(
    pkg: string,
    recordId: string | undefined,
    fields: readonly { key: string; type: string }[],
    given: Record<string, string>,
    clear: readonly string[] = [],
  ): Promise<void> {
    for (const field of fields) {
      if (field.type !== 'secret') continue
      const ref = addonSecretRef(pkg, recordId, field.key)
      const value = given[field.key]
      if (typeof value === 'string' && value.length > 0) await secrets.set(ref, value)
      else if (clear.includes(field.key)) await secrets.delete(ref)
    }
  }

  async function handleSaveAddonRecord(message: Extract<UiToHostMessage, { type: 'saveAddonRecord' }>): Promise<void> {
    const addon = installedAddons.find((candidate) => candidate.package === message.package)
    const spec = addon?.page?.records
    if (addon === undefined || spec === undefined) return postAddonPage(message.package, { error: 'This add-on keeps no list.' })
    const cleaned = cleanAddonValues(spec.fields, message.values)
    if (!cleaned.ok) return postAddonPage(message.package, { error: cleaned.message })
    const { config } = await configManager.load()
    const current = config.addons?.settings?.[addon.package] ?? {}
    const records = [...(current.records ?? [])]
    const name = String(cleaned.values[spec.keyField] ?? '')
    const clash = records.find((record) => record.id !== message.id && String(record.values[spec.keyField] ?? '').toLowerCase() === name.toLowerCase())
    if (clash !== undefined) return postAddonPage(message.package, { error: `There is already a ${spec.noun} called "${name}".` })
    let id = message.id
    if (id === undefined) {
      if (records.length >= (spec.max ?? 500)) return postAddonPage(message.package, { error: `No more than ${String(spec.max ?? 500)} ${spec.noun}s.` })
      id = randomBytes(6).toString('hex')
      records.push({ id, values: cleaned.values })
    } else {
      const at = records.findIndex((record) => record.id === id)
      if (at < 0) return postAddonPage(message.package, { error: `That ${spec.noun} no longer exists.` })
      records[at] = { id, values: cleaned.values }
    }
    await writeAddonSecrets(addon.package, id, spec.fields, message.secrets, message.clearSecrets)
    await storeAddonSettings(addon, { ...current, records })
    await postAddonPage(message.package, { saved: true })
  }

  async function handleDeleteAddonRecord(pkg: string, id: string): Promise<void> {
    const addon = installedAddons.find((candidate) => candidate.package === pkg)
    const spec = addon?.page?.records
    if (addon === undefined || spec === undefined) return postAddonPage(pkg)
    const { config } = await configManager.load()
    const current = config.addons?.settings?.[pkg] ?? {}
    // Its secrets go with it: an orphan in secret storage is a password nobody can see or remove.
    await writeAddonSecrets(pkg, id, spec.fields, {}, spec.fields.map((field) => field.key))
    await storeAddonSettings(addon, { ...current, records: (current.records ?? []).filter((record) => record.id !== id) })
    await postAddonPage(pkg, { saved: true })
  }

  async function handleSaveAddonValues(message: Extract<UiToHostMessage, { type: 'saveAddonValues' }>): Promise<void> {
    const addon = installedAddons.find((candidate) => candidate.package === message.package)
    const fields = addon?.page?.fields
    if (addon === undefined || fields === undefined) return postAddonPage(message.package)
    const cleaned = cleanAddonValues(fields, message.values)
    if (!cleaned.ok) return postAddonPage(message.package, { error: cleaned.message })
    const { config } = await configManager.load()
    await writeAddonSecrets(addon.package, undefined, fields, message.secrets, message.clearSecrets)
    await storeAddonSettings(addon, { ...(config.addons?.settings?.[addon.package] ?? {}), values: cleaned.values })
    await postAddonPage(message.package, { saved: true })
  }

  /**
   * A record's button: one of the add-on's own declared tools, about that record. The user pressed it
   * on the record they are looking at, so it is theirs rather than the agent's and asks no approval -
   * but only a tool the page declares, so the panel cannot be used to call anything else.
   */
  async function handleRunAddonAction(pkg: string, id: string, tool: string): Promise<void> {
    const reply = (ok: boolean, text: string): void => post({ type: 'addonActionResult', package: pkg, id, tool, ok, text })
    const addon = installedAddons.find((candidate) => candidate.package === pkg)
    const spec = addon?.page?.records
    if (addon === undefined || spec === undefined || !(spec.actions ?? []).some((action) => action.tool === tool)) return reply(false, 'That button is not one this add-on declares.')
    const { config } = await configManager.load()
    if (addonState(addon, config.mcpServers ?? {}) !== 'enabled') return reply(false, `Enable ${addon.displayName} first, on the Add-ons tab in Settings.`)
    const record = (config.addons?.settings?.[pkg]?.records ?? []).find((candidate) => candidate.id === id)
    if (record === undefined) return reply(false, `That ${spec.noun} no longer exists.`)
    await mcp.ensureConnected()
    try {
      // The registry's own call: reaches a tool kept from the model for exactly this, and returns
      // the add-on's structured answer, which the model-facing rendering drops.
      const result = await mcp.callPanelTool(addon.server, tool, { [spec.keyField]: record.values[spec.keyField] })
      /*
       * The add-on may ask for its record to change - "sign in with the key just set up". Applied as
       * if typed on the tab: declared fields only, checked, never a secret.
       */
      const update = result.isError ? undefined : recordUpdateFrom(result.structured)
      if (update !== undefined) {
        const cleaned = cleanAddonValues(spec.fields, { ...record.values, ...update })
        if (cleaned.ok) {
          const current = config.addons?.settings?.[pkg] ?? {}
          await storeAddonSettings(addon, { ...current, records: (current.records ?? []).map((r) => (r.id === id ? { id, values: cleaned.values } : r)) })
          await postAddonPage(pkg)
        }
      }
      reply(!result.isError, result.text.slice(0, 4000))
    } catch (error) {
      reply(false, error instanceof Error ? error.message : String(error))
    }
  }

  async function syncMcpFromConfig(config: LightCodeConfig): Promise<void> {
    const servers: McpServersConfig = config.mcpServers ?? {}
    setMcpServersState(servers)
    await rescanAddons(config).catch(() => undefined)
    await configureMcp(servers)
  }

  async function postAddons(error?: string): Promise<void> {
    const { config } = await configManager.load()
    await rescanAddons(config)
    const servers = config.mcpServers ?? {}
    const folders = addonFolders(config)
    const addons: AddonView[] = installedAddons.map((addon) => {
      const state = addonState(addon, servers)
      const enabled = (servers[addon.server] as { addon?: { version?: string } } | undefined)?.addon?.version
      return {
        package: addon.package,
        version: addon.version,
        displayName: addon.displayName,
        ...(addon.description !== undefined ? { description: addon.description } : {}),
        dir: addon.dir,
        main: addon.main,
        server: addon.server,
        state,
        ...(state === 'updated' && enabled !== undefined ? { enabledVersion: enabled } : {}),
        ...(addon.page !== undefined ? { pageTitle: addon.page.title } : {}),
        ...(addon.icon !== undefined ? { icon: addon.icon } : {}),
        ...(addon.pageProblem !== undefined ? { pageProblem: addon.pageProblem } : {}),
        ...((): Partial<AddonView> => {
          const running = state === 'enabled' ? mcp.states_().find((server) => server.name === addon.server) : undefined
          if (running === undefined) return {}
          return { status: running.status, ...(running.error !== undefined ? { error: running.error } : {}), logs: running.logs.slice(-40) }
        })(),
      }
    })
    post({
      type: 'addons',
      addons,
      problems: addonProblems,
      missing: missingAddons(installedAddons, servers).map((row) => ({
        server: row.server,
        package: row.tag.package,
        version: row.tag.version,
      })),
      folders: folders.configured,
      defaultFolders: folders.defaults,
      ...((): { error?: string } => {
        const shown = error ?? mcpStartProblem
        return shown !== undefined ? { error: shown } : {}
      })(),
    })
  }

  async function handleEnableAddon(pkg: string): Promise<void> {
    const { config } = await configManager.load()
    await rescanAddons(config)
    const addon = installedAddons.find((candidate) => candidate.package === pkg)
    if (addon === undefined) {
      await postAddons(`${pkg} is not installed in any add-on folder any more.`)
      return
    }
    const servers = config.mcpServers ?? {}
    const existing = servers[addon.server]
    const existingTag = (existing as { addon?: { package?: string } } | undefined)?.addon?.package
    // A server someone configured by hand under this name is theirs, not this add-on's.
    if (existing !== undefined && existingTag !== addon.package) {
      await postAddons(`An MCP server named "${addon.server}" already exists and is not this add-on. Rename it first.`)
      return
    }
    const next: McpServersConfig = { ...servers, [addon.server]: addonServerEntry(addon, existing) }
    await configManager.save('user', { mcpServers: next })
    setMcpServersState(next)
    mcpStartProblem = undefined
    /*
     * Saved, so it is enabled whatever happens next - and the list goes back to the panel either way.
     * Reported from real use: starting threw, the list was never sent, so no Linux tab appeared and the
     * reason went to the chat, behind the Settings page being looked at.
     */
    try {
      await configureMcp(next)
      postMcp()
      await postAddons()
      await mcp.ensureConnected()
    } catch (error) {
      logger.warn(`Starting add-on ${addon.package} failed: ${describeFailure(error, true)}`)
      postMcp()
      await postAddons(`${addon.displayName} is enabled, but starting it failed: ${describeFailure(error)}. To retry, press Disable and then Enable.`)
      return
    }
    /*
     * Said on the tab where Enable was pressed, with the add-on's own last words. A start that
     * failed was recorded on the server and nowhere else: the Node host (Fire Code) sends warnings
     * to its log file, so pressing Enable there looked like nothing happened. The SDK's own error
     * is usually just "connection closed"; the reason is in what the add-on printed before exiting.
     */
    const started = mcp.states_().find((server) => server.name === addon.server)
    if (started?.status === 'failed') {
      const said = started.logs.filter((line) => !/^(Starting |Failed: )/.test(line)).slice(-3).join(' | ')
      await postAddons(
        `${addon.displayName} was enabled but could not start: ${started.error ?? 'no reason given'}` +
          `${said.length > 0 ? ` - it said: ${said}` : ''}. Its full log is under Log on its row below.`,
      )
    }
  }

  async function handleRemoveAddon(server: string): Promise<void> {
    const { config } = await configManager.load()
    const servers = { ...(config.mcpServers ?? {}) }
    if ((servers[server] as { addon?: unknown } | undefined)?.addon === undefined) {
      await postAddons(`"${server}" is not an add-on. Remove it from the server list instead.`)
      return
    }
    delete servers[server]
    await configManager.save('user', { mcpServers: servers })
    setMcpServersState(servers)
    await configureMcp(servers)
    postMcp()
    await postAddons()
  }

  async function handleSaveAddonFolders(folders: readonly string[]): Promise<void> {
    const cleaned = [...new Set(folders.map((folder) => folder.trim()).filter((folder) => folder.length > 0))]
    const relative = cleaned.find((folder) => !path.isAbsolute(folder))
    if (relative !== undefined) {
      await postAddons(`"${relative}" is not a full path. Add-on folders are full paths, such as C:\\addons.`)
      return
    }
    const { config } = await configManager.load()
    await configManager.save('user', { addons: { ...(config.addons ?? {}), folders: cleaned } })
    await syncMcpFromConfig((await configManager.load()).config)
    postMcp()
    await postAddons()
  }

  // Kept outside globalStorage's config area and outside the workspace, so a checkpoint
  // never lands inside the very tree it snapshots.
  const shadowGit =
    workspaceRoot !== undefined
      ? new ShadowGit(
          workspaceRoot,
          path.join(storageDir, 'checkpoints', 'shadow.git'),
          services.codebaseDir !== undefined ? path.join(services.codebaseDir, 'checkpoint-objects') : undefined,
        )
      : undefined

  async function postProfiles(): Promise<void> {
    const { config } = await configManager.load()
    const profiles = await Promise.all(
      (config.profiles ?? []).map((profile) => toSummary(profile, secrets)),
    )
    post({ type: 'profiles', profiles, activeProfileId: config.activeProfileId })
  }

  /**
   * The live auth strategy, kept across turns.
   *
   * This must NOT be rebuilt per turn: the token cache, the proactive refresh timer, and
   * the single-flight guard all live inside the strategy instance, so a fresh one every
   * turn would mean a full mTLS handshake and a new `client_credentials` grant for every
   * user message — the caching in §10 would never engage at all.
   *
   * Keyed by profile id plus a fingerprint of the auth block, so editing credentials or
   * switching profiles discards the cached token instead of silently reusing a stale one.
   */
  let cachedAuth: { key: string; strategy: AuthStrategy } | undefined

  function authStrategyFor(config: LightCodeConfig, profile: ProviderProfile): AuthStrategy {
    const key = `${profile.id}|${profile.baseUrl}|${JSON.stringify(profile.auth)}|${config.certDir ?? ''}|${JSON.stringify(config.tls ?? {})}`
    const cached = cachedAuth
    if (cached !== undefined && cached.key === key) return cached.strategy

    const strategy = createAuthStrategy(profile.auth, buildAuthContext(config, profile))
    cachedAuth = { key, strategy }
    return strategy
  }

  // ─── The Auditor and the Anti Hallucinator (Settings → Project; `observers/`) ───────────────────

  /**
   * Their own strategies, by profile, not the chat's one-slot cache: an observer on another profile must
   * not throw away the chat's Apigee token on every call, nor the chat throw away the observer's.
   */
  const observerAuth = new Map<string, { key: string; strategy: AuthStrategy }>()
  function observerStrategy(config: LightCodeConfig, profile: ProviderProfile): AuthStrategy {
    const key = `${profile.baseUrl}|${JSON.stringify(profile.auth)}|${JSON.stringify(profile.tls ?? {})}|${config.certDir ?? ''}|${JSON.stringify(config.tls ?? {})}`
    const cached = observerAuth.get(profile.id)
    if (cached !== undefined && cached.key === key) return cached.strategy
    const strategy = createAuthStrategy(profile.auth, buildAuthContext(config, profile))
    observerAuth.set(profile.id, { key, strategy })
    return strategy
  }

  // ─── The web chat (Settings → Agents → Web chat; `webchat/`) ──────────────────────────────────────

  /** One per Windows user, beside the personal skills and tools; none on a shared server. */
  const webChatFile = services.personalDir !== undefined ? webChatSetupFile(services.personalDir) : undefined
  let cachedWebChat: WebChatSetup | undefined
  /** The capture under way: the phrase looked for, and what was found, until approved or cancelled. */
  let webChatCapture: { pageUrl: string; server: string; pageId: number | undefined; phrase: string; startedAt: number; candidates: CaptureCandidate[]; timer?: ReturnType<typeof setInterval> } | undefined
  const webChatHostChecks = new Map<string, { at: number; problem: string | undefined }>()

  async function loadWebChat(): Promise<WebChatSetup | undefined> {
    cachedWebChat = webChatFile === undefined ? undefined : await readWebChatSetup(webChatFile)
    return cachedWebChat
  }

  /** Every connected Chrome DevTools MCP server, by name - the ones that can be chosen for the web chat. */
  function chromeServers(): string[] {
    return mcp
      .states_()
      .filter((state) => state.enabled && state.status === 'ready' && isChromeDevToolsServer(state.tools.map((tool) => tool.name)))
      .map((state) => state.name)
  }

  /**
   * The server dedicated to the web chat - the one chosen in Settings (or for the capture under way) - when it is
   * connected. Only this one is used for the web chat and withheld from the assistant; every other Chrome server is left
   * exactly as it was.
   */
  function webChatServer(): string | undefined {
    const chosen = webChatCapture?.server ?? cachedWebChat?.server
    return chosen !== undefined && chromeServers().includes(chosen) ? chosen : undefined
  }

  function chromeAccess(server: string): ChromeAccess {
    return {
      server,
      call: (tool, args) => mcp.callServerTool(server, tool, args),
      schema: (tool) => mcp.serverTools(server).find((entry) => entry.name === tool)?.inputSchema,
    }
  }

  /**
   * npm's registry, for a Chrome server started with npx: where npx downloads from (the user's .npmrc, the organisation's
   * Artifactory), and why it is not inside the network if it is not. Asked of npm itself, at most every ten minutes.
   */
  let npmRegistryCheck: { at: number; value: string | undefined } | undefined
  async function npmRegistry(): Promise<string | undefined> {
    if (npmRegistryCheck !== undefined && Date.now() - npmRegistryCheck.at < 600_000) return npmRegistryCheck.value
    const registry = await new Promise<string | undefined>((resolve) => {
      const child = spawn(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['config', 'get', 'registry'], { windowsHide: true, shell: process.platform === 'win32', ...(workspaceRoot !== undefined ? { cwd: workspaceRoot } : {}) })
      let out = ''
      child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
      child.on('error', () => resolve(undefined))
      child.on('close', (code) => resolve(code === 0 ? out.trim() : undefined))
      setTimeout(() => child.kill(), 15_000).unref?.()
    })
    const value = registry === undefined || registry.length === 0 ? undefined : registry
    npmRegistryCheck = { at: Date.now(), value }
    return value
  }

  /** The Chrome server's problems for the web chat, with npm's registry checked when it runs through npx. */
  async function chromeProblems(server: string): Promise<string[]> {
    const config = mcp.serverConfig(server)
    const command = (config as { command?: string } | undefined)?.command ?? ''
    const npx = /(^|[\\/])npx(\.cmd)?$/i.test(command)
    void npx
    return chromeServerProblems(config)
  }

  /** Where an npx-started server downloads from, for the panel to show - npm's own answer, never judged here. */
  async function npxRegistryFor(server: string): Promise<{ registry?: string }> {
    const command = (mcp.serverConfig(server) as { command?: string } | undefined)?.command ?? ''
    if (!/(^|[\\/\s])npx(\.cmd)?(\s|$)/i.test(command)) return {}
    const registry = await npmRegistry()
    return registry !== undefined ? { registry } : {}
  }

  /** Rule 4 of guard.ts: the page address is a web address. */
  async function hostProblem(pageUrl: string): Promise<string | undefined> {
    const known = webChatHostChecks.get(pageUrl)
    if (known !== undefined && Date.now() - known.at < 600_000) return known.problem
    const problem = webChatAddressProblem(pageUrl)
    webChatHostChecks.set(pageUrl, { at: Date.now(), problem })
    return problem
  }

  /** Every rule in guard.ts for this page: the first sentence that stops it, or undefined. */
  async function webChatProblem(pageUrl: string, server: string | undefined): Promise<string | undefined> {
    if (server === undefined) return 'The Chrome DevTools MCP server chosen for the web chat is not connected (Settings → Agents → Web chat, and Settings → MCP).'
    const problems = await chromeProblems(server)
    if (problems.length > 0) return `The Chrome DevTools MCP server "${server}" may not be used for the web chat: ${problems.join(' ')}`
    return hostProblem(pageUrl)
  }

  const webChatTool = {
    destination: async () => {
      const setup = cachedWebChat ?? (await loadWebChat())
      if (setup === undefined) return undefined
      const backend = setup.backendUrl ?? new URL(setup.request.path, new URL(setup.pageUrl).origin).href
      const model = setup.modelOverride ?? setup.model
      return { backend, method: setup.method ?? 'replay', ...(model !== undefined ? { model } : {}) }
    },
    problem: async () => {
      const setup = cachedWebChat ?? (await loadWebChat())
      return setup === undefined ? 'The web chat is not set up.' : webChatProblem(setup.pageUrl, webChatServer())
    },
    ask: async (question: string) => {
      const setup = cachedWebChat ?? (await loadWebChat())
      const server = webChatServer()
      if (setup === undefined || server === undefined) throw new Error('The web chat or its Chrome DevTools MCP server is not available.')
      const throughWindow = async (why?: string): Promise<string> => {
        const read = await askThroughWindow(chromeAccess(server), setup, question)
        const how = why === undefined ? '' : `\n\n(Sent through the chat window: the direct request did not work - ${why})`
        return read.from === 'screen' ? `${read.answer}\n\n(Read off the web chat's screen: no reply from its backend was seen.)${how}` : `${read.answer}${how}`
      }
      if (setup.method === 'window') return throughWindow()
      // Direct to the approved address first (asked for: "even if the api site is different, it should work if I approved
      // it"); the chat window when that is refused or fails - never when the web chat says to sign in, which the window
      // would only hit too, nor when the reply has changed shape.
      try {
        return await askWebChat(chromeAccess(server), setup, question)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (/HTTP 40[13]/.test(message) || /not where the capture found it/.test(message)) throw error
        logger.info(`web chat: the direct request did not work (${message}); trying the chat window`)
        return throughWindow(message)
      }
    },
  }

  /**
   * The Test button: one fixed question, direct to the approved address and then through the chat window, each reported
   * on its own - so the user sees which way works here, rather than only that the fallback hid a failure.
   */
  let webChatTesting = false
  async function testWebChat(): Promise<void> {
    if (webChatTesting) return
    webChatTesting = true
    try {
      const setup = cachedWebChat ?? (await loadWebChat())
      const server = webChatServer()
      const results: WebChatTestResult[] = []
      const fail = (text: string): void => {
        post({ type: 'webChatTest', results: [{ way: 'direct', ok: false, text, ms: 0 }, { way: 'window', ok: false, text, ms: 0 }] })
      }
      if (setup === undefined) return fail('The web chat is not set up.')
      if (server === undefined) return fail('The Chrome DevTools MCP server chosen for the web chat is not connected.')
      const problem = await webChatProblem(setup.pageUrl, server)
      if (problem !== undefined && problem.length > 0) return fail(problem)
      const question = 'Reply with the single word: ready'
      const clip = (text: string): string => (text.length > 300 ? `${text.slice(0, 300)}…` : text)
      post({ type: 'webChatTest', running: 'direct' })
      let started = Date.now()
      let reply: string | undefined
      const shape = (): { shape?: string } => (reply === undefined ? {} : { shape: replyShape(reply) })
      try {
        const answer = await askWebChat(chromeAccess(server), setup, question, { onReply: (text) => (reply = text) })
        results.push({ way: 'direct', ok: true, text: clip(answer), ms: Date.now() - started, ...shape() })
      } catch (error) {
        results.push({ way: 'direct', ok: false, text: error instanceof Error ? error.message : String(error), ms: Date.now() - started, ...shape() })
      }
      post({ type: 'webChatTest', results, running: 'window' })
      started = Date.now()
      reply = undefined
      try {
        const read = await askThroughWindow(chromeAccess(server), setup, question, { onReply: (text) => (reply = text) })
        results.push({ way: 'window', ok: true, text: clip(read.answer), ms: Date.now() - started, from: read.from, ...shape() })
      } catch (error) {
        results.push({ way: 'window', ok: false, text: error instanceof Error ? error.message : String(error), ms: Date.now() - started, ...shape() })
      }
      post({ type: 'webChatTest', results })
    } finally {
      webChatTesting = false
    }
  }

  async function postWebChat(message?: string): Promise<void> {
    const setup = await loadWebChat()
    const servers = chromeServers()
    post({
      type: 'webChat',
      available: webChatFile !== undefined,
      ...(setup !== undefined
        ? {
            setup: {
              pageUrl: setup.pageUrl,
              backend: setup.backendUrl ?? new URL(setup.request.path, new URL(setup.pageUrl).origin).href,
              via: setup.method ?? 'replay',
              method: setup.request.method,
              ...(setup.model !== undefined ? { model: setup.model } : {}),
              ...(setup.modelOverride !== undefined ? { modelOverride: setup.modelOverride } : {}),
              fromPage: setup.request.fromPage,
              capturedAt: setup.capturedAt,
            },
          }
        : {}),
      chrome: {
        servers: await Promise.all(servers.map(async (name) => {
          const problems = await chromeProblems(name)
          const mode = chromeMode(mcp.serverConfig(name))
          return { name, problems, fixable: problems.length > 0 && fixChromeServer(mcp.serverConfig(name)) !== undefined, ...(mode !== undefined ? { mode } : {}), ...(await npxRegistryFor(name)) }
        })),
        ...(setup?.server !== undefined ? { chosen: setup.server } : {}),
      },
      ...(setup !== undefined ? { hostProblem: (await hostProblem(setup.pageUrl).catch((error: unknown) => String(error))) ?? '' } : {}),
      ...(message !== undefined ? { message } : {}),
    })
  }

  /**
   * "Fix it for me" on a Chrome server the web chat cannot use yet (asked for: "its tiring for me to go back and forth,
   * can you fix these for good"): the entry is rewritten with what the web chat needs (`fixChromeServer`) and saved
   * through the MCP tab's own save, which restarts the server. The panel shows the new arguments.
   */
  async function fixWebChatServer(server: string): Promise<void> {
    const fixed = fixChromeServer(mcp.serverConfig(server))
    if (fixed === undefined) {
      await postWebChat(`"${server}" cannot be fixed automatically - change it in Settings → MCP.`)
      return
    }
    await handleSaveMcpServer(server, server, fixed)
    const args = (fixed as { args?: string[] }).args ?? []
    await postWebChat(`Fixed "${server}": ${(fixed as { command: string }).command} ${args.join(' ')}. It is restarting with these options.`)
  }

  /** "Which Chrome": the person's own (--autoConnect) or one the server starts; saved like an MCP tab edit, restarting it. */
  async function setWebChatChrome(server: string, mode: 'own' | 'started'): Promise<void> {
    const config = mcp.serverConfig(server)
    const changed = config === undefined ? undefined : withChromeMode(config, mode)
    if (changed === undefined) {
      await postWebChat(`"${server}" names a Chrome by address - change it in Settings → MCP.`)
      return
    }
    await handleSaveMcpServer(server, server, changed)
    await postWebChat(
      mode === 'own'
        ? `"${server}" now uses your own Chrome. Switch remote debugging on once at chrome://inspect/#remote-debugging in that Chrome (Chrome 144 or newer).`
        : `"${server}" now opens a Chrome of its own. Sign in to the web chat in that Chrome once; it remembers. Only one app at a time can use it.`,
    )
  }

  function stopWebChatCapture(): void {
    if (webChatCapture?.timer !== undefined) clearInterval(webChatCapture.timer)
    webChatCapture = undefined
  }

  /** Starts the capture: checks every rule, opens or selects the chat tab, and watches for the phrase. */
  async function startWebChatCapture(pageUrl: string, chosen: string): Promise<void> {
    stopWebChatCapture()
    const problem = await webChatProblem(pageUrl, chromeServers().includes(chosen) ? chosen : undefined)
    if (problem !== undefined) {
      post({ type: 'webChatCapture', phase: 'failed', message: problem })
      return
    }
    const server = chosen
    const chrome = chromeAccess(server)
    const origin = new URL(pageUrl).origin
    const phrase = capturePhrase()
    // Reserved from now on: the assistant cannot drive the web chat's Chrome server. Any other is left as it was.
    mcp.reserve([server])
    const pageId = await selectWebChatPage(chrome, pageUrl)
    const installed = await runScript(chrome, watchScript(origin, phrase), pageId)
    if (installed['ok'] !== true) {
      post({ type: 'webChatCapture', phase: 'failed', message: String(installed['error'] ?? 'The page could not be watched.') })
      return
    }
    webChatCapture = { pageUrl, server, pageId, phrase, startedAt: Date.now(), candidates: [] }
    post({ type: 'webChatCapture', phase: 'waiting', phrase })
    const capture = webChatCapture
    let polling = false
    // An error that keeps coming back ends the capture and is shown - before, it was only logged, and the panel waited
    // for three minutes saying nothing (reported: an evaluate_script argument error surfaced only by chance).
    let failures = 0
    capture.timer = setInterval(() => {
      if (polling || webChatCapture !== capture) return
      polling = true
      void (async () => {
        try {
          if (Date.now() - capture.startedAt > 180_000) {
            stopWebChatCapture()
            post({ type: 'webChatCapture', phase: 'failed', message: 'Nothing carrying the phrase was seen in three minutes. Send it in the web chat tab Light Code opened (a new chat), then capture again.' })
            return
          }
          const read = await runScript(chrome, readCaptureScript(origin), capture.pageId)
          failures = 0
          if (read['ok'] !== true) {
            capture.pageId = await selectWebChatPage(chrome, pageUrl)
            return
          }
          if (read['ws'] === true) {
            stopWebChatCapture()
            post({ type: 'webChatCapture', phase: 'failed', message: 'This web chat sends messages over a WebSocket, which cannot be replayed safely - so the web chat cannot be used this way.' })
            return
          }
          const found = Array.isArray(read['found']) ? (read['found'] as CapturedRequest[]) : []
          if (found.length === 0) return
          const { candidates, refused } = candidatesFrom(found, pageUrl, capture.phrase)
          if (candidates.length === 0) {
            stopWebChatCapture()
            post({ type: 'webChatCapture', phase: 'failed', message: refused.length > 0 ? refused.join(' ') : 'The request carrying the phrase could not be used.' })
            return
          }
          if (capture.timer !== undefined) clearInterval(capture.timer)
          capture.candidates = candidates
          post({
            type: 'webChatCapture',
            phase: 'found',
            candidates: candidates.map((candidate) => ({
              backend: candidate.backend,
              method: candidate.method,
              ...(candidate.model !== undefined ? { model: candidate.model } : {}),
              answerPreview: candidate.answerPreview,
              fromPage: candidate.fromPage,
              window: candidate.window,
            })),
            refused,
          })
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          logger.warn(`web chat capture: ${message}`)
          failures += 1
          if (failures >= 3 && webChatCapture === capture) {
            stopWebChatCapture()
            post({ type: 'webChatCapture', phase: 'failed', message })
          }
        } finally {
          polling = false
        }
      })()
    }, 1500)
  }

  // ─── The decision model (Settings → Agents; `decision/`) ──────────────────────────────────────────

  /**
   * The decision model, when Settings → Agents names an OpenAI-compatible profile that still exists - otherwise
   * nothing about it exists: no routing, no loop verdicts, nothing shown. Its own auth strategy, beside the observers',
   * so asking it never throws away the chat's token.
   */
  /** The reranker's profile when one is chosen and is OpenAI-compatible (its server answers /rerank, not chat). */
  function rerankerFrom(config: LightCodeConfig): { model: RerankerModel; settings: RerankerSettings; label: string } | undefined {
    const settings = config.reranker
    const id = settings?.profileId
    if (settings === undefined || id === undefined) return undefined
    const found = (config.profiles ?? []).find((candidate) => candidate.id === id)
    if (found === undefined || found.wireFormat !== 'openai') return undefined
    const profile = withSeatModel(found, settings.model)
    const endpoint = settings.endpoint?.trim()
    return {
      model: {
        profile,
        http: httpClient,
        auth: observerStrategy(config, found),
        ...(endpoint !== undefined && endpoint !== '' ? { endpoint } : {}),
        ...(settings.exactUrl === true ? { exactUrl: true } : {}),
      },
      settings,
      label: seatLabel(found, settings.model),
    }
  }

  /**
   * What a search is given to rerank with, or undefined: no reranker, or that use switched off. Each search fetches
   * `candidates` and keeps what scores `minScore` or more.
   */
  function rerankingFor(use: 'docs' | 'teamSkills' | 'codebase' | 'picks', timeoutMs?: number): Reranking | undefined {
    const found = cachedReranker
    if (found === undefined || found.settings[use] === false) return undefined
    const what = { docs: 'Tool and skill search', teamSkills: 'Team skills search', codebase: 'Codebase search', picks: 'Skill and tool picks' }[use]
    return {
      scores: (query, texts, signal) => rerank(found.model, query, texts, { ...(signal !== undefined ? { signal } : {}), ...(timeoutMs !== undefined ? { timeoutMs } : {}) }),
      minScore: found.settings.minScore ?? DEFAULT_MIN_SCORE,
      candidates: found.settings.candidates ?? DEFAULT_CANDIDATES,
      // For the Auditor: what it put first, what it set aside, or that it did not answer and the search kept its order.
      report: (outcome) =>
        observerHub.event({
          kind: 'behind',
          at: Date.now(),
          area: 'reranker',
          summary: outcome.ok
            ? `${what}: the reranker (${found.model.profile.model}) reordered ${String(outcome.candidates)} candidates for "${outcome.query.slice(0, 80)}" in ${(outcome.ms / 1000).toFixed(1)} s - first ${outcome.first.map((f) => `${f.label} (${f.score.toFixed(2)})`).join(', ') || 'none'}${outcome.dropped > 0 ? `; set aside ${String(outcome.dropped)} below ${String(found.settings.minScore ?? DEFAULT_MIN_SCORE)}` : ''}.`
            : `${what}: the reranker (${found.model.profile.model}) did not answer (${outcome.error ?? 'no scores'}), so the search kept its own order.`,
        }),
    }
  }
  const withReranking = (use: 'docs' | 'teamSkills' | 'codebase'): { reranking?: Reranking } => {
    const reranking = rerankingFor(use)
    return reranking !== undefined ? { reranking } : {}
  }

  async function postReranker(error?: string, saved?: boolean): Promise<void> {
    const config = await loadSettings()
    const found = rerankerFrom(config)
    post({
      type: 'reranker',
      settings: config.reranker ?? {},
      profiles: (config.profiles ?? []).filter((profile) => profile.wireFormat === 'openai').map((profile) => ({ id: profile.id, label: profile.label })),
      ...(found !== undefined ? { label: found.label } : {}),
      ...(error !== undefined ? { error } : {}),
      ...(saved === true ? { saved } : {}),
    })
  }

  /** Test reranker: one question and four texts, one plainly the answer, so the order shows whether it works. */
  async function testReranker(): Promise<void> {
    const found = rerankerFrom(await loadSettings())
    const query = 'How do I deploy the pricing service to production?'
    const texts = [
      'Recipe for a lemon cake: flour, sugar, eggs and lemons.',
      'Deploying the pricing service: build the image, push it to the registry, then run the production release pipeline.',
      'The quarterly holiday calendar for the London office.',
      'Unit tests for the date parser and how to run them.',
    ]
    if (found === undefined) {
      post({ type: 'rerankerTest', result: { ok: false, query, order: [], error: 'Choose a provider profile for the reranker first.', ms: 0 } })
      return
    }
    const result = await rerank(found.model, query, texts, { timeoutMs: 20_000 })
    const order = (result.scores ?? []).map((score, index) => ({ text: texts[index] ?? '', score, expectedFirst: index === 1 })).sort((a, b) => b.score - a.score)
    post({
      type: 'rerankerTest',
      result: { ok: result.ok, query, order, ms: result.ms, ...(result.endpoint !== undefined ? { endpoint: result.endpoint } : {}), ...(result.error !== undefined ? { error: result.error } : {}) },
    })
  }

  // ─── The vision model (Settings → Agents → Vision model; `vision/`) ─────────────────────────────

  /** The vision model, or undefined when none is set or its profile is gone. Auth through its own strategy, never the chat's slot. */
  function visionModelFrom(config: LightCodeConfig): VisionModel | undefined {
    const id = config.visionModel?.profileId
    if (id === undefined) return undefined
    const found = (config.profiles ?? []).find((candidate) => candidate.id === id)
    if (found === undefined) return undefined
    const profile = withSeatModel(found, config.visionModel?.model)
    return {
      label: seatLabel(found, config.visionModel?.model),
      provider: () => createChatProvider(profile, httpClient, observerStrategy(config, found), logger, services.languageModels),
    }
  }

  const lookAtImageTool = createLookAtImageTool({
    vision: async () => visionModelFrom(await loadSettings()),
    onAnswer: (record) => {
      void afterVisionAnswer(record).catch((error: unknown) => logger.warn(`vision check: ${error instanceof Error ? error.message : String(error)}`))
    },
  })

  /** An image file named in a question to a specialist. */
  const IMAGE_PATH = /\.(png|jpe?g|gif|webp|bmp)\b/i

  /** Whether any specialist can be consulted now (Agent team, a strategy, or ask_agent in any mode). */
  function hasSpecialists(): boolean {
    return cachedTeam.some((agent) => agent.available)
  }

  /** How many image checks the Anti Hallucinator has made this turn (reset at each turn start). */
  let visionChecksThisTurn = 0

  /**
   * Images the chat model cannot see, saved to this session's drops folder (a read root) for `look_at_image`, with the
   * sentence that tells the chat model where they are. Undefined when there is no vision model.
   */
  async function stashForVision(images: { mediaType: string; data: string }[], source: string): Promise<string | undefined> {
    const vision = visionModelFrom(await loadSettings())
    if (vision === undefined || images.length === 0) return undefined
    const paths = await saveImages(path.join(droppedFilesDir, 'images'), images, source === 'user' ? 'attached' : source)
    observerHub.event({ kind: 'behind', at: Date.now(), area: 'vision', summary: `${String(paths.length)} image(s) from ${source === 'user' ? 'the user' : source} saved for ${vision.label}: ${paths.map((p) => path.basename(p)).join(', ')}` })
    return savedImagesNote(paths, source, vision.label, hasSpecialists())
  }

  /**
   * The same, for a message queued mid-turn, whose hand-over is synchronous. Unique names, never replacing a file.
   * Returns the paths written; an image that could not be written is left out.
   */
  function saveImagesNow(images: { mediaType: string; data: string }[]): string[] {
    const dir = path.join(droppedFilesDir, 'images')
    const saved: string[] = []
    try {
      mkdirSync(dir, { recursive: true })
    } catch {
      return saved
    }
    for (const image of images) {
      const ext = imageExtension(image.mediaType)
      for (let attempt = 1; attempt < 1000; attempt++) {
        const candidate = path.join(dir, `queued-${String(Date.now())}-${String(attempt)}${ext}`)
        try {
          writeFileSync(candidate, Buffer.from(image.data, 'base64'), { flag: 'wx' })
          saved.push(candidate)
          break
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') break
        }
      }
    }
    if (saved.length > 0) observerHub.event({ kind: 'behind', at: Date.now(), area: 'vision', summary: `${String(saved.length)} image(s) on a queued message saved for the vision model` })
    return saved
  }

  /**
   * After every `look_at_image` answer: recorded, and - when the Anti Hallucinator is on and the answer holds
   * something the agent may act on - checked against the picture. The guard's own model checks when it can see
   * images, else the vision model. A wrong detail becomes a note at the next step, like the guard's other findings.
   */
  async function afterVisionAnswer(record: { path: string; question: string; answer: VisionAnswer; image: ImageAttachment; model: string }): Promise<void> {
    observerHub.event({
      kind: 'behind',
      at: Date.now(),
      area: 'vision',
      summary: record.answer.ok
        ? `${record.model} read ${path.basename(record.path)} in ${String(Math.round(record.answer.ms / 1000))}s - asked: ${record.question.slice(0, 200)}`
        : `${record.model} could not read ${path.basename(record.path)}: ${record.answer.error ?? 'no answer'}`,
    })
    if (!record.answer.ok) return
    const config = await loadSettings()
    const guard = config.observers?.antiHallucination
    if (guard?.enabled !== true || config.visionModel?.observerCheck === false) return
    if (visionChecksThisTurn >= (config.visionModel?.checksPerTurn ?? 3)) return
    if (!worthChecking(record.question, record.answer.text)) return
    visionChecksThisTurn += 1
    const guardProfile = guard.profileId === undefined ? undefined : (config.profiles ?? []).find((p) => p.id === guard.profileId)
    const seated = guardProfile === undefined ? undefined : withSeatModel(guardProfile, guard.model)
    const guardSees = seated !== undefined && resolveModelCapabilities(seated.model, seated.modelCapabilities).supportsVision
    const checker: VisionModel | undefined =
      guardSees && guardProfile !== undefined && seated !== undefined
        ? { label: seatLabel(guardProfile, guard.model), provider: () => createChatProvider(seated, httpClient, observerStrategy(config, guardProfile), logger, services.languageModels) }
        : visionModelFrom(config)
    if (checker === undefined) return
    const check = await checkImageAnswer(checker, record.image, record.question, record.answer.text)
    const name = path.basename(record.path)
    observerHub.event({
      kind: 'behind',
      at: Date.now(),
      area: 'vision',
      summary: !check.ok
        ? `Anti Hallucinator could not check the reading of ${name}: ${check.error ?? 'no answer'}`
        : check.correct === true
          ? `Anti Hallucinator checked the reading of ${name} with ${checker.label}: correct`
          : check.correct === false
            ? `Anti Hallucinator checked the reading of ${name} with ${checker.label}: wrong - ${(check.problems ?? '').slice(0, 300)}`
            : `Anti Hallucinator checked the reading of ${name} with ${checker.label}: no clear verdict`,
    })
    if (check.ok && check.correct === false) {
      observerHub.addNote({
        severity: 'high',
        note: `The reading of ${name} may be wrong. A second look with ${checker.label} found: ${(check.problems ?? '').slice(0, 1500)}\nAsk look_at_image again, more specifically, before acting on that detail.`,
      })
    }
  }

  function decisionModelFrom(config: LightCodeConfig): { model: DecisionModel; label: string } | undefined {
    const id = config.decisionModel?.profileId
    if (id === undefined) return undefined
    const found = (config.profiles ?? []).find((candidate) => candidate.id === id)
    if (found === undefined || found.wireFormat !== 'openai') return undefined
    const profile = withSeatModel(found, config.decisionModel?.model)
    const endpoint = config.decisionModel?.endpoint
    return { model: { profile, http: httpClient, auth: observerStrategy(config, found), ...(endpoint !== undefined && endpoint.trim() !== '' ? { endpoint: endpoint.trim() } : {}) }, label: seatLabel(found, config.decisionModel?.model) }
  }

  /** One question, recorded in the audit record with its probabilities and what was done with it. */
  async function askDecisionModel(
    purpose: string,
    question: DecisionQuestion,
    outcome: (decision: Decision) => string,
    signal?: AbortSignal,
    timeoutMs = 10_000,
  ): Promise<Decision | undefined> {
    const found = decisionModelFrom(await loadSettings())
    if (found === undefined) return undefined
    const decision = await decide(found.model, question, { ...(signal !== undefined ? { signal } : {}), timeoutMs })
    if (!decision.ok) logger.info(`decision model (${purpose}): ${decision.error ?? 'no answer'}`)
    observerHub.event({
      kind: 'decision',
      at: Date.now(),
      purpose,
      question: question.question,
      outcome: outcome(decision),
      ...(decision.probabilities !== undefined ? { probabilities: decision.probabilities } : {}),
    })
    return decision
  }

  async function postVisionModel(error?: string): Promise<void> {
    const config = await loadSettings()
    const found = visionModelFrom(config)
    let chatSeesImages = false
    try {
      const active = resolveActiveProfile(config)
      chatSeesImages = resolveModelCapabilities(active.model, active.modelCapabilities).supportsVision
    } catch {
      // No chat profile yet.
    }
    post({
      type: 'visionModel',
      settings: config.visionModel ?? {},
      profiles: (config.profiles ?? []).map((profile) => ({ id: profile.id, label: profile.label })),
      chatSeesImages,
      ...(found !== undefined ? { label: found.label } : {}),
      ...(error !== undefined ? { error } : {}),
    })
  }

  async function postDecisionModel(error?: string): Promise<void> {
    const config = await loadSettings()
    const found = decisionModelFrom(config)
    post({
      type: 'decisionModel',
      settings: config.decisionModel ?? {},
      profiles: (config.profiles ?? []).filter((profile) => profile.wireFormat === 'openai').map((profile) => ({ id: profile.id, label: profile.label })),
      ...(found !== undefined ? { label: found.label } : {}),
      ...(error !== undefined ? { error } : {}),
    })
  }

  /** Two sample questions, so the first real call shows whether this deployment's answers can be read. */
  async function testDecisionModel(): Promise<void> {
    const found = decisionModelFrom(await loadSettings())
    if (found === undefined) {
      post({ type: 'decisionModelTest', results: [{ question: 'Pick a profile first.', expected: '', ok: false, source: 'none', error: 'No decision model is set up.', raw: '', ms: 0 }] })
      return
    }
    const samples: { question: DecisionQuestion; expected: string }[] = [
      { question: { kind: 'yesno', question: 'Is the number in the input even?', inputs: { text: '42' } }, expected: 'yes' },
      {
        question: {
          kind: 'choice',
          question: 'Which specialist should handle this request?',
          options: [
            { id: 'tester', label: 'Tester', description: 'writes and runs tests' },
            { id: 'writer', label: 'Writer', description: 'writes documentation' },
            { id: 'dba', label: 'Database expert', description: 'SQL and schemas' },
          ],
          inputs: { text: 'Write unit tests for the date parser and run them.' },
        },
        expected: 'tester',
      },
    ]
    const results: DecisionTestResult[] = []
    for (const sample of samples) {
      const decision = await decide(found.model, sample.question, { timeoutMs: 20_000 })
      results.push({
        question: `${sample.question.question} (${sample.question.inputs?.text ?? ''})`,
        expected: sample.expected,
        ok: decision.ok,
        source: decision.source,
        ...(decision.probabilities !== undefined ? { probabilities: decision.probabilities } : {}),
        ...(decision.error !== undefined ? { error: decision.error } : {}),
        raw: decision.raw,
        ms: decision.ms,
      })
    }
    post({ type: 'decisionModelTest', results })
  }

  /**
   * Agent team mode: the specialist the decision model sends this message to, or undefined (the main assistant, not
   * sure enough, or no decision model). Never under a strategy - the strategy already says who acts.
   */
  async function routeMessage(text: string, signal: AbortSignal): Promise<{ role: string; name: string; probability: number } | undefined> {
    const settings = cachedDecision
    if (settings?.profileId === undefined || settings.routing === false || activeStrategy !== undefined) return undefined
    const team = cachedTeam.filter((agent) => agent.available)
    if (team.length === 0 || text.trim().length === 0) return undefined
    const threshold = settings.routeThreshold ?? DEFAULT_ROUTE_THRESHOLD
    const decision = await askDecisionModel(
      'Agent team routing',
      routeQuestion(text, team, conversation.toArray()),
      (d) => {
        const routed = routedRole(d, threshold)
        if (!d.ok) return `not used: ${d.error ?? 'no answer'}`
        if (routed !== undefined) return `routed to ${routed.role}`
        return `main assistant (best ${d.best?.id ?? '?'} ${(d.best?.probability ?? 0).toFixed(2)}, threshold ${threshold.toFixed(2)})`
      },
      signal,
    )
    if (decision === undefined) return undefined
    if (!decision.ok) {
      post({ type: 'decisionRoute', note: `The decision model did not answer, so the main assistant decides who helps (${decision.error ?? 'no answer'}).` })
      return undefined
    }
    const routed = routedRole(decision, threshold)
    if (routed === undefined) {
      post({ type: 'decisionRoute' })
      return undefined
    }
    const name = team.find((agent) => agent.role === routed.role)?.name ?? routed.role
    post({ type: 'decisionRoute', role: routed.role, name, probability: routed.probability })
    return { ...routed, name }
  }

  /**
   * A strategy loop's verdicts from the decision model, by edge id: for each back-and-forth this answer judges, with an
   * "until" condition. Empty when there is no decision model, loop judging is off, or it is not sure either way.
   */
  async function judgeLoops(
    strategy: Strategy,
    role: string,
    answer: string,
    roleName: (r: string) => string,
  ): Promise<Map<string, { met: boolean; detail: string }>> {
    const judged = new Map<string, { met: boolean; detail: string }>()
    const settings = cachedDecision
    if (settings?.profileId === undefined || settings.judgeLoops === false) return judged
    const threshold = settings.loopThreshold ?? DEFAULT_LOOP_THRESHOLD
    await Promise.all(
      strategy.edges.map(async (edge) => {
        if (edge.twoWay !== true || edge.until === undefined || edge.until.trim().length === 0) return
        const from = strategy.nodes.find((node) => node.id === edge.from)
        const to = strategy.nodes.find((node) => node.id === edge.to)
        if (from === undefined || to === undefined || to.role !== role || from.role === role) return
        const work = latestStrategyAnswer(from.role) ?? ''
        const decision = await askDecisionModel(
          `Strategy loop ${roleName(from.role)} ⇄ ${roleName(to.role)}`,
          {
            kind: 'yesno',
            question: `Is this condition met: "${edge.until}"?`,
            inputs: { text: `Work handed in by ${roleName(from.role)}:\n${work.slice(0, 12_000)}\n\nReview by ${roleName(to.role)}:\n${answer.slice(0, 12_000)}` },
          },
          (d) => {
            const verdict = loopVerdict(d, threshold)
            return verdict === undefined ? `left to the wording of ${roleName(to.role)}` : verdict.met ? 'met' : 'not met'
          },
        )
        const verdict = decision === undefined ? undefined : loopVerdict(decision, threshold)
        if (verdict !== undefined) judged.set(edge.id, verdict)
      }),
    )
    return judged
  }

  /**
   * The TLS material for the Rust process, from the strategy - so from `resolveConnectionTls`, the one
   * resolver (§10). As PEM text: rustls takes no PFX and no encrypted key, so an encrypted key is decrypted
   * here with its passphrase, and a PFX is left out with a reason.
   */
  async function observerTls(strategy: AuthStrategy): Promise<{ tls?: ObserverModelSpec['tls']; warning?: string }> {
    const tls = await strategy.tls?.()
    if (tls === undefined) return {}
    const out: NonNullable<ObserverModelSpec['tls']> = {}
    if (tls.ca !== undefined) out.ca = tls.ca.map((pem) => pem.toString('utf8'))
    if (tls.rejectUnauthorized === false) out.rejectUnauthorized = false
    let warning: string | undefined
    if (tls.cert !== undefined && tls.key !== undefined) {
      out.cert = tls.cert.toString('utf8')
      const key = createPrivateKey(tls.passphrase !== undefined ? { key: tls.key, passphrase: tls.passphrase } : { key: tls.key })
      out.key = key.export({ type: 'pkcs8', format: 'pem' }).toString()
    } else if (tls.pfx !== undefined) {
      warning = 'The client certificate is a .pfx, which the observer process cannot present; it connects without one. If the gateway requires it, use a PEM certificate and key.'
    }
    return { tls: out, ...(warning !== undefined ? { warning } : {}) }
  }

  async function resolveAuditIndex(config: LightCodeConfig): Promise<AuditIndex | undefined> {
    const auditor = config.observers?.auditor
    if (auditor?.enabled !== true || auditor.opensearch === false) return undefined
    const stores = config.vectorStores ?? {}
    const active = config.activeVectorStoreId !== undefined && stores[config.activeVectorStoreId]?.kind === 'opensearch' ? config.activeVectorStoreId : undefined
    const id = auditor.storeId ?? active ?? Object.keys(stores).find((key) => stores[key]?.kind === 'opensearch')
    const store = id !== undefined ? stores[id] : undefined
    if (id === undefined || store === undefined || store.kind !== 'opensearch') return undefined
    const name = auditIndexName(cachedAttribution.author ?? os.userInfo().username)
    if (observerIndex !== undefined && observerIndex.index === name) return observerIndex
    try {
      return new AuditIndex(httpClient, await vectorStoreConnectionFor(store, id), name)
    } catch (error) {
      logger.warn(`audit index: ${error instanceof Error ? error.message : String(error)}`)
      return undefined
    }
  }

  async function startObserver(
    role: ObserverRole,
    hooks: { onResult: (reply: unknown, raw: string) => void; onStatus: (status: ObserverStatus) => void },
  ): Promise<ObserverAgent | { problem: string }> {
    const config = (await configManager.load()).config
    const settings = role === 'auditor' ? config.observers?.auditor : config.observers?.antiHallucination
    const name = role === 'auditor' ? 'The Auditor' : 'The Anti Hallucinator'
    if (settings?.profileId === undefined) {
      return { problem: role === 'auditor' ? 'Recording only: choose a model for the Auditor to have each step reviewed and judged as well.' : 'Choose a model for the Anti Hallucinator.' }
    }
    const found = (config.profiles ?? []).find((p) => p.id === settings.profileId)
    if (found === undefined) return { problem: `${name}'s provider profile no longer exists. Choose another.` }
    const profile = withSeatModel(found, settings.model)
    if (profile.wireFormat === 'vscode-lm') return { problem: `${name} runs in its own process and cannot use GitHub Copilot through VS Code. Choose a profile that talks OpenAI, Anthropic or Gemini.` }
    const exe = services.fastFs
    const ops = await fastFsAnswered
    if (exe === undefined || ops === undefined || !ops.has('watch')) {
      return {
        problem: `${name} runs on the Rust helper (fire-fs ${exe === undefined ? 'is not available in this host' : 'here is older than this build and has no "watch"'}). It ships with Fire Code and the Windows VS Code extension, and the Node host uses Fire Code's when it is installed.`,
      }
    }
    const strategy = observerStrategy(config, profile)
    let tls: Awaited<ReturnType<typeof observerTls>>
    try {
      tls = await observerTls(strategy)
    } catch (error) {
      return { problem: `${name} could not load the profile's certificates: ${error instanceof Error ? error.message : String(error)}` }
    }
    if (tls.warning !== undefined) logger.warn(`${name}: ${tls.warning}`)
    const capabilities = withReportedWindow(resolveModelCapabilities(profile.model, profile.modelCapabilities), await reportedWindowFor(config, profile), profile.modelCapabilities)
    const context = { workspace: workspaceRoot ?? '(no folder)', project: projectName(config, workspaceRoot) ?? 'unnamed', user: cachedAttribution.author ?? os.userInfo().username }
    return new ObserverAgent({
      exe,
      role,
      system: role === 'auditor' ? auditorPrompt({ ...context, instructions: settings.prompt }) : guardPrompt({ ...context, instructions: settings.prompt, memory: memoryOn(config) }),
      window: capabilities.contextWindow,
      model: {
        wire: profile.wireFormat,
        baseUrl: profile.baseUrl,
        model: profile.model,
        ...(profile.maxTokens !== undefined ? { maxTokens: profile.maxTokens } : {}),
        ...(profile.headers !== undefined ? { headers: profile.headers } : {}),
        ...(tls.tls !== undefined ? { tls: tls.tls } : {}),
      },
      async resolveAuth(force) {
        if (force) await strategy.onUnauthorized?.()
        return strategy.resolveHeaders()
      },
      onResult: hooks.onResult,
      onStatus: hooks.onStatus,
      log: (message) => logger.info(message),
    })
  }

  let observersPostTimer: ReturnType<typeof setTimeout> | undefined
  const observerHub = new ObserverHub({
    storageDir,
    workspace: workspaceRoot ?? storageDir,
    workspaceId: workspaceAuditFolder(workspaceRoot ?? storageDir),
    session: newSessionId(),
    user: () => cachedAttribution.author ?? os.userInfo().username,
    project: () => cachedAttribution.project ?? 'unnamed',
    task: () => activeTaskId,
    secretValues: () => cachedSecretValues,
    riskyRules: () => cachedRiskyCommands,
    /*
     * The second caller of `desktopNotify` after the `notify` tool, asked for in these words: "if in firecode, it
     * can notify with windows notification". A warning toast where there is no desktop notification.
     */
    notify: (message) => (services.desktopNotify !== undefined ? services.desktopNotify({ message, level: 'warning' }) : ui.showWarning(message)),
    log: (message) => logger.warn(message),
    changed: () => {
      if (observersPostTimer !== undefined) return
      observersPostTimer = setTimeout(() => {
        observersPostTimer = undefined
        void postObservers()
      }, 300)
      observersPostTimer.unref?.()
    },
    index: () => observerIndex,
    startAgent: startObserver,
    // With a decision model (Settings → Agents) and its first pass on: steps it is sure of wait for the next review.
    firstPass: (step, goal) => antiHallucinatorFirstPass(step, goal),
    // The codebase's memory: points the Anti Hallucinator proposes are kept, and the panel is told.
    remember: (points, from) => {
      if (memoryFile === undefined) return
      void addMemory(memoryFile, points.map((text) => ({ text, from, by: 'anti-hallucinator' as const })))
        .then(async (added) => {
          if (added.length === 0) return
          logger.info(`memory: kept ${String(added.length)} point(s) from the user's guidance`)
          for (const entry of added) observerHub.event({ kind: 'behind', at: Date.now(), area: 'memory', summary: `Memory: the Anti Hallucinator kept "${entry.text}"` })
          await postMemory()
        })
        .catch((error: unknown) => logger.warn(`memory: could not save - ${error instanceof Error ? error.message : String(error)}`))
    },
    memoryUsed: (numbers) => {
      if (memoryFile === undefined) return
      const ids = numbers.map((n) => memoryShown[n - 1]?.id).filter((id): id is string => id !== undefined)
      for (const n of numbers) {
        const entry = memoryShown[n - 1]
        if (entry !== undefined) observerHub.event({ kind: 'behind', at: Date.now(), area: 'memory', summary: `Memory: the Anti Hallucinator redirected the agent with "${entry.text}"` })
      }
      void noteMemoryUsed(memoryFile, ids).then(() => postMemory()).catch(() => undefined)
    },
  })

  /**
   * The models set to take part in a request besides the main one, written on its turnStart record so the Auditor's
   * report can say who was involved: the decision model, the reranker, the Auditor and the Anti Hallucinator.
   */
  function turnParticipants(config: LightCodeConfig): { participants?: Record<string, string> } {
    const model = (id: string | undefined, seat?: string): string | undefined => {
      const found = id === undefined ? undefined : (config.profiles ?? []).find((p) => p.id === id)
      return found === undefined ? undefined : withSeatModel(found, seat).model
    }
    const out: Record<string, string> = {}
    const decision = model(config.decisionModel?.profileId, config.decisionModel?.model)
    if (decision !== undefined) out['decision model'] = decision
    const reranker = model(config.reranker?.profileId, config.reranker?.model)
    if (reranker !== undefined) out['reranker'] = reranker
    const vision = model(config.visionModel?.profileId, config.visionModel?.model)
    if (vision !== undefined) out['vision model'] = vision
    const auditor = config.observers?.auditor?.enabled === true ? model(config.observers.auditor.profileId, config.observers.auditor.model) : undefined
    if (auditor !== undefined) out['Auditor'] = auditor
    const guard = config.observers?.antiHallucination?.enabled === true ? model(config.observers.antiHallucination.profileId, config.observers.antiHallucination.model) : undefined
    if (guard !== undefined) out['Anti Hallucinator'] = guard
    return Object.keys(out).length > 0 ? { participants: out } : {}
  }

  /** Settings -> Project -> Memory. */
  async function postMemory(message?: string): Promise<void> {
    const config = await loadSettings()
    post({
      type: 'codebaseMemory',
      available: memoryFile !== undefined,
      enabled: memoryOn(config),
      guardOn: config.observers?.antiHallucination?.enabled === true,
      entries: await readMemory(memoryFile),
      ...(message !== undefined ? { message } : {}),
    })
  }

  /**
   * The Anti Hallucinator's first pass: asked for as "does it work with anti halucinator too". A Yes/No question to the
   * decision model about the step that just ended - grounded in its tool results, and still on the user's request? Sure
   * at `firstPassThreshold` (default 0.85) means the full review waits for the next step; anything else is reviewed
   * as always. No decision model, or the pass switched off: undefined, and every step is reviewed.
   */
  async function antiHallucinatorFirstPass(step: readonly ObservedEvent[], goal: string): Promise<boolean | undefined> {
    const settings = cachedDecision
    if (settings?.profileId === undefined || settings.firstPass === false) return undefined
    const threshold = settings.firstPassThreshold ?? DEFAULT_FIRST_PASS_THRESHOLD
    const decision = await askDecisionModel(
      'Anti Hallucinator first pass',
      { kind: 'yesno', question: FIRST_PASS_QUESTION, inputs: { text: describeStep(step, goal) } },
      (d) => (d.probabilities?.['yes'] !== undefined && d.probabilities['yes'] >= threshold ? 'grounded: review waits' : 'reviewed'),
    )
    const yes = decision?.probabilities?.['yes']
    return decision?.ok === true && yes !== undefined ? yes >= threshold : undefined
  }

  let observerKey = ''
  let observerModelKey = ''
  let auditPruned = false
  /** Brings the observers in line with the settings. Cheap when nothing changed; called on every settings load. */
  async function applyObserverSettings(given?: LightCodeConfig): Promise<void> {
    const config = given ?? (await configManager.load()).config
    const o = config.observers ?? {}
    const settings: ObserverSettings = {
      auditor: { enabled: o.auditor?.enabled === true, recordReasoning: o.auditor?.recordReasoning !== false, notify: o.auditor?.notify !== false },
      guard: { enabled: o.antiHallucination?.enabled === true },
    }
    observerIndex = await resolveAuditIndex(config)
    const profileOf = (id: string | undefined): unknown => (config.profiles ?? []).find((p) => p.id === id)
    // The prompts too: an edited one takes effect by starting the process afresh with it.
    const modelKey = JSON.stringify([profileOf(o.auditor?.profileId), profileOf(o.antiHallucination?.profileId), o.auditor?.model ?? '', o.antiHallucination?.model ?? '', config.tls ?? null, config.certDir ?? null, o.auditor?.prompt ?? '', o.antiHallucination?.prompt ?? ''])
    const key = `${JSON.stringify(settings)}|${modelKey}`
    if (key === observerKey) return
    const restart = observerKey !== '' && modelKey !== observerModelKey
    observerKey = key
    observerModelKey = modelKey
    await observerHub.configure(settings)
    if (restart) await observerHub.restart()
    auditRecordExists = settings.auditor.enabled || existsSync(observerHub.journalFolder)
    if (settings.auditor.enabled && !auditPruned) {
      auditPruned = true
      void pruneAudit(storageDir, o.auditor?.retentionDays ?? 90).then((n) => {
        if (n > 0) logger.info(`audit journal: removed ${String(n)} day file(s) past retention`)
      })
    }
  }

  async function postObservers(): Promise<void> {
    const config = (await configManager.load()).config
    const ops = await fastFsAnswered
    post({
      type: 'observers',
      hasWorkspace: workspaceRoot !== undefined,
      config: config.observers ?? {},
      state: observerHub.panel(observerIndex?.index),
      profiles: (config.profiles ?? []).map((p) => ({ id: p.id, label: p.label, model: p.model, usable: p.wireFormat !== 'vscode-lm' })),
      helper: services.fastFs !== undefined && ops !== undefined && ops.has('watch'),
      opensearch: Object.values(config.vectorStores ?? {}).some((store) => store.kind === 'opensearch'),
    })
  }

  async function handleSaveObservers(input: unknown): Promise<void> {
    const parsed = observersConfigSchema.safeParse(input)
    if (!parsed.success) {
      post({ type: 'observersError', message: `Not saved: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}` })
      return
    }
    const value = Object.keys(parsed.data).length > 0 ? parsed.data : undefined
    // Per project, under the Project tab: watching one project is not watching all of them.
    if (workspaceRoot !== undefined) await configManager.saveForWorkspace({ observers: value })
    else await configManager.save('user', { observers: value } as LightCodeConfig)
    await applyObserverSettings()
    await postObservers()
  }

  /** The newest journal file, in the editor where there is one; otherwise the panel already shows the folder. */
  async function handleOpenAuditFolder(): Promise<void> {
    const folder = observerHub.journalFolder
    const names = (await fs.readdir(folder).catch(() => [] as string[])).filter((name) => name.endsWith('.jsonl')).sort()
    const newest = names.at(-1)
    if (newest === undefined) {
      ui.showInfo(`Nothing recorded yet. The journal will be in ${folder}`)
      return
    }
    if (ui.openFile !== undefined) await ui.openFile(path.join(folder, newest))
    else ui.showInfo(`The audit journal is in ${folder} (newest: ${newest}).`)
  }

  // ─── The Files panel (`ArtifactsButton.tsx`, `artifacts/artifacts.ts`) ───

  /** What the panel may offer: opening on this machine is the host's call, and absent on a shared server. */
  function artifactOpens(): { open: boolean; reveal: boolean } {
    return { open: ui.openWithDefaultApp !== undefined || ui.openFile !== undefined, reveal: ui.revealInFolder !== undefined }
  }

  async function handleRequestArtifacts(): Promise<void> {
    if (workspaceRoot === undefined) {
      post({ type: 'artifacts', error: 'No folder is open, so there are no files to show.', opens: artifactOpens() })
      return
    }
    try {
      const list = await listArtifacts({
        fs: new NodeFileSystem(),
        root: workspaceRoot,
        since: activeTaskCreatedAt,
        writes: agentWrites(conversation.toArray(), workspaceRoot),
      })
      post({ type: 'artifacts', list, opens: artifactOpens() })
    } catch (error) {
      post({ type: 'artifacts', error: `Could not list the files in ${workspaceRoot}: ${error instanceof Error ? error.message : String(error)}`, opens: artifactOpens() })
    }
  }

  async function handleDescribeArtifact(relative: string): Promise<void> {
    if (workspaceRoot === undefined) return
    try {
      const writes = agentWrites(conversation.toArray(), workspaceRoot).get(artifactKey(relative))
      const info = await describeArtifact(workspaceRoot, relative, denylist, writes)
      post({ type: 'artifactInfo', path: relative, info })
    } catch (error) {
      post({ type: 'artifactInfo', path: relative, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Open or reveal a listed file. Confined again here - the path comes from the panel - and refused for a
   * denied path, so the panel cannot be used to open what no tool may read.
   */
  async function handleOpenArtifact(relative: string, how: 'open' | 'reveal'): Promise<void> {
    if (workspaceRoot === undefined) return
    const absolute = await confine(path.resolve(workspaceRoot, relative), workspaceRoot)
    if (await denylist.isDenied(absolute)) {
      ui.showWarning(`${relative} is on the deny list, so it is not opened.`)
      return
    }
    if (how === 'reveal') {
      if (ui.revealInFolder !== undefined) await ui.revealInFolder(absolute)
      return
    }
    // Text and code open in the editor where there is one (VS Code); everything else in its usual program.
    const editable = ['code', 'text', 'data'].includes(kindOf(absolute)) || /\.(md|markdown|csv|tsv|html?)$/i.test(absolute)
    if (editable && ui.openFile !== undefined && ui.editsInPanel !== true) await ui.openFile(absolute)
    else if (ui.openWithDefaultApp !== undefined) await ui.openWithDefaultApp(absolute)
    else if (ui.openFile !== undefined) await ui.openFile(absolute)
  }

  // ─── Team admins and owners' approval (Settings → Project, Settings → Team reviews; `team/admins.ts`) ───

  /** The Windows user id - never a name typed in settings - for admins, owners and who changed what. */
  const teamMe = windowsUserId()
  let teamStore: TeamStore | undefined
  let teamStoreProblem: string | undefined
  let teamAdminsCache: { list: AdminList | undefined; at: number } | undefined

  /** The team's index on the active OpenSearch connection (else the first one), named after the project. */
  async function resolveTeamStore(config: LightCodeConfig): Promise<TeamStore | undefined> {
    const stores = config.vectorStores ?? {}
    const active = config.activeVectorStoreId !== undefined && stores[config.activeVectorStoreId]?.kind === 'opensearch' ? config.activeVectorStoreId : undefined
    const id = active ?? Object.keys(stores).find((key) => stores[key]?.kind === 'opensearch')
    const store = id !== undefined ? stores[id] : undefined
    if (id === undefined || store === undefined || store.kind !== 'opensearch') {
      teamStoreProblem = 'Team admins and reviews are kept in OpenSearch: connect one in Settings → Search first.'
      return undefined
    }
    const index = teamIndexName(projectSlug(projectName(config, workspaceRoot)))
    if (teamStore !== undefined && teamStore.index === index) return teamStore
    try {
      teamStoreProblem = undefined
      teamAdminsCache = undefined
      return new TeamStore(httpClient, await vectorStoreConnectionFor(store, id), index)
    } catch (error) {
      teamStoreProblem = error instanceof Error ? error.message : String(error)
      return undefined
    }
  }

  /** The admin list, at most a minute old: it decides every write to a shared skill or tool. */
  async function teamAdminList(fresh = false): Promise<AdminList | undefined> {
    const store = teamStore
    if (store === undefined) return undefined
    if (!fresh && teamAdminsCache !== undefined && Date.now() - teamAdminsCache.at < 60_000) return teamAdminsCache.list
    const list = await store.admins()
    teamAdminsCache = { list, at: Date.now() }
    return list
  }

  /** Where a skill or tool of this name is loaded from here, if anywhere. */
  function teamItemFile(kind: TeamKind, name: string): string | undefined {
    if (kind === 'skill') {
      const found = skills.find((skill) => skill.name === name)
      return found !== undefined && !isPersonalSkill(found) ? found.filePath : undefined
    }
    return python.findTool(name)?.filePath
  }

  /**
   * The hook the write tools call (`teamReview`): undefined - write as before - unless the team has admins and
   * somebody else owns this name. An owner not yet recorded is taken from the file's author label, once.
   */
  function teamReviewFor(kind: TeamKind): NonNullable<SkillToolContext['teamReview']> {
    return {
      needed: async (name) => {
        const store = teamStore
        if (store === undefined) return undefined
        const admins = await teamAdminList()
        if (admins === undefined || admins.ids.length === 0) return undefined
        const file = teamItemFile(kind, name)
        const existing = file !== undefined ? await fs.readFile(file, 'utf8').catch(() => '') : ''
        let owner = await store.owner(kind, name)
        if (owner === undefined && existing.length > 0) {
          const author = readAttribution(kind, existing).author
          if (author !== undefined) owner = await store.registerOwner(kind, name, author)
        }
        if (owner === undefined && existing.length === 0) return undefined
        if (!reviewNeeded(admins, owner, teamMe)) return undefined
        return { owner: owner ?? 'a team admin', existing }
      },
      submit: async (request) => {
        const store = teamStore
        if (store === undefined) throw new Error('The team index is not reachable, so the change could not be sent for review. Nothing was written.')
        const owner = request.owner === 'a team admin' ? '' : request.owner
        await store.submit({ kind, name: request.name, owner, by: teamMe, content: request.content, existingContent: request.existingContent })
        void postTeam()
        return (
          `Not saved: "${request.name}" belongs to ${request.owner}, so the change was sent to them (or a team admin) for approval. ` +
          'Nobody uses it - you included - until it is approved; then it reaches everyone at their next sync. Tell the user this; do not try to write it another way.'
        )
      },
      saved: async (name) => {
        // A new skill or tool, or the owner's own: the first save records who owns it, once.
        if (teamStore === undefined || (await teamAdminList()) === undefined) return
        await teamStore.registerOwner(kind, name, teamMe).catch((error: unknown) => logger.warn(`team: could not record the owner of ${name}: ${String(error)}`))
      },
    }
  }

  /**
   * Publishes an approved change where the team keeps it: a bucket folder (uploaded), the team repository
   * (committed), or the project folder - through the same paths a save takes, so colleagues get it on their sync.
   */
  async function publishTeamChange(review: TeamReview): Promise<{ ok: boolean; message: string }> {
    const file = teamItemFile(review.kind, review.name)
    if (file === undefined) return { ok: false, message: `"${review.name}" is not loaded here any more, so there is nothing to update. Reject it, or restore it first.` }
    if (review.kind === 'skill') {
      const shared = await writeTeamMonitorSkill(file, review.content)
      if (shared.ok || !shared.message.includes('is not in a bucket folder')) return shared
      await writeFileAtomically(file, review.content)
      scheduleTeamRepoPush()
      await refreshSkills()
      return { ok: true, message: `Saved in ${file}; it reaches colleagues through this project's own sharing.` }
    }
    const enabled = cachedToolMirrors.filter((each) => each.enabled === true)
    const index = mirroredToolsDirs.findIndex((dir) => samePath(path.dirname(file), dir))
    try {
      await writeFileAtomically(file, review.content)
      const mirror = index >= 0 ? enabled[index] : undefined
      if (mirror !== undefined) {
        const target = targetById(cachedS3, mirror.connectionId)
        if (target === undefined || target.readOnly === true) return { ok: false, message: `${target?.label ?? mirror.connectionId} is read-only here, so the approved tool cannot be published from this computer.` }
        await uploadToS3({ target, ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}), relative: path.basename(file), contents: Buffer.from(review.content, 'utf8') })
        return { ok: true, message: `Uploaded to the bucket ${target.label}; colleagues get it at their next sync and approve its code once, as for any tool.` }
      }
      scheduleTeamRepoPush()
      return { ok: true, message: `Saved in ${file}; colleagues get it through the team's sharing and approve its code once, as for any tool.` }
    } finally {
      await python.refresh().catch(() => undefined)
    }
  }

  async function postTeam(): Promise<void> {
    const config = (await configManager.load()).config
    teamStore = await resolveTeamStore(config)
    const base = { type: 'team' as const, me: teamMe, hasWorkspace: workspaceRoot !== undefined }
    if (teamStore === undefined) {
      post({ ...base, available: false, problem: teamStoreProblem ?? 'Not available.', canEditAdmins: false, isAdmin: false, reviews: [], showTab: false })
      return
    }
    try {
      const admins = await teamAdminList(true)
      const isAdmin = admins?.ids.includes(teamMe) ?? false
      const all = await teamStore.reviews()
      // An admin sees every review; anyone else what they own or sent.
      const mine = all.filter((r) => isAdmin || normaliseUserId(r.owner) === teamMe || r.by === teamMe)
      post({
        ...base,
        available: true,
        index: teamStore.index,
        ...(admins !== undefined ? { admins: { ids: admins.ids, by: admins.by, at: admins.at } } : {}),
        canEditAdmins: mayEditAdmins(admins, teamMe),
        isAdmin,
        reviews: mine.map((r) => ({
          id: r.id,
          kind: r.kind,
          name: r.name,
          owner: r.owner,
          by: r.by,
          at: r.at,
          status: r.status,
          content: r.content,
          existingContent: r.existingContent,
          canDecide: r.status === 'pending' && mayDecide(r, admins, teamMe),
          ...(r.decidedBy !== undefined ? { decidedBy: r.decidedBy } : {}),
          ...(r.decidedAt !== undefined ? { decidedAt: r.decidedAt } : {}),
          ...(r.reason !== undefined ? { reason: r.reason } : {}),
        })),
        showTab: isAdmin || mine.some((r) => r.status === 'pending' && mayDecide(r, admins, teamMe)),
      })
    } catch (error) {
      post({ ...base, available: false, problem: error instanceof Error ? error.message : String(error), canEditAdmins: false, isAdmin: false, reviews: [], showTab: false })
    }
  }

  async function handleSaveTeamAdmins(text: string): Promise<void> {
    if (teamStore === undefined) await postTeam()
    const store = teamStore
    if (store === undefined) {
      post({ type: 'teamResult', ok: false, message: teamStoreProblem ?? 'The team index is not reachable.' })
      return
    }
    const ids = parseUserIds(text)
    if (ids.length === 0) {
      post({ type: 'teamResult', ok: false, message: 'Name at least one Windows user id.' })
      return
    }
    const current = await teamAdminList(true)
    // Checked here as well as in the panel: the panel greying a field is not what stops a non-admin.
    if (!mayEditAdmins(current, teamMe)) {
      post({ type: 'teamResult', ok: false, message: `Only an admin (${current?.ids.join(', ') ?? ''}) can change the team's admins.` })
      return
    }
    const result = await store.saveAdmins(ids, teamMe, current)
    teamAdminsCache = { list: result.list, at: Date.now() }
    post({ type: 'teamResult', ok: result.saved, message: result.message })
    await postTeam()
  }

  async function handleDecideTeamReview(id: string, decision: 'approved' | 'rejected', reason: string | undefined): Promise<void> {
    const store = teamStore
    if (store === undefined) return
    const admins = await teamAdminList(true)
    const review = (await store.reviews()).find((r) => r.id === id)
    if (review === undefined || review.status !== 'pending') {
      post({ type: 'teamResult', ok: false, message: 'That change was already decided.' })
      await postTeam()
      return
    }
    if (!mayDecide(review, admins, teamMe)) {
      post({ type: 'teamResult', ok: false, message: `Only ${review.owner || 'its owner'} or a team admin can decide on "${review.name}".` })
      return
    }
    // Claimed first, so two approvers cannot both publish it; put back if publishing fails.
    if (!(await store.decide(review, decision, teamMe, reason))) {
      post({ type: 'teamResult', ok: false, message: 'Somebody decided on that change a moment ago.' })
      await postTeam()
      return
    }
    if (decision === 'approved') {
      const published = await publishTeamChange(review)
      if (!published.ok) {
        const reread = (await store.reviews()).find((r) => r.id === id)
        if (reread !== undefined) await store.decide({ ...reread }, 'rejected', teamMe, `Approved, but could not be published: ${published.message}`).catch(() => false)
        post({ type: 'teamResult', ok: false, message: `Approved, but not published: ${published.message} It is marked as not published; the author can send it again.` })
        await postTeam()
        return
      }
      post({ type: 'teamResult', ok: true, message: `Approved "${review.name}" from ${review.by}. ${published.message}` })
    } else {
      post({ type: 'teamResult', ok: true, message: `Rejected the change to "${review.name}" from ${review.by}.` })
    }
    await postTeam()
  }

  // ─── Strategies (Agent team mode's Strategy window) and the specialists' own processes ───────────────

  /** The strategy this chat follows, saved with the chat like its plan. */
  let activeStrategy: Strategy | undefined
  /** The main agent proposing contracts for this chat's strategy, approved by the user (`strategy/contractsTool.ts`). */
  const strategyContractsTool = createSetStrategyContractsTool({
    current: () => activeStrategy,
    apply: async (next) => {
      // This chat's copy only, keeping where its loops stand; the library copy is the user's to save.
      activeStrategy = next
      await persistActiveTask()
      await postStrategies()
    },
    roleName: (role) => roleInfo(role, cachedAgentDefinitions).name,
  })
  /** For the main agent to explain the strategy's progress from the record (`strategy/historyTool.ts`). */
  const strategyHistoryTool = createStrategyHistoryTool({
    current: () => ({ strategy: activeStrategy, progress: strategyProgress, exchanges: strategyExchanges }),
    roleName: (role) => roleInfo(role, cachedAgentDefinitions).name,
  })
  /** Where each back-and-forth stands in this chat. */
  let strategyProgress: StrategyProgress = {}
  /** Who was consulted last, so a return to the worker from the judge is recognised as the next round. */
  let strategyLastRole: string | undefined
  /** How many times a specialist is asked again for the required items it left out, before the agent is told. */
  const MAX_CONTRACT_RETRIES = 2
  /** The roles being consulted right now - several at once in a parallel box - for the window's "running" steps. */
  const strategyRunning = new Set<string>()
  /** Every consultation under the strategy in this chat (`StrategyExchange`), saved with it. */
  let strategyExchanges: StrategyExchange[] = []
  /** Approvals asked by specialists, one at a time: parallel ones would otherwise replace each other on screen. */
  let agentApprovalQueue: Promise<unknown> = Promise.resolve()

  /**
   * One process per specialist, for the chat: its context lives there for as long as the chat does. A new or
   * restored chat stops them all - a specialist that remembered another conversation would be a context leaking
   * between chats. Replaced, with its key points carried over, when its model, instructions or tools change.
   */
  const roleProcesses = new Map<string, { key: string; process: RoleProcess }>()

  async function roleProcessFor(
    agent: ResolvedAgent,
    profile: ProviderProfile,
    config: LightCodeConfig,
    exe: string,
    system: string,
    tools: readonly Tool[],
  ): Promise<RoleProcess> {
    const definitions = toToolDefinitions([...tools])
    const key = JSON.stringify([profile.id, profile.baseUrl, profile.model, profile.maxTokens ?? null, createHash('sha256').update(system).digest('hex'), definitions.map((d) => d.name)])
    const existing = roleProcesses.get(agent.role)
    if (existing !== undefined && existing.key === key) return existing.process
    const strategy = observerStrategy(config, profile)
    const tls = await observerTls(strategy)
    if (tls.warning !== undefined) logger.warn(`${agent.label}: ${tls.warning}`)
    const capabilities = withReportedWindow(resolveModelCapabilities(profile.model, profile.modelCapabilities), await reportedWindowFor(config, profile), profile.modelCapabilities)
    const wire = profile.wireFormat === 'anthropic' ? 'anthropic' : profile.wireFormat === 'gemini' ? 'gemini' : 'openai'
    const process = new RoleProcess({
      exe,
      role: agent.role,
      system,
      window: capabilities.contextWindow,
      model: {
        wire,
        baseUrl: profile.baseUrl,
        model: profile.model,
        ...(profile.maxTokens !== undefined ? { maxTokens: profile.maxTokens } : {}),
        ...(profile.headers !== undefined ? { headers: profile.headers } : {}),
        ...(tls.tls !== undefined ? { tls: tls.tls } : {}),
      },
      tools: definitions.length === 0 ? [] : wire === 'anthropic' ? toAnthropicTools(definitions) : wire === 'gemini' ? toGeminiTools(definitions) : toOpenAITools(definitions),
      async resolveAuth(force) {
        if (force) await strategy.onUnauthorized?.()
        return strategy.resolveHeaders()
      },
      log: (message) => logger.info(message),
    })
    if (existing !== undefined) {
      // The same specialist with new tools or instructions: it carries on from what it knew.
      process.keyPoints = existing.process.keyPoints
      existing.process.stop()
    }
    roleProcesses.set(agent.role, { key, process })
    return process
  }

  function stopRoleProcesses(): void {
    for (const { process } of roleProcesses.values()) process.stop()
    roleProcesses.clear()
  }

  /** The library as stored, plus what this chat uses, with the roles a node can be. */
  async function postStrategies(): Promise<void> {
    const config = (await configManager.load()).config
    const roles = knownRoles(cachedAgentDefinitions)
    const assigned = new Set(cachedTeam.filter((agent) => agent.available).map((agent) => agent.role))
    post({
      type: 'strategies',
      library: config.strategies ?? [],
      ...(activeStrategy !== undefined ? { active: activeStrategy } : {}),
      progress: strategyProgress,
      // Which part is being carried out: the role working now, else the one that answered last.
      ...(strategyLastRole !== undefined
        ? { current: { role: strategyLastRole, running: strategyRunning.has(strategyLastRole) } }
        : {}),
      runningRoles: [...strategyRunning],
      exchanges: strategyExchanges,
      ...(cachedDecision?.profileId !== undefined ? { decisionModel: true } : {}),
      ...(chatPicks !== undefined ? { skillToolPicks: chatPicks } : {}),
      problems: activeStrategy !== undefined ? strategyProblems(activeStrategy, new Set(roles), assigned) : [],
      roles: roles.map((role) => {
        const info = roleInfo(role, cachedAgentDefinitions)
        const agent = cachedTeam.find((each) => each.role === role)
        return {
          id: role,
          name: info.name,
          summary: info.summary,
          assigned: assigned.has(role),
          ...(agent !== undefined ? { label: agent.label } : {}),
          ...(agent !== undefined && agent.kind === 'profile' ? { ownProcess: true } : {}),
        }
      }),
      processes: [...roleProcesses.values()].map(({ process }) => ({ ...process.status })),
    })
  }

  /** Saves a strategy into the library (replacing one with its id) and, when asked, uses it in this chat. */
  async function handleSaveStrategy(input: unknown, use: boolean): Promise<void> {
    const parsed = strategySchema.safeParse(input)
    if (!parsed.success) {
      post({ type: 'strategyResult', ok: false, message: `Not saved: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}` })
      return
    }
    const strategy = { ...parsed.data, updatedAt: Date.now() }
    const config = (await configManager.load()).config
    const library = [...(config.strategies ?? []).filter((each) => each.id !== strategy.id), strategy].sort((a, b) => a.name.localeCompare(b.name))
    await configManager.save('user', { strategies: library.slice(0, 100) } as LightCodeConfig)
    if (use) await useStrategy(strategy)
    post({ type: 'strategyResult', ok: true, message: use ? `Saved "${strategy.name}" and using it in this chat.` : `Saved "${strategy.name}".` })
    await postStrategies()
  }

  async function handleDeleteStrategy(id: string): Promise<void> {
    const config = (await configManager.load()).config
    await configManager.save('user', { strategies: (config.strategies ?? []).filter((each) => each.id !== id) } as LightCodeConfig)
    await postStrategies()
  }

  /** Puts a strategy to use in this chat (or none), starting its loops afresh, and saves the chat at once. */
  async function useStrategy(strategy: Strategy | undefined): Promise<void> {
    activeStrategy = strategy
    strategyProgress = {}
    strategyExchanges = []
    strategyLastRole = undefined
    resetHandOvers()
    await persistActiveTask()
    await postStrategies()
  }

  /**
   * Assembles what core needs to build an auth strategy. Kept in one place so the chat
   * turn, the model list, and Test Connection all authenticate identically — a divergence
   * here would make "Test Connection passed but chat fails" possible, which would destroy
   * the whole point of that button (§10).
   */
  function buildAuthContext(
    config: LightCodeConfig,
    profile: ProviderProfile,
  ): AuthStrategyContext {
    return {
      secrets,
      http: httpClient,
      baseUrl: profile.baseUrl,
      wireFormat: profile.wireFormat,
      ...(profile.tls !== undefined ? { connectionTls: profile.tls } : {}),
      ...(config.tls !== undefined ? { globalTls: config.tls } : {}),
      ...(config.certDir !== undefined ? { defaultCertDir: config.certDir } : {}),
      ...(workspaceRoot !== undefined ? { workspaceRoot } : {}),
      // Invariant 6: whatever the loader actually read becomes unreadable to file tools.
      onCertPaths: (paths) => {
        void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(
          (error: unknown) => {
            logger.warn('could not add cert path to the deny list', String(error))
          },
        )
      },
      onExpiryWarning: (warning) => {
        if (warnedExpiries.has(warning.message)) return
        warnedExpiries.add(warning.message)
        ui.showWarning(warning.message)
      },
    }
  }

  /**
   * Values that must never reach a stored transcript, gathered from the secret store.
   *
   * `redact()`'s patterns catch `Bearer` tokens and `sk-`-style keys, but a corporate
   * gateway key often looks like neither. Passing the actual values means a tool result
   * that happens to echo one — a command printing an env var, a config file read back —
   * is caught by exact match rather than by hoping it matches a shape.
   */
  async function knownSecretValues(): Promise<string[]> {
    try {
      const { config } = await configManager.load()
      const refs = (config.profiles ?? []).flatMap((profile) =>
        SECRET_REFS_PER_PROFILE.map((refFor) => refFor(profile.id)),
      )
      /*
       * References a profile names directly, not just the ones this product wrote.
       *
       * An `env:` key never passes through the keychain, so deriving the list from
       * `SECRET_REFS_PER_PROFILE` alone would leave it out — and a token that redaction does not
       * know about is a token that reaches a transcript and a spilled tool result verbatim. The
       * whole point of keying redaction on exact values is defeated by not knowing one of them.
       */
      const named = (config.profiles ?? [])
        .map((profile) => (profile.auth.type === 'apiKey' ? profile.auth.apiKeyRef : undefined))
        .filter((ref): ref is string => ref !== undefined)
      const values = await Promise.all(
        [...new Set([...refs, ...named])].map((ref) => resolveSecretRef(ref, { secrets })),
      )
      cachedSecretValues = values.filter(
        (value): value is string => value !== undefined && value.length > 0,
      )
      return [...cachedSecretValues]
    } catch (error) {
      // Redaction must never be the reason a transcript fails to save; the pattern-based
      // rules still apply, so this degrades rather than disables.
      logger.warn('could not read secrets for redaction', String(error))
      return []
    }
  }

  /*
   * Saved during a turn, not only at its end (reported: the agent crashed and "my recent investigation conversations
   * are gone" - an investigation is one long turn, and everything since the last message was in memory only). At
   * most every 3 seconds, one save at a time; the end-of-turn save still runs and has the last word.
   */
  let persistTimer: ReturnType<typeof setTimeout> | undefined
  let persisting: Promise<void> = Promise.resolve()
  function persistSoon(): void {
    if (persistTimer !== undefined) return
    persistTimer = setTimeout(() => {
      persistTimer = undefined
      persisting = persisting.then(() => persistActiveTask()).catch(() => undefined)
    }, 3000)
    persistTimer.unref?.()
  }

  /** Where this workspace's half-typed message is kept (per chat in Fire Code, whose chats have their own storage). */
  function composerDraftFile(): string {
    const id = createHash('sha256').update((workspaceRoot ?? '').toLowerCase()).digest('hex').slice(0, 16)
    return path.join(storageDir, 'drafts', `${id}.txt`)
  }
  let draftWrites: Promise<void> = Promise.resolve()
  function saveComposerDraft(text: string): Promise<void> {
    const kept = text.slice(0, 200_000)
    draftWrites = draftWrites
      .then(() => (kept.length === 0 ? fs.rm(composerDraftFile(), { force: true }) : writeFileAtomically(composerDraftFile(), kept)))
      .catch((error: unknown) => logger.warn('could not keep the draft', String(error)))
    return draftWrites
  }
  async function readComposerDraft(): Promise<string> {
    await draftWrites
    return fs.readFile(composerDraftFile(), 'utf8').catch(() => '')
  }

  /** Writes the current conversation. Called after every turn, not only at the end. */
  async function persistActiveTask(): Promise<void> {
    if (workspaceRoot === undefined) return
    const pending = pendingSteeringPath()
    if (conversation.isEmpty()) {
      /*
       * No task is written for a chat with no message, so its plan and strategy go to a small file of their own - a
       * strategy chosen for a new chat, or carried in by a handoff, survives a reload until the first message saves it.
       */
      if (pending !== undefined && backgroundRun !== true) {
        await writePendingSteering(pending, {
          ...(activePlan !== undefined ? { plan: activePlan, planProgress: activePlanProgress } : {}),
          ...(activeStrategy !== undefined ? { strategy: activeStrategy, strategyProgress, strategyExchanges } : {}),
          ...(chatPicks !== undefined ? { skillToolPicks: chatPicks } : {}),
        }).catch((error: unknown) => logger.warn(`Could not keep this chat's plan and strategy: ${describeFailure(error, true)}`))
      }
      return
    }

    if (activeTaskId === undefined) {
      await setActiveTaskId(randomUUID())
      activeTaskCreatedAt = Date.now()
      truncationStore.startTask()
    }

    const messages = conversation.toArray()
    const task: Task = {
      id: activeTaskId as string,
      workspaceRoot,
      title: deriveTitle(messages),
      createdAt: activeTaskCreatedAt,
      updatedAt: Date.now(),
      messages,
      resultHandles: truncationStore.spilledHandles(),
      ...(turnInFlight ? { turnRunning: true } : {}),
      ...(crashResumes > 0 ? { crashResumes } : {}),
      ...(activePlan !== undefined && activePlan.trim().length > 0 ? { plan: activePlan } : {}),
      ...(Object.keys(activePlanProgress).length > 0 ? { planProgress: activePlanProgress } : {}),
      // The strategy this chat follows and where its loops stand, restored with it like the plan.
      ...(activeStrategy !== undefined ? { strategy: activeStrategy, strategyProgress, strategyExchanges } : {}),
      ...(chatPicks !== undefined ? { skillToolPicks: chatPicks } : {}),
    }

    try {
      await taskStore.save(redactTask(task, await knownSecretValues()))
      // The task carries the plan and strategy now; the file that kept them for the empty chat goes.
      if (pending !== undefined && backgroundRun !== true) await clearPendingSteering(pending)
    } catch (error) {
      // A failed save must not take the conversation down with it — the user would lose
      // the turn they just had on top of the history they were already going to lose.
      logger.warn('could not save task history', String(error))
    }
  }

  async function postTasks(): Promise<void> {
    if (workspaceRoot === undefined) {
      post({ type: 'tasks', tasks: [], activeTaskId: undefined })
      return
    }
    post({ type: 'tasks', tasks: await taskStore.list(workspaceRoot), activeTaskId })
  }

  /**
   * Loads a stored task into the live conversation.
   *
   * `readFiles` is deliberately NOT restored. The read-before-edit constraint (§6) is
   * session-scoped on purpose: a resumed task must re-read a file before editing it,
   * because the file may have changed since the transcript was written. Restoring the set
   * would quietly weaken the invariant across a restart — the exact case where the
   * model's picture of the workspace is most likely to be stale.
   */
  async function openTask(id: string): Promise<void> {
    const task = await taskStore.load(id)
    if (task === undefined) {
      post({ type: 'error', message: 'That task could not be loaded — it may have been deleted.' })
      await postTasks()
      return
    }

    conversation.restore(task.messages)
    readFiles.clear()
    readStamps.clear()
    changedFiles.clear()
    // Reactions point at the other conversation's messages; delivering them here would be nonsense.
    pendingReactions.clear()
    postPendingFeedback()
    /*
     * Both reset on a task switch. The spend counter is explicitly "since this task was
     * opened", and the expert session belongs to the work it was about — resuming it for a
     * different task would pay to carry irrelevant history and would muddy the answers.
     */
    resetExpertSpend()
    taskCheckpoint = undefined
    activeTaskCreatedAt = task.createdAt
    truncationStore.startTask(task.resultHandles)
    /*
     * Opened by hand: a turn it was cut off in is the user's to continue, not something to resume behind their back
     * after some later crash while this chat sat idle. So the mark is cleared on disk now (`agent/resume.ts`).
     */
    crashResumes = 0
    if (task.turnRunning === true || task.crashResumes !== undefined) {
      const { turnRunning: _running, crashResumes: _resumes, ...settled } = task
      void _running
      void _resumes
      void taskStore.save(settled).catch(() => undefined)
    }
    /*
     * The plan comes back with the conversation it belongs to.
     *
     * Leaving the previous chat's plan in place would be the worst of both: the assistant bound by
     * something this conversation never agreed, and the user with no reason to suspect it.
     */
    adoptSteering(task)
    await setActiveTaskId(task.id)

    post({ type: 'taskRestored', taskId: task.id, entries: toTranscript(task.messages) })
    postSteering()
    await postTasks()
  }

  /**
   * Puts back what steers a chat besides its conversation - its plan and its strategy, with where each stands. One
   * function for every way a chat comes back: opened from History, reloaded with the window, and a Fire Code chat
   * restarted after a sleep or a crash. The reload path restored the conversation alone, so the strategy was lost
   * whenever the window reloaded or a chat woke up - reported as the strategy not staying with its chat.
   */
  function adoptSteering(source: ChatSteering): void {
    activePlan = source.plan
    // Pruned on the way in as well as on the way out: a task saved before a plan was edited by
    // hand in the config file could otherwise restore progress for steps that no longer exist.
    activePlanProgress = pruneProgress(activePlan, source.planProgress)
    // Its strategy too; the specialists' processes belong to the chat they were in, so they start afresh.
    activeStrategy = source.strategy
    strategyProgress = source.strategyProgress ?? {}
    chatPicks = source.skillToolPicks
    strategyExchanges = source.strategyExchanges ?? []
    strategyLastRole = undefined
    resetHandOvers(0)
    stopRoleProcesses()
  }

  function postSteering(): void {
    post({ type: 'plan', plan: activePlan ?? '' })
    postPlanProgress()
    void postStrategies()
    post({ type: 'chatSkillToolPicks', value: chatPicks ?? 'off' })
  }

  /** Where a chat that has no message yet keeps its plan and strategy (`agent/chatSteering.ts`). */
  const pendingSteeringPath = (): string | undefined => (workspaceRoot === undefined ? undefined : pendingSteeringFile(storageDir, workspaceRoot))

  async function startNewTask(options: { keepStrategy?: Strategy | undefined; keepPicks?: SkillToolPicks | undefined } = {}): Promise<void> {
    // The current task is already saved after each turn, so nothing needs flushing here.
    conversation.reset()
    crashResumes = 0
    readFiles.clear()
    readStamps.clear()
    changedFiles.clear()
    pendingReactions.clear()
    postPendingFeedback()
    resetExpertSpend()
    taskCheckpoint = undefined
    activeTaskCreatedAt = Date.now()
    truncationStore.startTask()
    // A new conversation is a new job. Carrying the last one's plan forward would silently
    // constrain work nobody had scoped yet.
    activePlan = undefined
    activePlanProgress = {}
    // A new chat starts with no strategy, or the one it was started from (+), and fresh specialists either way.
    activeStrategy = options.keepStrategy
    // The skill-and-tool switch goes with the chat it was set in into one started from it (+), and nowhere else.
    chatPicks = options.keepPicks
    strategyProgress = {}
    strategyExchanges = []
    strategyLastRole = undefined
    resetHandOvers()
    stopRoleProcesses()
    await setActiveTaskId(undefined)
    // And nothing waiting from a strategy chosen for the last empty chat: a new chat starts with none.
    // Not for a scheduled run's set-aside conversation: the user's own empty chat keeps what it had chosen. A kept
    // strategy is written for the empty chat, so a reload before its first message keeps it too.
    const pending = pendingSteeringPath()
    if (pending !== undefined && backgroundRun !== true) {
      if (options.keepStrategy !== undefined || options.keepPicks !== undefined) await persistActiveTask()
      else await clearPendingSteering(pending)
    }

    post({ type: 'taskRestored', taskId: undefined, entries: [] })
    post({ type: 'plan', plan: '' })
    postPlanProgress()
    void postStrategies()
    await postTasks()
  }

  let handoffAbort: AbortController | undefined

  /**
   * A new chat that starts from a handoff of this one (agent/handoff.ts says why it is not compaction).
   * The current chat is saved and left in history; the new one opens with the handoff as its first
   * message, so what was carried over is on screen. Progress is posted throughout, because writing the
   * note takes as long as any long reply. A failure or a cancel leaves the current chat exactly as it was.
   */
  /**
   * Runs one turn as if the user had typed `text`: what a sent message does, and what a finished handoff does
   * with its opening message. `text` may be a function, composed only once any scheduled run is out of the way.
   */
  function startUserTurn(text: string | (() => string), images?: ImageAttachmentInput[], onSettled?: () => void): void {
    void (async () => {
      /*
       * Wait rather than refuse. A scheduled run holds the conversation for a few seconds;
       * rejecting the user's message for that window would look like the composer had
       * swallowed it, and interleaving the two would corrupt both transcripts.
       */
      if (scheduledRunInFlight !== undefined) {
        logger.info('holding the message until the scheduled run finishes')
        await scheduledRunInFlight
      }
      userTurnRunning = true
      userTurnWindingDown = false
      const turn = handleSendMessage(typeof text === 'string' ? text : text(), images)
      userTurnSettled = turn.then(
        () => undefined,
        () => undefined,
      )
      try {
        await turn
      } finally {
        userTurnRunning = false
        userTurnWindingDown = false
        onSettled?.()
        // The turn stopped at the context limit with automatic handoff on: write the handoff now; its chat carries on.
        if (handoffAtLimit) {
          handoffAtLimit = false
          void handleHandoff()
        }
      }
    })()
  }

  /**
   * How many asks deep this chat's work is: 0 for the user's own chat, n when it was opened for another codebase's
   * agent asking at depth n - so a chain of agents asking agents stops (`agents/codebaseAgents.ts`).
   */
  let workingForDepth = 0

  /*
   * Another codebase's agent asked this chat something (Fire Code opened this tab for it). The request becomes this
   * chat's first message and its turn starts at once; when the turn ends, its answer goes back. Everything an ordinary
   * turn has applies - approvals here, in this tab, the step cap, saving as it goes.
   */
  services.codebaseAgents?.onTask((task) => {
    const channel = services.codebaseAgents
    if (channel === undefined) return
    if (userTurnRunning || activeAbortController !== undefined || scheduledRunInFlight !== undefined) {
      channel.done(task.id, { ok: false, text: 'That chat was busy with another turn. Ask again.' })
      return
    }
    workingForDepth = task.depth
    const text = composeTaskMessage(task)
    post({ type: 'taskRestored', taskId: activeTaskId, entries: toTranscript([...conversation.toArray(), { role: 'user', content: text }]) })
    post({ type: 'hostTurnStarted' })
    startUserTurn(text, undefined, () => channel.done(task.id, answerFromConversation(conversation.toArray())))
  })

  async function handleHandoff(): Promise<void> {
    if (handoffAbort !== undefined) return
    const progress = (phase: 'gathering' | 'writing' | 'starting' | 'done' | 'failed' | 'cancelled', extra: { written?: number; message?: string; continuing?: boolean } = {}): void =>
      post({ type: 'handoffProgress', phase, ...extra })
    // A reply that has said it is done is only saving: wait for that rather than refuse.
    if (userTurnRunning && userTurnWindingDown && userTurnSettled !== undefined) {
      await Promise.race([userTurnSettled, new Promise((resolve) => setTimeout(resolve, 30_000))])
    }
    if (userTurnRunning || scheduledRunInFlight !== undefined) {
      progress('failed', { message: 'A reply is still running. Wait for it to finish, or press Stop, then try again.' })
      return
    }
    const messages = conversation.toArray()
    if (!messages.some((message) => message.role === 'user')) {
      progress('failed', { message: 'There is nothing in this chat to hand over yet.' })
      return
    }
    const abort = new AbortController()
    handoffAbort = abort
    try {
      progress('gathering')
      await persistActiveTask()
      const previousTitle = deriveTitle(messages)
      const facts = handoffFacts(messages)
      const config = await loadSettings()
      const profile = resolveActiveProfile(config)
      const capabilities = withReportedWindow(
        resolveModelCapabilities(profile.model, profile.modelCapabilities),
        await reportedWindowFor(config, profile),
        profile.modelCapabilities,
      )
      const provider = createChatProvider(profile, httpClient, authStrategyFor(config, profile), logger, services.languageModels)
      // About half the window for the conversation, at roughly three and a half characters a token.
      let maxChars = Math.max(20_000, Math.floor(capabilities.contextWindow * 0.5 * 3.5))
      let note = ''
      for (let attempt = 0; ; attempt += 1) {
        note = ''
        let lastPost = 0
        progress('writing', { written: 0 })
        let refused: string | undefined
        for await (const chunk of provider.streamChat(
          [
            { role: 'system', content: HANDOFF_PROMPT },
            { role: 'user', content: redact(handoffTranscript(messages, maxChars), cachedSecretValues) },
          ],
          { signal: abort.signal },
        )) {
          if (chunk.type === 'text') {
            note += chunk.text
            if (Date.now() - lastPost > 200) {
              lastPost = Date.now()
              progress('writing', { written: note.length })
            }
          } else if (chunk.type === 'error') {
            refused = chunk.error
            break
          }
        }
        if (abort.signal.aborted) {
          progress('cancelled')
          return
        }
        // Too long for this model after all (an unknown window was guessed): once more, with half.
        if (refused !== undefined && attempt === 0 && isContextOverflow(refused)) {
          maxChars = Math.floor(maxChars / 2)
          continue
        }
        if (refused !== undefined) throw new Error(refused)
        break
      }
      if (note.trim().length === 0) throw new Error('The model replied with nothing, so there is no handoff to start from.')

      progress('starting')
      // The same work continues in the new chat, so its strategy and what passed under it come too.
      const carried = { strategy: activeStrategy, progress: strategyProgress, exchanges: strategyExchanges }
      await startNewTask({ keepPicks: chatPicks })
      activeStrategy = carried.strategy
      strategyProgress = carried.progress
      strategyExchanges = carried.exchanges
      /*
       * The new chat carries on by itself (asked for: "after new session started, i had to send a message to keep the
       * conversation running"). The handoff is its first message, sent through the ordinary turn - the path a typed
       * message takes, so approvals, the step cap and saving as it goes all apply - instead of waiting to be prompted.
       */
      const opening = composeHandoff(note, facts, previousTitle)
      await persistActiveTask()
      post({ type: 'taskRestored', taskId: activeTaskId, entries: toTranscript([{ role: 'user', content: opening }]) })
      await postTasks()
      progress('done', { continuing: true })
      startUserTurn(opening)
    } catch (error) {
      if (abort.signal.aborted) progress('cancelled')
      else progress('failed', { message: `The handoff could not be written: ${error instanceof Error ? error.message : String(error)}. This chat is unchanged.` })
    } finally {
      handoffAbort = undefined
    }
  }

  async function deleteTask(id: string): Promise<void> {
    // Cascades to the task's spilled tool results inside the store.
    await taskStore.delete(id)
    if (id === activeTaskId) await startNewTask()
    else await postTasks()
  }

  /** Restores the in-progress task when the panel loads, so a reload is not a data loss. */
  async function restoreActiveTaskOnLoad(): Promise<void> {
    /** A chat with no message yet: the plan and strategy chosen for it, if any. */
    const restoreEmptyChat = async (): Promise<void> => {
      /*
       * Announced at once, before the file is read: a request arriving as the chat starts (another codebase's agent
       * asking this one) shows its first message straight away, and a late empty announcement would wipe it from the
       * page. The saved choice is applied only while nothing has happened in the chat meanwhile.
       */
      post({ type: 'taskRestored', taskId: undefined, entries: [] })
      const pending = pendingSteeringPath()
      const steering = pending === undefined ? undefined : await readPendingSteering(pending)
      if (steering === undefined || !conversation.isEmpty() || activeTaskId !== undefined || activeStrategy !== undefined || activePlan !== undefined) return
      adoptSteering(steering)
      postSteering()
    }
    if (activeTaskId === undefined) {
      await restoreEmptyChat()
      return
    }

    const task = await taskStore.load(activeTaskId)
    if (task === undefined || task.workspaceRoot !== workspaceRoot) {
      // Deleted behind our back, or the remembered id belongs to another workspace.
      await setActiveTaskId(undefined)
      await restoreEmptyChat()
      return
    }

    conversation.restore(task.messages)
    activeTaskCreatedAt = task.createdAt
    truncationStore.startTask(task.resultHandles)
    restoredInterruptedTurn = task.turnRunning === true
    crashResumes = typeof task.crashResumes === 'number' ? task.crashResumes : 0
    // The plan and strategy come back with the conversation - they did not, on a reload or a chat waking up.
    adoptSteering(task)
    post({ type: 'taskRestored', taskId: task.id, entries: toTranscript(task.messages) })
    postSteering()
  }

  /**
   * Starts again a turn the last run was cut off in, when the host was asked to (`agent/resume.ts`). Waits for the
   * MCP servers first: the task may have been using their tools, and a turn started without them would not find them.
   */
  async function resumeInterruptedTurn(): Promise<void> {
    const decision = resumeDecision({ asked: services.resumeInterrupted === true, turnWasRunning: restoredInterruptedTurn, resumesSoFar: crashResumes })
    restoredInterruptedTurn = false
    if (!decision.resume) {
      if (decision.reason !== undefined) post({ type: 'error', message: decision.reason })
      return
    }
    await mcpStarted
    if (userTurnRunning || activeAbortController !== undefined || scheduledRunInFlight !== undefined) return
    crashResumes++
    logger.info(`continuing the turn the last run was cut off in (automatic resume ${String(crashResumes)})`)
    post({ type: 'taskRestored', taskId: activeTaskId, entries: toTranscript([...conversation.toArray(), { role: 'user', content: RESUME_PROMPT }]) })
    post({ type: 'hostTurnStarted' })
    startUserTurn(RESUME_PROMPT)
  }

  /** The running turn's end report for the observers, so the `finally` and `catch` reach it. */
  let observeTurnEnd: ((ending: 'done' | 'question' | 'error' | 'cancelled', error?: string) => void) | undefined

  async function handleSendMessage(
    text: string,
    images?: ImageAttachmentInput[],
    /**
     * Set when this turn is an unattended scheduled run.
     *
     * Threaded through the ordinary path rather than duplicated: a second turn
     * implementation would drift from this one, and the drift would be in the half nobody
     * watches run. What changes is the registry, the approval gate and a paragraph of
     * guidance — everything else about a scheduled turn is an ordinary turn.
     */
    schedule?: Schedule,
  ): Promise<void> {
    if (workspaceRoot === undefined) {
      post({
        type: 'error',
        message: 'Open a folder in VS Code before using Light Code — tools need a workspace root.',
      })
      return
    }

    activeAbortController = new AbortController()
    // A scheduled run works on a conversation set aside for it; only the chat's own turn can be resumed.
    if (schedule === undefined) turnInFlight = true
    try {
      const config = await loadSettings()

      // Invariant 6: cert/key paths are unreadable by every file tool. Re-added each
      // turn so a config change takes effect without restarting the session.
      if (config.certDir !== undefined) await denylist.add(config.certDir)

      // Refresh before the turn, not after: tool results spill to disk *during* the turn,
      // and the spill path reads this synchronously. Populating it only at save time would
      // leave the very first turn's spilled output unredacted.
      await knownSecretValues()

      const profile = resolveActiveProfile(config)
      // The wire adapter is chosen per profile; auth composes with any of them (§10).
      const provider = createChatProvider(
        profile,
        httpClient,
        authStrategyFor(config, profile),
        logger,
        services.languageModels,
      )
      /*
       * Everything below that waits on a process or the network is started now and awaited where it
       * is needed, so the first message of a session waits for the slowest of them rather than for
       * their sum (reported: the first reply in a Fire Code chat took very long, the rest were quick).
       * The MCP servers and Python's worker are the slow ones; `warmUp` usually has them ready.
       */
      const windowReady = early(reportedWindowFor(config, profile))
      const expertReady = early(resolveExpert(config))
      const skillsReady = early(refreshSkills())
      const instructionsReady = early(readCodebaseInstructions(codebaseInstructionsFile))
      const toolsReady = early(
        (async () => {
          await syncMcpFromConfig(config)
          // Servers with a remembered tool list keep starting in the background; see `McpRegistry.ensureReady`.
          const still = await mcp.ensureReady()
          if (still.length > 0) logger.info(`[startup] replying without waiting longer for MCP server(s) still starting: ${still.join(', ')}`)
          await configurePython(config)
        })(),
      )
      const capabilities = withReportedWindow(
        resolveModelCapabilities(profile.model, profile.modelCapabilities),
        await windowReady,
        profile.modelCapabilities,
      )
      const expertCliInfo = await expertReady
      const search = await resolveSearch(config)
      const embedder = await resolveEmbedder(config)
      const codebaseIndex = codebaseIndexName(config)
      const docsIndex = docsIndexName(config)
      // Resolved once, so the tool and the prompt's mention of it cannot disagree.
      const teamSkillsResolved = resolveTeamSkills(config, search, embedder)
      /*
       * Mail may live somewhere else entirely — that is the point of `retrieval.stores.mail`.
       * Resolved only when mail indexing is on, so an install without it pays nothing.
       */
      const mailCollection = config.mail?.enabled === true ? mailCollectionName(config) : undefined
      const mailSearch = mailCollection === undefined ? undefined : await resolveMailSearch(config)
      // Listed once per turn so the tool description can name real indexes; a failure here
      // only costs the model that hint, never the tool.
      const searchIndexes = search?.opensearch !== undefined ? await indexNamesFor(search.opensearch) : []

      // Rebuilt whenever the profile or expert availability changes, so the model can
      // answer "which model are you?" accurately and knows whether ask_expert exists.
      // A profile switch is a session boundary, so replacing the prefix here is free (§12).
      /*
       * Skills are loaded before the prompt is built and then left alone for the whole turn.
       * They sit at the front of the prompt, so a mid-turn change would invalidate the cache
       * prefix and everything after it — the same rule tool definitions follow (§12). A skill
       * written during a turn therefore appears at the next one, which is what write_skill
       * tells the model.
       */
      await boundedWait(skillsReady, 'Skills')
      // Read every turn, like skills: an edit in another chat or in Fire Code's dialog applies to the next message.
      // The codebase's memory: given to the agent after its instructions, and to the Anti Hallucinator with the request.
      // Past its budget, the entries that bear on this request (`selectMemory`) - by the reranker when there is one.
      const remembered = memoryOn(config) ? await readMemory(memoryFile) : []
      const memoryRanker = remembered.length > MEMORY_SHOWN_MAX || remembered.reduce((sum, e) => sum + e.text.length + 3, 0) > MEMORY_SHOWN_CHARS ? rerankingFor('docs', 3_000) : undefined
      const memoryScores = memoryRanker === undefined ? undefined : await memoryRanker.scores(text, remembered.map((entry) => entry.text)).then((result) => (result.ok ? result.scores : undefined))
      const { shown: memory, left: memoryLeft } = selectMemory(remembered, text, memoryScores)
      if (memoryLeft > 0) {
        observerHub.event({ kind: 'behind', at: Date.now(), area: 'memory', summary: `Memory: gave ${String(memory.length)} of ${String(remembered.length)} remembered points, chosen for this request ${memoryScores !== undefined ? 'by the reranker' : 'by shared words'}.` })
      }
      memoryShown = memory
      observerHub.setMemory(memoryOn(config) && memory.length > 0 ? renderMemoryForGuard(memory) : undefined)
      const codebaseInstructions = [renderCodebaseInstructions(await instructionsReady), renderMemoryForAgent(memory, memoryLeft)].filter((part) => part.length > 0).join('\n\n')

      /*
       * Resolved once here and reused for the turn. The mode contributes both tool filtering
       * and system-prompt guidance, and those two must agree — a prompt telling the model to
       * consult an expert whose tool was filtered out would be worse than either alone.
       */
      const activeMode = findMode(config.modeId)
      turnModeId = activeMode.id
      // A scheduled run is nobody's junior: it has no expert budget and no one delegating to it.
      juniorTurnWithoutExpert = activeMode.id === 'junior' && schedule === undefined

      /*
       * Computed from the *full* registry so the run is told the names it actually has, and
       * before the prompt is built because it lands in the cached prefix like everything else.
       */
      const scheduledGuidance =
        schedule === undefined
          ? undefined
          : scheduledRunGuidance(
              schedule,
              filterToolsForSchedule(
                currentToolRegistry(undefined, undefined, undefined, undefined, false).list(),
                schedule,
              )
                .map((tool) => tool.name)
                .filter((name) => name !== 'attempt_completion'),
            )

      /*
       * A schedule names its skills instead of searching for them.
       *
       * Its tools are an allowlist the user ticked and may well not include `search_docs`, so
       * telling an unattended run that notes exist and to go and find them can leave it with
       * nothing to search with — and nobody is there to notice. Naming them up front is also
       * simply the better fit: a job that runs the same prompt every night knows in advance
       * which conventions apply, where a chat cannot.
       *
       * `allowedSkills` absent means all of them, so schedules written before this keep the
       * behaviour they had.
       */
      /*
       * A schedule can search for skills too, now that `search_docs` is always available to one
       * (see `ALWAYS_AVAILABLE_TO_SCHEDULES`). The earlier objection was that its allowlist might
       * not include the tool, leaving it told to search with nothing to search with.
       *
       * The exception is a schedule that **named** its skills. That selection is the user saying
       * which conventions apply to this job; listing them is honouring it, and making them
       * searchable instead would quietly reach past the choice.
       */
      const skillsSearchable =
        skillRetrievalEnabled(config.retrieval) &&
        (schedule === undefined || schedule.allowedSkills === undefined)
      const turnSkills =
        schedule === undefined ? skills : skillsForSchedule(skills, schedule.allowedSkills)

      const desiredPrompt = buildSystemPrompt(workspaceRoot, {
        model: profile.model,
        providerLabel: profile.label,
        providerBaseUrl: profile.baseUrl,
        expertAvailable: expertCliInfo !== undefined,
        // Named only when there is an index to prefer.
        mailIndexed: cachedMail.enabled === true && cachedOffice.outlook === true,
        // Counted here rather than in the prompt builder, which has no filesystem.
        datasets: datasetSummaryForPrompt,
        canWriteCollectors: cachedPythonEnabled,
        /*
         * Either the whole list or a count and an instruction to search — never both, and
         * never neither. `renderSkillsHintForPrompt` explains why the count stays.
         */
        /*
         * A skill marked `always` is included in full down both paths. Retrieval decides whether
         * the *other* skills are listed or searched for; it does not get to withhold a standing
         * instruction, which by definition has to be present before the model decides anything.
         */
        skills: [
          skillsSearchable
            ? [
                renderAlwaysSkills(turnSkills),
                renderSkillsHintForPrompt(skills.filter((skill) => skill.always !== true).length),
              ]
                .filter((section) => section.length > 0)
                .join('\n\n')
            : renderSkillsForPrompt(turnSkills),
          // The user's answers to skills' placeholders, so a skill does not stop to ask (`skills/defaults.ts`).
          renderSkillDefaults(config.skillDefaults, turnSkills.map((skill) => skill.name)),
        ]
          .filter((section) => section.length > 0)
          .join('\n\n'),
        skillsSearchable,
        canWriteSkills: skillsDir !== undefined,
        codebaseInstructions,
        // Last in the prompt, and the most specific thing in it — see `agent/plan.ts`.
        ...(activePlan !== undefined && activePlan.trim().length > 0 ? { plan: activePlan } : {}),
        /*
         * The user's strategy, in every mode. It was Agent team only, so with a strategy set and the mode on Auto the
         * agent was never told of it - reported as "why chat agent doesnt know about the strategy that is setup".
         * A strategy in use belongs to the chat, like its plan; specialists are consulted in any mode.
         */
        ...(activeStrategy !== undefined
          ? { strategy: describeStrategy(activeStrategy, (role) => roleInfo(role, cachedAgentDefinitions).name) }
          : {}),
        // Only when a pool actually exists: telling the model about a tool it has not been given
        // is how it comes to report that it looked somewhere it could not reach.
        teamSkillsAvailable: 'options' in teamSkillsResolved,
        /*
         * Read from config rather than from the registry, because the prompt is built before the
         * registry is. Only the *off* case is claimed: "on but uv is missing" leaves the model
         * equally toolless, but the Python tab reports that with the actual reason, and telling
         * the user to switch on something already switched on would be worse than saying nothing.
         */
        pythonToolsDisabled: config.python?.dynamicTools !== 'on',
        // And the other half. Saying the capability exists is what stops "create a tool" being
        // answered with an ordinary file the model happened to have a tool for.
        pythonToolsAvailable: config.python?.dynamicTools === 'on',
        /*
         * Junior mode's instructions are worse than useless without the expert to delegate
         * to: the model would be told to consult something it has no tool for. The picker
         * disables the mode in that case, but config can still name it, so it is checked
         * here too.
         */
        ...(() => {
          const parts: string[] = []
          /*
           * Agent team builds its instruction from the configured team rather than carrying a
           * fixed one, so it names the roles that exist on *this* machine. A model told to
           * consult a reviewer nobody assigned spends a step being refused and then trusts the
           * rest of the instruction less.
           */
          if (activeMode.id === AGENT_TEAM_MODE.id) {
            parts.push(
              buildTeamGuidance(
                // The whole team, not only the available ones: the roster names what is missing
                // as well as what is there, and it cannot do that from a pre-filtered list.
                cachedTeam,
                cachedTeamGuidance,
                cachedBudgetMatters,
                /*
                 * Whether a plan already exists, which decides whether this mode is told to go
                 * and make one. Passed rather than inferred from the prompt: the plan section is
                 * assembled separately, and a mode guessing at whether it is there would be a
                 * second reading of the same fact.
                 */
                activePlan !== undefined && activePlan.trim().length > 0,
              ),
            )
          } else if (activeMode.id === AUTO_MODE.id) {
            /*
             * Built from what this machine actually has, not asserted.
             *
             * The static version claimed Windows meant PowerShell; it means cmd.exe, so the
             * mode's own instructions produced commands that could not run. Generated here for
             * `buildTeamGuidance`'s reason — a prompt that states the environment is a second
             * copy of a fact the host already knows, and it drifts.
             *
             * Resolved once per turn along with the mode, so the cached prefix is stable (§12).
             */
            parts.push(
              buildAutoGuidance({
                shell: resolveShell(cachedCommandRules.shell),
                tools: commandToolset(),
                platform: process.platform,
              }),
            )
          } else if (
            activeMode.guidance !== undefined &&
            (activeMode.requiresExpert !== true || expertCliInfo !== undefined)
          ) {
            parts.push(activeMode.guidance)
          }
          if (scheduledGuidance !== undefined) parts.push(scheduledGuidance)
          if (hub !== undefined) parts.push(hubGuidance(hub))
          // Registered is not enough: a model reaches for read_file and the shell unless told (`fastFsGuidance`).
          if (services.fastFs !== undefined) parts.push(fastFsGuidance(fastFsOps))
          /*
           * Who the user is, for the usage dashboard - asked of a user-info tool the user already has,
           * once, while nothing recent is recorded. Absent on every other turn, so it costs nothing then.
           */
          if (schedule === undefined && usageCollecting() && cachedProfileFresh === false && directoryChecked) {
            const candidates = userInfoCandidates(config)
            const skillCandidates = candidates.length > 0 ? [] : userInfoSkillCandidates(skills)
            if (candidates.length > 0 || skillCandidates.length > 0) {
              parts.push(userProfileGuidance(cachedAttribution.author ?? 'unknown', candidates, skillCandidates))
            }
          }
          /*
           * What the documentation index holds instead of the prompt (tools/offload.ts). Exactly when
           * the turn's registry offloads - dispatcher on and an index serving search_docs - and never
           * for a scheduled run, whose granted tools are advertised directly.
           */
          if (schedule === undefined && dispatcherEnabled(config.retrieval) && search !== undefined && embedder !== undefined && docsIndex !== undefined) {
            const everything = currentToolRegistry(undefined, undefined, undefined, undefined, true)
            const offloaded = everything.list().filter((tool) => isOffloadable(tool.name))
            const otherHidden = everything.dispatchOnlyList().filter((tool) => !isOffloadable(tool.name)).length
            const catalogue = offloadedCatalogue(offloaded, otherHidden)
            if (catalogue !== undefined) parts.push(catalogue)
            /*
             * Keep the index holding what this prompt tells the agent to look up. Nothing else reindexes
             * when an index is first configured or a feature (Jira, Excel, ...) is switched on, so without
             * this the hidden tools were found only by the name match until some unrelated trigger.
             * Background and debounced; the fingerprint makes the usual case free.
             */
            scheduleDocsReindex('keeping the tool documentation current')
          }
          const others = services.siblings ?? []
          if (others.length > 0) {
            parts.push(
              [
                '## Other codebases open in Fire Code',
                'The user also works on these. You may read their files (use the full paths below with read_file,',
                'search_files and the file tools); writing there asks the user every time. When the user writes',
                '`@name:path`, that file is attached from that codebase.',
                ...others.map((s) => `- ${s.name}: ${s.path}`),
              ].join('\n'),
            )
          }
          return parts.length > 0 ? { modeGuidance: parts.join('\n\n') } : {}
        })(),
      })
      if (conversation.systemPrompt() !== desiredPrompt) conversation.setSystemPrompt(desiredPrompt)

      // MCP servers (connected when the panel opened, §11) and Python's worker, started above.
      // Failures are per-server and surface in the MCP tab.
      // 45 s: MCP servers with no remembered tools are waited for that long already (`ensureReady`).
      await boundedWait(toolsReady, 'Tools', 45)

      const toolContext: ToolExecutionContext = {
        fs: new NodeFileSystem(),
        // The shell the user chose, or the platform default. Read per turn, so changing it
        // applies to the next command rather than after a restart.
        terminal: new NodeTerminal(cachedCommandRules.shell),
        workspaceRoot,
        denylist,
        readFiles,
        readStamps,
        changedFiles,
        ...(diagnosticsProvider !== undefined ? { diagnostics: diagnosticsProvider } : {}),
        // A JupyterHub codebase saves every approved edit to the hub as it lands.
        ...(hub !== undefined
          ? {
              afterEdit: async (realPath: string) => {
                const saved = await hub.mirror.push(realPath, activeAbortController?.signal)
                if (saved.ignored === true) return `JupyterHub: not synced - ${saved.message}.`
                return saved.saved ? `JupyterHub: ${saved.message}.` : `JupyterHub: NOT saved to the hub - ${saved.message}`
              },
            }
          : {}),
        // The other codebases in Fire Code are readable like a configured read root.
        // Dropped files and saved mail attachments live in temporary folders the message names;
        // read_file must reach them without asking, or the rest of a cut-off file is out of reach.
        readRoots: [
          ...cachedReadRoots,
          /*
           * Every folder skills and Python tools load from. A skill's body is read with read_file, and
           * skills outside the project - S3 bucket folders, the team repository's copy and the folder new
           * ones are saved in while it is on - were outside every root: VS Code asked to read each one, and
           * Fire Code refused them as inside its own data folder. Reading only; they are written through
           * write_skill and the Python tools, which ask with the content shown.
           */
          ...skillSearchPath(),
          ...python.toolDirectories(),
          ...(services.siblings ?? []).map((s) => s.path),
          droppedFilesRoot,
          mailAttachmentsRoot,
          // What an add-on fetched for investigation (a file from a Linux machine, say) is read without asking.
          ...installedAddons.map((addon) => addonDownloadsDir(addonRoot, addon)),
        ],
        ...(services.fileReach === 'anywhere' ? { reach: 'anywhere' as const } : {}),
        // Resolved per turn by the host, so an edit applies to the next command rather than
        // needing a new session. Absent in the extension, where there is nothing to resolve.
        // The host's own values, and this branch folder's (LIGHT_CODE_BRANCH, LIGHT_CODE_PORT_OFFSET).
        ...(services.sessionEnv !== undefined || Object.keys(branchEnv).length > 0 ? { sessionEnv: { ...(services.sessionEnv?.() ?? {}), ...branchEnv } } : {}),
        /*
         * Omitted for a scheduled run: there is nobody to answer, and a run that could grant
         * itself new filesystem access would defeat the point of its allowlist.
         */
        ...(schedule === undefined ? { requestPathAccess } : {}),
        // Also withheld from a scheduled run: nobody is there to fill a form in, and a job
        // that stops to wait for one would never finish.
        ...(schedule === undefined ? { requestForm } : {}),
        // A skill read with the user's defaults for its placeholders carries them (`skills/defaults.ts`).
        annotateRead: (realPath: string) => {
          const fold = (value: string): string => (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value))
          const skill = skills.find((each) => fold(each.filePath) === fold(realPath))
          return skill === undefined ? undefined : skillDefaultsReadNote(skill.name, config.skillDefaults?.[skill.name])
        },
        // So `wait` ends the moment the user types or reacts, rather than after its full time.
        hasNewUserInput: () => queuedMessages.length > 0 || pendingReactions.size > 0,
        // What the user has said, for `http_request`'s host rule. Not the images a tool returned (labelled
        // user messages nobody typed) and not the loop's own nudge to continue.
        userText: () =>
          conversation
            .toArray()
            .filter((message) => message.role === 'user' && !message.content.startsWith('[Images returned by ') && message.content !== CONTINUE_PROMPT && !isObserverNote(message.content))
            .map((message) => message.content)
            .join('\n'),
        lastUserText: () =>
          conversation
            .toArray()
            .filter((message) => message.role === 'user' && !message.content.startsWith('[Images returned by ') && message.content !== CONTINUE_PROMPT && !isObserverNote(message.content))
            .at(-1)?.content ?? '',
        signal: activeAbortController.signal,
        /*
          * Supplied by the host, not imported by core: the binary is platform-specific and
          * lives in the VSIX, so resolving it is a host concern (§4).
          *
          * Asked per turn rather than captured once, because a VS Code extension update
          * deletes the folder the previous answer pointed into. See `HostServices`.
          */
        ...((): { ripgrepPath?: string } => {
          const resolved = services.ripgrepPath()
          return resolved !== undefined ? { ripgrepPath: resolved } : {}
        })(),
      }

      /*
       * Captured for a consultation's own lookups.
       *
       * The turn's context, not a second one: confinement, the deny list and the workspace root
       * are then exactly what the assistant has, rather than a parallel set of rules that could
       * drift looser without anybody noticing.
       */
      consultationContext = () => toolContext

      /*
       * Published for the duration of the turn, so a Python tool's nested call runs against this
       * turn rather than a stale one. Cleared in the same `finally` that restores everything else.
       */
      pythonNestedContext = toolContext
      pythonNestedCallsAllowed = schedule === undefined

      // `@`-mentions are resolved here, not by the model: the user named these paths
      // explicitly, so there is nothing to decide and nothing to approve. Confinement and
      // the deny list still apply, since the path is user-typed text.
      const mentions = await resolveMentions(text, {
        fs: toolContext.fs,
        workspaceRoot,
        denylist,
        siblings: mentionCodebases(),
      })
      /*
       * `#role` is resolved here for the same reason `@path` is: the user named the specialist,
       * so there is nothing for the model to decide. Left to guidance it would be a suggestion
       * weighed against the model's own judgement about whether a consultation earns its round
       * trip — and typing the name *is* that judgement, already made by the person making it.
       *
       * Available roles only. One addressed at a specialist nobody assigned is reported rather
       * than ignored, or the message simply does nothing unusual and the feature reads as broken.
       */
      const directed = findDirectedRoles(text, cachedTeam)
      /*
       * Agent team with a decision model: a message nobody addressed with # goes to the specialist the decision model
       * picks, when it is sure enough. Told to the main assistant the way #role is, so the consultation is the
       * ordinary one - approvals, read-only roles, its own context. Never for a scheduled run.
       */
      const routed =
        activeMode.id === 'agent-team' && schedule === undefined && directed.addressed.length === 0 && cachedDecision?.profileId !== undefined
          ? await routeMessage(text, activeAbortController.signal).catch(() => undefined)
          : undefined
      const direction = [describeDirectedRoles(directed, cachedTeam), ...(routed !== undefined ? [describeRoute(routed.role, routed.name, routed.probability)] : [])]
        .filter((part) => part.length > 0)
        .join('\n\n')
      let messageText =
        direction.length > 0
          ? `${attachMentions(text, mentions)}\n\n${direction}`
          : attachMentions(text, mentions)

      const visionForTurn = visionModelFrom(config)
      visionChecksThisTurn = 0
      const turnOptions: RunAgentTurnOptions = {
        signal: activeAbortController.signal,
        truncationStore,
        approvalGate,
        // Resolved once per turn, so the tool definitions stay byte-stable for the whole
        // loop — swapping them mid-turn would break the prompt cache prefix (§12).
        mode: activeMode,
        contextWindow: capabilities.contextWindow,
        // A guessed window must not drive compaction - see `contextWindowKnown`.
        contextWindowKnown: capabilities.contextWindowKnown !== false,
        // The provider's real token counts correct the estimate for this model (`context/budget.ts`).
        usageKey: `${profile.baseUrl}|${profile.model}`,
        // So images a tool returns (a Confluence page's pictures) reach a model that can see them.
        supportsVision: capabilities.supportsVision,
        // ...and, for one that cannot, are saved for the vision model to read with look_at_image.
        ...(visionForTurn !== undefined && !capabilities.supportsVision ? { stashImages: (pictures: { mediaType: string; data: string; label: string }[], source: string) => stashForVision(pictures, source) } : {}),
        // CLAUDE.md §5 has called this configurable since Phase 0; until now it was not.
        // No limit when the user switched it off - never for a scheduled run, which nobody is watching to stop.
        maxIterations: cachedUnlimitedSteps && schedule === undefined ? Number.POSITIVE_INFINITY : cachedMaxIterations,
        /*
         * Off unless switched on: compaction loses detail, and when is the user's call. A scheduled
         * run always may, because nobody is there to press "Compact now" and a run that stops at
         * the limit overnight reports nothing useful in the morning.
         */
        autoCompact: cachedAutoCompact || schedule !== undefined,
        // A chat at its limit hands off by itself, when that is switched on (never a scheduled run: nobody is there).
        /*
         * Only once the chat holds an earlier message of the user's: a chat that is full on its first message (a handoff's
         * own opening, or one enormous paste) would hand off into a chat just as full, and again, for ever. That case
         * gets the ordinary message saying what to do.
         */
        ...(cachedAutoHandoff && !cachedAutoCompact && schedule === undefined && conversation.toArray().filter((m) => m.role === 'user' && !isObserverNote(m.content)).length >= 1
          ? {
              onContextFull: () => {
                handoffAtLimit = true
                logger.info('the conversation reached the context limit: handing off to a new chat')
              },
            }
          : {}),
        stallSeconds: cachedStallSeconds,
        retries: cachedRetries,
        drainQueuedMessages: () => {
          /*
           * Reactions given while the turn runs are delivered here, at the next step — the
           * earliest any input can reach a model mid-turn. Folded into the first queued message
           * when there is one, so a person who reacted and then typed is read as one remark.
           */
          const reactions = takeReactions()
          if (queuedMessages.length === 0 && reactions.length === 0) return []
          const drained =
            reactions.length === 0
              ? queuedMessages
              : queuedMessages.length === 0
                ? [{ text: composeUserText('', { reactions }) }]
                : [
                    { ...queuedMessages[0]!, text: composeUserText(queuedMessages[0]!.text, { reactions }) },
                    ...queuedMessages.slice(1),
                  ]
          queuedMessages = []
          postQueued()
          /*
           * Attachments come through, and the same vision gate applies as on the main path.
           *
           * Without the gate a queued screenshot would be handed to a text-only model, which
           * fails or is ignored somewhere much further along — the backstop above exists because
           * that looks exactly like the model disregarding what it was shown.
           */
          return drained.map((entry) => {
            const attachments = entry.images ?? []
            if (attachments.length === 0) return { text: entry.text }
            if (!capabilities.supportsVision && visionForTurn !== undefined) {
              // Saved for the vision model; the chat model is told where (vision/vision.ts). Synchronous here, so written now.
              const paths = saveImagesNow(attachments)
              return { text: paths.length > 0 ? `${entry.text}\n\n${savedImagesNote(paths, 'user', visionForTurn.label, hasSpecialists())}` : entry.text }
            }
            if (!capabilities.supportsVision) {
              post({
                type: 'error',
                message: `${profile.model} does not accept images. The attachment on a queued message was not sent — set "Supports images" in the profile's advanced settings if that is wrong.`,
              })
              return { text: entry.text }
            }
            return {
              text: entry.text,
              images: attachments.map((image) => ({
                mediaType: image.mediaType,
                data: image.data,
              })),
            }
          })
        },
      }
      // Silently dropping an image on a text-only model would look like the model ignoring
      // it; the composer already hides attachment, so this is the backstop.
      if (images !== undefined && images.length > 0 && capabilities.supportsVision) {
        turnOptions.images = images.map((image) => ({
          mediaType: image.mediaType,
          data: image.data,
        }))
        // Seen by this model, but a specialist is never shown a picture: saved, so its path can be put in a question.
        if (visionForTurn !== undefined && hasSpecialists()) {
          const saved = await saveImages(path.join(droppedFilesDir, 'images'), images, 'attached').catch(() => [])
          if (saved.length > 0) messageText = `${messageText}\n\n${pathsForSpecialistsNote(saved)}`
        }
      } else if (images !== undefined && images.length > 0 && visionForTurn !== undefined) {
        // The chat model cannot see them; the vision model reads them through look_at_image (vision/vision.ts).
        const note = await stashForVision(images, 'user').catch((error: unknown) => {
          post({ type: 'error', message: `The attached image(s) could not be saved for the vision model: ${error instanceof Error ? error.message : String(error)}` })
          return undefined
        })
        if (note !== undefined) messageText = `${messageText}\n\n${note}`
      } else if (images !== undefined && images.length > 0) {
        post({
          type: 'error',
          message: `${profile.model} does not accept images. Attachments were not sent — set "Supports images" in the profile's advanced settings if that is wrong.`,
        })
      }
      // Checkpoints degrade to unavailable rather than blocking the session when git
      // isn't installed — but edits then proceed with no rollback point, so say so.
      if (shadowGit !== undefined && (await gitAvailable())) {
        turnOptions.shadowGit = shadowGit
      } else {
        logger.warn('git not found on PATH — edits will proceed without a rollback checkpoint')
      }

      // Send cumulative text, not the delta — webview `postMessage` delivery isn't
      // guaranteed, and this makes each message self-correcting rather than letting
      // one dropped delta permanently corrupt everything streamed after it.
      let cumulativeText = ''
      // What the model wrote before calling a control tool, kept so its result can be told apart.
      let textBeforeControlTool = ''
      let cumulativeReasoning = ''
      // Sticky once the expert has been consulted, matching how a restored transcript is
      // derived — so the live view and a reopened task mark the same work.
      /*
       * The specialist, not a boolean.
       *
       * It was `expertInformed = true`, all there was to say when there was one expert. With five,
       * the chat names and colours whoever actually answered — and deriving the flag from this,
       * rather than tracking both, is what stops the two disagreeing.
       */
      let informedBy: string | undefined
      const fullRegistry = currentToolRegistry(
        expertCliInfo !== undefined
          ? {
              cli: expertCliInfo,
              ...(config.expert?.model !== undefined ? { model: config.expert.model } : {}),
            }
          : undefined,
        search?.opensearch !== undefined
          ? { client: search.opensearch, store: search.store, indexes: searchIndexes }
          : undefined,
        /*
         * Only when all three exist. Resolved once per turn like everything else feeding
         * the prefix, so the tool block stays byte-stable for the whole loop (§12).
         */
        search !== undefined && embedder !== undefined && codebaseIndex !== undefined
          ? {
              searcher: search.searcher,
              embedder,
              index: codebaseIndex,
              connectionLabel: search.store.label,
              /*
               * The team alias and this machine's identity, so `scope: "team"` has somewhere
               * to look and every hit can say whose it is. Both absent on a solo install,
               * where team scope is simply unavailable and says so.
               */
              ...(codebaseAliases(config).length > 0
                ? { teamAliases: codebaseAliases(config) }
                : {}),
              ...(indexOwner(config) !== undefined ? { owner: indexOwner(config) as string } : {}),
            }
          : undefined,
        /*
         * Retrieval for `search_docs`. Absent leaves it matching lexically over the live
         * registry, which is deliberately still useful — the dispatcher must not depend on
         * a vector store existing, or turning it on without one would hide every MCP tool
         * behind a search that could never find them.
         */
        search !== undefined && embedder !== undefined && docsIndex !== undefined
          ? { searcher: search.searcher, embedder, index: docsIndex }
          : undefined,
        dispatcherEnabled(config.retrieval),
        skillsSearchable,
        /*
         * The team's shared skills. Needs an alias, a connection and an embedder — without
         * all three there is nothing to search, and the tool is simply not offered.
         */
        'options' in teamSkillsResolved ? teamSkillsResolved.options : undefined,
        /*
         * Mail ranking. Resolved against whichever store `retrieval.stores.mail` names, which
         * is frequently a local Qdrant while the code goes to a shared cluster — mail is the
         * corpus people most want kept off a team's infrastructure.
         */
        mailCollection !== undefined && mailSearch !== undefined && embedder !== undefined
          ? { searcher: mailSearch.searcher, embedder, collection: mailCollection }
          : undefined,
        /*
         * Datasets share one collection, resolved against whichever store `retrieval.stores.data`
         * names — the same per-corpus routing §12e added, for the same reason: somebody's own
         * collected data is frequently the corpus they most want kept off a shared cluster.
         */
        await (async () => {
          const collection = datasetCollectionName(config)
          const search = await resolveDatasetSearch(config)
          return collection !== undefined && search !== undefined && embedder !== undefined
            ? { searcher: search.searcher, embedder, collection }
            : undefined
        })(),
      )
      /*
       * Captured for `consultAgent` - from this turn's registry only. It was set by every `currentToolRegistry` call,
       * and a dozen of them run for other reasons (a reindex, a tool lookup) with the dispatcher off: a specialist's
       * briefing then changed between two questions in one turn, its process was replaced, and its context with it.
       */
      agentBriefingTools = () => fullRegistry.list()

      /*
       * The security boundary for an unattended run is the *registry*, not the approval gate.
       * A tool the schedule did not name is never registered, so it never reaches the system
       * prompt and the model is never told it exists — the same layering §11 uses for disabled
       * MCP tools. The gate below is a second line of defence, not the first.
       */
      const turnRegistry =
        schedule !== undefined ? registryForSchedule(fullRegistry.list(), schedule) : fullRegistry
      turnOptions.timeoutForTool = toolTimeout
      if (schedule !== undefined) {
        turnOptions.approvalGate = new ScheduledApprovalGate(schedule)
        /*
         * Derived from the registry the run actually gets, not from `allowedTools` — so what
         * `search_docs` reports as callable is by construction the same set the gate will let
         * through. Two lists here would be two lists to keep in step, which is the bug shape
         * this project has paid for most often.
         */
        const granted = new Set(turnRegistry.list().map((tool) => tool.name))
        scheduleToolAccess = (name) => granted.has(name)
      }

      /*
       * What the Auditor and the Anti Hallucinator see of this turn (`observers/`), from the loop's own
       * callbacks. Reasoning and text are reported when a step closes - at its tool call, or at the end -
       * because that is when they are whole. Exactly one turnEnd, whichever way the turn finishes.
       */
      let observedEnd = false
      const observeStep = (): void => {
        if (cumulativeReasoning.trim().length > 0) observerHub.event({ kind: 'reasoning', at: Date.now(), text: cumulativeReasoning })
        if (cumulativeText.trim().length > 0) observerHub.event({ kind: 'assistant', at: Date.now(), text: cumulativeText })
      }
      const observeEnd = (ending: 'done' | 'question' | 'error' | 'cancelled', error?: string): void => {
        if (observedEnd) return
        observedEnd = true
        observerHub.event({ kind: 'turnEnd', at: Date.now(), ending, ...(error !== undefined ? { error } : {}) })
      }
      observeTurnEnd = observeEnd
      // The decision model's pick of skill and tool, appended like #role is - mid-conversation, never in the prompt's prefix.
      if (schedule === undefined) {
        const suggestion = await suggestSkillsAndTools(text, turnRegistry).catch(() => '')
        if (suggestion.length > 0) messageText = `${messageText}\n\n${suggestion}`
      }
      observerHub.event({ kind: 'turnStart', at: Date.now(), text: messageText, mode: activeMode.name, model: profile.model, ...turnParticipants(config) })
      turnOptions.drainObserverNotes = () => {
        const notes = observerHub.takeNotes()
        return notes.length > 0 ? noteForAgent(notes) : undefined
      }

      await runAgentTurn(
        provider,
        conversation,
        messageText,
        turnRegistry,
        toolContext,
        {
          onContextUpdate: (breakdown, supersededCount, compactedCount) => {
            post({ type: 'contextUsage', usage: { ...breakdown, supersededCount, compactedCount } })
            // Before every request - so just after your message and after each tool result: saved as it goes.
            persistSoon()
          },
          onCompacted: (summarisedCount) => {
            observerHub.event({ kind: 'behind', at: Date.now(), area: 'context', summary: `Conversation compacted: ${String(summarisedCount)} older messages summarised to fit the model's window.` })
            post({ type: 'compacted', summarisedCount })
          },
          onUsage: (counted) => recordTokens(profile.model, counted),
          onContextWindowLearned: (tokens) => {
            if (profile.modelCapabilities?.contextWindow !== undefined) return
            reportedWindows.set(`${profile.baseUrl}|${profile.model}`, tokens)
            logger.info(`the model's server reports a context window of ${String(tokens)} tokens`)
            void postCapabilities()
          },
          onNudgedToContinue: () => {
            // Logged, not shown. The transcript already reads correctly — the preamble, then the
            // tool call it should have made — and a banner between them would explain a seam the
            // user cannot otherwise see. It belongs in the log, where a model doing this every
            // turn becomes visible as a pattern.
            logger.warn(
              'the model described an action without calling a tool; asked it to continue',
            )
          },
          onQueuedMessageConsumed: (text) => {
            // Shown as an ordinary user turn: that is exactly what it became in the
            // conversation, and a restored transcript will render it the same way.
            post({ type: 'queuedMessageConsumed', text })
            // The assistant text that follows belongs to a new step.
            cumulativeText = ''
          },
          onRetry: (info) => {
            logger.warn(`model request retry ${String(info.retry)}/${String(info.maxRetries)}: ${info.reason}`)
            observerHub.event({ kind: 'behind', at: Date.now(), area: 'retry', summary: `Model request retried (${String(info.retry)} of ${String(info.maxRetries)}): ${info.reason}` })
            // The next attempt writes its answer from the start; keeping these would show it twice.
            cumulativeText = ''
            cumulativeReasoning = ''
            post({
              type: 'streamRetry',
              retry: info.retry,
              maxRetries: info.maxRetries,
              delaySeconds: Math.round(info.delayMs / 1000),
              reason: info.reason,
            })
          },
          onTextChunk: (chunk) => {
            cumulativeText += chunk
            post({
              type: 'textChunk',
              text: cumulativeText,
              ...(informedBy !== undefined ? { expertInformed: true, informedBy } : {}),
            })
          },
          onReasoningChunk: (chunk) => {
            cumulativeReasoning += chunk
            post({ type: 'reasoningChunk', text: cumulativeReasoning })
          },
          onToolCall: (toolCall) => {
            noteToolStarted(toolCall)
            // Before the reset below: the step's reasoning and text are whole now.
            observeStep()
            observerHub.event({ kind: 'toolCall', at: Date.now(), tool: toolCall.name, args: toolCall.arguments })
            textBeforeControlTool = CONTROL_TOOLS.has(toolCall.name) ? cumulativeText : ''
            // Each tool call starts a fresh assistant text block in the transcript.
            cumulativeText = ''
            cumulativeReasoning = ''
            /*
             * One owner for "is this a consultation, and by whom" — the same function the
             * transcript uses. Deciding it separately here is exactly how a chart drawn during a
             * turn came to render as nothing: the transcript derived it and the live path did not.
             */
            const consulting = consultationFromToolCall(toolCall.name, toolCall.arguments)
            if (consulting !== undefined) {
              informedBy = consulting
              /*
               * Who contributed to the step being worked, recorded from a consultation that
               * genuinely happened rather than from the model naming a role.
               *
               * The assistant says *which* step it is on; it does not get to say who helped with
               * it. That split is deliberate — the panel colours a checkpoint by role, and a
               * colour is read as a fact about who did the work. The same reasoning as
               * `search_codebase` testing the filesystem rather than trusting the owner field:
               * report the ground truth, not the description of it.
               */
              const attributed = attributeConsultation(activePlanProgress, consulting)
              if (attributed !== activePlanProgress) {
                activePlanProgress = attributed
                postPlanProgress()
              }
            }
            if (CONTROL_TOOLS.has(toolCall.name)) return
            /*
             * A chart is not a tool block. It is posted on the result instead, so nothing
             * collapsed appears in its place while it runs.
             *
             * The decision comes from `chartFromToolCall`, which the transcript also uses. It used
             * to be made only there, so a chart drawn mid-conversation showed as a collapsed
             * "show_chart ran" — as nothing — and became a picture only after a reload.
             */
            if (chartFromToolCall(toolCall.name, toolCall.arguments) !== undefined) return
            if (diagramFromToolCall(toolCall.name, toolCall.arguments) !== undefined) return
            const summary = toolCallSummary(toolCall)
            post({
              type: 'toolCall',
              toolCall: summary,
              ...(informedBy !== undefined ? { expertInformed: true, informedBy } : {}),
            })
          },
          onToolResult: (toolCall, result) => {
            recordUsage(toolCall, result)
            observerHub.event({ kind: 'toolResult', at: Date.now(), tool: toolCall.name, ok: result.isError !== true, text: result.content })
            persistSoon()
            // The control tools aren't work being done — they're the model addressing the
            // user. Their content is the answer, so render it as a message rather than
            // something the user has to expand a collapsed block to read.
            if (CONTROL_TOOLS.has(toolCall.name)) {
              /*
               * Its own bubble, never a replacement for the text streamed before the call. Sent as
               * a plain textChunk it overwrote that text — a formatted answer collapsing into the
               * tool's one-paragraph summary as the turn ended — while the saved transcript kept
               * both, so a reload showed something else again.
               */
              const streamed = textBeforeControlTool
              textBeforeControlTool = ''
              if (repeatsStreamedText(streamed, result.content)) return
              post({ type: 'textChunk', text: result.content, ...(streamed.trim().length > 0 ? { separate: true } : {}) })
              return
            }
            const diagram = diagramFromToolCall(toolCall.name, toolCall.arguments)
            if (diagram !== undefined) {
              post(
                diagram.kind === 'diagram'
                  ? {
                      type: 'diagram',
                      diagram: diagram.diagram,
                      ...(informedBy !== undefined ? { expertInformed: true, informedBy } : {}),
                    }
                  : { type: 'diagramError', message: diagram.message },
              )
              return
            }
            const chart = chartFromToolCall(toolCall.name, toolCall.arguments)
            if (chart !== undefined) {
              post(
                chart.kind === 'chart'
                  ? {
                      type: 'chart',
                      chart: chart.chart,
                      ...(informedBy !== undefined ? { expertInformed: true, informedBy } : {}),
                    }
                  : { type: 'chartError', message: chart.message },
              )
              return
            }
            /*
             * The same builder the call used.
             *
             * This one was written out separately and omitted `consultingRole`, so a consultation
             * wore the specialist's colour while it ran and reverted to the expert's the moment it
             * finished — exactly what was reported. One builder, so there is nothing to forget.
             */
            const summary = toolCallSummary(toolCall, {
              result: result.content,
              ...(result.isError === true ? { isError: true } : {}),
            })
            post({
              type: 'toolResult',
              toolCall: summary,
              ...(informedBy !== undefined ? { expertInformed: true, informedBy } : {}),
            })
          },
          onCheckpoint: (checkpoint) => {
            taskCheckpoint = checkpoint
            post({ type: 'checkpointAvailable' })
          },
          onApproval: (toolCall, info) => {
            observerHub.event({
              kind: 'approval',
              at: Date.now(),
              tool: info.toolName,
              decision: info.decision === 'approve' ? 'approved' : 'denied',
              preview: previewText(info.preview),
              ...(info.preview.kind === 'diff' && info.preview.outsideWorkspace === true ? { outsideWorkspace: true } : {}),
            })
            void toolCall
          },
          onToolRefused: (toolCall, reason) => observerHub.event({ kind: 'refused', at: Date.now(), tool: toolCall.name, reason }),
          onObserverNote: (text) => post({ type: 'observerNote', text }),
          onDone: (ending) => {
            observeStep()
            observeEnd(ending === 'question' ? 'question' : 'done')
            userTurnWindingDown = true
            post({ type: 'done', ...(ending === 'question' ? { awaitingAnswer: true } : {}) })
          },
          onError: (message) => {
            observeTurnEnd?.('error', message)
            post({ type: 'error', message })
          },
        },
        turnOptions,
      )
    } catch (error) {
      observeTurnEnd?.('error', error instanceof Error ? error.message : String(error))
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      // A turn that ended by being stopped reports no done and no error; the observers still hear it ended.
      observeTurnEnd?.(activeAbortController?.signal.aborted === true ? 'cancelled' : 'done')
      observeTurnEnd = undefined
      // Never leave the loop parked on an approval that can no longer be answered.
      userGate.denyAll()
      settleAllForms()
      activeAbortController = undefined
      // Cleared before anything else awaits, like the rest of a scheduled run's state: leaving
      // it set would make the next chat turn report its own tools as forbidden.
      scheduleToolAccess = undefined

      /*
       * A Junior-mode turn the expert never saw.
       *
       * Recorded per *turn*, because a turn is the unit a consultation would have replaced.
       * Counting tool calls would inflate the figure by however chatty the task happened to be,
       * and the number is only worth showing while it is a floor nobody can argue with.
       *
       * Recorded even when the turn failed: a turn the cheap model attempted is still a turn the
       * expert was not paid for.
       */
      if (juniorTurnWithoutExpert) {
        appendExpertEvent({ at: Date.now(), kind: 'juniorTurn' })
        juniorTurnWithoutExpert = false
      }
      // The turn ended with this process alive: nothing to resume, and the run of automatic resumes is over.
      if (schedule === undefined) {
        turnInFlight = false
        crashResumes = 0
      }
      // Save in `finally`, so a cancelled or errored turn is still persisted. A turn that
      // failed halfway is exactly the one the user most wants to see again afterwards.
      await persistActiveTask()
      await postTasks()

      // Whatever did not get folded in — a turn that ended before reaching a boundary —
      // starts the next turn rather than being silently dropped.
      if (queuedMessages.length > 0 && activeAbortController === undefined) {
        /*
         * Folded into one message, attachments included.
         *
         * Joining the text and dropping the images would lose exactly what this fix is about, and
         * on this path the loss would be harder to notice: it happens when a turn ended early, so
         * there is no visible seam where the picture went missing.
         */
        const next = queuedMessages.map((entry) => entry.text).join('\n\n')
        const images = queuedMessages.flatMap((entry) => entry.images ?? [])
        queuedMessages = []
        postQueued()
        void handleSendMessage(next, images.length > 0 ? images : undefined)
      }
    }
  }

  /**
   * Writes any newly-typed secrets and returns the `Auth` block that references them.
   *
   * The write-only rule (invariant 7) means an empty secret field is ambiguous — "unchanged"
   * or "never set" — so it is resolved by asking the store, never by trusting config. A
   * config that claims a ref the store doesn't have is exactly the dangling-reference bug
   * that made a profile permanently unusable with no way to fix it from the UI.
   */
  async function buildAuthFromInput(input: ProfileInput, id: string): Promise<Auth> {
    /** Stores a newly-typed secret, or reports whether a usable one is already there. */
    async function persistSecret(ref: string, typed: string | undefined): Promise<boolean> {
      const value = typed?.trim() ?? ''
      if (value.length > 0) {
        await secrets.set(ref, value)
        return true
      }
      return (await secrets.get(ref)) !== undefined
    }

    if (input.authType === 'apigeeMtls') {
      const hasClientSecret = await persistSecret(clientSecretRefFor(id), input.clientSecret)
      const hasPassphrase = await persistSecret(certPassphraseRefFor(id), input.certPassphrase)
      // Switching a profile to mTLS retires its API key rather than leaving it in the
      // keychain — §10 is explicit that the two must never both be live.
      await secrets.delete(apiKeyRefFor(id))

      const certs = input.certs ?? {}
      return {
        type: 'apigeeMtls',
        certs: {
          ...stripEmpty(certs),
          ...(hasPassphrase ? { passphraseRef: certPassphraseRefFor(id) } : {}),
        },
        apigee: {
          ...stripEmpty(input.apigee ?? {}),
          ...(hasClientSecret ? { clientSecretRef: clientSecretRefFor(id) } : {}),
        },
      }
    }

    /*
     * A token command is never built from the form, only preserved.
     *
     * The panel has no way to express one, so a save from a profile that uses it would otherwise
     * silently replace it with `none` — the profile would keep working until the token expired and
     * then fail in a way nobody would connect to having opened Settings.
     */
    if (input.authType === 'header') {
      const headers = (input.authHeaders ?? [])
        .map((header) => ({
          name: header.name.trim(),
          valueRef: header.valueRef.trim(),
          ...(header.prefix !== undefined && header.prefix.length > 0
            ? { prefix: header.prefix }
            : {}),
        }))
        .filter((header) => header.name.length > 0 && header.valueRef.length > 0)
      /*
       * A value typed in the form is written to the secret store and replaced by a reference.
       *
       * `env:` references are kept as they are, because that is the whole point of them — the
       * credential stays wherever the launcher put it. Anything else is a literal somebody typed,
       * and a literal must never reach the config file (§15).
       */
      const stored = await Promise.all(
        headers.map(async (header, index) => {
          if (describeSecretRef(header.valueRef).kind === 'env') return header
          const ref = `profile:${id}:header:${String(index)}`
          await secrets.set(ref, header.valueRef)
          return { ...header, valueRef: ref }
        }),
      )
      return stored.length > 0 ? { type: 'header', headers: stored } : { type: 'none' }
    }

    if (input.authType === 'tokenCommand') {
      // Refused before anything is written, so a restricted session cannot leave a half-saved
      // profile behind — and told why, rather than silently dropping to `none`.
      if (services.executableAuthRefusal !== undefined)
        throw new Error(services.executableAuthRefusal)
      const existing = (await configManager.load()).config.profiles?.find(
        (profile) => profile.id === id,
      )
      if (input.tokenCommand === undefined || input.tokenCommand.command.length === 0) {
        // Nothing sent means the form did not edit it — keep what is there rather than replacing a
        // working credential with `none`, which would fail only once the current token expired.
        return existing?.auth.type === 'tokenCommand' ? existing.auth : { type: 'none' }
      }
      return {
        type: 'tokenCommand',
        tokenCommand: {
          ...input.tokenCommand,
          command: input.tokenCommand.command.filter((part) => part.trim().length > 0),
        },
      }
    }

    if (input.authType === 'none') return { type: 'none' }

    /*
     * `env:API_TOKEN` is stored as the reference itself, and nothing is written to the keychain.
     *
     * That is the point: the credential stays wherever the launcher put it, so it can rotate
     * without Light Code holding a stale copy — and there is no second place for it to leak from.
     * A stored key for the same profile is deleted, because leaving one behind means the profile
     * has two credentials and only one of them is the one being used.
     */
    /*
     * The fall-through branch, which is `apiKey` auth — and which an *unrecognised* `authType`
     * also lands in. That is where `Cannot read properties of undefined (reading 'trim')` came
     * from: a message with no `authType` at all reached here and dereferenced a key nobody sent.
     *
     * Absent is read as "no key typed", which is already a case this handles — it means keep the
     * stored one, or none. Failing here instead would refuse a profile over a field the user was
     * not asked about.
     */
    const typed = (input.apiKey ?? '').trim()
    if (describeSecretRef(typed).kind === 'env') {
      await secrets.delete(apiKeyRefFor(id))
      return { type: 'apiKey', apiKeyRef: typed }
    }
    const existing = (await configManager.load()).config.profiles?.find(
      (profile) => profile.id === id,
    )
    if (
      typed.length === 0 &&
      existing?.auth.type === 'apiKey' &&
      describeSecretRef(existing.auth.apiKeyRef).kind === 'env'
    ) {
      // Blank means "leave it as it is", exactly as it does for a stored key.
      return existing.auth
    }

    const apiKeyRef = apiKeyRefFor(id)
    if (await persistSecret(apiKeyRef, input.apiKey)) {
      return { type: 'apiKey', apiKeyRef }
    }
    // No key typed and none stored — `none` rather than a reference to a secret that was
    // never written, which is the dangling-ref case described above.
    return { type: 'none' }
  }

  async function handleSaveProfile(input: ProfileInput): Promise<void> {
    const fieldErrors = validateProviderForm({
      label: input.label,
      wireFormat: input.wireFormat,
      baseUrl: input.baseUrl,
      model: input.model,
    })
    if (fieldErrors.length > 0) {
      post({ type: 'error', message: fieldErrors.map((e) => `${e.path}: ${e.message}`).join('; ') })
      return
    }

    // Invariant 6, checked **at config time** rather than only when a handshake is
    // attempted (§10). Rejecting the save is what stops the bad path from ever existing;
    // catching it later would mean key material already sat inside the workspace.
    const certDir = input.certs?.certDir
    if (input.authType === 'apigeeMtls' && certDir !== undefined && certDir.trim().length > 0) {
      try {
        assertCertDirOutsideWorkspace(certDir.trim(), workspaceRoot)
      } catch (error) {
        post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
        return
      }
    }

    try {
      const { config } = await configManager.load()
      const profiles = config.profiles ?? []
      const id = input.id ?? randomUUID()
      const existing = profiles.find((p) => p.id === id)

      const auth = await buildAuthFromInput(input, id)

      const saved: ProviderProfile = {
        id,
        label: input.label.trim(),
        wireFormat: input.wireFormat,
        baseUrl: input.baseUrl.trim(),
        model: input.model.trim(),
        auth,
      }
      if (input.modelCapabilities !== undefined && Object.keys(input.modelCapabilities).length > 0) saved.modelCapabilities = input.modelCapabilities
      // Every model's corrections, the current model's from the box the form shows for it.
      const overrides: Record<string, NonNullable<ProviderProfile['modelCapabilities']>> = { ...(input.modelOverrides ?? {}) }
      if (saved.modelCapabilities !== undefined) overrides[saved.model] = saved.modelCapabilities
      else delete overrides[saved.model]
      for (const [key, value] of Object.entries(overrides)) if (Object.keys(value).length === 0) delete overrides[key]
      if (Object.keys(overrides).length > 0) saved.modelOverrides = overrides
      // Absent stays absent: sending nothing is the only setting that cannot break a gateway
      // nobody has tested against, so an untouched profile keeps behaving exactly as before.
      if (input.thinking !== undefined) saved.thinking = input.thinking
      // Every other model's thinking level (the slider) is kept; this model's is what the form says.
      const thinkingByModel = { ...(existing?.modelThinking ?? {}) }
      if (saved.thinking !== undefined) thinkingByModel[saved.model] = saved.thinking
      else delete thinkingByModel[saved.model]
      if (Object.keys(thinkingByModel).length > 0) saved.modelThinking = thinkingByModel
      const connectionTls = stripEmpty(input.connectionTls ?? {})
      if (Object.keys(connectionTls).length > 0) saved.tls = connectionTls

      const nextProfiles = existing
        ? profiles.map((p) => (p.id === id ? saved : p))
        : [...profiles, saved]
      // The very first profile ever created becomes active automatically.
      const activeProfileId = config.activeProfileId ?? (nextProfiles.length === 1 ? id : undefined)
      await configManager.save('user', { profiles: nextProfiles, activeProfileId })
      // The cache key can't see a *rotated* secret — the ref is unchanged — so any save
      // drops the cached strategy rather than leaving a token minted from the old one.
      cachedAuth = undefined

      post({ type: 'profileSaved' })
      await postProfiles()
      // The Agents tab lists these as the models a role can be given, so it goes stale the moment
      // the list changes — a provider added and then not offered reads as the tab being broken.
      await postAgents()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleDuplicateProfile(id: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const profiles = config.profiles ?? []
      const source = profiles.find((p) => p.id === id)
      if (source === undefined) {
        post({ type: 'error', message: `Profile "${id}" no longer exists.` })
        return
      }

      const newId = randomUUID()

      /** Copies a secret under the new profile's namespace; false when there was none. */
      async function copySecret(fromRef: string | undefined, toRef: string): Promise<boolean> {
        if (fromRef === undefined) return false
        const value = await secrets.get(fromRef)
        if (value === undefined) return false
        await secrets.set(toRef, value)
        return true
      }

      let auth: Auth = { type: 'none' }
      if (source.auth.type === 'apiKey') {
        // If the source secret is missing there's nothing to copy — leave the duplicate
        // as `none` rather than pointing it at a secret that was never written.
        if (await copySecret(source.auth.apiKeyRef, apiKeyRefFor(newId))) {
          auth = { type: 'apiKey', apiKeyRef: apiKeyRefFor(newId) }
        }
      } else if (source.auth.type === 'apigeeMtls') {
        const { clientSecretRef, ...apigee } = source.auth.apigee
        const { passphraseRef, ...certs } = source.auth.certs
        const copiedSecret = await copySecret(clientSecretRef, clientSecretRefFor(newId))
        const copiedPassphrase = await copySecret(passphraseRef, certPassphraseRefFor(newId))
        auth = {
          type: 'apigeeMtls',
          certs: {
            ...certs,
            ...(copiedPassphrase ? { passphraseRef: certPassphraseRefFor(newId) } : {}),
          },
          apigee: {
            ...apigee,
            ...(copiedSecret ? { clientSecretRef: clientSecretRefFor(newId) } : {}),
          },
        }
      }

      const duplicate: ProviderProfile = {
        ...source,
        id: newId,
        label: `${source.label} (copy)`,
        auth,
      }
      await configManager.save('user', { profiles: [...profiles, duplicate] })
      await postProfiles()
      // The Agents tab lists these as the models a role can be given, so it goes stale the moment
      // the list changes — a provider added and then not offered reads as the tab being broken.
      await postAgents()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleDeleteProfile(id: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const profiles = config.profiles ?? []
      const remaining = profiles.filter((p) => p.id !== id)

      // Every secret this profile could own, not just the one its current auth type uses —
      // a profile switched from apiKey to mTLS would otherwise leave an orphan behind (§15).
      for (const refFor of SECRET_REFS_PER_PROFILE) await secrets.delete(refFor(id))

      const activeProfileId =
        config.activeProfileId === id ? remaining[0]?.id : config.activeProfileId
      await configManager.save('user', { profiles: remaining, activeProfileId })
      await postProfiles()
      // The Agents tab lists these as the models a role can be given, so it goes stale the moment
      // the list changes — a provider added and then not offered reads as the tab being broken.
      await postAgents()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * The model dropdown under the message box (asked for: "under each prompt input window we show dropdown to select
   * provider, can we also provide a dropdown to select a model from that provider?"). The profile's own model changes,
   * exactly as editing it in Settings -> Providers would, so the next message - and every seat that uses the profile
   * without a model of its own - uses it. Nothing else in the profile changes.
   */
  async function handleSetProfileModel(id: string, model: string): Promise<void> {
    const next = model.trim()
    if (next === '' || next.length > 200) {
      post({ type: 'error', message: 'A model name is needed.' })
      return
    }
    try {
      const { config } = await configManager.load()
      const profiles = config.profiles ?? []
      if (!profiles.some((p) => p.id === id)) {
        post({ type: 'error', message: `Profile "${id}" no longer exists.` })
        return
      }
      // The capability corrections follow the model: the old model's are kept for it, the new one's applied.
      await configManager.save('user', { profiles: profiles.map((p) => (p.id === id ? withProfileModel(p, next) : p)) })
      cachedAuth = undefined
      await postProfiles()
      await postAgents()
      await postSettings()
      await postCapabilities()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * The Images box beside the model picker: whether the active profile's current model reads images. Stored for that
   * model only, and only when it differs from what the capability table says (`withCapability`).
   */
  async function handleSetModelImages(value: boolean): Promise<void> {
    try {
      const { config } = await configManager.load()
      const active = resolveActiveProfile(config)
      const known = resolveModelCapabilities(active.model, undefined).supportsVision
      await configManager.save('user', {
        profiles: (config.profiles ?? []).map((p) => (p.id === active.id ? withCapability(p, 'supportsVision', value, known) : p)),
      })
      await loadSettings()
      await postProfiles()
      await postAgents()
      await postCapabilities()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** The Thinking slider beside the model picker: the active profile's current model, kept for that model. */
  async function handleSetModelThinking(level: 'off' | 'low' | 'medium' | 'high' | null): Promise<void> {
    try {
      const { config } = await configManager.load()
      const active = resolveActiveProfile(config)
      await configManager.save('user', {
        profiles: (config.profiles ?? []).map((p) => (p.id === active.id ? withThinkingLevel(p, level ?? undefined) : p)),
      })
      await loadSettings()
      await postProfiles()
      await postAgents()
      await postCapabilities()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleSetActiveProfile(id: string, forProject?: boolean): Promise<void> {
    try {
      const { config } = await configManager.load()
      const exists = (config.profiles ?? []).some((p) => p.id === id)
      if (!exists) {
        post({ type: 'error', message: `Profile "${id}" no longer exists.` })
        return
      }
      if (forProject === true) await configManager.saveForWorkspace({ activeProfileId: id })
      else await configManager.save('user', { activeProfileId: id })
      await postProjectSettings()
      await postProfiles()
      // The Agents tab lists these as the models a role can be given, so it goes stale the moment
      // the list changes — a provider added and then not offered reads as the tab being broken.
      await postAgents()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Builds a throwaway profile from whatever is currently in the form, so Refresh Models
   * and Test Connection work before the profile is saved. Secrets are read from the store
   * under the form's profile id; a not-yet-saved profile therefore tests only what it can.
   */
  /**
   * A profile built from an unsaved form, for Refresh Models and Test Connection. A problem comes back
   * as text for the caller to show *on its own control*: posted as `error` it landed in the chat
   * behind Settings and the dropdown sat on "Loading…" for ever. The model is not required here - the
   * list is how somebody finds one - which Save still checks (`validateProviderForm` there).
   */
  async function profileFromForm(
    input: ProfileInput,
  ): Promise<{ profile: ProviderProfile; auth: Auth } | { problem: string }> {
    /*
     * The shape is checked rather than assumed, even though the type says it is fine: on the Node host
     * what arrives is whatever was posted to `/api/message`. Through `validateProviderForm`, the
     * form's own check, so a hand-posted message and a mistyped field fail identically.
     */
    const fieldErrors = validateProviderForm({
      label: typeof input.label === 'string' && input.label.trim().length > 0 ? input.label : 'Untitled',
      wireFormat: input.wireFormat,
      baseUrl: input.baseUrl,
      model: typeof input.model === 'string' && input.model.trim().length > 0 ? input.model : 'unset',
    })
    if (fieldErrors.length > 0) {
      return { problem: fieldErrors.map((issue) => `${issue.path}: ${issue.message}`).join('; ') }
    }

    const baseUrl = input.baseUrl.trim()
    if (baseUrl.length === 0) return { problem: 'Enter a base URL first.' }

    const id = input.id ?? '__unsaved__'
    // Deliberately writes any typed secret to the store before testing: otherwise a first
    // Test Connection on a new profile could never succeed, which is when it matters most.
    const auth = await buildAuthFromInput(input, id)
    const profile: ProviderProfile = {
      id,
      label: typeof input.label === 'string' && input.label.trim().length > 0 ? input.label.trim() : 'Untitled',
      wireFormat: input.wireFormat,
      baseUrl,
      model: typeof input.model === 'string' && input.model.trim().length > 0 ? input.model.trim() : 'unset',
      auth,
      ...(input.connectionTls !== undefined ? { tls: stripEmpty(input.connectionTls) } : {}),
    }
    return { profile, auth }
  }

  /**
   * Workspace files matching an `@` query, for composer autocomplete.
   *
   * Uses VS Code's own file index rather than walking the tree: it already respects
   * `files.exclude` and `search.exclude`, so `node_modules` never appears, and it stays
   * fast in a large repository where a manual walk would not.
   */
  async function handleMentionCandidates(query: string): Promise<void> {
    if (workspaceRoot === undefined) {
      post({ type: 'mentionCandidates', query, paths: [] })
      return
    }
    try {
      /*
       * Fetch widely, then rank, then cut.
       *
       * The limit used to be the same 30 the list shows, and a file index returns matches in
       * its own order — so in any real repository the thirty that came back were an arbitrary
       * thirty, and the file being typed was often not among them. That is "it is not scanning
       * the codebase properly": the search was fine, the truncation was doing the choosing.
       *
       * The wider fetch is capped too, because `@` runs on every keystroke.
       */
      /*
       * The index is asked about the **last path segment only**, and the ranking then judges
       * the whole path.
       *
       * `*` does not cross a separator, so `**\/*src/api*` — the obvious pattern for someone
       * typing `src/api` — matches almost nothing, and the picker went empty exactly when the
       * user was being *more* specific. Matching one segment is something an index does
       * reliably; everything else is a comparison, and comparisons belong in code where they
       * can be tested.
       *
       * The segment goes across as **text**, not as a pattern. How it is spelled to a file index
       * is the host's business, and getting that wrong is invisible from here — see
       * `context/mentionGlob.ts` for the two ways it was wrong, and how each was measured.
       */
      // `context/mentionSearch.ts`: why a capped scan is followed by a depth-ordered prefix pass.
      const find: MentionIndex = (segment, limit, excludes, mode, depth, root) =>
        ui.findFiles(segment, limit, excludes, mode, depth, root)
      const siblings = services.siblings ?? []
      // `@payments-api:src/a` searches inside that codebase, and its answers keep the prefix.
      const sibling = siblingMention(query, mentionCodebases())
      if (sibling !== undefined) {
        const inside = await searchMentions(find, sibling.root, sibling.rest, mentionExcludes(cachedMentionExcludes), MENTION_SCAN_LIMIT, MENTION_RESULT_LIMIT, sibling.root)
        post({ type: 'mentionCandidates', query, paths: inside.map((p) => `${sibling.name}:${p}`) })
        return
      }
      const paths = await searchMentions(
        find,
        workspaceRoot,
        query,
        mentionExcludes(cachedMentionExcludes),
        MENTION_SCAN_LIMIT,
        MENTION_RESULT_LIMIT,
      )
      // Codebases whose name starts with what was typed come first, as `name:`; choosing one keeps
      // the picker open inside it.
      const needle = query.trim().toLowerCase()
      // A bare `@` lists them all, so the other codebases are found without knowing their names.
      const codebases = /[\\/:]/.test(needle)
        ? []
        : mentionCodebases()
            // This codebase's own name only once something is typed: a bare @ lists the others.
            .filter((s) => s.name.toLowerCase().startsWith(needle) && (needle.length > 0 || siblings.includes(s)))
            .map((s) => `${s.name}:`)
      post({ type: 'mentionCandidates', query, paths: [...codebases, ...paths].slice(0, MENTION_RESULT_LIMIT) })
    } catch (error) {
      logger.warn('mention lookup failed', String(error))
      post({ type: 'mentionCandidates', query, paths: [] })
    }
  }

  /**
   * Compact now, from the token bar: the older part of the conversation is summarised by the chat's
   * model and the recent messages kept as they are - what happens by itself near the limit, on
   * request. The saved transcript keeps everything (Phase 6b). Not mid-reply: the turn is reading
   * the same history.
   */
  async function handleCompactConversation(): Promise<void> {
    if (userTurnRunning || runningScheduleId !== undefined) {
      post({ type: 'error', message: 'Wait for the current reply to finish, then compact.' })
      return
    }
    const config = await loadSettings()
    const profile = resolveActiveProfile(config)
    const provider = createChatProvider(profile, httpClient, authStrategyFor(config, profile), logger, services.languageModels)
    const result = await compactHistory(repairUnansweredToolCalls(conversation.toModelMessages()), provider, { keepRecent: 4 })
    const summary = result.compacted ? result.messages.find(isSummaryMessage) : undefined
    if (summary === undefined) {
      post({
        type: 'error',
        message: 'Nothing to compact: the conversation is already short, or the summary would not have been any smaller.',
      })
      return
    }
    conversation.applyCompaction(summary, conversation.compactedCount() + result.summarisedCount)
    post({ type: 'compacted', summarisedCount: result.summarisedCount })
    await persistActiveTask()
  }

  /**
   * A commit message for what has changed, written by the chat's model - for Fire Code's commit
   * dialog, where the person reads it, edits it and presses Commit. Nothing is run, written or
   * committed here, which is why it asks no approval: git is only read, with no optional locks.
   */
  /*
   * Fire Code's git buttons for a JupyterHub codebase. Not while a turn runs: the kernel is the
   * turn's too, and a commit queued behind a long `hub_run` would look like the button doing nothing.
   * Status is quietly skipped then, since the sidebar asks again shortly.
   */
  async function handleHubGit(op: 'status' | 'commit' | 'pull', message: string | undefined): Promise<void> {
    if (hub === undefined) {
      post({ type: 'hubGitResult', op, ok: false, text: 'This codebase is not on a JupyterHub.' })
      return
    }
    if (userTurnRunning || runningScheduleId !== undefined) {
      if (op !== 'status') post({ type: 'hubGitResult', op, ok: false, text: 'Wait for the current reply to finish - git on the hub uses the same kernel.' })
      return
    }
    try {
      const result =
        op === 'status' ? await hubGitStatus(hub) : op === 'pull' ? await hubGitPull(hub) : await hubGitCommitPush(hub, message ?? '')
      post({ type: 'hubGitResult', op, ok: result.ok, text: redact(result.text, cachedSecretValues), ...('counts' in result && result.counts !== undefined ? { counts: result.counts } : {}) })
    } catch (error) {
      post({ type: 'hubGitResult', op, ok: false, text: redact(error instanceof Error ? error.message : String(error), cachedSecretValues) })
    }
  }

  async function handleSuggestCommitMessage(): Promise<void> {
    try {
      post({ type: 'commitMessageSuggestion', text: await writeCommitMessage(workspaceRoot) })
    } catch (error) {
      post({ type: 'commitMessageSuggestion', error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * A commit message for the changes in `root`, written by the active model. Fire Code's dialog and
   * VS Code's Source Control button both come here, so the two cannot describe a change differently.
   *
   * `preferStaged` is VS Code's commit: it commits what is staged when anything is, so that is what
   * is described. Fire Code adds everything first, so it describes everything.
   */
  /**
   * The rest of what is being typed in the chat box, from the chat's own model (`composerCompletion`). One request at a
   * time - a newer one stops the last - cut off at the first line and after eight seconds; any failure is no suggestion,
   * never an error in the chat.
   */
  /** Why the last suggestion did not appear, or how the last one went - shown under the switch. */
  let completionProblem: string | undefined
  let completionOk: { model: string; ms: number } | undefined
  async function postCompletionSettings(): Promise<void> {
    const config = await loadSettings()
    let chatModel: string | undefined
    let chatProfileId: string | undefined
    try {
      const active = resolveActiveProfile(config)
      chatModel = active.model
      chatProfileId = active.id
    } catch {
      chatModel = undefined
    }
    post({
      type: 'completionSettings',
      ...(config.composerCompletionProfileId !== undefined ? { profileId: config.composerCompletionProfileId } : {}),
      ...(chatModel !== undefined ? { chatModel } : {}),
      ...(chatProfileId !== undefined ? { chatProfileId } : {}),
      ...(config.composerCompletionModel !== undefined ? { model: config.composerCompletionModel } : {}),
      profiles: (config.profiles ?? []).map((p) => ({ id: p.id, label: p.label, model: p.model })),
      ...(completionProblem !== undefined ? { lastProblem: completionProblem } : {}),
      ...(completionOk !== undefined ? { lastOk: completionOk } : {}),
    })
  }

  async function suggestCompletion(id: string, typed: string): Promise<void> {
    // A newer request replaces this one: said as the reason, so it is not mistaken for the time limit.
    completionAbort?.abort('superseded')
    const controller = new AbortController()
    completionAbort = controller
    const answer = (text: string): void => {
      if (completionAbort === controller) completionAbort = undefined
      post({ type: 'completion', id, text })
    }
    if (!cachedComposerCompletion || typed.trim().length < TYPE_AHEAD_MIN_CHARS || typed.length > 4000) return answer('')
    const timer = setTimeout(() => controller.abort('timeout'), 12_000)
    const started = Date.now()
    let asking = ''
    let reply = ''
    try {
      const config = await loadSettings()
      // A profile chosen for suggestions (a small, fast model), else the chat's own.
      const chosen = config.composerCompletionProfileId === undefined ? undefined : (config.profiles ?? []).find((p) => p.id === config.composerCompletionProfileId)
      const profile = withSeatModel(chosen ?? resolveActiveProfile(config), config.composerCompletionModel)
      asking = profile.model
      /*
       * Thinking off (reported: "type suggestions doesn't seem to work", with Qwen3 and then Gemini). Both think before they answer
       * unless told not to, and spent the whole time limit thinking, so no suggestion ever arrived. For this one short
       * request, thinking is switched off in the profile's own way (Qwen's enable_thinking when the model is Qwen or the
       * profile already says so) - and if the gateway refuses that, asked again exactly as the profile is.
       */
      const style = profile.thinking?.style ?? (/qwen/i.test(profile.model) ? 'qwen' : undefined)
      // Gemini 2.5 and later think by default too (reported again with a Gemini model): thinkingBudget 0 there.
      const quick = { ...profile, ...(style !== undefined || profile.thinking !== undefined || profile.wireFormat === 'gemini' ? { thinking: { level: 'off' as const, ...(style !== undefined ? { style } : {}) } } : {}) }
      const messages = typeAheadMessages(redact(typed, cachedSecretValues), conversation.toArray())
      const ask = async (asked: typeof profile): Promise<string | undefined> => {
        const provider = createChatProvider(asked, httpClient, authStrategyFor(config, asked), logger, services.languageModels)
        for await (const chunk of provider.streamChat(messages, { signal: controller.signal })) {
          if (chunk.type === 'text') reply += chunk.text
          if (chunk.type === 'error') return chunk.error
          // One line is all that is shown; the rest is not worth waiting for.
          if (reply.trimStart().includes('\n') || reply.length > 400) {
            controller.abort()
            break
          }
        }
        return undefined
      }
      let failed = await ask(quick)
      if (failed !== undefined && reply.length === 0 && quick !== profile && !controller.signal.aborted) failed = await ask(profile)
      if (controller.signal.reason === 'superseded') return
      if (controller.signal.reason === 'timeout') {
        completionProblem = `${asking} did not start answering within 12 seconds - too slow for suggestions. Choose a small, fast model for them below.`
      } else if (failed !== undefined) {
        // The whole of it (a gateway's reason is usually in the last part), and for a 404 what it usually means.
        completionProblem = `${asking} answered with an error: ${failed.slice(0, 600)}${/HTTP 404/.test(failed) ? ` - this model name is not available to this provider or key; pick one from the list under "Its model".` : ''}`
      } else if (reply.trim().length > 0) {
        completionProblem = undefined
        completionOk = { model: asking, ms: Date.now() - started }
      }
      if (completionProblem !== undefined && (failed !== undefined || controller.signal.reason === 'timeout')) logger.info(`suggestion while typing: ${completionProblem}`)
    } catch (error) {
      // Stopped by a newer request, the time limit or the gateway: no suggestion.
      if (controller.signal.reason === 'timeout') completionProblem = `${asking} did not start answering within 12 seconds - too slow for suggestions. Choose a small, fast model for them below.`
      else if (!controller.signal.aborted) completionProblem = `${asking}: ${error instanceof Error ? error.message : String(error)}`
      if (completionProblem !== undefined && controller.signal.reason !== 'superseded') logger.info(`suggestion while typing: ${completionProblem}`)
    } finally {
      clearTimeout(timer)
    }
    if (completionAbort !== controller && completionAbort !== undefined) return
    answer(cleanSuggestion(typed, reply))
  }

  async function writeCommitMessage(root: string | undefined, options: { preferStaged?: boolean } = {}): Promise<string> {
    if (root === undefined) throw new Error('No folder is open.')
    // A hub codebase's repository is on the hub; this copy has none.
    const fromHub = hub === undefined || root !== workspaceRoot ? undefined : await hubGitDiff(hub)
    if (typeof fromHub === 'string') throw new Error(fromHub)
    const git = (args: string[]): Promise<{ ok: boolean; out: string }> =>
      new Promise((resolve) => {
        const child = spawn('git', ['--no-optional-locks', '-C', root, ...args], {
          env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
          windowsHide: true,
        })
        let out = ''
        child.stdout.on('data', (chunk: Buffer) => {
          if (out.length < 200_000) out += chunk.toString('utf8')
        })
        const timer = setTimeout(() => child.kill(), 20_000)
        child.on('error', () => resolve({ ok: false, out: '' }))
        child.on('close', (code) => {
          clearTimeout(timer)
          resolve({ ok: code === 0, out })
        })
      })
    const status = fromHub !== undefined ? { ok: true, out: fromHub.status } : await git(['status', '--short', '--untracked-files=normal'])
    if (!status.ok) throw new Error('This folder is not a git repository, or git could not be run.')
    if (status.out.trim().length === 0) throw new Error('Nothing has changed, so there is nothing to describe.')
    const staged =
      fromHub === undefined && options.preferStaged === true
        ? await git(['diff', '--cached', '--no-color', '--no-ext-diff', '--stat', '--patch'])
        : undefined
    let diff =
      fromHub !== undefined
        ? { ok: true, out: fromHub.diff }
        : staged !== undefined && staged.ok && staged.out.trim().length > 0
          ? staged
          : await git(['diff', 'HEAD', '--no-color', '--no-ext-diff', '--stat', '--patch'])
    // A repository with no commits yet has no HEAD to compare with.
    if (!diff.ok) diff = await git(['diff', '--no-color', '--no-ext-diff', '--stat', '--patch'])
    const shown = diff.out.length > 24_000 ? `${diff.out.slice(0, 24_000)}\n... (diff cut here)` : diff.out

    const config = await loadSettings()
    const profile = resolveActiveProfile(config)
    const provider = createChatProvider(profile, httpClient, authStrategyFor(config, profile), logger, services.languageModels)
    let text = ''
    for await (const chunk of provider.streamChat([
      {
        role: 'system',
        content:
          'Write a git commit message for the changes below. First line: a summary under 72 characters, ' +
          'in the imperative mood ("Add ...", "Fix ..."). Then, if it helps, a blank line and a short body ' +
          'saying what changed and why, wrapped at 72 characters. Reply with the message only - no quotes, ' +
          'no code fences, no commentary.',
      },
      { role: 'user', content: `Changed files (git status):\n${status.out}\n\nDiff:\n${redact(shown, cachedSecretValues)}` },
    ])) {
      if (chunk.type === 'text') text += chunk.text
      if (chunk.type === 'error') throw new Error(chunk.error)
    }
    const message = text.trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/, '').trim()
    if (message.length === 0) throw new Error('The model replied with nothing.')
    return message
  }

  /** Every codebase a mention can name: this one by its own name (Fire Code), then the others. */
  function mentionCodebases(): { name: string; path: string }[] {
    const self =
      services.mentionName !== undefined && workspaceRoot !== undefined
        ? [{ name: services.mentionName, path: workspaceRoot }]
        : []
    return [...self, ...(services.siblings ?? [])]
  }

  /**
   * Reports the expert's state. Detection runs even when disabled, so the tab can say
   * "found, not enabled" rather than leaving the user guessing whether the path is wrong.
   */
  /**
   * Reports the expert's state — always, including when working it out fails.
   *
   * Every caller used to be `void postExpert()`, so a rejection anywhere in here vanished: no
   * message, no log, and a settings tab stuck on "Checking…" for the life of the session. An
   * answer the user can act on beats silence, even when the answer is "this went wrong".
   */
  async function postExpert(options: { redetect?: boolean } = {}): Promise<void> {
    try {
      await postExpertInner(options.redetect !== false)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      logger.warn(`could not check the expert CLI: ${reason}`)
      /*
       * A failed *detection* must not report the rest of the settings as gone.
       *
       * This used to post `enabled: false` with no assessment, which is a claim about
       * configuration rather than about the probe that failed — and it wiped whatever the tab
       * was showing. Losing a freshly finished assessment that way is exactly the reported
       * bug. So config is read again, and only availability is reported as unknown.
       */
      const loaded = await configManager.load().then(
        (result) => result.config,
        () => undefined,
      )
      const settings = loaded?.expert
      post({
        // The whole thing, profiles included. Passing only half of what the constructor takes is
        // the same mistake as having two constructors, and this failure path is where the last
        // one hid: it runs rarely, so a field missing here is noticed much later than elsewhere.
        ...expertMessageFrom(settings),
        available: false,
        path: settings?.path ?? expertCliPath ?? 'claude',
        reason: `Could not check whether the Claude CLI is available: ${reason}`,
      })
    }
  }

  /**
   * Everything the Expert tab is told that comes from *settings* rather than from the probe.
   *
   * One construction, used by both the success and the failure path. They had drifted three
   * times — the guide capability, the programming profile, and the measured pricing all reached
   * one and not the other — and the failure is always the same shape: a panel that shows nothing
   * where something was just saved, with no error to explain it.
   */
  function expertMessageFrom(
    settings: LightCodeConfig['expert'],
  ): Extract<HostToUiMessage, { type: 'expert' }> {
    return {
      type: 'expert',
      enabled: settings?.enabled === true,
      available: false,
      path: settings?.path ?? expertCliPath ?? 'claude',
      maxSpendUsd: settings?.maxSpendUsd ?? 0,
      maxConsultations: settings?.maxConsultations ?? 0,
      keepAlive: settings?.keepAlive === true,
      ...(settings?.model !== undefined ? { model: settings.model } : {}),
      // The one that applies to the active junior, chosen through the module that owns both
      // config shapes - not `settings.assessment`, which is only the legacy slot.
      ...(cachedAssessment !== undefined ? { assessment: cachedAssessment } : {}),
      assessments: allAssessments(settings ?? {}),
      /*
       * What the probes predict about each seat, and who grades them.
       *
       * Sent rather than duplicated in the UI: the mapping is reasoned about beside the probes,
       * in `agents/seats.ts`, and a copy in a React component is the second declaration of one
       * fact that this repository keeps paying for.
       */
      seatFits: SEAT_FITS.map((fit) => ({
        role: fit.role,
        name: roleInfo(fit.role, cachedAgentDefinitions).name,
        probes: [...fit.probes],
        lookFor: fit.lookFor,
      })),
      expertGuidance: EXPERT_GUIDANCE,
      assessor: describeAssessor(),
      ...(settings?.reportsCost !== undefined ? { reportsCost: settings.reportsCost } : {}),
      ...(settings?.pricing !== undefined ? { pricing: settings.pricing } : {}),
      ...(measuringStep !== undefined ? { measuringStep } : {}),
      // Summarised from the in-memory log, which is loaded once. Undefined only before the
      // first read completes, which the panel renders as "nothing recorded yet".
      ...(expertEvents !== undefined
        ? { savings: summariseSavings(expertEvents, settings?.pricing) }
        : {}),
    }
  }

  /**
   * Everything the Agents tab is told, from one place.
   *
   * The whole message is built here rather than assembled at each call site, for the reason
   * CLAUDE.md records twice: two `expert` messages built separately drifted, and the symptom was
   * a measured price that reached one path and not the other. One constructor, one shape.
   */
  async function postAgents(): Promise<void> {
    const { config } = await configManager.load()
    /*
     * Detected here rather than read from whatever a turn happened to leave behind.
     *
     * `detectCli` caches, so this spawns a process at most once per configured path — and it must
     * happen on this path, because the tab offering Claude as a choice is the only thing that
     * will ask on a machine where the old expert feature was never enabled.
     */
    const cli = await detectCli(config.expert?.path ?? 'claude').catch(() => undefined)
    const teamContext = {
      config: config.agents,
      profiles: (config.profiles ?? []).map((profile) => ({
        id: profile.id,
        label: profile.label,
      })),
      cliAvailable: cli?.available === true,
    }

    /*
     * Every role, assigned or not — unlike `resolveTeam`, which returns only what is assigned.
     * The panel has to render the empty ones too: they are what you click to assign somebody,
     * and a tab showing only what already exists gives you nowhere to start.
     */
    const assigned = new Map(resolveTeam(teamContext).map((agent) => [agent.role, agent]))
    // Built-ins *and* whatever the user invented. Passing the definitions is the whole of what
    // makes a custom role appear in the tab — everything below already works by role id.
    const definitions = config.agents?.definitions ?? []
    const customIds = new Set(definitions.map((definition) => definition.id))
    const roles = allRoles(definitions).map((info) => {
      const agent = assigned.get(info.role)
      const prompt = config.agents?.roles?.[info.role]?.prompt
      return {
        role: info.role,
        name: info.name,
        summary: info.summary,
        ...(agent !== undefined ? { kind: agent.kind } : {}),
        ...(agent?.profileId !== undefined ? { profileId: agent.profileId } : {}),
        ...(agent?.model !== undefined ? { model: agent.model } : {}),
        label: agent?.label ?? 'Nobody',
        available: agent?.available ?? false,
        ...(agent?.reason !== undefined ? { reason: agent.reason } : {}),
        prompt: prompt ?? defaultPromptFor(info.role, definitions),
        promptIsDefault: prompt === undefined,
        ...(customIds.has(info.role) ? { custom: true } : {}),
        // The assignment's override where there is one, else the role's own default — the same
        // resolution `resolveTeam` does, so the switch in the tab shows what will actually happen.
        usesTools: config.agents?.roles?.[info.role]?.tools ?? info.usesTools,
        canWrite: config.agents?.roles?.[info.role]?.write ?? info.canWrite,
        enabled: config.agents?.roles?.[info.role]?.enabled !== false,
        ...(() => {
          // Read once: `config.agents.roles[id]` narrows badly when indexed twice, and a second
          // read is a second chance for the two to disagree.
          const level = config.agents?.roles?.[info.role]?.thinking
          return level !== undefined ? { thinking: level } : {}
        })(),
      }
    })

    const guidance = config.agents?.teamGuidance
    post({
      type: 'agents',
      roles,
      profiles: teamContext.profiles,
      cliAvailable: teamContext.cliAvailable,
      ...(cli?.available === false && cli.reason !== undefined ? { cliReason: cli.reason } : {}),
      budgetMatters: budgetMatters(teamContext),
      /*
       * Assigned, rather than assigned *and* detected.
       *
       * Somebody who put Claude in a seat on a machine where it is momentarily missing has still
       * said they intend to spend money there, and taking the budget controls away from them
       * because a probe failed would be the panel arguing with the user.
       */
      claudeSeated: [...assigned.values()].some((agent) => agent.kind === 'cli'),
      teamGuidance: guidance ?? DEFAULT_TEAM_GUIDANCE,
      defaultTeamGuidance: DEFAULT_TEAM_GUIDANCE,
      teamGuidanceIsDefault: guidance === undefined,
      colors: {
        /*
         * The expert's colour comes from the control that has always owned it.
         *
         * It predates roles and lives under `ui.expertColor`, and the Agents work briefly gave it
         * a second home under `agents.colors.expert` — two pickers for one thing, backed by two
         * settings, which is the drift this project pays for most often. An explicit per-role
         * value still wins, so nothing is taken away; it is simply no longer the *default*
         * source for a colour that already had one.
         */
        expert: config.ui?.expertColor ?? '#D97757',
        ...(config.agents?.colors ?? {}),
      },
    })
  }

  /**
   * Writes one key of the `agents` block without disturbing the rest of it.
   *
   * `configManager.save` replaces whichever top-level keys it is given, so writing the whole block
   * from one control would erase every other control's value. That has cost real settings twice
   * here already — see `config/blockMerge.test.ts`.
   */
  /**
   * Creates or updates a role the user invented.
   *
   * The id is validated rather than trusted: it reaches a CSS custom property, a config key and
   * the `ask_agent` argument a model types, and somewhere in that chain a space or a capital
   * would be mangled with no error — presenting as a role that simply never answers.
   *
   * Editing keeps the same id on purpose. The id is what an assignment, a colour and any plan
   * already written refer to, so letting it change would silently orphan all three.
   */
  async function handleSaveCustomRole(role: {
    id: string
    name: string
    summary: string
    prompt: string
    usesTools: boolean
    canWrite?: boolean
  }): Promise<void> {
    const id = role.id.trim().toLowerCase()
    if (!isValidRoleId(id)) {
      post({
        type: 'error',
        message:
          `"${id}" is not a usable role id. Use lowercase letters, digits and hyphens, starting ` +
          'with a letter, and not the name of a built-in role.',
      })
      return
    }
    if (role.name.trim().length === 0) {
      post({ type: 'error', message: 'A role needs a name.' })
      return
    }

    await saveAgents((current) => {
      const definitions = [...(current.definitions ?? [])]
      const at = definitions.findIndex((candidate) => candidate.id === id)
      const next = {
        id,
        name: role.name.trim(),
        summary: role.summary.trim(),
        prompt: role.prompt.trim(),
        usesTools: role.usesTools,
        canWrite: role.canWrite === true,
      }
      if (at === -1) {
        if (definitions.length >= CUSTOM_ROLE_LIMIT) {
          throw new Error(
            `That would be ${String(definitions.length + 1)} custom roles. The limit is ` +
              `${String(CUSTOM_ROLE_LIMIT)}: the expert allocates from this list, and its judgement ` +
              'is what a longer one costs.',
          )
        }
        definitions.push(next)
      } else definitions[at] = next
      return { ...current, definitions }
    })
  }

  /** Removes a custom role, and the assignment that pointed at it. */
  async function handleDeleteCustomRole(id: string): Promise<void> {
    await saveAgents((current) => {
      const roles = { ...(current.roles ?? {}) }
      /*
       * The assignment goes with the definition.
       *
       * Left behind it would be a key naming a role that no longer exists — invisible in the tab,
       * still in the file, and resolving to the "no longer defined" placeholder if anything ever
       * read it. `handleSetAgentRole` refuses to *write* such a key for the same reason.
       */
      delete roles[id]
      return {
        ...current,
        roles,
        definitions: (current.definitions ?? []).filter((candidate) => candidate.id !== id),
      }
    })
  }

  async function saveAgents(
    change: (
      current: NonNullable<LightCodeConfig['agents']>,
    ) => NonNullable<LightCodeConfig['agents']>,
  ): Promise<void> {
    try {
      const { config } = await configManager.load()
      await configManager.save('user', { agents: change(config.agents ?? {}) })
      await loadSettings()
      await postAgents()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function postExpertInner(redetect: boolean): Promise<void> {
    // Read here rather than at construction: the panel opening is the first moment anything
    // needs it, and nothing should touch the disk just because a window opened.
    const { config } = await configManager.load()

    // Read here rather than at construction: the panel opening is the first moment anything
    // needs it, and nothing should touch the disk just because a window opened.
    await loadExpertEvents()
    const configured = config.expert?.path ?? 'claude'
    /*
     * Re-probing spawns a process. After an assessment we have just used the CLI successfully,
     * so doing it again tells us nothing and does it at the moment the machine is busiest —
     * which is when the probe is most likely to time out and report the CLI as missing.
     */
    const detected =
      !redetect && expertCli !== undefined && expertCliPath === configured
        ? expertCli
        : await detectClaudeCli(configured)
    // Cache the probe so the next turn does not re-spawn it.
    expertCli = detected
    expertCliPath = configured
    // The Agents tab is told too, since this path can be the one that first learns the answer.
    void postAgents()

    post({
      // Everything from settings comes from one place, so the two paths cannot drift again.
      ...expertMessageFrom(config.expert),
      available: detected.available,
      path: configured,
      ...(detected.version !== undefined ? { version: detected.version } : {}),
      ...(detected.reason !== undefined ? { reason: detected.reason } : {}),
      ...(assessmentStep === undefined ? {} : { assessing: true, assessmentStep }),
    })
  }

  /**
   * Asks the junior a handful of probes, then has the expert grade the answers.
   *
   * **Evidence, not recall.** Asking the expert what it thinks of a model *name* would produce
   * an authoritative-sounding answer from training data that may predate the release or
   * describe a different quantisation — and would say nothing about this deployment, where a
   * gateway's own prompt and context limit change the behaviour anyway. Grading real answers
   * makes the judgement falsifiable, and the answers are kept so the user can judge it too.
   *
   * Costs one expert consultation plus a few cheap junior calls, which is why it is a button
   * rather than something that happens on its own.
   */
  /**
   * Measures what a consultation costs here, by having two.
   *
   * There is no way to learn the price of a consultation without one, and one sample cannot show
   * the thing that matters — the *ratio* between a cold session and a resumed one, which is what
   * every rule about using the expert cheaply depends on. So it is two calls, and the button says
   * so before it spends anything.
   *
   * Deliberately not part of detection. Detection runs whenever the panel opens; this bills you.
   */
  /**
   * Refreshes the expert's cache before the hour is up, so a break does not cost a cold start.
   *
   * ## Why fifty minutes
   *
   * The cache is one hour (`ephemeral_1h_input_tokens`) and that TTL is Anthropic's, not ours —
   * one hour is already the longer of the two they offer. Fifty leaves room for a slow call
   * without leaving so much that the pings pile up.
   *
   * ## What it will not do
   *
   * It never starts a session, only refreshes one that a real consultation created — a task where
   * the expert was never used should cost nothing at all. It stops the moment the budget is spent,
   * because pinging past a limit the user set to protect themselves is precisely the behaviour
   * that makes a background timer untrustworthy. And its cost is recorded, so nothing is spent
   * that the meter does not show.
   */
  const KEEP_ALIVE_MS = 50 * 60 * 1000
  let keepAliveTimer: ReturnType<typeof setInterval> | undefined

  function stopKeepAlive(): void {
    if (keepAliveTimer === undefined) return
    clearInterval(keepAliveTimer)
    keepAliveTimer = undefined
  }

  function ensureKeepAlive(): void {
    if (keepAliveTimer !== undefined) return
    keepAliveTimer = setInterval(() => {
      void runKeepAlive()
    }, KEEP_ALIVE_MS)
    // Never hold the process open for this. A server waiting to shut down should not be kept
    // alive by a timer whose whole purpose is saving money.
    keepAliveTimer.unref?.()
  }

  async function runKeepAlive(): Promise<void> {
    const session = expertSessionId
    // No session means no cache to keep warm, and starting one would be spending for nothing.
    if (session === undefined) {
      stopKeepAlive()
      stopWatchingSkills()
      return
    }
    try {
      const { config } = await configManager.load()
      if (config.expert?.keepAlive !== true) {
        stopKeepAlive()
        return
      }
      const verdict = checkExpertBudget(expertSpend, effectiveExpertLimits())
      if (!verdict.allowed) {
        logger.info('expert keep-alive stopped: the budget for this task is spent')
        stopKeepAlive()
        return
      }
      const cli = await resolveExpert(config)
      if (cli === undefined) {
        stopKeepAlive()
        return
      }

      const answer = await consultExpert(
        cli,
        {
          question: PRICING_PROBE,
          cwd: workspaceRoot ?? process.cwd(),
          ...(config.expert?.model !== undefined ? { model: config.expert.model } : {}),
          resumeSessionId: session,
        },
        logger,
      )
      /*
       * Counted as a ping, not a consultation. The money goes into the total because money spent
       * is money spent; the count stays separate because a long task must not spend its
       * consultation allowance on automated pings and then refuse the expert when the work needs
       * it.
       */
      expertSpend.keepAlives += 1
      if (answer.costUsd !== undefined) expertSpend.usd += answer.costUsd
      // Overhead: real money, but not the expert answering anything. Kept out of the
      // consultation count so that count still means "times the expert was asked something".
      appendExpertEvent({
        at: Date.now(),
        kind: 'consultation',
        ...(answer.costUsd !== undefined ? { usd: answer.costUsd } : {}),
        resumed: true,
        overhead: true,
      })
      if (answer.sessionId !== undefined) expertSessionId = answer.sessionId
      postExpertSpend()
      logger.info('expert keep-alive refreshed the session cache')
    } catch (error) {
      // A failed ping is not worth interrupting anyone over — the only consequence is paying a
      // cold start later, which is what would have happened anyway.
      logger.warn(`expert keep-alive failed: ${String(error)}`)
    }
  }

  async function handleMeasureExpertCost(): Promise<void> {
    /*
     * Already running. Said rather than ignored: two consultations take a while, and a button
     * that silently does nothing on the second click is indistinguishable from one that is broken
     * — which is exactly how this was reported.
     */
    if (measuringStep !== undefined) {
      post({ type: 'error', message: `Already measuring — ${measuringStep}` })
      return
    }

    /*
     * The panel is told *before* anything is awaited.
     *
     * This used to load config and probe for the CLI first, and probing spawns a process — on
     * Windows through a .cmd shim, which antivirus can make slow. For those seconds the button
     * looked untouched, so a click that was working was indistinguishable from one that had done
     * nothing at all. Whatever else this handler does, the first thing it does is say it started.
     */
    measuringStep = 'Starting…'
    logger.info('measuring what an expert consultation costs')
    await postExpert({ redetect: false })

    try {
      const { config } = await configManager.load()
      const cli = await resolveExpert(config)
      if (cli === undefined) {
        post({
          type: 'error',
          message:
            'The Claude CLI could not be found, so there is nothing to measure. Check the path in this tab.',
        })
        return
      }

      /*
       * A session of its own, discarded afterwards. Measuring inside the task's session would
       * make the first real consultation of that task look cheap, because this one would have
       * paid to establish it — and would leave "reply OK" in the expert's context for the rest
       * of the task.
       */
      let sessionId: string | undefined
      let resumeWorked = false
      const samples: (number | undefined)[] = []

      for (const [index, label] of [
        'first consultation',
        'follow-up in the same session',
      ].entries()) {
        measuringStep = `Measuring the ${label} (${String(index + 1)}/2)…`
        await postExpert({ redetect: false })

        const answer = await consultExpert(
          cli,
          {
            question: PRICING_PROBE,
            cwd: workspaceRoot ?? process.cwd(),
            ...(config.expert?.model !== undefined ? { model: config.expert.model } : {}),
            // Cold on the first pass, resumed on the second. That pair is the measurement.
            ...(sessionId !== undefined ? { resumeSessionId: sessionId } : {}),
          },
          logger,
        )
        samples.push(answer.costUsd)
        /*
         * Whether the *second* pass had a session to resume. Without recording this, a CLI that
         * returns no session id produces two cold starts labelled cold and resumed, and the ratio
         * read off them is meaningless in a way nothing on screen would reveal.
         */
        if (index === 0) resumeWorked = answer.sessionId !== undefined
        sessionId = answer.sessionId ?? sessionId
      }

      const [cold, resumed] = samples
      const reportsCost = cold !== undefined || resumed !== undefined

      /*
       * The measurement's own two consultations cost real money, so they go in the log.
       *
       * Marked `overhead`, so they show up in what was spent without pretending the expert was
       * asked two questions. Omitting them entirely was the first version, and it made the
       * panel's "spent" figure quietly wrong the moment anyone pressed the button.
       */
      samples.forEach((usd, index) => {
        appendExpertEvent({
          at: Date.now(),
          kind: 'consultation',
          ...(usd !== undefined ? { usd } : {}),
          resumed: index > 0,
          overhead: true,
        })
      })
      const pricing = {
        measuredAt: Date.now(),
        reportsCost,
        resumeWorked,
        ...(cold !== undefined ? { coldUsd: cold } : {}),
        ...(resumed !== undefined ? { resumedUsd: resumed } : {}),
      }

      const { config: current } = await configManager.load()
      await configManager.save('user', {
        ...current,
        expert: { ...current.expert, pricing, reportsCost },
      })
      logger.info(
        reportsCost
          ? `expert pricing measured: cold ${String(cold)} / resumed ${String(resumed)}`
          : 'expert pricing measured: this plan reports no cost per consultation',
      )
    } catch (error) {
      post({ type: 'error', message: `Could not measure the expert's cost: ${String(error)}` })
    } finally {
      measuringStep = undefined
      await postExpert({ redetect: false })
    }
  }

  /**
   * Who grades the probe answers, for the tab to name before anything is spent.
   *
   * The Claude CLI when the expert seat is Claude, and otherwise whatever profile sits in that
   * seat. It used to be the CLI or nothing, which made the whole assessment unreachable for
   * anybody whose expert is a model on their gateway - the deployment this product is for.
   */
  function describeAssessor(): { label: string; available: boolean } {
    const expert = cachedTeam.find((agent) => agent.role === 'expert')
    if (expert === undefined) {
      return { label: 'Nobody is in the expert seat', available: false }
    }
    return { label: expert.label, available: expert.available }
  }

  /**
   * Puts one question to whoever is in the expert seat, with no tools and no workspace.
   *
   * Deliberately not the specialist consultation path: that one carries read tools, a budget
   * check and an approval gate, all of which are about a specialist working *on the task*. This
   * is a single graded question about text already gathered, and giving it tools would let it
   * grade the harness rather than the answers.
   */
  async function askExpertSeat(
    question: string,
    config: LightCodeConfig,
    expert: ResolvedAgent,
  ): Promise<{ text: string; costUsd?: number }> {
    if (expert.kind === 'cli') {
      const cli = await detectCli(config.expert?.path ?? 'claude')
      if (!cli.available) throw new Error('The Claude CLI is not available.')
      const graded = await consultExpert(cli, {
        question,
        cwd: workspaceRoot ?? process.cwd(),
        ...(config.expert?.model !== undefined ? { model: config.expert.model } : {}),
      })
      // Counted like any other consultation: it spent the user's money, and a total that
      // quietly omitted it would understate the spend.
      recordConsultation({
        isError: graded.isError,
        ...(graded.costUsd !== undefined ? { costUsd: graded.costUsd } : {}),
      })
      if (graded.isError) throw new Error(graded.text)
      return {
        text: graded.text,
        ...(graded.costUsd !== undefined ? { costUsd: graded.costUsd } : {}),
      }
    }

    const profile = config.profiles?.find((candidate) => candidate.id === expert.profileId)
    if (profile === undefined) {
      throw new Error(`No profile "${expert.profileId ?? ''}" exists any more.`)
    }
    // The seat's thinking level over the profile's, on a copy - see the consultation path for
    // why a mutation here would leak the Agents tab's setting into the chat model.
    const seatProfile =
      expert.thinking === undefined
        ? profile
        : {
            ...profile,
            thinking: {
              ...(profile.thinking ?? { level: expert.thinking }),
              level: expert.thinking,
            },
          }
    const provider = createChatProvider(
      seatProfile,
      httpClient,
      authStrategyFor(config, profile),
      logger,
      services.languageModels,
    )
    let text = ''
    for await (const chunk of provider.streamChat([
      { role: 'system', content: expert.prompt },
      { role: 'user', content: question },
    ])) {
      if (chunk.type === 'text') text += chunk.text
      if (chunk.type === 'error') throw new Error(chunk.error)
    }
    if (text.trim().length === 0) throw new Error('The expert replied with nothing.')
    return { text }
  }

  async function handleAssessJunior(profileId?: string): Promise<void> {
    if (assessmentStep !== undefined) return
    try {
      const { config } = await configManager.load()

      /*
       * Graded by whoever is in the expert seat, which may be a profile.
       *
       * Resolved from freshly loaded config rather than from `cachedTeam`, because the user has
       * very often just assigned somebody to that seat in the tab next door.
       */
      const cli = await detectCli(config.expert?.path ?? 'claude').catch(() => undefined)
      const team = resolveTeam({
        config: config.agents,
        profiles: (config.profiles ?? []).map((entry) => ({ id: entry.id, label: entry.label })),
        cliAvailable: cli?.available === true,
      })
      const expert = team.find((agent) => agent.role === 'expert' && agent.available)
      if (expert === undefined) {
        post({
          type: 'error',
          message:
            'Nothing is in the expert seat. Assign one in the Agents tab - the assessment is ' +
            'its judgement, not ours.',
        })
        return
      }

      /*
       * The model being assessed, which is not necessarily the one in the chat.
       *
       * Naming it is what makes comparing four models on a gateway possible at all: before this
       * the only assessable model was whichever profile happened to be active, so finding out
       * which should review and which should write meant switching the active profile four
       * times and losing each verdict as the next was made.
       */
      const chosen =
        profileId === undefined
          ? undefined
          : config.profiles?.find((candidate) => candidate.id === profileId)
      if (profileId !== undefined && chosen === undefined) {
        post({ type: 'error', message: 'That profile no longer exists.' })
        return
      }
      const profile = chosen ?? resolveActiveProfile(config)

      const provider = createChatProvider(
        profile,
        httpClient,
        authStrategyFor(config, profile),
        logger,
        services.languageModels,
      )

      const results: ProbeResult[] = []
      for (const [index, probe] of ASSESSMENT_PROBES.entries()) {
        assessmentStep = `Asking ${profile.label ?? profile.model}: ${probe.measures} (${String(index + 1)}/${String(ASSESSMENT_PROBES.length)})`
        await postExpert({ redetect: false })

        let answer = ''
        try {
          /*
           * No tools and no system prompt beyond the probe. The point is to measure the model,
           * not the scaffolding around it - and a probe that could call `read_file` would
           * measure whether the harness works.
           */
          for await (const chunk of provider.streamChat([
            { role: 'user', content: probe.prompt },
          ])) {
            if (chunk.type === 'text') answer += chunk.text
            // A provider that streams an error rather than throwing is still a failed probe.
            if (chunk.type === 'error') throw new Error(chunk.error)
          }
          results.push({ id: probe.id, measures: probe.measures, prompt: probe.prompt, answer })
        } catch (error) {
          // A probe that fails is itself a finding - a model that times out on five short
          // questions is one the expert should know about.
          results.push({
            id: probe.id,
            measures: probe.measures,
            prompt: probe.prompt,
            answer,
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }

      assessmentStep = `Asking ${expert.label} to grade the answers`
      await postExpert({ redetect: false })

      const graded = await askExpertSeat(
        buildAssessmentQuestion(profile.model, results),
        config,
        expert,
      )

      const assessment: JuniorAssessment = {
        model: profile.model,
        profileLabel: profile.label ?? profile.model,
        assessedAt: Date.now(),
        verdict: graded.text.trim(),
        probes: results,
        ...(graded.costUsd !== undefined ? { costUsd: graded.costUsd } : {}),
      }

      const latest = (await configManager.load()).config
      await configManager.save('user', {
        expert: {
          ...latest.expert,
          assessments: recordAssessment(allAssessments(latest.expert ?? {}), assessment),
        },
      })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      assessmentStep = undefined
      await postExpert({ redetect: false })
    }
  }

  /** Forgets one assessment, or every one when no subject is named. */
  async function handleClearAssessment(model?: string, profileLabel?: string): Promise<void> {
    const { config } = await configManager.load()
    const expert = { ...config.expert }
    if (model === undefined || profileLabel === undefined) {
      delete expert.assessment
      delete expert.assessments
    } else {
      // Through `allAssessments` so forgetting one held in the older single field actually
      // forgets it, rather than filtering a list that never contained it.
      expert.assessments = forgetAssessment(allAssessments(expert), model, profileLabel)
      delete expert.assessment
    }
    await configManager.save('user', { expert })
    await postExpert()
  }

  async function handleSetExpert(
    enabled: boolean,
    cliPath?: string,
    model?: string,
    limits?: { maxSpendUsd?: number; maxConsultations?: number; profileId?: string },
  ): Promise<void> {
    try {
      const { config } = await configManager.load()
      await configManager.save('user', {
        expert: {
          ...config.expert,
          enabled,
          ...(cliPath !== undefined && cliPath.length > 0 ? { path: cliPath } : {}),
          ...(model !== undefined && model.length > 0 ? { model } : { model: undefined }),
          ...(limits?.maxSpendUsd !== undefined ? { maxSpendUsd: limits.maxSpendUsd } : {}),
          ...(limits?.maxConsultations !== undefined
            ? { maxConsultations: limits.maxConsultations }
            : {}),
          /*
           * Cleared means cleared. With the spread of `config.expert` above, omitting an empty
           * value would keep the old one, so choosing "none" in the picker would appear to do
           * nothing — the same three-way distinction the Python block had to learn.
           */
          ...(limits?.profileId !== undefined
            ? limits.profileId.length > 0
              ? { profileId: limits.profileId }
              : { profileId: undefined }
            : {}),
        },
      })
      // Reloaded so the cap applies to the next consultation rather than to the next task.
      await loadSettings()
      postExpertSpend()
      // Force re-detection: the path may have changed, and a stale probe would report the
      // old binary as still present.
      expertCli = undefined
      expertCliPath = undefined
      await postExpert()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Builds a connection for *any* vector store, resolving credentials from secure storage and
   * the CA from disk at call time rather than caching either.
   *
   * **Backend-neutral, and named so since Qdrant and Chroma arrived.** It was
   * `openSearchConnectionFor`, which was accurate when there was one backend and became a lie
   * the moment there were three — the sort of name that has someone add a second, subtly
   * different connection builder rather than reuse this one. `OpenSearchConnection` is itself
   * an alias of `VectorStoreConnection` for the same reason.
   *
   * Every backend therefore inherits the global TLS block: a corporate root set once in
   * Settings → Network covers the gateway, the token endpoint, the embedder and the vector
   * store alike, and a per-connection CA adds to it rather than replacing it (§19).
   */
  async function vectorStoreConnectionFor(
    store: VectorStoreConfig,
    id: string,
  ): Promise<OpenSearchConnection> {
    const connection: OpenSearchConnection = { url: store.url, label: store.label }

    const username =
      store.usernameRef !== undefined ? await secrets.get(searchUserRefFor(id)) : undefined
    const password =
      store.passwordRef !== undefined ? await secrets.get(searchPasswordRefFor(id)) : undefined
    if (username !== undefined) connection.username = username
    if (password !== undefined) connection.password = password

    // Same resolver the gateway uses, so a corporate root set once in Settings → Network
    // covers the cluster too, and a per-cluster CA adds to it rather than replacing it.
    const { config } = await configManager.load()
    const perStore = vectorStoreTls(store)
    const passphraseRef = perStore?.passphraseRef ?? config.tls?.passphraseRef
    const tls = await resolveConnectionTls({
      ...(config.tls !== undefined ? { global: config.tls } : {}),
      ...(perStore !== undefined ? { connection: perStore } : {}),
      ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
      ...(passphraseRef !== undefined ? { passphrase: await secrets.get(passphraseRef) } : {}),
      onPaths: (paths) => {
        void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch(
          (error: unknown) => {
            logger.warn('could not add cert path to the deny list', String(error))
          },
        )
      },
    })
    if (tls !== undefined) connection.tls = tls as NonNullable<OpenSearchConnection['tls']>
    return connection
  }

  async function openSearchClientFor(
    store: VectorStoreConfig,
    id: string,
  ): Promise<OpenSearchClient> {
    return new OpenSearchClient(httpClient, await vectorStoreConnectionFor(store, id))
  }

  /** The read half of whichever backend the active store names. Never a writer. */
  async function vectorSearcherFor(store: VectorStoreConfig, id: string): Promise<VectorSearcher> {
    return createVectorSearcher(httpClient, store, await vectorStoreConnectionFor(store, id))
  }

  /**
   * The active connection for this session, or undefined when search is off.
   *
   * Search tools exist only when a connection is selected — §12 requires the tool set to be
   * stable within a session, so selection is the boundary at which it may change.
   */
  /**
   * @param storeId Which connection to use. Defaults to the active one; mail passes its own, so
   *   a team's code can go to a shared cluster while mail stays in a local Qdrant.
   */
  async function resolveSearch(
    config: LightCodeConfig,
    storeId?: string,
  ): Promise<
    | {
        /** Backend-neutral, for `search_codebase`. */
        searcher: VectorSearcher
        /**
         * Present only for an OpenSearch cluster, and that is the seam working as intended:
         * `search_docs` queries the organisation's *existing* indexes with raw DSL, which
         * Qdrant and Chroma have no counterpart for. When a future backend is active this is
         * undefined and the tool is simply not offered, rather than offered and broken.
         */
        opensearch?: OpenSearchClient
        store: VectorStoreConfig
        id: string
      }
    | undefined
  > {
    const id = storeId ?? config.activeVectorStoreId
    if (id === undefined) return undefined
    const store = config.vectorStores?.[id]
    if (store === undefined) return undefined
    try {
      return {
        searcher: await vectorSearcherFor(store, id),
        ...(store.kind === 'opensearch'
          ? { opensearch: await openSearchClientFor(store, id) }
          : {}),
        store,
        id,
      }
    } catch (error) {
      logger.warn('could not build the search client', String(error))
      return undefined
    }
  }

  /**
   * Front of every derived index name, overridable so a shared cluster can distinguish teams.
   * Changing it points at *new* collections — the old ones keep their data until deleted.
   */
  // Re-exported from `rag/indexNaming.ts`, which owns the derived name this prefixes.
  const DEFAULT_INDEX_PREFIX = DERIVED_INDEX_PREFIX

  /** The index Light Code writes this workspace into. User-set or derived; never model-supplied. */
  /**
   * Who this machine's indexed chunks are attributed to.
   *
   * Config first, then the operating system's user name. Resolved here rather than in core
   * because "who the user is" is a host concern (section 4) — and overridable because an OS
   * login is frequently not what a team calls each other.
   *
   * Undefined only if both are unavailable, in which case chunks are written unattributed and
   * read back as *unknown* rather than as anyone's.
   */
  function indexOwner(config?: LightCodeConfig): string | undefined {
    const configured = config?.identity?.owner?.trim()
    if (configured !== undefined && configured.length > 0) return configured
    try {
      const name = os.userInfo().username.trim()
      return name.length > 0 ? name : undefined
    } catch {
      // Some containers have no passwd entry for the running uid.
      return undefined
    }
  }

  /** The project's folder name, which is what distinguishes two checkouts in a hit list. */
  /**
   * The names that mean "this project" to a scoped search: the configured name and the folder's,
   * since skills labelled with the folder name before a name was set are still this project's.
   */
  function defaultSearchScope(): DefaultSearchScope {
    return { mode: cachedSearchScope, author: cachedAttribution.author }
  }

  function currentProjectNames(): string[] {
    const names = [cachedAttribution.project, workspaceRoot !== undefined ? path.basename(workspaceRoot) : undefined]
    return names.filter((name): name is string => name !== undefined && name.length > 0)
  }

  /** The project a chunk or skill is attributed to. `config/project.ts` owns the answer. */
  function indexProject(config?: LightCodeConfig): string | undefined {
    return projectName(config, workspaceRoot)
  }

  /**
   * Joins an already-indexed workspace to the team alias, without re-embedding anything.
   *
   * The case this exists for: someone has been using Light Code with OpenSearch since before
   * aliases and attribution existed. Their index is complete and correct; it is simply not
   * pointed at by the shared name, and its chunks carry no owner. Re-indexing to fix a label
   * would mean paying the embedding cost for the whole repository again.
   *
   * So both are done in place — the alias is added, and documents *missing* an owner are
   * stamped with one. Never documents that already have a different owner, which is what makes
   * this safe to run against an index several people write to.
   */
  async function handleAttachTeamAlias(): Promise<void> {
    const config = await loadSettings()
    const aliases = codebaseAliases(config)
    if (aliases.length === 0) {
      post({
        type: 'teamAliasAttached',
        error: 'Set a team index alias in Settings → Search first — there is nothing to attach to.',
      })
      return
    }

    const index = codebaseIndexName(config)
    const search = await resolveSearch(config)
    if (index === undefined || search === undefined) {
      post({
        type: 'teamAliasAttached',
        error: 'Attaching an alias needs a search connection and an index name.',
      })
      return
    }

    try {
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      if (writer.ensureAlias === undefined) {
        post({
          type: 'teamAliasAttached',
          error:
            `${search.store.label} has no concept of an alias — only OpenSearch does. ` +
            'Team-wide search is unavailable on this backend.',
        })
        return
      }

      // Every configured name, so an index built before a second circle existed picks that one
      // up too. Idempotent, so the ones already attached cost a call and change nothing.
      for (const alias of aliases) await writer.ensureAlias(index, alias)

      // Attribution is a separate, optional step: without it a team search can find these
      // chunks but cannot say whose they are, which is most of the point.
      let attributed = 0
      const owner = indexOwner(config)
      if (owner !== undefined && writer.attributeUnowned !== undefined) {
        const project = indexProject(config)
        attributed = await writer.attributeUnowned(index, {
          owner,
          ...(project !== undefined ? { project } : {}),
        })
      }

      post({ type: 'teamAliasAttached', alias: aliases.join(', '), index, attributed })
    } catch (error) {
      post({
        type: 'teamAliasAttached',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Which collection indexed mail goes to, and which connection reaches it.
   *
   * Deliberately routed through `retrieval.stores.mail` rather than the active store: the case
   * this was built for is a team indexing code into a shared cluster while keeping their own
   * mail in a local Qdrant, and those cannot be one setting. Falls back to the active store when
   * nothing is named, so a simple install needs no extra configuration.
   */
  function mailCollectionName(config?: LightCodeConfig): string | undefined {
    const base = codebaseIndexName(config)
    return base === undefined ? undefined : `${base}-mail`
  }

  /** The connection mail is indexed into, which may differ from the codebase one. */
  async function resolveMailSearch(config: LightCodeConfig) {
    const wanted = storeIdFor('mail', config)
    return resolveSearch(config, wanted)
  }

  /**
   * Collects new mail once.
   *
   * Guarded by `mailBusy` rather than queued: two passes over one mailbox would fetch the same
   * messages twice and race on the same file, and the timer firing while a manual sync is still
   * running is the ordinary way that happens.
   */
  async function runMailSync(reason: string): Promise<void> {
    if (mailBusy) return
    const config = await loadSettings()
    if (config.mail?.enabled !== true || cachedOffice.outlook !== true || !officeAvailable()) return
    const chosen = config.mail.folders ?? []
    if (chosen.length === 0) return
    /*
     * Subfolders are expanded here, at sync time, rather than when they were ticked. A subfolder
     * created since then is picked up automatically, which is what "include subfolders" has to
     * mean if it is to keep being true.
     */
    const folders =
      config.mail.includeSubfolders === false ? chosen : await expandSubfolders(chosen)

    mailBusy = true
    const signal = beginIndexing('mail')
    reportIndexing('mail', 'Asking Outlook for new messages', {
      detail: `${String(folders.length)} folder(s)`,
    })
    // What Outlook could not open. The harvest is the only place that knows.
    const skipped = new Set<string>()
    try {
      const embedder = await resolveEmbedder(config)
      const search = await resolveMailSearch(config)
      const collection = mailCollectionName(config)

      const result = await syncMail({
        signal,
        onProgress: (done: number, total: number, phase: string) =>
          reportIndexing('mail', phase, { done, total }),
        store: mailStore,
        folders,
        /*
         * History is collected only as far back as retention keeps it.
         *
         * Without this the backfill walked to the beginning of the mailbox, embedding years of
         * mail that the next prune would delete - and then re-embedding it, because pruning moves
         * the oldest mark forward and the backfill resumes from there. A permanent loop paying to
         * embed the same messages.
         */
        retentionMonths: config.mail?.retentionMonths ?? 6,
        ...(config.mail.previewChars !== undefined
          ? { previewChars: config.mail.previewChars }
          : {}),
        harvest: async (requests, limits) => {
          const answer = await office().request<{
            messages: HarvestedMessage[]
            truncated: boolean
            skipped?: string[]
          }>({
            op: 'outlook.harvest',
            folders: requests,
            limit: limits.limit,
            previewChars: limits.previewChars,
          })
          for (const path of answer.skipped ?? []) skipped.add(path)
          return { messages: answer.messages, truncated: answer.truncated }
        },
        ...(embedder !== undefined && search !== undefined && collection !== undefined
          ? {
              semantic: {
                embedder,
                writer: createVectorIndexWriter(
                  httpClient,
                  search.store,
                  await vectorStoreConnectionFor(search.store, search.id),
                ),
                collection,
              },
            }
          : {}),
      })

      /*
       * Pruned on the sync, not only when somebody presses the button.
       *
       * Retention was a setting nobody applied: `pruneMail` ran from the button alone, so an
       * index left to itself grew for ever while the panel displayed a limit it was not keeping.
       * This does no work when there is nothing past the horizon - it rewrites the file only if
       * something is actually removed - so the ordinary case costs one comparison.
       */
      await pruneIfDue(config)

      mailLastResult =
        result.added === 0
          ? `No new mail (${reason}).`
          : `Indexed ${String(result.added)} new message(s)${result.more ? ' \u2014 more remain, syncing again shortly' : ''}.`
      /*
       * Folders Outlook could not open, named rather than swallowed.
       *
       * They were skipped in silence so that one renamed folder could not stop every other
       * folder indexing - right in itself, but it meant a folder that never resolved simply
       * never appeared, with nothing anywhere saying so. That is how a whole subtree went
       * missing and was found by somebody noticing rather than by being told.
       */
      if (skipped.size > 0) {
        mailLastResult += ` ${String(skipped.size)} folder(s) could not be opened and were not indexed: ${[...skipped].join(', ')}.`
        logger.warn(`mail sync skipped folders: ${[...skipped].join(', ')}`)
      }
      reportIndexing('mail', 'Finished', { detail: mailLastResult, running: false })
      logger.info(`mail sync: ${mailLastResult}`)
      /*
       * A truncated pass means the mailbox had more than one batch. Rather than loop here —
       * which would hold the mailbox for as long as it took — the next tick picks it up, so a
       * first run over years of mail makes steady progress without blocking anything.
       */
      await postMailStatus()
    } catch (error) {
      const stopped = signal.aborted
      mailLastResult = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      if (!stopped) logger.warn(`mail sync failed: ${mailLastResult}`)
      reportIndexing('mail', stopped ? 'Stopped' : 'Failed', {
        detail: mailLastResult,
        running: false,
      })
      await postMailStatus()
    } finally {
      mailBusy = false
      endIndexing('mail')
    }
  }

  /** Starts, restarts or stops the timer to match the current configuration. */

  // ================================================================= custom datasets
  /*
   * A corpus the user collects with their own Python tool, kept current on a timer.
   *
   * One timer per dataset rather than one for all of them: they have different cadences — a
   * ticket queue every fifteen minutes, a wiki once a day — and a shared timer would run the
   * slow one at the fast one's rate or the reverse. Each is `unref`'d so a pending tick never
   * holds the Node host open.
   */
  const datasetTimers = new Map<string, ReturnType<typeof setInterval>>()
  const datasetBusy = new Set<string>()
  /*
   * The last outcome per dataset, and whether it was a failure.
   *
   * Kept apart from the text rather than inferred from it: "nothing new" and "the source is
   * unreachable" are both a sentence, and shown alike the broken one reads as the working one.
   * That is how a dataset stops updating without anybody noticing for a fortnight.
   */
  const datasetResults = new Map<string, { detail: string; failed: boolean; at: number }>()

  function datasetStoreFor(id: string): DatasetStore {
    return new DatasetStore(storageDir, id)
  }

  /** The collection datasets share. One per workspace, like the others, prefixed per record. */
  function datasetCollectionName(config?: LightCodeConfig): string | undefined {
    const base = codebaseIndexName(config)
    return base === undefined ? undefined : `${base}-data`
  }

  async function resolveDatasetSearch(config: LightCodeConfig, dataset?: DatasetConfig) {
    const wanted = dataset?.storeId ?? storeIdFor('data', config)
    return resolveSearch(config, wanted)
  }

  async function datasetSemantic(config: LightCodeConfig, dataset: DatasetConfig) {
    const collection = datasetCollectionName(config)
    const search = await resolveDatasetSearch(config, dataset)
    const embedder = await resolveEmbedder(config)
    if (collection === undefined || search === undefined || embedder === undefined) return undefined
    return {
      embedder,
      collection,
      writer: createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      ),
      searcher: search.searcher,
    }
  }

  /**
   * Runs one dataset's collector and folds the result in.
   *
   * Guarded per dataset rather than globally: two datasets are independent corpora in independent
   * files, so one taking ten minutes must not stop the other from running at all. The guard stops
   * the *same* dataset overlapping itself, which is what a timer firing during a manual run does.
   */
  async function runDatasetSync(id: string, reason: string): Promise<void> {
    if (datasetBusy.has(id)) return
    const config = await loadSettings()
    const dataset = (config.datasets ?? []).find((entry) => entry.id === id)
    if (dataset === undefined) return

    datasetBusy.add(id)
    const signal = beginIndexing(`dataset:${id}`)
    reportIndexing('dataset', `Syncing ${dataset.name}`, { detail: `via ${dataset.toolName}` })
    try {
      const semantic = await datasetSemantic(config, dataset)
      const result = await syncDataset({
        datasetId: id,
        store: datasetStoreFor(id),
        signal,
        onProgress: (done, total, phase) => reportIndexing('dataset', phase, { done, total }),
        ...(dataset.retentionDays !== undefined ? { retentionDays: dataset.retentionDays } : {}),
        ...(semantic !== undefined
          ? {
              semantic: {
                embedder: semantic.embedder,
                writer: semantic.writer,
                collection: semantic.collection,
              },
            }
          : {}),
        /*
         * The collector runs through the ordinary Python tool path, so it is the same code that
         * validated it, the same worker, the same timeout. A second execution path would be a
         * second thing to keep in step with tool approval.
         */
        collect: async (since) => {
          /*
           * Any registered tool, not only a Python one.
           *
           * An MCP server is frequently *already* the integration somebody has - a Jira server,
           * a database server - and requiring a Python wrapper around it would ask them to
           * rebuild a connector they have running. The bare name is tried first so a namespaced
           * MCP tool (`jira__search_issues`) works as written, and `py__` second so a Python
           * tool can be named without its prefix.
           */
          const registry = currentToolRegistry()
          const tool = registry.get(dataset.toolName) ?? registry.get(`py__${dataset.toolName}`)
          if (tool === undefined) {
            throw new Error(
              `The collector tool "${dataset.toolName}" is not registered. A Python tool may have ` +
                'been deleted or Python switched off; an MCP tool may be from a server that is ' +
                'disconnected or disabled. Settings → Tools lists everything callable.',
            )
          }
          const args = { ...(dataset.arguments ?? {}), ...(since === undefined ? {} : { since }) }
          const output = await tool.execute(args as never, { signal } as never)
          if (output.isError === true) throw new Error(String(output.content))
          /*
           * A tool result is text. Parsed here rather than asking the tool to return an object,
           * because every other tool in the product returns text and making this one different
           * would be a second contract for a worker that already has one.
           */
          try {
            return JSON.parse(
              typeof output.content === 'string' ? output.content : JSON.stringify(output.content),
            )
          } catch {
            throw new Error(
              'The collector tool did not return JSON. It must return a list of records — see ' +
                'the guidance in Settings \u2192 Custom data.',
            )
          }
        },
      })

      const detail =
        result.updated === 0
          ? `No changes (${reason}). ${String(result.total)} record(s) held.`
          : `${String(result.updated)} record(s) updated, ${String(result.embedded)} embedded` +
            `${result.removed > 0 ? `, ${String(result.removed)} removed by retention` : ''}. ` +
            `${String(result.total)} held.`
      datasetResults.set(id, { detail, failed: false, at: Date.now() })
      reportIndexing('dataset', 'Finished', { detail, running: false })
    } catch (error) {
      const stopped = signal.aborted
      /*
       * Reported three ways, because a scheduled sync fails when nobody is looking.
       *
       * The panel shows it in the error colour with the time, the output channel keeps it for
       * afterwards, and the progress bar says Failed rather than merely disappearing — which is
       * what a silent `running: false` looks like from across the room.
       */
      const detail = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      datasetResults.set(id, { detail, failed: !stopped, at: Date.now() })
      if (!stopped) logger.warn(`dataset "${dataset.name}" sync failed: ${detail}`)
      reportIndexing('dataset', stopped ? 'Stopped' : 'Failed', { detail, running: false })
    } finally {
      datasetBusy.delete(id)
      endIndexing(`dataset:${id}`)
      await postDatasetStatus()
    }
  }

  async function handleClearDataset(id: string, resync: boolean): Promise<void> {
    if (datasetBusy.has(id)) return
    const config = await loadSettings()
    const dataset = (config.datasets ?? []).find((entry) => entry.id === id)
    if (dataset === undefined) return

    datasetBusy.add(id)
    const signal = beginIndexing(`dataset:${id}`)
    reportIndexing('dataset', `Clearing ${dataset.name}`)
    try {
      const semantic = await datasetSemantic(config, dataset)
      const { removed } = await clearDataset({
        datasetId: id,
        store: datasetStoreFor(id),
        signal,
        onProgress: (done, total, phase) => reportIndexing('dataset', phase, { done, total }),
        ...(semantic !== undefined
          ? { semantic: { writer: semantic.writer, collection: semantic.collection } }
          : {}),
      })
      const detail = `Cleared ${String(removed)} record(s).`
      datasetResults.set(id, { detail, failed: false, at: Date.now() })
      reportIndexing('dataset', 'Finished', { detail, running: false })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      datasetResults.set(id, { detail, failed: true, at: Date.now() })
      logger.warn(`dataset clear failed: ${detail}`)
      reportIndexing('dataset', 'Failed', { detail, running: false })
    } finally {
      datasetBusy.delete(id)
      endIndexing(`dataset:${id}`)
      await postDatasetStatus()
    }
    // Released before the resync, which takes the guard itself.
    if (resync) await runDatasetSync(id, 'rebuild')
  }

  function reconcileDatasetTimers(config: LightCodeConfig): void {
    for (const timer of datasetTimers.values()) clearInterval(timer)
    datasetTimers.clear()

    for (const dataset of config.datasets ?? []) {
      // Zero minutes means "only when asked", which is a real choice for a slow or expensive
      // collector — not a misconfiguration to correct into a default.
      const minutes = dataset.syncMinutes ?? 0
      if (dataset.enabled === false || minutes <= 0) continue
      const timer = setInterval(
        () => void runDatasetSync(dataset.id, 'scheduled'),
        minutes * 60 * 1000,
      )
      timer.unref?.()
      datasetTimers.set(dataset.id, timer)
    }
  }

  async function postDatasetStatus(): Promise<void> {
    const config = (await configManager.load()).config
    const datasets = config.datasets ?? []
    const collection = datasetCollectionName(config)
    const embedder = await resolveEmbedder(config).catch(() => undefined)

    const entries = await Promise.all(
      datasets.map(async (dataset) => {
        const store = datasetStoreFor(dataset.id)
        const records = await store.load()
        const times = records
          .map((record) => record.timestamp)
          .filter((at): at is number => at !== undefined)
        const search = await resolveDatasetSearch(config, dataset).catch(() => undefined)
        return {
          ...dataset,
          records: records.length,
          sizeBytes: await store.sizeBytes(),
          ...(times.length > 0 ? { oldest: Math.min(...times), newest: Math.max(...times) } : {}),
          ...((await store.lastSyncedAt()) !== undefined
            ? { lastSyncedAt: (await store.lastSyncedAt()) as number }
            : {}),
          busy: datasetBusy.has(dataset.id),
          ...(datasetResults.get(dataset.id) !== undefined
            ? {
                lastResult: (datasetResults.get(dataset.id) as { detail: string }).detail,
                lastFailed: (datasetResults.get(dataset.id) as { failed: boolean }).failed,
                lastAttemptAt: (datasetResults.get(dataset.id) as { at: number }).at,
              }
            : {}),
          storeLabel: search?.store.label ?? 'none',
        }
      }),
    )

    post({
      type: 'datasetStatus',
      datasets: entries,
      // Said plainly, because a dataset with no embedder still syncs and still searches — on words
      // rather than meaning — and someone seeing results would otherwise assume it is semantic.
      semantic: collection !== undefined && embedder !== undefined,
      /*
       * Python tools and MCP tools, selected by what they *are* rather than by group.
       *
       * Filtering on `group` was wrong and showed only the built-ins: a Python tool is registered
       * as `command`, because it runs code, and an MCP tool as `mcp`. Those two groups also hold
       * `execute_command` and the tool-authoring tools, which are not data sources — so the test
       * is the `py__` prefix and the mcp group, not a permission category. Reported as the picker
       * listing only built-in tools.
       */
      stores: Object.entries(config.vectorStores ?? {}).map(([id, store]) => ({
        id,
        label: store.label,
      })),
      // Resolved here, where the fallback chain lives. See the note on the message.
      defaultStoreLabel:
        (await resolveDatasetSearch(config).catch(() => undefined))?.store.label ?? 'none',
      tools: currentToolRegistry()
        .list()
        .filter((tool) => tool.name.startsWith('py__') || tool.group === 'mcp')
        .map((tool) => ({
          name: tool.name,
          description: tool.description,
          // Grouped in the picker, because "which of these is mine?" is the first question with
          // forty MCP tools in the list.
          kind: tool.name.startsWith('py__') ? ('python' as const) : ('mcp' as const),
        })),
      guidance: COLLECTOR_TOOL_GUIDANCE,
    })
  }

  async function handleSaveDataset(dataset: DatasetConfig): Promise<void> {
    const { config } = await configManager.load()
    const existing = config.datasets ?? []
    const next = existing.some((entry) => entry.id === dataset.id)
      ? existing.map((entry) => (entry.id === dataset.id ? dataset : entry))
      : [...existing, dataset]
    await configManager.save('user', { datasets: next })
    reconcileDatasetTimers((await configManager.load()).config)
    await postDatasetStatus()
  }

  async function handleDeleteDataset(id: string): Promise<void> {
    const { config } = await configManager.load()
    /*
     * The vectors and the local file go too.
     *
     * Removing only the config entry would orphan every vector in the shared collection with
     * nothing left that knows their ids — they would keep being returned by searches of the other
     * datasets, attributed to a dataset that no longer exists.
     */
    await handleClearDataset(id, false)
    await configManager.save('user', {
      datasets: (config.datasets ?? []).filter((entry) => entry.id !== id),
    })
    datasetResults.delete(id)
    reconcileDatasetTimers((await configManager.load()).config)
    await postDatasetStatus()
  }

  function reconcileMailTimer(config: LightCodeConfig): void {
    if (mailTimer !== undefined) {
      clearInterval(mailTimer)
      mailTimer = undefined
    }
    if (config.mail?.enabled !== true || !officeAvailable() || config.office?.outlook !== true)
      return

    const minutes = config.mail.syncMinutes ?? 15
    mailTimer = setInterval(() => void runMailSync('scheduled'), minutes * 60 * 1000)
    // `unref` so a pending tick never keeps the process alive in the Node host.
    mailTimer.unref?.()
  }

  async function postMailStatus(): Promise<void> {
    const config = (await configManager.load()).config
    const records = await mailStore.load()
    const times = records.map((record) => record.receivedAt)
    const collection = mailCollectionName(config)
    const search = await resolveMailSearch(config).catch(() => undefined)
    const embedder = await resolveEmbedder(config).catch(() => undefined)

    post({
      type: 'mailStatus',
      enabled: config.mail?.enabled === true,
      available: officeAvailable() && config.office?.outlook === true,
      folders: config.mail?.folders ?? [],
      syncMinutes: config.mail?.syncMinutes ?? 15,
      retentionMonths: config.mail?.retentionMonths ?? 6,
      includeSubfolders: config.mail?.includeSubfolders !== false,
      indexed: records.length,
      ...(times.length > 0 ? { oldest: Math.min(...times), newest: Math.max(...times) } : {}),
      sizeBytes: await mailStore.sizeBytes(),
      semantic: collection !== undefined && search !== undefined && embedder !== undefined,
      ...(config.retrieval?.stores?.mail !== undefined
        ? { storeId: config.retrieval.stores.mail }
        : {}),
      /*
       * Every configured connection, so the tab can offer a choice rather than requiring the
       * config file to be edited by hand. The mail store was reachable only that way for one
       * release, which from the outside is the same as not existing.
       */
      stores: Object.entries(config.vectorStores ?? {}).map(([id, store]) => ({
        id,
        label: store.label,
      })),
      busy: mailBusy,
      ...(mailLastResult !== undefined ? { lastResult: mailLastResult } : {}),
    })
  }

  /** Drops indexed mail past the retention window, vectors first so nothing is orphaned. */
  /**
   * Checks a folder path against the live mailbox, for the settings box.
   *
   * Reads nothing but the folder tree, so it is safe to call on every click. The canonical path
   * is returned and stored in place of what was typed: a folder added as `inbox/alerts` is saved
   * as Outlook spells it, so anything that later compares two paths agrees with itself.
   */
  /** The mailbox folder tree, so folders can be ticked rather than typed. */
  /** Every folder at or beneath the chosen ones, as Outlook currently has them. */
  async function expandSubfolders(chosen: readonly string[]): Promise<string[]> {
    try {
      const result = await office().request<{ folders: { path: string }[] }>({
        op: 'outlook.folders',
        depth: 8,
      })
      const all = result.folders.map((entry) => entry.path)
      const wanted = new Set<string>(chosen)
      for (const path of all) {
        if (chosen.some((root) => path === root || path.startsWith(`${root}\\`))) wanted.add(path)
      }
      return [...wanted]
    } catch {
      // Listing failed; index exactly what was chosen rather than nothing.
      return [...chosen]
    }
  }

  /**
   * The mailbox folder tree, cached on disk.
   *
   * Walking a mailbox is a server round trip per folder on Exchange, and the tree changes rarely -
   * somebody adds a folder every few weeks. Rescanning on every visit spends that cost for an
   * answer that is almost always identical, so it is written to disk and served from there, with
   * Refresh for the times it has genuinely changed.
   *
   * The cache is served *first* even when a refresh follows, so the tab paints immediately and
   * updates underneath rather than showing an empty box while a mailbox is walked.
   */
  async function handleRequestOutlookFolders(depth?: number, force = false): Promise<void> {
    const cachePath = path.join(storageDir, 'outlook-folders.json')

    let served = false
    try {
      const cached = JSON.parse(await fs.readFile(cachePath, 'utf8')) as {
        scannedAt: number
        folders: { name: string; path: string; depth: number; unread?: number | null }[]
      }
      post({
        type: 'outlookFolders',
        folders: cached.folders,
        scannedAt: cached.scannedAt,
        cached: true,
      })
      served = true
      if (!force) return
    } catch {
      // No cache yet, or unreadable. Scan.
    }

    try {
      const result = await office().request<{
        folders: { name: string; path: string; depth: number; unread?: number | null }[]
      }>({ op: 'outlook.folders', depth: depth ?? 6 })
      const scannedAt = Date.now()
      post({ type: 'outlookFolders', folders: result.folders, scannedAt })
      try {
        await fs.mkdir(path.dirname(cachePath), { recursive: true })
        await fs.writeFile(
          cachePath,
          JSON.stringify({ scannedAt, folders: result.folders }),
          'utf8',
        )
      } catch {
        // A cache that will not write costs a rescan next time, never the answer.
      }
    } catch (error) {
      // Only if nothing was shown: replacing a usable cached tree with an error message would
      // take away the folders someone was about to tick.
      if (!served) {
        post({
          type: 'outlookFolders',
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  async function handleValidateMailFolder(requested: string): Promise<void> {
    try {
      const result = await office().request<{
        ok: boolean
        canonical?: string
        how?: string
        items?: number
        error?: string
        suggestions?: string[]
      }>({ op: 'outlook.validateFolder', path: requested })

      post({
        type: 'mailFolderValidated',
        requested,
        ok: result.ok,
        ...(result.canonical !== undefined ? { canonical: result.canonical } : {}),
        ...(result.how !== undefined ? { how: result.how } : {}),
        ...(result.items !== undefined ? { items: result.items } : {}),
        ...(result.error !== undefined ? { error: result.error } : {}),
        ...(result.suggestions !== undefined ? { suggestions: result.suggestions } : {}),
      })
    } catch (error) {
      post({
        type: 'mailFolderValidated',
        requested,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Throws the mail index away, and optionally starts again.
   *
   * **Vectors first, then the facts**, which is `pruneMail`'s ordering and for the same reason:
   * the sidecar is what names the vectors, so clearing it first would strand every one of them in
   * the collection with nothing left that knows their ids.
   *
   * Reindexing is clear-then-collect rather than a separate path. There is no way to re-embed
   * what is already held - the record keeps a preview, not the message - so "index it again"
   * genuinely does mean fetching it from Outlook again, and pretending otherwise would produce a
   * cheap-looking button that quietly did much less than it said.
   *
   * It is a full re-fetch of history, so on a large mailbox it runs over many passes exactly as
   * the first index did. The result line says so rather than leaving someone watching a bar that
   * finishes and then starts again.
   */
  async function handleClearMailIndex(resync: boolean): Promise<void> {
    if (mailBusy) return
    mailBusy = true
    const signal = beginIndexing('mail')
    reportIndexing('mail', 'Clearing the index')
    try {
      const config = await loadSettings()
      const collection = mailCollectionName(config)
      const search = await resolveMailSearch(config)
      const records = await mailStore.load()

      if (search !== undefined && collection !== undefined && records.length > 0) {
        const writer = createVectorIndexWriter(
          httpClient,
          search.store,
          await vectorStoreConnectionFor(search.store, search.id),
        )
        await deleteInBatches(
          writer,
          collection,
          records.map((record) => `mail:${record.id}`),
          (done, total) => reportIndexing('mail', 'Removing vectors', { done, total }),
          signal,
        )
      }

      await mailStore.clear()
      mailLastResult = `Cleared ${String(records.length)} message(s).`
      reportIndexing('mail', 'Finished', { detail: mailLastResult, running: false })
    } catch (error) {
      const stopped = signal.aborted
      mailLastResult = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      reportIndexing('mail', stopped ? 'Stopped' : 'Failed', {
        detail: mailLastResult,
        running: false,
      })
      mailBusy = false
      endIndexing('mail')
      await postMailStatus()
      return
    }

    // Released before the resync, which takes the guard itself.
    mailBusy = false
    endIndexing('mail')
    await postMailStatus()

    if (resync) {
      mailLastResult = 'Cleared. Collecting again - a large mailbox fills in over several passes.'
      await postMailStatus()
      await runMailSync('reindex')
    }
  }

  /**
   * Re-reads a recent window and replaces what it finds.
   *
   * Everything the ordinary sync builds is shared - the same folder expansion, the same harvest,
   * the same embedding - because a repair that read the mailbox differently from the thing it is
   * repairing would be its own source of gaps.
   */
  async function handleRefreshMail(days: number): Promise<void> {
    /*
     * Every way out of here says something.
     *
     * Reported from real use: "nothing happened, no progress bar". Two of the three guards below
     * returned in silence, so a button the user had just pressed did nothing and explained
     * nothing - and the most likely one, `mailBusy`, fires precisely when the automatic timer
     * happens to be mid-sync, which is invisible from the tab. A control that answers nothing is
     * indistinguishable from a broken one, and it also robs the user of the one clue that would
     * let them diagnose the gaps they were chasing.
     */
    if (mailBusy) {
      mailLastResult = 'A mail sync is already running — wait for it to finish, then try again.'
      await postMailStatus()
      return
    }
    const config = await loadSettings()
    if (cachedOffice.outlook !== true) {
      mailLastResult = 'Outlook is switched off in Settings → Tools.'
      await postMailStatus()
      return
    }
    if (!officeAvailable()) {
      // Named rather than lumped in with the switch: this host cannot reach Outlook at all, which
      // is a different thing to fix from a setting the user can turn on.
      mailLastResult = 'Outlook is not available on this host.'
      await postMailStatus()
      return
    }
    const chosen = config.mail?.folders ?? []
    if (chosen.length === 0) {
      mailLastResult = 'No folders selected.'
      await postMailStatus()
      return
    }
    const folders =
      config.mail?.includeSubfolders === false ? chosen : await expandSubfolders(chosen)

    mailBusy = true
    const signal = beginIndexing('mail')
    reportIndexing('mail', `Re-reading the last ${String(days)} day(s)`, {
      detail: `${String(folders.length)} folder(s)`,
    })
    try {
      const embedder = await resolveEmbedder(config)
      const search = await resolveMailSearch(config)
      const collection = mailCollectionName(config)

      const result = await refreshMail({
        days,
        signal,
        onProgress: (done: number, total: number, phase: string) =>
          reportIndexing('mail', phase, { done, total }),
        store: mailStore,
        folders,
        ...(config.mail?.previewChars !== undefined
          ? { previewChars: config.mail.previewChars }
          : {}),
        harvest: async (requests, limits) =>
          office().request<{ messages: HarvestedMessage[]; truncated: boolean }>({
            op: 'outlook.harvest',
            folders: requests,
            limit: limits.limit,
            previewChars: limits.previewChars,
          }),
        ...(embedder !== undefined && search !== undefined && collection !== undefined
          ? {
              semantic: {
                embedder,
                writer: createVectorIndexWriter(
                  httpClient,
                  search.store,
                  await vectorStoreConnectionFor(search.store, search.id),
                ),
                collection,
              },
            }
          : {}),
      })

      mailLastResult =
        result.added === 0
          ? `Nothing found in the last ${String(days)} day(s).`
          : `Re-read ${String(result.added)} message(s) from the last ${String(days)} day(s)` +
            `${result.more ? ' — the window held more than one batch, so run it again' : ''}.`
      reportIndexing('mail', 'Finished', { detail: mailLastResult, running: false })
    } catch (error) {
      const stopped = signal.aborted
      mailLastResult = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      reportIndexing('mail', stopped ? 'Stopped' : 'Failed', {
        detail: mailLastResult,
        running: false,
      })
    } finally {
      mailBusy = false
      endIndexing('mail')
      await postMailStatus()
    }
  }

  /** Applies retention, quietly, as part of an ordinary sync. */
  async function pruneIfDue(config: LightCodeConfig): Promise<void> {
    const months = config.mail?.retentionMonths
    if (months === undefined) return
    try {
      const collection = mailCollectionName(config)
      const search = await resolveMailSearch(config)
      const result = await pruneMail({
        store: mailStore,
        months,
        ...(search !== undefined && collection !== undefined
          ? {
              semantic: {
                writer: createVectorIndexWriter(
                  httpClient,
                  search.store,
                  await vectorStoreConnectionFor(search.store, search.id),
                ),
                collection,
              },
            }
          : {}),
      })
      if (result.removed > 0) {
        logger.info(
          `mail retention: removed ${String(result.removed)} message(s) older than ${String(months)} month(s)`,
        )
      }
    } catch (error) {
      // Never fails the sync: mail that arrived is worth more than mail that did not leave.
      logger.warn(
        `mail retention failed: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  async function handlePruneMail(): Promise<void> {
    if (mailBusy) return
    mailBusy = true
    try {
      const config = await loadSettings()
      const months = config.mail?.retentionMonths ?? 6
      const collection = mailCollectionName(config)
      const search = await resolveMailSearch(config)

      const result = await pruneMail({
        store: mailStore,
        months,
        ...(search !== undefined && collection !== undefined
          ? {
              semantic: {
                writer: createVectorIndexWriter(
                  httpClient,
                  search.store,
                  await vectorStoreConnectionFor(search.store, search.id),
                ),
                collection,
              },
            }
          : {}),
      })
      mailLastResult =
        result.removed === 0
          ? `Nothing older than ${String(months)} month(s) to remove.`
          : `Removed ${String(result.removed)} message(s), kept ${String(result.kept)}.`
    } catch (error) {
      mailLastResult = error instanceof Error ? error.message : String(error)
    } finally {
      mailBusy = false
      await postMailStatus()
    }
  }

  async function handleSaveMailSettings(settings: {
    enabled: boolean
    folders: string[]
    includeSubfolders: boolean
    syncMinutes: number
    retentionMonths: number
    storeId?: string
  }): Promise<void> {
    try {
      const { config: current } = await configManager.load()
      /*
       * Merged rather than replaced. `retrieval` also carries the dispatcher and the docs index,
       * set from a different tab - writing the whole block from here would silently clear them,
       * which is the drift this project has paid for more than once.
       */
      const stores = { ...(current.retrieval?.stores ?? {}) }
      if (settings.storeId !== undefined && settings.storeId.length > 0)
        stores.mail = settings.storeId
      else delete stores.mail

      await configManager.save('user', {
        retrieval: { ...(current.retrieval ?? {}), stores },
        mail: {
          enabled: settings.enabled,
          folders: settings.folders.filter((folder) => folder.trim().length > 0),
          includeSubfolders: settings.includeSubfolders,
          syncMinutes: settings.syncMinutes,
          retentionMonths: settings.retentionMonths,
        },
      })
      const config = await loadSettings()
      reconcileMailTimer(config)
      reconcileDatasetTimers(config)
      await postMailStatus()
      // A first sync right away, so switching it on visibly does something rather than waiting
      // out an interval before the first sign of life.
      if (config.mail?.enabled === true) void runMailSync('just enabled')
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * @param withProject False gives the name from before a project was set — what
   *   `rag/renameIndexes.ts` copies from. Never used to decide where anything is written.
   */
  function codebaseIndexName(config?: LightCodeConfig, withProject = true): string | undefined {
    const chosen = config?.embedder?.indexName?.trim()
    if (chosen !== undefined && chosen.length > 0) return chosen
    if (workspaceRoot === undefined) return undefined
    /*
     * Derived from the owner *and* the workspace path. `rag/indexNaming.ts` holds the derivation
     * and the reasoning — the short version is that the path alone is collision-free between
     * projects and not between people, and two colleagues who clone to the same place is a
     * standardised build rather than a strange one.
     */
    return deriveIndexName({
      ...(config?.embedder?.indexPrefix !== undefined
        ? { prefix: config.embedder.indexPrefix }
        : {}),
      ...(indexOwner(config) !== undefined ? { owner: indexOwner(config) } : {}),
      workspaceRoot,
      // Only a name the user set. The folder name would rename every existing index on upgrade.
      ...(withProject && projectSlug(configuredProjectName(config)) !== undefined
        ? { project: projectSlug(configuredProjectName(config)) }
        : {}),
    })
  }

  /**
   * Where the tool and skill documentation corpus lives.
   *
   * Derived from the codebase index name rather than configured separately, so enabling
   * retrieval does not require the user to invent and type a second collection name. It is a
   * *separate* collection because the two corpora have different lifetimes: code changes on
   * every edit, the tool catalogue only when a server or skill is added.
   */
  /**
   * Where the team's shared skills live.
   *
   * Separate from the documentation index on purpose — see `retrieval.skillsIndex` for why
   * pointing a team alias at the tool-documentation corpus would have one person's reindex
   * racing another's stale sweep.
   */
  /**
   * Sends this machine's skills to the collection the team shares.
   *
   * Each person writes to their **own** collection and the alias is what makes them searchable
   * together — exactly as codebase indexes work, and for the same reason: one shared collection
   * would mean everybody's republish racing everybody else's.
   *
   * Skills carry their whole body, unlike a codebase chunk. A colleague has no file on this
   * machine to open afterwards, so the index has to be the entire answer. Skills are a page of
   * prose each, which is what makes that affordable.
   */
  /**
   * Names the shared skills pool, or clears it.
   *
   * A merge rather than a replace of the embedder block: the alias is set from the Skills tab
   * while the model and width are set from Search, and writing the whole block from either
   * would have one tab silently erasing the other's fields.
   */
  /**
   * The connection for one Atlassian product, built per call.
   *
   * Per call rather than cached, so a token replaced in Settings or a certificate rotated on disk
   * applies to the very next request — the same reason the S3 and search connections are built on
   * demand. TLS goes through the one resolver every connection uses (§10, "do not add a fifth
   * place to configure a CA"), so the corporate root set once in Network covers all three sites.
   */
  /**
   * The gateway token strategy for AutoSys, kept across calls so its token is reused and refreshed
   * proactively rather than fetched per request. Keyed on everything that would change what is
   * fetched; a rotated secret keeps the key (the ref is unchanged), so a save drops it explicitly.
   */
  let autosysGateway: { key: string; strategy: ApigeeMtlsAuthStrategy } | undefined

  async function autosysGatewayAuth(
    config: LightCodeConfig,
    tls: TlsOptions | undefined,
    http: HttpClient = httpClient,
  ): Promise<ApigeeMtlsAuthStrategy> {
    const auth = config.autosys?.auth ?? {}
    if (auth.tokenUrl === undefined) {
      throw new AtlassianError('AutoSys uses the API gateway but no token URL is set. Settings → DevOps → AutoSys → API gateway: enter it and save.')
    }
    if (auth.clientId === undefined || auth.clientSecretRef === undefined) {
      throw new AtlassianError('AutoSys uses the API gateway but the client id or secret is missing. Settings → DevOps → AutoSys → API gateway: enter both and save.')
    }
    const key = JSON.stringify({ auth, baseUrl: config.autosys?.baseUrl, tls: tls === undefined ? 0 : createHash('sha256').update(JSON.stringify(tls)).digest('hex') })
    // A test passes its own recording client and gets a fresh strategy, so its token request is seen too.
    const testing = http !== httpClient
    if (!testing && autosysGateway?.key === key) return autosysGateway.strategy
    const secretRef = auth.clientSecretRef
    const strategy = new ApigeeMtlsAuthStrategy(
      http,
      {
        tokenUrl: auth.tokenUrl,
        clientId: auth.clientId,
        // Read per token request, so a rotated secret applies at the next refresh (§15).
        resolveClientSecret: async () => secrets.get(secretRef),
        ...(auth.grantType !== undefined ? { grantType: auth.grantType } : {}),
        ...(auth.scope !== undefined ? { scope: auth.scope } : {}),
        ...(auth.clientAuthentication !== undefined ? { clientAuthentication: auth.clientAuthentication } : {}),
        ...(auth.extraTokenParams !== undefined ? { extraTokenParams: auth.extraTokenParams } : {}),
        ...(auth.tokenPath !== undefined ? { tokenPath: auth.tokenPath } : {}),
        ...(auth.expiresInPath !== undefined ? { expiresInPath: auth.expiresInPath } : {}),
        ...(auth.fallbackExpirySeconds !== undefined ? { fallbackExpirySeconds: auth.fallbackExpirySeconds } : {}),
        ...(auth.refreshSkewSeconds !== undefined ? { refreshSkewSeconds: auth.refreshSkewSeconds } : {}),
        ...(auth.tokenHeaderName !== undefined ? { tokenHeaderName: auth.tokenHeaderName } : {}),
        ...(auth.tokenHeaderPrefix !== undefined ? { tokenHeaderPrefix: auth.tokenHeaderPrefix } : {}),
        ...(auth.extraHeaders !== undefined ? { extraHeaders: auth.extraHeaders } : {}),
      },
      config.autosys?.baseUrl ?? auth.tokenUrl,
      // The same certificate for the token request as for the API: one gateway, one identity.
      async () => tls,
    )
    if (!testing) autosysGateway = { key, strategy }
    return strategy
  }

  async function atlassianConnection(product: AtlassianProductId, http: HttpClient = httpClient): Promise<AtlassianConnection> {
    const info = atlassianProduct(product)
    const { config } = await configManager.load()
    const settings = config[product]
    if (settings?.baseUrl === undefined) {
      throw new AtlassianError(`${info.label} is not set up. Settings → DevOps → ${info.label}: enter the site address.`)
    }
    if (product === 'autosys' && config.autosys?.auth?.type === 'apigee') {
      /*
       * Through the gateway: no password, no user name — the token carries the identity. Client
       * certificate material is resolved by the one TLS resolver like every other connection, so
       * the machine certificate in Settings → Network applies unless this names its own.
       */
      const auth = config.autosys.auth
      const passphraseRef = auth.passphraseRef ?? config.tls?.passphraseRef
      const tls = await resolveConnectionTls({
        ...(config.tls !== undefined ? { global: config.tls } : {}),
        connection: {
          ...(config.autosys.caFile !== undefined ? { caFile: config.autosys.caFile } : {}),
          ...(config.autosys.rejectUnauthorized !== undefined ? { rejectUnauthorized: config.autosys.rejectUnauthorized } : {}),
          ...(auth.certFile !== undefined ? { certFile: auth.certFile } : {}),
          ...(auth.keyFile !== undefined ? { keyFile: auth.keyFile } : {}),
          ...(auth.pfxFile !== undefined ? { pfxFile: auth.pfxFile } : {}),
          ...(auth.useGlobalClientCertificate !== undefined ? { useGlobalClientCertificate: auth.useGlobalClientCertificate } : {}),
        },
        ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
        ...(passphraseRef !== undefined ? { passphrase: await secrets.get(passphraseRef) } : {}),
        onPaths: (paths) => {
          void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch((error: unknown) => {
            logger.warn('could not add cert path to the deny list', String(error))
          })
        },
      })
      return {
        baseUrl: settings.baseUrl,
        token: '',
        auth: await (async () => {
          const gatewayAuth = await autosysGatewayAuth(config, tls, http)
          if (auth.sendBasic !== true) return gatewayAuth
          // A value the user made themselves (`Basic <base64>`), sent as stored; no username or password needed.
          if (auth.basicHeaderValueRef !== undefined) {
            const value = (await secrets.get(auth.basicHeaderValueRef))?.trim() ?? ''
            if (value.length === 0) {
              throw new AtlassianError(
                'AutoSys is set to send a saved header value through the gateway, but none is stored. Settings → DevOps → AutoSys → API gateway: paste it and save.',
              )
            }
            return withHeader(gatewayAuth, auth.basicHeaderName ?? 'Authorization', value)
          }
          // The gateway's token and AutoSys's own username and password, in separate headers.
          const username = config.autosys?.username?.trim() ?? ''
          const password = config.autosys?.tokenRef !== undefined ? await secrets.get(config.autosys.tokenRef) : undefined
          if (username.length === 0 || password === undefined || password.length === 0) {
            throw new AtlassianError(
              'AutoSys is set to send its username and password through the gateway, but one of them is not saved. Settings → DevOps → AutoSys: enter both and save.',
            )
          }
          return withBasicCredentials(gatewayAuth, auth.basicHeaderName ?? 'Authorization', username, password)
        })(),
        ...(tls !== undefined ? { tls } : {}),
      }
    }
    const token = settings.tokenRef !== undefined ? await secrets.get(settings.tokenRef) : undefined
    if (token === undefined || token.length === 0) {
      throw new AtlassianError(
        `No ${info.label} personal access token is stored. Settings → DevOps → ${info.label}: paste one and save.`,
      )
    }
    const passphraseRef = config.tls?.passphraseRef
    const tls = await resolveConnectionTls({
      ...(config.tls !== undefined ? { global: config.tls } : {}),
      connection: {
        ...(settings.caFile !== undefined ? { caFile: settings.caFile } : {}),
        ...(settings.rejectUnauthorized !== undefined ? { rejectUnauthorized: settings.rejectUnauthorized } : {}),
      },
      ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
      ...(passphraseRef !== undefined ? { passphrase: await secrets.get(passphraseRef) } : {}),
      onPaths: (paths) => {
        void Promise.all(paths.map((certPath) => denylist.add(certPath))).catch((error: unknown) => {
          logger.warn('could not add cert path to the deny list', String(error))
        })
      },
    })
    // Jenkins sends its token with the user id; the Atlassian products and an SSO bearer token do not.
    const username =
      product === 'jenkins' ? config.jenkins?.username?.trim() : product === 'autosys' ? config.autosys?.username?.trim() : undefined
    if (product === 'autosys' && (username === undefined || username.length === 0)) {
      throw new AtlassianError('AutoSys needs a username. Settings → DevOps → AutoSys: enter it and save.')
    }
    return {
      baseUrl: settings.baseUrl,
      token,
      ...(username !== undefined && username.length > 0 ? { username } : {}),
      ...(tls !== undefined ? { tls } : {}),
    }
  }

  // Each takes the HTTP client to send through: the shared one, or Test connection's recording one.
  async function confluenceClient(http: HttpClient = httpClient): Promise<ConfluenceClient> {
    return new ConfluenceClient(http, await atlassianConnection('confluence', http))
  }
  async function jiraClient(http: HttpClient = httpClient): Promise<JiraClient> {
    return new JiraClient(http, await atlassianConnection('jira', http))
  }
  async function bitbucketClient(http: HttpClient = httpClient): Promise<BitbucketClient> {
    return new BitbucketClient(http, await atlassianConnection('bitbucket', http))
  }
  async function jenkinsClient(http: HttpClient = httpClient): Promise<JenkinsClient> {
    return new JenkinsClient(http, await atlassianConnection('jenkins', http))
  }
  async function autosysClient(http: HttpClient = httpClient): Promise<AutosysClient> {
    const { config } = await configManager.load()
    const paths = Object.fromEntries(Object.entries(config.autosys?.paths ?? {}).filter(([, value]) => value !== undefined)) as Partial<AutosysPaths>
    return new AutosysClient(http, await atlassianConnection('autosys', http), paths)
  }
  /**
   * Runs the tool a Fire Code monitor names, once - for the executor's checks, and for `monitor_create`'s
   * first try. One function, so the two cannot apply different rules (`monitorToolRefusal`): reading tools,
   * MCP tools and approved Python tools only, never anything that edits, runs commands or always asks.
   *
   * Outside a turn there is no turn's context, so a plain one is built: the workspace, the deny list and
   * the read roots a turn has, with nothing that could ask the user anything - nobody is there.
   */
  let monitorSettingsLoaded = false
  /** While a monitor's check runs: the context its tool's own `call_tool` calls run in. Counted, so overlapping checks share it. */
  let monitorRunContext: ToolExecutionContext | undefined
  let monitorRuns = 0

  /** The tools a loaded Python tool declares it calls (`__tool_calls__`), from its file only while it is the approved one. */
  async function declaredCallsOf(caller: string): Promise<string[]> {
    const found = python.findTool(caller)
    if (found === undefined) return []
    try {
      const source = await fs.readFile(found.filePath, 'utf8')
      return hashSource(source) === found.hash ? declaredToolCalls(source) : []
    } catch {
      return []
    }
  }
  /**
   * A monitor's tool as this computer has it, or why it cannot run here: the one lookup a check and a probe share,
   * so "ready here" can never say yes to something a check would refuse.
   */
  async function monitorToolHere(name: string): Promise<{ tool: Tool } | { refusal: string }> {
    const { config } = await configManager.load()
    if (!monitorSettingsLoaded) {
      monitorSettingsLoaded = true
      await loadSettings()
    }
    await syncMcpFromConfig(config)
    await mcp.ensureConnected()
    await configurePython(config)
    const registry = currentToolRegistry()
    const tool = registry.get(name) ?? registry.get(`py__${name}`)
    if (tool === undefined) {
      // Said in terms of what to do: a Python tool here but not approved is the common case for a team monitor.
      const bare = name.replace(/^py__/, '')
      const waiting = python.status().issues.find((issue) => issue.name === bare)
      if (waiting !== undefined) return { refusal: `${name} is on this computer but not loaded: ${waiting.detail}` }
    }
    const refusal = monitorToolRefusal(tool, name)
    if (refusal !== undefined || tool === undefined) return { refusal: refusal ?? `No tool called "${name}".` }
    return { tool }
  }

  async function executeForMonitor(name: string, args: Record<string, unknown>, given?: ToolExecutionContext, signal?: AbortSignal): Promise<ToolResult> {
    const here = await monitorToolHere(name)
    if ('refusal' in here) return { content: here.refusal, isError: true }
    const tool = here.tool
    const parsed = tool.parametersSchema.safeParse(args)
    if (!parsed.success) return { content: `The arguments do not fit ${tool.name}: ${parsed.error.message}`, isError: true }
    const context: ToolExecutionContext = given ?? {
      fs: new NodeFileSystem(),
      terminal: new NodeTerminal(cachedCommandRules.shell),
      workspaceRoot: workspaceRoot ?? services.storageDir,
      denylist,
      readFiles: new Set<string>(),
      readRoots: [...cachedReadRoots, ...skillSearchPath(), ...python.toolDirectories()],
      ...(services.fileReach === 'anywhere' ? { reach: 'anywhere' as const } : {}),
      ...(signal !== undefined ? { signal } : {}),
      ...((): { ripgrepPath?: string } => {
        const resolved = services.ripgrepPath()
        return resolved !== undefined ? { ripgrepPath: resolved } : {}
      })(),
    }
    // Published for the run, so the tool's own call_tool reaches what it declares (see callTool).
    monitorRuns += 1
    monitorRunContext = context
    try {
      return await tool.execute(parsed.data as never, context)
    } finally {
      monitorRuns -= 1
      if (monitorRuns === 0) monitorRunContext = undefined
    }
  }

  /** The team's monitoring history, by the connection Settings → Monitoring names in this host's settings. */
  const monitorStores = new Map<string, MonitorHistoryStore>()
  async function monitorStore(storeId: string, index: string): Promise<MonitorHistoryStore> {
    const key = `${storeId}\u0000${index}`
    const cached = monitorStores.get(key)
    if (cached !== undefined) return cached
    const { config } = await configManager.load()
    const store = config.vectorStores?.[storeId]
    if (store === undefined) throw new Error(`There is no search connection "${storeId}" in the settings monitoring runs with.`)
    if (store.kind !== 'opensearch') throw new Error(`"${store.label || storeId}" is not an OpenSearch connection; team monitoring keeps its history in OpenSearch.`)
    if (!monitorSettingsLoaded) {
      monitorSettingsLoaded = true
      await loadSettings()
    }
    const by = cachedAttribution.author ?? os.userInfo().username
    const made = new MonitorHistoryStore(httpClient, await vectorStoreConnectionFor(store, storeId), index, by)
    monitorStores.set(key, made)
    return made
  }

  async function answerMonitorStore(op: string, store: MonitorHistoryStore, args: Record<string, unknown>): Promise<unknown> {
    const monitor = typeof args['monitor'] === 'string' ? args['monitor'] : ''
    switch (op) {
      case 'claim':
        return store.claim(monitor, Number(args['slot'] ?? 0), Number(args['attempt'] ?? 1))
      case 'write':
        await store.write(args['record'] as Omit<CheckDocument, 'by'>)
        return { by: store.by }
      case 'writeGrid':
        await store.writeGrid(monitor, String(args['hash'] ?? ''), args['evaluation'])
        return { by: store.by }
      case 'grid':
        return (await store.grid(monitor, String(args['hash'] ?? ''))) ?? null
      case 'latest':
        return store.latest(Array.isArray(args['monitors']) ? (args['monitors'] as string[]) : [])
      case 'history':
        return store.history(monitor, Number(args['since'] ?? 0), Number(args['limit'] ?? 500), typeof args['until'] === 'number' ? args['until'] : undefined)
      case 'prune':
        return { deleted: await store.prune(Number(args['before'] ?? 0), monitor.length > 0 ? monitor : undefined, args['revisions'] === true) }
      case 'writeRevision':
        await store.writeRevision(monitor, args['revision'] as MonitorRevision)
        return { by: store.by }
      case 'revisions':
        return store.revisions(monitor, Number(args['limit'] ?? 200))
      case 'deleteCheck':
        return { deleted: await store.deleteCheck(monitor, Number(args['at'] ?? 0)) }
      case 'test':
        await store.ensureIndex()
        return { index: store.index, by: store.by }
      default:
        throw new Error(`"${op}" is not a monitoring history operation.`)
    }
  }

  /** One alert explained by this host's model (`monitoring/explain.ts`). */
  async function explainForMonitor(context: Record<string, unknown>): Promise<string> {
    const config = await loadSettings()
    const profile = resolveActiveProfile(config)
    const provider = createChatProvider(profile, httpClient, authStrategyFor(config, profile), logger, services.languageModels)
    let text = ''
    for await (const chunk of provider.streamChat(explainMessages(JSON.parse(redact(JSON.stringify(context), cachedSecretValues)) as Record<string, unknown>))) {
      if (chunk.type === 'text') text += chunk.text
      if (chunk.type === 'error') throw new Error(chunk.error)
    }
    if (text.trim().length === 0) throw new Error('The model replied with nothing.')
    return text.trim()
  }

  // Fire Code's monitoring executor: its checks' tools, the team's history, and explanations - as Fire Code asks.
  services.monitorExecutor?.serve(async (request) => {
    try {
      switch (request.kind) {
        case 'fetch': {
          const result = await executeForMonitor(request.tool, request.args, undefined, AbortSignal.timeout(Math.max(5000, request.timeoutMs)))
          return result.isError === true ? { ok: false, error: result.content.slice(0, 4000) } : { ok: true, data: result.content }
        }
        case 'store':
          return { ok: true, data: await answerMonitorStore(request.op, await monitorStore(request.storeId, request.index), request.args) }
        case 'explain':
          return { ok: true, data: await explainForMonitor(request.context) }
        case 'triage':
          return { ok: true, data: await triageAlert(request.context) }
        case 'probe': {
          const here = await monitorToolHere(request.tool)
          return { ok: true, data: 'refusal' in here ? { ready: false, reason: here.refusal } : { ready: true } }
        }
        case 'sync': {
          const config = await loadSettings()
          const synced: string[] = []
          for (const kind of ['skills', 'tools'] as const) {
            if (!(config.s3?.[kind] ?? []).some((mirror) => mirror.enabled === true)) continue
            await handleSyncS3(kind)
            if (!synced.includes('the bucket')) synced.push('the bucket')
          }
          if (config.teamRepo?.enabled === true) {
            await handleTeamRepoSync('monitoring refresh')
            synced.push('the team repository')
          }
          return { ok: true, data: { synced } }
        }
        case 'history':
          return { ok: true, data: (await fileHistory(request.file)) ?? null }
        case 'skill': {
          const done = request.op === 'write' ? await writeTeamMonitorSkill(request.file, request.content ?? '') : await deleteEverywhere(await planDeleteEverywhere('skill', request.name))
          return done.ok ? { ok: true, data: done.message } : { ok: false, error: done.message }
        }
      }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  /** `autosys_set_addresses`' save: only `paths` changes; the rest of the block is carried as it is. */
  async function saveAutosysPaths(paths: Partial<AutosysPaths>): Promise<void> {
    const { config } = await configManager.load()
    const { paths: _old, ...rest } = config.autosys ?? {}
    void _old
    await configManager.save('user', { autosys: { ...rest, ...(Object.keys(paths).length > 0 ? { paths } : {}) } })
    await loadSettings()
    await postAtlassian()
  }

  /** The Atlassian tab's view of all three products. Tokens never cross — only whether one is stored (invariant 7). */
  async function postAtlassian(): Promise<void> {
    post({ type: 'atlassian', products: await atlassianStatus() })
  }

  /** Every DevOps product's settings as the panel shows them - secrets only as whether one is stored. */
  async function atlassianStatus(): Promise<Record<AtlassianProductId, AtlassianProductStatus>> {
    const { config } = await configManager.load()
    const products = {} as Record<AtlassianProductId, AtlassianProductStatus>
    for (const info of ATLASSIAN_PRODUCTS) {
      const settings = (config[info.id] ?? {}) as {
        enabled?: boolean
        baseUrl?: string
        tokenRef?: string
        caFile?: string
        rejectUnauthorized?: boolean
        readOnly?: boolean
      } & Record<string, unknown>
      const hasToken = settings.tokenRef !== undefined && ((await secrets.get(settings.tokenRef)) ?? '').length > 0
      const defaults: Record<string, string> = {}
      for (const field of info.defaults) {
        const value = settings[field.key]
        defaults[field.key] = typeof value === 'string' ? value : ''
      }
      products[info.id] = {
        settings: {
          enabled: settings.enabled === true,
          baseUrl: settings.baseUrl ?? '',
          caFile: settings.caFile ?? '',
          rejectUnauthorized: settings.rejectUnauthorized !== false,
          readOnly: settings.readOnly === true,
          defaults,
        },
        hasToken,
        ...(info.id === 'autosys'
          ? {
              gateway: gatewayView(
                config.autosys?.auth,
                ((await secrets.get(AUTOSYS_CLIENT_SECRET_REF)) ?? '').length > 0,
                ((await secrets.get(AUTOSYS_PASSPHRASE_REF)) ?? '').length > 0,
                ((await secrets.get(AUTOSYS_BASIC_VALUE_REF)) ?? '').length > 0,
              ),
            }
          : {}),
      }
    }
    return products
  }

  /**
   * Saves one product's block. An empty `token` means "keep the stored one" — the field is
   * write-only (invariant 7), so blank cannot mean "clear"; clearing has its own message.
   */
  async function handleSaveAtlassian(
    product: AtlassianProductId,
    input: AtlassianSettingsView,
    token: string | undefined,
    gateway?: { settings: AutosysGatewaySettings; clientSecret?: string; passphrase?: string; basicValue?: string },
  ): Promise<void> {
    /*
     * Refusals go to the panel the user is looking at. Posted as an 'error' they landed in the chat
     * transcript, which is not on screen in Settings — so a refused save looked like a save that
     * silently did nothing.
     */
    const refuse = (message: string): void => {
      post({ type: 'atlassianTest', product, ok: false, detail: `Not saved: ${message}` })
    }
    const problem = await saveAtlassianSettings(product, input, token, gateway)
    if (problem !== undefined) {
      refuse(problem)
      return
    }
    post({ type: 'atlassianSaved', product })
  }

  /**
   * Saves one DevOps product, for the panel's Save and for `devops_setup` alike, so the two cannot store a setting
   * differently. Returns why it was refused (and, for a refused gateway, that the site settings were saved), or
   * undefined. The panel is refreshed either way.
   */
  async function saveAtlassianSettings(
    product: AtlassianProductId,
    input: AtlassianSettingsView,
    token: string | undefined,
    gateway?: { settings: AutosysGatewaySettings; clientSecret?: string; passphrase?: string; basicValue?: string },
  ): Promise<string | undefined> {
    try {
      const info = atlassianProduct(product)
      const baseUrl = input.baseUrl.trim().replace(/\/+$/, '')
      if (baseUrl.length > 0 && !/^https?:\/\/[^\s]+$/i.test(baseUrl)) {
        return `"${baseUrl}" is not a web address — it should begin with https followed by the site name.`
      }
      if (input.enabled && baseUrl.length === 0) {
        return `Enter the ${info.label} site address before switching it on.`
      }
      if (token !== undefined && token.trim().length > 0) {
        await secrets.set(info.tokenRef, token.trim())
      }
      const stored = ((await secrets.get(info.tokenRef)) ?? '').length > 0
      // Only the fields this product declares, so a crafted message cannot write arbitrary keys.
      const defaults: Record<string, string> = {}
      for (const field of info.defaults) {
        const value = (input.defaults[field.key] ?? '').trim()
        if (value.length > 0) defaults[field.key] = value
      }
      const before = (await configManager.load()).config
      await configManager.save('user', {
        [product]: {
          /*
           * Settings this form does not show, carried through: the save replaces the whole block,
           * so without this every save of the AutoSys form erased its gateway sign-in and any
           * hand-set request paths.
           */
          ...(product === 'autosys' && before.autosys?.auth !== undefined ? { auth: before.autosys.auth } : {}),
          ...(product === 'autosys' && before.autosys?.paths !== undefined ? { paths: before.autosys.paths } : {}),
          enabled: input.enabled,
          ...(baseUrl.length > 0 ? { baseUrl } : {}),
          ...(stored ? { tokenRef: info.tokenRef } : {}),
          ...defaults,
          ...(input.caFile.trim().length > 0 ? { caFile: input.caFile.trim() } : {}),
          // Stored only when switched off, so the default stays the safe one.
          ...(input.rejectUnauthorized ? {} : { rejectUnauthorized: false }),
          // Stored only when ticked; an older panel that sends no value keeps full access.
          ...(input.readOnly === true ? { readOnly: true } : {}),
        },
      } as never)
      // After the site settings, in the same handler: two messages saving one block concurrently
      // would each write what the other had not seen yet.
      if (product === 'autosys' && gateway !== undefined) {
        const problem = await saveAutosysGateway(gateway.settings, gateway.clientSecret, gateway.passphrase, gateway.basicValue)
        if (problem !== undefined) {
          await loadSettings()
          await postAtlassian()
          return `the API gateway settings — ${problem} The site settings were saved.`
        }
      }
      await loadSettings()
      await postAtlassian()
      return undefined
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  /** Stores the AutoSys gateway sign-in. Returns why it was refused, or undefined when saved. */
  async function saveAutosysGateway(
    input: AutosysGatewaySettings,
    clientSecret: string | undefined,
    passphrase: string | undefined,
    basicValue?: string | undefined,
  ): Promise<string | undefined> {
    if (clientSecret !== undefined && clientSecret.trim().length > 0) await secrets.set(AUTOSYS_CLIENT_SECRET_REF, clientSecret.trim())
    if (passphrase !== undefined && passphrase.length > 0) await secrets.set(AUTOSYS_PASSPHRASE_REF, passphrase)
    if (basicValue !== undefined && basicValue.trim().length > 0) await secrets.set(AUTOSYS_BASIC_VALUE_REF, basicValue.trim())
    const result = gatewayFromSettings(input, {
      clientSecret: ((await secrets.get(AUTOSYS_CLIENT_SECRET_REF)) ?? '').length > 0,
      passphrase: ((await secrets.get(AUTOSYS_PASSPHRASE_REF)) ?? '').length > 0,
      basicValue: ((await secrets.get(AUTOSYS_BASIC_VALUE_REF)) ?? '').length > 0,
    })
    if ('error' in result) return result.error
    const { config } = await configManager.load()
    await configManager.save('user', { autosys: { ...(config.autosys ?? {}), auth: result.auth } })
    // A new client, URL or certificate means the cached token was issued for something else.
    autosysGateway = undefined
    return undefined
  }

  /** The standalone message, kept for a panel from before the gateway moved into the one Save. */
  async function handleSaveAutosysGateway(
    input: AutosysGatewaySettings,
    clientSecret: string | undefined,
    passphrase: string | undefined,
    basicValue?: string | undefined,
  ): Promise<void> {
    try {
      const problem = await saveAutosysGateway(input, clientSecret, passphrase, basicValue)
      await loadSettings()
      await postAtlassian()
      if (problem !== undefined) post({ type: 'atlassianTest', product: 'autosys', ok: false, detail: `Not saved: ${problem}` })
      else post({ type: 'atlassianSaved', product: 'autosys' })
    } catch (error) {
      post({ type: 'atlassianTest', product: 'autosys', ok: false, detail: `Not saved: ${error instanceof Error ? error.message : String(error)}` })
    }
  }

  async function handleClearAutosysGatewaySecret(which: AutosysGatewaySecret): Promise<void> {
    await secrets.delete(
      which === 'clientSecret' ? AUTOSYS_CLIENT_SECRET_REF : which === 'passphrase' ? AUTOSYS_PASSPHRASE_REF : AUTOSYS_BASIC_VALUE_REF,
    )
    const { config } = await configManager.load()
    const auth = config.autosys?.auth
    if (auth !== undefined) {
      const { [which === 'clientSecret' ? 'clientSecretRef' : which === 'passphrase' ? 'passphraseRef' : 'basicHeaderValueRef']: _dropped, ...rest } = auth
      void _dropped
      // Without its secret the gateway cannot sign in; switching back to basic says so plainly.
      const next = which === 'clientSecret' ? { ...rest, type: 'basic' as const } : rest
      await configManager.save('user', { autosys: { ...(config.autosys ?? {}), auth: next } })
    }
    autosysGateway = undefined
    await loadSettings()
    await postAtlassian()
  }

  async function handleClearAtlassianToken(product: AtlassianProductId): Promise<void> {
    await secrets.delete(atlassianProduct(product).tokenRef)
    const { config } = await configManager.load()
    const block = config[product]
    if (block !== undefined) {
      const { tokenRef: _dropped, ...rest } = block
      void _dropped
      await configManager.save('user', { [product]: rest } as never)
    }
    await loadSettings()
    await postAtlassian()
  }

  /** Test connection: who the token belongs to, or the step and reason it failed. */
  /**
   * AutoSys's half of Test connection. With a job to check, it reads that job's definition (`job/{name}`) -
   * the call a person makes by hand in Postman. Without one it asks for the status of a made-up job, which
   * reads nothing real but needs `job-run-info`; reported: a server that has `job/{name}` and no
   * `job-run-info` answered 404 there, so a 404 now says to name a job.
   */
  async function testAutosys(http: HttpClient, config: LightCodeConfig): Promise<string> {
    const client = await autosysClient(http)
    const who = config.autosys?.auth?.type === 'apigee' ? `the gateway client ${config.autosys.auth.clientId ?? ''}` : (config.autosys?.username ?? '')
    const testJob = config.autosys?.testJob?.trim()
    if (testJob !== undefined && testJob.length > 0) {
      try {
        await client.job(testJob)
      } catch (error) {
        if (error instanceof AtlassianError && error.status === 404) {
          throw new AtlassianError(
            `${error.message} The sign-in was not refused; ${client.base}${client.addresses.job.replace('{job}', testJob)} is not where this server keeps job definitions. Ask the assistant to "find the AutoSys addresses" - it tries the usual layouts with ${testJob}, and what your wiki says about the AutoSys REST service, and saves the ones that answer once you approve.`,
            404,
          )
        }
        throw error
      }
      return `${who} - read the definition of ${testJob}`
    }
    try {
      return await client.probe(who)
    } catch (error) {
      if (error instanceof AtlassianError && error.status === 404) {
        throw new AtlassianError(
          `${error.message} Enter a job you can read in "Job to check in Test connection" - the test then reads that one job - and ask the assistant to "find the AutoSys addresses": it tries the usual layouts (and what your wiki says about the AutoSys REST service) with that job, and saves the ones that answer once you approve.`,
          404,
        )
      }
      throw error
    }
  }

  /**
   * Test connection, recorded. Every request it makes - the gateway's token request included - goes
   * through `tracingHttpClient`, and the record comes back as `diagnostics` for the panel's Details,
   * credentials masked. Asked for after a 403 seen in Postman arrived here as a different sentence:
   * the sentence is our reading, the record is what it was read from.
   */
  async function handleTestAtlassian(product: AtlassianProductId): Promise<void> {
    post({ type: 'atlassianTest', product, ...(await testAtlassian(product)) })
  }

  /** Test connection's answer, for the panel and for `devops_setup`: who signed in, or why not, with the record. */
  async function testAtlassian(product: AtlassianProductId): Promise<{ ok: boolean; detail: string; diagnostics: string }> {
    const entries: TraceEntry[] = []
    const { config } = await configManager.load()
    // Whatever this product could send, blanked wherever it appears in the record.
    const settings = config[product] as { tokenRef?: string } | undefined
    const refs = [
      settings?.tokenRef,
      ...(product === 'autosys' ? [config.autosys?.auth?.clientSecretRef, config.autosys?.auth?.basicHeaderValueRef, config.autosys?.auth?.passphraseRef] : []),
    ].filter((ref): ref is string => ref !== undefined)
    const knownSecrets = (await Promise.all(refs.map(async (ref) => (await secrets.get(ref)) ?? ''))).filter((value) => value.length >= 4)
    const http = tracingHttpClient(httpClient, entries, knownSecrets)
    try {
      const who =
        product === 'confluence'
          ? await (await confluenceClient(http)).currentUser()
          : product === 'jira'
            ? await (await jiraClient(http)).currentUser()
            : product === 'jenkins'
              ? await (await jenkinsClient(http)).currentUser()
              : product === 'autosys'
                ? await testAutosys(http, config)
                : await (await bitbucketClient(http)).currentUser()
      return { ok: true, detail: `Connected as ${who}.`, diagnostics: renderTrace(entries) }
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : String(error), diagnostics: renderTrace(entries) }
    }
  }

  /** The panel's whole view of S3. Secrets never appear - only whether one is stored. */
  async function postS3(): Promise<void> {
    const { config } = await configManager.load()
    const connections = await Promise.all(
      (config.s3?.connections ?? []).map(async (connection) => ({
        id: connection.id,
        label: connection.label,
        bucket: connection.bucket,
        region: connection.region,
        accessKeyId: connection.accessKeyId,
        /*
         * Asked of the secret store rather than inferred from config holding a reference.
         *
         * Config and the store are two stores that can diverge, and letting one assert what only
         * the other knows is what made a vanished API key keep reading as "Set" for three
         * releases (section 19).
         */
        hasSecret: (await secrets.get(connection.secretAccessKeyRef)) !== undefined,
        ...(connection.endpoint !== undefined ? { endpoint: connection.endpoint } : {}),
        ...(connection.pathStyle !== undefined ? { pathStyle: connection.pathStyle } : {}),
        ...(connection.prefix !== undefined ? { prefix: connection.prefix } : {}),
        ...(connection.readOnly !== undefined ? { readOnly: connection.readOnly } : {}),
      })),
    )

    post({
      type: 's3',
      connections,
      problems: cachedS3.problems,
      skills: config.s3?.skills ?? [],
      tools: config.s3?.tools ?? [],
      skillsFolders: mirroredSkillsDirs,
      toolsFolders: mirroredToolsDirs,
      ...(lastSync.skills !== undefined ? { lastSkillsSync: lastSync.skills } : {}),
      ...(lastSync.tools !== undefined ? { lastToolsSync: lastSync.tools } : {}),
    })
  }

  /** `s3:<id>:secret`, namespaced so deleting a connection reliably deletes its key (section 15). */
  const s3SecretRef = (id: string): string => `s3:${id}:secret`
  const s3TokenRef = (id: string): string => `s3:${id}:sessionToken`

  async function handleSaveS3Connection(
    input: {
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
    secret?: string,
    sessionToken?: string,
  ): Promise<void> {
    const { config } = await configManager.load()
    const id = input.id ?? `s3-${Date.now().toString(36)}`
    const existing = (config.s3?.connections ?? []).find((connection) => connection.id === id)

    /*
     * An empty secret means "leave the stored one alone", never "clear it".
     *
     * Invariant 7 makes the field write-only, so the form shows a blank box for a key that is
     * perfectly well set. Read the other way, every save about a region or a prefix would wipe
     * the key on the way past - the trap `python.env` documents in those words.
     */
    if (secret !== undefined && secret.trim().length > 0) {
      await secrets.set(s3SecretRef(id), secret.trim())
    }
    if (sessionToken !== undefined && sessionToken.trim().length > 0) {
      await secrets.set(s3TokenRef(id), sessionToken.trim())
    }

    const saved = {
      id,
      label: input.label.trim(),
      bucket: input.bucket.trim(),
      region: input.region.trim(),
      accessKeyId: input.accessKeyId.trim(),
      secretAccessKeyRef: s3SecretRef(id),
      ...(existing?.sessionTokenRef !== undefined || (sessionToken ?? '').trim().length > 0
        ? { sessionTokenRef: s3TokenRef(id) }
        : {}),
      ...(input.endpoint !== undefined && input.endpoint.trim().length > 0
        ? { endpoint: input.endpoint.trim() }
        : {}),
      ...(input.pathStyle === true ? { pathStyle: true } : {}),
      ...(input.prefix !== undefined && input.prefix.trim().length > 0
        ? { prefix: input.prefix.trim() }
        : {}),
      ...(input.readOnly === true ? { readOnly: true } : {}),
    }

    const others = (config.s3?.connections ?? []).filter((connection) => connection.id !== id)
    await configManager.save('user', {
      s3: { ...(config.s3 ?? {}), connections: [...others, saved] },
    } as never)
    await loadSettings()
    await postS3()
  }

  async function handleDeleteS3Connection(id: string): Promise<void> {
    const { config } = await configManager.load()
    // The secrets too, not just the entry: orphans accumulate invisibly otherwise (section 15).
    await secrets.delete(s3SecretRef(id)).catch(() => undefined)
    await secrets.delete(s3TokenRef(id)).catch(() => undefined)

    const s3 = { ...(config.s3 ?? {}) }
    s3.connections = (s3.connections ?? []).filter((connection) => connection.id !== id)
    /*
     * Folders pointing at a connection that is gone are dropped, not left behind.
     *
     * One kept would silently stop working — and worse, its already-synced files stay on disk and
     * keep being loaded, so the skills would still be there with nothing anywhere to say where
     * they came from or why they had stopped updating.
     */
    s3.skills = (s3.skills ?? []).filter((mirror) => mirror.connectionId !== id)
    s3.tools = (s3.tools ?? []).filter((mirror) => mirror.connectionId !== id)
    if (s3.skills.length === 0) delete s3.skills
    if (s3.tools.length === 0) delete s3.tools

    await configManager.save('user', { s3 } as never)
    await loadSettings()
    await postS3()
  }

  /**
   * Replaces the whole list of folders for one kind.
   *
   * The whole list rather than one entry, because the panel edits it as a list and sending a
   * single row back would need an index the two sides would have to agree about — which is one
   * more thing to drift. The list is short and the message is cheap.
   */
  async function handleSaveS3Mirrors(
    kind: 'skills' | 'tools',
    mirrors: {
      connectionId: string
      prefix?: string | undefined
      enabled?: boolean | undefined
      publish?: boolean | undefined
    }[],
  ): Promise<void> {
    const { config } = await configManager.load()
    const s3 = { ...(config.s3 ?? {}) }

    const cleaned = mirrors
      .filter((mirror) => mirror.connectionId.trim().length > 0)
      .map((mirror) => ({
        connectionId: mirror.connectionId.trim(),
        ...(mirror.prefix !== undefined && mirror.prefix.trim().length > 0
          ? { prefix: mirror.prefix.trim() }
          : {}),
        ...(mirror.enabled === true ? { enabled: true } : {}),
        ...(mirror.publish === true ? { publish: true } : {}),
      }))

    if (cleaned.length === 0) delete s3[kind]
    else s3[kind] = cleaned

    await configManager.save('user', { s3 } as never)
    await loadSettings()
    /*
     * Fetched straight away. Waiting for the next panel open to find out whether a folder works
     * is the sort of delay that reads as the setting having done nothing at all.
     */
    if (cleaned.some((mirror) => mirror.enabled === true)) await handleSyncS3(kind)
    else await postS3()
  }

  /**
   * Brings a bucket folder down now.
   *
   * Reports what happened as one line rather than throwing: a sync that half worked is the
   * ordinary case on a large folder, and "three updated, one failed" is more use than a failure.
   */
  async function handleSyncS3(kind: 'skills' | 'tools'): Promise<void> {
    // A click landing while the timer's run is still going waits for nothing and duplicates
    // nothing: the run in progress posts its own result.
    if (mirrorSyncInFlight.has(kind)) return
    mirrorSyncInFlight.add(kind)
    try {
      await syncMirrorsOf(kind)
    } finally {
      mirrorSyncInFlight.delete(kind)
    }
  }

  // ---- Background problems, for "Needs attention" on the usage dashboard and the panels that own them ----

  /**
   * What went wrong behind the scenes and nobody was looking: a sync that failed, a conflict, a skill
   * deleted here that the repository still holds. Asked for: "if any of this breaking behind the scenes,
   * show in need attention section in dashboard". Keyed by source, replaced on each run, cleared on success.
   */
  const backgroundProblems = new Map<string, Problem>()
  function noteProblem(id: string, problem: Problem | undefined): void {
    if (problem === undefined) backgroundProblems.delete(id)
    else backgroundProblems.set(id, problem)
  }

  /** Python tools refused for a banned call, or broken - live from the registry, so a fixed tool drops out. */
  function pythonProblems(): Problem[] {
    const issues = python.status().issues.filter((issue) => issue.kind === 'invalid' || /banned/i.test(issue.detail))
    if (issues.length === 0) return []
    const banned = issues.filter((issue) => /banned/i.test(issue.detail))
    return [
      {
        severity: 'warning',
        id: 'python-tools',
        title: banned.length > 0 ? `${String(banned.length)} Python tool(s) refused for using a banned call` : `${String(issues.length)} Python tool(s) cannot load`,
        detail: 'These tools are not loaded. Settings -> Python lists them with the reason; rewrite or remove each one.',
        items: issues.map((issue) => ({ kind: 'tool' as const, name: issue.name, filePath: issue.filePath, note: issue.detail.slice(0, 300) })),
      },
    ]
  }

  // ---- The team repository for skills and tools (teamrepo/sync.ts) ----

  function teamRepoSettings(config: LightCodeConfig): TeamRepoSettings {
    const team = config.teamRepo ?? {}
    return {
      enabled: team.enabled === true,
      project: team.project ?? '',
      repo: team.repo ?? '',
      branch: team.branch ?? 'main',
      folder: team.folder ?? '',
      syncMinutes: team.syncMinutes ?? 15,
    }
  }

  /** Where the team copy lives and what to sync, or why it cannot be used. One owner for both questions. */
  function teamRepoPlan(config: LightCodeConfig): { reason: string } | { dirs: { skills: string; tools: string }; own: { skills: string; tools: string }; stateFile: string; settings: TeamRepoSettings } {
    const settings = teamRepoSettings(config)
    const bitbucket = config.bitbucket
    if (bitbucket?.enabled !== true || bitbucket.baseUrl === undefined || bitbucket.tokenRef === undefined) {
      return { reason: 'Set up Bitbucket above first - its site address and token - and switch it on. The team repository uses that connection.' }
    }
    if (!settings.enabled) return { reason: 'Off.' }
    if (!isSafeSegment(settings.project) || !isSafeSegment(settings.repo)) return { reason: 'Enter the project key and repository slug.' }
    const digest = createHash('sha256')
      .update(JSON.stringify([bitbucket.baseUrl, settings.project, settings.repo, settings.branch, settings.folder]).toLowerCase())
      .digest('hex')
      .slice(0, 12)
    const root = path.join(mirrorRoot, 'teamrepo', `${settings.project}-${settings.repo}-${digest}`.toLowerCase())
    return {
      dirs: { skills: path.join(root, 'skills'), tools: path.join(root, 'tools') },
      // Where new skills and tools are saved while the repository is on - see loadSettings and pythonFolders.
      own: { skills: path.join(root, 'saved-here', 'skills'), tools: path.join(root, 'saved-here', 'tools') },
      stateFile: path.join(root, TEAM_REPO_STATE_FILE),
      settings,
    }
  }

  let teamRepoStatus: TeamRepoStatus | undefined
  let teamRepoSyncing = false
  let lastTeamRepoSync = 0
  let teamRepoPushSoon: ReturnType<typeof setTimeout> | undefined

  async function postTeamRepo(saveError?: string): Promise<void> {
    const { config } = await configManager.load()
    const plan = teamRepoPlan(config)
    const bitbucketReady = config.bitbucket?.enabled === true && config.bitbucket.baseUrl !== undefined && config.bitbucket.tokenRef !== undefined
    post({
      type: 'teamRepo',
      settings: teamRepoSettings(config),
      available: bitbucketReady,
      ...('reason' in plan ? { reason: plan.reason } : {}),
      ...(teamRepoStatus !== undefined ? { status: teamRepoStatus } : {}),
      syncing: teamRepoSyncing,
      ...(saveError !== undefined ? { saveError } : {}),
      bucketFolders: bucketFolderLabels(config),
      // Where new skills and tools land while it is on - outside the project, unless a folder was chosen.
      ...('dirs' in plan
        ? { savedIn: { ...(skillsDir !== undefined ? { skills: skillsDir } : {}), ...((pythonFolders(config).toolsDir ?? localToolsDir(config)) !== undefined ? { tools: pythonFolders(config).toolsDir ?? localToolsDir(config) } : {}) } }
        : {}),
      ...(teamRepoRetire !== undefined ? { retire: teamRepoRetire } : {}),
    })
  }

  /** The team repository's file API, over the Bitbucket connection and its token. */
  async function teamRepoFiles(settings: TeamRepoSettings): Promise<TeamRepoFiles> {
    const repoRef = { project: settings.project, repo: settings.repo }
    const client = await bitbucketClient()
    return {
      branchHead: (branch) => client.branchHead(repoRef, branch),
      defaultBranch: () => client.defaultBranch(repoRef),
      createBranch: (name, startPoint) => client.createBranch(repoRef, name, startPoint),
      listFiles: (folder, at) => client.listFiles(repoRef, folder, at),
      changes: (since, until) => client.changes(repoRef, since, until),
      readBytes: (file, at) => client.readBytes(repoRef, file, at),
      commitFile: (file) => client.commitFile(repoRef, file),
    }
  }

  /**
   * Who changed a skill or tool, from its history: the team repository's commits when it is kept there, else
   * the git checkout it sits in (`sharing/provenance.ts`). The file is matched to the repository by its path
   * inside whichever skills or tools folder holds it - the same path the team sync commits it under.
   */
  async function fileHistory(file: string): Promise<FileHistory | undefined> {
    const config = await loadSettings()
    const plan = teamRepoPlan(config)
    if (!('reason' in plan)) {
      const norm = (value: string): string => (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value))
      const folders: [string, 'skills' | 'tools'][] = [
        ...[plan.dirs.skills, plan.own.skills, ...skillSearchPath()].map((dir): [string, 'skills'] => [dir, 'skills']),
        ...[plan.dirs.tools, plan.own.tools, ...python.toolDirectories()].map((dir): [string, 'tools'] => [dir, 'tools']),
      ]
      const holder = folders.find(([dir]) => norm(file).startsWith(norm(dir) + path.sep))
      if (holder !== undefined) {
        const relative = path.relative(path.resolve(holder[0]), path.resolve(file)).split(path.sep).join('/')
        const where = repoPathFor(plan.settings.folder, holder[1], relative)
        try {
          const client = await bitbucketClient()
          const commits = await client.fileCommits({ project: plan.settings.project, repo: plan.settings.repo }, where, plan.settings.branch)
          if (commits.length > 0) return { source: 'bitbucket', commits, where: `${plan.settings.project}/${plan.settings.repo} ${where}` }
        } catch (error) {
          logger.warn('reading a file history from the team repository failed', error instanceof Error ? error.message : String(error))
        }
      }
    }
    return gitFileHistory(file)
  }

  // ---- "Delete everywhere" (asked for: "a force delete skill or tool even from repo or s3 bucket") ----

  /**
   * What deleting a skill or tool everywhere would remove: every copy on this computer in the folders
   * Light Code loads from, the objects in each S3 bucket folder, and its files in the team repository
   * (replaced by a deletion marker - Bitbucket Data Center cannot delete over REST; see teamrepo/sync.ts).
   * Lists; changes nothing. Folders configured by hand (skills.paths) are named in the notes, not touched.
   */
  async function planDeleteEverywhere(kind: 'skill' | 'tool', name: string): Promise<DeleteEverywherePlan> {
    const plan: DeleteEverywherePlan = { kind, name, local: [], buckets: [], repo: [], notes: [] }
    const valid = kind === 'skill' ? isValidSkillName(name) : isValidToolName(name)
    if (!valid) return { ...plan, error: `"${name}" is not a valid ${kind} name.` }
    const config = await loadSettings()
    const team = teamRepoPlan(config)
    const teamCopy = 'dirs' in team ? (kind === 'skill' ? team.dirs.skills : team.dirs.tools) : undefined
    const unique = (dirs: readonly (string | undefined)[]): string[] => {
      const out: string[] = []
      for (const dir of dirs) if (dir !== undefined && !samePath(dir, teamCopy) && !out.some((seen) => samePath(seen, dir))) out.push(dir)
      return out
    }
    const has = async (target: string): Promise<boolean> => fs.stat(target).then(() => true, () => false)
    if (kind === 'skill') {
      for (const dir of unique([skillsDir, localSkillsDir, personalSkillsDir, ...mirroredSkillsDirs])) {
        if (await has(path.join(dir, skillFileName(name)))) plan.local.push(path.join(dir, skillFileName(name)))
        if (await has(path.join(dir, name, 'SKILL.md'))) plan.local.push(path.join(dir, name))
      }
      for (const extra of config.skills?.paths ?? []) {
        const dir = resolveSkillDir(extra)
        if (dir !== undefined && ((await has(path.join(dir, skillFileName(name)))) || (await has(path.join(dir, name, 'SKILL.md'))))) {
          plan.notes.push(`Also in ${dir}, a folder you added in Settings -> Skills - not removed; delete it there.`)
        }
      }
    } else {
      for (const dir of unique([pythonFolders(config).toolsDir, localToolsDir(config), personalToolsDir, ...mirroredToolsDirs])) {
        if (await has(path.join(dir, toolFileName(name)))) plan.local.push(path.join(dir, toolFileName(name)))
      }
    }
    const mirrors = (kind === 'skill' ? cachedSkillMirrors : cachedToolMirrors).filter((mirror) => mirror.enabled === true)
    for (const mirror of mirrors) {
      const target = targetById(cachedS3, mirror.connectionId)
      if (target === undefined) {
        plan.notes.push(`The bucket connection "${mirror.connectionId}" is unusable - its copy, if any, cannot be checked.`)
        continue
      }
      try {
        const options = { target, ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}), name }
        const keys = kind === 'skill' ? await skillKeysInBucket(options) : await toolKeysInBucket(options)
        if (keys.length === 0) continue
        if (target.readOnly === true) {
          plan.notes.push(`In ${target.label}, which is configured read-only - not removed there.`)
          continue
        }
        plan.buckets.push({ connectionId: mirror.connectionId, ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}), label: target.label, keys })
      } catch (error) {
        plan.notes.push(`${target.label} could not be listed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    if ('dirs' in team) {
      plan.repo = await repoFilesOf({ folder: team.settings.folder, stateFile: team.stateFile, mirror: team.dirs, kind: kind === 'skill' ? 'skills' : 'tools', name })
      plan.repoLabel = `${team.settings.project}/${team.settings.repo} (${team.settings.branch})`
    }
    if (plan.local.length === 0 && plan.buckets.length === 0 && plan.repo.length === 0) plan.error = `No ${kind} called "${name}" was found to delete.`
    return plan
  }

  async function handlePreviewDeleteEverywhere(kind: 'skill' | 'tool', name: string): Promise<void> {
    post({ type: 'deleteEverywherePlan', plan: await planDeleteEverywhere(kind, name) })
  }

  /**
   * Removes exactly what the plan listed, each entry re-checked against a fresh plan - the request comes
   * from the panel, and "the panel would not send that" is not a boundary. The repository goes first:
   * if it refuses (a colleague's change in between), nothing else is touched, because removing the bucket
   * and local copies while the repository still held the file would have the next sync bring it back.
   */
  async function handleDeleteEverywhere(requested: DeleteEverywherePlan): Promise<void> {
    const { kind, name } = requested
    const result = await deleteEverywhere(requested)
    post({ type: 'deleteEverywhereDone', kind, name, ok: result.ok, message: result.message })
  }

  /** The work of "Delete everywhere", answering in words: Settings → Skills' button and Fire Code's dashboard. */
  async function deleteEverywhere(requested: DeleteEverywherePlan): Promise<{ ok: boolean; message: string }> {
    const { kind, name } = requested
    if (requested.error !== undefined) return { ok: false, message: requested.error }
    // Deleting somebody else's skill or tool for the whole team is theirs or an admin's to do (team admins).
    if (teamStore !== undefined) {
      const admins = await teamAdminList(true).catch(() => undefined)
      const owner = await teamStore.owner(kind === 'skill' ? 'skill' : 'tool', name).catch(() => undefined)
      if (admins !== undefined && admins.ids.length > 0 && owner !== undefined && reviewNeeded(admins, owner, teamMe)) {
        return { ok: false, message: `"${name}" belongs to ${owner}: only they or a team admin (${admins.ids.join(', ')}) can delete it everywhere.` }
      }
    }
    let answer: { ok: boolean; message: string } = { ok: false, message: 'Nothing was done.' }
    const done = (ok: boolean, message: string): void => {
      answer = { ok, message }
    }
    try {
      const config = await loadSettings()
      const team = teamRepoPlan(config)
      if ('dirs' in team && requested.repo.length > 0) await handleTeamRepoSync('before deleting everywhere')
      const fresh = await planDeleteEverywhere(kind, name)
      const parts: string[] = []
      if ('dirs' in team) {
        const repoPaths = requested.repo.filter((repoPath) => fresh.repo.includes(repoPath))
        if (repoPaths.length > 0) {
          const result = await tombstoneInRepo({
            api: await teamRepoFiles(team.settings),
            branch: team.settings.branch,
            folder: team.settings.folder,
            stateFile: team.stateFile,
            mirror: team.dirs,
            repoPaths,
            who: cachedAttribution.author ?? 'someone',
          })
          if (result.failed !== undefined) {
            done(false, `Not deleted: the repository refused ${result.failed.path} (${result.failed.problem}). Nothing else was removed, so it stays consistent - try again.`)
            return answer
          }
          parts.push(`Marked deleted in the team repository ${fresh.repoLabel ?? ''} (${String(result.done.length)} file(s)); colleagues' copies go at their next sync.`)
        }
      }
      for (const bucket of requested.buckets) {
        const mirror = (kind === 'skill' ? cachedSkillMirrors : cachedToolMirrors).find(
          (entry) => entry.connectionId === bucket.connectionId && (entry.prefix ?? '') === (bucket.prefix ?? ''),
        )
        const target = mirror !== undefined ? targetById(cachedS3, mirror.connectionId) : undefined
        if (mirror === undefined || target === undefined) {
          parts.push(`${bucket.label}: no longer configured - skipped.`)
          continue
        }
        const options = { target, ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}), name, keys: bucket.keys }
        const result = kind === 'skill' ? await removeSkillFromBucket(options) : await removeToolFromBucket(options)
        parts.push(`${target.label}: removed ${String(result.removed.length)} object(s)${result.failed.length > 0 ? `, ${String(result.failed.length)} failed (${result.failed.map((each) => each.key).join(', ')})` : ''}.`)
      }
      const local = requested.local.filter((entry) => fresh.local.some((allowed) => samePath(allowed, entry)))
      const localProblems: string[] = []
      for (const entry of local) {
        try {
          await fs.rm(entry, { recursive: true, force: true })
          if (kind === 'tool') await forgetTool(path.dirname(entry), name).catch(() => undefined)
        } catch (error) {
          localProblems.push(`${entry} (${error instanceof Error ? error.message : String(error)})`)
        }
      }
      if (local.length > 0) parts.push(`Removed ${String(local.length - localProblems.length)} cop${local.length === 1 ? 'y' : 'ies'} on this computer.`)
      if (localProblems.length > 0) parts.push(`Could not remove: ${localProblems.join('; ')}.`)
      if (kind === 'skill') {
        await refreshSkills()
        void postSkills()
      } else {
        await python.refresh()
        await postPython()
      }
      await postTeamRepo()
      logger.info(`delete everywhere: ${kind} ${name} - ${parts.join(' ')}`)
      done(localProblems.length === 0, parts.length > 0 ? parts.join(' ') : 'Nothing was left to remove.')
    } catch (error) {
      done(false, error instanceof Error ? error.message : String(error))
    }
    return answer
  }

  /**
   * A monitor's skill file that is a team copy, changed on Fire Code's dashboard (its schedule): written where the
   * team keeps it, so the next sync does not put the old one back.
   *
   * - In a bucket folder: written there and uploaded to that bucket (refused for a read-only connection).
   * - In the team repository's copy, which is pull-only: written to the folder new skills are saved in, which the
   *   repository sync pushes from - then synced now, and a conflict reported rather than overwritten.
   * The file path comes from Fire Code, and is still held to those folders.
   */
  async function writeTeamMonitorSkill(file: string, content: string): Promise<{ ok: boolean; message: string }> {
    const config = await loadSettings()
    const norm = (value: string): string => (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value))
    const inside = (dir: string): string | undefined => {
      const target = norm(file)
      const root = norm(dir)
      return target.startsWith(root + path.sep) ? path.relative(path.resolve(dir), path.resolve(file)) : undefined
    }
    /** Writes into a folder, uploading when that folder is a bucket's. */
    const saveIn = async (dir: string, relative: string): Promise<string> => {
      const destination = path.join(dir, relative)
      // mirroredSkillsDirs is the enabled mirrors' folders, in their order (loadSettings).
      const enabled = cachedSkillMirrors.filter((each) => each.enabled === true)
      const mirror = enabled.find((_, i) => samePath(mirroredSkillsDirs[i], dir))
      const target = mirror !== undefined ? targetById(cachedS3, mirror.connectionId) : undefined
      if (mirror !== undefined && (target === undefined || target.readOnly === true)) {
        throw new Error(`${target?.label ?? mirror.connectionId} is read-only here, so this team monitor cannot be changed from this computer - ask whoever owns that bucket.`)
      }
      await fs.mkdir(path.dirname(destination), { recursive: true })
      await writeFileAtomically(destination, content)
      if (mirror !== undefined && target !== undefined) {
        await uploadToS3({ target, ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}), relative: relative.split(path.sep).join('/'), contents: Buffer.from(content, 'utf8') })
        return `uploaded to the bucket ${target.label}`
      }
      return `saved in ${dir}`
    }
    try {
      for (const dir of mirroredSkillsDirs) {
        const relative = inside(dir)
        if (relative !== undefined) {
          const where = await saveIn(dir, relative)
          await refreshSkills()
          return { ok: true, message: `Saved and ${where}; colleagues get it at their next sync and approve it once.` }
        }
      }
      const team = teamRepoPlan(config)
      if ('dirs' in team) {
        const relative = inside(team.dirs.skills)
        if (relative !== undefined) {
          if (skillsDir === undefined) throw new Error('There is no folder to save skills in, so the change cannot reach the team repository.')
          const where = await saveIn(skillsDir, relative)
          await handleTeamRepoSync('a monitor changed on the dashboard')
          const problem = teamRepoStatus?.error ?? teamRepoStatus?.conflicts.find((c) => c.path.endsWith(relative.split(path.sep).join('/')))?.reason
          if (problem !== undefined) {
            return { ok: false, message: `Saved here (${where}), but not committed to the team repository: ${problem}. Nothing was overwritten - see Settings → DevOps → Team repository.` }
          }
          await refreshSkills()
          return { ok: true, message: `Saved and committed to the team repository ${cachedTeamRepoLabel ?? ''}; colleagues get it at their next sync and approve it once.` }
        }
      }
      return {
        ok: false,
        message:
          `${file} is not in a bucket folder or the team repository that the settings monitoring runs with know about. ` +
          'Choose the codebase that has them in Fire Code → Settings → Monitoring ("Run tools with the settings of").',
      }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) }
    }
  }

  /** The team repository, as the approval prompt names it, while it is on. Refreshed by loadSettings. */
  let cachedTeamRepoLabel: string | undefined

  /**
   * Where a skill or tool written "for the team" goes, in a few words for the approval prompt: uploaded to
   * a bucket folder marked Publish, committed to the team repository, or - with neither - only this project.
   */
  function sharedWith(kind: 'skills' | 'tools'): string {
    const mirrors = kind === 'skills' ? cachedSkillMirrors : cachedToolMirrors
    const publish = mirrors.find((mirror) => mirror.enabled === true && mirror.publish === true)
    const bucket = publish !== undefined ? targetById(cachedS3, publish.connectionId) : undefined
    const parts = [
      ...(bucket !== undefined && bucket.readOnly !== true ? [`uploaded to the S3 bucket ${bucket.label}${publish?.prefix !== undefined ? ` / ${publish.prefix}` : ''}`] : []),
      ...(cachedTeamRepoLabel !== undefined ? [`committed to the team repository ${cachedTeamRepoLabel}`] : []),
    ]
    return parts.length > 0 ? parts.join(', and ') : "saved in this project's folder - no team sharing is set up, so nobody else gets it yet"
  }

  /** A skill kept in the user's personal folder: never sent to the team pool. */
  function isPersonalSkill(skill: { filePath: string }): boolean {
    if (personalSkillsDir === undefined) return false
    const norm = (value: string): string => (process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value))
    return norm(skill.filePath).startsWith(norm(personalSkillsDir) + path.sep)
  }

  /** The S3 bucket folders switched on, for skills and tools, as the panel names them. */
  function bucketFolderLabels(config: LightCodeConfig): string[] {
    const label = (kind: string, mirror: { connectionId: string; prefix?: string | undefined }): string => {
      const name = targetById(cachedS3, mirror.connectionId)?.label ?? mirror.connectionId
      return `${kind}: ${name}${mirror.prefix !== undefined ? ` / ${mirror.prefix}` : ''}`
    }
    return [
      ...(config.s3?.skills ?? []).filter((mirror) => mirror.enabled === true).map((mirror) => label('Skills', mirror)),
      ...(config.s3?.tools ?? []).filter((mirror) => mirror.enabled === true).map((mirror) => label('Tools', mirror)),
    ]
  }

  /**
   * Switching the S3 bucket folders off once the team repository holds everything they do (asked for:
   * "provide an option to safely switch s3 bucket off when repository is added cleanly and updated with all
   * the skills and tools").
   *
   * Safe means: a sync runs first and must finish with no error and no conflict; then every skill and tool in
   * every bucket folder must be in the repository with the same content (or a newer version of an unchanged
   * copy). Only then may the switch be pressed - and pressing it checks again, since a bucket sync can bring
   * something new in between. Switching off only unticks the folders: nothing is deleted in the bucket or on
   * disk, and ticking them again undoes it. New skills and tools are then saved in the project's own folders
   * and committed to the repository; what came from the bucket keeps loading from the team copy.
   */
  let teamRepoRetire: TeamRepoRetire | undefined
  async function handleRetireS3Buckets(confirm: boolean): Promise<void> {
    const config = await loadSettings()
    const plan = teamRepoPlan(config)
    const folders = bucketFolderLabels(config)
    const refuse = async (problems: string[]): Promise<void> => {
      teamRepoRetire = { ready: false, folders, covered: { skills: 0, tools: 0 }, problems }
      await postTeamRepo()
    }
    if ('reason' in plan) return refuse([`The team repository is not set up: ${plan.reason}`])
    if (folders.length === 0) return refuse(['No S3 bucket folders are switched on for skills or tools.'])
    teamRepoRetire = { ready: false, folders, covered: { skills: 0, tools: 0 }, problems: [], checking: true }
    await postTeamRepo()
    // The bucket's newest first, then the repository: the check is of what is true now.
    await Promise.all([handleSyncS3('skills'), handleSyncS3('tools')]).catch(() => undefined)
    await handleTeamRepoSync(confirm ? 'switching bucket folders off' : 'checking before switching bucket folders off')
    const status = teamRepoStatus
    if (status?.error !== undefined) return refuse([`The sync failed: ${status.error}`])
    if (status !== undefined && status.conflicts.length > 0) {
      return refuse(status.conflicts.map((conflict) => `${conflict.path} - ${conflict.reason}`))
    }
    const bucketDirs = {
      skills: mirroredSkillsDirs.filter((dir) => !samePath(dir, plan.dirs.skills)),
      tools: mirroredToolsDirs.filter((dir) => !samePath(dir, plan.dirs.tools)),
    }
    const coverage = await checkCoverage({ folder: plan.settings.folder, stateFile: plan.stateFile, mirror: plan.dirs, dirs: bucketDirs })
    if (coverage.problems.length > 0) {
      teamRepoRetire = { ready: false, folders, covered: coverage.covered, problems: coverage.problems }
      await postTeamRepo()
      return
    }
    if (!confirm) {
      teamRepoRetire = { ready: true, folders, covered: coverage.covered, problems: [] }
      await postTeamRepo()
      return
    }
    const off = <T extends { enabled?: boolean | undefined }>(mirrors: readonly T[] | undefined): T[] | undefined =>
      mirrors?.map((mirror) => {
        const rest = { ...mirror }
        delete rest.enabled
        return rest
      })
    const s3 = { ...(config.s3 ?? {}) }
    const skillMirrors = off(s3.skills)
    const toolMirrors = off(s3.tools)
    if (skillMirrors !== undefined) s3.skills = skillMirrors
    if (toolMirrors !== undefined) s3.tools = toolMirrors
    await configManager.save('user', { s3 } as never)
    // Files that only the bucket folders held stop loading from here, so they are no longer "ours" -
    // otherwise each would be reported as deleted here. They keep loading from the team copy.
    const stillHere = await checkCoverage({
      folder: plan.settings.folder,
      stateFile: plan.stateFile,
      mirror: plan.dirs,
      dirs: { skills: [localSkillsDir].filter((dir): dir is string => dir !== undefined), tools: [localToolsDir(config)].filter((dir): dir is string => dir !== undefined) },
    })
    await releaseFromRecord(plan.stateFile, coverage.repoPaths.filter((repoPath) => !stillHere.repoPaths.includes(repoPath)))
    await loadSettings()
    await configurePythonFromSettings()
    await refreshSkills()
    void postSkills()
    await postPython()
    await postS3()
    teamRepoRetire = {
      ready: false,
      folders,
      covered: coverage.covered,
      problems: [],
      done: `Switched off: ${folders.join('; ')}. ${String(coverage.covered.skills)} skill file(s) and ${String(coverage.covered.tools)} tool(s) now load from the team repository. Nothing was deleted - tick the folders in Settings -> S3 to switch them back on.`,
    }
    logger.info(`team repository: S3 bucket folders switched off (${folders.join('; ')})`)
    await handleTeamRepoSync('bucket folders switched off')
  }

  async function handleSaveTeamRepo(input: TeamRepoSettings): Promise<void> {
    const project = input.project.trim()
    const repo = input.repo.trim().toLowerCase()
    const branch = input.branch.trim() || 'main'
    const folder = input.folder.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
    if (input.enabled && (!isSafeSegment(project) || !isSafeSegment(repo))) {
      await postTeamRepo('Enter the project key and the repository slug, as they appear in the repository address.')
      return
    }
    if (!isSafeTagName(branch)) {
      await postTeamRepo(`"${branch}" is not a valid branch name.`)
      return
    }
    if (folder.split('/').some((part) => part === '..' || part.startsWith('.'))) {
      await postTeamRepo('The folder must be a plain path inside the repository, e.g. light-code.')
      return
    }
    await configManager.save('user', {
      teamRepo: {
        enabled: input.enabled,
        ...(project.length > 0 ? { project } : {}),
        ...(repo.length > 0 ? { repo } : {}),
        branch,
        folder,
        syncMinutes: Math.min(24 * 60, Math.max(1, Math.round(input.syncMinutes || 15))),
      },
    })
    await loadSettings()
    await refreshSkills()
    void postSkills()
    // Switched on: the existing skills and tools go up now, as asked, rather than at the next tick.
    if (input.enabled) void handleTeamRepoSync('settings saved')
    else await postTeamRepo()
  }

  /** One sync - pull, then push - never two at once. Reported on the panel and in "Needs attention". */
  async function handleTeamRepoSync(reason: string): Promise<void> {
    if (teamRepoSyncing) return
    const config = await loadSettings()
    const plan = teamRepoPlan(config)
    if ('reason' in plan) {
      noteProblem('teamrepo', undefined)
      await postTeamRepo()
      return
    }
    teamRepoSyncing = true
    await postTeamRepo()
    try {
      const api = await teamRepoFiles(plan.settings)
      const report = await syncTeamRepo({
        api,
        branch: plan.settings.branch,
        folder: plan.settings.folder,
        // Every folder skills and tools load from here, in the order they win a name: the save folder,
        // the project's own folder, and S3 bucket folders - never the team copy itself.
        local: {
          skills: [skillsDir, localSkillsDir, ...mirroredSkillsDirs].filter((dir) => !samePath(dir, plan.dirs.skills)),
          tools: [pythonFolders(config).toolsDir, localToolsDir(config), ...mirroredToolsDirs].filter((dir) => !samePath(dir, plan.dirs.tools)),
        },
        mirror: plan.dirs,
        stateFile: plan.stateFile,
        author: cachedAttribution.author ?? 'someone',
        // Folders Light Code syncs itself: an unchanged copy there of something deleted for the team goes.
        removable: [
          ...mirroredSkillsDirs.filter((dir) => !samePath(dir, plan.dirs.skills)),
          ...mirroredToolsDirs.filter((dir) => !samePath(dir, plan.dirs.tools)),
          plan.own.skills,
          plan.own.tools,
        ],
      })
      lastTeamRepoSync = Date.now()
      teamRepoStatus = {
        at: lastTeamRepoSync,
        branch: report.branch,
        ...(report.branchCreated !== undefined ? { branchCreated: report.branchCreated } : {}),
        pushed: report.pushed,
        pulled: report.pulled,
        removed: report.removed,
        conflicts: report.conflicts,
        behind: report.behind,
        deletedHere: report.deletedHere,
      }
      logger.info(`team repository sync (${reason}): ${String(report.pushed.length)} pushed, ${String(report.pulled.length)} pulled, ${String(report.conflicts.length)} conflict(s)`)
      const where = `${plan.settings.project}/${plan.settings.repo} (${plan.settings.branch})`
      noteProblem(
        'teamrepo',
        report.conflicts.length > 0 || report.deletedHere.length > 0
          ? {
              severity: report.conflicts.length > 0 ? 'warning' : 'info',
              id: 'teamrepo',
              title: report.conflicts.length > 0
                ? `${String(report.conflicts.length)} skill or tool file(s) not synced with the team repository`
                : `${String(report.deletedHere.length)} deleted here but still in the team repository`,
              detail: `${where}. Nothing was overwritten. Compare the team copy with yours, then change one of them; files deleted here are removed in Bitbucket by hand.`,
              items: [
                ...report.conflicts.map((conflict) => ({ kind: (conflict.path.includes('/tools/') ? 'tool' : 'skill') as 'skill' | 'tool', name: conflict.path, note: conflict.reason })),
                ...report.deletedHere.map((file) => ({ kind: (file.includes('/tools/') ? 'tool' : 'skill') as 'skill' | 'tool', name: file, note: 'deleted here; still in the repository' })),
              ],
            }
          : undefined,
      )
      // What came down is in the search path: pick it up, like a bucket sync does.
      if (report.pulled.length > 0 || report.removed.length > 0) {
        await refreshSkills()
        void postSkills()
        await python.refresh()
        await postPython()
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      teamRepoStatus = { at: Date.now(), pushed: [], pulled: [], removed: [], conflicts: [], deletedHere: [], error: detail }
      logger.warn('team repository sync failed', detail)
      noteProblem('teamrepo', {
        severity: 'error',
        id: 'teamrepo',
        title: 'The team repository could not be synced',
        detail: `${plan.settings.project}/${plan.settings.repo} (${plan.settings.branch}): ${detail}`,
        items: [],
      })
    } finally {
      teamRepoSyncing = false
      await postTeamRepo()
    }
  }

  /** Soon after a skill or tool is saved here, so a change reaches the team without waiting for the timer. */
  function scheduleTeamRepoPush(): void {
    if (teamRepoPushSoon !== undefined) clearTimeout(teamRepoPushSoon)
    teamRepoPushSoon = setTimeout(() => {
      teamRepoPushSoon = undefined
      // A sync a moment ago already carried it; the timer covers anything later.
      if (Date.now() - lastTeamRepoSync < 15_000) return
      void configManager.load().then(({ config }) => {
        if (config.teamRepo?.enabled === true) void handleTeamRepoSync('saved here')
      })
    }, 10_000)
  }

  const mirrorSyncInFlight = new Set<'skills' | 'tools'>()
  let mirrorSyncTimer: ReturnType<typeof setInterval> | undefined
  let lastAutoMirrorSync = 0

  /**
   * Brings enabled bucket folders down on their own, when the panel opens and then every
   * `s3.syncMinutes` (default 15).
   *
   * Reported as "search team skills is dead" and "will newly created tool docs be sent to the
   * team": a colleague's new skill or tool was uploaded to the bucket the moment it was written,
   * and then reached nobody until each of them thought to press Sync. The schema's own comment on
   * `enabled` already said a folder is read "on every panel open"; nothing did it.
   *
   * Only folders marked `enabled` are ever read, so a fresh install still contacts nothing (§3).
   * A tick is one config read; a sync with nothing new is one listing per folder (see the
   * manifest in `s3/sync.ts`).
   */
  // ---- Branch folders (git worktrees, git/worktrees.ts) ----

  /**
   * What commands in this folder are told about its branch: `LIGHT_CODE_BRANCH`, and `LIGHT_CODE_PORT_OFFSET` -
   * 0 for the main checkout, 1, 2... for each branch folder - so a dev server on two branches can use
   * different ports. Never written into a file in the repository.
   */
  const branchEnv: Record<string, string> = {}

  /**
   * A branch folder's one-time setup: the files git does not track that it needs (`branches.copyFiles`, from
   * the main checkout) and the setup command (`branches.setupCommand`, e.g. pnpm install). Runs when a
   * session first opens the folder after Light Code or Fire Code created it - marked beside git's own record
   * of the worktree, never in the folder - and never again: the marker goes first, whatever happens.
   */
  async function prepareBranchFolder(): Promise<void> {
    if (workspaceRoot === undefined) return
    try {
      if (workspaceBranch !== undefined) branchEnv['LIGHT_CODE_BRANCH'] = workspaceBranch
      if (projectRoot !== undefined && projectRoot !== workspaceRoot) {
        const list = await listWorktrees(workspaceRoot).catch(() => [])
        const index = list.findIndex((each) => samePath(each.path, workspaceRoot))
        branchEnv['LIGHT_CODE_PORT_OFFSET'] = String(Math.max(index, 1))
      } else if (workspaceBranch !== undefined) {
        branchEnv['LIGHT_CODE_PORT_OFFSET'] = '0'
      }
      const marker = setupMarkerFor(workspaceRoot)
      if (marker === undefined || !(await fs.stat(marker).then(() => true, () => false))) return
      await fs.rm(marker, { force: true })
      const { config } = await configManager.load()
      const parts: string[] = []
      const copy = config.branches?.copyFiles ?? []
      if (copy.length > 0 && projectRoot !== undefined && projectRoot !== workspaceRoot) {
        const result = await copySetupFiles(projectRoot, workspaceRoot, copy)
        if (result.copied.length > 0) parts.push(`copied ${result.copied.join(', ')} from the main checkout`)
        if (result.skipped.length > 0) parts.push(`not copied: ${result.skipped.join(', ')}`)
      }
      const command = config.branches?.setupCommand?.trim()
      if (command !== undefined && command.length > 0) {
        const label = workspaceBranch ?? path.basename(workspaceRoot)
        if (ui.runInTerminal !== undefined) {
          ui.runInTerminal({ name: `Set up ${label}`, command, cwd: workspaceRoot, env: branchEnv })
          parts.push(`running "${command}" in a terminal`)
        } else {
          ui.showInfo(`Setting up branch ${label}: running "${command}"…`)
          const child = new NodeTerminal(cachedCommandRules.shell).run(command, { cwd: workspaceRoot, env: branchEnv })
          let tail = ''
          child.onData((chunk) => {
            tail = (tail + chunk).slice(-2000)
          })
          child.onExit((code) => {
            const last = tail.trim().split(/\r?\n/).slice(-5).join('\n')
            if (code === 0) ui.showInfo(`Branch ${label} is set up ("${command}" finished).`)
            else ui.showWarning(`Setting up branch ${label}: "${command}" ended with code ${String(code)}.${last.length > 0 ? `\n${last}` : ''}`)
          })
        }
      }
      if (parts.length > 0) {
        logger.info(`branch folder setup: ${parts.join('; ')}`)
        if (ui.runInTerminal !== undefined || copy.length > 0) ui.showInfo(`Setting up this branch folder: ${parts.join('; ')}.`)
      }
    } catch (error) {
      logger.warn('branch folder setup failed', error instanceof Error ? error.message : String(error))
    }
  }

  function startMirrorSync(): void {
    const tick = async (): Promise<void> => {
      const { config } = await configManager.load()
      const minutes = config.s3?.syncMinutes ?? 15
      if (Date.now() - lastAutoMirrorSync < minutes * 60_000) return
      lastAutoMirrorSync = Date.now()
      for (const kind of ['skills', 'tools'] as const) {
        if (!(config.s3?.[kind] ?? []).some((mirror) => mirror.enabled === true)) continue
        await handleSyncS3(kind)
      }
    }
    const teamTick = async (): Promise<void> => {
      const { config } = await configManager.load()
      if (config.teamRepo?.enabled !== true) return
      if (Date.now() - lastTeamRepoSync < (config.teamRepo.syncMinutes ?? 15) * 60_000) return
      await handleTeamRepoSync('timer')
    }
    const run = (): void => {
      tick().catch((error: unknown) => logger.warn('automatic bucket sync failed', String(error)))
      teamTick().catch((error: unknown) => logger.warn('automatic team repository sync failed', String(error)))
    }
    // Fire-and-forget after a moment, so a slow bucket never delays the panel rendering (§11).
    mirrorSyncStartup = setTimeout(run, 5_000)
    mirrorSyncTimer = setInterval(run, 60_000)
  }
  let mirrorSyncStartup: ReturnType<typeof setTimeout> | undefined

  /*
   * Another codebase in Fire Code can approve a tool in a folder this one shares (the bucket copies
   * live under one `mirrorRoot`). While anything here waits for approval, each tool folder's
   * approval record is checked every few seconds and the list refreshed when one changes - so
   * approving once clears the card in every codebase. Nothing waiting: nothing is read.
   */
  let approvalWatch: ReturnType<typeof setInterval> | undefined
  const approvalStamps = new Map<string, number>()
  async function checkSharedApprovals(): Promise<void> {
    if (userTurnRunning || runningScheduleId !== undefined) return
    if (!python.status().issues.some((issue) => issue.recoverable)) return
    let changed = false
    // Fire Code's machine-wide list: an approval in another codebase lands here as a new stamp.
    if (machineApprovals !== undefined) {
      const stamp = await machineApprovals.stamp()
      if (approvalStamps.has('machine') && approvalStamps.get('machine') !== stamp) changed = true
      approvalStamps.set('machine', stamp)
    }
    for (const dir of python.toolDirectories()) {
      const file = path.join(dir, REGISTRY_FILE)
      const stamp = await fs.stat(file).then(
        (stat) => stat.mtimeMs,
        () => 0,
      )
      if (approvalStamps.has(file) && approvalStamps.get(file) !== stamp) changed = true
      approvalStamps.set(file, stamp)
    }
    if (!changed) return
    await python.refresh()
    await postPython()
  }
  function startApprovalWatch(): void {
    approvalWatch = setInterval(() => {
      checkSharedApprovals().catch((error: unknown) => logger.warn('approval check failed', String(error)))
    }, 5_000)
  }

  async function syncMirrorsOf(kind: 'skills' | 'tools'): Promise<void> {
    const { config } = await configManager.load()
    const mirrors = (config.s3?.[kind] ?? []).filter((mirror) => mirror.enabled === true)
    if (mirrors.length === 0) {
      lastSync = { ...lastSync, [kind]: 'No bucket folder is configured.' }
      await postS3()
      return
    }

    /*
     * Every folder is attempted, and one that fails does not stop the rest.
     *
     * Somebody with two sources and one stale key should still get the other — the same rule
     * `resolveS3` follows for connections, for the same reason: a partial answer is useful and a
     * blanket failure is not.
     */
    const lines: string[] = []
    const troubles: { name: string; note: string }[] = []
    for (const mirror of mirrors) {
      const target = targetById(cachedS3, mirror.connectionId)
      const where = `${mirror.connectionId}/${mirror.prefix ?? ''}`
      if (target === undefined) {
        lines.push(`${where}: connection unusable - check its key above`)
        troubles.push({ name: where, note: 'connection unusable - check its key in Settings -> S3' })
        continue
      }

      const localDir = mirrorFolder({
        storageDir: mirrorRoot,
        connectionId: mirror.connectionId,
        kind,
        ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
      })

      try {
        const result = await syncFromS3({
          target,
          ...(mirror.prefix !== undefined ? { prefix: mirror.prefix } : {}),
          localDir,
          fs: new NodeFileSystem(),
          extensions: kind === 'skills' ? ['.md'] : ['.py'],
        })
        const parts = [
          `${String(result.written.length)} updated`,
          `${String(result.unchanged)} unchanged`,
        ]
        if (result.failed.length > 0) parts.push(`${String(result.failed.length)} failed`)
        // Named rather than left to be discovered later as "some skills are just missing" — the
        // previous version hit this silently, which read as OpenSearch indexing being broken
        // when the files never reached this disk in the first place.
        if (result.truncated) parts.push('more than the per-sync limit exist — not all were brought down')
        lines.push(`${target.label}${mirror.prefix === undefined ? '' : `/${mirror.prefix}`}: ${parts.join(', ')}`)
        for (const failure of result.failed) {
          logger.warn(`s3 ${kind}: ${failure.key}`, failure.problem)
          troubles.push({ name: failure.key, note: failure.problem })
        }
      } catch (error) {
        lines.push(`${target.label}: ${error instanceof Error ? error.message : String(error)}`)
        troubles.push({ name: where, note: error instanceof Error ? error.message : String(error) })
      }
    }
    noteProblem(
      `s3-${kind}`,
      troubles.length === 0
        ? undefined
        : {
            severity: 'error',
            id: `s3-${kind}`,
            title: `The bucket sync of ${kind} had ${String(troubles.length)} problem(s)`,
            detail: 'Files that could not be brought down are missing here until the next sync works. Settings -> S3 shows the last sync.',
            items: troubles.slice(0, 50).map((trouble) => ({ kind: kind === 'skills' ? 'skill' : 'tool', name: trouble.name, note: trouble.note })),
          },
    )

    lastSync = { ...lastSync, [kind]: `${new Date().toLocaleTimeString()} - ${lines.join('; ')}` }

    // The folders are in the search path, so what was just written has to be picked up.
    if (kind === 'skills') {
      await refreshSkills()
      postSkills()
    }
    /*
     * And the same for tools, which it never did: a synced `.py` sat on disk unnoticed until
     * something else happened to reload the registry, so a colleague's new tool neither appeared
     * for approval nor reached this machine's documentation index. `postPython` schedules that
     * reindex. Approval is untouched — a synced tool is still refused until approved here (§13).
     */
    if (kind === 'tools') {
      await python.refresh()
      await postPython()
    }
    await postS3()
  }

  /**
   * One picture from a skill, as a `data:` URI.
   *
   * Both halves are checked against what is on disk rather than trusted: the skill name picks a
   * *known* skill, and the picture must be one the folder actually has. A name from a message is
   * model- or panel-supplied text, and joining it into a path unchecked is how a request for a
   * picture becomes a request for a private key.
   */
  async function handleSkillImage(skillName: string, image: string): Promise<void> {
    const skill = skills.find((entry) => entry.name === skillName)
    if (skill === undefined) {
      post({ type: 'skillImage', skill: skillName, image, problem: 'No skill of that name.' })
      return
    }

    try {
      const available = await listSkillImages(skill.filePath, {
        readdir: async (dir) => {
          const entries = await fs.readdir(dir, { withFileTypes: true })
          return entries.map((entry) => ({ name: entry.name, isDirectory: entry.isDirectory() }))
        },
      })
      if (!available.includes(image)) {
        post({ type: 'skillImage', skill: skillName, image, problem: 'That skill has no such picture.' })
        return
      }

      const folder = skill.filePath.slice(0, skill.filePath.length - 'SKILL.md'.length)
      const bytes = await fs.readFile(path.join(folder, SKILL_IMAGE_DIR, image))
      const dataUri = skillImageDataUri(image, bytes)
      post({
        type: 'skillImage',
        skill: skillName,
        image,
        ...(dataUri !== undefined ? { dataUri } : { problem: 'Not a picture this can show.' }),
      })
    } catch (error) {
      post({
        type: 'skillImage',
        skill: skillName,
        image,
        problem: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async function handleSaveSkillsAlias(aliases: string[]): Promise<void> {
    try {
      /*
       * Checked before anything is written. A name OpenSearch will not accept used to be saved
       * anyway, and then failed as a publish error on this machine and a search error on every
       * colleague's — reported as "search team skills is dead".
       */
      const problem = aliases.map(aliasProblem).find((entry) => entry !== undefined)
      if (problem !== undefined) {
        post({ type: 'error', message: `Team skills name not saved: ${problem}` })
        return
      }
      const { config } = await configManager.load()
      const embedder = { ...(config.embedder ?? {}) }
      /*
       * Split by the one function that also merges them back, so the two spellings cannot
       * disagree about what was saved. See `rag/aliases.ts`.
       */
      const { primary, rest } = aliasFields(aliases)
      if (primary !== undefined) embedder.skillsAlias = primary
      else delete embedder.skillsAlias
      if (rest !== undefined) embedder.skillsAliases = rest
      else delete embedder.skillsAliases
      await configManager.save('user', { embedder })
      const { config: next } = await configManager.load()
      await postEmbedder(next)
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Deletes in batches, with progress.
   *
   * One request carrying twenty thousand ids is a request no backend enjoys and none of them
   * documents a limit for. Batching also means the bar moves: clearing a large mail index is the
   * one destructive action here that takes long enough for silence to read as a hang.
   */
  async function deleteInBatches(
    writer: VectorIndexWriter,
    collection: string,
    paths: readonly string[],
    report: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const size = 500
    for (let start = 0; start < paths.length; start += size) {
      if (signal?.aborted === true) throw new Error('Stopped.')
      await writer.deleteByPaths(collection, paths.slice(start, start + size), signal)
      report(Math.min(start + size, paths.length), paths.length)
    }
  }

  /**
   * Says exactly which precondition team-skill publishing is missing, in place of one message
   * that covered four unrelated causes identically.
   *
   * Reported from real use: "I already set up embedding" — and that was true. `resolveSearch`
   * and `resolveEmbedder` collapse "never configured", "the active connection was deleted",
   * "the embedder's provider profile no longer exists" and "the connection is unreachable" into
   * the same `undefined`, so every one of those produced the identical "needs a search
   * connection and an embedding model" — which reads as "you haven't set this up" even to
   * someone looking at a filled-in Settings → Search panel. The likeliest of the four in
   * practice is the profile going stale: the model and dimensions are still saved, so the
   * section looks configured, while the `profileId` it points at has been edited, duplicated
   * or removed. Checked in the same order `resolveSearch`/`resolveEmbedder` short-circuit, so
   * the message names the first thing that is actually missing rather than a later symptom of it.
   */
  async function describeTeamSkillsSetupGap(config: LightCodeConfig): Promise<string> {
    const id = config.activeVectorStoreId
    if (id === undefined) {
      return 'No search connection is set active. Open Settings → Search, add a connection, and click "Use in chat" (or "Use in this project").'
    }
    const store = config.vectorStores?.[id]
    if (store === undefined) {
      return `The active search connection ("${id}") no longer exists. Choose one again in Settings → Search.`
    }

    const settings = config.embedder
    if (
      settings?.profileId === undefined ||
      settings.model === undefined ||
      settings.dimensions === undefined
    ) {
      return 'No embedding model is saved. Open Settings → Search, fill in the embedder section (profile, model, dimensions) and save it.'
    }
    const profile = config.profiles?.find((candidate) => candidate.id === settings.profileId)
    if (profile === undefined) {
      return "The embedder's provider profile no longer exists. Reselect a profile for the embedder in Settings → Search."
    }

    try {
      await vectorSearcherFor(store, id)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      return `Could not connect to the search connection "${store.label}": ${reason}`
    }
    return 'Could not build the embedding model. Check the embedder settings in Settings → Search.'
  }

  /** Names compared as the loader keys them; trimmed and de-duplicated so a stored list stays tidy. */
  function cleanSkillNames(names: readonly string[]): string[] {
    return [...new Set(names.map((name) => name.trim()).filter((name) => name.length > 0))].sort()
  }

  /** Saves which skills stay out of the team pool. A top-level key of its own, carried whole. */
  async function saveKeepPrivate(names: readonly string[]): Promise<void> {
    const { config } = await configManager.load()
    await configManager.save('user', { teamSkills: { ...(config.teamSkills ?? {}), keepPrivate: cleanSkillNames(names) } })
  }

  async function handleSaveSkillDefaults(skill: string, values: Record<string, string>): Promise<void> {
    const name = skill.trim()
    if (name.length === 0) return
    const { config } = await configManager.load()
    const next = { ...(config.skillDefaults ?? {}) }
    const cleaned = cleanSkillDefaults(values)
    if (Object.keys(cleaned).length === 0) delete next[name]
    else next[name] = cleaned
    await configManager.save('user', { skillDefaults: next })
    await postSkills()
  }

  /**
   * Sends this machine's skills to the team pool - all but the ones kept private (asked for: "user
   * should be able to select which skills should go, as some skills he can keep for himself").
   *
   * A skill kept private that an earlier Send put in the pool is **taken back** in the same act:
   * leaving it there would mean the tick did not do what it says. Only from this machine's own
   * collection, by its `skill:<name>` path, so nothing of a colleague's can be reached.
   */
  /**
   * Which embedding model last sent skills to a collection from here (`manifestsRoot`, beside the index bookkeeping), so a
   * changed model sends every skill again. Absent: never recorded - the pool's text decides, as for a first send.
   */
  function teamSkillsModelPath(collection: string, storeId: string): string {
    const name = `${collection}@${storeId}`.replace(/[^A-Za-z0-9_.@-]+/g, '_')
    return path.join(manifestsRoot, `${name}.team-skills.json`)
  }
  async function readTeamSkillsModel(collection: string, storeId: string): Promise<string | undefined> {
    try {
      const parsed = JSON.parse(await fs.readFile(teamSkillsModelPath(collection, storeId), 'utf8')) as { model?: unknown }
      return typeof parsed.model === 'string' ? parsed.model : undefined
    } catch {
      return undefined
    }
  }
  async function writeTeamSkillsModel(collection: string, storeId: string, model: string): Promise<void> {
    try {
      await fs.mkdir(manifestsRoot, { recursive: true })
      await fs.writeFile(teamSkillsModelPath(collection, storeId), JSON.stringify({ model }), 'utf8')
    } catch {
      // Only costs a full send next time.
    }
  }

  async function handlePublishTeamSkills(keepPrivateNow?: readonly string[], sendAll = false): Promise<void> {
    if (keepPrivateNow !== undefined) await saveKeepPrivate(keepPrivateNow)
    const config = await loadSettings()
    const keepPrivate = new Set([...(config.teamSkills?.keepPrivate ?? []), ...skills.filter(isPersonalSkill).map((skill) => skill.name)])
    const collection = skillsIndexName(config)
    const search = await resolveSearch(config)
    const embedder = await resolveEmbedder(config)

    if (collection === undefined || search === undefined || embedder === undefined) {
      post({
        type: 'teamSkillsPublished',
        error:
          collection === undefined
            ? 'Open a folder first, or name a skills index in Settings → Search.'
            : await describeTeamSkillsSetupGap(config),
      })
      return
    }

    const signal = beginIndexing('teamSkills')
    const sending = skills.filter((skill) => !keepPrivate.has(skill.name))
    reportIndexing('teamSkills', 'Reading skills', { detail: `${String(sending.length)} skill(s)` })
    try {
      const withBodies: { skill: Skill; body: string }[] = []
      for (const skill of sending) {
        let body = ''
        try {
          body = await fs.readFile(skill.filePath, 'utf8')
        } catch {
          // A skill whose file has gone is skipped rather than published empty: an empty body
          // in the shared corpus would look to a colleague like a skill that says nothing.
          continue
        }
        withBodies.push({ skill, body })
      }

      const owner = indexOwner(config)
      const project = indexProject(config)
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      /*
       * Only what is new or edited (asked for: "why does it always send all the skills to team? it should send only new or
       * updated"). The pool's own copy is the record - the same comparison the status check makes, `teamSkillText` of the
       * file now against the stored text - so a skill sent from another of this person's machines, or a Send that stopped
       * half-way, is judged by what is really there. Everything goes when asked (`sendAll`) or when the embedding model
       * changed since the last send here: old vectors from another model do not compare with new ones.
       */
      const sentWith = await readTeamSkillsModel(collection, search.id)
      const modelChanged = sentWith !== undefined && sentWith !== embedder.model
      let toSend = withBodies
      let unchanged = 0
      if (!sendAll && !modelChanged) {
        reportIndexing('teamSkills', 'Checking what the team already has')
        const stored = new Map<string, string>()
        try {
          let cursor: unknown
          do {
            const page = await writer.scan(collection, cursor === undefined ? { signal } : { cursor, signal })
            for (const document of page.documents) stored.set(document.path, document.text)
            cursor = page.next
          } while (cursor !== undefined)
        } catch (error) {
          // Could not read the pool: send everything, as before, rather than guess what is there.
          if (signal.aborted) throw error
          stored.clear()
        }
        toSend = withBodies.filter(({ skill, body }) => stored.get(teamSkillPath(skill)) !== teamSkillText(skill, body))
        unchanged = withBodies.length - toSend.length
      }
      const count = await indexTeamSkills({
        writer,
        embedder,
        collection,
        aliases: skillAliases(config),
        skills: toSend,
        signal,
        onProgress: (done: number, total: number) =>
          reportIndexing('teamSkills', 'Embedding and sending', { done, total }),
        attribution: {
          ...(owner !== undefined ? { owner } : {}),
          ...(project !== undefined ? { project } : {}),
        },
      })

      // Take back what is now kept private. Only paths that are actually there, so a first Send
      // with private skills deletes nothing.
      let withdrawn = 0
      if (keepPrivate.size > 0) {
        const present = new Set(await writer.listPaths(collection, { signal }))
        const paths = [...keepPrivate].map((name) => teamSkillPath({ name })).filter((each) => present.has(each))
        if (paths.length > 0) {
          await deleteInBatches(writer, collection, paths, (done, total) => reportIndexing('teamSkills', 'Taking back private skills', { done, total }), signal)
          withdrawn = paths.length
        }
      }

      await writeTeamSkillsModel(collection, search.id, embedder.model)
      post({
        type: 'teamSkillsPublished',
        count,
        collection,
        ...(withdrawn > 0 ? { withdrawn } : {}),
        ...(unchanged > 0 ? { unchanged } : {}),
        ...(modelChanged ? { modelChanged: true } : {}),
      })
      reportIndexing('teamSkills', 'Finished', {
        detail: `Sent ${String(count)} skill(s)${unchanged > 0 ? `, ${String(unchanged)} already up to date` : ''}${withdrawn > 0 ? `, took back ${String(withdrawn)} kept private` : ''}.`,
        running: false,
      })
    } catch (error) {
      const stopped = signal.aborted
      const detail = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      post({ type: 'teamSkillsPublished', error: detail })
      reportIndexing('teamSkills', stopped ? 'Stopped' : 'Failed', { detail, running: false })
    } finally {
      endIndexing('teamSkills')
    }
  }

  /**
   * Takes back everything this machine published.
   *
   * **Scoped to your own collection, never to the alias**, and that is the whole safety argument:
   * everyone publishes to a collection of their own, so deleting by name here cannot reach a
   * colleague's copy even where two people have both written a skill called `deployment`. Issuing
   * the same delete against the alias would fan out across every teammate's index.
   *
   * The names come from `listPaths` rather than from the local skills folder, so a skill that was
   * published and has since been renamed or deleted here is still removed there. Deriving them
   * from what is on disk would leave exactly those behind - the ones nobody can see any more and
   * so nobody thinks to clean up.
   */
  async function handleClearTeamSkills(): Promise<void> {
    const config = await loadSettings()
    const collection = skillsIndexName(config)
    const search = await resolveSearch(config)

    if (collection === undefined || search === undefined) {
      post({
        type: 'teamSkillsPublished',
        error:
          collection === undefined
            ? 'Open a folder first, or name a skills index in Settings → Search.'
            : await describeTeamSkillsSetupGap(config),
      })
      return
    }

    const signal = beginIndexing('teamSkills')
    reportIndexing('teamSkills', 'Finding what was published')
    try {
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      const paths = await writer.listPaths(collection, { signal })
      await deleteInBatches(
        writer,
        collection,
        paths,
        (done, total) => reportIndexing('teamSkills', 'Removing', { done, total }),
        signal,
      )
      post({
        type: 'teamSkillsPublished',
        count: 0,
        cleared: paths.length,
        collection,
      })
      reportIndexing('teamSkills', 'Finished', {
        detail: `Removed ${String(paths.length)} published skill(s).`,
        running: false,
      })
    } catch (error) {
      const stopped = signal.aborted
      const detail = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      post({ type: 'teamSkillsPublished', error: detail })
      reportIndexing('teamSkills', stopped ? 'Stopped' : 'Failed', { detail, running: false })
    } finally {
      endIndexing('teamSkills')
    }
  }

  /**
   * Which currently loaded skills have a matching document in the team collection — one row per
   * skill: current, sent-but-out-of-date, or never sent.
   *
   * A live check against the store, not a record kept locally from the last publish. Publishing
   * writes here; a skill edited afterwards, or never published at all, has to show as such, and
   * a locally-remembered "last published" flag would go stale the moment either happens with
   * nothing to say so — the same reasoning §12e gives for checking locality against the
   * filesystem rather than trusting a stored owner label.
   *
   * **Covers every loaded skill, bucket-mirrored included** — this used to exclude those, on the
   * reasoning that "indexed" should mean "you authored it". But `handlePublishTeamSkills` was
   * never given that same restriction: it publishes everything loaded, so a skill living
   * entirely in a synced folder could be genuinely published and still be structurally invisible
   * to this check. Reported from real use: "it says nothing authored here" from a machine whose
   * skills live in an S3 mirror. If publish is later scoped to locally-authored skills only,
   * narrow this the same way at the same time — never one without the other.
   */
  async function handleTeamSkillsIndexStatus(): Promise<void> {
    const config = await loadSettings()
    const collection = skillsIndexName(config)
    const search = await resolveSearch(config)

    if (collection === undefined || search === undefined) {
      post({
        type: 'teamSkillsIndexStatus',
        error:
          collection === undefined
            ? 'Open a folder first, or name a skills index in Settings → Search.'
            : await describeTeamSkillsSetupGap(config),
      })
      return
    }

    try {
      // No filtering by source — see the function comment above.
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      /*
       * The stored *text*, not just which paths exist.
       *
       * Presence alone said green for a skill edited after it was sent, so colleagues read the
       * old version while this panel said everything was fine — and 0.115.0's changelog claimed
       * the opposite. What was sent is `teamSkillText(skill, body)`; recomputing it from the file
       * now and comparing is the only honest answer to "is the team reading what I have".
       *
       * Keyed by `path` (via `teamSkillPath`), never by `id`: `id` carries the owner and is not
       * what identifies a skill across a scan. Own collection only, so every document is ours.
       */
      const stored = new Map<string, string>()
      let cursor: unknown
      do {
        const page = await writer.scan(collection, cursor === undefined ? {} : { cursor })
        for (const document of page.documents) stored.set(document.path, document.text)
        cursor = page.next
      } while (cursor !== undefined)

      const keepPrivate = new Set([...(config.teamSkills?.keepPrivate ?? []), ...skills.filter(isPersonalSkill).map((skill) => skill.name)])
      const entries = await Promise.all(
        skills.map(async (skill): Promise<{ name: string; state: TeamSkillState }> => {
          const sent = stored.get(teamSkillPath(skill))
          // Kept private: either not there (as wanted) or still there from an earlier Send.
          if (keepPrivate.has(skill.name)) return { name: skill.name, state: sent === undefined ? 'private' : 'withdraw' }
          if (sent === undefined) return { name: skill.name, state: 'missing' as const }
          let body: string
          try {
            body = await fs.readFile(skill.filePath, 'utf8')
          } catch {
            // Sent once, file gone since: what colleagues read no longer matches anything here.
            return { name: skill.name, state: 'stale' as const }
          }
          return {
            name: skill.name,
            state: sent === teamSkillText(skill, body) ? ('indexed' as const) : ('stale' as const),
          }
        }),
      )
      post({ type: 'teamSkillsIndexStatus', entries })
    } catch (error) {
      post({
        type: 'teamSkillsIndexStatus',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * What `search_team_skills` searches with on this machine, or why it cannot.
   *
   * One owner for the conditions, read by the tool's registration, the prompt's mention of it and
   * the Test team search probe. Before this, the tool decided inline and nothing could say *why*
   * it was absent — so a colleague missing one of four settings saw team search as simply dead,
   * with nothing on screen pointing at which one.
   *
   * OpenSearch only, as §12e has always said and nothing enforced: a pool is an alias, and Qdrant
   * and Chroma have no aliases. Absent there rather than present and failing on every call.
   */
  function resolveTeamSkills(
    config: LightCodeConfig,
    search: Awaited<ReturnType<typeof resolveSearch>>,
    embedder: Embedder | undefined,
  ): { options: TeamSkillsOptions } | { reason: string } {
    const aliases = skillAliases(config)
    if (aliases.length === 0) {
      return {
        reason:
          'No team skills name is set on this machine. Settings → Project → Team skills: enter the ' +
          'same name everyone on the team uses and save it.',
      }
    }
    if (search === undefined) {
      return { reason: 'No search connection is active. Settings → Search: add one and use it.' }
    }
    if (search.store.kind !== 'opensearch') {
      return {
        reason:
          `Team skills need an OpenSearch connection; "${search.store.label}" is ` +
          `${search.store.kind}, which has no aliases to share through.`,
      }
    }
    if (embedder === undefined) {
      return {
        reason:
          'No embedding model is saved. Settings → Search: choose the same model and dimensions ' +
          'as the rest of the team.',
      }
    }
    const owner = indexOwner(config)
    return {
      options: {
        searcher: search.searcher,
        embedder,
        // All of them, in order: the first is the ordinary circle and the rest are what a search
        // widens into when it holds nothing.
        collections: aliases,
        ...(owner !== undefined ? { owner } : {}),
      },
    }
  }

  function skillsIndexName(config?: LightCodeConfig, withProject = true): string | undefined {
    const chosen = config?.retrieval?.skillsIndex?.trim()
    if (chosen !== undefined && chosen.length > 0) return chosen
    const base = codebaseIndexName(config, withProject)
    return base === undefined ? undefined : `${base}-skills`
  }

  function docsIndexName(config?: LightCodeConfig, withProject = true): string | undefined {
    const chosen = config?.retrieval?.docsIndex?.trim()
    if (chosen !== undefined && chosen.length > 0) return chosen
    const base = codebaseIndexName(config, withProject)
    return base === undefined ? undefined : `${base}-docs`
  }

  /**
   * The embedder, built over an existing provider profile.
   *
   * A profile already carries a working base URL, auth strategy, client certificate and CA.
   * Duplicating that would mean two places to get mutual TLS right instead of one.
   */
  async function resolveEmbedder(config: LightCodeConfig): Promise<Embedder | undefined> {
    const settings = config.embedder
    if (
      settings?.profileId === undefined ||
      settings.model === undefined ||
      settings.dimensions === undefined
    ) {
      return undefined
    }
    const profile = config.profiles?.find((candidate) => candidate.id === settings.profileId)
    if (profile === undefined) {
      logger.warn(`embedder points at profile "${settings.profileId}", which no longer exists`)
      return undefined
    }
    return new Embedder(httpClient, {
      profile,
      auth: authStrategyFor(config, profile),
      model: settings.model,
      dimensions: settings.dimensions,
    })
  }

  /**
   * Files git would not ignore, as a lookup set.
   *
   * `rg --files` rather than a hand-written `.gitignore` parser: ripgrep is already here,
   * and gitignore semantics — negation, `**`, anchoring, nested ignore files — are much
   * easier to get subtly wrong than to delegate. Returning `undefined` means "no ignore
   * information", and the indexer then relies on its own skip list alone.
   */
  async function ignoredFilesPredicate(): Promise<((relative: string) => boolean) | undefined> {
    // Asked now rather than at startup: an extension update moves the binary out from
    // under a session that is still running. See `HostServices.ripgrepPath`.
    const ripgrepPath = services.ripgrepPath()
    if (workspaceRoot === undefined) return undefined
    const root = workspaceRoot
    // No runnable ripgrep: the built-in walk applies the same .gitignore rules, so indexing does
    // not quietly start embedding a virtualenv on a machine that blocks the binary.
    const withoutRipgrep = async (): Promise<((relative: string) => boolean) | undefined> => {
      const { files } = await walkFiles(new NodeFileSystem(), root, { includeIgnored: false })
      if (files.length === 0) return undefined
      const allowed = new Set(files)
      return (relative) => !relative.endsWith('/') && !allowed.has(relative)
    }
    if (ripgrepPath === undefined) return withoutRipgrep()
    try {
      const listed = await new Promise<string>((resolve, reject) => {
        const child = spawn(ripgrepPath, ['--files', '--hidden', '--glob', '!.git'], {
          cwd: workspaceRoot,
        })
        let out = ''
        child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
        child.on('error', reject)
        // ripgrep exits 1 when it lists nothing, which is not an error here.
        child.on('close', () => resolve(out))
      })
      const allowed = new Set(
        listed
          .split(/\r?\n/)
          .filter((line) => line.length > 0)
          .map((line) => line.split(/[\\/]/).join('/')),
      )
      if (allowed.size === 0) return undefined
      // Directories are never reported as ignored: pruning them here would need the same
      // gitignore semantics this delegation exists to avoid. The per-file check is enough.
      return (relative) => !relative.endsWith('/') && !allowed.has(relative)
    } catch (error) {
      logger.warn('could not list files with ripgrep; using the built-in walk instead', String(error))
      return withoutRipgrep()
    }
  }

  let indexingAbort: AbortController | undefined

  /**
   * Saves one field of the `retrieval` block without dropping the others.
   *
   * `ConfigManager.save` merges one level only, so `{ retrieval: { skills: true } }` replaces
   * the whole block rather than adding to it. With a single toggle that was invisible; with two
   * it means each one silently switches the other off, and it has always quietly discarded a
   * hand-set `docsIndex` — which nothing in the UI writes, so nobody would connect the loss to
   * having clicked a checkbox.
   *
   * Merging here rather than making `save` deep: an array or a keyed map is *meant* to be
   * replaced, and a deep merge would make removing an entry from `approvals` or `profiles`
   * impossible. The nesting is this block's problem, so the fix belongs to this block.
   *
   * Reading the merged config is correct because `retrieval` is user-scope only (invariant 5),
   * so the merged view and the user file agree by construction.
   */
  async function saveRetrieval(
    patch: Partial<NonNullable<LightCodeConfig['retrieval']>>,
  ): Promise<void> {
    const { config } = await configManager.load()
    await configManager.save('user', { retrieval: { ...config.retrieval, ...patch } })
  }

  /**
   * Reports the dispatcher's state to the UI, including how many tools it is actually hiding.
   *
   * The count is the useful part: the setting is only worth having when the catalogue is big
   * enough to crowd the prompt, and "hides 2 tools" tells the user to leave it off far better
   * than any explanatory paragraph.
   */
  async function postDispatcher(): Promise<void> {
    const { config } = await configManager.load()
    // The skill count is part of what this reports, and nothing else has necessarily loaded
    // it yet — the panel can be opened before a single turn has run.
    await refreshSkills()
    const enabled = dispatcherEnabled(config.retrieval)
    // Counted with the dispatcher forced on, so the number answers "how many *would* be
    // hidden" while it is still switched off.
    const hidden = currentToolRegistry(
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      true,
    ).dispatchOnlyList().length
    const index = docsIndexName(config)
    post({
      type: 'dispatcher',
      enabled,
      hiddenTools: hidden,
      skills: skillRetrievalEnabled(config.retrieval),
      hiddenSkills: skills.length,
      ...(index !== undefined ? { docsIndex: index } : {}),
    })
  }

  /**
   * Indexes the tool and skill documentation so `search_docs` can match by meaning.
   *
   * Separate from `handleStartIndexing` despite the similarity, because the two corpora have
   * nothing in common but the machinery: this one walks no files, respects no gitignore, and
   * changes when a server or skill is added rather than when code is edited. Folding them
   * together would mean re-embedding the whole workspace to pick up one new MCP tool.
   *
   * Small enough to write in one pass — a few hundred documents at most — so there is no
   * manifest, no incremental diffing and no progress reporting. It simply replaces the
   * collection's contents.
   */
  /**
   * The fingerprint of the corpus that was last written, kept beside the codebase manifests.
   *
   * Auto-reindexing without this would re-embed the whole catalogue every time an MCP server
   * reconnected, which happens on every panel open. Hashing what *would* be written and
   * comparing is far cheaper than embedding it — and the embedder model is part of the hash,
   * because changing model makes every stored vector incomparable with new ones.
   */
  function docsFingerprintPath(index: string, storeId: string, kind?: DocEntryKind): string {
    // One file per kind, plus the combined one. Sharing a file would mean a tools-only run
    // recording "everything is current" and a later full run doing nothing.
    const suffix = kind === undefined ? 'docs' : `docs.${kind}`
    return path.join(manifestsRoot, 'index-manifests', `${manifestKey(index, storeId)}.${suffix}.json`)
  }

  /**
   * The bookkeeping key for one index **in one store**.
   *
   * These files record "everything up to here is already written", and that is a claim about a
   * particular collection in a particular backend — not about a name. Keyed on the name alone,
   * switching from OpenSearch to Qdrant left a manifest asserting the new, empty collection was
   * already populated: the codebase indexer would skip every unchanged file and the docs
   * reindex would report `unchanged` and write nothing, so search returned no results with no
   * error anywhere. Silence is the worst shape that failure could take.
   *
   * Including the store id means switching backends starts from an honest blank slate, and
   * switching *back* finds the earlier manifest still valid — the data in that cluster never
   * went anywhere.
   */
  function manifestKey(index: string, storeId: string): string {
    return `${index}@${storeId}`
  }

  /** Where that manifest lives. Spelled out at four call sites before this. */
  function manifestPath(index: string, storeId: string): string {
    return path.join(manifestsRoot, 'index-manifests', `${manifestKey(index, storeId)}.json`)
  }

  async function readDocsFingerprint(
    index: string,
    storeId: string,
    kind?: DocEntryKind,
  ): Promise<string | undefined> {
    try {
      const raw = JSON.parse(
        await fs.readFile(docsFingerprintPath(index, storeId, kind), 'utf8'),
      ) as {
        fingerprint?: unknown
      }
      return typeof raw.fingerprint === 'string' ? raw.fingerprint : undefined
    } catch {
      return undefined
    }
  }

  interface DocsIndexOutcome {
    indexed?: number
    index?: string
    error?: string
    /** True when the corpus was already up to date and nothing was embedded. */
    unchanged?: boolean
    /** How many entries were embedded this time - only the new and changed ones. */
    embedded?: number
    /** No search connection, embedding model or folder: indexing is simply not set up, which is not a failure. */
    notConfigured?: boolean
    /** Another window or Fire Code chat on this codebase is updating the same index right now. */
    busy?: boolean
  }

  /**
   * Where each indexed entry stood when it was last embedded: the embedding model, and a hash of each entry's text.
   * Asked for: "some times skills, tools, new mcp tools are automatically indexed, can we handle this efficiently?"
   * Every change used to embed the whole catalogue again - one new MCP tool meant hundreds of embeddings, on every
   * window - which made each run slow enough to fail on a busy endpoint. Now only entries that are new, changed, or
   * missing from the store are embedded; the store's own listing decides "missing", so an entry deleted by hand or by
   * a cleared index is embedded again whatever this file says.
   */
  function docsEntriesPath(index: string, storeId: string): string {
    return path.join(manifestsRoot, 'index-manifests', `${manifestKey(index, storeId)}.docs.entries.json`)
  }
  async function readDocsEntries(index: string, storeId: string): Promise<{ model: string; hashes: Record<string, string> } | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(docsEntriesPath(index, storeId), 'utf8')) as { model?: unknown; hashes?: unknown }
      if (typeof raw.model !== 'string' || raw.hashes === null || typeof raw.hashes !== 'object') return undefined
      return { model: raw.model, hashes: raw.hashes as Record<string, string> }
    } catch {
      return undefined
    }
  }

  /**
   * One update of an index at a time, across processes. Every Fire Code chat is its own host and every VS Code window
   * its own extension host, and on one codebase they share the index and its bookkeeping (`manifestsRoot`): each used to
   * start the same run at once, embedding the same entries several times and racing over which result landed last.
   * A file created `wx` is one atomic step; a lock older than 15 minutes is a crashed run and is taken over.
   */
  async function claimDocsLock(index: string, storeId: string): Promise<(() => Promise<void>) | undefined> {
    const lock = path.join(manifestsRoot, 'index-manifests', `${manifestKey(index, storeId)}.docs.lock`)
    await fs.mkdir(path.dirname(lock), { recursive: true })
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await fs.writeFile(lock, JSON.stringify({ pid: process.pid, at: Date.now() }), { flag: 'wx' })
        return async () => {
          await fs.rm(lock, { force: true })
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        const stat = await fs.stat(lock).catch(() => undefined)
        if (stat !== undefined && Date.now() - stat.mtimeMs < 15 * 60_000) return undefined
        await fs.rm(lock, { force: true })
      }
    }
    return undefined
  }

  /**
   * Whether the tool and skill index is current - shared by every window and chat on this codebase through
   * `manifestsRoot`, so one that failed is known to all of them, and kept across restarts. Asked for: "if its broken
   * behind, user should know about it." Shown above the message box when it failed, in Settings -> Search, under
   * "Needs attention", and told to the agent with every `search_docs` result while it lasts.
   */
  interface DocsIndexHealth {
    state: 'ok' | 'failed'
    at: number
    reason: string
    error?: string
    count?: number
    embedded?: number
    attempts?: number
    retryAt?: number
  }
  const docsHealthPath = path.join(manifestsRoot, 'index-manifests', 'docs-index-health.json')
  let docsHealth: DocsIndexHealth | undefined
  let docsRetryTimer: ReturnType<typeof setTimeout> | undefined
  /** After a failure: one minute, five, fifteen, then hourly. */
  const DOCS_RETRY_DELAYS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]

  async function readDocsHealth(): Promise<DocsIndexHealth | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(docsHealthPath, 'utf8')) as DocsIndexHealth
      return raw.state === 'ok' || raw.state === 'failed' ? raw : undefined
    } catch {
      return undefined
    }
  }

  function postDocsHealth(): void {
    const health = docsHealth
    post({ type: 'docsIndexHealth', ...(health !== undefined ? { health } : {}) })
    noteProblem(
      'docsIndex',
      health?.state === 'failed'
        ? {
            severity: 'warning',
            id: 'docsIndex',
            title: 'The tool and skill search index could not be updated',
            detail: `${health.error ?? 'Unknown error'} (while ${health.reason}). Searching still works by name until it is fixed; it is retried by itself. Settings -> Search has the index.`,
            items: [],
          }
        : undefined,
    )
  }

  async function recordDocsHealth(next: DocsIndexHealth): Promise<void> {
    docsHealth = next
    try {
      await fs.mkdir(path.dirname(docsHealthPath), { recursive: true })
      const temp = `${docsHealthPath}.${String(process.pid)}.${randomUUID()}.tmp`
      await fs.writeFile(temp, JSON.stringify(next), 'utf8')
      await replaceFile(temp, docsHealthPath)
    } catch (error) {
      logger.warn(`could not record the documentation index status: ${error instanceof Error ? error.message : String(error)}`)
    }
    postDocsHealth()
  }

  /** What `search_docs` adds to every answer while the index is known to be out of date. */
  function docsIndexNotice(): string | undefined {
    const health = docsHealth
    if (health?.state !== 'failed') return undefined
    return `(Note: the search index could not be updated - ${health.error ?? 'unknown error'} - so recently added or changed tools and skills may be missing or described as they were. Searching by exact name still finds them.)`
  }

  /** Records the outcome of any run - automatic or a button - and retries a failure by itself. */
  async function noteDocsOutcome(outcome: DocsIndexOutcome, reason: string): Promise<void> {
    if (outcome.notConfigured === true || outcome.busy === true) return
    if (outcome.error === undefined) {
      if (docsRetryTimer !== undefined) clearTimeout(docsRetryTimer)
      docsRetryTimer = undefined
      // Nothing to write when it was already current and the record says so: every turn checks.
      if (outcome.unchanged === true && docsHealth?.state === 'ok') return
      await recordDocsHealth({
        state: 'ok',
        at: Date.now(),
        reason,
        ...(outcome.indexed !== undefined ? { count: outcome.indexed } : {}),
        ...(outcome.embedded !== undefined ? { embedded: outcome.embedded } : {}),
      })
      return
    }
    const attempts = (docsHealth?.state === 'failed' ? (docsHealth.attempts ?? 1) : 0) + 1
    const delay = DOCS_RETRY_DELAYS[Math.min(attempts - 1, DOCS_RETRY_DELAYS.length - 1)] ?? 60 * 60_000
    await recordDocsHealth({ state: 'failed', at: Date.now(), reason, error: outcome.error, attempts, retryAt: Date.now() + delay })
    if (docsRetryTimer !== undefined) clearTimeout(docsRetryTimer)
    docsRetryTimer = setTimeout(() => {
      docsRetryTimer = undefined
      scheduleDocsReindex('retrying after a failure')
    }, delay)
    docsRetryTimer.unref?.()
  }

  /**
   * Writes the tool and skill documentation corpus into its collection.
   *
   * `force` is what separates the button from the automatic path: pressing Index
   * documentation should visibly do something even when nothing has changed, whereas the
   * automatic trigger must cost nothing when the catalogue is the same as last time.
   */
  /**
   * Rebuilds the documentation index, optionally for one kind of entry only.
   *
   * `kind` exists because the two halves change for different reasons and at different moments:
   * you add an MCP server and want its tools findable, or you write a skill and want that one
   * findable. Being made to reindex both is not slow so much as *unclear* — it invites the
   * question of whether the other half was disturbed.
   *
   * The dangerous part is the stale sweep, which deletes anything in the store the freshly built
   * corpus does not contain. Left unscoped during a partial run it would cheerfully delete every
   * skill while reindexing tools, since none of them would be in the corpus it built. Hence the
   * id-prefix filter, and hence a partial run keeping its own fingerprint.
   */
  async function indexDocs(options: {
    force: boolean
    kind?: DocEntryKind
    report?: (phase: string, extra?: { done?: number; total?: number }) => void
    signal?: AbortSignal
  }): Promise<DocsIndexOutcome> {
    const { config } = await configManager.load()
    const index = docsIndexName(config)
    const search = await resolveSearch(config)
    const embedder = await resolveEmbedder(config)

    if (index === undefined)
      return { error: 'Open a folder first — the documentation index is named after it.', notConfigured: true }
    if (search === undefined)
      return { error: 'Choose a search connection in Settings → Search first.', notConfigured: true }
    if (embedder === undefined)
      return { error: 'Configure an embedding model in Settings → Search first.', notConfigured: true }

    let release: (() => Promise<void>) | undefined
    try {
      /*
       * Built with the dispatcher forced on, whatever the current setting. Otherwise nothing
       * would be dispatch-only at this moment and the corpus would come out empty — indexing
       * has to describe the catalogue as it will be *used*, not as it happens to be right now.
       */
      options.report?.('Reading the catalogue')
      const registry = currentToolRegistry(undefined, undefined, undefined, undefined, true)
      /*
       * The offloadable built-ins are indexed whether or not they are hidden right now: they are hidden
       * exactly when this index is in use, and an index built without them would have the prompt send
       * the agent to look up tools the index does not contain.
       */
      const all = buildDocCorpus({
        dispatchOnlyTools: registry.list().filter((tool) => registry.isDispatchOnly(tool.name) || isOffloadable(tool.name)),
        skills,
      })
      const wanted = options.kind
      const entries = wanted === undefined ? all : all.filter((entry) => entry.kind === wanted)

      const fingerprint = createHash('sha256')
        // Keyed by kind, so a tools-only run cannot mark the whole corpus as current and leave a
        // later full run believing there is nothing left to do.
        .update(`${wanted ?? 'all'}:${embedder.model}:${String(embedder.dimensions)}`)
        .update(entries.map((entry) => `${entry.id}\u0000${entry.text}`).join('\u0001'))
        .digest('hex')

      if (!options.force && fingerprint === (await readDocsFingerprint(index, search.id, wanted))) {
        return { unchanged: true, index, indexed: entries.length }
      }

      if (entries.length === 0) return { indexed: 0, index }

      release = await claimDocsLock(index, search.id)
      if (release === undefined) {
        return { busy: true, index, error: 'Another window or chat on this codebase is updating the index right now. Try again in a minute.' }
      }

      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      await writer.ensureCollection(index, embedder.dimensions)

      /*
       * Only what is new, changed, or missing from the store. `force` (the button) embeds everything, as does a change
       * of embedding model, since vectors from two models cannot be compared.
       */
      const modelKey = `${embedder.model}:${String(embedder.dimensions)}`
      const stored = await writer.listPaths(index)
      const inStore = new Set(stored)
      const previous = await readDocsEntries(index, search.id)
      const sameModel = previous?.model === modelKey
      const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex')
      const toEmbed = entries.filter(
        (entry) => options.force || !sameModel || !inStore.has(entry.id) || previous?.hashes[entry.id] !== hashOf(entry.text),
      )

      /*
       * Indeterminate on purpose while this runs. `embedBatch` is one call and reports nothing
       * from inside it, so counting off entries here would be a bar that invents its own
       * progress - the phase name is the honest answer instead.
       */
      options.report?.('Embedding', { total: toEmbed.length })
      const vectors = toEmbed.length === 0 ? [] : await embedder.embedBatch(toEmbed.map((entry) => entry.text))
      if (options.signal?.aborted === true) throw new Error('Stopped.')
      const documents = toEmbed.flatMap((entry, position) => {
        const vector = vectors[position]
        if (vector === undefined) return []
        // `path` carries the qualified id — see rag/toolDocs.ts for why that field is reused
        // rather than adding a second collection shape across every backend.
        return [
          { id: entry.id, text: entry.text, path: entry.id, startLine: 1, endLine: 1, vector },
        ]
      })

      /*
       * Entries that vanished — a server removed, a skill deleted — are deleted first.
       * Upserting alone would leave them matchable forever, and `search_docs` would keep
       * offering a tool the model cannot call.
       */
      const keep = new Set(entries.map((entry) => entry.id))
      const stale = stored.filter((existing) => {
        if (keep.has(existing)) return false
        // A partial run sweeps only its own kind. See the note on `kind` above: this one line is
        // the difference between reindexing tools and silently deleting every skill.
        if (wanted === undefined) return true
        return parseDocEntryId(existing)?.kind === wanted
      })
      if (stale.length > 0) {
        options.report?.('Removing entries that have gone', { done: 0, total: stale.length })
        await writer.deleteByPaths(index, stale)
      }
      options.report?.('Writing', { done: 0, total: documents.length })
      if (documents.length > 0) await writer.upsert(index, documents)

      // Every entry's hash as it now stands in the store; a partial run keeps the other kind's.
      const hashes: Record<string, string> = {}
      if (sameModel && previous !== undefined) {
        for (const [id, hash] of Object.entries(previous.hashes)) {
          if (wanted !== undefined && parseDocEntryId(id)?.kind !== wanted && inStore.has(id)) hashes[id] = hash
        }
      }
      for (const entry of entries) hashes[entry.id] = hashOf(entry.text)
      await fs.mkdir(path.dirname(docsEntriesPath(index, search.id)), { recursive: true })
      await fs.writeFile(docsEntriesPath(index, search.id), JSON.stringify({ model: modelKey, hashes }), 'utf8')

      /*
       * Written only after the store accepted everything. A fingerprint saved before the
       * write would make a failed run look successful, and nothing would retry it.
       */
      await fs.mkdir(path.dirname(docsFingerprintPath(index, search.id, wanted)), {
        recursive: true,
      })
      await fs.writeFile(
        docsFingerprintPath(index, search.id, wanted),
        JSON.stringify({ fingerprint, indexedAt: Date.now(), count: documents.length }),
        'utf8',
      )

      return { indexed: entries.length, embedded: documents.length, index }
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) }
    } finally {
      await release?.().catch(() => undefined)
    }
  }

  /**
   * Runs a query by hand, through the same code path the model uses.
   *
   * Deliberately the *same* path rather than a simplified one. A panel that approximated the
   * real search would prove something, just not the thing being debugged — the whole reason
   * `runDocsSearch` was split out of the tool is so this cannot drift from it.
   */
  async function handleSearchProbe(query: string, target: ProbeTarget): Promise<void> {
    try {
      const { config } = await configManager.load()
      const search = await resolveSearch(config)
      const embedder = await resolveEmbedder(config)

      if (target === 'data') {
        // Runs the tool the model runs, for the reason the mail probe does: a second query path
        // could disagree with the real one and would be believed.
        const datasets = config.datasets ?? []
        const collection = datasetCollectionName(config)
        const dataSearch = await resolveDatasetSearch(config)
        const tool = createSearchDataTool({
          load: async () =>
            Promise.all(
              datasets.map(async (dataset) => ({
                id: dataset.id,
                name: dataset.name,
                records: await new DatasetStore(storageDir, dataset.id).load(),
              })),
            ),
          ...(collection !== undefined && dataSearch !== undefined && embedder !== undefined
            ? { semantic: { searcher: dataSearch.searcher, embedder, collection } }
            : {}),
        })
        const result = await tool.execute({ query, limit: 25 }, {} as ToolExecutionContext)
        post({
          type: 'searchProbe',
          target,
          query,
          text: result.content,
          ...(result.isError === true ? { error: 'The search failed.' } : {}),
        })
        return
      }

      if (target === 'mail') {
        /*
         * Runs the tool the model runs, not a re-implementation of it.
         *
         * The whole value of a hand-run search is that it shows what the assistant would get. A
         * second query path here - however similar - could disagree with the real one, and would
         * be believed.
         */
        const collection = mailCollectionName(config)
        const mailSearch = await resolveMailSearch(config)
        const tool = createSearchMailTool({
          loadRecords: () => mailStore.load(),
          loadBackfill: () => mailStore.loadBackfillState(),
          ...(collection !== undefined && mailSearch !== undefined && embedder !== undefined
            ? { semantic: { searcher: mailSearch.searcher, embedder, collection } }
            : {}),
        })
        const result = await tool.execute({ query, limit: 25 }, {} as ToolExecutionContext)
        post({
          type: 'searchProbe',
          target,
          query,
          text: result.content,
          ...(result.isError === true ? { error: 'The search failed.' } : {}),
        })
        return
      }

      if (target === 'teamSkills') {
        /*
         * "Can this machine see the team's skills, and whose?" — answered in one click.
         *
         * Reported as "search team skills is dead, other people couldn't see the team skills",
         * with nothing on screen able to say which of several independent things was wrong:
         * this machine's alias, its connection, its embedder, the cluster refusing the name, or
         * simply nobody having published under it. So this says each of them.
         *
         * The bottom half is the real tool's own output — never a re-implementation, for the
         * reason the mail probe gives. The top half asks each alias separately, which is exactly
         * what the tool does internally on the way to its first answer, and reports whose skills
         * came back from it: a list with only your own name in it is the answer to "colleagues
         * cannot see mine" read from the other side.
         */
        const resolved = resolveTeamSkills(config, search, embedder)
        if (!('options' in resolved)) {
          post({ type: 'searchProbe', target, query, text: '', error: resolved.reason })
          return
        }
        const { options } = resolved
        const lines = [
          `This machine searches ${options.collections.join(' → ')}` +
            (options.owner !== undefined ? `, as ${options.owner}.` : '.'),
        ]
        for (const alias of options.collections) {
          try {
            const found = await searchTeamSkills({ ...options, collections: [alias] }, query, 10)
            if (found.hits.length === 0) {
              lines.push(`- ${alias}: answers, but nobody has published under this name yet.`)
              continue
            }
            const owners = [...new Set(found.hits.map((hit) => (hit.isMine ? 'you' : (hit.owner ?? 'unknown owner'))))]
            lines.push(`- ${alias}: ${String(found.hits.length)} nearest skill(s), from ${owners.join(', ')}.`)
          } catch (error) {
            lines.push(`- ${alias}: ${error instanceof Error ? error.message : String(error)}`)
          }
        }
        const tool = createSearchTeamSkillsTool({ ...options, observer: searchLog, ...withReranking('teamSkills') })
        const result = await tool.execute({ query }, {} as ToolExecutionContext)
        post({
          type: 'searchProbe',
          target,
          query,
          text: [...lines, '', 'What the assistant gets:', '', result.content].join('\n'),
          ...(result.isError === true ? { error: 'The search failed.' } : {}),
        })
        return
      }

      if (target === 'codebase') {
        const index = codebaseIndexName(config)
        if (search === undefined || embedder === undefined || index === undefined) {
          post({
            type: 'searchProbe',
            target,
            query,
            text: '',
            error:
              'Searching the codebase needs a connection, an embedding model and an indexed workspace.',
          })
          return
        }
        const tool = createSearchCodebaseTool({
          searcher: search.searcher,
          embedder,
          index,
          connectionLabel: search.store.label,
          observer: searchLog,
          ...withReranking('codebase'),
        })
        const result = await tool.execute({ query }, {} as ToolExecutionContext)
        post({
          type: 'searchProbe',
          target,
          query,
          text: result.content,
          ...(result.isError === true ? { error: 'The search failed.' } : {}),
        })
        return
      }

      /*
       * Built with the dispatcher forced on, so the probe searches the catalogue as it would
       * be *used*. With it off nothing is dispatch-only and the probe would report an empty
       * corpus, which says nothing about whether the index works.
       */
      const registry = currentToolRegistry(undefined, undefined, undefined, undefined, true)
      const docsIndex = docsIndexName(config)
      const tool = createSearchDocsTool({
        listTools: () => registry.list(),
        listSkills: () => skills,
        currentProject: currentProjectNames,
          defaultScope: defaultSearchScope,
        ...(search !== undefined && embedder !== undefined && docsIndex !== undefined
          ? { retrieval: { searcher: search.searcher, embedder, index: docsIndex } }
          : {}),
        observer: searchLog,
        ...withReranking('docs'),
      })
      const result = await tool.execute({ query }, {} as ToolExecutionContext)
      post({
        type: 'searchProbe',
        target,
        query,
        text: result.content,
        ...(result.isError === true ? { error: 'The search failed.' } : {}),
      })
    } catch (error) {
      post({
        type: 'searchProbe',
        target,
        query,
        text: '',
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Empties the documentation index.
   *
   * Done with the writer's own `listPaths` + `deleteByPaths` rather than a new drop-collection
   * method: every backend already has to support both for stale-entry reconciliation, so this
   * needs nothing added to `VectorIndexWriter` and works the same on whatever is configured.
   * The collection is left in place — deleting it would take its mapping and vector width
   * with it, and the next index would have to guess them again.
   *
   * The fingerprint file goes too. Without that the automatic reindex would compare the corpus
   * against a hash that still matches, decide nothing had changed, and leave the index empty
   * indefinitely.
   */
  /**
   * Copies this workspace's index out of another store into the active one.
   *
   * Exists so switching backend does not mean paying to re-embed a whole repository. The
   * safety condition — that both sides were embedded by the same model, at the same width,
   * with the same chunking — is read from the *source's* manifest, which the indexer already
   * writes for its own diffing. Mixing embeddings would produce confident, plausible, wrong
   * neighbours with no error anywhere, which is why this refuses rather than warns.
   *
   * The manifest is copied across on success, so the destination inherits an accurate record
   * of what it now contains and the next incremental index does the right thing.
   */
  async function handleSyncVectorStore(fromId: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const target = await resolveSearch(config)
      const source = config.vectorStores?.[fromId]
      if (target === undefined || source === undefined) {
        post({ type: 'storeSync', running: false, error: 'Choose a search connection first.' })
        return
      }
      if (fromId === target.id) {
        post({
          type: 'storeSync',
          running: false,
          error: 'That is the store you are already using.',
        })
        return
      }

      const index = codebaseIndexName(config)
      const embedder = await resolveEmbedder(config)
      if (index === undefined || embedder === undefined) {
        post({
          type: 'storeSync',
          running: false,
          error: 'Configure an embedding model in Settings → Search first.',
        })
        return
      }

      post({ type: 'storeSync', running: true, fromLabel: source.label })

      const sourcePath = manifestPath(index, fromId)
      const manifest = await fs
        .readFile(sourcePath, 'utf8')
        .then((raw) => JSON.parse(raw) as IndexManifest)
        .catch(() => undefined)

      const result = await syncVectorStores({
        from: createVectorIndexWriter(
          httpClient,
          source,
          await vectorStoreConnectionFor(source, fromId),
        ),
        to: createVectorIndexWriter(
          httpClient,
          target.store,
          await vectorStoreConnectionFor(target.store, target.id),
        ),
        collection: index,
        manifest,
        current: { model: embedder.model, dimensions: embedder.dimensions },
        onProgress: (progress) =>
          post({
            type: 'storeSync',
            running: true,
            copied: progress.copied,
            fromLabel: source.label,
          }),
      })

      // The destination inherits the record of what it now holds, so the next incremental
      // index diffs against the truth rather than re-embedding everything.
      if (manifest !== undefined) {
        const targetPath = manifestPath(index, target.id)
        await fs.mkdir(path.dirname(targetPath), { recursive: true })
        await fs.writeFile(targetPath, JSON.stringify(manifest), 'utf8')
      }

      post({ type: 'storeSync', running: false, copied: result.copied, fromLabel: source.label })
    } catch (error) {
      post({
        type: 'storeSync',
        running: false,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Installs what a Python tool needs, from the button beside it. The button is the approval: the
   * user pressed it next to the package names, and the result says what happened.
   */
  async function handleInstallPythonPackages(packages: readonly string[]): Promise<void> {
    const list = [...new Set(packages.map((entry) => entry.trim()).filter((entry) => entry.length > 0))]
    post({ type: 'pythonInstall', running: true, packages: list })
    try {
      const result = await python.installPackages(list)
      await postPython()
      post({
        type: 'pythonInstall',
        running: false,
        packages: list,
        installed: result.installed,
        ...(result.error !== undefined ? { error: result.error } : {}),
      })
    } catch (error) {
      post({ type: 'pythonInstall', running: false, packages: list, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /** What Settings → Project shows: the name, where it came from, and what it decides. */
  async function postProject(): Promise<void> {
    const { config } = await configManager.load()
    const configured = configuredProjectName(config)
    const author = indexOwner(config)
    const index = codebaseIndexName(config)
    const skillsIndex = skillsIndexName(config)
    const docsIndex = docsIndexName(config)
    const ownerConfigured = config.identity?.owner?.trim()
    let loginName: string | undefined
    try {
      loginName = os.userInfo().username
    } catch {
      loginName = undefined
    }
    const storeKind = config.activeVectorStoreId !== undefined ? config.vectorStores?.[config.activeVectorStoreId]?.kind : undefined
    const prefix = config.embedder?.indexPrefix?.trim()
    post({
      type: 'project',
      hasWorkspace: workspaceRoot !== undefined,
      ...(configured !== undefined ? { configured } : {}),
      ...(workspaceRoot !== undefined ? { folder: path.basename(workspaceRoot) } : {}),
      ...(author !== undefined ? { author } : {}),
      ...(index !== undefined ? { indexName: index } : {}),
      ...(ownerConfigured !== undefined && ownerConfigured.length > 0 ? { ownerConfigured } : {}),
      ...(loginName !== undefined ? { loginName } : {}),
      ...(prefix !== undefined && prefix.length > 0 ? { indexPrefix: prefix } : {}),
      defaultIndexPrefix: DEFAULT_INDEX_PREFIX,
      indexNameIsCustom: (config.embedder?.indexName?.trim().length ?? 0) > 0,
      ...(skillsIndex !== undefined ? { skillsIndexName: skillsIndex } : {}),
      ...(docsIndex !== undefined ? { docsIndexName: docsIndex } : {}),
      codeAliases: codebaseAliases(config),
      ...(storeKind !== undefined ? { storeKind } : {}),
      searchScope: config.project?.searchScope ?? 'project',
    })
  }

  /**
   * Settings → Project's shared names: the author and the index names and team aliases.
   *
   * Each field is three-valued (absent: leave it; empty: clear it; otherwise: set it), so the
   * author box can be saved without touching the aliases and the other way round. The embedder
   * block is carried forward rather than rebuilt, for the reason `handleSaveEmbedder` records.
   */
  async function handleSaveProjectNaming(input: {
    owner?: string | undefined
    indexPrefix?: string | undefined
    indexName?: string | undefined
    indexAliases?: string[] | undefined
  }): Promise<void> {
    try {
      const { config: current } = await configManager.load()
      const patch: Record<string, unknown> = {}

      if (input.owner !== undefined) {
        const owner = input.owner.trim()
        const identity: Record<string, unknown> = { ...(current.identity ?? {}) }
        if (owner.length > 0) {
          const parsed = identityConfigSchema.safeParse({ owner })
          if (!parsed.success) {
            post({ type: 'error', message: `Author not saved: ${parsed.error.issues[0]?.message ?? 'invalid'}.` })
            return
          }
          identity['owner'] = owner
        } else {
          delete identity['owner']
        }
        patch['identity'] = identity
      }

      if (input.indexPrefix !== undefined || input.indexName !== undefined || input.indexAliases !== undefined) {
        const embedder: Record<string, unknown> = { ...(current.embedder ?? {}) }
        const put = (key: string, value: string | undefined): void => {
          if (value === undefined) return
          if (value.trim().length > 0) embedder[key] = value.trim()
          else delete embedder[key]
        }
        if (input.indexPrefix !== undefined && input.indexPrefix.trim().length > 0) {
          const problem = aliasProblem(input.indexPrefix.trim())
          if (problem !== undefined) {
            post({ type: 'error', message: `Index prefix not saved: ${problem}` })
            return
          }
        }
        put('indexPrefix', input.indexPrefix)
        put('indexName', input.indexName)
        if (input.indexAliases !== undefined) {
          const problem = input.indexAliases.map(aliasProblem).find((entry) => entry !== undefined)
          if (problem !== undefined) {
            post({ type: 'error', message: `Team alias not saved: ${problem}` })
            return
          }
          const { primary, rest } = aliasFields(input.indexAliases)
          if (primary !== undefined) embedder['indexAlias'] = primary
          else delete embedder['indexAlias']
          if (rest !== undefined) embedder['indexAliases'] = rest
          else delete embedder['indexAliases']
        }
        patch['embedder'] = embedder
      }

      if (Object.keys(patch).length === 0) return
      await configManager.save('user', patch as never)
      await loadSettings()
      const { config } = await configManager.load()
      await postEmbedder(config)
      await postProject()
      if (patch['embedder'] !== undefined) scheduleDocsReindex('index names changed')
      post({ type: 'embedderSaved' })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleSaveProjectSearchScope(scope: 'project' | 'author' | 'all'): Promise<void> {
    try {
      const { config } = await configManager.load()
      // 'project' is the default, so it is stored as absence: the config stays sparse.
      const { searchScope: _previous, ...rest } = config.project ?? {}
      void _previous
      const next = { ...rest, ...(scope !== 'project' ? { searchScope: scope } : {}) }
      await configManager.saveForWorkspace({ project: Object.keys(next).length > 0 ? next : undefined })
      await loadSettings()
      await postProject()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleSaveProjectName(name: string): Promise<void> {
    try {
      const trimmed = name.trim()
      if (trimmed.length > 0) {
        const parsed = projectConfigSchema.safeParse({ name: trimmed })
        if (!parsed.success) {
          post({ type: 'error', message: `"${trimmed}" cannot be a project name: ${parsed.error.issues[0]?.message ?? 'invalid'}.` })
          return
        }
      }
      // Saved for this project only; a blank box goes back to the folder name. The rest of the
      // project block — the search scope — is carried, since a per-project key saves as a whole.
      const { config } = await configManager.load()
      const { name: _previous, ...rest } = config.project ?? {}
      void _previous
      const next = { ...rest, ...(trimmed.length > 0 ? { name: trimmed } : {}) }
      await configManager.saveForWorkspace({ project: Object.keys(next).length > 0 ? next : undefined })
      await loadSettings()
      await postProject()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Uploads one file to the bucket folder marked for publishing, if there is one. */
  async function uploadToPublishFolder(kind: 'skills' | 'tools', relative: string, contents: string): Promise<boolean> {
    const mirrors = kind === 'skills' ? cachedSkillMirrors : cachedToolMirrors
    const marked = mirrors.find((mirror) => mirror.enabled === true && mirror.publish === true)
    if (marked === undefined) return false
    const target = targetById(cachedS3, marked.connectionId)
    if (target === undefined || target.readOnly === true) return false
    await uploadToS3({
      target,
      ...(marked.prefix !== undefined ? { prefix: marked.prefix } : {}),
      relative,
      contents: Buffer.from(contents, 'utf8'),
    })
    return true
  }

  /**
   * Who first added each file under a folder, from git — evidence for a label, never a label.
   *
   * One `git log` for the folder: newest first, so the last author seen for a path is the one who
   * added it. Absent when the folder is outside the repository, git is missing, or the file was
   * never committed. The name is git's, which may not match `identity.owner`; it is offered for the
   * user to confirm, which is exactly why it is only offered.
   */
  async function gitFirstAuthors(folder: string): Promise<Map<string, string>> {
    const found = new Map<string, string>()
    if (workspaceRoot === undefined) return found
    const root = workspaceRoot
    const relative = path.relative(root, folder)
    if (relative.startsWith('..') || path.isAbsolute(relative)) return found
    const output = await new Promise<string>((resolve) => {
      const child = spawn('git', ['-c', 'core.quotePath=false', 'log', '--diff-filter=A', '--relative', '--format=@@%an', '--name-only', '--', relative.length > 0 ? relative : '.'], {
        cwd: root,
        windowsHide: true,
      })
      let text = ''
      child.stdout.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')))
      child.on('error', () => resolve(''))
      child.on('close', () => resolve(text))
    })
    let author: string | undefined
    for (const line of output.split(/\r?\n/)) {
      if (line.startsWith('@@')) author = line.slice(2).trim()
      else if (line.trim().length > 0 && author !== undefined && author.length > 0) {
        found.set(normalizeForComparison(path.resolve(root, line.trim())), author)
      }
    }
    return found
  }

  /**
   * Labels skills and tools that are missing a label — without guessing.
   *
   * ## Why it asks
   *
   * The files are mixed: a colleague's copied in, another team's synced from the shared bucket,
   * older ones from before labels existed. Whoever runs this is not evidence of who wrote any of
   * them, and a wrong label is worse than none — it would sort another team's skill into this
   * project, credit the wrong person, and in the bucket spread to everyone on the next sync. An
   * unlabelled file still loads, works and is found by project-scoped searches.
   *
   * So only facts are automatic: the version (1) and the time the file last changed. Author and
   * project are written only to the rows the user ticked, with the values they chose, and evidence
   * is offered where there is some — the git author who added the file, or the team skills index
   * holding the same text under a colleague's name.
   *
   * The bucket folder is untouched unless a row is ticked: every change there is uploaded, and a
   * file other people depend on should not change because somebody tidied their own.
   *
   * An approved tool keeps its approval — see `repinApproval`. Other machines ask once for the
   * labelled version, because their pins are theirs.
   */
  async function handleProjectStamp(
    apply: boolean,
    labels: readonly { filePath: string; author?: string | undefined; project?: string | undefined }[] = [],
  ): Promise<void> {
    try {
      const { config } = await configManager.load()
      const ours = (dirs: (string | undefined)[]): string[] =>
        dirs.filter((dir, index): dir is string => dir !== undefined && dirs.findIndex((other) => samePath(other, dir)) === index)
      const skillFolders = ours([skillsDir, localSkillsDir])
      const folders = pythonFolders(config)
      const localTools = localToolsDir(config)
      const toolFolders = ours([folders.toolsDir ?? localTools, localTools])

      interface Candidate {
        entry: ProjectStampEntry
        source: string
        folder: string
        relative: string
      }
      const candidates: Candidate[] = []
      const consider = async (kind: 'skill' | 'tool', name: string, filePath: string, folder: string, location: 'project' | 'bucket'): Promise<void> => {
        const source = await fs.readFile(filePath, 'utf8')
        const missing = missingAttribution(kind, source)
        if (missing.length === 0) return
        if (kind === 'skill' && !/^---\r?\n/.test(source)) return
        const current = readAttribution(kind, source)
        const modified = (await fs.stat(filePath)).mtime
        const automatic = {
          ...(missing.includes('version') ? { version: 1 } : {}),
          ...(missing.includes('updated') ? { updated: attributionTimestamp(modified) } : {}),
        }
        const approved = kind === 'tool' ? await isApprovedSource(folder, name, source) : undefined
        candidates.push({
          entry: {
            kind,
            name,
            filePath,
            location,
            current: {
              ...(current.author !== undefined ? { author: current.author } : {}),
              ...(current.project !== undefined ? { project: current.project } : {}),
            },
            automatic,
            needsLabels: missing.includes('author') || missing.includes('project'),
            ...(approved !== undefined ? { approved } : {}),
          },
          source,
          folder,
          relative: path.relative(folder, filePath).split(path.sep).join('/'),
        })
      }

      for (const folder of skillFolders) {
        const location = samePath(folder, localSkillsDir) ? 'project' : 'bucket'
        const loaded = await loadSkills([folder]).catch(() => ({ skills: [] as Skill[] }))
        for (const skill of loaded.skills) await consider('skill', skill.name, skill.filePath, folder, location)
      }
      for (const folder of toolFolders) {
        const location = samePath(folder, localTools) ? 'project' : 'bucket'
        const entries = await fs.readdir(folder).catch(() => [] as string[])
        for (const entry of entries) {
          if (entry.startsWith('.') || !entry.endsWith('.py')) continue
          const name = entry.slice(0, -3)
          if (!isValidToolName(name)) continue
          await consider('tool', name, path.join(folder, entry), folder, location)
        }
      }
      const readOnly = skills.filter((skill) => skill.sourceDir !== undefined && !skillFolders.some((folder) => samePath(folder, skill.sourceDir))).length

      if (!apply) {
        // Evidence, gathered only for the preview: it is offered, never applied by itself.
        const gitAuthors = new Map<string, string>()
        for (const folder of [...skillFolders, ...toolFolders]) {
          for (const [file, author] of await gitFirstAuthors(folder)) gitAuthors.set(file, author)
        }
        const search = await resolveSearch(config).catch(() => undefined)
        const embedder = await resolveEmbedder(config).catch(() => undefined)
        const team = resolveTeamSkills(config, search, embedder)
        for (const candidate of candidates) {
          if (!candidate.entry.needsLabels) continue
          if (candidate.entry.kind === 'skill' && 'options' in team) {
            try {
              const skill = (await loadSkills([candidate.folder])).skills.find((each) => each.name === candidate.entry.name)
              const text = skill === undefined ? undefined : teamSkillText(skill, candidate.source)
              const same = (await findTeamSkillsNamed(team.options, candidate.entry.name)).find(
                (hit) => text !== undefined && hit.text === text && (hit.owner !== undefined || hit.project !== undefined),
              )
              if (same !== undefined) {
                candidate.entry.suggestion = {
                  ...(same.owner !== undefined ? { author: same.owner } : {}),
                  ...(same.project !== undefined ? { project: same.project } : {}),
                  source: 'the team skills index holds this exact text under that name',
                }
                continue
              }
            } catch {
              // No team index to ask: no suggestion from it.
            }
          }
          const gitAuthor = gitAuthors.get(normalizeForComparison(path.resolve(candidate.entry.filePath)))
          if (gitAuthor !== undefined) {
            candidate.entry.suggestion = { author: gitAuthor, source: 'git: the commit that added this file' }
          }
        }
        post({
          type: 'projectStamp',
          running: false,
          entries: candidates.map((candidate) => candidate.entry),
          readOnly,
          ...(candidates.length === 0 ? { note: 'Every skill and tool here is already labelled.' } : {}),
        })
        return
      }

      post({ type: 'projectStamp', running: true, entries: candidates.map((candidate) => candidate.entry) })
      let written = 0
      let uploaded = 0
      const failed: string[] = []
      for (const candidate of candidates) {
        const chosen = labels.find((label) => samePath(label.filePath, candidate.entry.filePath))
        // Other people's files in the bucket change only when somebody chose to change them.
        if (candidate.entry.location === 'bucket' && chosen === undefined) continue
        const values: Attribution = { ...candidate.entry.automatic }
        if (chosen !== undefined) {
          const author = chosen.author?.trim()
          const project = chosen.project?.trim()
          if (candidate.entry.current.author === undefined && author !== undefined && author.length > 0) values.author = author
          if (candidate.entry.current.project === undefined && project !== undefined && project.length > 0) values.project = project
        }
        if (Object.keys(values).length === 0) continue
        try {
          const next = fillAttribution(candidate.entry.kind, candidate.source, values)
          if (next === candidate.source) continue
          await fs.writeFile(candidate.entry.filePath, next, 'utf8')
          written += 1
          if (candidate.entry.kind === 'tool' && candidate.entry.approved === true) {
            await repinApproval(candidate.folder, candidate.entry.name, candidate.source, next)
          }
          // Only a file in the bucket's own folder goes up; a project file is uploaded by the
          // separate, deliberate "Upload all existing" button.
          if (candidate.entry.location === 'bucket') {
            if (await uploadToPublishFolder(candidate.entry.kind === 'skill' ? 'skills' : 'tools', candidate.relative, next)) uploaded += 1
          }
        } catch (error) {
          failed.push(`${candidate.entry.name}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
      await refreshSkills()
      await python.refresh()
      await postPython()
      post({ type: 'projectStamp', running: false, entries: [], done: { written, uploaded, failed } })
    } catch (error) {
      post({ type: 'projectStamp', running: false, entries: [], error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Previews or carries out the move of this project's indexes to their project-prefixed names.
   *
   * `rag/renameIndexes.ts` has the reasoning. Here: only derived names move (a typed one is the
   * user's), only indexes that actually hold something are offered, and the preview is computed
   * against the cluster rather than assumed, so it names exactly what the button will copy.
   */
  async function handleIndexRenames(apply: boolean): Promise<void> {
    try {
      const { config } = await configManager.load()
      if (configuredProjectName(config) === undefined) {
        post({ type: 'indexRenames', running: false, plans: [], note: 'Set a project name first — until then index names do not change.' })
        return
      }
      const search = await resolveSearch(config)
      if (search === undefined) {
        post({ type: 'indexRenames', running: false, plans: [], note: 'No search connection is configured, so there are no indexes to rename.' })
        return
      }
      const writer = createVectorIndexWriter(httpClient, search.store, await vectorStoreConnectionFor(search.store, search.id))
      const candidates = planIndexRenames({
        codebase: { legacy: codebaseIndexName(config, false), current: codebaseIndexName(config) },
        docs: { legacy: docsIndexName(config, false), current: docsIndexName(config) },
        skills: { legacy: skillsIndexName(config, false), current: skillsIndexName(config) },
      })
      const plans: IndexRename[] = []
      for (const plan of candidates) {
        if (await hasDocuments(writer, plan.from)) plans.push(plan)
      }
      const store = search.store.label ?? search.id
      if (!apply || plans.length === 0) {
        post({
          type: 'indexRenames',
          running: false,
          plans,
          store,
          ...(plans.length === 0 ? { note: 'Nothing to rename: no index exists under the old names.' } : {}),
        })
        return
      }
      const embedder = await resolveEmbedder(config)
      if (embedder === undefined) {
        post({ type: 'indexRenames', running: false, plans, store, error: 'Configure an embedding model in Settings → Search first.' })
        return
      }

      const project = projectName(config, workspaceRoot)
      const done: { kind: string; from: string; to: string; copied: number }[] = []
      for (const plan of plans) {
        const copied = await copyIndex({
          writer,
          from: plan.from,
          to: plan.to,
          dimensions: embedder.dimensions,
          project,
          aliases: plan.kind === 'codebase' ? codebaseAliases(config) : plan.kind === 'skills' ? skillAliases(config) : [],
          onProgress: (count) => post({ type: 'indexRenames', running: true, plans, store, current: plan.to, copied: count }),
        })
        await copyBookkeeping(path.join(manifestsRoot, 'index-manifests'), plan.from, plan.to, search.id)
        done.push({ ...plan, copied })
      }
      post({ type: 'indexRenames', running: false, plans: [], store, done })
    } catch (error) {
      post({ type: 'indexRenames', running: false, plans: [], error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Before a codebase index run: if a project name has just renamed this index, copy the old one
   * across instead of letting the run embed the whole repository again. Nothing to do when the new
   * index already has a manifest, or the old one never existed.
   */
  async function carryOverRenamedCodebaseIndex(
    config: LightCodeConfig,
    search: { store: VectorStoreConfig; id: string },
    dimensions: number,
  ): Promise<void> {
    const current = codebaseIndexName(config)
    const legacy = codebaseIndexName(config, false)
    if (current === undefined || legacy === undefined || current === legacy) return
    const exists = async (file: string): Promise<boolean> => fs.stat(file).then(() => true, () => false)
    if (await exists(manifestPath(current, search.id))) return
    if (!(await exists(manifestPath(legacy, search.id)))) return
    const writer = createVectorIndexWriter(httpClient, search.store, await vectorStoreConnectionFor(search.store, search.id))
    if (!(await hasDocuments(writer, legacy))) return
    post({ type: 'indexRenames', running: true, plans: [{ kind: 'codebase', from: legacy, to: current }], current, copied: 0 })
    const copied = await copyIndex({
      writer,
      from: legacy,
      to: current,
      dimensions,
      project: projectName(config, workspaceRoot),
      aliases: codebaseAliases(config),
    })
    await copyBookkeeping(path.join(manifestsRoot, 'index-manifests'), legacy, current, search.id)
    post({ type: 'indexRenames', running: false, plans: [], done: [{ kind: 'codebase', from: legacy, to: current, copied }] })
    logger.info(`copied ${String(copied)} chunks from ${legacy} to ${current} rather than re-embedding them`)
  }

  /**
   * Empties the codebase index and forgets what was written.
   *
   * **The manifest goes with the vectors, and that ordering is the whole point.** The indexer
   * decides what to embed by diffing the workspace against that manifest, so clearing the
   * collection while leaving it behind produces the worst state available: an empty index that
   * believes it is complete, and an Index button that reports "nothing changed" for ever. Keyed
   * by `index@storeId` for the reason recorded next to `manifestKey`.
   */
  async function handleClearCodebaseIndex(): Promise<void> {
    const { config } = await configManager.load()
    const index = codebaseIndexName(config)
    const search = await resolveSearch(config)

    if (index === undefined || search === undefined) {
      post({ type: 'indexResult', error: 'Choose a search connection in Settings → Search first.' })
      return
    }

    const signal = beginIndexing('codebase')
    reportIndexing('codebase', 'Finding what is indexed')
    try {
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      const paths = await writer.listPaths(index, { signal })
      await deleteInBatches(
        writer,
        index,
        paths,
        (done, total) => reportIndexing('codebase', 'Removing', { done, total }),
        signal,
      )
      await fs.rm(manifestPath(index, search.id), { force: true })
      post({
        type: 'indexResult',
        result: {
          filesIndexed: 0,
          filesSkipped: 0,
          filesRemoved: paths.length,
          chunksWritten: 0,
          skipReasons: {},
        },
      })
      reportIndexing('codebase', 'Finished', {
        detail: `Removed ${String(paths.length)} chunk(s).`,
        running: false,
      })
      logger.info(`cleared codebase index "${index}"`)
    } catch (error) {
      const stopped = signal.aborted
      const detail = stopped ? 'Stopped.' : error instanceof Error ? error.message : String(error)
      post({ type: 'indexResult', error: detail })
      reportIndexing('codebase', stopped ? 'Stopped' : 'Failed', { detail, running: false })
    } finally {
      endIndexing('codebase')
    }
  }

  async function handleClearDocsIndex(kind?: DocEntryKind): Promise<void> {
    const { config } = await configManager.load()
    const index = docsIndexName(config)
    const search = await resolveSearch(config)

    if (index === undefined || search === undefined) {
      post({ type: 'docsIndexed', error: 'Choose a search connection in Settings → Search first.' })
      return
    }

    try {
      const writer = createVectorIndexWriter(
        httpClient,
        search.store,
        await vectorStoreConnectionFor(search.store, search.id),
      )
      /*
       * Filtered by kind, exactly as the stale sweep in `indexDocs` is.
       *
       * Tools and skills share one collection, so a Clear button on the Tools tab that deleted
       * every entry would take every skill with it - the same defect `rag/partialIndex.test.ts`
       * exists to prevent, arriving through the other door.
       */
      const all = await writer.listPaths(index)
      const existing =
        kind === undefined ? all : all.filter((id) => parseDocEntryId(id)?.kind === kind)
      if (existing.length > 0) await writer.deleteByPaths(index, existing)
      /*
       * The full fingerprint always goes, plus this kind's own.
       *
       * A scoped clear leaves the *other* kind's fingerprint alone - it is still accurate - but
       * the unscoped one now describes a corpus that is only half present, so keeping it would
       * make a later full run decide there was nothing to do.
       */
      await Promise.all(
        [undefined, ...(kind === undefined ? (['tool', 'skill'] as const) : [kind])].map((each) =>
          fs.rm(docsFingerprintPath(index, search.id, each), { force: true }),
        ),
      )
      post({ type: 'docsIndexed', indexed: 0, index })
      logger.info(`cleared ${String(existing.length)} documentation entries from "${index}"`)
    } catch (error) {
      post({ type: 'docsIndexed', error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * The button in the Tools and Skills tabs.
   *
   * Reported under the kind that was asked for, so the bar appears on the tab the button was
   * pressed on. Before this it reported nothing at all: pressing Reindex changed a label to
   * "Indexing..." and then, some seconds later, back again - which on a slow embedding endpoint
   * is indistinguishable from a button that does not work.
   */
  async function handleIndexDocs(kind?: DocEntryKind): Promise<void> {
    const reportKind: IndexingKind = kind === 'skill' ? 'skills' : 'tools'
    const signal = beginIndexing(reportKind)
    reportIndexing(reportKind, 'Starting')
    const outcome = await indexDocs({
      force: true,
      signal,
      report: (phase, extra) => reportIndexing(reportKind, phase, extra ?? {}),
      ...(kind === undefined ? {} : { kind }),
    })
    reportIndexing(reportKind, outcome.error === undefined ? 'Finished' : 'Failed', {
      running: false,
      ...(outcome.error !== undefined
        ? { detail: outcome.error }
        : outcome.indexed !== undefined
          ? { detail: `${String(outcome.indexed)} entr(ies) indexed.` }
          : {}),
    })
    endIndexing(reportKind)
    await noteDocsOutcome(outcome, kind === 'skill' ? 'reindexing skills (button)' : kind === 'tool' ? 'reindexing tools (button)' : 'reindexing (button)')
    post({
      type: 'docsIndexed',
      ...(kind === undefined ? {} : { kind }),
      ...(outcome.indexed !== undefined ? { indexed: outcome.indexed } : {}),
      ...(outcome.index !== undefined ? { index: outcome.index } : {}),
      ...(outcome.error !== undefined ? { error: outcome.error } : {}),
    })
  }

  let docsReindexTimer: ReturnType<typeof setTimeout> | undefined
  let docsReindexRunning = false

  /**
   * Reindexes the documentation after the catalogue changes, without being asked.
   *
   * **Debounced, because the triggers arrive in bursts.** Opening the panel connects every
   * MCP server and each one fires a state change; a skill written by the model fires another.
   * A few seconds of quiet coalesces those into a single run.
   *
   * Quiet when it works: a notification every time a server reconnected would be worse than the staleness it fixes,
   * and the fingerprint means the common case does no work at all. **Not quiet when it fails** (reported: "if its
   * broken behind, user should know about it") - `noteDocsOutcome` records it for every window, shows it, and retries
   * by itself (1, 5, 15 minutes, then hourly) instead of waiting for the next change to come along.
   */
  function scheduleDocsReindex(reason: string): void {
    if (docsReindexTimer !== undefined) clearTimeout(docsReindexTimer)
    docsReindexTimer = setTimeout(() => {
      docsReindexTimer = undefined
      if (docsReindexRunning) {
        // A run is already in flight. Queue behind it rather than embedding the same corpus
        // twice concurrently and racing over which result lands last.
        scheduleDocsReindex(reason)
        return
      }
      docsReindexRunning = true
      void (async () => {
        try {
          const { config } = await configManager.load()
          /*
           * Only worth doing when the schemas are actually hidden — with the dispatcher off
           * nothing consults this index, so indexing would be pure cost.
           *
           * Read through `dispatcherEnabled`, not `=== true`. This was written when the
           * dispatcher was off by default, and reading the key directly meant that once the
           * default flipped, every user who had never opened the setting had their tools hidden
           * and their documentation never indexed — findable only by the lexical fallback,
           * which is exactly the "it does not pick up my tools" report this came from.
           */
          if (!dispatcherEnabled(config.retrieval)) return
          const outcome = await indexDocs({ force: false })
          await noteDocsOutcome(outcome, reason)
          if (outcome.busy === true) {
            // Another window is doing it; check again once it is likely done, which costs a fingerprint read.
            setTimeout(() => scheduleDocsReindex(reason), 45_000).unref?.()
            return
          }
          if (outcome.notConfigured === true) return
          if (outcome.error !== undefined) {
            logger.warn(`documentation reindex failed (${reason}): ${outcome.error}`)
          } else if (outcome.unchanged !== true) {
            logger.info(
              `documentation reindexed (${reason}): ${String(outcome.embedded ?? 0)} of ${String(outcome.indexed ?? 0)} entries embedded`,
            )
            post({
              type: 'docsIndexed',
              ...(outcome.indexed !== undefined ? { indexed: outcome.indexed } : {}),
              ...(outcome.index !== undefined ? { index: outcome.index } : {}),
            })
          }
        } finally {
          docsReindexRunning = false
        }
      })()
    }, 3_000)
  }

  /*
   * At start: what the last run on this codebase found (any window's), then one check. The check costs a fingerprint
   * read when nothing changed, and catches up after a failure that happened while this window was closed.
   */
  void readDocsHealth().then((health) => {
    if (docsHealth === undefined && health !== undefined) docsHealth = health
    if (docsHealth !== undefined) postDocsHealth()
    scheduleDocsReindex('starting up')
  })
  /*
   * The skill folders are watched from the start. They were watched only once the Skills tab had been opened
   * (`postSkills` arms the watch) - so in Fire Code, where nobody opens it, a skill added by hand, synced from a bucket
   * or the team repository, or written by another chat reached the index only when something else happened to
   * trigger it. That was the "sometimes" in the report. A watched change reloads the skills and reindexes.
   */
  void loadSettings()
    .then(() => refreshSkills())
    .then(() => watchSkillFolders())
    .catch((error: unknown) => logger.warn(`could not watch the skill folders: ${error instanceof Error ? error.message : String(error)}`))

  async function handleStartIndexing(): Promise<void> {
    if (indexingAbort !== undefined) {
      post({ type: 'error', message: 'Indexing is already running.' })
      return
    }
    const { config } = await configManager.load()
    const index = codebaseIndexName(config)
    const search = await resolveSearch(config)
    const embedder = await resolveEmbedder(config)

    if (index === undefined || workspaceRoot === undefined) {
      post({ type: 'error', message: 'Open a folder before indexing.' })
      return
    }
    const root = workspaceRoot
    if (search === undefined) {
      post({ type: 'error', message: 'Choose a search connection in Settings → Search first.' })
      return
    }
    if (embedder === undefined) {
      post({ type: 'error', message: 'Configure an embedding model in Settings → Search first.' })
      return
    }

    indexingAbort = new AbortController()
    try {
      await carryOverRenamedCodebaseIndex(config, search, embedder.dimensions)
    } catch (error) {
      // A failed copy costs an ordinary full index, not the run.
      logger.warn('could not copy the index to its new name; indexing from scratch', String(error))
    }
    const manifestFile = manifestPath(index, search.id)
    const owner = indexOwner(config)
    const project = indexProject(config)
    const aliases = codebaseAliases(config)
    try {
      const manifest = await loadIndexManifest(manifestFile, embedder)
      const isIgnored = await ignoredFilesPredicate()

      const result = await indexWorkspace({
        workspaceRoot: root,
        index,
        embedder,
        // The one place a writer is built. Not reachable from any tool — a user starts this
        // from Settings, which is what keeps the model unable to write to a cluster at all.
        writer: createVectorIndexWriter(
          httpClient,
          search.store,
          await vectorStoreConnectionFor(search.store, search.id),
        ),
        denylist,
        manifest,
        saveManifest: async (next) => {
          await fs.mkdir(path.dirname(manifestFile), { recursive: true })
          await fs.writeFile(manifestFile, JSON.stringify(next), 'utf8')
        },
        ...(isIgnored !== undefined ? { isIgnored } : {}),
        /*
         * Attribution and the shared alias.
         *
         * Each person still writes to their own index — that keeps re-indexing cheap and one
         * person's rebuild from disturbing anyone else. The alias is what makes them
         * searchable together, and the owner is what lets a hit say whose it is.
         */
        ...(owner !== undefined ? { owner } : {}),
        ...(project !== undefined ? { project } : {}),
        alias: aliases,
        onProgress: (progress: IndexProgress) => post({ type: 'indexProgress', progress }),
        signal: indexingAbort.signal,
      })
      post({ type: 'indexResult', result })
    } catch (error) {
      post({
        type: 'indexResult',
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      indexingAbort = undefined
    }
  }

  async function loadIndexManifest(file: string, embedder: Embedder): Promise<IndexManifest> {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8')) as IndexManifest
    } catch {
      // Missing or unreadable both mean "index everything", which is correct and safe —
      // the worst case is re-embedding work that was already done.
      return {
        model: embedder.model,
        dimensions: embedder.dimensions,
        chunkSignature: chunkSignatureFor(undefined),
        files: {},
      }
    }
  }

  /**
   * Brings the Python manager in line with saved settings before its status is shown.
   *
   * Reported: the Python tab said "Dynamic Python tools are off" and listed nothing, with them on.
   * The manager was configured only when a message was sent, settings were saved, or a tool was
   * declined — so a tab opened first after a reload showed the manager's starting state, not the
   * settings. Cheap to repeat: an unchanged environment keeps its worker. Skipped mid-turn, because
   * reconfiguring may restart the worker a turn is using.
   */
  /**
   * The Python tab: what is known at once (approved tools, from disk), then the real status once Python is
   * up. Starting uv and Python can take seconds on a managed machine, and the tab used to wait for both.
   */
  async function showPythonTab(): Promise<void> {
    if (!python.status().ready && !userTurnRunning && runningScheduleId === undefined) {
      const config = await loadSettings()
      if (config.python?.dynamicTools === 'on') await postPython(await python.previewStatus(pythonFolders(config)))
    }
    await configurePythonFromSettings()
    await postPython()
  }

  /**
   * "Check for new team tools": the bucket's tool folders and the team repository, now rather than at the
   * next timer (15 minutes by default), then the tool list reloaded - so a colleague's new tool is offered
   * for approval straight away. Asked for: the approval window did not show soon enough.
   */
  async function handleCheckTeamTools(): Promise<void> {
    const { config } = await configManager.load()
    const bucket = (config.s3?.tools ?? []).some((mirror) => mirror.enabled === true)
    const repo = config.teamRepo?.enabled === true
    if (!bucket && !repo) {
      post({ type: 'teamToolsChecked', ok: false, message: 'No team bucket folder for tools (Settings → S3) and no team repository (Settings → DevOps) is set up here, so there is nothing to pull.' })
      return
    }
    const waitingBefore = new Set(python.status().issues.filter((issue) => issue.recoverable).map((issue) => issue.filePath))
    const notes: string[] = []
    if (bucket) {
      await handleSyncS3('tools')
      if (lastSync.tools !== undefined) notes.push(lastSync.tools)
    }
    if (repo) {
      await handleTeamRepoSync('checked by hand')
      if (teamRepoStatus?.error !== undefined) notes.push(`Team repository: ${teamRepoStatus.error}`)
      else if (teamRepoStatus !== undefined) notes.push(`Team repository: ${String(teamRepoStatus.pulled.length)} file(s) came down.`)
    }
    await configurePythonFromSettings()
    await python.refresh()
    await postPython()
    const waiting = python.status().issues.filter((issue) => issue.recoverable)
    const fresh = waiting.filter((issue) => !waitingBefore.has(issue.filePath))
    const summary =
      fresh.length > 0
        ? `${String(fresh.length)} new tool(s) to review: ${fresh.map((issue) => issue.name).join(', ')}.`
        : waiting.length > 0
          ? `Nothing new; ${String(waiting.length)} tool(s) still waiting for your approval.`
          : 'No new tools waiting for approval.'
    post({ type: 'teamToolsChecked', ok: true, message: [summary, ...notes].join(' ') })
  }

  async function configurePythonFromSettings(): Promise<void> {
    if (userTurnRunning || runningScheduleId !== undefined) return
    const config = await loadSettings()
    await configurePython(config)
  }

  // ---------------------------------------------------------------------------------------------
  // The usage dashboard (Settings -> Usage). See `usage/events.ts` for what is collected, and
  // `usage/auto.ts` for why it starts by itself wherever the team already shares a store.
  // ---------------------------------------------------------------------------------------------

  const usageLog = new UsageLog(storageDir)
  const usageInstance = usageInstanceId(storageDir)
  const usageProfileFile = path.join(storageDir, 'usage-profile.json')
  /** 0.157's record of the import, in the storage folder itself; 0.158 keeps it in `usage/`. */
  const legacyBackfillFile = path.join(storageDir, 'usage-backfill.json')
  const usageDir = path.join(storageDir, 'usage')
  const toolStartedAt = new Map<string, number>()
  let usagePushTimer: ReturnType<typeof setTimeout> | undefined
  let usagePushing: Promise<void> | undefined
  let usageLastProblem: string | undefined

  /** The store collection uses now, automatic or chosen - recomputed by every `loadSettings`. */
  function usageChoice(config: LightCodeConfig): UsageStoreChoice | undefined {
    return chooseUsageStore(config, cachedS3.targets)
  }

  function usageCollecting(): boolean {
    return cachedUsageChoice !== undefined && cachedUsage?.enabled !== false
  }

  /** Fire Code's helper for the shared-folder store, when it is installed and knows the operation. */
  function usageHelper(): UsageHelper | undefined {
    const exe = services.fastFs
    if (exe === undefined || (fastFsOps !== undefined && !fastFsOps.has('usage'))) return undefined
    return (request) => runFastFs(exe, request)
  }

  /** The skill a `read_file` path names, compared the way Windows compares paths. */
  function skillAtPath(requested: string): Skill | undefined {
    const absolute = path.isAbsolute(requested) ? requested : workspaceRoot === undefined ? undefined : path.resolve(workspaceRoot, requested)
    if (absolute === undefined) return undefined
    return skills.find((skill) => samePath(skill.filePath, absolute))
  }

  function noteToolStarted(toolCall: ToolCall): void {
    if (usageCollecting()) toolStartedAt.set(toolCall.id, Date.now())
  }

  /**
   * One event per tool call, plus one per skill it read or copied. Names, times and outcome only:
   * arguments are inspected to *find* the skill and are never stored.
   */
  function recordUsage(toolCall: ToolCall, result: ToolResult): void {
    const started = toolStartedAt.get(toolCall.id)
    toolStartedAt.delete(toolCall.id)
    if (!usageCollecting() || CONTROL_TOOLS.has(toolCall.name)) return
    let name = toolCall.name
    let args: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(toolCall.arguments)
      if (parsed !== null && typeof parsed === 'object') args = parsed as Record<string, unknown>
    } catch {
      // Unparseable arguments still count as a call of the tool.
    }
    // A call through the dispatcher is a use of the tool it dispatched to.
    if (name === 'call_tool' && typeof args['name'] === 'string') {
      name = args['name']
      const inner = args['arguments']
      args = inner !== null && typeof inner === 'object' ? (inner as Record<string, unknown>) : {}
    }
    const user = cachedAttribution.author ?? 'unknown'
    const project = cachedAttribution.project
    const now = Date.now()
    const base = { t: now, u: user, ...(project !== undefined ? { p: project } : {}) }
    const events: UsageEvent[] = []
    const toolAuthor = name.startsWith('py__') ? python.status().tools.find((tool) => tool.name === name.slice(4))?.author : undefined
    events.push({
      ...base,
      k: 'tool',
      n: name,
      ...(toolAuthor !== undefined ? { a: toolAuthor } : {}),
      ...(result.isError === true ? { ok: false as const } : {}),
      ...(started !== undefined ? { d: now - started } : {}),
    })
    let skill: Skill | undefined
    if (name === 'read_file' && typeof args['path'] === 'string') skill = skillAtPath(args['path'])
    if (name === 'use_skill_file' && typeof args['skill'] === 'string') {
      const wanted = args['skill']
      skill = skills.find((each) => each.name === wanted)
    }
    if (skill !== undefined && result.isError !== true) {
      events.push({ ...base, k: 'skill', n: skill.name, ...(skill.author !== undefined ? { a: skill.author } : {}) })
    }
    void Promise.all(events.map((event) => usageLog.append(event)))
      .then(() => scheduleUsagePush())
      .catch((error: unknown) => logger.warn(`usage: could not record: ${String(error)}`))
  }

  /**
   * One request's tokens, for the usage dashboard's "tokens by person" (asked for). Counts and the model only -
   * never the prompt or the reply.
   */
  function recordTokens(model: string, counted: { inputTokens: number; outputTokens: number; cachedTokens?: number; estimated: boolean }): void {
    if (!usageCollecting()) return
    const project = cachedAttribution.project
    const event: UsageEvent = {
      t: Date.now(),
      u: cachedAttribution.author ?? 'unknown',
      ...(project !== undefined ? { p: project } : {}),
      k: 'tokens',
      n: model,
      i: Math.max(0, Math.round(counted.inputTokens)),
      o: Math.max(0, Math.round(counted.outputTokens)),
      ...(counted.cachedTokens !== undefined && counted.cachedTokens > 0 ? { c: Math.round(counted.cachedTokens) } : {}),
      ...(counted.estimated ? { e: 1 as const } : {}),
    }
    void usageLog
      .append(event)
      .then(() => scheduleUsagePush())
      .catch((error: unknown) => logger.warn(`usage: could not record tokens: ${String(error)}`))
  }

  /** A minute after the last event, so a busy turn sends one batch rather than one per call. */
  function scheduleUsagePush(): void {
    if (usagePushTimer !== undefined) clearTimeout(usagePushTimer)
    usagePushTimer = setTimeout(() => {
      usagePushTimer = undefined
      void pushUsageNow()
    }, 60_000)
    usagePushTimer.unref?.()
  }

  function usageTargetName(store: UsageStoreConfig): string {
    return JSON.stringify([store.kind, store.path ?? '', store.connectionId ?? '', store.prefix ?? '', store.storeId ?? '', store.collection ?? ''])
  }

  /** A store config made usable, or why it cannot be - in words for the panel. */
  async function openUsageStore(config: LightCodeConfig, chosen: UsageStoreConfig | undefined): Promise<{ store: UsageShardStore; target: string } | { problem: string }> {
    if (chosen === undefined) return { problem: 'No shared store is configured - no OpenSearch or other vector store, and no team S3 bucket.' }
    const target = usageTargetName(chosen)
    if (chosen.kind === 'folder') {
      const folder = chosen.path?.trim()
      if (folder === undefined || folder.length === 0) return { problem: 'The shared folder has no path.' }
      if (!path.isAbsolute(folder)) return { problem: `"${folder}" is not an absolute path. Use the full path of a folder everybody can reach, such as a network share.` }
      const helper = usageHelper()
      return { store: new FolderShardStore(folder, ...(helper !== undefined ? [helper] : [])), target }
    }
    if (chosen.kind === 's3') {
      const s3 = targetById(cachedS3, chosen.connectionId)
      if (s3 === undefined) {
        const problem = cachedS3.problems.find((entry) => entry.label === chosen.connectionId)?.problem
        return { problem: `The S3 connection "${chosen.connectionId ?? ''}" is not usable${problem !== undefined ? `: ${problem}` : '. Check Settings → Skills → S3.'}` }
      }
      if (s3.readOnly === true) return { problem: `The S3 connection "${s3.label}" is read-only, so usage cannot be written to it.` }
      const prefix = [s3.prefix ?? '', chosen.prefix ?? ''].map((part) => part.trim().replace(/^\/+|\/+$/g, '')).filter((part) => part.length > 0).join('/')
      return { store: new S3ShardStore(s3.client, s3.bucket, prefix), target }
    }
    const id = chosen.storeId
    const vector = id === undefined ? undefined : config.vectorStores?.[id]
    if (id === undefined || vector === undefined) return { problem: `The vector store "${id ?? ''}" is not configured any more. Choose another in Settings → Usage.` }
    const writer = createVectorIndexWriter(httpClient, vector, await vectorStoreConnectionFor(vector, id))
    const collection = (chosen.collection?.trim() ?? '') || 'light-code-usage'
    return { store: new VectorShardStore(writer, collection.toLowerCase(), vector.label), target }
  }

  async function resolveUsageStore(config: LightCodeConfig): Promise<{ store: UsageShardStore; target: string } | { problem: string }> {
    return openUsageStore(config, usageChoice(config)?.store)
  }

  async function readUsageBackfill(): Promise<{ tasks: number; events: number; via: 'rust' | 'node'; at: number } | undefined> {
    try {
      const text = await fs.readFile(path.join(usageDir, 'backfill.json'), 'utf8').catch(() => fs.readFile(legacyBackfillFile, 'utf8'))
      const saved = JSON.parse(text) as { tasks?: unknown; events?: unknown; via?: unknown; at?: unknown }
      if (typeof saved.at !== 'number') return undefined
      return { tasks: Number(saved.tasks ?? 0), events: Number(saved.events ?? 0), via: saved.via === 'rust' ? 'rust' : 'node', at: saved.at }
    } catch {
      return undefined
    }
  }

  /**
   * The initial statistics, once per storage folder: usage recovered from the conversations already
   * saved here (`usage/backfill.ts`), through Fire Code's Rust helper when it is installed. Safe with
   * several windows starting at once - see `backfillOnce`.
   */
  async function backfillUsageOnce(): Promise<void> {
    const outcome = await backfillOnce({
      usageDir,
      log: usageLog,
      legacyDoneFile: legacyBackfillFile,
      run: async (before) => {
        const status = python.status()
        return backfillFromTasks(
          path.join(storageDir, 'tasks'),
          {
            user: cachedAttribution.author ?? 'unknown',
            project: cachedAttribution.project,
            workspaceRoot,
            skills: skills.map((skill) => ({ name: skill.name, filePath: skill.filePath, author: skill.author })),
            toolAuthors: Object.fromEntries(status.tools.filter((tool) => tool.author !== undefined).map((tool) => [tool.name, tool.author!])),
            skip: [...CONTROL_TOOLS],
            before,
          },
          usageHelper(),
        )
      },
    })
    if (outcome.ran) logger.info(`usage: imported ${String(outcome.events ?? 0)} events from ${String(outcome.tasks ?? 0)} saved conversations (${outcome.via ?? 'node'})`)
  }

  /** Sends what the store has not seen. One at a time, so a slow store never gets two writers. */
  async function pushUsageNow(): Promise<void> {
    if (usagePushing !== undefined) return usagePushing
    usagePushing = (async () => {
      const config = await loadSettings()
      if (!usageCollectionOn(config, usageChoice(config))) return
      const resolved = await resolveUsageStore(config)
      if ('problem' in resolved) {
        usageLastProblem = resolved.problem
        return
      }
      try {
        // A 0.156/0.157 single queue file becomes per-day files first; safe if two windows do it at once.
        await usageLog.migrateLegacy().catch((error: unknown) => logger.warn(`usage: could not move the old queue: ${String(error)}`))
        await backfillUsageOnce().catch((error: unknown) => logger.warn(`usage: could not import past conversations: ${String(error)}`))
        await pushUsage({
          log: usageLog,
          store: resolved.store,
          target: resolved.target,
          instance: usageInstance,
          // This session's first push re-writes the last two days: see `pushUsage`'s `recheck`.
          ...(usageRechecked ? {} : { recheck: [usageDay(Date.now()), usageDay(Date.now() - 86_400_000)] }),
        })
        usageRechecked = true
        // Once a day per session: this install's finished months become one shard each (usage/rollup.ts).
        if (Date.now() - usageLastRollUp > 86_400_000) {
          usageLastRollUp = Date.now()
          const rolled = await rollUpMonths({ log: usageLog, store: resolved.store, target: resolved.target, instance: usageInstance })
          for (const problem of rolled.problems) logger.warn(`usage: roll-up: ${problem}`)
          if (rolled.months > 0) logger.info(`usage: rolled up ${String(rolled.months)} month(s), removing ${String(rolled.removed)} day files`)
        }
        usageLastProblem = undefined
        /*
         * Only the signed-in user, in the background. Everybody else is looked up when somebody opens the
         * dashboard: a stream of batched lookups for every author and colleague, unasked, reads as account
         * enumeration to a domain's security monitoring.
         */
        void enrichFromDirectory([])
        // The local files are a queue: a day is kept a fortnight once pushed as it is, so a store pointed
        // elsewhere can be refilled. Whole files only - see `UsageLog`.
        await usageLog.prune(resolved.target, 14)
      } catch (error) {
        usageLastProblem = `Could not write to ${resolved.store.label}: ${error instanceof Error ? error.message : String(error)}`
        logger.warn(`usage: ${usageLastProblem}`)
      }
    })().finally(() => {
      usagePushing = undefined
    })
    return usagePushing
  }

  async function readLocalProfile(): Promise<UsageProfile | undefined> {
    try {
      const saved = JSON.parse(await fs.readFile(usageProfileFile, 'utf8')) as { user?: unknown; profile?: unknown }
      return saved.user === (cachedAttribution.author ?? 'unknown') ? cleanProfile(saved.profile) : undefined
    } catch {
      return undefined
    }
  }

  /** Recorded by `record_user_profile`: kept here so the prompt stops asking, and sent to the store. */
  async function saveUsageProfile(profile: UsageProfile): Promise<void> {
    const user = cachedAttribution.author ?? 'unknown'
    await writeFileAtomically(usageProfileFile, JSON.stringify({ user, profile }))
    cachedProfileFresh = true
    const config = await loadSettings()
    const resolved = await resolveUsageStore(config)
    if ('problem' in resolved) throw new Error(resolved.problem)
    await resolved.store.putProfile(user, profile)
  }

  /** Whether this user's details were recorded in the last 30 days - otherwise the agent is asked to look them up. */
  async function profileFresh(): Promise<boolean> {
    if (cachedProfileFresh !== undefined) return cachedProfileFresh
    const profile = await readLocalProfile()
    const updated = profile?.updated !== undefined ? Date.parse(profile.updated) : NaN
    cachedProfileFresh = Number.isFinite(updated) && Date.now() - updated < 30 * 86_400_000
    return cachedProfileFresh
  }

  const recordUserProfileTool = createRecordUserProfileTool({
    user: () => cachedAttribution.author ?? 'unknown',
    destination: () => {
      if (!usageCollecting() || cachedUsageChoice === undefined) return undefined
      const store = cachedUsageChoice.store
      return store.kind === 'folder' ? `the shared folder ${store.path ?? ''}` : store.kind === 's3' ? `the S3 connection ${store.connectionId ?? ''}` : `the vector store ${store.storeId ?? ''}`
    },
    save: saveUsageProfile,
  })

  /** Stable across label edits: the bytes that matter, without the version and date lines a save rewrites. */
  async function contentHash(file: string): Promise<string | undefined> {
    try {
      const text = (await fs.readFile(file, 'utf8')).replace(/\r\n/g, '\n')
      const meaningful = text
        .split('\n')
        .filter((line) => !/^(author|project|version|updated)\s*:/i.test(line) && !/^__(author|project|version|updated)__\s*=/.test(line))
        .join('\n')
        .trim()
      return createHash('sha256').update(meaningful).digest('hex').slice(0, 16)
    } catch {
      return undefined
    }
  }

  /** Every skill and Python tool this machine can see, with where it lives and whether it may be deleted from here. */
  async function usageInventory(): Promise<InventoryItem[]> {
    await refreshSkills().catch(() => undefined)
    const items: InventoryItem[] = []
    const where = (sourceDir: string | undefined, writable: string | undefined): string => {
      if (sourceDir !== undefined && samePath(sourceDir, writable)) return 'this project'
      const bucket = bucketFor(sourceDir)
      return bucket !== undefined ? `bucket ${bucket.label}` : 'shared folder'
    }
    for (const skill of skills) {
      const hash = await contentHash(skill.filePath)
      items.push({
        kind: 'skill',
        name: skill.name,
        filePath: skill.filePath,
        description: skill.description,
        ...(skill.author !== undefined ? { author: skill.author } : {}),
        ...(skill.project !== undefined ? { project: skill.project } : {}),
        ...(skill.updated !== undefined ? { updated: skill.updated } : {}),
        ...(skill.version !== undefined ? { version: skill.version } : {}),
        deletable: skill.sourceDir !== undefined && samePath(skill.sourceDir, skillsDir),
        location: where(skill.sourceDir, skillsDir),
        ...(hash !== undefined ? { contentHash: hash } : {}),
      })
    }
    /*
     * Skills that lost a name collision to an earlier folder are absent from `skills` - and they are
     * exactly the duplicates worth reporting, so each folder is read on its own as well.
     */
    for (const dir of skillSearchPath().slice(1)) {
      const loaded = await loadSkills([dir]).catch(() => ({ skills: [] as Skill[] }))
      for (const skill of loaded.skills) {
        if (items.some((item) => item.kind === 'skill' && samePath(item.filePath, skill.filePath))) continue
        const hash = await contentHash(skill.filePath)
        items.push({
          kind: 'skill',
          name: skill.name,
          filePath: skill.filePath,
          description: skill.description,
          ...(skill.author !== undefined ? { author: skill.author } : {}),
          ...(skill.updated !== undefined ? { updated: skill.updated } : {}),
          deletable: false,
          location: where(dir, skillsDir),
          ...(hash !== undefined ? { contentHash: hash } : {}),
        })
      }
    }
    const status = python.status()
    for (const tool of status.tools) {
      const hash = await contentHash(tool.filePath)
      items.push({
        kind: 'tool',
        name: tool.name,
        filePath: tool.filePath,
        description: tool.description,
        ...(tool.author !== undefined ? { author: tool.author } : {}),
        ...(tool.project !== undefined ? { project: tool.project } : {}),
        ...(tool.updated !== undefined ? { updated: tool.updated } : {}),
        ...(tool.version !== undefined ? { version: tool.version } : {}),
        deletable: samePath(tool.sourceDir, status.toolsDir),
        location: where(tool.sourceDir, status.toolsDir),
        ...(hash !== undefined ? { contentHash: hash } : {}),
      })
    }
    for (const issue of status.issues) {
      if (issue.kind === 'shadowed' || issue.kind === 'declined') continue
      if (items.some((item) => item.kind === 'tool' && samePath(item.filePath, issue.filePath))) continue
      items.push({
        kind: 'tool',
        name: issue.name,
        filePath: issue.filePath,
        deletable: samePath(path.dirname(issue.filePath), status.toolsDir),
        location: where(path.dirname(issue.filePath), status.toolsDir),
        issue: issue.kind === 'unapproved' ? 'waiting for approval' : issue.kind === 'hash-mismatch' ? 'changed since approval' : issue.detail.split('\n')[0] ?? 'not loaded',
      })
    }
    return items
  }


  // --- The company directory: who a login name is (primary; a skill or Python tool is second) --------

  const usageDirectoryFile = path.join(storageDir, 'usage-directory.json')
  interface DirectoryCache {
    unavailable?: { at: number; reason: string; via: string }
    people: Record<string, { at: number; person?: DirectoryPerson }>
    via?: string
  }
  let directoryRunning: Promise<void> | undefined

  async function readDirectoryCache(): Promise<DirectoryCache> {
    try {
      const saved = JSON.parse(await fs.readFile(usageDirectoryFile, 'utf8')) as DirectoryCache
      return { ...saved, people: saved.people ?? {} }
    } catch {
      return { people: {} }
    }
  }

  /** Fire Code's helper, when it is installed and knows the operation; otherwise PowerShell does it. */
  function directoryHelper(): UsageHelper | undefined {
    const exe = services.fastFs
    if (exe === undefined || (fastFsOps !== undefined && !fastFsOps.has('directory'))) return undefined
    return (request) => runFastFs(exe, request)
  }

  /**
   * Looks up this user plus the names given - after a push only this user; when the dashboard opens,
   * every author on a skill or tool and every colleague in the events - and remembers the answers (found for 30 days, not listed for 7,
   * an unreachable directory for a day), so it is asked about each name rarely. This user's own entry
   * becomes their profile in the shared store, which is what stops the agent being asked to find it.
   */
  async function enrichFromDirectory(names: readonly string[]): Promise<void> {
    if (directoryRunning !== undefined) return directoryRunning
    directoryRunning = (async () => {
      const now = Date.now()
      const DAY = 86_400_000
      const me = cachedAttribution.author ?? 'unknown'
      const cache = await readDirectoryCache()
      if (process.platform !== 'win32' || (cache.unavailable !== undefined && now - cache.unavailable.at < DAY)) {
        directoryChecked = true
        return
      }
      const wanted = [...new Set([me, ...names].map((name) => name.trim()).filter((name) => name.length > 0 && name !== 'unknown' && name !== '_check'))]
        .filter((name) => {
          const known = cache.people[name.toLowerCase()]
          return known === undefined || now - known.at > (known.person !== undefined ? 30 * DAY : 7 * DAY)
        })
        .slice(0, 300)
      if (wanted.length === 0) {
        directoryChecked = true
        return
      }
      const answer = await lookupDirectory(wanted, { helper: directoryHelper() })
      if (!answer.available) {
        cache.unavailable = { at: now, reason: answer.reason, via: answer.via }
      } else {
        delete cache.unavailable
        cache.via = answer.via
        for (const name of wanted) {
          const person = answer.people[name]
          cache.people[name.toLowerCase()] = { at: now, ...(person !== undefined ? { person } : {}) }
        }
      }
      /*
       * Merged with what is on disk now, then written whole: another session may have looked up other
       * names meanwhile, and a lost entry would only mean asking again, but a torn file would mean
       * asking about everybody.
       */
      const latest = await readDirectoryCache()
      const merged: DirectoryCache = { ...latest, ...cache, people: { ...latest.people, ...cache.people } }
      if (cache.unavailable === undefined) delete merged.unavailable
      await writeFileAtomically(usageDirectoryFile, JSON.stringify(merged))
      directoryChecked = true
      const mine = answer.available ? answer.people[me] : undefined
      if (mine !== undefined) {
        await saveUsageProfile({ ...profileFromPerson(mine), updated: new Date().toISOString() }).catch((error: unknown) =>
          logger.warn(`usage: could not record this user's directory entry: ${String(error)}`),
        )
      }
      logger.info(`usage: company directory ${answer.available ? `answered for ${String(Object.keys(answer.people).length)} of ${String(wanted.length)} names` : `unavailable: ${answer.reason}`} (${answer.via})`)
    })()
      .catch((error: unknown) => {
        directoryChecked = true
        logger.warn(`usage: directory lookup failed: ${String(error)}`)
      })
      .finally(() => {
        directoryRunning = undefined
      })
    return directoryRunning
  }

  /** Directory answers as dashboard profiles, keyed the way the dashboard looks them up. */
  function directoryProfiles(cache: DirectoryCache): Record<string, UsageProfile> {
    const profiles: Record<string, UsageProfile> = {}
    for (const [name, known] of Object.entries(cache.people)) if (known.person !== undefined) profiles[shardSegment(name)] = profileFromPerson(known.person)
    return profiles
  }

  /** Every name worth knowing: authors of what is installed and everyone in the given events. */
  function namesToEnrich(events: readonly UsageEvent[]): string[] {
    const names = new Set<string>()
    for (const skill of skills) if (skill.author !== undefined) names.add(skill.author)
    for (const tool of python.status().tools) if (tool.author !== undefined) names.add(tool.author)
    for (const event of events) {
      names.add(event.u)
      if (event.a !== undefined) names.add(event.a)
    }
    return [...names]
  }

  /** Tool names that look like they answer "who is this user", for the panel and the prompt. */
  function userInfoCandidates(config: LightCodeConfig): string[] {
    const names = (lastToolNames ?? []).filter((name) => name !== RECORD_USER_PROFILE)
    return userInfoToolCandidates(names, config.usage?.userInfoTool)
  }

  async function usageSettings(config: LightCodeConfig): Promise<Extract<HostToUiMessage, { type: 'usage' }>['settings']> {
    const choice = usageChoice(config)
    const profile = await readLocalProfile()
    const backfill = await readUsageBackfill()
    return {
      collecting: usageCollectionOn(config, choice),
      stopped: config.usage?.enabled === false,
      ...(config.usage?.store !== undefined ? { store: config.usage.store } : {}),
      ...(choice !== undefined ? { effective: choice } : {}),
      ...(config.usage?.userInfoTool !== undefined ? { userInfoTool: config.usage.userInfoTool } : {}),
      userInfoCandidates: userInfoCandidates(config),
      userInfoSkills: userInfoSkillCandidates(skills).map((skill) => skill.name),
      directory: await (async () => {
        const cache = await readDirectoryCache()
        if (process.platform !== 'win32') return { available: false, reason: 'Not Windows - the company directory is read through Windows.', people: 0 }
        if (cache.unavailable !== undefined) return { available: false, reason: cache.unavailable.reason, people: 0, ...(cache.via !== undefined ? { via: cache.via } : {}) }
        return { available: true, people: Object.values(cache.people).filter((known) => known.person !== undefined).length, ...(cache.via !== undefined ? { via: cache.via } : {}) }
      })(),
      ...(profile !== undefined && Object.keys(profile).length > 0 ? { profile } : {}),
      ...(backfill !== undefined ? { backfill } : {}),
    }
  }

  function usageOptions(config: LightCodeConfig): Extract<HostToUiMessage, { type: 'usage' }>['options'] {
    return {
      s3: cachedS3.targets.map((target) => ({
        id: target.id,
        label: target.label,
        bucket: target.bucket,
        ...(target.readOnly === true ? { readOnly: true } : {}),
      })),
      vectorStores: Object.entries(config.vectorStores ?? {}).map(([id, store]) => ({ id, label: store.label, kind: store.kind })),
    }
  }

  /**
   * Everything the dashboard and `usage_stats` read, in one place so the two cannot disagree: this
   * machine's queue pushed first, then the events of `[from, to]` and the period before it, everyone's
   * profiles - the company directory first, what a user's own tool recorded filling its gaps.
   */
  async function gatherUsage(from: number, to: number): Promise<UsageData | { problem: string }> {
    const config = await loadSettings()
    if (!usageCollectionOn(config, usageChoice(config))) return { problem: 'usage is not being collected - no shared store is configured, or it is stopped on this machine (Settings → Usage).' }
    const resolved = await resolveUsageStore(config)
    if ('problem' in resolved) return { problem: resolved.problem }
    await pushUsageNow()
    const span = Math.max(3_600_000, to - from)
    // The previous period too, for the comparisons.
    const fromDay = new Date(from - span).toISOString().slice(0, 10)
    const toDay = new Date(to).toISOString().slice(0, 10)
    let events: UsageEvent[] = []
    let profiles: Record<string, UsageProfile> = {}
    let storeProblem = usageLastProblem
    try {
      events = await resolved.store.read(fromDay, toDay)
      profiles = await resolved.store.readProfiles()
      const unreadable = resolved.store.lastProblems ?? []
      if (unreadable.length > 0) {
        storeProblem = `${String(unreadable.length)} file${unreadable.length === 1 ? '' : 's'} could not be read, so the numbers may be low: ${unreadable.slice(0, 3).join('; ')}`
      }
    } catch (error) {
      storeProblem = `Could not read ${resolved.store.label}: ${error instanceof Error ? error.message : String(error)}`
    }
    // The push just ran, so the store holds this machine's days too. Only when the store could not be read
    // at all is this machine's own queue shown - said in `storeProblem`, never mixed with a partial read.
    if (storeProblem !== undefined && storeProblem.startsWith('Could not read') && events.length === 0) events = await usageLog.all()
    const local = await readLocalProfile()
    const me = cachedAttribution.author ?? 'unknown'
    if (local !== undefined && profiles[shardSegment(me)] === undefined) profiles[shardSegment(me)] = local
    // Names nobody has looked up yet: asked now, but nothing waits more than a few seconds.
    await Promise.race([enrichFromDirectory(namesToEnrich(events)), new Promise((resolve) => setTimeout(resolve, 8000))])
    // The directory is the primary source; what a user's own tool or skill recorded fills its gaps.
    for (const [key, fromDirectory] of Object.entries(directoryProfiles(await readDirectoryCache()))) {
      profiles[key] = { ...profiles[key], ...fromDirectory }
    }
    return { events, profiles, storeLabel: resolved.store.label, ...(storeProblem !== undefined ? { storeProblem } : {}) }
  }

  const usageStatsTool = createUsageStatsTool({
    gather: gatherUsage,
    inventory: usageInventory,
    me: () => cachedAttribution.author ?? 'unknown',
  })

  async function handleRequestUsage(message: Extract<UiToHostMessage, { type: 'requestUsage' }>): Promise<void> {
    const config = await loadSettings()
    const settings = await usageSettings(config)
    const options = usageOptions(config)
    // No collection, no dashboard: the panel shows the setup instead.
    if (!settings.collecting) {
      post({ type: 'usage', settings, options })
      return
    }
    const data = await gatherUsage(message.from, message.to)
    if ('problem' in data) {
      post({ type: 'usage', settings, options, storeProblem: data.problem })
      return
    }
    const { events, profiles, storeProblem } = data
    const me = cachedAttribution.author ?? 'unknown'
    const dashboard = computeDashboard({
      events,
      inventory: await usageInventory(),
      scope: message.scope satisfies UsageScope,
      me,
      from: message.from,
      to: message.to,
      profiles,
      ...(message.timezoneOffsetMinutes !== undefined ? { timezoneOffsetMinutes: message.timezoneOffsetMinutes } : {}),
    })
    // What broke behind the scenes leads "Needs attention" (sync failures, conflicts, refused tools).
    const withBackground = { ...dashboard, problems: [...backgroundProblems.values(), ...pythonProblems(), ...dashboard.problems] }
    post({
      type: 'usage',
      settings,
      options,
      storeLabel: data.storeLabel,
      ...(storeProblem !== undefined ? { storeProblem } : {}),
      dashboard: withBackground,
    })
  }

  async function handleSaveUsageSettings(message: Extract<UiToHostMessage, { type: 'saveUsageSettings' }>): Promise<void> {
    const config = await loadSettings()
    const refuse = async (saveError: string): Promise<void> => post({ type: 'usage', settings: await usageSettings(config), options: usageOptions(config), saveError })
    const store = message.store
    // A store chosen by hand is proved by writing, not assumed: one that cannot be written would
    // collect into a queue nobody empties. An automatic one is checked the same way on its first push.
    if (store !== undefined && !message.stopped) {
      const trial = await openUsageStore(config, store)
      if ('problem' in trial) {
        await refuse(trial.problem)
        return
      }
      try {
        await trial.store.put({ user: '_check', day: new Date().toISOString().slice(0, 10), instance: usageInstance }, [])
      } catch (error) {
        await refuse(`Could not write to ${trial.store.label}: ${error instanceof Error ? error.message : String(error)}`)
        return
      }
    }
    const userInfoTool = message.userInfoTool?.trim()
    await configManager.save('user', {
      usage: {
        ...(message.stopped ? { enabled: false } : {}),
        ...(store !== undefined ? { store } : {}),
        ...(userInfoTool !== undefined && userInfoTool.length > 0 ? { userInfoTool } : {}),
      },
    })
    const saved = await loadSettings()
    post({ type: 'usage', settings: await usageSettings(saved), options: usageOptions(saved), saved: true })
    if (usageCollecting()) void pushUsageNow()
  }

  async function postPython(preview?: PythonStatus): Promise<void> {
    const saved =
      (await configManager.load().then(
        (loaded) => loaded.config.python,
        () => undefined,
      )) ?? {}
    post({
      type: 'python',
      status: preview ?? python.status(),
      settings: {
        dynamicTools: saved.dynamicTools ?? 'off',
        ...(saved.uvPath !== undefined ? { uvPath: saved.uvPath } : {}),
        ...(saved.toolsDir !== undefined ? { toolsDir: saved.toolsDir } : {}),
        ...(saved.venvPath !== undefined ? { venvPath: saved.venvPath } : {}),
        ...(saved.interpreterPath !== undefined ? { interpreterPath: saved.interpreterPath } : {}),
        ...(saved.libraryFolders !== undefined ? { libraryFolders: saved.libraryFolders } : {}),
        ...(saved.bannedCalls !== undefined ? { bannedCalls: saved.bannedCalls } : {}),
        // Sent so nothing the form cannot edit is invisible *and* silently rewritten.
        ...(saved.extraIndexUrls !== undefined ? { extraIndexUrls: saved.extraIndexUrls } : {}),
        ...(saved.indexUrl !== undefined ? { indexUrl: saved.indexUrl } : {}),
        ...(saved.offline !== undefined ? { offline: saved.offline } : {}),
        ...(saved.timeoutSeconds !== undefined ? { timeoutSeconds: saved.timeoutSeconds } : {}),
        /*
         * Names and literals, plus whether a secret one actually has a value stored.
         *
         * The `hasValue` question needs the secret store, which is why it is answered here rather
         * than in the tab: a variable marked secret with nothing behind it looks identical in
         * config to one that is set, and that is exactly the state somebody lands in after
         * declaring the variable and not filling it in.
         */
        env: await Promise.all(
          pythonEnvEntries(saved.env).map(async (entry) => ({
            name: entry.name,
            ...(entry.secret ? {} : { value: entry.value ?? '' }),
            secret: entry.secret,
            ...(entry.secret
              ? { hasValue: (await secrets.get(pythonEnvSecretRef(entry.name))) !== undefined }
              : {}),
          })),
        ),
        // The fallback when Python has no limit of its own.
        ...(cachedToolTimeoutSeconds !== undefined
          ? { defaultTimeoutSeconds: cachedToolTimeoutSeconds }
          : {}),
      },
    })
    // Python tools are part of the corpus, and this fires whenever the registry reloads —
    // a tool created, updated, deleted, or the folder pointed somewhere else.
    scheduleDocsReindex('Python tools changed')
  }

  /**
   * Saves what the Python tab edited, and nothing else.
   *
   * **A merge, not a replace, and that distinction cost somebody their virtualenv.** `save`
   * replaces whichever top-level keys it is given, so writing the whole `python` object from a
   * form silently erased every key the form did not happen to send. `extraIndexUrls` had no field
   * and was being dropped on every save already; adding `interpreterPath` made a second one, and
   * the report — a configured venv gone after an update — is what that looks like from outside.
   *
   * Exactly the reasoning `handleSaveSkillsAlias` records for the embedder block, which is split
   * across two tabs for the same reason. Anything nested and edited from more than one place has
   * to be merged, and `python` is now such a block whether or not it looks like one.
   */
  /**
   * Writes the variables: the declaration to config, a secret value to secret storage.
   *
   * Three things have to be true at once and none of them is the obvious default.
   *
   * A secret's value is **kept** when the form sends none. The form was never given it
   * (invariant 7), so "no value" means "unchanged" — read as "clear it", every save from the
   * tab would wipe every token on the way past.
   *
   * A variable that disappears from the list has its secret **deleted**, not orphaned. §15 is
   * explicit that namespaced keys exist so removal is real; a secret nothing references is one
   * nobody will ever find to clear.
   *
   * And a variable that stops being secret gives up its stored value, because leaving it would
   * mean a later re-tick silently resurrecting a value the user believes they replaced.
   */
  async function persistPythonEnv(
    existing:
      | Record<string, string | { value?: string | undefined; secret?: boolean | undefined }>
      | undefined,
    incoming: { name: string; value?: string; secret: boolean }[],
  ): Promise<Record<string, string | { value?: string; secret?: boolean }>> {
    const kept = new Set<string>()
    const out: Record<string, string | { value?: string; secret?: boolean }> = {}

    for (const variable of incoming) {
      const name = variable.name.trim()
      if (!isValidEnvName(name)) continue
      kept.add(name)
      if (variable.secret) {
        if (variable.value !== undefined && variable.value.length > 0) {
          await secrets.set(pythonEnvSecretRef(name), variable.value)
        }
        out[name] = { secret: true }
      } else {
        // A secret demoted to a literal must not leave its old value behind.
        await secrets.delete(pythonEnvSecretRef(name))
        out[name] = variable.value ?? ''
      }
    }

    for (const entry of pythonEnvEntries(existing)) {
      if (!kept.has(entry.name) && entry.secret)
        await secrets.delete(pythonEnvSecretRef(entry.name))
    }

    return out
  }

  async function handleSetPython(
    input: Extract<UiToHostMessage, { type: 'setPython' }>,
  ): Promise<void> {
    try {
      const existing = (await configManager.load()).config.python ?? {}
      await configManager.save('user', {
        python: {
          ...existing,
          dynamicTools: input.dynamicTools,
          ...(input.uvPath !== undefined
            ? input.uvPath.length > 0
              ? { uvPath: input.uvPath }
              : { uvPath: undefined }
            : {}),
          // Absent rather than empty when cleared, so the manager falls back to
          // `.lightcode/tools` instead of resolving an empty string against the workspace.
          ...(input.toolsDir !== undefined
            ? input.toolsDir.trim().length > 0
              ? { toolsDir: input.toolsDir.trim() }
              : { toolsDir: undefined }
            : {}),
          /*
           * Cleared means cleared, which is why each of these deletes rather than omitting.
           *
           * With the spread of `existing` above, omitting a blank field would *keep* the old
           * value — so emptying the box would appear to do nothing. The three-way distinction
           * matters: a field the form did not send is kept, a field it sent empty is removed.
           */
          ...(input.venvPath !== undefined
            ? input.venvPath.trim().length > 0
              ? { venvPath: input.venvPath.trim() }
              : { venvPath: undefined }
            : {}),
          ...(input.interpreterPath !== undefined
            ? input.interpreterPath.trim().length > 0
              ? { interpreterPath: input.interpreterPath.trim() }
              : { interpreterPath: undefined }
            : {}),
          ...(input.libraryFolders !== undefined
            ? input.libraryFolders.some((folder) => folder.trim().length > 0)
              ? { libraryFolders: input.libraryFolders.map((folder) => folder.trim()).filter((folder) => folder.length > 0) }
              : { libraryFolders: undefined }
            : {}),
          ...(input.bannedCalls !== undefined
            ? input.bannedCalls.some((entry) => entry.trim().length > 0)
              ? { bannedCalls: [...new Set(input.bannedCalls.map((entry) => entry.trim()).filter((entry) => entry.length > 0))] }
              : { bannedCalls: undefined }
            : {}),
          ...(input.timeoutSeconds !== undefined ? { timeoutSeconds: input.timeoutSeconds } : {}),
          ...(input.indexUrl !== undefined
            ? input.indexUrl.length > 0
              ? { indexUrl: input.indexUrl }
              : { indexUrl: undefined }
            : {}),
          ...(input.offline !== undefined ? { offline: input.offline } : {}),
          ...(input.env !== undefined
            ? { env: await persistPythonEnv(existing.env, input.env) }
            : {}),
        },
      })
      const { config } = await configManager.load()
      // Applied immediately rather than at the next turn: switching it on should show the
      // environment coming up, not sit silent until the user happens to send a message.
      await configurePython(config)
      await postPython()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function postEmbedder(config: LightCodeConfig): Promise<void> {
    const index = codebaseIndexName(config)
    let indexedFiles = 0
    if (index !== undefined) {
      try {
        const manifest = JSON.parse(
          await fs.readFile(path.join(manifestsRoot, 'index-manifests', `${index}.json`), 'utf8'),
        ) as IndexManifest
        indexedFiles = Object.keys(manifest.files ?? {}).length
      } catch {
        // No manifest yet means nothing has been indexed, which is the honest zero.
      }
    }
    post({
      type: 'embedder',
      ...(config.embedder?.profileId !== undefined ? { profileId: config.embedder.profileId } : {}),
      ...(config.embedder?.model !== undefined ? { model: config.embedder.model } : {}),
      ...(config.embedder?.dimensions !== undefined
        ? { dimensions: config.embedder.dimensions }
        : {}),
      ...(index !== undefined ? { indexName: index } : {}),
      // The configured value, not the resolved one, so the field round-trips what was typed
      // rather than replacing a blank with the default and looking like it was set.
      ...(config.embedder?.indexPrefix !== undefined
        ? { indexPrefix: config.embedder.indexPrefix }
        : {}),
      ...(config.embedder?.indexAlias !== undefined
        ? { indexAlias: config.embedder.indexAlias }
        : {}),
      /*
       * Both spellings of both, because the panel shows the merged list and cannot merge what it
       * was never sent. The singular halves stay for older configs and older builds; the panel
       * runs them through `codebaseAliases`/`skillAliases`, which is the one place that knows how
       * the two fit together.
       */
      ...(config.embedder?.indexAliases !== undefined
        ? { indexAliases: config.embedder.indexAliases }
        : {}),
      ...(config.embedder?.skillsAliases !== undefined
        ? { skillsAliases: config.embedder.skillsAliases }
        : {}),
      ...(config.embedder?.skillsAlias !== undefined
        ? { skillsAlias: config.embedder.skillsAlias }
        : {}),
      /*
       * The collections these actually resolve to, as well as the codebase one.
       *
       * They were computed in four places and shown in none: the Search tab offered the codebase
       * index as a placeholder and the skills and docs names appeared nowhere at all. That is a
       * gap rather than a decision, and it got sharper once the derived name started carrying the
       * owner — the point of a readable name is that somebody can match it against a cluster, and
       * they could not see what it was.
       */
      ...(() => {
        // Resolved once each: `exactOptionalPropertyTypes` will not take a `string | undefined`
        // through a spread, and calling them twice to satisfy the narrowing would be two answers
        // to one question.
        const skills = skillsIndexName(config)
        const docs = docsIndexName(config)
        return {
          ...(skills !== undefined ? { skillsIndexName: skills } : {}),
          ...(docs !== undefined ? { docsIndexName: docs } : {}),
        }
      })(),
      defaultIndexPrefix: DEFAULT_INDEX_PREFIX,
      indexedFiles,
    })
  }

  async function handleSaveEmbedder(
    profileId: string,
    model: string,
    dimensions: number,
    indexName?: string,
    indexPrefix?: string,
    indexAliases?: string[],
  ): Promise<void> {
    try {
      /*
       * The block is carried forward, not rebuilt.
       *
       * `ConfigManager` merges a patch **shallowly**, so naming `embedder` replaces the whole
       * block and anything absent here is deleted. The block is written from two panels — this
       * one owns the model and the codebase aliases, the Skills tab owns the shared skills alias
       * — so rebuilding it from this panel's fields alone silently erased the other's.
       * `embedderSave.test.ts` pins both halves against a real ConfigManager.
       */
      const { config: current } = await configManager.load()
      const embedder: Record<string, unknown> = {
        ...(current.embedder ?? {}),
        profileId,
        model,
        dimensions,
      }

      /*
       * Three-valued, and all three have to be distinguishable.
       *
       * `undefined` is "this panel sent nothing about it" — a save from elsewhere in the block —
       * and must leave the stored value alone. An empty string is somebody clearing the box,
       * which deletes the key. Anything else is the new value.
       *
       * Spreading the existing block made that distinction load-bearing: before it, omitting a
       * field deleted it for free, and a conditional spread was enough. Now an omitted field
       * survives, so clearing has to say so.
       */
      const put = (key: string, value: string | undefined): void => {
        if (value === undefined) return
        if (value.trim().length > 0) embedder[key] = value.trim()
        else delete embedder[key]
      }

      put('indexName', indexName)
      // Absent rather than empty when cleared, so the default applies instead of a name
      // beginning with a stray dash.
      put('indexPrefix', indexPrefix)

      // Cleared means absent, which is what turns team scope back off. Split by the one
      // function that also merges them back — see `rag/aliases.ts`.
      if (indexAliases !== undefined) {
        // Refused at save, not discovered later as an attach that fails here and a search that
        // fails on a colleague's machine. See `aliasProblem`.
        const problem = indexAliases.map(aliasProblem).find((entry) => entry !== undefined)
        if (problem !== undefined) {
          post({ type: 'error', message: `Team alias not saved: ${problem}` })
          return
        }
        const { primary, rest } = aliasFields(indexAliases)
        if (primary !== undefined) embedder['indexAlias'] = primary
        else delete embedder['indexAlias']
        if (rest !== undefined) embedder['indexAliases'] = rest
        else delete embedder['indexAliases']
      }

      await configManager.save('user', { embedder } as never)
      const { config } = await configManager.load()
      await postEmbedder(config)
      // The Project tab shows the names this decides.
      await postProject()
      /*
       * A changed prefix means different collection names, so whatever is in the new ones is
       * unrelated to what was in the old. The documentation corpus is small enough to just
       * rebuild; the codebase index is not, and the user has to press Index for that.
       */
      scheduleDocsReindex('index prefix changed')
      // Confirmed explicitly. The form resyncs to the same values it just sent, so without
      // this a successful save is visually indistinguishable from nothing happening.
      post({ type: 'embedderSaved' })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Lists models for a saved profile, reusing its stored credentials and TLS. */
  async function handleRequestEmbedderModels(profileId: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const profile = config.profiles?.find((candidate) => candidate.id === profileId)
      if (profile === undefined) {
        post({ type: 'embedderModels', models: [], warning: 'That profile no longer exists.' })
        return
      }
      const result = await listModelsFor(config, profile)
      post({
        type: 'embedderModels',
        models: result.ids,
        ...(result.warning !== undefined ? { warning: result.warning } : {}),
      })
    } catch (error) {
      // Never fatal: a gateway that publishes no catalogue is normal, and free-text entry
      // has to keep working regardless (§9).
      post({
        type: 'embedderModels',
        models: [],
        warning: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** One SecretStorage key for the global key passphrase — there is only ever one. */
  const GLOBAL_PASSPHRASE_REF = 'tls:global:passphrase'

  /** `proxyError`: why the last proxy save was refused, shown on the panel rather than in the chat. */
  async function postNetwork(proxyError?: string): Promise<void> {
    const { config } = await configManager.load()
    // `passphraseRef` is dropped rather than sent: it is a pointer at a secret, and the UI
    // only ever needs to know whether one exists (invariant 7).
    const tls = { ...(config.tls ?? {}) }
    delete tls.passphraseRef
    post({
      type: 'network',
      settings: {
        ...(config.certDir !== undefined ? { certDir: config.certDir } : {}),
        tls,
        // The store, not config, decides this: the two can diverge, and only one of them
        // actually holds the passphrase.
        hasPassphrase: (await secrets.get(GLOBAL_PASSPHRASE_REF)) !== undefined,
        ...(workspaceRoot !== undefined ? { workspaceRoot } : {}),
        proxy: {
          ...(config.proxy?.http !== undefined ? { http: config.proxy.http } : {}),
          ...(config.proxy?.https !== undefined ? { https: config.proxy.https } : {}),
          ...(config.proxy?.noProxy !== undefined ? { noProxy: config.proxy.noProxy } : {}),
          // Booleans only: a proxy password never crosses the bridge (invariant 7).
          httpHasPassword: (await secrets.get(proxyPasswordRef('http'))) !== undefined,
          httpsHasPassword: (await secrets.get(proxyPasswordRef('https'))) !== undefined,
        },
        ...(proxyError !== undefined ? { proxyError } : {}),
      },
    })
  }

  /** Where a proxy's password is kept: never in config (§15), which holds the URL without it. */
  function proxyPasswordRef(kind: 'http' | 'https'): string {
    return `proxy:${kind}:password`
  }

  /*
   * Saves the http_request proxy. People write the URL with the login in it (http://user:pass@host:8080),
   * so that is what the box takes; the password is lifted into secret storage and the URL saved without
   * it. A URL with a username but no password keeps the stored password - so re-saving the form, which
   * never shows the password, does not wipe it - unless the username changed, since a password belongs
   * to its user.
   */
  async function handleSaveProxy(input: { http: string; https: string; noProxy: string }): Promise<void> {
    try {
      const { config } = await configManager.load()
      const next: { http?: string; https?: string; noProxy?: string } = {}
      for (const kind of ['http', 'https'] as const) {
        const raw = input[kind].trim()
        const ref = proxyPasswordRef(kind)
        if (raw.length === 0) {
          await secrets.delete(ref)
          continue
        }
        const split = splitProxyLogin(raw, `${kind.toUpperCase()} proxy`)
        const previousUser = (() => {
          try {
            const before = config.proxy?.[kind]
            return before === undefined ? undefined : splitProxyLogin(before).user
          } catch {
            return undefined
          }
        })()
        if (split.password !== undefined) await secrets.set(ref, split.password)
        else if (split.user === undefined || split.user !== previousUser) await secrets.delete(ref)
        next[kind] = split.url
      }
      if (input.noProxy.trim().length > 0) next.noProxy = input.noProxy.trim()
      await configManager.save('user', { proxy: Object.keys(next).length > 0 ? next : undefined })
      await postNetwork()
    } catch (error) {
      await postNetwork(error instanceof Error ? error.message : String(error))
    }
  }

  /** The proxy for http_request with passwords put back, or undefined when none is configured. */
  async function httpToolProxy(): Promise<{ http?: string; https?: string; noProxy?: string } | undefined> {
    const proxy = (await configManager.load()).config.proxy
    if (proxy === undefined || (proxy.http === undefined && proxy.https === undefined)) return undefined
    const withPassword = async (kind: 'http' | 'https'): Promise<string | undefined> => {
      const value = proxy[kind]
      if (value === undefined) return undefined
      const password = await secrets.get(proxyPasswordRef(kind))
      if (password === undefined) return value
      const url = new URL(value)
      url.password = encodeURIComponent(password)
      return url.toString().replace(/\/$/, '')
    }
    const http = await withPassword('http')
    const https = await withPassword('https')
    return { ...(http !== undefined ? { http } : {}), ...(https !== undefined ? { https } : {}), ...(proxy.noProxy !== undefined ? { noProxy: proxy.noProxy } : {}) }
  }

  /** The language servers panel: settings, and each language's server and state. */
  function postLsp(): void {
    post({
      type: 'lsp',
      provider: services.diagnostics !== undefined ? 'host' : diagnosticsProvider !== undefined ? 'servers' : 'none',
      settings: cachedLsp,
      languages: diagnosticsProvider?.status() ?? [],
    })
  }

  async function handleSaveNetwork(input: NetworkSettingsInput): Promise<void> {
    try {
      const certDir = input.certDir?.trim()
      if (certDir !== undefined && certDir.length > 0) {
        // Invariant 6, checked at save time so the error names the field rather than
        // surfacing later as a puzzling handshake failure.
        assertCertDirOutsideWorkspace(certDir, workspaceRoot)
      }

      if (input.passphrase !== undefined) {
        if (input.passphrase.length > 0) await secrets.set(GLOBAL_PASSPHRASE_REF, input.passphrase)
        else await secrets.delete(GLOBAL_PASSPHRASE_REF)
      }

      const tls = stripEmpty(input.tls) as NonNullable<LightCodeConfig['tls']>
      if ((await secrets.get(GLOBAL_PASSPHRASE_REF)) !== undefined)
        tls.passphraseRef = GLOBAL_PASSPHRASE_REF

      await configManager.save('user', {
        certDir: certDir !== undefined && certDir.length > 0 ? certDir : undefined,
        tls,
      })
      // Trust material changed, so the cached strategy — and the token it holds — is stale.
      cachedAuth = undefined
      await postNetwork()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function postSearch(): Promise<void> {
    const { config } = await configManager.load()
    const connections: SearchConnectionSummary[] = []
    for (const [id, store] of Object.entries(config.vectorStores ?? {})) {
      connections.push({
        id,
        label: store.label,
        kind: store.kind,
        url: store.url,
        ...(store.defaultIndex !== undefined ? { defaultIndex: store.defaultIndex } : {}),
        ...(store.caFile !== undefined ? { caFile: store.caFile } : {}),
        ...(store.rejectUnauthorized !== undefined
          ? { rejectUnauthorized: store.rejectUnauthorized }
          : {}),
        ...(store.limits !== undefined ? { limits: store.limits } : {}),
        // Booleans only — the values never cross the bridge (invariant 7).
        hasUsername: (await secrets.get(searchUserRefFor(id))) !== undefined,
        hasPassword: (await secrets.get(searchPasswordRefFor(id))) !== undefined,
      })
    }
    post({ type: 'search', connections, activeConnectionId: config.activeVectorStoreId })
    await postEmbedder(config)
  }

  /** Builds a client from unsaved form state, so Test and index listing work before saving. */
  async function clientFromInput(input: SearchConnectionInput): Promise<OpenSearchClient> {
    const { store, id } = await storeFromInput(input)
    return openSearchClientFor(store, id)
  }

  /** The connection as typed, credentials stored under its id so the resolver finds them. */
  async function storeFromInput(input: SearchConnectionInput): Promise<{ store: VectorStoreConfig; id: string }> {
    const id = input.id ?? '__unsaved__'
    if (input.username !== undefined && input.username.length > 0)
      await secrets.set(searchUserRefFor(id), input.username)
    if (input.password !== undefined && input.password.length > 0)
      await secrets.set(searchPasswordRefFor(id), input.password)

    const store: VectorStoreConfig = {
      kind: input.kind ?? 'opensearch',
      label: input.label.length > 0 ? input.label : 'Untitled',
      url: input.url,
      ...((await secrets.get(searchUserRefFor(id))) !== undefined
        ? { usernameRef: searchUserRefFor(id) }
        : {}),
      ...((await secrets.get(searchPasswordRefFor(id))) !== undefined
        ? { passwordRef: searchPasswordRefFor(id) }
        : {}),
      ...(input.caFile !== undefined && input.caFile.length > 0 ? { caFile: input.caFile } : {}),
      ...(input.rejectUnauthorized !== undefined
        ? { rejectUnauthorized: input.rejectUnauthorized }
        : {}),
    }
    return { store, id }
  }

  async function handleSaveSearchConnection(input: SearchConnectionInput): Promise<void> {
    try {
      if (input.url.trim().length === 0) {
        post({ type: 'error', message: 'Enter the cluster URL.' })
        return
      }
      const { config } = await configManager.load()
      const id = input.id ?? randomUUID()

      if (input.username !== undefined && input.username.length > 0)
        await secrets.set(searchUserRefFor(id), input.username)
      if (input.password !== undefined && input.password.length > 0)
        await secrets.set(searchPasswordRefFor(id), input.password)

      const store: VectorStoreConfig = {
        kind: input.kind ?? 'opensearch',
        label: input.label.trim().length > 0 ? input.label.trim() : 'OpenSearch',
        url: input.url.trim(),
        ...((await secrets.get(searchUserRefFor(id))) !== undefined
          ? { usernameRef: searchUserRefFor(id) }
          : {}),
        ...((await secrets.get(searchPasswordRefFor(id))) !== undefined
          ? { passwordRef: searchPasswordRefFor(id) }
          : {}),
        ...(input.defaultIndex !== undefined && input.defaultIndex.trim().length > 0
          ? { defaultIndex: input.defaultIndex.trim() }
          : {}),
        ...(input.caFile !== undefined && input.caFile.trim().length > 0
          ? { caFile: input.caFile.trim() }
          : {}),
        ...(input.rejectUnauthorized !== undefined
          ? { rejectUnauthorized: input.rejectUnauthorized }
          : {}),
        ...(input.limits !== undefined ? { limits: input.limits } : {}),
      }

      await configManager.save('user', { vectorStores: { ...config.vectorStores, [id]: store } })
      await postSearch()
      // Only after the write succeeded: the form uses this to decide it can close.
      post({ type: 'searchConnectionSaved', id })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleDeleteSearchConnection(id: string): Promise<void> {
    const { config } = await configManager.load()
    const remaining = { ...config.vectorStores }
    delete remaining[id]
    await secrets.delete(searchUserRefFor(id))
    await secrets.delete(searchPasswordRefFor(id))
    await configManager.save('user', {
      vectorStores: remaining,
      ...(config.activeVectorStoreId === id ? { activeVectorStoreId: undefined } : {}),
    })
    await postSearch()
  }

  async function handleRequestSearchIndexes(input: SearchConnectionInput): Promise<void> {
    try {
      const indexes = await (await clientFromInput(input)).listIndexes()
      post({ type: 'searchIndexes', indexes })
    } catch (error) {
      // Never fatal: `_cat` is often denied to a low-privilege account while `_search`
      // is allowed, so free-text entry has to keep working (§9).
      post({
        type: 'searchIndexes',
        indexes: [],
        warning: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async function handleTestSearchConnection(input: SearchConnectionInput): Promise<void> {
    try {
      // Spoken in the connection's own type: testing everything as OpenSearch let a Qdrant-typed
      // connection to an OpenSearch address pass here and fail at indexing (`rag/serverKind.ts`).
      const { store, id } = await storeFromInput(input)
      const detail = await probeVectorStore(httpClient, store.kind, await vectorStoreConnectionFor(store, id))
      post({ type: 'searchTestResult', ok: true, detail })
    } catch (error) {
      post({
        type: 'searchTestResult',
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /*
   * The context window the model's own server reports, per base URL and model id.
   *
   * Asked for directly: compaction should follow the model actually deployed - a self-hosted Qwen's
   * window is whatever its server was started with, which no table can know. Learned two ways: from
   * the `/models` reply (vLLM's `max_model_len` and friends), asked once per session and bounded at
   * ten seconds; and from the server's own refusal of an over-long request, which states the number.
   * A window set on the profile still wins over both.
   */
  const reportedWindows = new Map<string, number>()
  const windowProbes = new Map<string, Promise<void>>()
  function rememberWindows(baseUrl: string, windows: Record<string, number> | undefined): void {
    for (const [id, tokens] of Object.entries(windows ?? {})) reportedWindows.set(`${baseUrl}|${id}`, tokens)
  }
  /** The model catalogue for a profile: what VS Code offers for a Copilot profile, the gateway's otherwise. */
  async function listModelsFor(config: LightCodeConfig, profile: ProviderProfile, signal?: AbortSignal): Promise<ListModelsResult> {
    if (profile.wireFormat === 'vscode-lm') return listHostModels(services.languageModels, signal)
    return listModels(httpClient, profile, authStrategyFor(config, profile), signal)
  }

  async function reportedWindowFor(config: LightCodeConfig, profile: ProviderProfile): Promise<number | undefined> {
    if (profile.modelCapabilities?.contextWindow !== undefined) return undefined
    const key = `${profile.baseUrl}|${profile.model}`
    if (!reportedWindows.has(key) && !windowProbes.has(key)) {
      windowProbes.set(
        key,
        (async () => {
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 10_000)
          try {
            rememberWindows(profile.baseUrl, (await listModelsFor(config, profile, controller.signal)).windows)
          } catch {
            // A gateway with no catalogue is normal; the table and the refusal path remain.
          } finally {
            clearTimeout(timer)
          }
        })(),
      )
    }
    await windowProbes.get(key)
    return reportedWindows.get(key)
  }

  /** Tells the composer whether to offer image attachment for the active model (§9). */
  async function postCapabilities(): Promise<void> {
    try {
      const { config } = await configManager.load()
      const profile = resolveActiveProfile(config)
      const capabilities = withReportedWindow(
        resolveModelCapabilities(profile.model, profile.modelCapabilities),
        await reportedWindowFor(config, profile),
        profile.modelCapabilities,
      )
      post({
        type: 'capabilities',
        // A vision model reads images for a chat model that cannot, so attaching is offered then too.
        supportsVision: capabilities.supportsVision || visionModelFrom(config) !== undefined,
        // The Images box beside the model picker: what this model itself does, and whether the user set it.
        modelSeesImages: capabilities.supportsVision,
        imagesSetHere: profile.modelCapabilities?.supportsVision !== undefined,
        thinkingControl: thinkingControlFor(profile.model, profile.wireFormat, profile.modelCapabilities?.thinking),
        ...(profile.thinking !== undefined ? { thinkingLevel: profile.thinking.level } : {}),
        supportsTools: capabilities.supportsTools,
        contextWindow: capabilities.contextWindow,
      })
    } catch {
      // No profile configured yet — the composer simply offers no attachment button.
      post({ type: 'capabilities', supportsVision: false, supportsTools: true, contextWindow: 0 })
    }
  }

  async function handleRequestModels(input: ProfileInput): Promise<void> {
    try {
      const built = await profileFromForm(input)
      if ('problem' in built) {
        post({ type: 'models', models: [], warning: built.problem })
        return
      }

      const { config } = await configManager.load()
      const result = await listModelsFor(config, built.profile)
      rememberWindows(built.profile.baseUrl, result.windows)
      post({
        type: 'models',
        models: result.ids,
        ...(result.warning !== undefined ? { warning: result.warning } : {}),
      })
    } catch (error) {
      // listModels itself never throws; this catches config/secret failures above it.
      post({
        type: 'models',
        models: [],
        warning: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async function handleTestConnection(input: ProfileInput): Promise<void> {
    try {
      const built = await profileFromForm(input)
      if ('problem' in built) {
        post({ type: 'testConnectionResult', ok: false, steps: [{ step: 'certificates', status: 'failed', detail: built.problem }] })
        return
      }

      const { config } = await configManager.load()
      const result =
        built.profile.wireFormat === 'vscode-lm'
          ? await testHostModels(services.languageModels, built.profile.model)
          : await testConnection(built.profile, buildAuthContext(config, built.profile), httpClient)
      post({ type: 'testConnectionResult', ok: result.ok, steps: result.steps })
    } catch (error) {
      post({
        type: 'testConnectionResult',
        ok: false,
        steps: [
          {
            step: 'certificates',
            status: 'failed',
            detail: error instanceof Error ? error.message : String(error),
          },
        ],
      })
    }
  }

  /** What this machine has to offer, so the chooser shows counts rather than category names. */
  async function handleRequestShareSections(): Promise<void> {
    try {
      const { config } = await configManager.load()
      post({
        type: 'shareSections',
        direction: 'export',
        sections: describeSections(config),
        selected: defaultSelection(config),
      })
    } catch (error) {
      post({
        type: 'shareSections',
        direction: 'export',
        sections: [],
        selected: [],
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Opens an import file and reports what is in it, changing nothing.
   *
   * Split out of `handleImportConfig` because the import used to read and save in one act — so the
   * first sight of what a colleague's file contained was your own settings already replaced. This
   * is the "show what is going to be imported" half, and it is also what makes the section
   * chooser possible on the way in as well as out.
   */
  async function handlePreviewImport(): Promise<void> {
    const fail = (message: string): void => {
      post({ type: 'shareSections', direction: 'import', sections: [], selected: [], error: message })
    }
    try {
      const source = await ui.showOpenDialog({ kind: 'file', extensions: ['json'] })
      if (source === undefined) return

      // Validated here, so a malformed file is reported before anything is ticked rather than
      // after it is approved. `parseConfig` throws with a readable, field-level message.
      const imported = parseConfig(await fs.readFile(source, 'utf8'))
      post({
        type: 'shareSections',
        direction: 'import',
        sections: describeSections(imported),
        /*
         * Only what the file actually has. `defaultSelection` also drops the off-by-default
         * sections, which is right on the way out and wrong here: somebody who deliberately
         * exported their schedules and sent them expects to see them offered.
         */
        selected: describeSections(imported)
          .filter((section) => section.present)
          .map((section) => section.id),
        path: source,
      })
    } catch (error) {
      fail(error instanceof Error ? error.message : String(error))
    }
  }

  /**
   * Config export never includes secrets — the config file only ever holds `apiKeyRef` pointers,
   * never key values (§15). What `sections` controls is which *settings* travel, which is a
   * separate question: some of a config is about one machine, and some of it is nobody else's
   * business. See `config/share.ts`.
   */
  /**
   * Saves the source archive the package carries. A copy of a file built at package time, not
   * something assembled now: the extension has no repository to read, and a zip made at build time
   * is exactly the source of the build that is running.
   */
  /** Largest file the panel may hand over to be saved: a diagram PNG is a few hundred KB. */
  const SAVE_FILE_LIMIT = 20 * 1024 * 1024

  /**
   * Saves a file the panel made - a diagram as SVG or PNG - where the user picks, through the host's
   * own Save dialog. The name is the panel's suggestion only; the path is whatever the dialog returns.
   */
  async function handleSaveFile(requestId: string, name: string, base64: string): Promise<void> {
    const answer = (result: { path?: string; error?: string }): void => post({ type: 'fileSaved', requestId, ...result })
    const bytes = Buffer.from(base64, 'base64')
    if (bytes.length === 0 || bytes.length > SAVE_FILE_LIMIT) {
      answer({ error: bytes.length === 0 ? 'There was nothing to save.' : 'That file is too large to save from here.' })
      return
    }
    // Only the dialog's suggestion, never a path: no folders, nothing Windows refuses in a file name.
    const safeName =
      [...path.basename(name)].map((c) => (c.charCodeAt(0) < 32 || '<>:"/\\|?*'.includes(c) ? '-' : c)).join('') || 'file'
    const extension = path.extname(safeName).slice(1)
    try {
      const target = await ui.showSaveDialog({
        defaultName: workspaceRoot !== undefined ? path.join(workspaceRoot, safeName) : safeName,
        ...(extension.length > 0 ? { extensions: [extension] } : {}),
      })
      if (target === undefined) {
        answer({})
        return
      }
      await fs.writeFile(target, bytes)
      answer({ path: target })
    } catch (error) {
      answer({ error: `Could not save it: ${error instanceof Error ? error.message : String(error)}` })
    }
  }

  async function handleExportSource(): Promise<void> {
    const archive = services.sourceArchive
    if (archive === undefined) return
    try {
      await fs.access(archive.path)
    } catch {
      post({
        type: 'error',
        message: `This build does not carry its source archive (${archive.path} is missing). Packages built with "pnpm package" include it.`,
      })
      return
    }
    try {
      const target = await ui.showSaveDialog({ defaultName: archive.defaultName, extensions: ['zip'] })
      if (target === undefined) return
      await fs.copyFile(archive.path, target)
      ui.showInfo(
        `Saved the Light Code source to ${target}. Extract it, open the folder in VS Code, and follow START_HERE.md — it builds as it stands.`,
      )
    } catch (error) {
      post({ type: 'error', message: `Could not save the source: ${error instanceof Error ? error.message : String(error)}` })
    }
  }

  async function handleExportConfig(sections?: string[]): Promise<void> {
    try {
      const { config } = await configManager.load()
      const chosen =
        sections ?? SHARE_SECTIONS.map((section) => section.id)
      const exported = buildExport(config, chosen as ShareSectionId[])

      const target = await ui.showSaveDialog({
        defaultName: 'light-code-config.json',
        extensions: ['json'],
      })
      if (target === undefined) return
      await fs.writeFile(target, JSON.stringify(exported, null, 2), 'utf8')

      /*
       * Counted from what was actually written, not from what was ticked. A section can be
       * selected and contribute nothing, and telling somebody they exported eight things when the
       * file holds three is how a colleague ends up debugging an import that was never going to
       * carry what they expected.
       */
      const written = describeSections(exported).filter((section) => section.present)
      const needed = written.flatMap((section) => section.secretRefs)
      ui.showInfo(
        needed.length === 0
          ? `Exported ${String(written.length)} section(s) to ${target}.`
          : `Exported ${String(written.length)} section(s) to ${target}. Whoever imports it will need to enter: ${needed.join(', ')}.`,
      )
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleImportConfig(request: { path?: string; sections?: string[] }): Promise<void> {
    try {
      // Reuses the file the preview opened when there is one, so nobody is made to find it twice.
      const source = request.path ?? (await ui.showOpenDialog({ kind: 'file', extensions: ['json'] }))
      if (source === undefined) return

      const raw = await fs.readFile(source, 'utf8')
      const imported = parseConfig(raw) // throws ConfigValidationError with a readable message on bad input
      const chosen = (request.sections ?? SHARE_SECTIONS.map((section) => section.id)) as ShareSectionId[]

      const { config: existing } = await configManager.load()
      // Section by section, replacing rather than merging — see `applyImport` for why merging a
      // list has no honest answer.
      const merged = applyImport(existing, imported, chosen)

      // Exports deliberately carry no secrets, so an imported profile's `apiKeyRef`
      // points at a secret this machine may not have. Downgrade those to `none` rather
      // than leaving a dangling reference that fails later at request time, and name
      // the affected profiles so the user knows exactly which keys to re-enter.
      const needKeys: string[] = []
      const reconciled = await Promise.all(
        (merged.profiles ?? []).map(async (profile): Promise<ProviderProfile> => {
          if (profile.auth.type !== 'apiKey') return profile
          if ((await secrets.get(profile.auth.apiKeyRef)) !== undefined) return profile
          needKeys.push(profile.label)
          return { ...profile, auth: { type: 'none' } }
        }),
      )

      /*
       * The project section belongs to the open project, never to global settings.
       *
       * It is stored per project; written at top level it would become every project's name. So
       * `project` is kept out of the global save whether or not it was imported — `existing`
       * holds the open project's values, and saving those globally would leak them too — and an
       * imported one is written to this project's own settings.
       */
      const { project: importedProject, observers: importedObservers } = merged
      /*
       * Only the chosen sections are written. `existing` is the *merged* view — global settings with
       * this project's own values and the repository's settings file laid over them — so saving all
       * of it, as this once did, copied those into the global settings of every project. A key the
       * imported file lacks is written as absent, which removes it: a section is replaced whole.
       */
      const patch: Record<string, unknown> = {}
      for (const section of SHARE_SECTIONS) {
        if (!chosen.includes(section.id) || section.id === 'project' || section.id === 'observers') continue
        for (const key of section.keys) patch[key] = key === 'profiles' && merged.profiles !== undefined ? reconciled : merged[key]
        // A nested section writes its whole block back; `applyImport` changed only its path inside it.
        for (const path of section.nested ?? []) {
          const head = path.split('.')[0] as keyof LightCodeConfig
          patch[head] = merged[head]
        }
      }
      await configManager.save('user', patch as LightCodeConfig)
      if (chosen.includes('project')) {
        if (workspaceRoot === undefined) {
          ui.showWarning('The project name and search scope were not imported: no folder is open to apply them to.')
        } else {
          await configManager.saveForWorkspace({ project: importedProject ?? undefined })
          await postProject()
        }
      }
      // Per project for the same reason, and never globally: auditing one project is not auditing all.
      if (chosen.includes('observers')) {
        if (workspaceRoot === undefined) {
          ui.showWarning('The Auditor and Anti Hallucinator settings were not imported: no folder is open to apply them to.')
        } else {
          await configManager.saveForWorkspace({ observers: importedObservers ?? undefined })
          await applyObserverSettings()
        }
      }
      await postProfiles()
      // The Agents tab lists these as the models a role can be given, so it goes stale the moment
      // the list changes — a provider added and then not offered reads as the tab being broken.
      await postAgents()
      /*
       * Everything else an import can have moved. Before this, importing anything but providers
       * left every other tab showing what was there a moment ago until the panel was reopened —
       * which reads exactly like the import having silently done nothing.
       */
      await postSkills()
      await postSettings()

      /*
       * Named individually rather than counted. "Re-enter 3 credentials" leaves somebody hunting
       * through tabs; naming them is the difference between a to-do and a puzzle.
       */
      const stillNeeded = describeSections(merged)
        .filter((section) => chosen.includes(section.id as ShareSectionId))
        .flatMap((section) => section.secretRefs)
        .filter((ref) => !needKeys.some((label) => ref.startsWith(`${label}:`)))

      const toEnter = [...needKeys.map((label) => `${label}: API key`), ...stillNeeded]
      ui.showInfo(
        toEnter.length > 0
          ? `Config imported. Credentials to enter: ${toEnter.join(', ')} (exports never include secrets).`
          : 'Config imported.',
      )
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleRollback(): Promise<void> {
    if (shadowGit === undefined || taskCheckpoint === undefined) {
      post({ type: 'error', message: 'There is no checkpoint to roll back to.' })
      return
    }
    try {
      if (services.sharedWorkspace === true) {
        /*
         * Other chats may be editing this codebase right now (Fire Code). Restoring the whole workspace would
         * undo their work too, so only the files this chat's edit tools changed go back. Changes made
         * through shell commands cannot be attributed to a chat, and are said not to be undone.
         */
        /*
         * A file another chat also changed since this chat's checkpoint: restoring it would discard
         * that chat's work as well. Asked, never assumed - and left alone unless the user says so.
         */
        let targets = [...changedFiles]
        let kept: string[] = []
        if (changeLedger !== undefined) {
          const shared = await changeLedger.othersSince(targets, taskCheckpoint.createdAt)
          if (shared.size > 0) {
            const shown = (file: string): string => path.relative(workspaceRoot ?? '', file).split(path.sep).join('/')
            const detail = [...shared].map(([file, chats]) => `${shown(file)} (${chats.join(', ')})`).join('; ')
            const all = await ui.showActionMessage(
              `Another chat also changed ${String(shared.size)} of these files after this chat started: ${detail}. Rolling them back would undo that chat's changes too.`,
              'Roll those back too',
              'warning',
            )
            if (!all) {
              kept = [...shared.keys()].map(shown)
              targets = targets.filter((file) => !shared.has(file))
            }
          }
        }
        const { restored, removed } = await shadowGit.restoreFiles(taskCheckpoint, targets)
        const files = [...restored, ...removed]
        const keptNote = kept.length > 0 ? ` Left as they are, because another chat changed them too: ${kept.join(', ')}.` : ''
        conversation.addUserMessage(
          (files.length === 0
            ? 'I pressed Rollback, but there was nothing of yours to undo.'
            : `I rolled back the files you changed: ${files.join(', ')}. Other chats' work and changes made by shell commands were left as they are.`) + keptNote,
        )
        ui.showInfo(
          (files.length === 0 ? 'Nothing rolled back.' : `Rolled back ${String(files.length)} file(s) this chat changed.`) +
            (kept.length > 0 ? ` Kept ${String(kept.length)} another chat also changed.` : ''),
        )
      } else {
        await shadowGit.restore(taskCheckpoint)
        // The model's view of the files is now stale — say so rather than letting it keep
        // editing against content that no longer exists.
        conversation.addUserMessage('I rolled the workspace back to its state before your edits.')
        ui.showInfo('Workspace rolled back.')
      }
      taskCheckpoint = undefined
      changedFiles.clear()
      readFiles.clear()
      readStamps.clear()
      post({ type: 'rolledBack' })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Writes Python tool source with a model chosen for code, when one is configured.
   *
   * Built here rather than in a host because building a provider means auth strategies, TLS
   * material and the wire adapter — the most security-sensitive construction in the product.
   * Duplicating that outside core to keep a feature host-only would be a far worse trade than the
   * one config key this adds, and the key is absent by default, so nothing changes for anyone who
   * does not set it.
   */
  /**
   * The expert, when this host consults a provider profile rather than the Claude CLI.
   *
   * Deliberately the same shape as `codeGeneratorFor` below, because it is the same act: one
   * request to a *different* configured profile, no tools offered, the text that comes back. The
   * differences from the CLI expert are all absences — no budget, no cost, no session — and they
   * are absences in this function rather than options set to zero somewhere.
   */
  /**
   * Sends one question to one specialist, whichever kind it is.
   *
   * The two paths differ only in *who* answers: the role's prompt, the briefing, the question and
   * the named files are assembled identically, so a reviewer behaves the same whether it is Claude
   * or a gateway. Folding that into one function is what keeps it true — two assemblies would
   * drift, and the symptom would be a role subtly better on one backend than the other.
   */
  /**
   * A consultation, under the chat's strategy when one is set (`strategy/strategy.ts`): a round past a loop's
   * maximum is refused, the judging role is told the condition and asked for its verdict, a read-only step gets no
   * tool that changes anything, and the answer comes back with where the loop stands - counted from consultations
   * that actually ran here, never from what the agent says.
   */
  async function consultAgent(
    agent: ResolvedAgent,
    request: { question: string; files?: string[] | undefined; signal?: AbortSignal | undefined; parallel?: boolean | undefined },
  ): Promise<{ advice: string; label: string }> {
    const strategy = activeStrategy
    if (strategy === undefined) {
      // Asked alongside the consultation, so it costs no waiting: advice for the main agent, never a change of who answers.
      const suggestion = suggestRole(agent, request.question)
      const answer = await consultAgentNow(agent, request, false)
      const note = await suggestion
      return note === undefined ? answer : { ...answer, advice: `${answer.advice}\n\n${note}` }
    }
    const name = (role: string): string => roleInfo(role, cachedAgentDefinitions).name
    const planned = beforeConsult(strategy, strategyProgress, strategyLastRole, agent.role, name)
    if (planned.refuse !== undefined) {
      recordExchange({ at: Date.now(), role: agent.role, question: request.question.slice(0, 4_000), answer: '', refused: planned.refuse })
      throw new Error(planned.refuse)
    }
    /*
     * `@` references in a step's instructions are resolved here, exactly as in a typed message: the user named the
     * files, so there is nothing to approve, and confinement and the deny list apply as they do to `@` in the chat.
     */
    let stepNotes = planned.addToPrompt
    if (stepNotes.includes('@') && workspaceRoot !== undefined) {
      const mentioned = await resolveMentions(stepNotes, { fs: new NodeFileSystem(), workspaceRoot, denylist, siblings: mentionCodebases() }).catch(() => [])
      if (mentioned.length > 0) stepNotes = attachMentions(stepNotes, mentioned)
    }
    /*
     * Hand-overs go from specialist to specialist, not through the main agent (asked for: "agents should have their own
     * context, when following the strategy, main chat context should not fill up"). The latest full answer of every step
     * connected into this one is attached here, and the specialist is asked for a short summary, which is all the main
     * agent is given back (`answerForMain`).
     */
    const handed = handOverSources(strategy, agent.role)
      .map((role) => ({ role, answer: latestStrategyAnswer(role) }))
      .filter((entry): entry is { role: string; answer: string } => entry.answer !== undefined)
      .map((entry) => `## Handed over from ${name(entry.role)} (its latest answer, passed on directly)\n\n${entry.answer.length > HANDOVER_LIMIT ? `${entry.answer.slice(0, HANDOVER_LIMIT)}… [cut at ${String(HANDOVER_LIMIT)} characters]` : entry.answer}`)
    const question = [request.question, ...handed, ...(stepNotes.length > 0 ? [stepNotes] : []), SUMMARY_REQUEST].join('\n\n')
    // Shown as running in the Strategy window and on its button while it works.
    strategyRunning.add(agent.role)
    strategyLastRole = agent.role
    void postStrategies()
    let answer: { advice: string; label: string }
    /*
     * Checked contracts: every required item the answer leaves out is asked for again, of the same specialist, twice
     * at most, before anything moves on - asked for after "will there be any data contract between agents". A plain
     * text check, so no model is asked whether a contract was kept.
     */
    const askedAgain = new Map<string, number>()
    let checks: ReturnType<typeof contractCheck>
    try {
      answer = await consultAgentNow(agent, { ...request, question }, planned.readOnly)
      checks = contractCheck(strategy, agent.role, answer.advice)
      for (let attempt = 0; attempt < MAX_CONTRACT_RETRIES && checks.some((check) => check.missing.length > 0); attempt += 1) {
        const missing = [...new Set(checks.flatMap((check) => check.missing))]
        for (const check of checks) if (check.missing.length > 0) askedAgain.set(check.edgeId, (askedAgain.get(check.edgeId) ?? 0) + 1)
        const more = await consultAgentNow(agent, { ...request, question: askForMissing(missing, answer.advice) }, planned.readOnly)
        answer = { ...answer, advice: `${answer.advice}\n\n${more.advice}` }
        checks = contractCheck(strategy, agent.role, answer.advice)
      }
    } finally {
      strategyRunning.delete(agent.role)
    }
    const before = strategyProgress
    const recorded = afterConsult(strategy, strategyProgress, agent.role, answer.advice, name, await judgeLoops(strategy, agent.role, answer.advice, name))
    strategyProgress = recorded.progress
    // What the main agent asked, not the strategy's notes to the specialist: those are the specialist's instructions,
    // and through `strategy_history` they would reach the main agent's context.
    const exchange = exchangeOf(agent.role, request.question, answer.advice, before, recorded.progress, request.parallel === true)
    recordExchange(checks.length > 0 ? { ...exchange, contracts: checks.map((check) => ({ ...check, askedAgain: askedAgain.get(check.edgeId) ?? 0 })) } : exchange)
    strategyAnswers.set(agent.role, answer.advice)
    strategyLastRole = agent.role
    persistSoon()
    void postStrategies()
    // The main agent is told only when a hand-over is incomplete or took asking again - a kept contract needs no words.
    const contractNotes = checks
      .filter((check) => check.missing.length > 0 || (askedAgain.get(check.edgeId) ?? 0) > 0)
      .map((check) =>
        check.missing.length > 0
          ? `[Strategy] The hand-over to ${name(check.to)} is incomplete even after asking again: missing ${check.missing.join(', ')}. Pass on what arrived and say plainly what is missing.`
          : `[Strategy] The hand-over to ${name(check.to)} is complete (${check.required.join(', ')}), after asking ${name(agent.role)} again for what it had left out.`,
      )
    const decisionNotes = [...(await scoreHandOvers(strategy, agent, request, answer, planned.readOnly, name)), ...(await chooseBranch(strategy, agent.role, answer.advice, name))]
    const notes = [...contractNotes, ...(recorded.note !== undefined ? [recorded.note] : []), ...decisionNotes]
    // The main agent gets the summary; the whole answer went into the record and on to the next step.
    const forMain = answerForMain(answer.advice, name(agent.role))
    return { ...answer, advice: notes.length > 0 ? `${forMain}\n\n${notes.join('\n')}` : forMain }
  }

  /**
   * Hand-over scores (decision model): for each connector out of this step with a contract, how completely the answer
   * gives what was agreed. Below `DEFAULT_HANDOVER_THRESHOLD` the specialist is asked once more for it, and the main
   * agent is told. Nothing without a decision model; a score it is not given changes nothing.
   */
  async function scoreHandOvers(
    strategy: Strategy,
    agent: ResolvedAgent,
    request: { question: string; files?: string[] | undefined; signal?: AbortSignal | undefined; parallel?: boolean | undefined },
    answer: { advice: string; label: string },
    readOnly: boolean,
    name: (role: string) => string,
  ): Promise<string[]> {
    if (cachedDecision?.profileId === undefined || cachedDecision.scoreHandOvers === false) return []
    const notes: string[] = []
    for (const edge of strategy.edges) {
      const from = strategy.nodes.find((node) => node.id === edge.from)
      if (from?.role !== agent.role || edge.contract === undefined || edge.contract.trim().length === 0) continue
      const to = strategy.nodes.find((node) => node.id === edge.to)
      const target = to !== undefined ? name(to.role) : 'the next step'
      const decision = await askDecisionModel(`Hand-over ${name(agent.role)} → ${target}`, handoverQuestion(edge.contract, answer.advice), (d) =>
        d.score === undefined ? 'no score' : d.score < DEFAULT_HANDOVER_THRESHOLD ? `incomplete (${d.score.toFixed(2)})` : `complete (${d.score.toFixed(2)})`,
      )
      if (decision?.score === undefined || decision.score >= DEFAULT_HANDOVER_THRESHOLD) continue
      const more = await consultAgentNow(
        agent,
        { ...request, question: `Your answer does not seem to give what was agreed for the hand-over to ${target}: ${edge.contract.trim()}. Give that now, briefly.\n\nYour answer was:\n${answer.advice.slice(0, 12_000)}` },
        readOnly,
      ).catch(() => undefined)
      if (more !== undefined) {
        answer.advice = `${answer.advice}\n\n${more.advice}`
        strategyAnswers.set(agent.role, answer.advice)
      }
      notes.push(`[Strategy] The decision model scored the hand-over to ${target} at ${decision.score.toFixed(2)} against what was agreed ("${edge.contract.trim()}"), so ${name(agent.role)} was asked once more for it.`)
    }
    return notes
  }

  /**
   * Monitoring triage (Fire Code): before an alert is announced, the probability that it needs a person now, from its
   * headline and alerted rows. Null without a decision model or without an answer - Fire Code then notifies as set.
   */
  async function triageAlert(context: Record<string, unknown>): Promise<{ needsHuman: number } | null> {
    if (cachedDecision?.profileId === undefined || cachedDecision.triageAlerts === false) return null
    const decision = await askDecisionModel('Monitoring triage', triageQuestion(context), (d) => `needs a person now: ${(d.probabilities?.['yes'] ?? 0).toFixed(2)}`)
    const yes = decision?.probabilities?.['yes']
    return decision?.ok === true && yes !== undefined ? { needsHuman: yes } : null
  }

  /**
   * Which skill and which tool this request needs, from the decision model - asked for: "right skill to choose and right
   * tool to choose, can we make the decision model to choose that too?". Two choice questions at once (skills that are not
   * always in the prompt; the turn's tools, hidden ones included, but not the loop's own control tools). Advice only:
   * appended to the request, so the tool block and the prompt's prefix never change (section 12), and every call is
   * still approved as always. Empty without a decision model, with it switched off, or when nothing stands out.
   */
  const SUGGEST_TIMEOUT_MS = 4_000
  /** With a reranker, the picks are chosen among this many skills and this many tools. */
  const PICKS_NARROWED = 10
  async function suggestSkillsAndTools(text: string, registry: ToolRegistry): Promise<string> {
    const picks = chatPicks
    if (cachedDecision?.profileId === undefined || picks === undefined || text.trim().length < 6) return ''
    const asked = withRecentChat(text, conversation.toArray())
    let usable = skills.filter((skill) => skill.always !== true)
    const control = new Set(['attempt_completion', 'ask_followup_question', 'call_tool', 'search_docs', 'forget_docs', 'read_tool_result', 'ask_user_form', 'light_code_help', 'update_plan', 'plan_progress'])
    let tools = registry.list().filter((tool) => !control.has(tool.name))
    /*
     * With a reranker too (asked for: "when both are set up, they should work with each other well"): the reranker
     * narrows every skill and tool to the most relevant few, and the decision model chooses among those - a choice
     * between ten options is one it can be sure about, a choice between a hundred and thirty is not. Without the
     * reranker, or when it does not answer, every option as before.
     */
    // Two seconds at most: the picks are made before the reply starts.
    const narrowing = rerankingFor('picks', 2_000)
    if (narrowing !== undefined) {
      const few = { ...narrowing, minScore: 0 }
      const [skillOrder, toolOrder] = await Promise.all([
        picks !== 'tools' && usable.length > PICKS_NARROWED ? reorder(few, asked, usable, (skill) => `${skill.name}\n${skill.description}`, PICKS_NARROWED) : undefined,
        picks !== 'skills' && tools.length > PICKS_NARROWED ? reorder(few, asked, tools, (tool) => `${tool.name}\n${tool.description}`, PICKS_NARROWED) : undefined,
      ])
      if (skillOrder?.reranked === true) usable = skillOrder.items.map((entry) => entry.item)
      if (toolOrder?.reranked === true) tools = toolOrder.items.map((entry) => entry.item)
    }
    const [skillDecision, toolDecision] = await Promise.all([
      // At most four seconds before the reply starts: a suggestion that comes later is not worth the wait.
      picks !== 'tools' && usable.length > 0 ? askDecisionModel('Skill for this request', skillQuestion(asked, usable), (d) => `best ${d.best?.id ?? '?'} ${(d.best?.probability ?? 0).toFixed(2)}`, undefined, SUGGEST_TIMEOUT_MS) : Promise.resolve(undefined),
      picks !== 'skills' && tools.length > 0 ? askDecisionModel('Tool for this request', toolQuestion(asked, tools), (d) => `best ${d.best?.id ?? '?'} ${(d.best?.probability ?? 0).toFixed(2)}`, undefined, SUGGEST_TIMEOUT_MS) : Promise.resolve(undefined),
    ])
    const threshold = cachedDecision.suggestThreshold
    const skillPicks = picked(skillDecision, threshold).map((pick) => ({ ...pick, filePath: usable.find((skill) => skill.name === pick.id)?.filePath }))
    const toolPicks = picked(toolDecision, threshold).map((pick) => ({ ...pick, hidden: registry.isDispatchOnly(pick.id) }))
    return describeSuggestions(skillPicks, toolPicks)
  }

  /** The decision step (`decides` on a step): which connector to follow next, told to the main agent. */
  async function chooseBranch(strategy: Strategy, role: string, answer: string, name: (role: string) => string): Promise<string[]> {
    if (cachedDecision?.profileId === undefined) return []
    const choice = branchChoice(strategy, role, name)
    if (choice === undefined) return []
    const threshold = cachedDecision.routeThreshold ?? DEFAULT_ROUTE_THRESHOLD
    const decision = await askDecisionModel(
      `Decision step after ${name(role)}`,
      { kind: 'choice', question: choice.question, options: choice.options, inputs: { text: `${name(role)} answered:\n${answer.slice(0, 16_000)}` } },
      (d) => (d.best !== undefined && d.best.probability >= threshold ? `go to ${choice.options.find((o) => o.id === d.best?.id)?.label ?? '?'}` : 'left to the main agent'),
    )
    const best = decision?.best
    const picked = best !== undefined && best.probability >= threshold ? choice.options.find((option) => option.id === best.id) : undefined
    if (picked === undefined || best === undefined) {
      return [`[Strategy] Decision step after ${name(role)}: the decision model was not sure which way to go${decision?.ok === false ? ' (it did not answer)' : ''} - choose from the connectors yourself.`]
    }
    return [`[Strategy] Decision step after ${name(role)}: the decision model picks ${picked.label}${picked.description !== undefined ? ` (${picked.description})` : ''}, probability ${best.probability.toFixed(2)}. Go there next.`]
  }

  /**
   * Agent team, during a turn, no strategy: when the main agent consults one specialist, whether the decision model
   * thinks another fits the question better. Advice in the result only - the consultation goes ahead as asked.
   */
  async function suggestRole(agent: ResolvedAgent, question: string): Promise<string | undefined> {
    if (cachedDecision?.profileId === undefined || cachedDecision.suggestRoles === false || turnModeId !== 'agent-team') return undefined
    const team = cachedTeam.filter((candidate) => candidate.available)
    if (team.length < 2) return undefined
    const threshold = cachedDecision.routeThreshold ?? DEFAULT_ROUTE_THRESHOLD
    const decision = await askDecisionModel('Role suggestion during a turn', routeQuestion(question, team, []), (d) => `best ${d.best?.id ?? '?'} ${(d.best?.probability ?? 0).toFixed(2)}`).catch(() => undefined)
    if (decision === undefined) return undefined
    return roleSuggestion(decision, agent.role, threshold, (role) => team.find((candidate) => candidate.role === role)?.name ?? role)
  }

  /**
   * The full answers of this topic's consultations, by role, for hand-overs. Kept whole in memory (the exchange log keeps
   * 4,000 characters each); after a restart the log's copy stands in.
   */
  const strategyAnswers = new Map<string, string>()
  /** When this topic's run of the strategy began: an earlier topic's answers are never handed over. */
  let strategyTopicSince = 0
  const HANDOVER_LIMIT = 24_000
  function resetHandOvers(since = Date.now()): void {
    strategyAnswers.clear()
    strategyTopicSince = since
  }
  function latestStrategyAnswer(role: string): string | undefined {
    const kept = strategyAnswers.get(role)
    if (kept !== undefined) return kept
    const logged = [...strategyExchanges]
      .reverse()
      .find((exchange) => exchange.role === role && exchange.at >= strategyTopicSince && exchange.refused === undefined && exchange.answer.length > 0)
    return logged?.answer
  }

  function recordExchange(exchange: StrategyExchange): void {
    strategyExchanges = [...strategyExchanges, exchange].slice(-MAX_EXCHANGES)
    persistSoon()
    void postStrategies()
  }

  /**
   * Every specialist consultation, recorded for the Auditor with the role and the model behind it (asked for: "Auditor
   * should be able to provide a report on what roles models taken place to implement a task"). The one place every
   * consultation passes through, so a path added later is recorded too.
   */
  async function consultAgentNow(
    resolved: ResolvedAgent,
    request: { question: string; files?: string[] | undefined; signal?: AbortSignal | undefined },
    readOnly: boolean,
  ): Promise<{ advice: string; label: string }> {
    const started = Date.now()
    const model = resolved.kind === 'cli' ? 'Claude CLI' : (resolved.model ?? ((await loadSettings()).profiles ?? []).find((p) => p.id === resolved.profileId)?.model ?? resolved.label)
    const record = (ok: boolean): void =>
      observerHub.event({ kind: 'consultation', at: Date.now(), role: resolved.role, name: resolved.name, model, ms: Date.now() - started, ok, ...(readOnly ? { readOnly: true } : {}) })
    try {
      const answer = await consultAgentInner(resolved, request, readOnly)
      record(true)
      return answer
    } catch (error) {
      record(false)
      throw error
    }
  }

  async function consultAgentInner(
    resolved: ResolvedAgent,
    request: { question: string; files?: string[] | undefined; signal?: AbortSignal | undefined },
    readOnly: boolean,
  ): Promise<{ advice: string; label: string }> {
    // A read-only step of the strategy: nothing that changes anything, whatever the role may do elsewhere.
    const agent: ResolvedAgent = readOnly ? { ...resolved, canWrite: false } : resolved
    /*
     * A role with no tools (the programmer and tester by default) still gets look_at_image when a vision model is set
     * and the question names an image: nothing else can show it the picture. Said in the question, since its preamble
     * says it has no tools.
     */
    const imageOnly = !agent.usesTools && cachedVisionSet && IMAGE_PATH.test(request.question)
    const prompt = buildAgentPrompt({
      prompt: agent.prompt,
      question: imageOnly
        ? `${request.question}\n\n(You do have one tool here: look_at_image, to have the vision model read an image path named above. Use it for any image this question depends on.)`
        : request.question,
      // Decides the preamble as well as whether tools are offered below, so the two can never
      // disagree — a specialist told it can read, and then given nothing to read with, wastes a
      // step discovering that.
      usesTools: agent.usesTools,
      canWrite: agent.canWrite,
      ...(request.files !== undefined ? { files: request.files } : {}),
      /*
       * What exists in this workspace.
       *
       * Without it a specialist advises as though the assistant were a bare shell — proposing by
       * hand what a configured tool already does, or inventing a procedure an existing skill
       * documents. See `agents/briefing.ts` for why names are worth the tokens and schemas are not.
       */
      briefing: buildAgentBriefing({
        tools: agentBriefingTools?.() ?? [],
        skills,
        /*
         * Who else exists, so a plan cannot name a specialist nobody set up.
         *
         * Built here, above the `kind` branch, which is the point: the Claude CLI expert and a
         * provider-profile expert are given byte-identical briefings, so making a different model
         * the expert cannot change what it knows about the team. `briefing.test.ts` pins that,
         * because the two paths diverging is invisible until somebody switches expert and gets a
         * worse plan for no reason they could name.
         */
        team: cachedTeam,
        self: agent.role,
      }),
    })

    if (agent.kind === 'cli') {
      const cli = expertCli
      if (cli === undefined || !cli.available) throw new Error('The Claude CLI is not available.')

      /*
       * The bill does not care which role Claude is answering as.
       *
       * `recordConsultation` was wired only into `ask_expert` — the tool that predates roles — so
       * once Claude could be assigned to *any* role, a reviewer or a librarian backed by the CLI
       * spent real money that the meter never saw and the per-task budget never checked. Nothing
       * was visibly wrong: the spend panel simply under-reported, and a limit the user had set
       * quietly did not apply. That is §12b's own objection to the keep-alive timer — something
       * that spends money invisibly is the version nobody should trust — arriving through a
       * different door.
       *
       * Checked before the call and recorded after it, in the one place every CLI consultation
       * passes through, so a role added later is covered without anybody remembering.
       */
      if (cachedBudgetMatters) {
        const verdict = checkExpertBudget(expertSpend, effectiveExpertLimits())
        if (!verdict.allowed) throw new Error(verdict.message)
      }

      const answer = await consultExpert(cli, {
        question: prompt,
        /*
         * The workspace, so Claude's own Read/Grep resolve against the project rather than
         * wherever this process was started. Falls back to the process directory when no folder
         * is open — the consultation is still worth having without one.
         */
        cwd: workspaceRoot ?? process.cwd(),
        ...(request.signal !== undefined ? { signal: request.signal } : {}),
      })
      // Recorded even when it failed: a consultation that errored partway can still have been
      // charged, and a meter that only counts successes drifts quietly downwards.
      recordConsultation({
        isError: answer.isError,
        ...(answer.costUsd !== undefined ? { costUsd: answer.costUsd } : {}),
      })

      if (answer.isError) throw new Error(answer.text)
      return { advice: answer.text, label: agent.label }
    }

    const { config } = await configManager.load()
    const found = config.profiles?.find((candidate) => candidate.id === agent.profileId)
    if (found === undefined) {
      throw new Error(`No profile "${agent.profileId ?? ''}" exists any more.`)
    }
    // The role's own model from that provider, when one was chosen for it.
    const profile = withSeatModel(found, agent.model)

    /*
     * The seat's thinking level, applied over the profile's.
     *
     * A copy rather than a mutation: the profile object is shared with everything else that uses
     * it this turn, and a seat changing how the *chat* model thinks would be a setting leaking
     * sideways out of the Agents tab.
     */
    const seatProfile =
      agent.thinking === undefined
        ? profile
        : {
            ...profile,
            thinking: { ...(profile.thinking ?? { level: agent.thinking }), level: agent.thinking },
          }

    const provider = createChatProvider(
      seatProfile,
      httpClient,
      authStrategyFor(config, profile),
      logger,
      services.languageModels,
    )

    /*
     * A specialist can look things up for itself, read-only.
     *
     * It used to be a single request knowing only what was pasted into the question, which made a
     * reviewer guess at the code around a change and a librarian answer about skills it had never
     * read. The Claude CLI expert has had its own Read/Grep/Glob since §12b, and gathering its own
     * context is most of why its advice is better — this is that, for a provider.
     *
     * See `agents/consult.ts` for why the reads skip the approval gate and why the cap forces an
     * answer rather than an error.
     */
    /*
     * Nothing at all for a role the user has said does not need it.
     *
     * The programmer is handed a spec and asked to write; the tester reasons about the change
     * in front of it. Offering either a lookup budget buys a slower answer that is no better,
     * and the preamble above already told it so — these two decisions come from the same flag
     * so they cannot disagree.
     */
    /*
     * The librarian may write the skill itself, and the user still sees it first.
     *
     * Asked for directly. The objection was never that the librarian should not record what it
     * knows — it is the role that can see the gap — but that a consultation asks nobody, so a
     * skill written there would be prose injected into every later prompt that no human read.
     * `runConsultation` now routes anything in `ALWAYS_ASK_TOOLS` through the same gate the main
     * loop uses, which removes the objection rather than accepting it: the librarian calls
     * `write_skill`, and an ordinary approval shows the source before anything is recorded.
     *
     * Only the librarian, and only this tool. Every other specialist stays strictly read-only,
     * and `consultBoundary.test.ts` holds that line.
     */
    /*
     * What this specialist may do beyond reading, by name.
     *
     * The librarian records skills whatever else is set — that is the role's own job, and it was
     * the case that opened this door. `canWrite` adds the ordinary edit tools for a role the user
     * has switched it on for. Everything here is gated: `runConsultation` asks before any
     * non-read call, so this list widens *what can be proposed*, never what happens unasked.
     *
     * Deliberately a short list rather than the whole edit group. Creating a Python tool or
     * installing a macro is authorising a capability rather than making a change, and §13 wants a
     * human reading the source in a context less hurried than mid-consultation.
     */
    const extraTools = new Set<string>(agent.role === 'librarian' && !readOnly ? ['write_skill'] : [])
    if (agent.canWrite) {
      extraTools.add('write_to_file')
      extraTools.add('apply_diff')
      extraTools.add('write_skill')
    }

    const consultTools = agent.usesTools ? toolsForConsultation(agentBriefingTools?.() ?? [], extraTools) : []
    /*
     * Every specialist can read images through the vision model once one is set - whatever the main model is. A
     * specialist is never handed the picture itself, only its saved path in the question, so without this a text-only
     * tester under a main model that sees images had no way to look at it at all.
     */
    const allowedTools = (agent.usesTools || imageOnly) && cachedVisionSet && !consultTools.some((tool) => tool.name === 'look_at_image') ? [...consultTools, lookAtImageTool] : consultTools
    const context = consultationContext?.()
    const approveForAgent = async (tool: Tool, args: unknown): Promise<boolean> => {
      // One prompt at a time: specialists working in parallel would otherwise replace each other's on screen.
      const turn = agentApprovalQueue.then(() => askForAgent(tool, args))
      agentApprovalQueue = turn.catch(() => undefined)
      return turn
    }
    const askForAgent = async (tool: Tool, args: unknown): Promise<boolean> => {
      const preview = await tool
        .preview?.(args as never, context ?? ({} as ToolExecutionContext))
        .catch(() => undefined)
      const decision = await approvalGate.requestApproval({
        id: `agent-${agent.role}-${String(Date.now())}-${tool.name}`,
        toolName: tool.name,
        group: tool.group,
        preview: preview ?? { kind: 'text', text: `The ${agent.role} wants to run ${tool.name}.` },
        // Said on the prompt: the user is being asked by a specialist, not by the agent they are talking to.
        requestedBy: agent.label,
      })
      return decision === 'approve'
    }

    /*
     * Its own process and its own context, where the Rust helper can run one (`fire-fs agent`, `roleProcess.ts`).
     * Asked for: each specialist with "its own rust process and its own context", handing off by itself near the
     * limit, and the main agent's context holding none of it. The in-process consultation below remains for a
     * host without the helper.
     */
    const exe = services.fastFs
    /*
     * Not for Gemini: from Gemini 3 on a tool call's thought signature must come back with it, and the Rust
     * process does not carry it - the in-process consultation does (`providers/geminiCompat.ts`).
     */
    const gemini = isGeminiModel(seatProfile.model, seatProfile.baseUrl)
    if (exe !== undefined && seatProfile.wireFormat !== 'vscode-lm' && !gemini && (await fastFsAnswered)?.has('agent') === true) {
      const system = buildAgentPrompt({
        prompt: agent.prompt,
        question: '',
        usesTools: agent.usesTools,
        canWrite: agent.canWrite,
        briefing: buildAgentBriefing({ tools: agentBriefingTools?.() ?? [], skills, team: cachedTeam, self: agent.role }),
      })
      const question = prompt.startsWith(system) ? prompt.slice(system.length).trimStart() : prompt
      const process = await roleProcessFor(agent, seatProfile, config, exe, system, context === undefined ? [] : allowedTools)
      const byName = new Map(allowedTools.map((tool) => [tool.name, tool]))
      const answer = await process.consult({
        prompt: question,
        maxSteps: CONSULT_MAX_STEPS,
        tools: context !== undefined && allowedTools.length > 0,
        runTool: (name, argumentsText) =>
          runConsultTool(name, argumentsText, byName, { approve: approveForAgent, context: context ?? ({} as ToolExecutionContext) }),
        onStep: (name) => logger.info(`${agent.role} looked up ${name}`),
        signal: request.signal,
      })
      if (answer.truncated) logger.info(`${agent.role} reached its lookup limit and answered with what it had`)
      return { advice: answer.text, label: agent.label }
    }

    const result = await runConsultation({
      provider,
      prompt,
      tools: allowedTools,
      definitions: context === undefined ? [] : toToolDefinitions(allowedTools),
      // With no context there is nothing to read *with*, so it answers from the question alone
      // rather than being offered tools that would fail.
      context: context ?? ({} as ToolExecutionContext),
      /*
       * The same gate the agent loop uses, so an approval raised by a specialist is
       * indistinguishable from one raised by the assistant — same prompt, same ground truth, same
       * always-ask rule. A second approval path would be a second place for the rule to be wrong.
       */
      approve: approveForAgent,
      ...(request.signal !== undefined ? { signal: request.signal } : {}),
      onStep: (name) => logger.info(`${agent.role} looked up ${name}`),
    })
    if (result.truncated) {
      logger.info(`${agent.role} reached its lookup limit and answered with what it had`)
    }
    return { advice: result.advice, label: agent.label }
  }

  function codeGeneratorFor(config: LightCodeConfig): CodeGenerator | undefined {
    /*
     * Off unless the host offers it. Checked here rather than only in the UI: the tool's
     * *parameters* change shape when a generator exists, so a hand-edited config would otherwise
     * make the extension ask for a specification instead of source with nothing in the panel to
     * explain why.
     */
    if (services.allowProgrammingProfile !== true) return undefined

    const id = config.programmingProfileId
    if (id === undefined || id.length === 0) return undefined

    const profile = config.profiles?.find((candidate) => candidate.id === id)
    /*
     * A named profile that no longer exists degrades to "the chat model writes it" rather than
     * failing the tool call. Quietly losing the split would be the bad outcome, so it is logged.
     */
    if (profile === undefined) {
      logger.warn(
        `programming provider "${id}" is configured but no such profile exists; the chat model will write tool source`,
      )
      return undefined
    }

    return async (request) => {
      const provider = createChatProvider(
        profile,
        httpClient,
        authStrategyFor(config, profile),
        logger,
        services.languageModels,
      )
      let text = ''
      for await (const chunk of provider.streamChat(
        [{ role: 'user', content: buildCodeGenerationPrompt(request) }],
        {
          // No tools offered: it is being asked for a file, and offering tools invites it to use one.
          ...(request.signal !== undefined ? { signal: request.signal } : {}),
        },
      )) {
        if (chunk.type === 'text') text += chunk.text
      }
      return { source: text, producedBy: profile.label }
    }
  }

  /**
   * What this project has chosen for itself.
   *
   * Shown so a per-project setting is visible and reversible. A value that quietly differs here
   * from everywhere else, with nothing saying so, is worse than not being able to set one — the
   * user is left wondering why the same product behaves differently in two folders.
   */
  async function postProjectSettings(): Promise<void> {
    try {
      const { config } = await configManager.load()
      const stored = config.workspaces as Record<string, WorkspaceOverrides> | undefined
      post({
        type: 'projectSettings',
        workspaceOpen: workspaceRoot !== undefined,
        overridden: describeOverrides(overridesFor(stored, projectRoot)),
      })
    } catch (error) {
      logger.warn(`could not read this project's settings: ${String(error)}`)
    }
  }

  async function handleClearProjectSettings(): Promise<void> {
    try {
      // Cleared key by key, so the entry is removed rather than left as an empty object that
      // reads as "this project has settings" while having none.
      const cleared = Object.fromEntries(OVERRIDABLE_KEYS.map((key) => [key, undefined]))
      await configManager.saveForWorkspace(cleared as Partial<WorkspaceOverrides>)
      await postProjectSettings()
      await postSearch()
      await postSettings()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function postSettings(): Promise<void> {
    await loadSettings()
    announceConfigRecovery()
    post(settingsMessageFrom())
  }

  /** Approve now, and remember it for this workspace. */
  async function handleAlwaysAllow(
    id: string,
    scope: 'tool' | 'command' | 'folder',
  ): Promise<void> {
    const request = userGate.getRequest(id)
    const pathRequest = pendingPathApprovals.get(id)
    userGate.resolve(id, 'approve')

    /*
     * A path grant remembers the *containing folder*, not the file. "Always allow this one log
     * file" is almost never what someone means, and a folder is what the readRoots list is
     * made of — remembering a file would add an entry that matches nothing else in it.
     */
    if (pathRequest !== undefined) {
      const folder = path.dirname(pathRequest)
      sessionPathGrants.add(normalizeForComparison(pathRequest))
      if (scope === 'folder' && !cachedReadRoots.includes(folder)) {
        const { config } = await configManager.load()
        await configManager.save('user', {
          filesystem: { readRoots: [...(config.filesystem?.readRoots ?? []), folder] },
        })
        await postSettings()
      }
      return
    }

    if (request === undefined) return

    if (scope === 'command' && request.preview.kind === 'command') {
      // Remembers the exact string from ground truth, not from the model's arguments.
      await saveApprovals({
        ...cachedApprovals,
        allowedCommands: addToAllowlist(
          request.preview.command,
          cachedApprovals.allowedCommands ?? [],
        ),
      })
      return
    }
    await saveApprovals({
      ...cachedApprovals,
      allowedTools: addToAllowlist(request.toolName, cachedApprovals.allowedTools ?? []),
    })
  }

  async function handleSetAutoApprove(group: ApprovableGroup, enabled: boolean): Promise<void> {
    await saveApprovals({
      ...cachedApprovals,
      autoApprove: { ...cachedApprovals.autoApprove, [group]: enabled },
    })
  }

  async function handleSetMode(modeId: string): Promise<void> {
    await configManager.save('user', { modeId: findMode(modeId).id })
    await postSettings()
  }

  /** Reads the current server map, applies a change, persists, and re-syncs. */
  async function updateMcpServer(
    name: string,
    change: (entry: McpServersConfig[string]) => McpServersConfig[string],
  ): Promise<void> {
    const { config } = await configManager.load()
    const servers = config.mcpServers ?? {}
    const existing = servers[name]
    if (existing === undefined) return

    const next: McpServersConfig = { ...servers, [name]: change(existing) }
    await configManager.save('user', { mcpServers: next })
    setMcpServersState(next)
    await configureMcp(next)
  }

  /**
   * Three-state per tool, composed from the two stores that already exist rather than a
   * third: `never` is the server's `disabledTools`, `always` is the workspace allow-list,
   * `ask` is neither. Switching to one state must clear the other, or a tool could be
   * simultaneously always-allowed and hidden.
   */
  /**
   * Sets one tool's limit, in whichever store belongs to it.
   *
   * An MCP tool's goes inside its server's entry, keyed by the bare name — that is where a config
   * pasted from another client puts it, and where it survives being exported and pasted again.
   * Everything else goes to `tools.timeouts`. The user sees one box either way; keeping one store
   * per kind is what stops the same fact living in two places.
   */
  async function handleSetToolTimeoutFor(name: string, seconds?: number): Promise<void> {
    try {
      const target = timeoutTargetFor(name, mcpConfigs)
      if (target.kind === 'mcp') {
        await updateMcpServer(target.server, (entry) => {
          const timeouts = { ...entry.toolTimeouts }
          if (seconds === undefined) delete timeouts[target.tool]
          else timeouts[target.tool] = seconds
          const remaining = Object.keys(timeouts).length
          return {
            ...entry,
            ...(remaining > 0 ? { toolTimeouts: timeouts } : { toolTimeouts: undefined }),
          }
        })
        postMcp()
      } else {
        const { config } = await configManager.load()
        const timeouts = { ...config.tools?.timeouts }
        // Deleted rather than stored as zero, so "no limit set" has one representation and the
        // config file does not accumulate entries meaning nothing.
        if (seconds === undefined) delete timeouts[target.name]
        else timeouts[target.name] = seconds
        await configManager.save('user', {
          tools: {
            ...config.tools,
            ...(Object.keys(timeouts).length > 0 ? { timeouts } : { timeouts: undefined }),
          },
        })
        await loadSettings()
      }
      await postTools()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleSetToolTimeout(
    server: string,
    tool: string,
    seconds?: number,
  ): Promise<void> {
    await updateMcpServer(server, (entry) => {
      const timeouts = { ...entry.toolTimeouts }
      // Deleted rather than stored as 0 or null, so "no override" has exactly one representation
      // and the config file does not accumulate entries meaning nothing.
      if (seconds === undefined) delete timeouts[tool]
      else timeouts[tool] = seconds
      const remaining = Object.keys(timeouts).length
      return {
        ...entry,
        ...(remaining > 0 ? { toolTimeouts: timeouts } : { toolTimeouts: undefined }),
      }
    })
    postMcp()
  }

  async function handleSetToolPermission(
    server: string,
    tool: string,
    permission: McpToolPermission,
  ): Promise<void> {
    const namespaced = namespacedToolName(server, tool)

    await updateMcpServer(server, (entry) => {
      const disabled = new Set(entry.disabledTools ?? [])
      if (permission === 'never') disabled.add(tool)
      else disabled.delete(tool)
      return { ...entry, disabledTools: [...disabled] }
    })

    const allowed = cachedApprovals.allowedTools ?? []
    const nextAllowed =
      permission === 'always'
        ? addToAllowlist(namespaced, allowed)
        : removeFromAllowlist(namespaced, allowed)
    if (nextAllowed.length !== allowed.length) {
      await saveApprovals({ ...cachedApprovals, allowedTools: nextAllowed })
    }
    postMcp()
  }

  async function handleRequestMcp(): Promise<void> {
    const { config } = await configManager.load()
    await syncMcpFromConfig(config)
    postMcp()
  }

  /**
   * Validated against the same schema the file loader uses, so a bad paste fails here
   * with a readable message rather than at spawn time (§15).
   */
  /**
   * Keys present in what the user wrote but absent from what the schema kept.
   *
   * Compared per server rather than deeply: a nested difference is almost always a value zod
   * coerced, and reporting those would bury the one case that matters — a whole field silently
   * discarded.
   */
  function droppedKeys(supplied: unknown, kept: Record<string, unknown>): string[] {
    if (typeof supplied !== 'object' || supplied === null) return []
    const missing: string[] = []
    for (const [server, rawEntry] of Object.entries(supplied as Record<string, unknown>)) {
      if (typeof rawEntry !== 'object' || rawEntry === null) continue
      const keptEntry = kept[server]
      if (typeof keptEntry !== 'object' || keptEntry === null) continue
      for (const key of Object.keys(rawEntry as Record<string, unknown>)) {
        if (!(key in (keptEntry as Record<string, unknown>))) missing.push(`${server}.${key}`)
      }
    }
    return missing
  }

  async function handleSaveMcpServers(json: string): Promise<void> {
    let parsed: unknown
    try {
      parsed = JSON.parse(json)
    } catch (error) {
      post({
        type: 'mcpSaveError',
        message: `Not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      })
      return
    }

    // Accept either the whole `{ "mcpServers": {...} }` wrapper or just the inner map,
    // since both forms get pasted in practice.
    const candidate =
      typeof parsed === 'object' && parsed !== null && 'mcpServers' in parsed
        ? (parsed as { mcpServers: unknown }).mcpServers
        : parsed

    const result = mcpServersSchema.safeParse(candidate)
    if (!result.success) {
      const detail = result.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
        .join('; ')
      post({ type: 'mcpSaveError', message: detail })
      return
    }

    /*
     * Say what was thrown away.
     *
     * The schema strips keys it does not know, so a config pasted with a field this client does
     * not support saved "successfully" and did nothing — reported as "edit JSON save didn't
     * work". Silently discarding part of what someone typed is the worst of both: it neither
     * works nor complains. `timeout` in particular used to land here.
     */
    const dropped = droppedKeys(candidate, result.data)
    if (dropped.length > 0) {
      post({
        type: 'mcpSaveError',
        message: `Saved, but these were not recognised and have been dropped: ${dropped.join(', ')}.`,
      })
    }

    try {
      await configManager.save('user', { mcpServers: result.data })
      await configureMcp(result.data)
      setMcpServersState(result.data)
      postMcp()
      // Verify immediately rather than leaving the user to discover a typo the next time
      // they happen to use the server. Lazy connect is about startup cost, not about
      // withholding feedback on something just configured.
      await mcp.ensureConnected()
    } catch (error) {
      post({
        type: 'mcpSaveError',
        message: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * Saves one server from the form editor.
   *
   * Goes through the same `mcpServersSchema` the JSON editor and the file loader use, so a
   * form save and a hand-edit fail identically (§15's single-schema rule). The form does its
   * own field-level validation first; this is the backstop, not the only check.
   */
  async function handleSaveMcpServer(
    name: string,
    previousName: string | undefined,
    config: McpServerConfig,
  ): Promise<void> {
    try {
      const { config: loaded } = await configManager.load()
      const servers = { ...(loaded.mcpServers ?? {}) }
      // A rename is a delete plus an add. Done in this order so renaming to the same name
      // is a plain update rather than a delete of the entry being written.
      if (previousName !== undefined && previousName !== name) delete servers[previousName]
      servers[name] = config

      const result = mcpServersSchema.safeParse(servers)
      if (!result.success) {
        const detail = result.error.issues
          .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
          .join('; ')
        post({ type: 'mcpSaveError', message: detail })
        return
      }

      await configManager.save('user', { mcpServers: result.data })
      setMcpServersState(result.data)
      await configureMcp(result.data)
      postMcp()
      post({ type: 'mcpServerSaved', name })
      // Verify now rather than leaving a typo to surface the next time something happens
      // to need the server.
      await mcp.ensureConnected()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Finds the interpreter for a Python MCP server by looking on disk.
   *
   * Deriving the path from the platform is a guess; checking is an answer. The layout
   * follows whatever created the environment, not the machine reading it, so a venv built
   * under WSL or copied from a share can sit in `bin/` on Windows — and the symptom of
   * guessing wrong is ENOENT naming a path the user never typed.
   *
   * Falls back to looking for a conventional venv folder beside the script, which is where
   * it is in almost every project. Purely advisory: the form always lets the interpreter be
   * typed in, so a failure here narrows the work rather than blocking it.
   */
  async function handleProbePythonEnv(venvDir: string, script: string): Promise<void> {
    const exists = async (candidate: string): Promise<boolean> => {
      try {
        return (await fs.stat(candidate)).isFile()
      } catch {
        return false
      }
    }

    const search = async (dir: string): Promise<string | undefined> => {
      for (const candidate of venvPythonCandidates(dir)) {
        if (await exists(candidate)) return candidate
      }
      return undefined
    }

    try {
      const named = venvDir.trim()
      if (named.length > 0) {
        const found = await search(named)
        if (found !== undefined) {
          post({
            type: 'pythonEnvProbe',
            interpreter: found,
            venvDir: named,
            detail: `Found ${found}`,
          })
          return
        }
        post({
          type: 'pythonEnvProbe',
          detail: `No Python interpreter under "${named}". Check the path, or set the interpreter directly below.`,
        })
        return
      }

      const scriptPath = script.trim()
      if (scriptPath.length === 0) {
        post({
          type: 'pythonEnvProbe',
          detail: 'Enter a virtualenv folder or a script path first.',
        })
        return
      }

      // Walk up from the script: a venv sits beside the entry point, or one level up in a
      // src/ layout. Two levels is enough for both and stops well short of scanning the disk.
      let dir = path.dirname(path.resolve(scriptPath))
      for (let depth = 0; depth < 3; depth++) {
        for (const name of VENV_DIR_NAMES) {
          const candidate = path.join(dir, name)
          const found = await search(candidate)
          if (found !== undefined) {
            post({
              type: 'pythonEnvProbe',
              interpreter: found,
              venvDir: candidate,
              detail: `Found ${found}`,
            })
            return
          }
        }
        const parent = path.dirname(dir)
        if (parent === dir) break
        dir = parent
      }
      post({
        type: 'pythonEnvProbe',
        detail: `No ${VENV_DIR_NAMES.join(', ')} folder found near the script. Name the virtualenv folder, or set the interpreter directly.`,
      })
    } catch (error) {
      post({
        type: 'pythonEnvProbe',
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * A native picker for any path field in settings.
   *
   * A webview cannot open one itself, and typing an absolute path from memory is both
   * tedious and the most common way to end up with a server that will not start. Cancelling
   * sends nothing, so a dismissed dialog leaves the field exactly as it was.
   */
  async function handleBrowseForPath(
    purpose: string,
    kind: 'file' | 'folder',
    extensions?: string[],
  ): Promise<void> {
    const picked = await ui.showOpenDialog({
      kind,
      // Opens where the user is already working rather than at some unrelated default.
      ...(workspaceRoot !== undefined ? { defaultPath: workspaceRoot } : {}),
      ...(extensions !== undefined && extensions.length > 0 ? { extensions } : {}),
    })
    // A host without a native dialog returns undefined, same as a cancel. The field stays
    // typeable either way, so there is nothing to report.
    if (picked === undefined) return
    post({ type: 'pathPicked', purpose, path: picked })
  }

  /**
   * A unique variant of `base`, given the names already taken.
   *
   * Shared by every clone so they behave the same way. "copy", then "copy 2" — a numeric suffix
   * from the start reads as a version rather than a duplicate.
   */
  function uniqueName(base: string, taken: readonly string[]): string {
    if (!taken.includes(base)) return base
    for (let index = 2; index < 1000; index++) {
      const candidate = `${base} ${String(index)}`
      if (!taken.includes(candidate)) return candidate
    }
    return `${base} ${String(Date.now())}`
  }

  /**
   * Copies a server entry, disabled.
   *
   * Secrets are `${secret:NAME}` *references* inside the config (§15), so a copy points at the
   * same credentials without either duplicating a value or losing one — unlike profile
   * duplication, which has to copy the stored secret because its key is namespaced per profile.
   *
   * Disabled, because the point of a clone is to change something before it runs, and a second
   * identical stdio server spawning immediately is a process nobody asked for.
   */
  async function handleDuplicateMcpServer(name: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const servers = { ...(config.mcpServers ?? {}) }
      const source = servers[name]
      if (source === undefined) return

      const copy = uniqueName(`${name} copy`, Object.keys(servers))
      servers[copy] = { ...source, disabled: true }
      await configManager.save('user', { mcpServers: servers })
      setMcpServersState(servers)
      await configureMcp(servers)
      postMcp()
      post({ type: 'mcpServerSaved', name: copy })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  async function handleDeleteMcpServer(name: string): Promise<void> {
    try {
      const { config } = await configManager.load()
      const servers = { ...(config.mcpServers ?? {}) }
      if (servers[name] === undefined) return
      delete servers[name]

      await configManager.save('user', { mcpServers: servers })
      setMcpServersState(servers)
      // Closes the child process: a removed stdio server left running would keep its tools
      // alive for the rest of the session.
      await configureMcp(servers)
      postMcp()
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Runs a handler and **says so when it fails**, instead of dropping the failure on the floor.
   *
   * ## The reported failure
   *
   * A Node host with no light/dark control, an empty provider list, Save appearing to do nothing
   * and Test Connection stuck on "Testing…" — with nothing in the terminal. Every one of those is
   * a reply the panel was waiting for and never got.
   *
   * The dispatcher was ninety-odd `void handleX()` statements. `void` on a promise discards its
   * rejection: if `postSettings` threw — and it reads config, which throws on a file that fails
   * validation — the panel simply never heard back. Nothing was logged, nothing was shown, and
   * from the outside it is indistinguishable from a build that never had the feature. That is how
   * "the UI looks outdated" happens to a UI that is perfectly current.
   *
   * This is the same defect as the client's `fetch(...).catch(...)` in §14, on the other side of
   * the wire: **a rejected reply must be reported.** Both halves of the round trip now do.
   *
   * The message names the operation, because "something failed" sends somebody looking
   * everywhere, and the log line carries the same thing for a terminal nobody is watching live.
   */
  /*
   * Add-on work fails on the tab it was started from. Through `reportFailure` it went to the chat
   * transcript - behind the Settings page being looked at, so in Fire Code nothing seemed to happen.
   */
  function reportAddonFailure(operation: string, work: Promise<unknown>, pkg?: string): void {
    work.catch(async (error: unknown) => {
      logger.warn(`${operation} failed: ${describeFailure(error, true)}`)
      const said = `${operation} failed: ${describeFailure(error)}`
      try {
        if (pkg !== undefined) await postAddonPage(pkg, { error: said })
        else await postAddons(said)
      } catch {
        post({ type: 'error', message: said })
      }
    })
  }

  function reportFailure(operation: string, work: Promise<unknown>): void {
    work.catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error)
      logger.warn(`${operation} failed`, reason)
      post({ type: 'error', message: `${operation} failed: ${reason}` })
    })
  }

  const unsubscribe = transport.onMessage((raw) => {
    const message = raw as UiToHostMessage
    if (message.type === 'sendMessage') {
      if (activeAbortController !== undefined) {
        // The composer is supposed to prevent this — a guard against UI/host desync
        // corrupting the shared conversation and streaming buffer with interleaved turns.
        logger.warn('Ignoring sendMessage: a turn is already in progress.')
        return
      }
      // Composed before anything else: the reply quote and any reactions are part of what
      // the user said, so mentions and #roles are read from the same text the model sees.
      startUserTurn(() => composeUserText(message.text, { replyTo: boundedQuote(message.replyTo), reactions: takeReactions() }), message.images)
    } else if (message.type === 'saveComposerDraft') {
      void saveComposerDraft(message.text)
    } else if (message.type === 'requestComposerDraft') {
      void readComposerDraft().then((text) => post({ type: 'composerDraft', text }))
    } else if (message.type === 'compactConversation') {
      reportFailure('handleCompactConversation', handleCompactConversation())
    } else if (message.type === 'pickContextFiles') {
      void (async () => {
        const picked = await ui.pickContextFiles?.()
        if (picked === undefined || picked.length === 0) return
        post({ type: 'addContextFiles', paths: picked.map((file) => contextMentionPath(file)) })
      })()
    } else if (message.type === 'stageAttachment') {
      const { id, name, data } = message
      void (async () => {
        try {
          const staged = await stageDroppedFile(droppedFilesDir, name, Buffer.from(data, 'base64'))
          post({ type: 'attachmentStaged', id, name: staged.name, path: staged.path, text: staged.text })
        } catch (error) {
          post({ type: 'attachmentStaged', id, name, error: error instanceof Error ? error.message : String(error) })
        }
      })()
    } else if (message.type === 'hubGit') {
      reportFailure('handleHubGit', handleHubGit(message.op, message.message))
    } else if (message.type === 'suggestCommitMessage') {
      reportFailure('handleSuggestCommitMessage', handleSuggestCommitMessage())
    } else if (message.type === 'requestMentionCandidates') {
      reportFailure('handleMentionCandidates', handleMentionCandidates(message.query))
    } else if (message.type === 'reactToMessage') {
      const quote = boundedQuote(message.quote)
      if (message.reaction === undefined || quote === undefined) pendingReactions.delete(message.key)
      else pendingReactions.set(message.key, { reaction: message.reaction, quote })
      postPendingFeedback()
    } else if (message.type === 'queueMessage') {
      const replyTo = boundedQuote(message.replyTo)
      queuedMessages.push({
        text: composeUserText(message.text, { replyTo }),
        ...(message.images !== undefined && message.images.length > 0
          ? { images: message.images }
          : {}),
      })
      postQueued()
    } else if (message.type === 'unqueueMessage') {
      queuedMessages.splice(message.index, 1)
      postQueued()
    } else if (message.type === 'cancel') {
      // A cancelled turn discards the queue too: those messages were written for work that
      // is no longer happening, and replaying them into a fresh turn would surprise.
      queuedMessages = []
      postQueued()
      activeAbortController?.abort()
      userGate.denyAll()
      settleAllForms()
    } else if (message.type === 'approvalResponse') {
      userGate.resolve(message.id, message.decision)
    } else if (message.type === 'formResponse') {
      const resolve = pendingForms.get(message.id)
      // A response for a form nobody is waiting on is normal, not an error: the turn may have
      // been cancelled between the user pressing the button and the message arriving.
      if (resolve !== undefined) {
        pendingForms.delete(message.id)
        resolve(
          message.submitted
            ? answerFromResponse(pendingFormFields.get(message.id) ?? [], message.values)
            : { submitted: false, values: {} },
        )
        pendingFormFields.delete(message.id)
      }
    } else if (message.type === 'approvalResponseAlways') {
      reportFailure('handleAlwaysAllow', handleAlwaysAllow(message.id, message.scope))
    } else if (message.type === 'rollback') {
      reportFailure('handleRollback', handleRollback())
    } else if (message.type === 'requestSettings') {
      reportFailure('postSettings', postSettings())
    } else if (message.type === 'requestTasks') {
      reportFailure('postTasks', postTasks())
    } else if (message.type === 'openTask') {
      reportFailure('openTask', openTask(message.id))
    } else if (message.type === 'deleteTask') {
      reportFailure('deleteTask', deleteTask(message.id))
    } else if (message.type === 'newTask') {
      /*
       * A new chat keeps the strategy of the chat it was started from (asked for: "clicking + didnt carry the selected
       * strategy in previous session"), its loops and hand-overs starting afresh; "Stop using" takes it off.
       */
      // Taken in the same step that clears the chat, never applied afterwards: a chat opened from History in between
      // would otherwise have its own strategy progress overwritten by the late second step.
      reportFailure('startNewTask', startNewTask({ keepStrategy: activeStrategy, keepPicks: chatPicks }))
    } else if (message.type === 'startHandoff') {
      reportFailure('handleHandoff', handleHandoff())
    } else if (message.type === 'cancelHandoff') {
      handoffAbort?.abort()
    } else if (message.type === 'setMode') {
      reportFailure('handleSetMode', handleSetMode(message.modeId))
    } else if (message.type === 'setConnectionRetry') {
      void configManager
        .save('user', { connection: { stallSeconds: message.stallSeconds, retries: message.retries } })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setAutoCompact') {
      void configManager
        .save('user', { autoCompact: message.value })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setComposerCompletion') {
      void configManager
        .save('user', { composerCompletion: message.value })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'requestWebChat') {
      reportFailure('postWebChat', postWebChat())
    } else if (message.type === 'startWebChatCapture') {
      void startWebChatCapture(message.pageUrl.trim(), message.server).catch((error: unknown) =>
        post({ type: 'webChatCapture', phase: 'failed', message: error instanceof Error ? error.message : String(error) }),
      )
    } else if (message.type === 'sendWebChatPhrase') {
      const capture = webChatCapture
      const server = capture?.server
      if (capture !== undefined && server !== undefined) {
        void runScript(chromeAccess(server), typePhraseScript(new URL(capture.pageUrl).origin, capture.phrase), capture.pageId)
          .then((done) => {
            if (done['ok'] !== true) post({ type: 'webChatCapture', phase: 'waiting', phrase: capture.phrase, message: String(done['error'] ?? 'It could not be typed - paste it by hand.') })
          })
          .catch((error: unknown) => post({ type: 'webChatCapture', phase: 'waiting', phrase: capture.phrase, message: error instanceof Error ? error.message : String(error) }))
      }
    } else if (message.type === 'confirmWebChatCapture') {
      // Saved only now, approved by the user: the one backend address consultations will use.
      const chosen = webChatCapture?.candidates[message.index]
      const chosenServer = webChatCapture?.server
      stopWebChatCapture()
      if (chosen === undefined || webChatFile === undefined) {
        void postWebChat('Nothing to save: capture again.')
      } else {
        void writeWebChatSetup(webChatFile, { ...chosen.setup, server: chosenServer })
          .then(() => postWebChat(`Saved. Consultations go to ${chosen.backend} only.`))
          .catch((error: unknown) => postWebChat(`Could not save: ${error instanceof Error ? error.message : String(error)}`))
      }
    } else if (message.type === 'cancelWebChatCapture') {
      stopWebChatCapture()
      void postWebChat()
    } else if (message.type === 'setWebChatServer') {
      void (async () => {
        const setup = await loadWebChat()
        if (setup === undefined || webChatFile === undefined) return
        await writeWebChatSetup(webChatFile, { ...setup, server: message.server })
        await postWebChat(`The web chat now uses "${message.server}". Any other Chrome server is left as it was.`)
      })()
    } else if (message.type === 'setWebChatModel') {
      void (async () => {
        const setup = await loadWebChat()
        if (setup === undefined || webChatFile === undefined) return
        const model = message.model?.trim()
        const next: WebChatSetup = { ...setup }
        if (model === undefined || model.length === 0) delete next.modelOverride
        else next.modelOverride = model
        await writeWebChatSetup(webChatFile, next)
        await postWebChat('Saved.')
      })()
    } else if (message.type === 'testWebChat') {
      reportFailure('testWebChat', testWebChat())
    } else if (message.type === 'setWebChatChrome') {
      reportFailure('setWebChatChrome', setWebChatChrome(message.server, message.mode))
    } else if (message.type === 'fixWebChatServer') {
      reportFailure('fixWebChatServer', fixWebChatServer(message.server))
    } else if (message.type === 'clearWebChat') {
      stopWebChatCapture()
      if (webChatFile !== undefined) void writeWebChatSetup(webChatFile, undefined).then(() => postWebChat('Removed.'))
    } else if (message.type === 'requestAuditRolesReport') {
      reportFailure(
        'auditRolesReport',
        readAuditTool.execute({ action: 'roles', source: 'local' }, {} as ToolExecutionContext).then((result) => post({ type: 'auditRolesReport', text: result.content })),
      )
    } else if (message.type === 'requestCompletionSettings') {
      reportFailure('postCompletionSettings', postCompletionSettings())
    } else if (message.type === 'setCompletionProfile') {
      const profileId = message.profileId
      const model = message.model
      reportFailure(
        'setCompletionProfile',
        configManager.save('user', { composerCompletionProfileId: profileId, composerCompletionModel: model } as LightCodeConfig).then(() => postCompletionSettings()),
      )
    } else if (message.type === 'requestSystemFonts') {
      void listSystemFonts()
        .then((families) => post({ type: 'systemFonts', families }))
        .catch((error: unknown) => post({ type: 'systemFonts', families: [], error: error instanceof Error ? error.message : String(error) }))
    } else if (message.type === 'requestDocsIndexHealth') {
      postDocsHealth()
    } else if (message.type === 'retryDocsIndex') {
      scheduleDocsReindex('retried by hand')
    } else if (message.type === 'requestProfileModels') {
      const profileId = message.profileId
      reportFailure(
        'requestProfileModels',
        (async () => {
          const config = await loadSettings()
          const profile = (config.profiles ?? []).find((candidate) => candidate.id === profileId)
          if (profile === undefined) {
            post({ type: 'profileModels', profileId, models: [], warning: 'That profile no longer exists.' })
            return
          }
          // Never fatal: a gateway with no list still lets a model name be typed (§9).
          const result = await listModelsFor(config, profile).catch((error: unknown) => ({ ids: [] as string[], warning: error instanceof Error ? error.message : String(error) }))
          post({ type: 'profileModels', profileId, models: result.ids, model: profile.model, ...(result.warning !== undefined ? { warning: result.warning } : {}) })
        })(),
      )
    } else if (message.type === 'requestCodebaseMemory') {
      reportFailure('postMemory', postMemory())
    } else if (message.type === 'addCodebaseMemory' || message.type === 'editCodebaseMemory' || message.type === 'deleteCodebaseMemory') {
      const file = memoryFile
      if (file === undefined) return
      const done =
        message.type === 'addCodebaseMemory'
          ? addMemory(file, [{ text: message.text, by: 'you' }])
          : message.type === 'editCodebaseMemory'
            ? editMemory(file, message.id, message.text)
            : deleteMemory(file, message.id)
      reportFailure('changeMemory', Promise.resolve(done).then(() => postMemory()))
    } else if (message.type === 'setCodebaseMemoryEnabled') {
      const value = message.value
      reportFailure(
        'setCodebaseMemoryEnabled',
        (async () => {
          // Through the observers' own save: per project, as the rest of their settings are.
          const config = await loadSettings()
          await handleSaveObservers({ ...(config.observers ?? {}), antiHallucination: { ...(config.observers?.antiHallucination ?? {}), memory: value } })
          await postMemory()
        })(),
      )
    } else if (message.type === 'requestReranker') {
      reportFailure('postReranker', postReranker())
    } else if (message.type === 'saveReranker') {
      const settings = message.settings
      const endpointProblem = rerankEndpointProblem(settings.endpoint?.trim())
      if (endpointProblem !== undefined) {
        void postReranker(endpointProblem)
        return
      }
      void configManager
        .save('user', { reranker: settings.profileId === undefined ? undefined : settings })
        .then(async () => {
          await postSettings()
          await postReranker(undefined, true)
        })
        .catch((error: unknown) => void postReranker(error instanceof Error ? error.message : String(error)))
    } else if (message.type === 'testReranker') {
      reportFailure('testReranker', testReranker())
    } else if (message.type === 'requestDecisionModel') {
      reportFailure('postDecisionModel', postDecisionModel())
    } else if (message.type === 'saveDecisionModel') {
      const settings = message.settings
      const endpointProblem = decisionEndpointProblem(settings.endpoint?.trim())
      if (endpointProblem !== undefined) {
        void postDecisionModel(endpointProblem)
        return
      }
      void configManager
        .save('user', { decisionModel: settings.profileId === undefined ? undefined : settings })
        .then(async () => {
          await postSettings()
          await postDecisionModel()
        })
        .catch((error: unknown) => void postDecisionModel(error instanceof Error ? error.message : String(error)))
    } else if (message.type === 'setChatSkillToolPicks') {
      chatPicks = isSkillToolPicks(message.value) ? message.value : undefined
      post({ type: 'chatSkillToolPicks', value: chatPicks ?? 'off' })
      void postStrategies()
      persistSoon()
      void persistActiveTask()
    } else if (message.type === 'requestChatSkillToolPicks') {
      post({ type: 'chatSkillToolPicks', value: chatPicks ?? 'off' })
    } else if (message.type === 'testDecisionModel') {
      reportFailure('testDecisionModel', testDecisionModel())
    } else if (message.type === 'requestVisionModel') {
      reportFailure('postVisionModel', postVisionModel())
    } else if (message.type === 'saveVisionModel') {
      const settings = message.settings
      void configManager
        .save('user', { visionModel: settings.profileId === undefined ? undefined : settings })
        .then(async () => {
          // Offered or withdrawn with the next message's tools; attaching follows at once.
          await loadSettings()
          await postCapabilities()
          await postVisionModel()
        })
        .catch((error: unknown) => void postVisionModel(error instanceof Error ? error.message : String(error)))
    } else if (message.type === 'testVisionModel') {
      reportFailure('testVisionModel', (async () => {
        const vision = visionModelFrom(await loadSettings())
        if (vision === undefined) {
          post({ type: 'visionModelTest', result: { ok: false, error: 'Choose a vision model first.', ms: 0 } })
          return
        }
        post({ type: 'visionModelTest', result: await testVisionModel(vision) })
      })())
    } else if (message.type === 'requestCompletion') {
      void suggestCompletion(message.id, message.text)
    } else if (message.type === 'setUnlimitedSteps') {
      void configManager
        .save('user', { unlimitedSteps: message.value })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'requestStartupProgress') {
      postStartupProgress(true)
    } else if (message.type === 'setAutoHandoff') {
      void configManager
        .save('user', { autoHandoff: message.value })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setMaxIterations') {
      void configManager
        .save('user', { maxIterations: message.value })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setProgrammingProfile') {
      /*
       * An empty id clears it, which is how "the model I am chatting with" is expressed. Saving an
       * empty string instead would leave a key naming a profile that does not exist, and the
       * generator would log a warning on every settings load.
       */
      void configManager
        .load()
        .then(async ({ config }) => {
          const next = { ...config }
          if (message.id.length === 0) delete next.programmingProfileId
          else next.programmingProfileId = message.id
          await configManager.save('user', next)
          await postSettings()
        })
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setReadRoots') {
      void configManager
        .save('user', {
          filesystem: {
            readRoots: message.roots.map((root) => root.trim()).filter((root) => root.length > 0),
          },
        })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'migrateFolder') {
      reportFailure('handleMigrateFolder', handleMigrateFolder(message.kind, message.from))
    } else if (message.type === 'publishAllToBucket') {
      reportFailure('handlePublishAllToBucket', handlePublishAllToBucket(message.kind))
    } else if (message.type === 'setCommandRules') {
      reportFailure('handleSetCommandRules', handleSetCommandRules(message.rules))
    } else if (message.type === 'setAccentColor') {
      /*
       * Saved to user scope, not workspace: an accent is a preference about the person's
       * editor, and someone who picks teal wants teal in every repository they open.
       */
      void configManager
        // Both written together: `save` merges at the top level, so writing `ui` with only
        // one key would drop the other.
        .save('user', { ui: { ...uiBlock(), accentColor: message.value } })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setToolTimeoutFor') {
      reportFailure('handleSetToolTimeoutFor', handleSetToolTimeoutFor(message.name, message.seconds))
    } else if (message.type === 'setToolTimeout') {
      void configManager
        .save('user', {
          tools: message.seconds === undefined ? {} : { timeoutSeconds: message.seconds },
        })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setTheme') {
      void configManager
        // The whole `ui` block, for the same reason as the colours: `save` merges at the top
        // level, so writing one key would drop the others.
        .save('user', { ui: { ...uiBlock(), theme: message.theme } })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setExpertColor') {
      void configManager
        .save('user', { ui: { ...uiBlock(), expertColor: message.value } })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setFont') {
      const next = { ...uiBlock() }
      const family = message.family === null ? undefined : message.family?.trim()
      const codeFamily = message.codeFamily === null ? undefined : message.codeFamily?.trim()
      if (message.family !== undefined) {
        if (family === undefined || family === '') delete next.fontFamily
        else next.fontFamily = family
      }
      if (message.codeFamily !== undefined) {
        if (codeFamily === undefined || codeFamily === '') delete next.codeFontFamily
        else next.codeFontFamily = codeFamily
      }
      if (message.size !== undefined) {
        if (message.size === null) delete next.fontSize
        else next.fontSize = Math.min(24, Math.max(9, Math.round(message.size * 2) / 2))
      }
      void configManager
        .save('user', { ui: next })
        .then(() => postSettings())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'setAutoApprove') {
      reportFailure('handleSetAutoApprove', handleSetAutoApprove(message.group, message.enabled))
    } else if (message.type === 'revokeAllowedTool') {
      reportFailure('saveApprovals', saveApprovals({
        ...cachedApprovals,
        allowedTools: removeFromAllowlist(message.toolName, cachedApprovals.allowedTools ?? []),
      }))
    } else if (message.type === 'revokeAllowedCommand') {
      reportFailure('saveApprovals', saveApprovals({
        ...cachedApprovals,
        allowedCommands: removeFromAllowlist(
          message.command,
          cachedApprovals.allowedCommands ?? [],
        ),
      }))
    } else if (message.type === 'requestMcp') {
      reportFailure('handleRequestMcp', handleRequestMcp())
    } else if (message.type === 'saveMcpServers') {
      reportFailure('handleSaveMcpServers', handleSaveMcpServers(message.json))
    } else if (message.type === 'saveMcpServer') {
      reportFailure('handleSaveMcpServer', handleSaveMcpServer(message.name, message.previousName, message.config))
    } else if (message.type === 'duplicateMcpServer') {
      reportFailure('handleDuplicateMcpServer', handleDuplicateMcpServer(message.name))
    } else if (message.type === 'deleteMcpServer') {
      reportFailure('handleDeleteMcpServer', handleDeleteMcpServer(message.name))
    } else if (message.type === 'saveFile') {
      reportFailure('handleSaveFile', handleSaveFile(message.requestId, message.name, message.base64))
    } else if (message.type === 'browseForPath') {
      reportFailure('handleBrowseForPath', handleBrowseForPath(message.purpose, message.kind, message.extensions))
    } else if (message.type === 'probePythonEnv') {
      reportFailure('handleProbePythonEnv', handleProbePythonEnv(message.venvDir, message.script))
    } else if (message.type === 'connectMcpServer') {
      void mcp.connectServer(message.name)
    } else if (message.type === 'restartMcpServer') {
      void mcp.restart(message.name)
    } else if (message.type === 'setMcpServerEnabled') {
      reportFailure(
        'updateMcpServer',
        updateMcpServer(message.name, (entry) => ({
          ...entry,
          disabled: !message.enabled,
        })).then(() => postMcp()),
      )
    } else if (message.type === 'setMcpToolTimeout') {
      reportFailure('handleSetToolTimeout', handleSetToolTimeout(message.server, message.tool, message.seconds))
    } else if (message.type === 'setMcpToolPermission') {
      reportFailure('handleSetToolPermission', handleSetToolPermission(message.server, message.tool, message.permission))
    } else if (message.type === 'requestSearch') {
      reportFailure('postSearch', postSearch())
      // The dispatcher and the query log live on the Search tab, so they ship with the same
      // request rather than needing three round trips to populate one panel.
      reportFailure('postDispatcher', postDispatcher())
      post({ type: 'searchLog', entries: [...searchLog.list()] })
    } else if (message.type === 'saveSearchConnection') {
      reportFailure('handleSaveSearchConnection', handleSaveSearchConnection(message.connection))
    } else if (message.type === 'deleteSearchConnection') {
      reportFailure('handleDeleteSearchConnection', handleDeleteSearchConnection(message.id))
    } else if (message.type === 'setActiveSearchConnection') {
      void (
        message.forProject === true
          ? configManager.saveForWorkspace({ activeVectorStoreId: message.id })
          : configManager.save('user', { activeVectorStoreId: message.id })
      )
        .then(async () => {
          await postSearch()
          await postProjectSettings()
        })
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'requestProjectSettings') {
      reportFailure('postProjectSettings', postProjectSettings())
    } else if (message.type === 'clearProjectSettings') {
      reportFailure('handleClearProjectSettings', handleClearProjectSettings())
    } else if (message.type === 'requestSearchIndexes') {
      reportFailure('handleRequestSearchIndexes', handleRequestSearchIndexes(message.connection))
    } else if (message.type === 'testSearchConnection') {
      reportFailure('handleTestSearchConnection', handleTestSearchConnection(message.connection))
    } else if (message.type === 'requestProject') {
      reportFailure('postProject', postProject())
    } else if (message.type === 'openStrategyWindow') {
      reportFailure('openStrategyWindow', ui.openStrategyWindow?.() ?? Promise.resolve())
    } else if (message.type === 'askInChat') {
      // From the Strategy tab: the question goes into the chat's message box, and the chat comes to the front.
      post({ type: 'prefillComposer', text: message.text })
      void ui.revealPanel()
    } else if (message.type === 'requestStrategies') {
      reportFailure('postStrategies', postStrategies())
    } else if (message.type === 'saveStrategy') {
      handleSaveStrategy(message.strategy, message.use === true).catch((error: unknown) =>
        post({ type: 'strategyResult', ok: false, message: error instanceof Error ? error.message : String(error) }),
      )
    } else if (message.type === 'deleteStrategy') {
      reportFailure('deleteStrategy', handleDeleteStrategy(message.id))
    } else if (message.type === 'useStrategy') {
      reportFailure(
        'useStrategy',
        (async () => {
          const config = (await configManager.load()).config
          // A whole strategy, carried from the chat a new one was opened from, is checked like any saved one.
          const carried = message.strategy === undefined ? undefined : strategySchema.safeParse(message.strategy)
          if (carried !== undefined) {
            if (carried.success) await useStrategy(carried.data)
            return
          }
          await useStrategy(message.id === undefined ? undefined : (config.strategies ?? []).find((each) => each.id === message.id))
        })(),
      )
    } else if (message.type === 'requestTeam') {
      reportFailure('postTeam', postTeam())
    } else if (message.type === 'saveTeamAdmins') {
      handleSaveTeamAdmins(message.ids).catch((error: unknown) => post({ type: 'teamResult', ok: false, message: error instanceof Error ? error.message : String(error) }))
    } else if (message.type === 'decideTeamReview') {
      handleDecideTeamReview(message.id, message.decision, message.reason).catch((error: unknown) =>
        post({ type: 'teamResult', ok: false, message: error instanceof Error ? error.message : String(error) }),
      )
    } else if (message.type === 'requestObservers') {
      reportFailure('postObservers', postObservers())
    } else if (message.type === 'saveObservers') {
      handleSaveObservers(message.observers).catch((error: unknown) =>
        post({ type: 'observersError', message: error instanceof Error ? error.message : String(error) }),
      )
    } else if (message.type === 'restartObservers') {
      reportFailure('restartObservers', observerHub.restart().then(() => postObservers()))
    } else if (message.type === 'openAuditFolder') {
      reportFailure('openAuditFolder', handleOpenAuditFolder())
    } else if (message.type === 'saveProjectNaming') {
      reportFailure(
        'handleSaveProjectNaming',
        handleSaveProjectNaming({
          owner: message.owner,
          indexPrefix: message.indexPrefix,
          indexName: message.indexName,
          indexAliases: message.indexAliases,
        }),
      )
    } else if (message.type === 'saveProjectSearchScope') {
      reportFailure('handleSaveProjectSearchScope', handleSaveProjectSearchScope(message.scope))
    } else if (message.type === 'saveProjectName') {
      reportFailure('handleSaveProjectName', handleSaveProjectName(message.name))
    } else if (message.type === 'runIndexRenames') {
      reportFailure('handleIndexRenames', handleIndexRenames(message.apply))
    } else if (message.type === 'runProjectStamp') {
      reportFailure('handleProjectStamp', handleProjectStamp(message.apply, message.labels ?? []))
    } else if (message.type === 'installPythonPackages') {
      reportFailure('handleInstallPythonPackages', handleInstallPythonPackages(message.packages))
    } else if (message.type === 'syncVectorStore') {
      reportFailure('handleSyncVectorStore', handleSyncVectorStore(message.fromId))
    } else if (message.type === 'clearDocsIndex') {
      reportFailure('handleClearDocsIndex', handleClearDocsIndex(message.kind))
    } else if (message.type === 'clearCodebaseIndex') {
      reportFailure('handleClearCodebaseIndex', handleClearCodebaseIndex())
    } else if (message.type === 'openStandingSkill') {
      reportFailure('handleOpenStandingSkill', handleOpenStandingSkill())
    } else if (message.type === 'requestAddonPage') {
      reportFailure('postAddonPage', postAddonPage(message.package))
    } else if (message.type === 'saveAddonRecord') {
      reportAddonFailure('Saving', handleSaveAddonRecord(message), message.package)
    } else if (message.type === 'deleteAddonRecord') {
      reportAddonFailure('Removing', handleDeleteAddonRecord(message.package, message.id), message.package)
    } else if (message.type === 'saveAddonValues') {
      reportAddonFailure('Saving', handleSaveAddonValues(message), message.package)
    } else if (message.type === 'runAddonAction') {
      reportAddonFailure(message.tool, handleRunAddonAction(message.package, message.id, message.tool), message.package)
    } else if (message.type === 'requestAddons') {
      reportFailure('postAddons', postAddons())
    } else if (message.type === 'enableAddon') {
      reportAddonFailure('Enabling', handleEnableAddon(message.package))
    } else if (message.type === 'removeAddon') {
      reportAddonFailure('Disabling', handleRemoveAddon(message.server))
    } else if (message.type === 'saveAddonFolders') {
      reportAddonFailure('Saving the folders', handleSaveAddonFolders(message.folders))
    } else if (message.type === 'openCodebaseInstructions') {
      reportFailure('handleOpenCodebaseInstructions', handleOpenCodebaseInstructions())
    } else if (message.type === 'requestAtlassian') {
      reportFailure('postAtlassian', postAtlassian())
    } else if (message.type === 'saveAtlassian') {
      reportFailure('handleSaveAtlassian', handleSaveAtlassian(message.product, message.settings, message.token, message.gateway))
    } else if (message.type === 'saveAutosysGateway') {
      reportFailure('handleSaveAutosysGateway', handleSaveAutosysGateway(message.gateway, message.clientSecret, message.passphrase, message.basicValue))
    } else if (message.type === 'clearAutosysGatewaySecret') {
      reportFailure('handleClearAutosysGatewaySecret', handleClearAutosysGatewaySecret(message.which))
    } else if (message.type === 'clearAtlassianToken') {
      reportFailure('handleClearAtlassianToken', handleClearAtlassianToken(message.product))
    } else if (message.type === 'testAtlassian') {
      reportFailure('handleTestAtlassian', handleTestAtlassian(message.product))
    } else if (message.type === 'setOffice') {
      void configManager
        .load()
        .then(async () => {
          await configManager.save('user', {
            // A window that predates the Teams switch sends no `teams`; that must not switch it off.
            office: { excel: message.excel, outlook: message.outlook, teams: message.teams ?? cachedOffice.teams === true },
          })
          await loadSettings()
          await postTools()
          /*
           * Shut down when both are switched off. A helper process holding a COM reference to
           * the user's Excel after they revoked the permission is exactly the kind of thing that
           * makes a permission feel untrue.
           */
          if (!message.excel && !message.outlook) {
            await officeBridge?.dispose()
            officeBridge = undefined
          }
        })
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'indexDocs') {
      reportFailure('handleIndexDocs', handleIndexDocs(message.kind))
    } else if (message.type === 'runSearchProbe') {
      reportFailure('handleSearchProbe', handleSearchProbe(message.query, message.target))
    } else if (message.type === 'clearSearchLog') {
      searchLog.clear()
    } else if (message.type === 'setDispatcher') {
      reportFailure(
        'saveRetrieval',
        saveRetrieval({ dispatcher: message.enabled }).then(() => {
          reportFailure('postDispatcher', postDispatcher())
          // Switching it on is the moment the index starts being consulted, and it may never
          // have been built. Off needs nothing — the index simply stops being read.
          if (message.enabled) scheduleDocsReindex('dispatcher enabled')
        }),
      )
    } else if (message.type === 'setSkillRetrieval') {
      reportFailure(
        'saveRetrieval',
        saveRetrieval({ skills: message.enabled }).then(() => {
          reportFailure('postDispatcher', postDispatcher())
          // Same reason as the dispatcher: switching it on is when the index starts being
          // consulted for skills, and it may never have been built.
          if (message.enabled) scheduleDocsReindex('skill retrieval enabled')
        }),
      )
    } else if (message.type === 'startIndexing') {
      reportFailure('handleStartIndexing', handleStartIndexing())
    } else if (message.type === 'attachTeamAlias') {
      reportFailure('handleAttachTeamAlias', handleAttachTeamAlias())
    } else if (message.type === 'publishTeamSkills') {
      reportFailure('handlePublishTeamSkills', handlePublishTeamSkills(message.keepPrivate, message.all === true))
    } else if (message.type === 'requestTeamRepo') {
      reportFailure('postTeamRepo', postTeamRepo())
    } else if (message.type === 'saveTeamRepo') {
      reportFailure('handleSaveTeamRepo', handleSaveTeamRepo(message.settings))
    } else if (message.type === 'syncTeamRepo') {
      reportFailure('handleTeamRepoSync', handleTeamRepoSync('asked'))
    } else if (message.type === 'previewDeleteEverywhere') {
      reportFailure('handlePreviewDeleteEverywhere', handlePreviewDeleteEverywhere(message.kind, message.name))
    } else if (message.type === 'deleteEverywhere') {
      reportFailure('handleDeleteEverywhere', handleDeleteEverywhere(message.plan))
    } else if (message.type === 'retireS3Buckets') {
      reportFailure('handleRetireS3Buckets', handleRetireS3Buckets(message.confirm))
    } else if (message.type === 'saveTeamSkillSelection') {
      reportFailure('saveTeamSkillSelection', saveKeepPrivate(message.keepPrivate).then(postSkills))
    } else if (message.type === 'saveSkillDefaults') {
      reportFailure('handleSaveSkillDefaults', handleSaveSkillDefaults(message.skill, message.values))
    } else if (message.type === 'syncMail') {
      reportFailure('runMailSync', runMailSync('requested'))
    } else if (message.type === 'pruneMail') {
      reportFailure('handlePruneMail', handlePruneMail())
    } else if (message.type === 'requestOutlookFolders') {
      reportFailure('handleRequestOutlookFolders', handleRequestOutlookFolders(message.depth, message.force === true))
    } else if (message.type === 'validateMailFolder') {
      reportFailure('handleValidateMailFolder', handleValidateMailFolder(message.path))
    } else if (message.type === 'requestMailStatus') {
      /*
       * Also where the timer is reconciled. The panel opening is the first moment the bridge is
       * reliably alive with settings loaded, and it is the same signal MCP already uses to
       * connect - so nothing is spawned at editor startup (§11).
       */
      reportFailure(
        'loadSettings',
        loadSettings().then((config) => {
          reconcileMailTimer(config)
          reconcileDatasetTimers(config)
          return postMailStatus()
        }),
      )
    } else if (message.type === 'saveMailSettings') {
      reportFailure('handleSaveMailSettings', handleSaveMailSettings({
        enabled: message.enabled,
        folders: message.folders,
        includeSubfolders: message.includeSubfolders,
        syncMinutes: message.syncMinutes,
        retentionMonths: message.retentionMonths,
        ...(message.storeId !== undefined ? { storeId: message.storeId } : {}),
      }))
    } else if (message.type === 'clearTeamSkills') {
      reportFailure('handleClearTeamSkills', handleClearTeamSkills())
    } else if (message.type === 'requestTeamSkillsIndexStatus') {
      reportFailure('handleTeamSkillsIndexStatus', handleTeamSkillsIndexStatus())
    } else if (message.type === 'refreshMail') {
      reportFailure('handleRefreshMail', handleRefreshMail(message.days))
    } else if (message.type === 'requestDatasetStatus') {
      reportFailure('postDatasetStatus', postDatasetStatus())
    } else if (message.type === 'saveDataset') {
      reportFailure('handleSaveDataset', handleSaveDataset(message.dataset))
    } else if (message.type === 'deleteDataset') {
      reportFailure('handleDeleteDataset', handleDeleteDataset(message.id))
    } else if (message.type === 'syncDataset') {
      reportFailure('runDatasetSync', runDatasetSync(message.id, 'manual'))
    } else if (message.type === 'clearDataset') {
      reportFailure('handleClearDataset', handleClearDataset(message.id, message.resync === true))
    } else if (message.type === 'clearMailIndex') {
      reportFailure('handleClearMailIndex', handleClearMailIndex(message.resync === true))
    } else if (message.type === 'requestSkillImage') {
      reportFailure('handleSkillImage', handleSkillImage(message.skill, message.image))
    } else if (message.type === 'requestS3') {
      reportFailure('postS3', postS3())
    } else if (message.type === 'saveS3Connection') {
      reportFailure(
        'handleSaveS3Connection',
        handleSaveS3Connection(message.connection, message.secret, message.sessionToken),
      )
    } else if (message.type === 'deleteS3Connection') {
      reportFailure('handleDeleteS3Connection', handleDeleteS3Connection(message.id))
    } else if (message.type === 'saveS3Mirrors') {
      reportFailure('handleSaveS3Mirrors', handleSaveS3Mirrors(message.kind, message.mirrors))
    } else if (message.type === 'syncS3') {
      reportFailure('handleSyncS3', handleSyncS3(message.kind))
    } else if (message.type === 'saveSkillsAlias') {
      reportFailure('handleSaveSkillsAlias', handleSaveSkillsAlias(message.aliases))
    } else if (message.type === 'cancelIndexing') {
      // No kind means "whatever is running", which is what a user pressing Stop means.
      if (message.kind === undefined) {
        indexingAbort?.abort()
        for (const controller of indexingAborts.values()) controller.abort()
      } else if (message.kind === 'codebase') {
        indexingAbort?.abort()
      } else {
        indexingAborts.get(message.kind)?.abort()
      }
    } else if (message.type === 'saveEmbedder') {
      reportFailure('handleSaveEmbedder', handleSaveEmbedder(
        message.profileId,
        message.model,
        message.dimensions,
        message.indexName,
        message.indexPrefix,
        message.indexAliases,
      ))
    } else if (message.type === 'requestEmbedderModels') {
      reportFailure('handleRequestEmbedderModels', handleRequestEmbedderModels(message.profileId))
    } else if (message.type === 'openWalkthrough') {
      void ui.openWalkthrough?.()
    } else if (message.type === 'requestTools') {
      reportFailure('postTools', postTools())
    } else if (message.type === 'requestSchedules') {
      reportFailure('postSchedules', postSchedules())
    } else if (message.type === 'saveSchedule') {
      reportFailure('handleSaveSchedule', handleSaveSchedule(message.schedule))
    } else if (message.type === 'duplicateSchedule') {
      reportFailure('handleDuplicateSchedule', handleDuplicateSchedule(message.id))
    } else if (message.type === 'deleteSchedule') {
      reportFailure('handleDeleteSchedule', handleDeleteSchedule(message.id))
    } else if (message.type === 'setScheduleEnabled') {
      reportFailure('handleSetScheduleEnabled', handleSetScheduleEnabled(message.id, message.enabled))
    } else if (message.type === 'setTaskExpertLimits') {
      const next =
        message.maxSpendUsd === undefined && message.maxConsultations === undefined
          ? undefined
          : {
              ...(message.maxSpendUsd !== undefined ? { maxSpendUsd: message.maxSpendUsd } : {}),
              ...(message.maxConsultations !== undefined
                ? { maxConsultations: message.maxConsultations }
                : {}),
            }
      taskExpertLimits = next
      postExpertSpend()

      /*
       * Also saved as the standing default.
       *
       * The per-chat ceiling was designed to expire with the chat, on the reasoning that one hard
       * task deserving a bigger budget should not silently raise the limit for ever. In practice
       * that read as the setting being forgotten: someone raises the budget, opens the next
       * conversation, and finds their number gone with nothing having told them it would be.
       *
       * Persisting it keeps the override *and* keeps it visible — the number is in the Expert
       * tab, where changing it is one click, rather than in a chat that no longer exists.
       */
      if (next !== undefined) {
        void configManager
          .load()
          .then(async ({ config }) => {
            await configManager.save('user', {
              ...config,
              expert: {
                ...config.expert,
                ...(next.maxSpendUsd !== undefined ? { maxSpendUsd: next.maxSpendUsd } : {}),
                ...(next.maxConsultations !== undefined
                  ? { maxConsultations: next.maxConsultations }
                  : {}),
              },
            })
            await postExpert({ redetect: false })
          })
          .catch((error: unknown) => post({ type: 'error', message: String(error) }))
      }
    } else if (message.type === 'setExpertKeepAlive') {
      void configManager
        .load()
        .then(async ({ config }) => {
          await configManager.save('user', {
            ...config,
            expert: { ...config.expert, keepAlive: message.enabled },
          })
          await postExpert({ redetect: false })
        })
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'measureExpertCost') {
      reportFailure('handleMeasureExpertCost', handleMeasureExpertCost())
    } else if (message.type === 'clearExpertPricing') {
      void configManager
        .load()
        .then(async ({ config }) => {
          const expert = { ...config.expert }
          delete expert.pricing
          delete expert.reportsCost
          await configManager.save('user', { ...config, expert })
          await postExpert({ redetect: false })
        })
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'assessJunior') {
      reportFailure('handleAssessJunior', handleAssessJunior(message.profileId))
    } else if (message.type === 'clearAssessment') {
      reportFailure('handleClearAssessment', handleClearAssessment(message.model, message.profileLabel))
    } else if (message.type === 'restartScheduler') {
      restartScheduleTimer()
      if (services.runsSchedules !== false) logger.info('schedule timer restarted by the user')
      reportFailure('postSchedules', postSchedules())
    } else if (message.type === 'deleteScheduleRun') {
      reportFailure('handleDeleteScheduleRun', handleDeleteScheduleRun(message.id, message.at))
    } else if (message.type === 'clearScheduleRuns') {
      reportFailure('handleClearScheduleRuns', handleClearScheduleRuns(message.id))
    } else if (message.type === 'openScheduleRun') {
      reportFailure('openRunTranscript', openRunTranscript(message.taskId, message.title))
    } else if (message.type === 'runScheduleNow') {
      reportFailure('runSchedule', runSchedule(message.id, 'manual'))
    } else if (message.type === 'requestSkills') {
      reportFailure('postSkills', postSkills())
    } else if (message.type === 'saveSkillDirs') {
      void configManager
        .save('user', {
          skills: {
            ...(message.dir.trim().length > 0 ? { dir: message.dir.trim() } : {}),
            paths: message.paths.map((entry) => entry.trim()).filter((entry) => entry.length > 0),
          },
        })
        .then(() => postSkills())
        .catch((error: unknown) => post({ type: 'error', message: String(error) }))
    } else if (message.type === 'requestArtifacts') {
      reportFailure('requestArtifacts', handleRequestArtifacts())
    } else if (message.type === 'describeArtifact') {
      reportFailure('describeArtifact', handleDescribeArtifact(message.path))
    } else if (message.type === 'openArtifact') {
      reportFailure('openArtifact', handleOpenArtifact(message.path, message.how))
    } else if (message.type === 'openManagedFile') {
      reportFailure('handleOpenManagedFile', handleOpenManagedFile(message.path))
    } else if (message.type === 'saveEditorFile') {
      reportFailure('handleSaveEditorFile', handleSaveEditorFile(message.path, message.content, message.mtimeMs))
    } else if (message.type === 'deletePythonTool') {
      reportFailure('handleDeletePythonTool', handleDeletePythonTool(message.name, message.filePath))
    } else if (message.type === 'approvePythonTool') {
      reportFailure('handleApprovePythonTool', handleApprovePythonTool(message.name))
    } else if (message.type === 'deleteSkillFile') {
      reportFailure('handleDeleteSkillFile', handleDeleteSkillFile(message.name))
    } else if (message.type === 'requestPython') {
      reportFailure('postPython', showPythonTab())
    } else if (message.type === 'checkTeamTools') {
      reportFailure('handleCheckTeamTools', handleCheckTeamTools())
    } else if (message.type === 'setPython') {
      reportFailure('handleSetPython', handleSetPython(message))
    } else if (message.type === 'requestUsage') {
      reportFailure('handleRequestUsage', handleRequestUsage(message))
    } else if (message.type === 'saveUsageSettings') {
      reportFailure('handleSaveUsageSettings', handleSaveUsageSettings(message))
    } else if (message.type === 'requestNetwork') {
      reportFailure('postNetwork', postNetwork())
    } else if (message.type === 'requestLsp') {
      postLsp()
    } else if (message.type === 'saveLsp') {
      reportFailure(
        'saveLsp',
        (async () => {
          await configManager.save('user', { lsp: message.settings })
          cachedLsp = message.settings
          postLsp()
        })(),
      )
    } else if (message.type === 'saveNetwork') {
      reportFailure('handleSaveNetwork', handleSaveNetwork(message.settings))
    } else if (message.type === 'saveProxy') {
      reportFailure('handleSaveProxy', handleSaveProxy(message))
    } else if (message.type === 'requestExpert') {
      reportFailure('postExpert', postExpert())
    } else if (message.type === 'setPlan') {
      // Through `applyPlan` rather than inline, so the user's editor and an approved
      // `update_plan` cannot end up doing different things — pruning in particular.
      reportFailure('applyPlan', applyPlan(message.plan))
    } else if (message.type === 'requestPlan') {
      post({ type: 'plan', plan: activePlan ?? '' })
      postPlanProgress()
    } else if (message.type === 'requestPlanProgress') {
      postPlanProgress()
    } else if (message.type === 'requestAgents') {
      reportFailure('postAgents', postAgents())
    } else if (message.type === 'setAgentRole') {
      const assignment = message.assignment
      const role = message.role
      /*
       * Refused rather than written, for a role this build does not have.
       *
       * The role crosses as a string — the protocol cannot carry a union that core owns without
       * the UI importing it — so this is where it becomes one. Writing it anyway would put a key
       * in config that nothing ever reads and nothing ever cleans up.
       */
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        /*
         * Unassigning deletes the entry rather than storing an empty one, so "nobody" and "somebody
         * with nothing set" cannot both exist and mean different things to different readers.
         *
         * The edited prompt is kept: somebody switching a reviewer from one model to another has
         * not stopped wanting their reviewer to behave the way they wrote.
         */
        if (assignment === undefined) delete roles[role]
        else {
          roles[role] = {
            kind: assignment.kind,
            ...(assignment.profileId !== undefined ? { profileId: assignment.profileId } : {}),
            ...(assignment.kind === 'profile' && assignment.model !== undefined && assignment.model.trim() !== '' ? { model: assignment.model.trim() } : {}),
            ...(roles[role]?.prompt !== undefined ? { prompt: roles[role].prompt } : {}),
          }
        }
        return { ...current, roles }
      }))
    } else if (message.type === 'setAgentPrompt') {
      const role = message.role
      const prompt = message.prompt
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        const existing = roles[role]
        // Only stored when it differs, so an improved default still reaches somebody who has
        // looked at the prompt and left it alone.
        if (prompt === undefined || prompt === defaultPromptFor(role)) {
          if (existing !== undefined) {
            const rest = { ...existing }
            delete rest.prompt
            roles[role] = rest
          }
        } else {
          roles[role] = { ...(existing ?? { kind: 'profile' as const }), prompt }
        }
        return { ...current, roles }
      }))
    } else if (message.type === 'setAgentBudget') {
      const matters = message.matters
      reportFailure('saveAgents', saveAgents((current) => ({ ...current, budgetMatters: matters })))
    } else if (message.type === 'setTeamGuidance') {
      const guidance = message.guidance
      reportFailure('saveAgents', saveAgents((current) => {
        if (
          guidance === undefined ||
          guidance.trim().length === 0 ||
          guidance === DEFAULT_TEAM_GUIDANCE
        ) {
          // Removed rather than stored as the default text: storing it would pin the user to
          // whatever it said today, and later improvements would reach everyone except the
          // people who had once opened the box.
          const rest = { ...current }
          delete rest.teamGuidance
          return rest
        }
        return { ...current, teamGuidance: guidance }
      }))
    } else if (message.type === 'saveCustomRole') {
      reportFailure('handleSaveCustomRole', handleSaveCustomRole(message))
    } else if (message.type === 'deleteCustomRole') {
      reportFailure('handleDeleteCustomRole', handleDeleteCustomRole(message.id))
    } else if (message.type === 'setRoleThinking') {
      const role = message.role
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        const existing = roles[role] ?? { kind: 'profile' as const }
        if (message.level === undefined) {
          // Cleared rather than stored as a value, so "the profile decides" and "somebody chose
          // off" stay distinguishable — they behave differently and read the same otherwise.
          const rest = { ...existing }
          delete rest.thinking
          roles[role] = rest
        } else {
          roles[role] = { ...existing, thinking: message.level }
        }
        return { ...current, roles }
      }))
    } else if (message.type === 'setRoleEnabled') {
      const role = message.role
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        roles[role] = {
          ...(roles[role] ?? { kind: 'profile' as const }),
          enabled: message.enabled,
        }
        return { ...current, roles }
      }))
    } else if (message.type === 'setRoleWrite') {
      const role = message.role
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        roles[role] = { ...(roles[role] ?? { kind: 'profile' as const }), write: message.canWrite }
        return { ...current, roles }
      }))
    } else if (message.type === 'setRoleTools') {
      const role = message.role
      if (!isAgentRole(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => {
        const roles = { ...(current.roles ?? {}) }
        roles[role] = { ...(roles[role] ?? { kind: 'profile' as const }), tools: message.usesTools }
        return { ...current, roles }
      }))
    } else if (message.type === 'setAgentColor') {
      const role = message.role
      const color = message.color
      /*
       * Colourable, not assignable - and only here.
       *
       * The other guards on this function ask whether a model can be put in a seat, and must
       * keep refusing `claude`: it is an answerer, not a seat, and a "claude" role would be
       * assignable and mean nothing. Colour is the one question with a different answer,
       * because it marks authorship - so anything that can author a reply may have one.
       */
      if (!isColourableAgent(role, cachedAgentDefinitions)) {
        post({ type: 'error', message: `There is no "${role}" role.` })
        return
      }
      reportFailure('saveAgents', saveAgents((current) => ({
        ...current,
        colors: { ...(current.colors ?? {}), [role]: color },
      })))
    } else if (message.type === 'setExpert') {
      reportFailure('handleSetExpert', handleSetExpert(message.enabled, message.path, message.model, {
        ...(message.maxSpendUsd !== undefined ? { maxSpendUsd: message.maxSpendUsd } : {}),
        ...(message.maxConsultations !== undefined
          ? { maxConsultations: message.maxConsultations }
          : {}),
        ...(message.profileId !== undefined ? { profileId: message.profileId } : {}),
      }))
    } else if (message.type === 'requestProfiles') {
      reportFailure('postProfiles', postProfiles())
      // Capabilities travel with the profile list: switching profiles can change whether
      // the composer offers attachment at all.
      reportFailure('postCapabilities', postCapabilities())
    } else if (message.type === 'saveProfile') {
      reportFailure('handleSaveProfile', handleSaveProfile(message.profile))
    } else if (message.type === 'requestModels') {
      reportFailure('handleRequestModels', handleRequestModels(message.profile))
    } else if (message.type === 'testConnection') {
      reportFailure('handleTestConnection', handleTestConnection(message.profile))
    } else if (message.type === 'duplicateProfile') {
      reportFailure('handleDuplicateProfile', handleDuplicateProfile(message.id))
    } else if (message.type === 'deleteProfile') {
      reportFailure('handleDeleteProfile', handleDeleteProfile(message.id))
    } else if (message.type === 'setProfileModel') {
      reportFailure('handleSetProfileModel', handleSetProfileModel(message.id, message.model))
    } else if (message.type === 'setModelImages') {
      reportFailure('handleSetModelImages', handleSetModelImages(message.value))
    } else if (message.type === 'setModelThinking') {
      reportFailure('handleSetModelThinking', handleSetModelThinking(message.level))
    } else if (message.type === 'setActiveProfile') {
      reportFailure('handleSetActiveProfile', handleSetActiveProfile(message.id, message.forProject))
    } else if (message.type === 'declinePythonTools') {
      reportFailure('handleDeclinePythonTools', handleDeclinePythonTools(message.names))
    } else if (message.type === 'restorePythonTool') {
      reportFailure('handleRestorePythonTool', handleRestorePythonTool(message.name))
    } else if (message.type === 'approvePythonTools') {
      reportFailure('handleApprovePythonTools', handleApprovePythonTools(message.names))
    } else if (message.type === 'requestPythonToolSource') {
      reportFailure('handleRequestPythonToolSource', handleRequestPythonToolSource(message.name))
    } else if (message.type === 'previewBucketSkillDelete') {
      reportFailure(
        'handlePreviewBucketSkillDelete',
        handlePreviewBucketSkillDelete(message.name, message.sourceDir),
      )
    } else if (message.type === 'deleteSkillFromBucket') {
      reportFailure(
        'handleDeleteSkillFromBucket',
        handleDeleteSkillFromBucket(message.name, message.sourceDir, message.keys),
      )
    } else if (message.type === 'requestShareSections') {
      reportFailure('handleRequestShareSections', handleRequestShareSections())
    } else if (message.type === 'previewImport') {
      reportFailure('handlePreviewImport', handlePreviewImport())
    } else if (message.type === 'exportSource') {
      reportFailure('handleExportSource', handleExportSource())
    } else if (message.type === 'exportConfig') {
      reportFailure('handleExportConfig', handleExportConfig(message.sections))
    } else if (message.type === 'importConfig') {
      reportFailure('handleImportConfig', handleImportConfig(message))
    }
  })

  // Start enabled servers as soon as the panel opens. The extension activates on
  // `onView:lightCode.chatView` (auto-generated from the `views` contribution), so this
  // runs when the user opens Light Code — not at VS Code startup. Doing it here means
  // tools are ready before the first message and health is visible immediately, rather
  // than a mistyped command sitting undetected until something happens to use it.
  // Deliberately not awaited: a slow server must not delay the panel rendering. Kept as a promise so a turn
  // resumed after a crash (`agent/resume.ts`) can wait for the tools the task was using.
  const mcpStarted = (async () => {
    try {
      const { config } = await configManager.load()
      await syncMcpFromConfig(config)
      /*
       * Ready means "its tools can be offered", not "every server has answered": a server whose tools are
       * remembered from an earlier session of this codebase keeps starting in the background. A turn
       * resumed after a crash waits on this, and waited for the slowest server before (reported: minutes).
       */
      await mcp.ensureReady()
      mcpStartProblem = undefined
    } catch (error) {
      logger.warn(`Could not start MCP servers: ${describeFailure(error, true)}`)
      mcpStartProblem = `Starting MCP servers and add-ons failed when Light Code opened: ${describeFailure(error)}`
      await postAddons().catch(() => undefined)
    }
  })()

  /*
   * Everything the first message would otherwise wait for, done while the person is still typing it
   * (reported: in Fire Code the first reply of a chat took very long and the rest were quick). Each
   * part is what a turn does anyway and is cached or single-flight there, so a message sent before
   * this finishes waits for the part still running rather than starting it again:
   * - Python's uv check, environment and worker, which load every approved tool - seconds;
   * - skills, from every folder including bucket and team copies;
   * - the gateway: the model list (also the reported context window) and the sign-in token, which
   *   opens the connection the first request then reuses instead of a fresh TLS handshake;
   * - whether git runs, and the expert command line when one is configured.
   * Nothing here contacts anything a turn would not; with no provider configured it stops there.
   */
  void (async () => {
    try {
      const config = await loadSettings()
      /*
       * Each part is timed and named in the log when slow. "A chat takes minutes to start after a crash or a
       * sleep" was reported with nothing to say which part; the next report will.
       */
      const startedAt = Date.now()
      // Shown in the bar over the message box while it runs; MCP servers are listed there one by one instead.
      const timed = (label: string, work: Promise<unknown>, shown = true): Promise<unknown> =>
        (shown ? trackStartup(label, work) : work).finally(() => {
          const seconds = (Date.now() - startedAt) / 1000
          if (seconds >= 2) logger.info(`[startup] ${label} ready after ${seconds.toFixed(1)}s`)
        })
      const parts: Promise<unknown>[] = [
        timed('Stored credentials', knownSecretValues()),
        timed('Skills', refreshSkills()),
        timed('Python tools', configurePython(config)),
        timed('Git', gitAvailable()),
        timed('Expert', resolveExpert(config)),
        timed('MCP servers', mcpStarted, false),
      ]
      if ((config.profiles ?? []).length > 0) {
        const profile = resolveActiveProfile(config)
        parts.push(
          timed(
            'Model gateway sign-in',
            (async () => {
              if (profile.wireFormat !== 'vscode-lm') await authStrategyFor(config, profile).resolveHeaders()
              await reportedWindowFor(config, profile)
            })(),
          ),
        )
      }
      const results = await Promise.allSettled(parts)
      for (const result of results) {
        if (result.status === 'rejected') logger.info(`Preparing the session: ${describeFailure(result.reason, true)}`)
      }
    } catch (error) {
      logger.info(`Preparing the session was skipped: ${describeFailure(error, true)}`)
    }
  })()

  // Restore the conversation that was in progress. The webview is rebuilt whenever the
  // view is hidden and on every window reload, so without this a reload silently discards
  // the transcript — which is the whole reason this phase exists.
  void (async () => {
    try {
      await restoreActiveTaskOnLoad()
      await postTasks()
      await resumeInterruptedTurn()
    } catch (error) {
      logger.warn(
        `Could not restore the previous task: ${error instanceof Error ? error.message : String(error)}`,
      )
      post({ type: 'taskRestored', taskId: undefined, entries: [] })
    }
  })()

  /**
   * Notifies, and opens the run's transcript if the user takes the action.
   *
   * The panel is revealed first. A notification can arrive with the view closed, and `openTask`
   * posts to a webview that is not there — the click would silently do nothing, which is worse
   * than not offering it.
   */
  async function openFromNotification(
    message: string,
    level: 'info' | 'warning',
    taskId: string,
  ): Promise<void> {
    const open = await ui.showActionMessage(message, 'Open', level)
    if (!open) return
    await ui.revealPanel()
    await openTask(taskId)
  }

  /**
   * Opens a stored task as a document, so a run can be read where files are read.
   *
   * Rendered from the same `toTranscript` the chat uses, so what appears in the editor is the
   * conversation that happened rather than a second, differently-derived view of it — two
   * renderings of one transcript would drift, which is §15's single-schema rule again.
   */
  async function openRunTranscript(taskId: string, title: string): Promise<void> {
    const task = await taskStore.load(taskId)
    if (task === undefined) {
      ui.showWarning(
        "That run's transcript is no longer stored — task history may have been cleared.",
      )
      return
    }

    const lines: string[] = []
    for (const entry of toTranscript(task.messages)) {
      if (entry.kind === 'text') {
        lines.push(
          entry.role === 'user' ? `## Prompt\n\n${entry.content}` : `## Reply\n\n${entry.content}`,
        )
      } else if (entry.kind === 'reasoning') {
        lines.push(`## Thinking\n\n${entry.content}`)
      } else if (entry.kind === 'chart') {
        /*
         * A chart becomes a table in a written report.
         *
         * The report is markdown somebody reads in the morning, so a picture is not available —
         * and the numbers were always the substance. Rendering the figures is the honest
         * translation; saying "a chart was shown" would lose the whole finding.
         */
        const chart = entry.chart
        const header = ['', ...chart.series.map((series) => series.name)]
        lines.push(
          [
            `## ${chart.title ?? 'Chart'}`,
            '',
            `| ${header.join(' | ')} |`,
            `| ${header.map(() => '---').join(' | ')} |`,
            ...chart.categories.map(
              (category, index) =>
                `| ${category} | ${chart.series.map((series) => String(series.values[index] ?? '')).join(' | ')} |`,
            ),
            ...(chart.note === undefined ? [] : ['', chart.note]),
          ].join('\n'),
        )
      } else if (entry.kind === 'chartError') {
        lines.push(`## Chart\n\nCould not be drawn: ${entry.message}`)
      } else if (entry.kind === 'diagramError') {
        lines.push(`## Diagram\n\nCould not be drawn: ${entry.message}`)
      } else if (entry.kind === 'diagram') {
        /*
         * A diagram becomes its edges, for the same reason a chart becomes a table.
         *
         * The report is markdown read in the morning with no picture available, and what the
         * diagram was *saying* is the connections — so they are written out. "A diagram was
         * shown" would lose the whole content.
         */
        const diagram = entry.diagram
        const labels = new Map(diagram.nodes.map((node) => [node.id, node.label]))
        lines.push(
          [
            `## ${diagram.title ?? 'Diagram'}`,
            '',
            ...diagram.edges.map((edge) => {
              const via = edge.label === undefined ? '' : ` — ${edge.label}`
              return `- ${labels.get(edge.from) ?? edge.from} → ${labels.get(edge.to) ?? edge.to}${via}`
            }),
            ...(diagram.note === undefined ? [] : ['', diagram.note]),
          ].join('\n'),
        )
      } else if (entry.kind === 'observerNote') {
        lines.push(`## Anti Hallucinator (sent to the agent, not from the user)

${entry.content}`)
      } else {
        const call = entry.toolCall
        lines.push(
          [
            `## Tool: ${call.name}${call.isError === true ? ' (failed)' : ''}`,
            '',
            '### Arguments',
            '```json',
            call.arguments,
            '```',
            ...(call.result !== undefined ? ['', '### Result', '```', call.result, '```'] : []),
          ].join('\n'),
        )
      }
    }

    await ui.openDocument({
      title,
      content: lines.length > 0 ? lines.join('\n\n') : '_This run produced no messages._',
    })
  }

  // ------------------------------------------------------------------ schedules (§9b)

  /**
   * The schedule currently running, so two cannot overlap.
   *
   * A run that overruns its next fire time must not start a second concurrent one: they would
   * share the conversation and the task store and interleave into nonsense. The later fire is
   * skipped rather than queued — a missed reminder is better than two tangled ones.
   */
  let runningScheduleId: string | undefined
  /**
   * The report the current run wrote, so the run log can point at it.
   *
   * Cleared when a run starts rather than when it ends: a run that writes no report must not
   * inherit the previous one's, which would be a link to the wrong night's findings — the kind
   * of wrong that is only discovered after acting on it.
   */
  let lastReportPath: string | undefined

  /**
   * Writes a report where it can still be read tomorrow.
   *
   * ## Why a file rather than the in-memory document
   *
   * The whole point of a scheduled run is that nobody is watching. The toast is gone by morning
   * and an untitled document dies with the window, so a report that lived only in a closure was
   * one the user could not read — and reading it is the reason the run exists.
   *
   * ## Naming
   *
   * Timestamped first so the folder sorts chronologically, then a slug of the title so a folder
   * of them is scannable without opening each one.
   */
  async function saveReport(title: string, contents: string): Promise<string | undefined> {
    try {
      const directory = path.join(storageDir, 'reports')
      await fs.mkdir(directory, { recursive: true })

      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60)
      const target = path.join(directory, `${stamp}${slug.length > 0 ? `-${slug}` : ''}.md`)

      await fs.writeFile(
        target,
        `# ${title}

${contents}
`,
        'utf8',
      )
      await pruneReports(directory)
      return target
    } catch (error) {
      // A report that could not be written must not take the run down with it: the work is done
      // either way, and the notification still carries the summary.
      logger.warn(`could not save the report: ${String(error)}`)
      return undefined
    }
  }

  /** Keeps the folder from growing without limit. Oldest go first; the newest are what get read. */
  async function pruneReports(directory: string): Promise<void> {
    const keep = 100
    const entries = (await fs.readdir(directory)).filter((name) => name.endsWith('.md')).sort()
    for (const name of entries.slice(0, Math.max(0, entries.length - keep))) {
      await fs.rm(path.join(directory, name), { force: true })
    }
  }

  let scheduleTimer: ReturnType<typeof setInterval> | undefined
  /** When the timer last ran, so a stopped scheduler is visible rather than guessed at. */
  let lastScheduleTickAt: number | undefined
  /** When the in-flight run started, so a wedged one can be released rather than blocking forever. */
  let runStartedAt: number | undefined

  /** Every tool that exists, for the picker. Built with everything on so nothing is hidden. */
  function allToolsForPicker(): { name: string; description: string; group: string }[] {
    return (
      currentToolRegistry(undefined, undefined, undefined, undefined, false)
        .list()
        /*
         * The ones a schedule can never be granted are not offered. A picker that lists a tool
         * the run will refuse teaches the wrong thing twice — once when it is ticked, and again
         * when the run reports it as unavailable.
         */
        .filter((tool) => !NEVER_AVAILABLE_TO_SCHEDULES.includes(tool.name))
        .map((tool) => ({ name: tool.name, description: tool.description, group: tool.group }))
        .sort((a, b) => a.name.localeCompare(b.name))
    )
  }

  /**
   * Everything that exists right now, for the read-only Tools view.
   *
   * Built with the dispatcher *as configured* rather than forced either way, unlike the
   * documentation corpus — the point of this view is to show what the model can currently see,
   * so a truthful `advertised` matters more than a complete corpus.
   */
  async function postTools(): Promise<void> {
    /*
     * Refreshed first. `currentToolRegistry` reads cached settings rather than a config it
     * cannot await, so a `postTools` arriving before the first `loadSettings` would build the
     * registry from empty defaults and report the Office tools missing while they were enabled.
     * One fact, one place it is read from.
     */
    const config = await loadSettings()
    // Same trap as the reindex above: reading the key directly made this view report the
    // dispatcher off — and compute `advertised` as though it were — for anyone running the
    // default. A read-only view of what the model can see is worth nothing if it is wrong.
    const dispatcher = dispatcherEnabled(config.retrieval)
    const registry = currentToolRegistry(undefined, undefined, undefined, undefined, dispatcher)
    const advertised = new Set(registry.promptList().map((tool) => tool.name))
    const pythonNames = new Set(python.tools().map((tool) => tool.name))
    const mcpNames = new Set(mcp.enabledTools().map((tool) => tool.name))

    post({
      type: 'tools',
      dispatcher,
      office: {
        supported: officeAvailable(),
        excel: cachedOffice.excel === true,
        outlook: cachedOffice.outlook === true,
        teams: cachedOffice.teams === true,
      },
      tools: registry
        .list()
        .map((tool) => {
          // Source is taken from the registries that produced them rather than guessed from
          // the name: a built-in could one day contain `__`, and a server could be called
          // `py`. Asking the thing that owns the tool cannot be wrong in either case.
          const server = mcpNames.has(tool.name)
            ? parseNamespacedToolName(tool.name)?.serverName
            : undefined
          const source = pythonNames.has(tool.name)
            ? 'python'
            : mcpNames.has(tool.name)
              ? 'mcp'
              : 'built-in'
          return {
            name: tool.name,
            description: tool.description,
            group: tool.group,
            source,
            ...(server !== undefined ? { server } : {}),
            advertised: advertised.has(tool.name),
            // The number that will actually apply, not the raw setting: the row should not
            // leave the user to work out which of three limits wins.
            ...(() => {
              const seconds = toolTimeout(tool.name)
              return seconds === undefined ? {} : { timeoutSeconds: seconds }
            })(),
            ...(ownTimeout(tool.name) ? { timeoutIsOwn: true } : {}),
          } satisfies ToolCatalogueEntry
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    })
  }

  async function loadSchedules(): Promise<Record<string, Schedule>> {
    const { config } = await configManager.load()
    return config.schedules ?? {}
  }

  async function postSchedules(): Promise<void> {
    // The picker lists real skills, so it has to reflect what is on disk now rather than
    // whatever the last turn happened to load.
    await refreshSkills()
    const schedules = await loadSchedules()
    post({
      type: 'schedules',
      schedules: Object.values(schedules).sort((a, b) => a.name.localeCompare(b.name)),
      tools: allToolsForPicker(),
      skills: skills.map((skill) => ({ name: skill.name, description: skill.description })),
      ...(runningScheduleId !== undefined ? { runningId: runningScheduleId } : {}),
      scheduler: {
        running: scheduleTimer !== undefined,
        ...(lastScheduleTickAt === undefined ? {} : { lastTickAt: lastScheduleTickAt }),
        ...(services.runsSchedules === false ? { elsewhere: true } : {}),
      },
    })
  }

  async function saveSchedules(next: Record<string, Schedule>): Promise<void> {
    await configManager.save('user', { schedules: next })
    await postSchedules()
  }

  async function handleSaveSchedule(schedule: Schedule): Promise<void> {
    try {
      const schedules = await loadSchedules()
      // A blank id means "new". Generated here rather than in the UI so two panels cannot
      // mint the same one.
      const id =
        schedule.id.length > 0
          ? schedule.id
          : createHash('sha256')
              .update(`${schedule.name}:${String(Date.now())}`)
              .digest('hex')
              .slice(0, 12)
      /*
       * Re-armed on every save. An edited trigger must take effect now rather than after the
       * next run, and a schedule created without this would have no `nextRunAt` and never fire.
       */
      const armed: Schedule = { ...schedule, id, nextRunAt: nextFireTime(schedule, Date.now()) }
      await saveSchedules({ ...schedules, [id]: armed })
    } catch (error) {
      post({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Writes a schedule the user approved in the chat.
   *
   * Bound to this workspace, which is the whole of §12d's fix: a schedule without one fires in
   * whichever project happens to be open, running its prompt and its granted tools against
   * somebody else's files. A job created *from* a project plainly belongs to it.
   *
   * Armed here for the same reason `handleSaveSchedule` arms one: a schedule with no `nextRunAt`
   * never fires, and that failed silently for weeks once already.
   */
  async function createScheduleFromProposal(proposal: {
    name: string
    prompt: string
    trigger: ScheduleTrigger
    allowedTools: string[]
  }): Promise<{ id: string; nextRunAt?: number }> {
    const schedules = await loadSchedules()
    const id = createHash('sha256')
      .update(`${proposal.name}:${String(Date.now())}`)
      .digest('hex')
      .slice(0, 12)

    const schedule: Schedule = {
      id,
      name: proposal.name,
      prompt: proposal.prompt,
      trigger: proposal.trigger,
      enabled: true,
      allowedTools: proposal.allowedTools,
      ...(workspaceRoot !== undefined ? { workspaceRoot } : {}),
    }
    const armed: Schedule = { ...schedule, nextRunAt: nextFireTime(schedule, Date.now()) }
    await saveSchedules({ ...schedules, [id]: armed })
    await postSchedules()
    return { id, ...(armed.nextRunAt !== undefined ? { nextRunAt: armed.nextRunAt } : {}) }
  }

  async function handleDeleteSchedule(id: string): Promise<void> {
    const schedules = await loadSchedules()
    const next = { ...schedules }
    delete next[id]
    await saveSchedules(next)
  }

  async function handleSetScheduleEnabled(id: string, enabled: boolean): Promise<void> {
    const schedules = await loadSchedules()
    const existing = schedules[id]
    if (existing === undefined) return
    /*
     * Re-enabling re-arms from now. Otherwise a schedule paused for a week is instantly overdue
     * the moment it comes back, which is never what pausing meant. Pausing drops the target
     * entirely so nothing can read a stale one as due.
     */
    const next: Schedule = enabled
      ? { ...existing, enabled, nextRunAt: nextFireTime(existing, Date.now()) }
      : { ...existing, enabled, nextRunAt: undefined }
    await saveSchedules({ ...schedules, [id]: next })
  }

  /**
   * Runs one schedule in its own task.
   *
   * A fresh task per run, so each is separately reviewable in history and no run inherits the
   * context of the last — a scheduled job accumulating a month of its own transcripts would
   * cost more every day and eventually stop fitting.
   */
  /**
   * Publishes the in-flight run so a user message can wait on it instead of interleaving.
   *
   * A separate wrapper because the body has early returns, and a promise recorded only on the
   * paths that actually run would leave a window where a send saw nothing to wait for.
   */
  /**
   * Stops the same schedule running twice when several windows are open.
   *
   * Two VS Code windows on one project each have their own bridge, their own timer, and their own
   * view of a schedule being due - so both would run it, at the same moment, against the same
   * files. Binding a schedule to its project fixes windows on *different* projects and does
   * nothing for this.
   *
   * The claim is a file created with `wx`, which fails if it already exists. That is one atomic
   * filesystem operation, so two windows racing cannot both win it - no shared lock service, and
   * nothing to keep running.
   *
   * **Stale claims are taken over**, because the alternative is worse: a window that crashed
   * mid-run would otherwise block that schedule for ever, silently, and the user would have no
   * idea why their nightly job stopped. An hour is far longer than any run should take and short
   * enough that a crash costs one cycle.
   */
  const CLAIM_STALE_MS = 60 * 60 * 1000

  async function claimSchedule(id: string): Promise<boolean> {
    const claimPath = path.join(storageDir, 'schedule-claims', `${id}.json`)
    const mine = JSON.stringify({ pid: process.pid, at: Date.now() })
    try {
      await fs.mkdir(path.dirname(claimPath), { recursive: true })
      await fs.writeFile(claimPath, mine, { encoding: 'utf8', flag: 'wx' })
      return true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        // Could not even attempt the claim. Running is the better failure: a schedule that
        // silently stops is worse than one that occasionally runs twice.
        logger.warn(`could not claim schedule ${id}: ${String(error)}`)
        return true
      }
    }

    try {
      const held = JSON.parse(await fs.readFile(claimPath, 'utf8')) as { at?: unknown }
      const at = typeof held.at === 'number' ? held.at : 0
      if (Date.now() - at < CLAIM_STALE_MS) {
        logger.info(`schedule ${id} is already running in another window`)
        return false
      }
      logger.warn(`taking over a stale claim on schedule ${id}`)
      await fs.writeFile(claimPath, mine, 'utf8')
      return true
    } catch {
      // An unreadable claim is not evidence that anything is running.
      await fs.writeFile(claimPath, mine, 'utf8').catch(() => undefined)
      return true
    }
  }

  async function releaseSchedule(id: string): Promise<void> {
    await fs
      .rm(path.join(storageDir, 'schedule-claims', `${id}.json`), { force: true })
      .catch(() => undefined)
  }

  async function runSchedule(id: string, reason: 'due' | 'manual'): Promise<void> {
    /*
     * Only for a run that fired on its own. A person pressing Run has decided to run it here, and
     * refusing because another window happens to hold a claim would be obeying a lock they cannot
     * see against an instruction they just gave.
     */
    if (reason === 'due' && !(await claimSchedule(id))) return

    /*
     * A person pressed Run: it waits for what is in the way rather than being dropped.
     *
     * Reported from a demo: Run was pressed and nothing happened. A reply was still finishing —
     * very likely the one that had just created the schedule — and a busy bridge skipped the run
     * with a log line nobody sees. A due run may wait for the next tick; a person should be told
     * what is happening and then get what they asked for.
     */
    if (reason === 'manual') {
      const name = (await loadSchedules())[id]?.name ?? 'the schedule'
      const busy = (): boolean => userTurnRunning || runningScheduleId !== undefined || scheduledRunInFlight !== undefined
      if (busy()) {
        ui.showInfo(
          `"${name}" will run as soon as ${userTurnRunning ? 'the current reply finishes' : 'the schedule already running finishes'}.`,
        )
        const deadline = Date.now() + 15 * 60_000
        while (busy() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 500))
        if (busy()) {
          ui.showWarning(`"${name}" did not run: Light Code was still busy after 15 minutes. Press Run again.`)
          return
        }
      }
      ui.showInfo(`Running "${name}" now — you will be told when it finishes.`)
    }

    const run = runScheduleInner(id, reason)
    scheduledRunInFlight = run
    try {
      await run
    } finally {
      scheduledRunInFlight = undefined
      if (reason === 'due') await releaseSchedule(id)
    }
  }

  async function runScheduleInner(id: string, reason: 'due' | 'manual'): Promise<void> {
    if (runningScheduleId !== undefined) {
      logger.warn(`schedule ${id} skipped: "${runningScheduleId}" is still running`)
      return
    }
    if (userTurnRunning) {
      // Deferred, not dropped: it stays due and the next tick picks it up. Interrupting
      // someone mid-conversation to run a background job is never the right trade.
      logger.info(`schedule ${id} deferred: the user is mid-turn`)
      return
    }

    const schedules = await loadSchedules()
    const schedule = schedules[id]
    if (schedule === undefined) return

    runningScheduleId = id
    // Cleared at the start, not the end: a run that writes no report must not inherit the
    // previous one's, which would link the wrong night's findings from this night's entry.
    lastReportPath = undefined
    runStartedAt = Date.now()
    void postSchedules()

    /*
     * The user's conversation is put aside for the duration and handed back afterwards.
     *
     * A scheduled run used to call `startNewTask()`, which resets the one shared conversation
     * — so a job firing while someone was chatting wiped their transcript out from under
     * them. Snapshotting is enough because `Conversation` is restorable by value, and it
     * keeps the run on the ordinary turn path rather than forking a second implementation
     * that would drift (the same reasoning as threading `schedule` through in the first place).
     */
    const saved = {
      messages: conversation.toArray(),
      taskId: activeTaskId,
      createdAt: activeTaskCreatedAt,
      /*
       * The chat's plan and strategy, which `startNewTask` below clears. They were not put back afterwards, so every
       * scheduled run silently took them off the user's chat - found while answering "why chat agent doesnt know
       * about the strategy that is setup".
       */
      plan: activePlan,
      planProgress: activePlanProgress,
      strategy: activeStrategy,
      strategyProgress,
      strategyExchanges,
      strategyLastRole,
      handles: truncationStore.spilledHandles(),
      readFiles: [...readFiles],
      checkpoint: taskCheckpoint,
    }
    backgroundRun = true

    const startedAt = Date.now()
    let result: 'ok' | 'error' = 'ok'
    let summary = ''

    backgroundRunErrors = []
    try {
      await startNewTask()
      logger.info(`running schedule "${schedule.name}" (${reason})`)
      await handleSendMessage(schedule.prompt, undefined, schedule)
      summary = lastAssistantSummary()
      // The turn reports its failures as messages rather than throwing; while the run is hidden
      // they are collected instead, and a run that raised one did not succeed.
      if (backgroundRunErrors.length > 0) throw new Error(backgroundRunErrors.join(' '))
      if (reason === 'manual' && activeTaskId !== undefined) {
        void openFromNotification(`"${schedule.name}" finished.`, 'info', activeTaskId)
      }
    } catch (error) {
      result = 'error'
      summary = error instanceof Error ? error.message : String(error)
      /*
       * Surfaced, not swallowed. An unattended failure nobody sees is the worst outcome here —
       * the schedule looks like it is working right up until someone needs its output.
       */
      const failedTask = activeTaskId
      if (failedTask !== undefined) {
        void openFromNotification(
          `Scheduled run "${schedule.name}" failed: ${summary}`,
          'warning',
          failedTask,
        )
      } else {
        ui.showWarning(`Scheduled run "${schedule.name}" failed: ${summary}`)
      }
    } finally {
      const ranAsTask = activeTaskId

      /*
       * Restored before anything else awaits, so a user message arriving the instant the run
       * ends finds their own conversation rather than the job's.
       */
      conversation.restore(saved.messages)
      activeTaskCreatedAt = saved.createdAt
      activePlan = saved.plan
      activePlanProgress = saved.planProgress
      activeStrategy = saved.strategy
      strategyProgress = saved.strategyProgress
      strategyExchanges = saved.strategyExchanges
      strategyLastRole = saved.strategyLastRole
      truncationStore.startTask(saved.handles)
      readFiles.clear()
      for (const file of saved.readFiles) readFiles.add(file)
      taskCheckpoint = saved.checkpoint
      backgroundRun = false
      await setActiveTaskId(saved.taskId)
      post({ type: 'plan', plan: activePlan ?? '' })
      postPlanProgress()
      void postStrategies()

      runningScheduleId = undefined
      runStartedAt = undefined
      const latest = await loadSchedules()
      const current = latest[id]
      if (current !== undefined) {
        await saveSchedules({
          ...latest,
          [id]: {
            ...current,
            // Armed from completion, not from the start: a run slower than its own interval
            // would otherwise be due again the instant it finished and never rest.
            nextRunAt: nextFireTime(current, Date.now()),
            lastRunAt: startedAt,
            lastResult: result,
            ...(summary.length > 0 ? { lastSummary: summary.slice(0, 300) } : {}),
            ...(ranAsTask !== undefined ? { lastTaskId: ranAsTask } : {}),
            // Newest first, and capped — this lives in the config file, so an unbounded log
            // would grow forever and be rewritten on every run.
            runs: [
              {
                at: startedAt,
                result,
                durationMs: Date.now() - startedAt,
                ...(summary.length > 0 ? { summary: summary.slice(0, 300) } : {}),
                ...(ranAsTask !== undefined ? { taskId: ranAsTask } : {}),
                ...(lastReportPath === undefined ? {} : { reportPath: lastReportPath }),
              },
              ...(current.runs ?? []),
            ].slice(0, MAX_REMEMBERED_RUNS),
          },
        })
      } else {
        await postSchedules()
      }
    }
  }

  /**
   * Forgets remembered runs.
   *
   * `lastResult`/`lastSummary` go with them: leaving a summary behind after clearing the log
   * it came from would show a result with nothing to open, which reads as a bug rather than
   * as an empty list.
   */
  async function handleClearScheduleRuns(id: string | undefined): Promise<void> {
    const schedules = await loadSchedules()
    const next: Record<string, Schedule> = {}
    for (const [key, schedule] of Object.entries(schedules)) {
      if (id !== undefined && key !== id) {
        next[key] = schedule
        continue
      }
      const cleared = { ...schedule }
      delete cleared.runs
      delete cleared.lastResult
      delete cleared.lastSummary
      delete cleared.lastTaskId
      next[key] = cleared
    }
    await saveSchedules(next)
  }

  /**
   * Removes one run from the log.
   *
   * Keyed on `at` rather than an index: the list is re-sorted and capped as runs accumulate, so
   * an index the UI computed a moment ago can point at a different run by the time it arrives.
   * The start time is the one thing about a run that does not move.
   */
  /**
   * Copies a schedule, disabled and with no history.
   *
   * **Disabled on purpose.** Cloning is how someone makes a variant of a job that already
   * works, and a copy that started firing the moment it was created — on the original's
   * schedule, with the original's tools — would run something nobody had finished writing.
   * The run log is not copied either: those runs belong to the schedule that did them.
   */
  async function handleDuplicateSchedule(id: string): Promise<void> {
    const schedules = await loadSchedules()
    const source = schedules[id]
    if (source === undefined) return

    const newId = `${String(Date.now().toString(36))}${String(Math.random()).slice(2, 6)}`
    const copy: Schedule = {
      ...source,
      id: newId,
      name: uniqueName(
        `${source.name} copy`,
        Object.values(schedules).map((entry) => entry.name),
      ),
      enabled: false,
    }
    delete copy.runs
    delete copy.lastRunAt
    delete copy.lastResult
    delete copy.lastSummary
    delete copy.lastTaskId
    delete copy.nextRunAt

    await saveSchedules({ ...schedules, [newId]: copy })
  }

  async function handleDeleteScheduleRun(id: string, at: number): Promise<void> {
    const schedules = await loadSchedules()
    const schedule = schedules[id]
    if (schedule === undefined) return

    const remaining = (schedule.runs ?? []).filter((run) => run.at !== at)
    const next: Schedule = { ...schedule, runs: remaining }

    /*
     * The summary shown on the row belongs to the newest run. Deleting that run has to move it
     * on, or the list would keep reporting a result whose log is gone — and the "Log" button
     * beside it would open nothing.
     */
    const newest = remaining[0]
    if (newest === undefined) {
      delete next.runs
      delete next.lastResult
      delete next.lastSummary
      delete next.lastTaskId
    } else if (schedule.lastRunAt === at) {
      next.lastRunAt = newest.at
      next.lastResult = newest.result
      if (newest.summary === undefined) delete next.lastSummary
      else next.lastSummary = newest.summary
      if (newest.taskId === undefined) delete next.lastTaskId
      else next.lastTaskId = newest.taskId
    }

    await saveSchedules({ ...schedules, [id]: next })
  }

  /** The final assistant message, for the schedule list and any notification. */
  function lastAssistantSummary(): string {
    const messages = conversation.toArray()
    for (let index = messages.length - 1; index >= 0; index--) {
      const message = messages[index]
      if (
        message?.role === 'assistant' &&
        typeof message.content === 'string' &&
        message.content.trim().length > 0
      ) {
        return message.content.trim()
      }
    }
    return ''
  }

  /**
   * Checks once a minute rather than setting a timer per schedule.
   *
   * One timer cannot drift out of sync with the config, cannot leak when a schedule is
   * deleted, and does not need rebuilding on every edit. A minute is also the finest interval
   * the schema allows, so nothing is lost.
   */
  /** Stops and starts, unconditionally. The manual button and the watchdog share this. */
  function restartScheduleTimer(): void {
    // Another process runs this codebase's schedules; a timer here would run every job twice.
    if (services.runsSchedules === false) return
    if (scheduleTimer !== undefined) {
      clearInterval(scheduleTimer)
      scheduleTimer = undefined
    }
    startScheduleTimer()
  }

  function startScheduleTimer(): void {
    if (scheduleTimer !== undefined) return
    /*
     * Every 15 seconds, not every minute.
     *
     * A tick only reads a small JSON file, and at a one-minute poll a one-minute schedule
     * spends most of its life visibly overdue — it fires roughly every two minutes, which
     * reads as a broken scheduler even when it is working. Fifteen seconds bounds the lateness
     * at a quarter of the shortest interval anyone can ask for.
     */
    scheduleTimer = setInterval(() => {
      void runScheduleTick().catch((error: unknown) => {
        /*
         * An unhandled rejection here would be reported nowhere and the interval would keep
         * firing blind. Logged so a failing tick is diagnosable from the output channel
         * rather than inferred from schedules that never run.
         */
        logger.warn(
          `schedule tick failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      })
    }, SCHEDULE_TICK_MS)
    // Immediately, too: a schedule that came due while the timer was down should not wait out
    // a full interval before anyone notices.
    void runScheduleTick().catch(() => undefined)
  }

  async function runScheduleTick(): Promise<void> {
    await (async () => {
      // Recorded before the early return so the UI can tell a busy scheduler from a dead
      // one — both look identical from the outside otherwise.
      lastScheduleTickAt = Date.now()
      if (runningScheduleId !== undefined) {
        /*
         * A run that never finishes would stop the scheduler for good, since every later tick
         * returns here. That is one of the shapes the "it just stopped" report can take, so it
         * is bounded rather than trusted: past the cap the flag is cleared and it is reported.
         * Worst case a slow run overlaps with the next one, which is far better than a
         * scheduler that is silently dead.
         */
        if (runStartedAt !== undefined && Date.now() - runStartedAt > STUCK_RUN_MS) {
          logger.warn(
            `schedule "${runningScheduleId}" has been running for too long — releasing the scheduler`,
          )
          runningScheduleId = undefined
          runStartedAt = undefined
          void postSchedules()
        }
        return
      }
      const now = Date.now()
      const schedules = await loadSchedules()

      /*
       * Arm anything enabled that has no target — a schedule written before this field
       * existed, or one whose config was hand-edited. Without it such a schedule is
       * permanently not-due and silently never runs, which is the failure this whole
       * mechanism replaced.
       */
      const unarmed = Object.values(schedules).filter(
        (schedule) => schedule.enabled && schedule.nextRunAt === undefined,
      )
      if (unarmed.length > 0) {
        const armed = { ...schedules }
        for (const schedule of unarmed) {
          armed[schedule.id] = { ...schedule, nextRunAt: nextFireTime(schedule, now) }
        }
        await saveSchedules(armed)
        return
      }

      for (const schedule of Object.values(schedules)) {
        // A schedule written against another project must not fire here. Its prompt and its
        // granted tools were chosen for that codebase, not this one.
        if (!scheduleAppliesHere(schedule, workspaceRoot)) continue
        if (isDue(schedule, now)) {
          await runSchedule(schedule.id, 'due')
          // One per tick: a second would have to wait for the first anyway, and it will be
          // due again on the next pass.
          return
        }
      }
    })()
  }

  /*
   * Started once, at construction. Schedules only fire while VS Code is open — there is no
   * background service — and the Schedules tab says so rather than letting someone believe a
   * nightly job runs on a closed laptop.
   */
  if (services.runsSchedules !== false) startScheduleTimer()
  // Same lifetime, same reason: bucket folders are brought down while this bridge is alive.
  startMirrorSync()
  void prepareBranchFolder()
  startApprovalWatch()
  startHubSync()

  return {
    /**
     * Re-sends what a freshly created view cannot know.
     *
     * Everything else the UI needs it asks for on mount, but the transcript is pushed rather
     * than pulled — so without this, reopening the panel would show an empty chat while the
     * conversation was still very much alive in the bridge.
     */
    schedulerHealth: () => ({
      running: scheduleTimer !== undefined,
      ...(lastScheduleTickAt === undefined ? {} : { lastTickAt: lastScheduleTickAt }),
      ...(runningScheduleId === undefined ? {} : { runningScheduleId }),
    }),
    restartScheduler: () => {
      restartScheduleTimer()
    },
    writeCommitMessage: (repositoryRoot) => writeCommitMessage(repositoryRoot ?? workspaceRoot, { preferStaged: true }),
    resync: () => {
      void (async () => {
        try {
          /*
           * A live conversation is posted as it stands rather than reloaded from disk: the
           * store is only written at the end of a turn, so reloading mid-turn — during a
           * scheduled run, say — would replace what is happening with what happened last.
           */
          const live = conversation.toArray()
          if (live.length > 0) {
            post({ type: 'taskRestored', taskId: activeTaskId, entries: toTranscript(live) })
          } else {
            await restoreActiveTaskOnLoad()
          }
          await postTasks()
          await postSettings()
          /*
           * The provider list, because the chat header cannot render without it.
           *
           * Reported as "it takes about five minutes for the saved providers to appear" on the
           * Node host and never in the extension. Same cause as the missing light/dark control:
           * `requestProfiles` is sent once at startup, and one lost while the stream was dropping
           * is never repeated — so the list arrived only when something else happened to ask.
           * A view that has just attached needs this as much as it needs the settings.
           */
          await postProfiles()
          await postS3()
          await postSchedules()
        } catch (error) {
          logger.warn(
            `Could not resync the view: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      })()
    },
    dispose: () => {
      // Disposing while a turn awaits approval would otherwise leak a pending promise.
      userGate.denyAll()
      settleAllForms()
      // stdio servers are child processes — not closing them leaks one per panel open.
      void mcp.closeAll()
      // Same reasoning for the Python interpreter, and it kills the whole tree so a tool
      // that spawned a subprocess does not outlive the session (§16).
      void python.dispose()
      // Leaves no PowerShell holding a COM reference to the user's Excel.
      void officeBridge?.dispose()
      // A pending reindex would otherwise fire after teardown and post to a dead webview.
      if (docsReindexTimer !== undefined) clearTimeout(docsReindexTimer)
      if (docsRetryTimer !== undefined) clearTimeout(docsRetryTimer)
      if (scheduleTimer !== undefined) clearInterval(scheduleTimer)
      // A mail sync reads the user's mailbox. Nothing that does that may outlive the bridge.
      if (mailTimer !== undefined) clearInterval(mailTimer)
      // Nor a bucket sync, which would post to a dead webview and hold a connection open.
      if (mirrorSyncTimer !== undefined) clearInterval(mirrorSyncTimer)
      if (mirrorSyncStartup !== undefined) clearTimeout(mirrorSyncStartup)
      if (teamRepoPushSoon !== undefined) clearTimeout(teamRepoPushSoon)
      if (approvalWatch !== undefined) clearInterval(approvalWatch)
      // Nothing left running on the hub: the kernel is shut down with the session.
      if (hubSyncTimer !== undefined) clearInterval(hubSyncTimer)
      if (hubSyncStartup !== undefined) clearTimeout(hubSyncStartup)
      void hub?.kernel.dispose()
      for (const other of otherHubs) void other.kernel.dispose()
      // Nothing may outlive the bridge, least of all something that spends money.
      stopKeepAlive()
      // The observer processes call a model too; the journal's last records are written first.
      void observerHub.dispose()
      // And each specialist's own process.
      stopRoleProcesses()
      unsubscribe()
    },
  }
}

/**
 * What a new standing-instructions file starts as.
 *
 * Written as a working example rather than an empty file with a heading: the flag that makes it
 * work is one line of frontmatter, getting it wrong silently does nothing, and nobody should have
 * to find that out. The warning about length is here because the body is paid for on every
 * request, and this is the only place someone will read it.
 */
const STANDING_SKILL_TEMPLATE = `---
name: standing-instructions
description: How this team works. Included in every session.
always: true
---

# Standing instructions

Everything in this file goes into every conversation, in full. Keep it short - it is paid for on
every request, so a page of prose here is a page of prose on every message you send.

Good things to put here:

- conventions nobody writes down, like which internal library to use for what
- how to run the tests, and what "done" means on this project
- the mistakes people new to this codebase reliably make

Delete these examples and write your own. Remove \`always: true\` from the frontmatter above and
this becomes an ordinary skill: listed by name, read only when it looks relevant.
`
