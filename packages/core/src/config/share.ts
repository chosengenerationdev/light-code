import type { LightCodeConfig } from './schema.js'
import { withoutMailPermission } from '../schedule/mail.js'
import type { ProviderProfile } from '../providers/types.js'

/**
 * Sharing a configuration with the rest of a team.
 *
 * Requested in those terms: *"user should be able to export all his config so that his team can
 * reuse it by importing it, secrets can be left blank so that team members can update that alone
 * by themselves"*, with a chooser on the way out and a summary on the way in.
 *
 * ## Why a section list rather than "the whole file"
 *
 * Export already existed and wrote the entire config. That is the wrong default for a file
 * somebody sends to a colleague, for two separate reasons:
 *
 * - **Some of it is about this machine, not this team.** `certDir`, `filesystem.readRoots` and
 *   `python.venvPath` name paths on one person's disk. Imported wholesale they either fail or,
 *   worse, silently point at nothing.
 * - **Some of it is nobody else's business.** Schedules are somebody's working day; the workspace
 *   overrides are their projects, by absolute path.
 *
 * A section list turns both into a decision the exporter makes, visibly, rather than a surprise
 * the importer discovers.
 *
 * ## What is never exportable, and why it is not merely unticked
 *
 * `approvals` is **absent from this list entirely** rather than offered and left off. It records
 * which shell commands have been approved in which workspace — importing somebody's would
 * pre-approve commands on your machine that you have never read, which is exactly the hole
 * invariant 5 closes against a hostile repository, reached through a file a colleague sent you.
 * A checkbox saying so would be a checkbox somebody eventually ticks.
 *
 * `identity` is absent for a smaller reason that is still a real one: it labels everything this
 * machine writes to a shared index, and importing a colleague's would attribute your work to
 * them, silently and unverifiably (§12e).
 *
 * ## Secrets
 *
 * Nothing here strips secret *values*, because there are none to strip: the config file has only
 * ever held references (§15). What it does is *name* the references a section carries, so the
 * export can say "the importer will need to enter three API keys" and the import can say which.
 * That is the "secrets left blank" half of the request, and it was already half-built — import
 * reconciled a missing `apiKeyRef` down to `none`. This extends the same idea to the other two
 * places a reference hides: vector store credentials and S3 keys.
 */

export type ShareSectionId =
  | 'profiles'
  | 'decisionModel'
  | 'reranker'
  | 'visionModel'
  | 'speechModel'
  | 'project'
  | 'observers'
  | 'strategies'
  | 'mcpServers'
  | 'search'
  | 'agents'
  | 'skills'
  | 'usage'
  | 'python'
  | 'office'
  | 'mail'
  | 's3'
  | 'atlassian'
  | 'autosys'
  | 'autosysAddresses'
  | 'datasets'
  | 'schedules'
  | 'tools'
  | 'commands'
  | 'network'
  | 'workspace'
  | 'appearance'

export interface ShareSection {
  id: ShareSectionId
  label: string
  /** What it is, in one line, for somebody deciding whether to send it. */
  description: string
  /** Top-level config keys it owns. A key belongs to exactly one section. */
  keys: readonly (keyof LightCodeConfig)[]
  /**
   * Dotted paths *inside* a key another section owns, carried on their own.
   *
   * For a part of a block a team wants to pass round without the rest of it: the AutoSys addresses
   * one person worked out, without their sign-in or their Confluence and Jira sites. On import only
   * these paths are replaced, so the importer's own block around them is untouched.
   */
  nested?: readonly string[]
  /**
   * Names paths on one particular machine.
   *
   * Not a reason to withhold it — a team with the same standard build genuinely wants to share an
   * interpreter path — but a reason to say so beside the checkbox, because the failure mode is a
   * setting that looks present and points at nothing.
   */
  machineSpecific?: boolean
  /** Off unless the exporter says otherwise. See `machineSpecific` and the schedules entry. */
  offByDefault?: boolean
  /**
   * Dotted paths removed from this section on the way out.
   *
   * For a value that is *within* a section somebody genuinely wants to share, but which names
   * **this person** rather than the team. The search section is the whole reason this exists:
   * everything about where the cluster is and how text is embedded has to match across a team,
   * and the index names have to differ, and they live under the same two keys.
   *
   * Stripping rather than splitting the section, because "share your search setup except the
   * three names identifying you" is one decision, and a chooser offering it as two would invite
   * taking half of it.
   */
  strip?: readonly string[]
  /** Said beside the checkbox, so what `strip` removes is not a silent omission. */
  stripNote?: string
  /**
   * Each key's block names a provider profile (`profileId`), and that profile travels with it as `profile`: added to
   * the importer's providers on import - replacing only one with the same id - rather than the whole Providers
   * section, which would replace everybody's own list. Asked for so a decision model or reranker the assistant set up
   * against an office's own address can be handed to a colleague in one file.
   */
  carriesProfiles?: boolean
  /** The wire format a provider must have to hold this seat, when only one will do (decision model, reranker). */
  seatWire?: 'openai'
}

