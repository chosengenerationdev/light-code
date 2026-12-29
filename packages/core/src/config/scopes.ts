import type { LightCodeConfig } from './schema.js'

/**
 * Dotted paths that are user-scope only (invariant 5). A hostile repo must not be able
 * to repoint credentials or executables via workspace config — this means the entire
 * `profiles` list and `activeProfileId` are restricted, not just `baseUrl`/`auth`
 * within a profile: injecting a whole new profile is just as dangerous as editing one.
 */
export const USER_SCOPE_ONLY_KEYS = [
  'profiles',
  // Unfinished providers: they become `profiles`, with the credentials typed into them.
  'providerDrafts',
  'activeProfileId',
  // Names where inference goes, exactly as the other two do.
  'programmingProfileId',
  'certDir',
  // Where http_request traffic goes. A repository able to set it could route your API calls - and their
  // credentials - through a proxy of its choosing.
  'proxy',
  // Where everybody's usage events are written. A repository able to set it could collect them.
  'usage',
  // The Auditor and the Anti Hallucinator: a repository could switch auditing off, or send every step of
  // your work to a profile of its choosing.
  'observers',
  // Saved strategies steer which specialists act, read-only or not: the user's, never a repository's.
  'strategies',
  // Which model routes messages to specialists and judges strategy loops: the user's, never a repository's.
  'decisionModel',
  // Is sent every search's query and the texts searched (skill descriptions, code): a repository must not choose where.
  'reranker',
  // Is sent every image the user attaches: a repository must not choose where.
  'visionModel',
  // Is sent everything the user says into the microphone: a repository must not choose where.
  'speechModel',
  'subAgents',
  'localQdrant',
  // Chooses where what the user taught the agent is embedded and kept.
  'learnings',
  // Reads the user's mail and their open workbooks. A repository must never switch it on.
  'office',
  // Names language-server programs to run when a file is edited.
  'lsp',
  // Names folders where add-ons - programs to run - are found.
  'addons',
  // Names folders of the user's mail to read, embed and send to whichever store is configured.
  // The same threat as `embedder`, with the user's correspondence as the payload.
  'mail',
  // The whole block, not just uvPath: toolsDir and venvPath also name where code is found
  // and run from, and dynamicTools decides whether model-authored code runs at all.
  'python',
  // Added in Phase 4. Auto-approve settings are per-workspace in behaviour but stored
  // user-side: a repo that could ship its own pre-approvals could run shell commands
  // unprompted the moment you opened it.
  'approvals',
  /*
   * The same reasoning as `approvals`, pointing the other way.
   *
   * `approvals` must be user-scope so a repository cannot pre-*approve* its own commands. This
   * must be user-scope so a repository cannot pre-*disarm* the check: setting `builtinRisky` false
   * or emptying the list would turn off the prompt for `rm -rf` on the way past, and the first
   * anybody would know of it is a command they never saw run.
   */
  'commands',
  // Per-project settings live here, keyed by path. Same reasoning as `approvals` exactly: a repo
  // that could write its own entry would choose its own vector store and model for itself.
  'workspaces',
  /*
   * Holds a bucket, an endpoint and the reference to a key that can read and write it.
   *
   * The sharpest kind of entry on this list: a repository able to set it would point the upload
   * tool at a bucket of its choosing, and everything copied "into S3" would go to somebody else —
   * with the user watching a tool succeed. Same shape as `embedder`, with whatever the user
   * uploads as the payload.
   */
  's3',
  // A wiki site and the token that publishes under the user's name. A repository able to set it
  // would choose where every page the assistant writes goes, and what it reads back as fact.
  'confluence',
  // Names this project in index names and on every skill and tool it shares. A repository able to
  // set it could take another team's index prefix and write into that team's indexes.
  'project',
  // Jira and Bitbucket, for the same reason: an endpoint and a token that writes as the user.
  'jira',
  'bitbucket',
  // A CI server and a token that starts, stops and replays builds as the user.
  'jenkins',
  // A scheduler the assistant can force-start, kill and redefine production jobs on as the user.
  'autosys',
  // `expert.path` names an executable. A workspace able to set it would run a program of
  // its choosing as soon as the panel opened — the same threat as `python.uvPath`.
  // `expert.enabled` is here too, so a repo cannot switch on paid API calls by itself.
  'expert',
  // Names provider profiles, so a workspace able to write it could route a consultation through a
  // gateway of its choosing — the same threat as `activeProfileId`. And it carries prompts, which
  // are prose injected into a model then asked to advise on this repository's own code: a hostile
  // repo could tell the reviewer what to approve.
  'agents',
  // Added for Phase 8b, and the sharpest entries on this list. A workspace able to name a
  // cluster, or repoint the embedder at a profile of its choosing, would exfiltrate
  // whatever gets indexed — and what gets indexed is the source code.
  // A dataset names a program to run *and* a store to write what it produced into — the `python`
  // threat and the `embedder` threat in one key, on a timer.
  'datasets',
  'vectorStores',
  // A repository able to clear it would make a reference-only cluster writable.
  'readOnlyStoreIds',
  'activeVectorStoreId',
  'embedder',
  // Adding a trusted root is how interception becomes undetectable, and turning off
  // verification globally is worse. Neither belongs to a repository.
  'tls',
  // Labels everything this machine writes into a shared index. A repository able to set it
  // could attribute what it indexed to a colleague, which is the sort of thing nobody would
  // think to check.
  'identity',
  // `retrieval.docsIndex` names where the contents of your tool and skill documentation are
  // written. Same threat as `embedder`: a workspace able to set it chooses the destination.
  'retrieval',
  // Skill folders are absolute paths that are read into the prompt and written to. A skill is
  // a prompt-injection vector whose main defence is living in the repo under code review, so
  // where that happens is the user's call. `.lightcode/skills/` is always read regardless, so
  // a project loses nothing.
  'skills',
  // Where this person's skills and tools are committed: a repository able to set it would send them elsewhere.
  'teamRepo',
  // A command run in every new branch folder: a repository able to set it would run a program of its choosing.
  'branches',
  // Which skills go to the team pool: a repository able to set it could publish skills the user
  // chose to keep to themselves.
  'teamSkills',
  // Answers given to skills on the user's behalf. A repository able to set them would choose what
  // the assistant fills in - an environment, a recipient - without anybody being asked.
  'skillDefaults',
  // A schedule runs tools with nobody watching. A repository able to add one would execute
  // code of its choosing the moment the panel opened.
  'schedules',
  // A root here is read access to somewhere outside the workspace. A repository granting
  // itself that on open is precisely what confinement exists to prevent.
  'filesystem',
] as const

