import { watch as fsWatch, type FSWatcher } from 'node:fs'
import type { ChatBridge, CredentialSummary, FireCodeVault, JupyterHubSpec, MonitorExecutorChannel, CodebaseAgentChannel, MonitoringChannel, AgenticChannel } from '@light-code/core'
import { CredentialPointerStore, withFireCodeCredentials, createRelayDebugEvaluator, createRelayDebugReader, createRelayLanguageModels, openWithDefaultApp, replaceFile, revealInFolder, runFastFs } from '@light-code/core'
import fs from 'node:fs/promises'
import path from 'node:path'
import {
  FetchHttpClient,
  Logger,
  resolveSessionVariables,
  toEnvironment,
  wireChatBridge,
  workspaceConfigPath,
  type ConfigScope,
  type ConfigStore,
  type HostServices,
  type HostUi,
  type ProviderProfile,
  type SecretStore,
  type SessionVariable,
  type Transport,
  type WorkspaceState,
} from '@light-code/core'
import { ToolBackedSecretStore } from './credentialTool.js'
import { SharedEntriesConfigStore } from './sharedEntries.js'
import { FileSecretStore } from './fileSecretStore.js'
import { withHeadersDeadline } from './httpDeadline.js'
import { RoutedSecretStore, SharedProfileConfigStore } from './sharedProfiles.js'
import { UserVariableStore, userVariablesPath } from './userVariables.js'
import { storageKeyFor, type Principal } from './identity.js'

/** User scope lives under the principal's own directory; workspace scope in the repo. */
export class FileConfigStore implements ConfigStore {
  constructor(
    private readonly userConfigPath: string,
    private readonly workspaceRoot: string | undefined,
  ) {}

  private pathFor(scope: ConfigScope): string | undefined {
    if (scope === 'user') return this.userConfigPath
    return this.workspaceRoot !== undefined ? workspaceConfigPath(this.workspaceRoot) : undefined
  }