/** A seat in an import file, and the providers the importer may hold it with instead of the one carried. */
export interface SeatChoice {
  /** The provider the file carries, when it carries one. */
  carried?: { id: string; label: string; baseUrl: string } | undefined
  /** The model the seat uses - kept whichever provider is chosen (asked for: "model name should match"). */
  model?: string | undefined
  /** The importer's own providers that can hold it. */
  mine: { id: string; label: string; baseUrl: string; model: string }[]
}

/** For each seat section the file has, what the importer may choose (`importConfig`'s `seatProviders`). */
export function seatChoices(existing: LightCodeConfig, imported: LightCodeConfig): Record<string, SeatChoice> {
  const choices: Record<string, SeatChoice> = {}
  for (const section of SHARE_SECTIONS) {
    if (section.carriesProfiles !== true) continue
    for (const key of section.keys) {
      const block = imported[key] as { profileId?: string; profile?: ProviderProfile; model?: string } | undefined
      if (block === undefined) continue
      const carried = block.profile
      choices[section.id] = {
        ...(carried !== undefined ? { carried: { id: carried.id, label: carried.label, baseUrl: carried.baseUrl } } : {}),
        model: block.model ?? carried?.model,
        mine: (existing.profiles ?? [])
          .filter((p) => section.seatWire === undefined || p.wireFormat === section.seatWire)
          .map((p) => ({ id: p.id, label: p.label, baseUrl: p.baseUrl, model: p.model })),
      }
    }
  }
  return choices
}

/**
 * The sections, in the order the panel shows them.
 *
 * Ordered by how likely a team is to want it, not alphabetically: the first three are the whole
 * point of the feature — where inference goes, which tools exist, and what is indexed.
 */