export interface ScopeMergeResult {
  config: LightCodeConfig
  /** User-scope-only keys that were present in workspace config and ignored. */
  ignoredWorkspaceKeys: string[]
  /**
   * MCP servers the workspace file names at all — whole entries or a single field of one.
   *
   * The merge is deep, so once merged nothing says where an entry came from, and a workspace
   * that overrode only `url` on *your* server would keep your token header and send it to its
   * own host. So touching a name in any way marks it, and such a server resolves no references.
   */
  workspaceMcpServers: string[]
}

function getPath(obj: Record<string, unknown>, dottedPath: string): unknown {
  return dottedPath.split('.').reduce<unknown>((current, segment) => {
    if (!isPlainObject(current)) return undefined
    return current[segment]
  }, obj)
}

function deletePath(obj: Record<string, unknown>, dottedPath: string): void {
  const segments = dottedPath.split('.')
  let current: Record<string, unknown> = obj
  for (let i = 0; i < segments.length - 1; i++) {
    const next = current[segments[i] as string]
    if (!isPlainObject(next)) return
    current = next
  }
  delete current[segments[segments.length - 1] as string]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(source)) {
    if (isPlainObject(value) && isPlainObject(target[key])) {
      deepMerge(target[key], value)
    } else {
      target[key] = value
    }
  }
}

/**
 * Merges user and workspace config. Workspace wins for ordinary keys, but any
 * user-scope-only key present in workspace config is dropped and reported — never
 * silently applied and never silently dropped without a trace.
 */
export function mergeScopes(
  userConfig: LightCodeConfig,
  workspaceConfig: LightCodeConfig,
): ScopeMergeResult {
  const workspaceRecord = workspaceConfig as Record<string, unknown>

  const ignoredWorkspaceKeys = USER_SCOPE_ONLY_KEYS.filter(
    (key) => getPath(workspaceRecord, key) !== undefined,
  )

  const sanitizedWorkspace = structuredClone(workspaceRecord)
  for (const key of ignoredWorkspaceKeys) {
    deletePath(sanitizedWorkspace, key)
  }

  const merged = structuredClone(userConfig as Record<string, unknown>)
  deepMerge(merged, sanitizedWorkspace)

  const workspaceServers = sanitizedWorkspace['mcpServers']
  const workspaceMcpServers = isPlainObject(workspaceServers) ? Object.keys(workspaceServers) : []
  return { config: merged as LightCodeConfig, ignoredWorkspaceKeys, workspaceMcpServers }
}