  async read(scope: ConfigScope): Promise<string | undefined> {
    const filePath = this.pathFor(scope)
    if (filePath === undefined) return undefined
    try {
      return await fs.readFile(filePath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** Atomic, with the previous contents kept beside it. See the VS Code store for why. */
  async write(scope: ConfigScope, contents: string): Promise<void> {
    const filePath = this.pathFor(scope)
    if (filePath === undefined)
      throw new Error(`Cannot write ${scope} config: no workspace is open`)
    await fs.mkdir(path.dirname(filePath), { recursive: true })

    // 0600: user config holds no secret values, but it does hold every endpoint and
    // certificate path, which is not something to leave world-readable on a shared server.
    const temporary = `${filePath}.${process.pid.toString(36)}.tmp`
    await fs.writeFile(temporary, contents, { encoding: 'utf8', mode: 0o600 })
    await replaceFile(temporary, filePath)

    // Written after the live file and from the same contents, so it exists from the first
    // save onward. See the VS Code store for why copying the previous file is not enough.
    try {
      const backupTemp = `${configBackupPath(filePath)}.tmp`
      await fs.writeFile(backupTemp, contents, { encoding: 'utf8', mode: 0o600 })
      await replaceFile(backupTemp, configBackupPath(filePath))
    } catch {
      // The live file is written; a missing backup costs recoverability, not correctness.
    }
  }

  async readBackup(scope: ConfigScope): Promise<string | undefined> {
    const filePath = this.pathFor(scope)
    if (filePath === undefined) return undefined
    try {
      return await fs.readFile(configBackupPath(filePath), 'utf8')
    } catch {
      return undefined
    }
  }

  async quarantine(scope: ConfigScope): Promise<string | undefined> {
    const filePath = this.pathFor(scope)
    if (filePath === undefined) return undefined
    const target = `${filePath}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`
    try {
      await fs.rename(filePath, target)
      return target
    } catch {
      return undefined
    }
  }

  watch(scope: ConfigScope, onChange: () => void): () => void {
    const filePath = this.pathFor(scope)
    if (filePath === undefined) return () => {}
    let watcher: FSWatcher | undefined
    try {
      // The parent, not the file: it may not exist yet, and editors replace on save.
      watcher = fsWatch(path.dirname(filePath), (_event, filename) => {
        if (filename === path.basename(filePath)) onChange()
      })
    } catch {
      // Nothing to watch until the first write creates the directory.
    }
    return () => watcher?.close()
  }
}

/** Persisted per principal, so two people in one workspace are not in one conversation. */
class FileWorkspaceState implements WorkspaceState {
  private values: Record<string, string> = {}

  constructor(private readonly filePath: string) {}

  async load(): Promise<void> {
    try {
      const parsed: unknown = JSON.parse(await fs.readFile(this.filePath, 'utf8'))
      if (typeof parsed === 'object' && parsed !== null)
        this.values = parsed as Record<string, string>
    } catch {
      this.values = {}
    }
  }

  get(key: string): string | undefined {
    return this.values[key]
  }

  async set(key: string, value: string | undefined): Promise<void> {
    if (value === undefined) delete this.values[key]
    else this.values[key] = value
    await fs.mkdir(path.dirname(this.filePath), { recursive: true })
    await fs.writeFile(this.filePath, JSON.stringify(this.values, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    })
  }
}

/**
 * A browser has no native file picker a server can open, and no toast.
 *
 * Every `HostUi` method is specified as non-load-bearing precisely so this can be honest
 * rather than inventing something. `showOpenDialog` returning `undefined` is
 * indistinguishable from a cancel, and every path field stays typeable — which is why the
 * VS Code Browse buttons were built as an addition to the text input rather than a
 * replacement for it.
 */
function createBrowserUi(
  workspaceRoot: string | undefined,
  post: (line: string) => void,
  /** Fire Code's Rust helper, when present: the `@` search runs on it. */
  fastFs?: string,
  /** A shared server: opening a file would happen on the server's desktop, so the Files panel offers no Open. */
  shared?: boolean,
  /** Fire Open Code: the Strategy window opens as a window of its own, beside OpenCode. */
  openStrategyWindow?: () => void,
): HostUi {
  return {
    ...(openStrategyWindow !== undefined ? { openStrategyWindow: async () => openStrategyWindow() } : {}),
    ...(shared !== true ? { openWithDefaultApp, revealInFolder } : {}),
    showInfo: (message) => post(`[info] ${message}`),
    showWarning: (message) => post(`[warn] ${message}`),
    showOpenDialog: async () => undefined,
    showSaveDialog: async () => undefined,
    /*
     * Logged, and the action declined. A terminal has nowhere to put a clickable notification,
     * and `HostUi`'s contract is that no method may be load-bearing (§19) — so resolving false
     * is the honest answer rather than a reason to block the feature here.
     */
    showActionMessage: async (message, _action, level) => {
      post(`[${level}] ${message}`)
      return false
    },
    // Nothing to reveal: the browser UI is whatever tab the user already has open.
    revealPanel: async () => {},
    /**
     * The whole document, not a pointer to one.
     *
     * There is no editor to open a tab in, and the first version said the content was "available
     * in the task history" — which for a report written by an unattended run was a message
     * telling the user their report existed somewhere they could not reach it. Reachable-but-
     * invisible is the same as absent, and the browser can display text perfectly well.
     */
    openDocument: async ({ title, content }) => post([`[info] ${title}`, '', content].join('\n')),

    /*
     * No editor here: skills, tools and the standing instructions open in the panel's own editor
     * (Fire Code, the browser, JetBrains). Asked for: "i am not able to edit things like standing
     * instruction with in fire code".
     */
    editsInPanel: true,

    /**
     * Reads the file and shows it, since the browser has no editor either.
     *
     * Present at all so `notify` can hand over a report by path: without it the host falls back
     * to the in-memory copy, which is fine until the run that wrote it is long over.
     */
    openFile: async (filePath: string) => {
      try {
        post(
          [`[info] ${path.basename(filePath)}`, '', await fs.readFile(filePath, 'utf8')].join('\n'),
        )
      } catch (error) {
        post(`[warning] Could not read ${filePath}: ${String(error)}`)
      }
    },

    /**
     * A plain recursive walk, since there is no editor index to borrow. Pruned at the
     * directories that would otherwise dominate the result and the runtime.
     */
    async findFiles(segment, limit, excludeFolders, mode, depth, root) {
      const searchRoot = root ?? workspaceRoot
      if (searchRoot === undefined) return []
      /*
       * Fire Code's Rust helper, when it is here: every core, and it honours .gitignore, which the
       * walk below does not - so build output and vendored folders stay out of the picker. The
       * walk is the fallback, for the plain Node host and any helper failure.
       */
      if (fastFs !== undefined) {
        try {
          const answer = await runFastFs(fastFs, {
            op: 'names',
            root: searchRoot,
            needle: segment,
            mode: mode ?? 'contains',
            ...(mode === 'folders' ? { folders: true } : {}),
            ...(depth !== undefined ? { depth } : {}),
            limit,
            exclude: excludeFolders,
          })
          // An older helper ignores `folders` and answers with files; only one that says so is used.
          const understood = mode !== 'folders' || answer.folders === true
          if (understood && answer.ok === true && Array.isArray(answer.paths)) return answer.paths as string[]
        } catch {
          // Fall through to the walk.
        }
      }
      /*
       * Compared directly, because this host walks the tree itself and has no glob to speak.
       *
       * It used to be handed a pattern and strip the `*`s back out to recover the text. That
       * worked only while the pattern was a bare interpolation — the moment the editor host
       * started compiling a case-insensitive one, `[aA][pP][pP]` would have become the needle
       * and matched nothing. One fact, expressed once by whoever needs it.
       */
      const needle = segment.toLowerCase()
      // The same list the editor host applies, resolved from config by the bridge.
      const skip = new Set(excludeFolders)
      const found: string[] = []

      const walk = async (dir: string, level: number): Promise<void> => {
        if (found.length >= limit || level > 12 || (depth !== undefined && level > depth)) return
        let entries
        try {
          entries = await fs.readdir(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const entry of entries) {
          if (found.length >= limit) return
          if (entry.name.startsWith('.') && entry.name !== '.env') continue
          const full = path.join(dir, entry.name)
          if (entry.isDirectory()) {
            if (skip.has(entry.name)) continue
            if (mode === 'folders' && (needle.length === 0 || entry.name.toLowerCase().includes(needle))) found.push(full)
            await walk(full, level + 1)
          } else if (mode === 'folders' || (depth !== undefined && level !== depth)) {
            continue
          } else if (
            needle.length === 0 ||
            (mode === 'prefix' ? entry.name.toLowerCase().startsWith(needle) : entry.name.toLowerCase().includes(needle))
          ) {
            found.push(full)
          }
        }
      }

      await walk(searchRoot, 0)
      return found
    },
  }
}

/**
 * Wraps the store so `tool:` pointers resolve, when a credential function is configured.
 *
 * Outermost deliberately, including outside the shared/personal routing: which *file* a reference
 * belongs to and whether its value is a pointer are separate questions, and an administrator's
 * shared credential is exactly as likely to come from the vault as a personal one.
 */
/** Fire Code's saved credentials under this session's own secrets, when Fire Code is installed here. */
function withFireCodeVault(store: SecretStore, vault: FireCodeVault | undefined): SecretStore {
  return vault === undefined ? store : withFireCodeCredentials(store, vault)
}

function withCredentialTool(store: SecretStore, options: SessionOptions): SecretStore {
  if (options.credentialTool === undefined) return store
  return new ToolBackedSecretStore(store, options.credentialTool, (problem) =>
    options.logSink(`[credentials] ${problem}`),
  )
}

/**
 * The administrator's shared search connections and MCP servers, folded into this user's config.
 *
 * Outside the profile wrapper rather than inside it: they are independent collections, and
 * composing two small wrappers keeps each one's merge readable. A host that shares nothing gets
 * the store untouched.
 */
function withSharedEntries(store: ConfigStore, options: SessionOptions): ConfigStore {
  if (options.sharedEntries === undefined) return store
  return new SharedEntriesConfigStore(store, SHARED_COLLECTIONS, options.sharedEntries)
}

/**
 * What can be published to everyone, and how each one's credentials are named.
 *
 * `vectorStores` is the case this was asked for. `mcpServers` follows the identical path and is
 * listed here rather than later so the two cannot diverge into two mechanisms — which is how a
 * second collection ends up with its own half-correct copy of this logic.
 */
const SHARED_COLLECTIONS = [
  {
    key: 'vectorStores',
    refFields: ['usernameRef', 'passwordRef'],
    refFor: (id: string, field: string) =>
      `search:${id}:${field === 'usernameRef' ? 'username' : 'password'}`,
  },
  { key: 'mcpServers' },
] as const

export interface SessionOptions {
  principal: Principal
  transport: Transport
  workspaceRoot: string | undefined
  /** Root for all per-user data. Each principal gets a subdirectory beneath it. */
  dataDir: string
  /**
   * Where this user's `config.json` lives, when it is not in their data directory.
   *
   * For Light Code Fire Code, which points a codebase at a config that already exists — the VS Code
   * extension's, say — so its connections and per-project settings apply in place rather than as a
   * copy that drifts. Single-user only; the CLI refuses it with `--server`.
   */
  configFile?: string
  /**
   * Where secrets live, when not in the data directory. Fire Code points every codebase at one file so a
   * key is entered once, which is why `FileSecretStore` re-reads a file another process changed.
   */
  secretsFile?: string
  /** Encrypts `secretsFile` (Fire Code, handed over on stdin). See `vaultCrypto.ts`. */
  secretsKey?: Buffer
  /**
   * Hand the `notify` tool's notifications to whoever started this process, one JSON line each on
   * stdout prefixed `light-code-notify:`. Light Code Fire Code shows them as Windows notifications.
   */
  desktopNotify?: boolean
  /** Fire Open Code: print a line when one of our tools waits for approval (`HostServices.approvalWaiting`). */
  openCodeApprovals?: (toolName: string) => void
  /** Fire Open Code: open the Strategy window as a window of its own (`HostUi.openStrategyWindow`). */
  openStrategyWindow?: () => void
  /** Fire Code's monitoring: the engine an agent asks, and - for the background executor - its fetches. */
  monitoring?: MonitoringChannel
  /** Fire Code's relay between codebases' agents: asking theirs, and answering their requests. */
  codebaseAgents?: CodebaseAgentChannel
  agentic?: AgenticChannel
  monitorExecutor?: MonitorExecutorChannel
  /** More Python tool folders, read only: the executor reads every codebase's. */
  extraToolDirs?: string[]
  /** Fire Code: read any drive or share, write anywhere with approval each time. */
  reachAnywhere?: boolean
  /** Other chats share this codebase (Fire Code's chat tabs): Rollback undoes only this chat's files. */
  sharedWorkspace?: boolean
  /** Continue a turn the last run was cut off in (`agent/resume.ts`); Fire Code sets it after a crash. Not with --server. */
  resumeInterrupted?: boolean
  /** Another process runs this codebase's schedules (Fire Code's extra chat tabs). */
  noSchedules?: boolean
  /** The other codebases open in Fire Code, by mention name. */
  siblings?: { name: string; path: string }[]
  /** The ledger shared by this codebase's chats, and this chat's name in it. */
  changeLedger?: { file: string; chat: string }
  /** One folder for every host's copies of bucket folders, so approvals are shared (Fire Code). */
  mirrorRoot?: string
  /** What this codebase's chats share: checkpoint objects, venv, index bookkeeping, instructions. */
  codebaseDir?: string
  /** What every codebase's chats share on one settings file (Fire Code): see `HostServices.sharedCacheDir`. */
  sharedCacheDir?: string
  /** The codebases a preparing host also prepares Python for: see `HostServices.prepareCodebases`. */
  prepareCodebases?: readonly string[]
  /** Fire Code's preparing host: see `HostServices.onPrepared`. */
  onPrepared?: HostServices['onPrepared']
  /** The window's MCP server keeper: see `HostServices.mcpBroker`. */
  mcpBroker?: { pipe: string; token: string }
  /** This codebase's own @name in Fire Code. */
  mentionName?: string
  /** The workspace is a copy of JupyterHub folders (Fire Code). */
  jupyterHub?: JupyterHubSpec
  /** The JupyterHub codebases beside this one, for read-only `hub_browse` (Fire Code). */
  siblingHubs?: { name: string; spec: JupyterHubSpec }[]
  /** Python tool code approved anywhere on this machine (Fire Code). */
  machineApprovalsFile?: string
  /**
   * The user's own folder ("only me" skills and tools, the web chat setup). The CLI always passed it and nothing
   * forwarded it, so on the Node host and in Fire Code there was none - found when the web chat panel would not show.
   */
  personalDir?: string
  /** See `HostServices.editorName`. */
  editorName?: string
  /** Fire Code's saved credentials, by name, for `light_code.credential`. */
  savedCredentials?: () => Promise<readonly CredentialSummary[]>
  /** Fire Code's vault (not started by Fire Code, but installed here): `credential:` values are read from it. */
  fireCodeVault?: FireCodeVault
  /** Fire Code's parallel Rust file helper; adds find_files, read_many_files, big_file, query_table. */
  fastFs?: string
  /** The helper for Excel, Outlook, Teams' keypress and Kerberos/NTLM (`HostServices.windowsHelper`). */
  windowsHelper?: string
  /** Fire Code's qdrant.exe, for the local vector store (`HostServices.qdrant`). */
  qdrant?: string
  ripgrepPath: () => string | undefined
  logSink: (line: string) => void
  /**
   * The administrator's shared entries, read fresh so a change reaches an open session.
   *
   * Keyed by collection, then by the bare id. See `sharedEntries.ts` for why the scope lives in
   * the key rather than in a list of what is shared.
   */
  sharedEntries?: () => Record<string, Record<string, unknown>>
  /**
   * A Python function that fetches credentials, when the operator configured one.
   *
   * Layered in front of the file store rather than replacing it: a stored value of `tool:<name>`
   * is a pointer and is resolved through this, anything else is an ordinary secret. So a
   * deployment can mix the two, and the secrets file holds no passwords at all where it does not
   * need to.
   */
  credentialTool?: { interpreter: string; file: string }
  /**
   * The administrator's provider profiles and default, read fresh.
   *
   * Merged into this user's list read-only. Absent outside shared mode, where there is one person
   * and every profile is already theirs.
   */
  sharedProfiles?: () => {
    profiles: ProviderProfile[]
    defaultProfileId?: string
    defaultProgrammingProfileId?: string
  }
  /**
   * Variables an administrator set for everyone, read fresh on each command.
   *
   * A function, not a value: an administrator editing one should reach a session already
   * running, not only sessions started afterwards.
   */
  adminVariables?: () => readonly SessionVariable[]
  /** Where a shared profile's API key lives. Absent outside shared mode. */
  sharedSecrets?: SecretStore
  /**
   * This server has more than one user.
   *
   * The same flag the role split reads, passed in rather than inferred from whether the shared
   * stores happen to be present — "is this shared" is one fact, and deriving it twice is how two
   * parts of the product end up disagreeing about it.
   *
   * Absent means a single user on their own machine, which is what `npx light-code` is.
   */
  shared?: boolean
  /**
   * Submits a tool or skill for review instead of saving it.
   *
   * Supplied only for a session that may not approve its own work. An administrator's session gets
   * none, so they keep the ordinary in-chat prompt showing the full source — which is the same
   * mechanism, just with the approver already present.
   */
  submitForReview?: HostServices['submitForReview']
}

/**
 * One principal's bridge, with storage scoped to them.
 *
 * The scoping is the whole reason `Principal` exists: config, secrets, task history and
 * spilled tool results all live under a directory derived from the principal id, so adding
 * SSO changes who that is and nothing else.
 */
/**
 * A live session for one principal.
 *
 * `resync` is exposed as well as `dispose` because the server calls it when a view attaches: the
 * browser asks for its startup state once, and a request lost while the stream was dropping is
 * never repeated, leaving the panel half-built until a reload. See `Connection.resync`.
 */
export async function createSession(
  options: SessionOptions,
): Promise<{ dispose: () => void; resync: () => void } & Pick<ChatBridge, 'openCodeTools' | 'openCodeCall' | 'openCodeMcp' | 'openCodeMcpCall' | 'openCodeModel' | 'openCodeLayer' | 'openCode'>> {
  const userDir = path.join(options.dataDir, 'users', storageKeyFor(options.principal))
  await fs.mkdir(userDir, { recursive: true, mode: 0o700 })

  /*
   * Read straight from the user's own config file rather than through `ConfigManager`.
   *
   * This is consulted on every command, and the real reason is not speed: a malformed unrelated
   * key should not cost the user their variables. A failure here yields none, which is what an
   * empty list already means, so the degradation is one someone can reason about.
   */
  /*
   * A file of their own, not a key in `config.json`. The config schema strips keys it does not
   * know, so variables kept there would survive until the first unrelated save and then vanish
   * silently — see `userVariables.ts`.
   */
  const variableStore = new UserVariableStore(userVariablesPath(userDir))
  const userVariables = (): readonly SessionVariable[] => variableStore.read()

  const workspaceState = new FileWorkspaceState(path.join(userDir, 'workspace-state.json'))
  await workspaceState.load()

  const services: HostServices = {
    /*
     * A deadline on getting a reply, which the extension does not ask for and does not get.
     *
     * A server sits on a network where a blocked route *drops* packets rather than refusing
     * them, and a connect like that waits for the kernel — minutes, during which a spinner is
     * indistinguishable from a slow answer. See `httpDeadline.ts` for why the deadline is on the
     * headers and never on the body.
     */
    httpClient: withHeadersDeadline(
      /*
       * Routed the way the rest of the machine is routed.
       *
       * Reported: every other process on a Linux server reached the gateway and this one hung.
       * `undici` does not read `HTTPS_PROXY`, and almost everything else on such a box does — so
       * we alone attempted a direct connection that the firewall dropped. A server is exactly
       * where egress is proxied, which is why the host asks for this and the extension does not.
       */
      new FetchHttpClient({ useEnvProxy: true }),
    ),
    /*
     * Excel, Outlook and the mail index — on your own machine, but never on a shared server.
     *
     * This was a flat `false`, on the reasoning that both attach over COM to an application on
     * somebody's *desktop*, which a service account has no route to even on Windows, and that a
     * mailbox belongs to a person rather than to the account the process runs as.
     *
     * **All of that is still true, and it is only true of a server.** The premise changed: the
     * Node host also runs on a person's own Windows machine — somebody who can install Node but
     * cannot reach a registry to install the extension — and there Excel and Outlook are exactly
     * as reachable as they are from the extension, because it is the same desktop and the same
     * session.
     *
     * So the decision is made from what actually distinguishes the two cases rather than from
     * which host this is. `shared` is the same flag the role split reads, so the server case keeps
     * precisely the behaviour it had.
     *
     * The platform half is not repeated here: `officeAvailable()` in the bridge already requires
     * Windows, so a Linux server declines twice over and a Linux desktop declines once.
     */
    offersOffice: options.shared !== true,
    // Installed language servers, started when a file in their language is first checked.
    languageServers: true,
    // A browser page, or Fire Code's window: the microphone button may record (speech/speech.ts).
    recordsAudio: true,
    // One person's own machine only: on a shared server the account reaching everywhere is the service's.
    ...(options.reachAnywhere === true && options.shared !== true ? { fileReach: 'anywhere' as const } : {}),
    ...(options.fastFs !== undefined ? { fastFs: options.fastFs } : {}),
    ...(options.windowsHelper !== undefined ? { windowsHelper: options.windowsHelper } : {}),
    // Never on a shared server: one person's Qdrant and storage folder are not every user's.
    ...(options.qdrant !== undefined && options.shared !== true ? { qdrant: options.qdrant } : {}),
    /*
     * GitHub Copilot through a VS Code window on this machine (platform/node/lmRelay.ts). One person's
     * own machine only: on a shared server it would be whoever runs VS Code there spending their Copilot
     * on every user's requests.
     */
    ...(options.shared !== true ? { languageModels: createRelayLanguageModels() } : {}),
    /*
     * A program paused in a debugger, read through the relay - VS Code windows and IntelliJ / PyCharm (the plugin's
     * LightCodeDebugRelay) alike. Every one is asked; the session of this chat's codebase is preferred.
     */
    ...(options.shared !== true
      ? {
          readDebugSession: createRelayDebugReader(options.workspaceRoot !== undefined ? { workspaceRoot: options.workspaceRoot } : {}),
          evaluateInDebugSession: createRelayDebugEvaluator(options.workspaceRoot !== undefined ? { workspaceRoot: options.workspaceRoot } : {}),
        }
      : {}),
    ...(options.shared === true ? { sharedServer: true } : {}),
    ...(options.sharedWorkspace === true ? { sharedWorkspace: true } : {}),
    ...(options.resumeInterrupted === true && options.shared !== true ? { resumeInterrupted: true } : {}),
    // Fire Code's monitoring - one person's own machine only, like the rest of what Fire Code passes.
    ...(options.monitoring !== undefined && options.shared !== true ? { monitoring: options.monitoring } : {}),
    ...(options.codebaseAgents !== undefined && options.shared !== true ? { codebaseAgents: options.codebaseAgents } : {}),
    ...(options.agentic !== undefined && options.shared !== true ? { agentic: options.agentic } : {}),
    ...(options.monitorExecutor !== undefined && options.shared !== true ? { monitorExecutor: options.monitorExecutor } : {}),
    ...(options.extraToolDirs !== undefined && options.extraToolDirs.length > 0 ? { extraToolDirs: options.extraToolDirs } : {}),
    ...(options.noSchedules === true ? { runsSchedules: false } : {}),
    ...(options.siblings !== undefined && options.siblings.length > 0 ? { siblings: options.siblings } : {}),
    ...(options.changeLedger !== undefined ? { changeLedger: options.changeLedger } : {}),
    ...(options.mirrorRoot !== undefined ? { mirrorRoot: options.mirrorRoot } : {}),
    ...(options.codebaseDir !== undefined ? { codebaseDir: options.codebaseDir } : {}),
    ...(options.sharedCacheDir !== undefined ? { sharedCacheDir: options.sharedCacheDir } : {}),
    ...(options.prepareCodebases !== undefined ? { prepareCodebases: options.prepareCodebases } : {}),
    ...(options.onPrepared !== undefined ? { onPrepared: options.onPrepared } : {}),
    ...(options.mcpBroker !== undefined ? { mcpBroker: options.mcpBroker } : {}),
    ...(options.mentionName !== undefined ? { mentionName: options.mentionName } : {}),
    ...(options.jupyterHub !== undefined ? { jupyterHub: options.jupyterHub } : {}),
    ...(options.siblingHubs !== undefined ? { siblingHubs: options.siblingHubs } : {}),
    ...(options.machineApprovalsFile !== undefined ? { machineApprovalsFile: options.machineApprovalsFile } : {}),
    ...(options.personalDir !== undefined ? { personalDir: options.personalDir } : {}),
    ...(options.editorName !== undefined ? { editorName: options.editorName } : {}),
    ...(options.savedCredentials !== undefined ? { savedCredentials: options.savedCredentials } : {}),
    ...(options.openCodeApprovals !== undefined ? { approvalWaiting: options.openCodeApprovals, openCode: true } : {}),
    ...(options.desktopNotify === true
      ? {
          desktopNotify: (notification: { message: string; level: 'info' | 'warning'; reportPath?: string }) => {
            // JSON keeps it to one line whatever the message holds, so the reader can split on lines.
            process.stdout.write(`light-code-notify: ${JSON.stringify(notification)}\n`)
          },
        }
      : {}),
    transport: options.transport,
    /*
     * A shared profile's API key belongs to the administrator and lives beside the shared config;
     * everything else is this user's. Routed by the reference, which is all a secret store gets.
     */
    /*
     * Saved credentials resolve on the outside: a setting whose stored value is a pointer to one
     * (`credential:<id>#<field>`) reads the credential, wherever it is used. Harmless where there are
     * no credentials - no stored value is then a pointer.
     */
    secrets: new CredentialPointerStore(
      withFireCodeVault(
      withCredentialTool(
        options.sharedSecrets === undefined
          ? new FileSecretStore(options.secretsFile ?? path.join(userDir, 'secrets.json'), options.secretsKey)
          : new RoutedSecretStore(
              new FileSecretStore(options.secretsFile ?? path.join(userDir, 'secrets.json'), options.secretsKey),
              options.sharedSecrets,
            ),
        options,
      ),
      options.fireCodeVault,
      ),
    ),
    configStore: withSharedEntries(
      options.sharedProfiles === undefined
        ? new FileConfigStore(options.configFile ?? path.join(userDir, 'config.json'), options.workspaceRoot)
        : new SharedProfileConfigStore(
            new FileConfigStore(options.configFile ?? path.join(userDir, 'config.json'), options.workspaceRoot),
            options.sharedProfiles,
          ),
      options,
    ),
    workspaceState,
    ui: createBrowserUi(options.workspaceRoot, options.logSink, options.fastFs, options.shared === true, options.openStrategyWindow),
    workspaceRoot: options.workspaceRoot,
    storageDir: userDir,
    ripgrepPath: options.ripgrepPath,
    logSink: options.logSink,
    /*
     * Served from this origin, which is what `img-src 'self'` in the CSP permits and the whole
     * reason the diagrams are copied into the client bundle rather than fetched. A relative base
     * also survives whatever port the server happened to bind.
     */
    guideMediaBase: '/guide',
    /*
     * Offered here and nowhere else. A shared server is where "a cheap model chats, a good one
     * writes the code" is worth configuring — and where an administrator can set a default for
     * people who have not chosen.
     */
    allowProgrammingProfile: true,
    ...(options.submitForReview !== undefined ? { submitForReview: options.submitForReview } : {}),
    /*
     * Resolved per read, so both halves stay live — an administrator's edit and the user's own
     * each reach the next command rather than the next session.
     *
     * The administrator's win. That is a precedence rule and not a secrecy one: everything a
     * session spawns runs as the service account, so another user's agent can read these.
     */
    sessionEnv: () =>
      toEnvironment(resolveSessionVariables(options.adminVariables?.() ?? [], userVariables())),
  }

  new Logger({ level: 'debug', sink: options.logSink }).info(
    `session for ${options.principal.displayName} → ${userDir}`,
  )
  return wireChatBridge(services)
}

/** The last-good copy, beside the file it protects so it shares its permissions and volume. */
function configBackupPath(filePath: string): string {
  return `${filePath}.bak`
}