export const SHARE_SECTIONS: readonly ShareSection[] = [
  {
    id: 'profiles',
    label: 'Providers',
    description: 'Gateways, models and wire formats. API keys are not included.',
    keys: ['profiles', 'activeProfileId', 'programmingProfileId'],
  },
  {
    id: 'project',
    label: 'Project name and search scope',
    description:
      "This project's name — which labels new skills and tools and leads index names — and its default " +
      'search scope. Imported into the project you have open, not as a default for every project.',
    /*
     * Stored per project (under `workspaces`), so the export carries the *open* project's values —
     * the merged config the host passes in already holds them under `project` — and the host
     * writes an import back to the open project rather than to the user's global settings. The
     * author is not here: it names a person, which is `identity` and never shared.
     */
    keys: ['project'],
  },
  {
    id: 'observers',
    label: 'Auditor and Anti Hallucinator',
    description:
      'Whether this project is audited and watched for hallucination, and by which provider profile. ' +
      'Imported into the project you have open. The profile must exist here too (share Providers with it).',
    // Per project, like `project`: the host writes an import back to the open project.
    keys: ['observers'],
  },
  {
    id: 'strategies',
    label: 'Strategies',
    description: "Saved Agent team strategies - the flow charts of which role does what. They name roles, so the importer's team needs the same roles.",
    keys: ['strategies'],
  },
  {
    id: 'mcpServers',
    label: 'MCP servers',
    description: 'Server commands and URLs. Any secret values stay behind their references.',
    keys: ['mcpServers'],
  },
  {
    id: 'search',
    label: 'Search and indexing',
    description: 'Vector stores, the embedder, and the dispatcher settings.',
    keys: ['vectorStores', 'activeVectorStoreId', 'embedder', 'retrieval'],
    /*
     * The names that identify *this person's* collections, and they are the one part of a search
     * setup that must differ across a team.
     *
     * §12g's rule is that everyone publishes to their **own** collection: sharing one would make
     * every person's re-index disturb everyone else's, and would leave nothing to attribute a hit
     * to. But the natural thing to send a colleague is "my search settings", and these sit inside
     * that — so an export carrying them would quietly point the importer at the exporter's own
     * index, and the symptom is somebody's skills vanishing when a colleague reindexes.
     *
     * `skillsAlias` and `indexAlias` are deliberately *not* stripped: those are the team names,
     * and they are the whole point of sending this.
     */
    strip: ['embedder.indexName', 'retrieval.skillsIndex', 'retrieval.docsIndex'],
    stripNote:
      'The index names identifying you are left out — everyone needs their own. The aliases, ' +
      'the store and the embedding model are included, and those must match.',
  },
  {
    id: 'agents',
    label: 'Agents and expert',
    description: 'Specialist roles and their prompts, and which model holds each seat.',
    keys: ['agents', 'expert', 'subAgents'],
  },
  {
    id: 'decisionModel',
    label: 'Decision model',
    description:
      'How the decision model is set up - the request format the assistant worked out, endpoints, thresholds and what it decides. With the provider it uses and its address; on import, add that provider or pick one of your own - the ' +
      'model name stays as exported. API keys are not included.',
    keys: ['decisionModel'],
    carriesProfiles: true,
    seatWire: 'openai',
  },
  {
    id: 'reranker',
    label: 'Reranker',
    description:
      'How the reranker is set up - its address or request format, the searches it sharpens and its scores. With the provider it uses and its address; on import, add that provider or pick one of your own - the ' +
      'model name stays as exported. API keys are not included.',
    keys: ['reranker'],
    carriesProfiles: true,
    seatWire: 'openai',
  },
  {
    id: 'visionModel',
    label: 'Vision model',
    description:
      'The model that reads images for a chat model that cannot, and how the Anti Hallucinator checks what it read. With the provider it uses and its address; on import, add that provider or pick one of your own - the ' +
      'model name stays as exported. API keys are not included.',
    keys: ['visionModel'],
    carriesProfiles: true,
  },
  {
    id: 'speechModel',
    label: 'Speech to text',
    description:
      'The model that turns speech into the prompt - endpoint, language, tidying. With the provider it uses and its address; on import, add that provider or pick one of your own - the ' +
      'model name stays as exported. API keys are not included.',
    keys: ['speechModel'],
    carriesProfiles: true,
  },
  {
    id: 'skills',
    label: 'Skills folders',
    description: 'Where skills are read from and written to, read-only folders and indexes included. Not the skills themselves.',
    keys: ['skills'],
    machineSpecific: true,
  },
  {
    id: 'python',
    label: 'Python tools',
    description: 'uv, the tools folder, the package index, library folders, and declared environment variables.',
    keys: ['python'],
    machineSpecific: true,
  },
  {
    id: 'office',
    label: 'Excel, Outlook and Teams',
    description: 'Whether the Office and Teams tools are offered at all.',
    keys: ['office'],
  },
  {
    id: 'mail',
    label: 'Mail indexing',
    description: 'Which Outlook folders are indexed, and how long they are kept.',
    keys: ['mail'],
    // One person's mailbox folders. Sharing them is meaningful only on a shared mailbox.
    offByDefault: true,
  },
  {
    id: 's3',
    label: 'Buckets',
    description: 'S3 connections and the folders skills and tools are mirrored to.',
    keys: ['s3'],
  },
  {
    id: 'atlassian',
    label: 'DevOps',
    description:
      'The Confluence, Jira, Bitbucket and Jenkins sites, their defaults and read-only settings, and the team repository for skills and tools. Tokens and passwords are not included. AutoSys is its own section, below.',
    keys: ['confluence', 'jira', 'bitbucket', 'jenkins', 'teamRepo'],
    // A user id names one person: kept out of the file, and the importer's own is kept.
    strip: ['jenkins.username'],
    stripNote: 'Your Jenkins user name is left out; each person uses their own.',
  },
  {
    // Asked for: "export only the AutoSys config and import only that". Its own section, so a file can carry
    // AutoSys alone, and importing it replaces the AutoSys settings and nothing else.
    id: 'autosys',
    label: 'AutoSys',
    description:
      "The AutoSys site, its addresses, the API gateway (token address, client id, headers), the test job and read-only setting. Passwords, secrets and certificate passphrases are not included. Alone, an import changes only AutoSys.",
    keys: ['autosys'],
    strip: ['autosys.username'],
    stripNote: 'Your AutoSys user name is left out; each person uses their own.',
  },
  {
    id: 'autosysAddresses',
    label: 'AutoSys addresses',
    description:
      "The addresses this office's AutoSys server answers at, as found by the assistant or set by hand. Alone, an import changes only these - not the importer's site, sign-in or other DevOps settings.",
    keys: [],
    nested: ['autosys.paths'],
  },
  {
    id: 'datasets',
    label: 'Custom data',
    description: 'Dataset definitions.',
    keys: ['datasets'],
  },
  {
    id: 'schedules',
    label: 'Schedules',
    description: 'Unattended prompts, their cadence, and the tools each one may use.',
    keys: ['schedules'],
    /*
     * Off by default, and this one is worth being deliberate about. A schedule carries an
     * allowlist of tools that run with nobody watching, bound to a workspace path that will not
     * exist on the importing machine. Somebody who means to share one can; nobody should acquire
     * one by accident.
     */
    offByDefault: true,
  },
  {
    id: 'tools',
    label: 'Tool timeouts',
    description: 'The global tool timeout and any per-tool limits.',
    keys: ['tools'],
  },
  {
    id: 'commands',
    label: 'Risky commands',
    description: 'Commands that always ask, whatever else is switched on.',
    keys: ['commands'],
    /*
     * Shareable, unlike `approvals`, and the asymmetry is the point. Importing somebody's
     * *approvals* removes gates on your machine — which is why it is in `NEVER_SHARED`. Importing
     * their risky-command rules can only add prompts, so "here is what our team always reviews" is
     * exactly the kind of thing worth sending, and it fails safe if it is wrong.
     */
  },
  {
    id: 'usage',
    label: 'Usage dashboard',
    description: 'Whether usage is collected and the shared folder, bucket or vector store it goes to - the team must all point at the same one.',
    keys: ['usage'],
  },
  {
    id: 'network',
    label: 'TLS, certificates and proxy',
    description: 'The CA, client certificate, certificate folder and the http_request proxy. Paths and addresses, never key material or proxy passwords.',
    keys: ['tls', 'certDir', 'proxy'],
    machineSpecific: true,
  },
  {
    id: 'workspace',
    label: 'Workspace behaviour',
    description: 'Mode, step cap, automatic compaction, retries, folders tools may read, and folders hidden from the @ picker.',
    keys: ['modeId', 'maxIterations', 'autoCompact', 'autoHandoff', 'learnContextLimits', 'unlimitedSteps', 'openCode', 'composerCompletion', 'composerCompletionProfileId', 'composerCompletionModel', 'connection', 'filesystem'],
    machineSpecific: true,
  },
  {
    id: 'appearance',
    label: 'Appearance',
    description: 'Accent colour, expert colour, and light or dark.',
    keys: ['ui'],
  },
]

/**
 * Config keys no section owns, so nothing can be shared by having been forgotten.
 *
 * The export is built from `SHARE_SECTIONS`, so a key added to the schema and to no section is
 * simply never exported — which is the safe direction. This list exists so `share.test.ts` can
 * tell "deliberately excluded" from "nobody has looked at this yet", and fail on the second.
 */
export const NEVER_SHARED: readonly (keyof LightCodeConfig)[] = [
  /*
   * Branch folders: a setup command run in each new one, and where they go on this machine's disk. Importing
   * a colleague's would run their command here unasked the next time a branch is opened.
   */
  'branches',
  // Providers not finished yet: nothing a colleague could use.
  'providerDrafts',
  // The read-only marks travel inside each search connection; this is their second copy, rebuilt when they are saved.
  'readOnlyStoreIds',
  /*
   * Which shell commands have been approved, keyed by workspace path. Importing somebody else's
   * would pre-approve commands on this machine that nobody here has read — invariant 5's exact
   * threat, arriving through a file a colleague sent rather than through a repository.
   */
  'approvals',
  /*
   * Per-project settings keyed by absolute path. They would land on paths that do not exist here,
   * and where a path did happen to match they would silently redirect that project.
   */
  'workspaces',
  // Labels everything this machine writes to a shared index. Importing one attributes your work
  // to somebody else, and nothing downstream would ever question it (§12e).
  'identity',
  // A storage folder on this machine's disk for Fire Code's Qdrant: another machine has its own.
  'localQdrant',
  // Where this person's own learnings are kept: about them, not the team.
  'learnings',
  // Language-server programs found on this machine, by path - another machine has its own.
  'lsp',
  // Folders on this machine where add-ons are installed. The add-ons themselves travel as
  // `mcpServers` entries, and each machine enables what it has installed.
  'addons',
  // Which of *my* skills I keep to myself - about this person's skills, by name.
  'teamSkills',
  // My answers to skills' placeholders: a user name, an environment, a team. Personal by nature,
  // and an imported default would be filled in without anybody being asked.
  'skillDefaults',
]

export interface SectionSummary {
  id: ShareSectionId
  label: string
  description: string
  /** Whether this config has anything at all under those keys. */
  present: boolean
  /** "3 providers", "2 MCP servers" — what the panel shows beside the checkbox. */
  detail: string
  machineSpecific?: boolean
  offByDefault?: boolean
  /** What this section deliberately leaves out, when it leaves anything out. */
  stripNote?: string
  /**
   * Secret references this section carries.
   *
   * Names, never values — there are no values here to leak (§15). Shown on export as "the
   * importer will have to enter these", and on import as "enter these before it will work".
   */
  secretRefs: string[]
}

function has(config: LightCodeConfig, key: keyof LightCodeConfig): boolean {
  const value = config[key]
  if (value === undefined || value === null) return false
  if (Array.isArray(value)) return value.length > 0
  if (typeof value === 'object') return Object.keys(value).length > 0
  return true
}

/** A plural-safe count, because "1 providers" reads as a bug in the panel. */
function count(n: number, singular: string, plural = `${singular}s`): string {
  return `${String(n)} ${n === 1 ? singular : plural}`
}

/**
 * What a section holds, for the chooser.
 *
 * Counted from the config rather than described in the section table, because the number is the
 * part somebody actually decides on — "Providers" is a category and "3 providers, 2 needing keys"
 * is a decision.
 */
function detailFor(section: ShareSection, config: LightCodeConfig): string {
  switch (section.id) {
    case 'profiles':
      return count((config.profiles ?? []).length, 'provider')
    case 'mcpServers':
      return count(Object.keys(config.mcpServers ?? {}).length, 'server')
    case 'search': {
      const stores = Object.keys(config.vectorStores ?? {}).length
      const embedder = config.embedder === undefined ? '' : ', embedder'
      return `${count(stores, 'store')}${embedder}`
    }
    case 'agents':
      return count(Object.keys(config.agents?.roles ?? {}).length, 'role')
    case 'decisionModel':
    case 'reranker':
    case 'visionModel':
    case 'speechModel': {
      const block = config[section.id] as { profileId?: string | undefined; model?: string | undefined; profile?: ProviderProfile | undefined } | undefined
      if (block?.profileId === undefined) return 'not set up'
      const profile = (config.profiles ?? []).find((p) => p.id === block.profileId) ?? block.profile
      const model = block.model ?? profile?.model
      return `${profile?.label ?? block.profileId}${model !== undefined ? ` · ${model}` : ''}${profile !== undefined ? ` (${profile.baseUrl})` : ''}`
    }
    case 's3':
      return count((config.s3?.connections ?? []).length, 'connection')
    case 'atlassian': {
      const sites = [config.confluence?.baseUrl, config.jira?.baseUrl, config.bitbucket?.baseUrl].filter(
        (site): site is string => site !== undefined,
      )
      return sites.length > 0 ? sites.join(', ') : 'not set up'
    }
    case 'autosys':
      return config.autosys?.baseUrl ?? 'not set up'
    case 'autosysAddresses':
      return count(Object.keys(config.autosys?.paths ?? {}).length, 'address', 'addresses')
    case 'datasets':
      return count((config.datasets ?? []).length, 'dataset')
    case 'commands':
      return count((config.commands?.risky ?? []).length, 'rule')
    case 'schedules':
      return count(Object.keys(config.schedules ?? {}).length, 'schedule')
    case 'mail':
      return count((config.mail?.folders ?? []).length, 'folder')
    case 'skills':
      return count(
        (config.skills?.dir === undefined ? 0 : 1) + (config.skills?.paths ?? []).length + (config.skills?.readOnlyIndexes ?? []).length,
        'folder or index',
      )
    default:
      return section.keys.filter((key) => has(config, key)).length > 0 ? 'set' : 'not set'
  }
}

/**
 * The secret references a section carries, so both ends can name what has to be re-entered.
 *
 * Enumerated explicitly rather than by walking the object for `*Ref` keys. A walk would be shorter
 * and would silently start reporting any future field whose name happened to end that way, while
 * silently missing one that did not — and this text is what somebody acts on, so being wrong in
 * either direction is worse than being long.
 */
function secretRefsFor(section: ShareSection, config: LightCodeConfig): string[] {
  const refs: string[] = []
  switch (section.id) {
    case 'profiles':
      for (const profile of config.profiles ?? []) {
        if (profile.auth.type === 'apiKey') refs.push(`${profile.label}: API key`)
        else if (profile.auth.type === 'apigeeMtls') refs.push(`${profile.label}: client secret`)
        if (profile.tls?.passphraseRef !== undefined) refs.push(`${profile.label}: key passphrase`)
      }
      break
    case 'search':
      for (const [id, store] of Object.entries(config.vectorStores ?? {})) {
        if (store.passwordRef !== undefined) refs.push(`${store.label || id}: password`)
      }
      /*
       * The embedder has no key of its own - it names a *profile*, and that profile's key is
       * already listed under Providers. Saying it twice would send somebody looking for a
       * credential that does not exist.
       */
      break
    case 'decisionModel':
    case 'reranker':
    case 'visionModel':
    case 'speechModel': {
      // The provider carried along: its key is the importer's to enter (unless they hold the seat with their own).
      const block = config[section.id] as { profileId?: string | undefined; profile?: ProviderProfile | undefined } | undefined
      const profile = (config.profiles ?? []).find((p) => p.id === block?.profileId) ?? block?.profile
      if (profile === undefined) break
      if (profile.auth.type === 'apiKey') refs.push(`${profile.label}: API key`)
      else if (profile.auth.type === 'apigeeMtls') refs.push(`${profile.label}: client secret`)
      break
    }
    case 's3':
      for (const connection of config.s3?.connections ?? []) {
        refs.push(`${connection.label}: secret access key`)
      }
      break
    case 'atlassian':
      // Everyone brings their own: a token writes under the name of whoever it belongs to.
      if (config.confluence?.tokenRef !== undefined) refs.push('Confluence: personal access token')
      if (config.jira?.tokenRef !== undefined) refs.push('Jira: personal access token')
      if (config.bitbucket?.tokenRef !== undefined) refs.push('Bitbucket: personal access token')
      if (config.jenkins?.tokenRef !== undefined) refs.push('Jenkins: API token and user id')
      break
    case 'autosys':
      if (config.autosys?.auth?.type === 'apigee') {
        refs.push('AutoSys: gateway client secret')
        if (config.autosys.auth.passphraseRef !== undefined) refs.push('AutoSys: client certificate passphrase')
        if (config.autosys.auth.basicHeaderValueRef !== undefined) refs.push('AutoSys: sign-in header value')
        else if (config.autosys.auth.sendBasic === true && config.autosys.tokenRef !== undefined) refs.push('AutoSys: username and password')
      } else if (config.autosys?.tokenRef !== undefined) refs.push('AutoSys: username and password')
      break
    case 'network':
      if (config.tls?.passphraseRef !== undefined) refs.push('Global client key: passphrase')
      break
    case 'python':
      for (const [name, entry] of Object.entries(config.python?.env ?? {})) {
        // A plain string is a literal value and carries no reference; only the object form can
        // say `secret: true`, which is the one that lives in secret storage (§15).
        if (typeof entry === 'object' && entry.secret === true) refs.push(`Python env: ${name}`)
      }
      break
    default:
      break
  }
  return refs
}

/** A dotted path's value, or undefined. */
function getPath(source: unknown, path: string): unknown {
  let value = source
  for (const part of path.split('.')) {
    if (typeof value !== 'object' || value === null) return undefined
    value = (value as Record<string, unknown>)[part]
  }
  return value
}

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null) return false
  if (typeof value === 'object') return Object.keys(value).length > 0
  return true
}

/** Sets (or, with undefined, removes) a dotted path, copying each level on the way down. */
function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const [head, ...rest] = path.split('.')
  if (head === undefined) return
  if (rest.length === 0) {
    if (value === undefined) delete target[head]
    else target[head] = value
    return
  }
  const inner = target[head]
  if ((inner === undefined || inner === null) && value === undefined) return
  const copy = typeof inner === 'object' && inner !== null ? { ...(inner as Record<string, unknown>) } : {}
  setPath(copy, rest.join('.'), value)
  target[head] = copy
}

const NESTED_PATHS = SHARE_SECTIONS.flatMap((section) => section.nested ?? [])

/**
 * The config without what nested sections carry - so a file holding only the AutoSys addresses does
 * not also read as "has DevOps settings", which on import would tick that section and replace the
 * importer's whole DevOps setup with an empty one.
 */
function withoutNested(config: LightCodeConfig): LightCodeConfig {
  const copy: Record<string, unknown> = { ...config }
  for (const path of NESTED_PATHS) setPath(copy, path, undefined)
  return copy as LightCodeConfig
}

/** Every section, described against a particular config. Sections with nothing in them included. */
export function describeSections(config: LightCodeConfig): SectionSummary[] {
  const owned = withoutNested(config)
  return SHARE_SECTIONS.map((section) => ({
    id: section.id,
    label: section.label,
    description: section.description,
    present: section.keys.some((key) => has(owned, key)) || (section.nested ?? []).some((path) => hasValue(getPath(config, path))),
    detail: detailFor(section, config),
    secretRefs: secretRefsFor(section, config),
    ...(section.machineSpecific === true ? { machineSpecific: true } : {}),
    ...(section.offByDefault === true ? { offByDefault: true } : {}),
    ...(section.stripNote !== undefined ? { stripNote: section.stripNote } : {}),
  }))
}

/** What the chooser starts with: everything present, minus the ones that have to be asked for. */
export function defaultSelection(config: LightCodeConfig): ShareSectionId[] {
  return describeSections(config)
    .filter((section) => section.present && section.offByDefault !== true)
    .map((section) => section.id)
}

/**
 * The config to write out: only the selected sections' keys.
 *
 * Built by *copying in* what was chosen rather than deleting what was not. A delete-based version
 * would export any key nobody had thought about, which over the life of the schema means the
 * default drifts towards sharing everything — the opposite of what this exists for.
 */
export function buildExport(
  config: LightCodeConfig,
  selected: readonly ShareSectionId[],
): LightCodeConfig {
  const chosen = new Set(selected)
  const exported: Record<string, unknown> = {}
  for (const section of SHARE_SECTIONS) {
    if (!chosen.has(section.id)) continue
    for (const key of section.keys) {
      if (has(config, key)) exported[key] = config[key]
    }
    for (const path of section.nested ?? []) {
      const value = getPath(config, path)
      if (hasValue(value)) setPath(exported, path, value)
    }
    for (const path of section.strip ?? []) stripPath(exported, path)
    if (section.id === 'schedules' && has(exported as LightCodeConfig, 'schedules')) exported['schedules'] = withoutMailPermission(exported['schedules'])
    if (section.carriesProfiles === true) {
      for (const key of section.keys) {
        const block = exported[key] as { profileId?: string; profile?: unknown; model?: string } | undefined
        const profile = block?.profileId === undefined ? undefined : (config.profiles ?? []).find((p) => p.id === block.profileId)
        // A copy: the live block must not gain the profile. The model is written out by name, so an importer holding
        // the seat with a provider of their own still asks for the same model.
        if (block !== undefined && profile !== undefined) exported[key] = { ...block, model: block.model ?? profile.model, profile }
      }
    }
  }
  return exported as LightCodeConfig
}

/**
 * Removes one dotted path from the export, copying on the way down.
 *
 * The copy is not incidental. `buildExport` assigns whole config values by reference, so deleting
 * in place would edit **the live configuration** — the export would work and the exporter would
 * quietly lose their own index name, discovering it the next time they indexed. Each level is
 * cloned only where something is actually being removed, so an untouched section still costs
 * nothing.
 *
 * A path that is not there is not an error: a section legitimately strips a key the exporter never
 * set, which is the ordinary case.
 */
function stripPath(target: Record<string, unknown>, path: string): void {
  const [head, ...rest] = path.split('.')
  if (head === undefined) return
  const value = target[head]
  if (value === undefined || value === null) return

  if (rest.length === 0) {
    delete target[head]
    return
  }
  if (typeof value !== 'object') return
  const copy = { ...(value as Record<string, unknown>) }
  stripPath(copy, rest.join('.'))
  target[head] = copy
}

/**
 * The config to save after an import: the existing one, with the selected sections replaced.
 *
 * **Replaced, not merged.** Merging a list — profiles, schedules, S3 connections — has no answer
 * to "is this the same entry as that one", and any answer it invented would either duplicate
 * everything on a second import or overwrite an entry the two happened to share an id for. A
 * section is a unit: take theirs or keep yours.
 *
 * Keys the incoming file does not have are **removed** from a selected section, for the same
 * reason. Half-taking a section would leave a state neither person has ever run.
 */
export function applyImport(
  existing: LightCodeConfig,
  imported: LightCodeConfig,
  selected: readonly ShareSectionId[],
  /** A seat section's id to one of the importer's own providers, to hold it with instead of the one carried. */
  seatProviders: Readonly<Record<string, string>> = {},
): LightCodeConfig {
  const chosen = new Set(selected)
  const merged: Record<string, unknown> = { ...existing }
  for (const section of SHARE_SECTIONS) {
    if (!chosen.has(section.id)) continue
    for (const key of section.keys) {
      // Nobody else's file may let a job send mail from this person's Outlook.
      if (has(imported, key)) merged[key] = key === 'schedules' ? withoutMailPermission(imported[key]) : imported[key]
      else delete merged[key]
    }
    /*
     * Whatever is stripped on the way out is *preserved* on the way in, and the symmetry is the
     * point rather than tidiness.
     *
     * A section is replaced whole, so importing a colleague's search settings would otherwise
     * delete the importer's own index name along with everything else — and their collection
     * would silently be re-derived from the workspace hash, orphaning the index they had already
     * built. Neither direction may touch the names that identify a person.
     */
    for (const path of section.strip ?? []) {
      carryPath(existing as Record<string, unknown>, merged, path)
    }
  }
  // The providers a seat carries, added after the whole-key sections - so ticking Providers too still ends with them.
  for (const section of SHARE_SECTIONS) {
    if (!chosen.has(section.id) || section.carriesProfiles !== true) continue
    for (const key of section.keys) {
      const block = merged[key] as { profileId?: string; profile?: ProviderProfile; model?: string } | undefined
      if (block === undefined) continue
      // Held with a provider of the importer's own: theirs is used, the model name stays as exported.
      const own = seatProviders[section.id]
      const mine = own === undefined ? undefined : ((merged['profiles'] as ProviderProfile[] | undefined) ?? []).find((p) => p.id === own)
      if (mine !== undefined) {
        const { profile: _carried, ...rest } = block
        void _carried
        merged[key] = { ...rest, profileId: mine.id, ...(block.model !== undefined || block.profile?.model !== undefined ? { model: block.model ?? block.profile?.model } : {}) }
        continue
      }
      if (block.profile === undefined) continue
      const { profile, ...rest } = block
      const profiles = ((merged['profiles'] as ProviderProfile[] | undefined) ?? []).filter((p) => p.id !== profile.id)
      merged['profiles'] = [...profiles, profile]
      merged[key] = { ...rest, profileId: profile.id }
    }
  }
  // After the whole-key sections, so a nested part is the same whichever combination was ticked.
  for (const section of SHARE_SECTIONS) {
    if (!chosen.has(section.id)) continue
    for (const path of section.nested ?? []) {
      const value = getPath(imported, path)
      setPath(merged, path, hasValue(value) ? value : undefined)
    }
  }
  return merged as LightCodeConfig
}

/** Copies one dotted path from `from` into `to`, copying on the way down as `stripPath` does. */
function carryPath(
  from: Record<string, unknown>,
  to: Record<string, unknown>,
  path: string,
): void {
  const [head, ...rest] = path.split('.')
  if (head === undefined) return
  const source = from[head]

  if (rest.length === 0) {
    // Absent in the original stays absent: carrying `undefined` across would write the key.
    if (source !== undefined) to[head] = source
    return
  }
  if (typeof source !== 'object' || source === null) return

  const target = to[head]
  const copy = typeof target === 'object' && target !== null ? { ...(target as Record<string, unknown>) } : {}
  carryPath(source as Record<string, unknown>, copy, rest.join('.'))
  // Only written back when something was actually carried, so an import that brought no
  // `retrieval` at all does not gain an empty one.
  if (Object.keys(copy).length > 0) to[head] = copy
}
