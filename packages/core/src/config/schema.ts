import { datasetConfigSchema } from '../dataset/types.js'
import { strategySchema } from '../strategy/strategy.js'
import { z } from 'zod'
import { mcpServersSchema } from '../mcp/types.js'
import { schedulesSchema } from '../schedule/types.js'
import { providerDraftSchema, providerProfileSchema, type TlsSettings, tlsSettingsSchema } from '../providers/types.js'

/**
 * The whole config file, one schema shared by the UI and the file loader (§15) so a
 * hand-edited file and a UI save fail identically.
 */

/**
 * Model-authored Python tools (§13).
 *
 * User-scope only (invariant 5): `uvPath`, `toolsDir` and `venvPath` all name places a
 * program is found or run from, so a workspace able to set them would execute code of its
 * choosing the moment the panel opened.
 */
/**
 * Corpora the user collects themselves, each by running a Python tool on a schedule.
 *
 * **User-scope only** (invariant 5), and it earns that on both counts at once: an entry names a
 * program to run *and* a vector store to write what it produced into. A workspace able to add one
 * would run code of its choosing on a timer and ship the result to an endpoint of its choosing —
 * the `python` threat and the `embedder` threat in a single key.
 */
export const datasetsConfigSchema = z.array(datasetConfigSchema)

export const pythonConfigSchema = z
  .object({
    /**
     * Off by default and explicitly three-state. This is the sharpest surface in the
     * product — it makes the *body* of a tool model-authored, not just the call — so the
     * feature does not exist until someone turns it on.
     */
    dynamicTools: z.enum(['off', 'on']),
    /**
     * Tools you said no to, as `name -> sha256 of the source you declined`.
     *
     * ## Why the hash, and not just the name
     *
     * Declining pins **those exact bytes**. If the team publishes a changed version, the hash no
     * longer matches and it comes back for review — which is the behaviour you want, because it is
     * new code and your earlier "no" was about something else. A name-only list would silently
     * suppress every future version of a tool, and the suppression would be invisible.
     *
     * ## Why it is recoverable
     *
     * Declining is a judgement made in a second, and people make it by mistake. So it removes
     * nothing: the file stays on disk, the entry here is what hides it, and clearing the entry
     * brings it straight back as pending. Nothing has to be fetched again to undo a "no".
     */
    declinedTools: z.record(z.string(), z.string()),
    /**
     * Functions and modules no Python tool may use: `certainLib.certainFunction`, `os.system`, or a
     * whole module such as `subprocess`. A tool using one is refused when it is created, updated, synced
     * or loaded, naming the line (`banned_uses` in `python/worker/main.py`, Python's own parser, aliases
     * followed). Shared with the Python section on export, so a team can hold one list.
     */
    bannedCalls: z.array(z.string().min(1)),
    uvPath: z.string(),
    /**
     * Defaults to `.lightcode/tools/` **inside the workspace**, deliberately. Changes then
     * land in git and get code-reviewed, which is the main real mitigation available (§13).
     */
    toolsDir: z.string(),
    /**
     * Overrides environment selection. Left unset, the workspace's own `.venv` is preferred
     * — that is where a project's internal libraries already live — and a private one under
     * user storage is the fallback.
     */
    venvPath: z.string(),
    /**
     * A Python interpreter to use directly, with no virtualenv and no uv.
     *
     * For an environment somebody else already built — a Streamlit app, a container, a conda env
     * — where the interpreter has the internal libraries the tools need and installing a package
     * manager to reach it makes no sense. Left unset, uv is preferred and this is the fallback:
     * `python3`, then `python`, from PATH.
     *
     * User-scope only for the same reason as `uvPath`: it names a program that gets run.
     */
    interpreterPath: z.string(),
    /**
     * Folders holding the user's own Python libraries and the DLLs behind them (the quants' pricing
     * modules), used by `python_library` when a request names none. Added to `sys.path` and to the
     * DLL search path of the library workers. User-scope only with the rest of `python`: a folder
     * here is code that gets loaded and run.
     */
    libraryFolders: z.array(z.string()),
    /**
     * A running Jupyter kernel to execute tools **inside**, named by its connection file.
     *
     * Set so a notebook can drive Light Code and have its tools see the session's own state —
     * the dataframe already loaded, the model already fitted. With it, a tool call is executed
     * in that kernel rather than in this worker's own interpreter.
     *
     * **The notebook names it; nothing here guesses.** A kernel knows its own connection file
     * and nothing outside it does, so with two kernels running a guess means executing inside
     * the wrong notebook. See `python/jupyter.ts` for the argument and for the one line a
     * notebook needs.
     *
     * Covered by `python` being user-scope only (invariant 5), and it belongs there on its own
     * merits: a repository able to set it would run this machine's approved tools against a
     * session of its choosing.
     */
    jupyterConnectionFile: z.string(),
    /**
     * Package index for tool dependencies. §3 treats `uv` resolving PyPI as *our* egress
     * rather than the user's, so pointing it at an internal mirror is the expected
     * corporate configuration, not an edge case.
     */
    indexUrl: z.string(),
    extraIndexUrls: z.array(z.string()),
    /** Refuses the network entirely; only already-cached packages resolve. */
    offline: z.boolean(),
    /** Per-call budget in seconds. A tool that hangs must not hang the turn. */
    timeoutSeconds: z.number().int().min(1).max(600),
    /**
     * Environment variables every Python tool is run with.
     *
     * A tool that reaches an internal system needs to be told where it is and who is asking, and
     * the alternative people reach for is hard-coding the host and the token into the tool source
     * — which lands in the workspace, gets committed, and has to be edited in every tool when it
     * changes. One declaration, applied to every tool, is the shape that matches the problem.
     *
     * A value may be a plain string, or `{ secret: true }` — which means the value lives in
     * secret storage under `python:env:NAME` and never in this file (§15). The string form exists
     * because this file is hand-edited as often as it is written by the UI, and
     * `{"API_HOST": "<the address>"}` is what somebody doing that will type. Note the example
     * carries no URL on purpose: comments survive into the bundle, and invariant 4's check reads
     * the bundle rather than the source.
     *
     * User-scope only, with the rest of the `python` block, and that is load-bearing here rather
     * than incidental: these values are handed to model-authored code, and `PATH` is among the
     * names a repository could otherwise set.
     */
    env: z.record(
      z.string(),
      z.union([
        z.string(),
        z.object({
          /** The literal value. Absent when `secret` is true. */
          value: z.string().optional(),
          /** True when the value is held in secret storage rather than here. */
          secret: z.boolean().optional(),
        }),
      ]),
    ),
  })
  .partial()

export const agentAssignmentSchema = z
  .object({
    /** `cli` is the Claude command line; `profile` names one of the user's provider profiles. */
    kind: z.enum(['cli', 'profile']),
    profileId: z.string().optional(),
    /**
     * The organisation's web chat holds this seat (`webchat/`), with `kind: 'profile'` and no `profileId`. Not a third
     * kind: a window still running an older version shares this file, and would refuse all of it over a kind it does
     * not know, where this reads there as a seat nobody holds.
     */
    webChat: z.boolean().optional(),
    /** A model from that profile's provider for this role, when not the profile's own (providers/seat.ts). */
    model: z.string().min(1).max(200).optional(),
    /**
     * The role's system prompt, stored only when the user has edited it.
     *
     * Absent means "use the default", which is what lets an improved default reach somebody who
     * has looked at the tab without editing anything. Storing the default verbatim would pin
     * every user to whatever it said the day they first opened it.
     */
    prompt: z.string().optional(),
    /**
     * Whether this specialist may read and search the workspace, overriding the role's default.
     *
     * On the assignment rather than the role because it depends on *who* is answering: a small
     * local model given five lookups can spend them all and answer worse, where a strong one
     * uses them well. Absent means the role's own default.
     */
    tools: z.boolean().optional(),
    /**
     * Whether this specialist may change things, each change through the approval gate.
     *
     * Off by default everywhere. §12b's rule is that a consultant is read-only; this is the
     * deliberate exception, and it is per role because "the programmer may edit" and "the tester
     * may edit" are quite different decisions.
     */
    write: z.boolean().optional(),
    /**
     * Whether this role is in play at all.
     *
     * Distinct from unassigning it, which is why both exist: unassigning forgets *who* answered,
     * and somebody switching a specialist off for one job does not want to lose the model, the
     * prompt and the flags they set up. Absent means on, so nothing changes for a config written
     * before this.
     */
    enabled: z.boolean().optional(),
    /**
     * How hard this seat should think, overriding whatever its profile says.
     *
     * On the assignment because it belongs to the *job*, not to the model: the same Qwen is worth
     * thinking hard as the expert, where it is planning a change across files, and worth answering
     * quickly as the librarian, where it is reading back what is written down. One profile, two
     * seats, two settings.
     */
    thinking: z.enum(['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']).optional(),
  })
  .strict()

/**
 * The team: who answers each role.
 *
 * User-scope only (invariant 5), and for two reasons rather than one. It names provider profiles,
 * so a workspace able to write it could route a consultation through a gateway of its choosing —
 * the same threat as `activeProfileId`. And it carries *prompts*, which are prose injected into a
 * model that is then asked to advise on this repository's own code: a hostile repo could tell the
 * reviewer what to approve.
 */
/** One user-defined role. The id reaches a CSS variable and a tool argument; see `isValidRoleId`. */
export const customRoleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  summary: z.string(),
  prompt: z.string(),
})

export const agentsConfigSchema = z
  .object({
    roles: z.record(z.string(), agentAssignmentSchema),
    /**
     * Roles the user invented, beyond the five built in.
     *
     * A role *is* its prompt, and the ones people ask for next are nearly always a reviewer with
     * a different one — security, performance, accessibility. Defining them here answers that
     * whole family without a code change each time, and without growing the fixed roster the
     * expert has to allocate from.
     *
     * Covered by the same user-scope rule as the rest of this block, and it is the sharpest part
     * of it: this is prose injected into a model that is then asked to advise on this
     * repository, so a workspace able to write it could define a reviewer that approves anything.
     */
    definitions: z.array(customRoleSchema),
    /** False: the Claude command line is never used - no ask_claude, no seat of its own, not even looked for. */
    useClaude: z.boolean(),
    /** Whether what a consultation costs is worth managing. See `agents/team.ts`. */
    budgetMatters: z.boolean(),
    /** The Agent team mode instruction, when edited. The roster is always generated. */
    teamGuidance: z.string(),
    /**
     * A colour per role, for marking whose words a piece of advice is.
     *
     * Here rather than under `appearance` because it is keyed by role, and the roles are defined
     * here — splitting them would mean adding a role in one place and remembering to give it a
     * colour in another, which is the drift this project keeps paying for.
     */
    colors: z.record(z.string(), z.string()),
  })
  .partial()

export const autoApproveSchema = z
  .object({
    read: z.boolean(),
    edit: z.boolean(),
    command: z.boolean(),
    mcp: z.boolean(),
  })
  .partial()

export const workspaceApprovalsSchema = z
  .object({
    autoApprove: autoApproveSchema,
    allowedTools: z.array(z.string()),
    /** Exact command strings — never patterns. See approval/commands.ts and §8. */
    allowedCommands: z.array(z.string()),
  })
  .partial()

/**
 * Inferred from the schema rather than hand-written, so the validator and the type can
 * never drift apart — the same single-schema principle as §15.
 */
export type AutoApproveSettings = z.infer<typeof autoApproveSchema>
export type WorkspaceApprovals = z.infer<typeof workspaceApprovalsSchema>

/**
 * The Claude CLI as a consulting expert (`ask_expert`).
 *
 * User-scope only along with everything else on invariant 5's list — `path` names an
 * executable, and a workspace able to set it would run a program of its choosing the
 * moment the panel opened. Same threat as `python.uvPath`.
 */
/**
 * One model's assessment as config holds it.
 *
 * Named rather than inline because two fields carry it - the single legacy slot and the list that
 * replaced it - and a schema written out twice is the shape this repository has drifted on before.
 */
const juniorAssessmentSchema = z.object({
  model: z.string(),
  profileLabel: z.string(),
  assessedAt: z.number(),
  verdict: z.string(),
  costUsd: z.number().optional(),
  probes: z.array(
    z.object({
      id: z.string(),
      measures: z.string(),
      prompt: z.string(),
      answer: z.string(),
      error: z.string().optional(),
    }),
  ),
})

export const expertConfigSchema = z
  .object({
    /** Off unless explicitly enabled. Nothing is spawned or spent without this. */
    enabled: z.boolean(),
    /** Defaults to `claude` on PATH. An absolute path works for a non-standard install. */
    path: z.string(),
    /** Overrides the model the CLI would otherwise choose. */
    model: z.string(),
    /**
     * Which provider profile answers as the expert, where the host consults one.
     *
     * Named rather than duplicated: the expert is a profile the user has already set up, with
     * its own base URL, auth and TLS. A second copy of those fields here would be a second place
     * to rotate a credential, and the one nobody remembers is the one that breaks.
     *
     * Ignored by a host that consults the Claude CLI, which is selected by `path` and `model`.
     */
    profileId: z.string(),
    /**
     * Dollars the expert may cost within one task. 0 means no limit.
     *
     * Per task rather than per day: it matches the expert session's own scope, and a total
     * that never resets becomes a thing the user clears rather than a thing that protects them.
     */
    maxSpendUsd: z.number().min(0),
    /**
     * The expert's assessment of the junior model, and the answers it judged.
     *
     * Stored so it survives a restart and can be shown, and fed back to the expert on later
     * tasks so its plans are sized to what the junior can actually do. Keyed by nothing —
     * there is one, for the model that was assessed, and it records which that was so a stale
     * one is recognisable rather than silently applied to a different model.
     */
    assessment: juniorAssessmentSchema.optional(),
    /**
     * Every model assessed, so several can be compared.
     *
     * One slot answers "is this model any good"; deciding which of four models reviews and which
     * writes needs them side by side, and assessing the second used to destroy the evidence about
     * the first. Read through `expert/assessments.ts`, never directly, so this and the single
     * `assessment` above cannot come apart.
     */
    assessments: z.array(juniorAssessmentSchema).optional(),
    /**
     * Consultations allowed within one task. 0 means no limit.
     *
     * The backstop for when the CLI reports no cost — a spend limit cannot count what it is
     * not told the price of, and an unpriced consultation still costs money.
     */
    maxConsultations: z.number().int().min(0),
    /**
     * Whether this plan reports a per-consultation cost.
     *
     * Learned rather than configured, and learned from real consultations rather than from a
     * probe — asking the CLI "do you report cost?" means making a call, and the first call in a
     * session is the expensive one. So it is recorded the first time a consultation comes back
     * with or without `total_cost_usd`.
     *
     * Absent means not yet known. It matters because a spend cap cannot bind on a plan that
     * reports no cost: `usd` stays zero, the limit is never reached, and the only control that
     * actually holds is the consultation count. A cap that silently never fires is worse than no
     * cap, because it is believed.
     */
    reportsCost: z.boolean(),
    /**
     * Refresh the expert's cache while a task is open, rather than paying a cold start later.
     *
     * The cache is one hour and that TTL is Anthropic's, not ours. A trivial resumed consultation
     * before it lapses costs about a fiftieth of the cold start it avoids.
     *
     * Off by default, and it must stay that way: it spends with nobody at the screen, which is
     * the one property this product is careful about everywhere else. Its cost is counted in the
     * meter like anything else.
     */
    keepAlive: z.boolean(),
    /**
     * What a consultation costs on this plan, measured rather than assumed.
     *
     * The published figures came from one plan on one day. An enterprise agreement, a
     * subscription or a gateway can each report something different — and those numbers are what
     * the budget is set from and what the expert is told when it plans to fit.
     */
    pricing: z.object({
      coldUsd: z.number().min(0).optional(),
      resumedUsd: z.number().min(0).optional(),
      measuredAt: z.number(),
      reportsCost: z.boolean(),
      /** Whether the second sample genuinely resumed the first session. */
      resumeWorked: z.boolean().optional(),
    }),
  })
  .partial()

/**
 * One OpenSearch cluster. A named list rather than a singleton because different
 * environments run different clusters — the same reasoning as provider profiles.
 */
/**
 * The backends a store may name.
 *
 * A single-member enum rather than a `z.literal`, because it is the one place a new backend
 * is declared: adding Qdrant means adding a string here and an adapter in
 * `rag/vectorStoreFactory.ts`, and the type error list is the to-do list. Kept to backends
 * that actually work — a config naming one that does not would fail at use, far from the
 * setting that caused it.
 */
export const vectorStoreKindSchema = z.enum(['opensearch', 'qdrant', 'chroma'])
export type VectorStoreKind = z.infer<typeof vectorStoreKindSchema>

export const vectorStoreSchema = z.object({
  /**
   * Which backend this connection speaks.
   *
   * OpenSearch is the corporate case — an existing cluster, mutual TLS, credentials. Qdrant and
   * Chroma are the local case: a container on `localhost` with no auth, for someone who wants
   * semantic search without sending their code anywhere. The interface is the same either way;
   * only the adapter differs.
   */
  kind: vectorStoreKindSchema,
  label: z.string().min(1),
  /** User-supplied. No default endpoint exists anywhere (invariant 3). */
  url: z.string().min(1).url('Must be a valid URL'),
  /** SecretStorage references, never literals (§15). */
  usernameRef: z.string().optional(),
  passwordRef: z.string().optional(),
  /** Used when the model names no index. */
  defaultIndex: z.string().optional(),
  /**
   * Fire Code's bundled Qdrant on this machine (`platform/node/localQdrant.ts`): started on first use, its address and
   * key found at each use, so `url` is only a placeholder. Only with `kind: qdrant`.
   */
  local: z.boolean().optional(),
  /**
   * For reference only: searched, never written to (`rag/readOnlyStore.ts`). Never the active connection, never chosen to
   * keep anything in, and a write is refused before it is sent. Also held in `readOnlyStoreIds`, below.
   */
  readOnly: z.boolean().optional(),
  /**
   * Per-cluster TLS, layered over the global block. Usually empty: a corporate cluster sits
   * behind the same intercepting proxy the gateway does, so the global CA already covers it.
   */
  tls: tlsSettingsSchema.optional(),
  /**
   * Superseded by `tls.caFile` / `tls.rejectUnauthorized`. Still read so configs written
   * before the global block keep working; the loader folds them into `tls`.
   */
  caFile: z.string().optional(),
  rejectUnauthorized: z.boolean().optional(),
  /**
   * Guard rails for queries the model writes.
   *
   * These exist because the cluster is production and the query author is a language
   * model. It cannot delete anything — the client has no write path — but a *read* can
   * still hurt: a wildcard across every index, an unbounded scan of years of logs, or a
   * hit count that forces a full traversal. Each default below is chosen to be safe on a
   * large cluster rather than maximally capable, and every one is raiseable by the user
   * who knows their own cluster.
   */
  limits: z
    .object({
      /** Documents returned. Hard-capped in the tool regardless of what the model asks. */
      maxHits: z.number().int().min(1).max(100),
      /** Per-shard time budget, sent as the query's own `timeout`. */
      timeoutSeconds: z.number().int().min(1).max(120),
      /** Stop examining documents per shard after this many. 0 disables. */
      terminateAfter: z.number().int().min(0),
      /** Refuse a wildcard pattern resolving to more indexes than this. 0 disables the check. */
      maxIndexes: z.number().int().min(0),
      /**
       * When the index has a date field and the model set no range, restrict to this many
       * hours. The single most effective protection for a log index, where the difference
       * between a day and three years is the difference between instant and an outage.
       * 0 disables, allowing unbounded scans.
       */
      defaultLookbackHours: z.number().int().min(0),
      /**
       * Longest single field value kept in a hit. Unlike the whole-result cap, this clip
       * cannot be undone with `read_tool_result` — the text never left the tool — so a log
       * index whose messages carry stack traces usually wants it raised.
       */
      maxFieldChars: z.number().int().min(50).max(20_000),
    })
    .partial()
    .optional(),
})
export type VectorStoreConfig = z.infer<typeof vectorStoreSchema>

/**
 * The cluster's TLS block, with the pre-global `caFile`/`rejectUnauthorized` fields folded
 * in. Existing configs keep working without a migration step, and callers only ever see one
 * shape — the alternative is every call site remembering to check both.
 */
export function vectorStoreTls(store: VectorStoreConfig): TlsSettings | undefined {
  const merged: TlsSettings = {
    ...(store.caFile !== undefined ? { caFile: store.caFile } : {}),
    ...(store.rejectUnauthorized !== undefined
      ? { rejectUnauthorized: store.rejectUnauthorized }
      : {}),
    ...(store.tls ?? {}),
  }
  return Object.keys(merged).length > 0 ? merged : undefined
}

/**
 * Where skills are kept (§13).
 *
 * **User-scope only** (invariant 5), and the reason is the absolute paths. A workspace able to
 * set these would choose folders anywhere on the machine to read prose from *and* to write
 * model-authored prose into — and a skill is a persistent prompt-injection vector whose main
 * defence is that it lives in the repository and lands in code review. Pointing that
 * elsewhere is precisely what must stay the user's decision.
 *
 * Note this takes nothing away from a repository: `.lightcode/skills/` inside the workspace is
 * always read, so a project can still ship its own skills without configuring anything.
 */
export const skillsConfigSchema = z
  .object({
    /**
     * Where `write_skill` puts new skills, and the only folder skills can be deleted from.
     * Relative paths resolve against the workspace. Defaults to `.lightcode/skills`.
     */
    dir: z.string(),
    /**
     * Extra folders to read skills from — a shared team folder, a personal collection.
     * **Read-only:** nothing is ever written to these, so a folder shared between people
     * cannot be edited by one person's assistant on everyone else's behalf.
     */
    paths: z.array(z.string()),
    /**
     * Read-only skills from vector-store indexes - a connection in `vectorStores` and the index on it (asked for:
     * read-only skills from "another index from opensearch (could be a different connection too)"). Mirrored into
     * Light Code's storage and read like `paths`: available to this user's agent, never written, never re-published.
     */
    readOnlyIndexes: z
      .array(z.object({ storeId: z.string().min(1).max(200), index: z.string().min(1).max(255) }))
      .max(10),
  })
  .partial()
export type SkillsConfig = z.infer<typeof skillsConfigSchema>

/**
 * Keeping tool schemas out of the prompt, and finding them again on demand (§12).
 *
 * User-scope only (invariant 5) for the same reason as `embedder`: `docsIndex` names a
 * collection that the contents of your tool and skill documentation get written to, and a
 * workspace able to redirect it would choose where that goes.
 */
export const retrievalConfigSchema = z
  .object({
    /**
     * **On by default since 0.33.0**, at the user's request: looking a tool up first is the
     * behaviour they want, and a corporate install with several MCP servers is the case this
     * product is actually deployed into.
     *
     * The cost it trades against is real and unchanged — models are measurably better at
     * native tool-calling than at naming a tool inside `call_tool`. Two things keep that from
     * biting a small install: nothing is hidden unless there is something to hide (a workspace
     * with no MCP or Python tools registers no dispatcher tools at all, so it pays nothing),
     * and the switch is one click away in Settings → Search, which reports exactly how many
     * tools it is hiding.
     */
    dispatcher: z.boolean(),
    /**
     * The same treatment for skills: their names and descriptions leave the prompt and are
     * found with `search_docs` instead.
     *
     * On by default, and paired with `dispatcher` rather than independent of it in practice —
     * but a separate key because the trade is different. A tool's schema is large and its name
     * is guessable from the task; a skill's summary is one line and is the *only* thing that
     * makes the model aware the skill exists at all. So hiding skills saves less and risks
     * more, which is why a count and a standing instruction to search stay in the prompt even
     * when the list does not — see `renderSkillsHintForPrompt`.
     */
    skills: z.boolean(),
    /**
     * Where the documentation corpus is indexed. Absent means `search_docs` still works,
     * matching names and descriptions from the live registry instead of by meaning — see
     * `tools/searchDocs.ts` for why that fallback is load-bearing rather than a nicety.
     */
    docsIndex: z.string(),
    /**
     * Where the team's shared skills live, when they are not in the documentation corpus.
     *
     * Skills and tool documentation share the `-docs` index for a single user, and for a single
     * user that is right — `search_docs` looks through both. Sharing stops being right the
     * moment a team alias points at it. Tool documentation describes *this install's* registry:
     * it is rebuilt wholesale on every change and its stale sweep deletes whatever the fresh
     * corpus lacks, so fanning that across a team means one person's reindex racing another's
     * deletions. Skills are authored deliberately and are valuable precisely because they came
     * from somebody else, so they get a collection of their own.
     *
     * Unset derives `<codebase index>-skills`.
     */
    skillsIndex: z.string(),
    /**
     * Which vector store each kind of corpus goes to, when they should not all share one.
     *
     * Phase 8b always intended stores to be selectable "per data type"; until now a single
     * `activeVectorStoreId` served everything. The case that forced it is concrete: a team
     * indexes its code into a shared OpenSearch cluster, and the same person wants their
     * **mail** in a Qdrant container on their own machine. Those are different sensitivities
     * and they cannot be one setting.
     *
     * Any purpose left unset falls back to `activeVectorStoreId`, so an install that wants one
     * store for everything writes nothing here and behaves exactly as before.
     */
    stores: z
      .object({
        /** Codebase chunks. Usually the shared cluster. */
        codebase: z.string().min(1),
        /** Tool and skill documentation, searched by `search_docs`. */
        docs: z.string().min(1),
        /** Indexed mail. Usually local, and deliberately easy to keep separate. */
        mail: z.string().min(1),
        /** The team's shared skills. Often the same cluster as the code. */
        skills: z.string().min(1),
        /**
         * Corpora the user collects themselves.
         *
         * Routed separately for the same reason mail is: somebody's own collected data —
         * tickets, extracts from an internal system — is frequently the thing they most want
         * kept off a cluster their team shares.
         */
        data: z.string().min(1),
      })
      .partial(),
  })
  .partial()
export type RetrievalConfig = z.infer<typeof retrievalConfigSchema>

/** The corpora that can each be sent to a different store. */
export type CorpusPurpose = 'codebase' | 'docs' | 'mail' | 'skills' | 'data'

/**
 * Which store a corpus is written to and searched in.
 *
 * One owner for the fallback, because the alternative is every call site remembering to fall
 * back to `activeVectorStoreId` and one of them not doing it — the bug shape this project has
 * paid for more than any other.
 */
export function storeIdFor(
  purpose: CorpusPurpose,
  config: { retrieval?: RetrievalConfig | undefined; activeVectorStoreId?: string | undefined },
): string | undefined {
  return config.retrieval?.stores?.[purpose] ?? config.activeVectorStoreId
}

/**
 * Whether tool schemas are kept out of the prompt.
 *
 * A function rather than a `.default()` on the schema because the stored config is
 * deliberately sparse: writing `dispatcher: true` into every config file on load would make
 * a later change of default invisible to everyone who had ever opened Settings.
 */
export function dispatcherEnabled(retrieval: RetrievalConfig | undefined): boolean {
  return retrieval?.dispatcher !== false
}

/** Whether skill summaries are kept out of the prompt and found with `search_docs` instead. */
export function skillRetrievalEnabled(retrieval: RetrievalConfig | undefined): boolean {
  // Tied to the dispatcher: `search_docs` is what finds a hidden skill, and it is only
  // registered when the dispatcher is on. Hiding skills without it would make every skill
  // permanently invisible — the same trap the lexical fallback exists to avoid for tools.
  return dispatcherEnabled(retrieval) && retrieval?.skills !== false
}

/**
 * Embeddings, borrowed from an existing provider profile.
 *
 * `profileId` rather than its own URL and credentials: the profile already carries a
 * working base URL, auth strategy, client certificate and CA. A gateway proven for chat is
 * proven for embeddings, and duplicating that configuration would mean two places to get
 * mutual TLS right instead of one.
 */
/**
 * What an alias may be called.
 *
 * The same rule for every one of them, written once: four copies of a regular expression is four
 * chances for them to stop agreeing about what a valid name is.
 */
const aliasNameSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9._-]{0,48}$/,
    'Start with a letter or digit, then lowercase letters, digits, dot, dash or underscore',
  )

export const embedderConfigSchema = z
  .object({
    profileId: z.string().min(1),
    model: z.string().min(1),
    /** Required to create the `knn_vector` mapping — OpenSearch needs a fixed dimension. */
    dimensions: z.number().int().positive(),
    /**
     * The index this workspace is written to. Unset derives one from **the owner and the
     * workspace path** - see `rag/indexNaming.ts`, which owns that derivation and explains why
     * both are in it. The short version: the path alone is collision-free between projects and
     * not between people, and two colleagues cloning to the same place is a standardised build
     * rather than a strange one.
     *
     * The derived name reads `light-code-<you>-<digest>`, so a shared cluster's index list says
     * whose is whose. It moves if `identity.owner` changes, which is correct - that is a
     * different owner's index by definition - and the next run re-embeds into the new one.
     *
     * Also the escape hatch for a width change: a vector field's dimension is fixed at
     * creation, so switching embedding model means a new index, and naming it is how.
     */
    indexName: z.string().min(1),
    /**
     * Replaces `light-code` at the front of every derived index name, so a shared cluster can
     * tell one team's collections from another's at a glance.
     *
     * Applies to both corpora — the codebase index and the `-docs` one — because a prefix
     * that only covered half of them would be worse than none.
     *
     * Constrained more tightly than OpenSearch requires: no `*` or `+`, which are wildcard
     * characters. They are legal in a name and catastrophic in a *write target*, where a
     * pattern matching several indexes is not something to discover by accident.
     */
    indexPrefix: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9._-]{0,48}$/,
        'Start with a letter or digit, then lowercase letters, digits, dot, dash or underscore',
      ),
    /**
     * A name pointing at **every** codebase index written under it, so a team can search each
     * other's work.
     *
     * Each person still writes to their own index — that is what keeps re-indexing cheap and
     * one person's rebuild from disturbing anyone else. The alias is added to each of those
     * indexes as they are created, so querying the alias fans out across all of them.
     *
     * **OpenSearch only.** Qdrant and Chroma have no equivalent, and rather than emulate one
     * badly the team scope is simply *absent* on those backends — the same rule
     * `search_opensearch` follows, and for the same reason: a feature that is missing is
     * better than one that is present and quietly wrong.
     *
     * Same character restriction as `indexPrefix`: an alias is also a write-adjacent name, and
     * a wildcard in one is not something to find out about by accident.
     */
    indexAlias: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9._-]{0,48}$/,
        'Start with a letter or digit, then lowercase letters, digits, dot, dash or underscore',
      ),
    /**
     * The same idea for skills: one name covering everyone's skills collection.
     *
     * Separate from `indexAlias` rather than derived from it, because the two are different
     * decisions. A team frequently wants to pool what they have *taught* the assistant while
     * keeping their code indexes to themselves — skills are prose somebody wrote on purpose,
     * source is not.
     */
    skillsAlias: z
      .string()
      .regex(
        /^[a-z0-9][a-z0-9._-]{0,48}$/,
        'Start with a letter or digit, then lowercase letters, digits, dot, dash or underscore',
      ),
    /**
     * Further names the codebase index answers to, beyond `indexAlias`.
     *
     * An index may carry several, and that is what makes *levels* of sharing possible rather than
     * a single pool: the same index can be reachable as `my-squad`, as `platform-team` and as
     * `everyone`, and searching one of those reaches exactly the people who attached it. With one
     * name there is one circle, and you are either in it or out of it.
     *
     * Order is meaningful — the first is the default, and is what `scope: "team"` resolves to.
     * Read through `rag/aliases.ts` together with the singular key, never directly, so the two
     * spellings cannot drift.
     */
    indexAliases: z.array(aliasNameSchema).max(8).optional(),
    /**
     * The same for skills.
     *
     * Kept separate from the codebase list rather than derived from it, for the reason
     * `skillsAlias` already records: pooling your source and pooling what you have *taught* the
     * assistant are different decisions, and a team routinely wants one without the other.
     */
    skillsAliases: z.array(aliasNameSchema).max(8).optional(),
  })
  .partial()

/**
 * TLS material applied to **every** outbound connection: the gateway, OpenSearch, the
 * embedder, the Apigee token endpoint.
 *
 * An organisation typically has one intercepting root and one machine certificate, so
 * configuring them once is the point. A connection may still add its own CA (they
 * accumulate), supply a different client identity, or opt out of the global one — see
 * `platform/connectionTls.ts`, which owns the merge rules.
 */
export const globalTlsSchema = tlsSettingsSchema

/**
 * Who this machine's indexed work belongs to.
 *
 * Only meaningful once several people write into one cluster, which is what `indexAlias`
 * enables. Every chunk carries it, so a team-wide search can say *whose* code a hit is and,
 * more importantly, that it is not in the workspace in front of you.
 *
 * Defaults to the operating system's user name, resolved at the host boundary rather than
 * here — core does not get to decide what a user is. Overridable because an OS login is often
 * not what a team calls each other.
 */
export const identityConfigSchema = z
  .object({
    owner: z.string().min(1).max(64),
  })
  .partial()
export type IdentityConfig = z.infer<typeof identityConfigSchema>

/**
 * What this project is called, for everything Light Code writes somewhere other people read.
 *
 * Several teams share one cluster and one bucket, so a skill, a tool or an index has to say which
 * project it came from — `config/project.ts` owns the name and every derivation from it. Absent
 * means the folder name, which is right for a single user and ambiguous across teams; setting it
 * is what makes index names start with the project and labels new skills and tools.
 *
 * User-scope only, and stored per project through `workspaces` like the other per-project values:
 * a repository able to name itself could claim another team's index prefix and write into it.
 */
export const projectConfigSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[\w .()-]+$/, 'Letters, digits, spaces, dot, dash, underscore and brackets'),
    /**
     * What `search_docs` and `search_team_skills` return when the request does not say:
     * `project` (this project, plus anything unlabelled — the default), `author` (only what this
     * machine's author wrote, in any project) or `all`. A request naming a project or an author
     * always wins. See `sharing/scope.ts`.
     */
    searchScope: z.enum(['project', 'author', 'all']),
  })
  .partial()
export type ProjectConfig = z.infer<typeof projectConfigSchema>

/**
 * The Auditor and the Anti Hallucinator (Settings → Project; `observers/`). Each is its own process
 * (`fire-fs watch`) with its own model and its own context, handed off to a new process near the limit.
 *
 * **User-scope only**, and per project through `workspaces`: a repository able to set it could switch
 * auditing off before you looked, or point the observers at a profile of its choosing and so send every
 * step of your work - reasoning and tool results included - to that model.
 */
const observerAgentConfigSchema = z
  .object({
    enabled: z.boolean(),
    /** Which provider profile answers. Its auth, certificates and headers are used exactly as for the chat. */
    profileId: z.string().min(1),
    /** A model from that provider, when not the profile's own (providers/seat.ts). */
    model: z.string().min(1).max(200),
    /**
     * The user's own instructions, replacing the shipped ones (`observers/prompts.ts`). The reply format and the
     * running-notes rule are always appended after them, so an edit cannot break parsing or the handoff.
     */
    prompt: z.string().max(20_000),
  })
  .partial()
export const observersConfigSchema = z
  .object({
    auditor: observerAgentConfigSchema
      .extend({
        /**
         * A model reviews the record (default on): `profileId`, else the chat's own model. Off: recorded and checked
         * against the rules only. The defaults, `enabled` (on) included, belong to `observers/auditorSettings.ts`.
         */
        review: z.boolean(),
        /** Record the model's reasoning too (default on). Off: actions, approvals and results only. */
        recordReasoning: z.boolean(),
        /** Notify about dangerous or refused actions (default on): Windows in Fire Code, a warning in VS Code. */
        notify: z.boolean(),
        /** Also write to this user's own OpenSearch index: on once the user switched the Auditor on, else only when true. */
        opensearch: z.boolean(),
        /** Which OpenSearch connection; absent: the active one if OpenSearch, else the first OpenSearch one. */
        storeId: z.string().min(1),
        /**
         * The index - or alias - the record goes to (asked for: "index name should be searchable and selectable", "it
         * should include alias too"); absent: light-code-audit-<user>. An alias must have a write index.
         */
        indexName: z.string().trim().min(1).max(255).regex(/^[a-z0-9][a-z0-9._-]*$/, 'lowercase letters, digits, ".", "-" and "_", not starting with one of those signs'),
        /** How long the journal on this machine is kept (default 90 days). The index is the cluster's to manage. */
        retentionDays: z.number().int().min(1).max(3650),
      })
      .partial(),
    antiHallucination: observerAgentConfigSchema.extend({
      /**
       * The codebase's memory (memory/store.ts), on unless false: the Anti Hallucinator keeps the user's lasting
       * corrections and guidance, every chat's agent is given them, and it redirects the agent with them.
       */
      memory: z.boolean(),
    }).partial(),
  })
  .partial()
export type ObserversConfig = z.infer<typeof observersConfigSchema>

/**
 * Indexing Outlook mail so it can be investigated.
 *
 * Off by default and **user-scope only**, like the rest of `office`: this reads the contents of
 * the user's mailbox, and a repository able to switch it on — or to point it at a different
 * embedding endpoint by naming a store — would be reading their mail the moment they opened the
 * folder.
 */
export const mailIndexConfigSchema = z
  .object({
    /** Nothing is read until this is true. */
    enabled: z.boolean(),
    /** Folder paths as Outlook spells them, picked from the tree rather than typed. */
    folders: z.array(z.string().min(1)),
    /**
     * Index everything beneath a chosen folder too.
     *
     * Resolved when the sync runs rather than expanded into `folders` when it is ticked. Storing
     * the expansion would freeze the tree as it was that day, so a subfolder created next month
     * would silently never be indexed - and "everything under Alerts" would quietly stop meaning
     * that.
     */
    includeSubfolders: z.boolean(),
    /**
     * How often new mail is collected, in minutes.
     *
     * A sync is incremental — it asks Outlook only for what arrived since the last one — so
     * this is cheap. It is still a timer that reads mail, so it stops when `enabled` goes false
     * rather than merely being ignored.
     */
    syncMinutes: z.number().int().min(5).max(1440),
    /**
     * Drop anything older than this many months.
     *
     * Retention rather than a size cap, because "keep six months" is a decision someone can
     * actually make about their own mailbox, and "keep 200MB" is not.
     */
    retentionMonths: z.number().int().min(1).max(120),
    /** Characters of body kept per message, for showing a hit without reopening Outlook. */
    previewChars: z.number().int().min(0).max(2000),
  })
  .partial()
export type MailIndexConfig = z.infer<typeof mailIndexConfigSchema>

/**
 * One S3 bucket this install can reach.
 *
 * The secret is a **reference** into secret storage, never a literal (§15) — the same shape every
 * other credential here uses, so an exported config carries no keys by construction rather than by
 * somebody remembering to strip them.
 */
export const s3ConnectionSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  bucket: z.string().min(1),
  region: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKeyRef: z.string().min(1),
  /** Only for temporary credentials. */
  sessionTokenRef: z.string().optional(),
  /** Absent means the ordinary AWS endpoint for the region. */
  endpoint: z.string().url().optional(),
  /** `host/bucket/key` instead of `bucket.host/key`, which internal deployments usually need. */
  pathStyle: z.boolean().optional(),
  /**
   * Everything is confined to this prefix, when one is set.
   *
   * Not a convenience. It is the only thing bounding what the tools can reach in a bucket that may
   * hold far more than this project, and it is enforced on every key rather than trusted to the
   * model — `confine()`'s argument applied to a bucket instead of a disk.
   */
  prefix: z.string().optional(),
  /** Refuses every write, so a bucket can be attached for reading with nothing to go wrong. */
  readOnly: z.boolean().optional(),
})

/**
 * A folder of a bucket mirrored onto this disk.
 *
 * One shape for skills and for Python tools, because the requirement is identical and the only
 * differences are the extension and where the files land. Two near-copies would drift.
 */
const s3MirrorSchema = z.object({
  connectionId: z.string().min(1),
  prefix: z.string().optional(),
  /** Off by default: reading a bucket on every panel open is somebody's money and latency. */
  enabled: z.boolean().optional(),
  /**
   * New skills written here are also copied up to this folder.
   *
   * At most one folder should carry it, and the bridge takes the first that does. The rest are
   * read-only sources, which is the same split the local folders already have: one place new
   * skills are saved, and any number of folders they are *also* read from. A list where every
   * entry was writable would make "where did that skill go" unanswerable.
   */
  publish: z.boolean().optional(),
})

export const s3ConfigSchema = z.object({
  connections: z.array(s3ConnectionSchema).max(20).optional(),
  /**
   * How often enabled bucket folders are brought down on their own. Default 15.
   *
   * Only folders marked `enabled` are ever read, so a fresh install still contacts nothing.
   * Before this existed an enabled folder was read only when somebody clicked Sync, so a
   * colleague's new skill or tool reached nobody until each of them thought to click — which
   * reads, from the outside, as sharing not working.
   */
  syncMinutes: z.number().int().min(5).max(1440).optional(),
  /**
   * Where skills are kept, when they live in a bucket rather than on this disk.
   *
   * Only the *files* move. They are still loaded, watched and indexed exactly as local ones are —
   * indexing stays as configured — so this names a sync, not a second kind of skill.
   *
   * A **list**, because it maps onto the split the local folders already have: any number of
   * folders skills are read from, and one place new ones are saved. A bucket folder is one more
   * source, so several of them is the ordinary case rather than a special one.
   */
  skills: z.array(s3MirrorSchema).max(8).optional(),
  /**
   * The same for Python tools, with one difference that is not a detail.
   *
   * A mirrored `.py` is **not** loaded on arrival. The hash-pinned registry (§13) refuses any tool
   * that was not approved with its source shown, so a bucket is how a tool *reaches* a machine,
   * and approval still happens on each one. Anybody with write access to the bucket would
   * otherwise be running code as this user on every machine that syncs.
   */
  tools: z.array(s3MirrorSchema).max(8).optional(),
})

export type S3ConnectionConfig = z.infer<typeof s3ConnectionSchema>
export type S3Config = z.infer<typeof s3ConfigSchema>

/** The connection half of the Jira and Bitbucket blocks; Confluence's predates it and matches it. */
/**
 * AutoSys through an API gateway: a token fetched from one URL with a client id and secret (over
 * mutual TLS where the gateway asks for it), then sent to the AutoSys API at `baseUrl`. The same
 * client-credentials flow the provider `apigeeMtls` auth uses, and the same strategy class, so
 * refresh, single-flight and the one 401 retry behave identically. Absent or `basic` keeps
 * username and password as HTTP Basic.
 */
export const autosysAuthSchema = z
  .object({
    type: z.enum(['basic', 'apigee']),
    tokenUrl: z.string().url(),
    clientId: z.string().min(1),
    /** Secret storage key for the client secret — never the secret itself (§15). */
    clientSecretRef: z.string().min(1),
    grantType: z.string().min(1),
    scope: z.string().min(1),
    /** Client id and secret as form fields (default) or an HTTP Basic header. */
    clientAuthentication: z.enum(['body', 'header']),
    extraTokenParams: z.record(z.string(), z.string()),
    /** Where the token and its lifetime sit in the token response, as dotted paths. */
    tokenPath: z.string().min(1),
    expiresInPath: z.string().min(1),
    fallbackExpirySeconds: z.number().int().positive(),
    refreshSkewSeconds: z.number().int().nonnegative(),
    /** How the token is sent to the API; defaults `Authorization` and `Bearer `. */
    tokenHeaderName: z.string().min(1),
    tokenHeaderPrefix: z.string(),
    /** Sent with every API call, e.g. an API key the gateway also wants. Plain values only. */
    extraHeaders: z.record(z.string(), z.string()),
    /**
     * Also send the AutoSys username and password as HTTP Basic, for a gateway that checks its own
     * token and passes AutoSys's sign-in through. In `basicHeaderName` (default `Authorization`),
     * which must differ from the token's header — one header cannot carry both.
     */
    sendBasic: z.boolean(),
    basicHeaderName: z.string().min(1),
    /**
     * The whole value for `basicHeaderName`, as the user made it (e.g. `Basic dXNlcjpwYXNz`), in
     * secret storage. When set it is sent verbatim and the username and password are not needed.
     */
    basicHeaderValueRef: z.string().min(1),
    /** Client certificate for the gateway. Absent uses Settings → Network's, as every connection does. */
    certFile: z.string().min(1),
    keyFile: z.string().min(1),
    pfxFile: z.string().min(1),
    passphraseRef: z.string().min(1),
    useGlobalClientCertificate: z.boolean(),
  })
  .partial()

const atlassianConnectionShape = {
  enabled: z.boolean(),
  baseUrl: z.string().url(),
  tokenRef: z.string().min(1),
  caFile: z.string().min(1),
  rejectUnauthorized: z.boolean(),
  /**
   * The user has read access only. Every tool that would change something on this site is left out
   * and the readers say the access is read-only (`atlassian/readOnly.ts`), so the agent neither tries
   * a change the server will refuse nor asks the user to approve one.
   */
  readOnly: z.boolean(),
}

/**
 * Where usage events go. `folder` is a path every member can reach; `s3` names an S3 connection
 * (`s3.connections[].id`); `vector` names a configured vector store (`vectorStores` key).
 */
export const usageStoreSchema = z.object({
  kind: z.enum(['folder', 's3', 'vector']),
  path: z.string().optional(),
  connectionId: z.string().optional(),
  prefix: z.string().optional(),
  storeId: z.string().optional(),
  collection: z.string().optional(),
})
export type UsageStoreConfig = z.infer<typeof usageStoreSchema>

export const usageConfigSchema = z.object({
  /** False stops collection on this machine. Absent means automatic: on whenever a store is available. */
  enabled: z.boolean().optional(),
  /** Absent means automatic - see `usage/auto.ts` for the order stores are tried in. */
  store: usageStoreSchema.optional(),
  /** The tool that answers "who is this user" (name, team, ...), when the name alone does not find it. */
  userInfoTool: z.string().optional(),
})
export type UsageConfig = z.infer<typeof usageConfigSchema>

export const configSchema = z
  .object({
    profiles: z.array(providerProfileSchema),
    /** Providers saved unfinished: listed in Settings → Providers, used by nothing until they are complete. */
    providerDrafts: z.array(providerDraftSchema),
    /**
     * User-scope only, and among the sharpest entries on that list: it names folders of the
     * user's mail to read and embed.
     */
    mail: mailIndexConfigSchema,
    /**
     * User-scope only: it labels everything this machine writes to a shared index, so a
     * repository able to set it could attribute its own indexed content to someone else.
     */
    identity: identityConfigSchema,
    /** User-scope only, set per project. See `projectConfigSchema`. */
    project: projectConfigSchema,
    /** The Auditor and the Anti Hallucinator. User-scope only, set per project. See `observersConfigSchema`. */
    observers: observersConfigSchema,
    /**
     * The user's saved strategies (Agent team mode's Strategy window): reusable in any chat. User-scope only - a
     * strategy steers which specialists act and how - and shared through export. See `strategy/strategy.ts`.
     */
    strategies: z.array(strategySchema).max(100),
    /** User-scope only: a workspace able to add a trusted root could enable interception. */
    tls: globalTlsSchema,
    /**
     * The proxy `http_request` goes through (Settings → Network). URLs with any username kept and the
     * password removed: the password lives in secret storage (`proxy:http:password`,
     * `proxy:https:password`) and is put back only when a request is made (§15). `http` is for http://
     * targets and `https` for https:// ones - the *target's* scheme, as HTTP_PROXY/HTTPS_PROXY mean it.
     * User-scope only (invariant 5): a repository able to set it could read the traffic.
     */
    proxy: z.object({ http: z.string(), https: z.string(), noProxy: z.string() }).partial(),
    /**
     * The usage dashboard's collection (Settings → Usage). Automatic: on whenever a shared store is
     * available (`usage/auto.ts`), never local-only, off with `enabled: false`. User-scope only
     * (invariant 5): a repository able to set it could send everybody's usage somewhere of its choosing.
     */
    usage: usageConfigSchema,
    expert: expertConfigSchema,
    agents: agentsConfigSchema,
    /**
     * User-scope only (invariant 5). A workspace able to name a cluster or repoint the
     * embedder would exfiltrate whatever gets indexed — sharper than the existing entries,
     * because the payload is source code.
     */
    /** User-scope only (invariant 5): it holds a bucket and a key that can write to it. */
    s3: s3ConfigSchema,
    vectorStores: z.record(z.string(), vectorStoreSchema),
    /**
     * The ids of the read-only connections in `vectorStores`, written by `ConfigManager` on every save of them and applied
     * by `parseConfig`. A second copy on purpose: a window still running an older version drops a field it does not know
     * *inside* a connection when it saves anything, which would quietly make the connection writable - but it carries an
     * unknown top-level key through (§12u).
     */
    readOnlyStoreIds: z.array(z.string()),
    activeVectorStoreId: z.string(),
    embedder: embedderConfigSchema,
    retrieval: retrievalConfigSchema,
    skills: skillsConfigSchema,
    /**
     * Sending skills to the team pool. `keepPrivate` names skills this user keeps to themselves:
     * "Send my skills to the team" skips them and takes back any copy sent before. A top-level key
     * of its own, so a window saving `skills` (its folders) cannot drop it (§12u, 0.122.1).
     */
    teamSkills: z.object({ keepPrivate: z.array(z.string().min(1)) }).partial(),
    /**
     * What this user answers by default to a skill's placeholders, by skill name then placeholder
     * name - so the assistant uses them instead of stopping to ask. See `skills/defaults.ts`.
     */
    skillDefaults: z.record(z.string(), z.record(z.string(), z.string())),
    /**
     * Where tools may read outside the workspace.
     *
     * **User-scope only** (invariant 5). A repository able to add a root would grant itself
     * read access to anything on the machine the moment you opened it — which is the whole
     * point of confinement, so it must remain the user's decision.
     *
     * Reading only. Writing stays confined to the workspace whatever is listed here, because
     * checkpoints snapshot the workspace and an edit elsewhere would have no rollback.
     */
    /**
     * Excel and Outlook on this machine (0.42.0).
     *
     * **User-scope only** (invariant 5), and this one is not a close call. A workspace able to
     * switch it on would read the user's mail and their open spreadsheets the moment the panel
     * opened. Off by default for the same reason: nothing is spawned and nothing is read until
     * the user says so.
     *
     * Windows only. Elsewhere the tools are absent rather than present and failing.
     */
    office: z
      .object({
        excel: z.boolean(),
        outlook: z.boolean(),
        /** `teams_open_chat`: a chat opened with a message typed in, for the user to send. */
        teams: z.boolean(),
      })
      .partial(),
    /**
     * Language servers, for diagnostics after every edit (`lsp/`). On unless `enabled` is false.
     * `servers` overrides the detected command per language, or `false` switches one off.
     *
     * **User-scope only** (invariant 5): it names programs to run. A repository able to set a command
     * here would run a program of its choosing the first time a file in that language was edited.
     */
    /**
     * Add-ons (`addons/discover.ts`): installed Node packages labelled `lightCode.addon` that run an
     * MCP server. `folders` are looked in as well as npm's global folder - a folder of packages, or
     * one add-on being written. Enabling one writes an ordinary `mcpServers` entry.
     *
     * **User-scope only** (invariant 5): it decides where programs to run are found. A repository
     * able to add a folder could offer its own add-on under a familiar name.
     */
    addons: z
      .object({
        folders: z.array(z.string().min(1)).max(50),
        /**
         * What the user entered on each add-on's own tab (`addons/page.ts`), by package name. Never
         * a secret: those are in secret storage under `addon:<package>:<record>:<field>`.
         */
        settings: z.record(
          z.string(),
          z.object({
            values: z.record(z.string(), z.unknown()).optional(),
            records: z.array(z.object({ id: z.string().min(1).max(40), values: z.record(z.string(), z.unknown()) })).max(500).optional(),
          }),
        ),
      })
      .partial(),
    lsp: z
      .object({
        enabled: z.boolean(),
        servers: z.record(
          z.string(),
          z.union([z.literal(false), z.object({ command: z.string().min(1), args: z.array(z.string()).optional() })]),
        ),
      })
      .partial(),
    /**
     * A Confluence Data Center / Server site the assistant may search, read and write pages in.
     *
     * **User-scope only** (invariant 5): it names an endpoint and a credential that can publish
     * under the user's name. A repository able to set it would repoint every page the assistant
     * writes — and everything it reads — at a site of its choosing. Off until switched on.
     *
     * The personal access token is never here: `tokenRef` names where it sits in secret storage,
     * the same arrangement every other credential in this file has (§15).
     */
    confluence: z
      .object({
        enabled: z.boolean(),
        /** The site's base, including any context path — `https://wiki.example.com/confluence`. */
        baseUrl: z.string().url(),
        tokenRef: z.string().min(1),
        /** Space key new pages go into when the request does not name one. */
        defaultSpace: z.string().min(1),
        /** Extra CA for this site. Adds to the global roots rather than replacing them (§19). */
        caFile: z.string().min(1),
        /** The escape hatch, never the fix — see the provider profile's own `tls` (§10). */
        rejectUnauthorized: z.boolean(),
        /** Read access only: the writing tool is left out (`atlassian/readOnly.ts`). */
        readOnly: z.boolean(),
      })
      .partial(),
    /**
     * Jira Data Center / Server. Same connection shape as `confluence`, same reasons for being
     * user-scope only: an endpoint plus a credential that writes under the user's name.
     */
    jira: z
      .object({
        ...atlassianConnectionShape,
        /** Project key new issues go into when the request does not name one. */
        defaultProject: z.string().min(1),
      })
      .partial(),
    /**
     * Jenkins. The same connection shape as the Atlassian products, and user-scope only for the same
     * reason — a site and a token that start builds under the user's name. `username` makes the
     * token HTTP Basic, which is how Jenkins API tokens work, single sign-on included; without it the
     * token is sent as a Bearer token.
     */
    jenkins: z
      .object({
        ...atlassianConnectionShape,
        username: z.string().min(1),
        /** `folder/job` used when a request names no job. */
        defaultJob: z.string().min(1),
      })
      .partial(),
    /**
     * AutoSys Workload Automation, through its REST web services. Username and password (the
     * password in secret storage, under `tokenRef`), sent as HTTP Basic. `paths` overrides the
     * request templates for a server that answers somewhere else — see `atlassian/autosys.ts`.
     * User-scope only: it can force-start, kill and redefine production jobs as the user.
     */
    autosys: z
      .object({
        ...atlassianConnectionShape,
        username: z.string().min(1),
        defaultPattern: z.string().min(1),
        /** A job Test connection reads (`job/{name}`) instead of asking for the status of a made-up one. */
        testJob: z.string().min(1),
        auth: autosysAuthSchema,
        paths: z
          .object({
            jobs: z.string().min(1),
            job: z.string().min(1),
            runInfo: z.string().min(1),
            jobRunInfo: z.string().min(1),
            boxMembers: z.string().min(1),
            event: z.string().min(1),
            jil: z.string().min(1),
            log: z.string().min(1),
            machines: z.string().min(1),
            machine: z.string().min(1),
            globalVariables: z.string().min(1),
            calendar: z.string().min(1),
            extendedCalendar: z.string().min(1),
            runHistory: z.string().min(1),
            eventHistory: z.string().min(1),
          })
          .partial(),
      })
      .partial(),
    /**
     * The team's Bitbucket repository for skills and Python tools (`teamrepo/sync.ts`): everyone's
     * committed there, everyone's brought back. Uses the Bitbucket connection and its token.
     * **User-scope only**: it chooses where this person's skills and tools are sent.
     */
    /**
     * Branch folders - several branches of one repository open at once (git worktrees, git/worktrees.ts).
     * `folder`: where they go (default beside the repository, `<repo>.worktrees`); `setupCommand`: run once in a
     * new one (`pnpm install`); `copyFiles`: untracked files copied from the main checkout (`.env`);
     * `copyVscode` (on unless false): the main checkout's `.vscode` copied into a branch folder that has none.
     * **User-scope only** - the command runs on this machine - and per project.
     */
    branches: z
      .object({
        folder: z.string(),
        setupCommand: z.string(),
        copyFiles: z.array(z.string()),
        copyVscode: z.boolean(),
      })
      .partial(),
    teamRepo: z
      .object({
        enabled: z.boolean(),
        project: z.string().min(1),
        repo: z.string().min(1),
        /** The branch commits go to. Created from the default branch when it does not exist. */
        branch: z.string().min(1),
        /** A folder in the repository holding `skills/` and `tools/`; empty is the top. */
        folder: z.string(),
        syncMinutes: z.number().int().min(1).max(24 * 60),
      })
      .partial(),
    /** Bitbucket Data Center / Server. As `jira`. */
    bitbucket: z
      .object({
        ...atlassianConnectionShape,
        /** Project key and repository slug used when a request does not name a repository. */
        defaultProject: z.string().min(1),
        defaultRepo: z.string().min(1),
        /**
         * Sign in with the access git already has for this site (`git credential fill`: Git Credential Manager, the
         * Windows credential store) instead of a token. Read when needed, never stored here.
         */
        useGitCredentials: z.boolean(),
      })
      .partial(),
    filesystem: z
      .object({
        readRoots: z.array(z.string()),
        /**
         * Folders left out of the `@` file picker.
         *
         * Plain folder names, matched at any depth. Not a security control — confinement and the
         * deny list are — this is about a picker that is useless when a virtualenv puts thousands
         * of files in front of the twenty you were looking for.
         *
         * Absent means the defaults apply; an empty array means none, which is a real choice for
         * someone who genuinely wants to reach into `.venv`.
         */
        excludeFromMentions: z.array(z.string()),
      })
      .partial(),
    /**
     * Prompts that run unattended (§9b).
     *
     * **User-scope only** (invariant 5), and this is the sharpest entry on that list after
     * `python`. A schedule names tools that run with nobody watching, so a workspace able to
     * add one would execute tools of its choosing the moment the panel opened — the same
     * threat as `expert.path`, with a wider blast radius.
     */
    schedules: schedulesSchema,
    activeProfileId: z.string(),
    /**
     * The profile that writes Python tool source, when it should not be the chat model.
     *
     * A cheap model is fine at deciding a tool is needed and describing it, and much worse at
     * writing the file. Naming a profile here splits the two: the chat model sends a
     * specification and this one produces the source, which goes through the ordinary approval
     * prompt showing the real bytes.
     *
     * Absent means the chat model writes it, which is the behaviour every release so far has
     * had. User-scope only for the same reason as `profiles`: it names where inference goes.
     */
    programmingProfileId: z.string(),
    certDir: z.string(),
    python: pythonConfigSchema,
    datasets: datasetsConfigSchema,
    /**
     * Keyed by workspace path. Per-workspace in *behaviour* (§8) but stored user-side and
     * user-scope-only (invariant 5) — a repo must not be able to ship its own
     * pre-approvals in `.lightcode/config.json`.
     */
    /**
     * How long any one tool call may take, in seconds.
     *
     * The fallback, not the rule: a per-tool timeout wins over a per-server one, which wins over
     * this. It exists because every kind of tool had its own limit and there was nowhere to say
     * "everything here is slow" — a machine behind a slow network, or a workbook on a share, is a
     * property of the *environment* rather than of any one tool.
     *
     * Absent means each kind keeps its own default. Raising this cannot make a hung call
     * unnoticeable: it is still bounded, and cancelling the turn still stops it.
     */
    tools: z
      .object({
        timeoutSeconds: z.number().int().min(5).max(3600),
        /**
         * Per-tool limits, keyed by the name the model calls.
         *
         * Beats the global one, because someone saying "this report takes ten minutes" knows
         * something a machine-wide setting cannot. MCP tools keep theirs inside their server's
         * entry instead — see `tools/timeouts.ts` for why, and for the resolution order.
         */
        timeouts: z.record(z.string(), z.number().int().min(5).max(3600)),
      })
      .partial(),
    approvals: z.record(z.string(), workspaceApprovalsSchema),
    /**
     * Commands that always ask, whatever else is switched on.
     *
     * **User-scope only** (invariant 5), and the reason is the same one as `approvals`, pointing
     * the other way: a repository able to write here could set `builtinRisky: false` or empty the
     * list, and the first thing you would know about it is a command you never saw running.
     *
     * Global rather than per-workspace, unlike `approvals`. "Never run `rm -rf` without asking me"
     * is a statement about how somebody works, not about one project, and having to repeat it per
     * repository is how it ends up missing from the one that mattered.
     *
     * See `approval/riskyCommands.ts` for why these may be patterns when the *allowlist* may not,
     * and for what is on the built-in list.
     */
    commands: z
      .object({
        risky: z
          .array(
            z.object({
              /** Matched case-insensitively anywhere in the command the tool will really run. */
              contains: z.string().min(1).max(200),
              /** Shown in the prompt, so a rule that fires explains itself. */
              reason: z.string().max(300).optional(),
              /** Refuse rather than ask. Off by default — see the type for why. */
              refuse: z.boolean().optional(),
            }),
          )
          .max(100),
        /**
         * The built-in list of destructive commands. **On unless explicitly false**, because a
         * protection that has to be configured first arrives after the first accident.
         */
        builtinRisky: z.boolean(),
        /**
         * Extra prefixes that may run unprompted in a mode that allows it (Auto).
         *
         * Held to the same rule as the built-in ones: a command containing any shell
         * metacharacter never qualifies, whatever it starts with. See `approval/safeCommands.ts`
         * for why that is what makes prefix matching sound here and unsound in the allowlist.
         */
        safe: z.array(z.string().min(1).max(120)).max(100),
        /** The built-in safe list. On unless explicitly false. */
        builtinSafe: z.boolean(),
        /**
         * The shell `execute_command` runs in. Absent means the platform default.
         *
         * Section 16 always specified "pwsh if present, else cmd, **configurable**", and only
         * the last word of that was ever true: there was no setting, so Windows always got
         * `%ComSpec%` - cmd.exe - while Auto mode's guidance told the model it was PowerShell.
         *
         * The default is deliberately left alone. Switching to PowerShell would silently break
         * `ls -la`, `head -5`, `sort file`, `diff a b` and `where x`, every one of which is an
         * alias for a cmdlet there and fails on those arguments. Somebody who wants it can say
         * so; nobody gets moved without asking.
         *
         * User-scope only with the rest of `commands`, and it earns that on its own: a
         * repository able to set it would choose the interpreter every command runs through.
         */
        shell: z.string().min(1).max(400),
      })
      .partial(),
    /**
     * Per-project settings, keyed by workspace path (0.47.0).
     *
     * **User-scope only, like `approvals`, and for the same reason** — the values here are ones a
     * repository must never choose, but a *user* legitimately wants to choose per project: which
     * vector store this codebase indexes into, which model answers, which virtualenv runs its
     * Python. Storing them user-side keyed by path keeps invariant 5 exactly as strict while
     * removing a restriction it never intended.
     *
     * See `config/workspaceOverrides.ts` for which keys may appear, and why the list is an allow
     * list rather than "anything".
     */
    workspaces: z.record(z.string(), z.record(z.string(), z.unknown())),
    /** Active mode id; falls back to Code when absent or unrecognised. */
    modeId: z.string(),
    /**
     * Tool calls allowed in one turn before the loop stops (§5). The cap exists so a model
     * looping on a failing edit stops costing money, not to limit legitimate work — nothing
     * is lost when it trips, since sending another message resumes with the full transcript.
     */
    maxIterations: z.number().int().min(1).max(500),
    /**
     * Summarise older history by itself as the context window fills. Off unless set to true.
     *
     * Asked for directly, after a report that the assistant was "missing a lot of context from the
     * chat history": compaction is lossy, and deciding when to lose detail belongs to the person
     * whose conversation it is. With it off, "Compact now" under the token bar does it on request,
     * and a provider refusing an over-long conversation says so and points there.
     */
    autoCompact: z.boolean(),
    /**
     * Start a new chat from a handoff by itself when this one reaches the context limit, instead of compacting it.
     * Asked for: "a checkbox, when enabled it should auto handoff to new session when context limit is hit". The
     * handoff note and the user's own messages carry the work over, and the new chat carries on by itself; the old
     * chat stays in History. Compacting automatically wins when both are ticked - it was asked for first and keeps
     * the chat. Off unless set to true.
     */
    autoHandoff: z.boolean(),
    /**
     * Learn each model's real context limit from how it takes requests, and go by it in every later chat - over a size set by
     * hand too (`providers/modelLimits.ts`). Asked for as on by default: absent means on; only `false` switches it off.
     */
    learnContextLimits: z.boolean(),
    /**
     * No step limit for a chat's replies: the agent runs until it finishes, is stopped, or fails the same way three times
     * in a row. Asked for, with the Anti Hallucinator watching and guiding it. Scheduled runs keep `maxIterations` -
     * nobody is there to press Stop. Off unless set to true.
     */
    unlimitedSteps: z.boolean(),
    /**
     * Fire Open Code: the model OpenCode uses, chosen from Fire Open Code's own provider profiles (the model picker in
     * the side panel). Written into our OpenCode layer as its default `model` and switched in the running session;
     * absent leaves OpenCode's own choice. The user's OpenCode config is never written (docs/fire-open-code.md).
     */
    openCode: z
      .object({
        /** A provider profile's id. */
        profileId: z.string().min(1),
        /** A model of that profile's provider. */
        model: z.string().min(1),
      })
      .strict(),
    /**
     * Grey suggestions while typing in the chat box, from the chat's own model: Tab takes the next word, Ctrl+Space the
     * whole suggestion. Every pause in typing is a request to the gateway, so off unless set to true.
     */
    composerCompletion: z.boolean(),
    /**
     * Which provider profile suggests, when not the chat's own - a small, fast model. Reported: a large model
     * (a large Gemini model) never produced its first words within the time limit, so no suggestion ever appeared.
     */
    composerCompletionProfileId: z.string().min(1),
    /** A model from that provider for suggestions, when not the profile's own. */
    composerCompletionModel: z.string().min(1).max(200),
    /**
     * The decision model (D3 from vLLM Semantic Router, or any OpenAI-compatible model that returns probabilities): a
     * provider profile, and what it decides. Nothing here does anything until `profileId` names a profile - Agent team
     * and strategies then work exactly as before. `routing`: in Agent team mode, send each message to the specialist
     * it picks at `routeThreshold` or above (default 0.75). `judgeLoops`: decide a strategy loop's condition at
     * `loopThreshold` or above, or its mirror below (default 0.8); in between, the judge's wording decides.
     */
    decisionModel: z
      .object({
        profileId: z.string().min(1).optional(),
        /**
         * In an exported file only: the provider profile this seat uses (its base URL - an office's own address -
         * model and wire format; never a key). An import adds it to the importer's providers and removes it from
         * here (config/share.ts, section "Decision model and reranker").
         */
        profile: providerProfileSchema.optional(),
        /** A model from that profile's provider, when not the profile's own (providers/seat.ts). */
        model: z.string().min(1).max(200).optional(),
        /**
         * Where on the profile's base URL it is asked: blank = automatic (D3's `/systemone`, then chat completions),
         * a path such as `/d3/v1/systemone` (D3's API there, no fallback), or `chat` (chat completions only).
         */
        endpoint: z.string().max(200).optional(),
        /**
         * A payload of the deployment's own (decision/decide.ts `DecisionFormat`), written and tested by the assistant
         * with setup_decision_model from internal documentation. Wins over `endpoint`.
         */
        format: z
          .object({
            path: z.string().max(200),
            body: z.record(z.string(), z.unknown()),
            yesnoBody: z.record(z.string(), z.unknown()).optional(),
            scoreBody: z.record(z.string(), z.unknown()).optional(),
            response: z.object({ probabilities: z.string().max(200).optional(), yes: z.string().max(200).optional(), key: z.string().max(100).optional(), probability: z.string().max(100).optional() }),
            /** Where it came from (a page, a file), for whoever reads the settings later. */
            source: z.string().max(300).optional(),
          })
          .optional(),
        routing: z.boolean().optional(),
        routeThreshold: z.number().min(0.5).max(0.99).optional(),
        judgeLoops: z.boolean().optional(),
        loopThreshold: z.number().min(0.5).max(0.99).optional(),
        /** The Anti Hallucinator's first pass (decision/firstPass.ts): on unless false; sure at `firstPassThreshold` (0.85). */
        firstPass: z.boolean().optional(),
        firstPassThreshold: z.number().min(0.5).max(0.99).optional(),
        /** Score hand-overs against their connector's contract (on unless false). */
        scoreHandOvers: z.boolean().optional(),
        /** In Agent team, say when another specialist fits a consultation better (on unless false). */
        suggestRoles: z.boolean().optional(),
        /** Ask whether a changed plan starts new work, so a strategy's loops start again (on unless false). */
        newTopics: z.boolean().optional(),
        /** Fire Code monitoring: raise or lower an alert's notification by whether it needs a person now (on unless false). */
        triageAlerts: z.boolean().optional(),
        /** The skill-and-tool picks (switched on per chat, beside the chat): an option is suggested at this or above (0.25). */
        suggestThreshold: z.number().min(0.05).max(0.95).optional(),
      })
      .optional(),
    /**
     * The vision model (vision/vision.ts): a provider profile that reads images for a chat model that cannot. Nothing
     * here does anything until `profileId` names a profile. When the chat model does not accept images, attached and
     * tool-fetched images are saved and the chat model asks this one about them with `look_at_image`. `observerCheck`
     * (on unless false): the Anti Hallucinator checks an answer it will act on against the picture, at most
     * `checksPerTurn` (3) a turn. User-scope only: it is sent every image the user attaches.
     */
    visionModel: z
      .object({
        profileId: z.string().min(1).optional(),
        /** In an exported file only: the provider this seat uses, never its key (config/share.ts, its own section). */
        profile: providerProfileSchema.optional(),
        model: z.string().min(1).max(200).optional(),
        observerCheck: z.boolean().optional(),
        checksPerTurn: z.number().int().min(1).max(20).optional(),
      })
      .optional(),
    /**
     * The speech model (speech/speech.ts): a provider profile that turns a recording into text, for the microphone
     * button under the message box. Nothing happens until `profileId` names a profile. `endpoint`: `auto` (Whisper's
     * `/audio/transcriptions`, then chat completions with the audio), `transcriptions` or `chat`. `language`: a hint
     * ("en"). `tidy`: the chat model rewrites what was said as a clear request before it is put in the box. User-scope
     * only: it is sent everything the user says into the microphone.
     */
    /**
     * Sub-agents (agents/subAgents.ts): helpers the assistant creates for itself with `run_subagents`, each with one job,
     * its own context and a model, in any chat. On unless `enabled` is false. `models`: `choose` (the assistant picks per sub-agent from the
     * chat's model, the role seats under Agents and the allowed providers' models), `main` (always the chat's model) or
     * `roles` (a role seat each). `profiles`: the providers `choose` may use (absent: all). `maxAtOnce` (4, at most 8).
     * `canWrite`: whether one may change files and run commands, each change approved (absent: yes). `maxSteps` (30).
     * User-scope only: it decides which models are sent the workspace and whether they may change it.
     */
    subAgents: z
      .object({
        enabled: z.boolean().optional(),
        models: z.enum(['choose', 'main', 'roles']).optional(),
        profiles: z.array(z.string().min(1)).max(50).optional(),
        maxAtOnce: z.number().int().min(1).max(8).optional(),
        canWrite: z.boolean().optional(),
        maxSteps: z.number().int().min(5).max(100).optional(),
      })
      .optional(),
    /**
     * Fire Code's bundled Qdrant (`platform/node/localQdrant.ts`). `storageDir`: where it keeps its vector files
     * (default `%LOCALAPPDATA%\light-code\qdrant\storage`); changing it starts Qdrant on the new folder at the next
     * use, the old one is left as it is. `idleMinutes`: stopped when nothing has used it this long (30). User-scope
     * only: it names a folder and a program this machine runs.
     */
    localQdrant: z
      .object({
        storageDir: z.string().max(1000).optional(),
        idleMinutes: z.number().int().min(5).max(1440).optional(),
      })
      .optional(),
    /**
     * The agent's learnings, searched by meaning (memory/learningIndex.ts). On by itself once an embedding model is set
     * (the user's decision: "on once embedder is set") - nothing is embedded before that. `search: false` keeps the
     * learnings in the memory files and searches them by words only. `storeId`: a search connection to keep them in;
     * absent, the first OpenSearch connection, else Fire Code's local Qdrant. User-scope only: it chooses where what the
     * user taught the agent is sent; never shared - it is about this person.
     */
    learnings: z
      .object({
        search: z.boolean().optional(),
        storeId: z.string().min(1).optional(),
      })
      .optional(),
    speechModel: z
      .object({
        profileId: z.string().min(1).optional(),
        /** In an exported file only: the provider this seat uses, never its key (config/share.ts, its own section). */
        profile: providerProfileSchema.optional(),
        model: z.string().min(1).max(200).optional(),
        endpoint: z.enum(['auto', 'transcriptions', 'chat']).optional(),
        language: z.string().max(20).optional(),
        tidy: z.boolean().optional(),
      })
      .optional(),
    /**
     * The reranker (a cross-encoder such as bge-reranker-v2-m3, rerank/rerank.ts): a provider profile whose server answers
     * `/v1/rerank`, `/rerank` or `/v1/score`. Nothing here does anything until `profileId` names a profile. It reorders
     * what a search found and drops what scores below `minScore` (0.05). `candidates`: how many it is given to reorder
     * (30). `docs` (tool and skill search, `search_docs`), `teamSkills`, `codebase` and `picks` (narrowing the decision
     * model's skill-and-tool picks to the best few) are on unless false. User-scope only: it is sent the query and the
     * texts searched - skill descriptions and code.
     */
    reranker: z
      .object({
        profileId: z.string().min(1).optional(),
        /**
         * In an exported file only: the provider profile this seat uses (its base URL - an office's own address -
         * model and wire format; never a key). An import adds it to the importer's providers and removes it from
         * here (config/share.ts, section "Decision model and reranker").
         */
        profile: providerProfileSchema.optional(),
        /** A model from that profile's provider, when not the profile's own (providers/seat.ts). */
        model: z.string().min(1).max(200).optional(),
        endpoint: z.string().max(200).optional(),
        /** The profile's base URL is the reranker's whole address; nothing is added to it. Wins over `endpoint`. */
        exactUrl: z.boolean().optional(),
        /** A payload of the deployment's own (rerank/rerank.ts `RerankFormat`), written and tested with setup_reranker. */
        format: z
          .object({
            path: z.string().max(200),
            body: z.record(z.string(), z.unknown()),
            response: z.object({
              scores: z.string().max(200).optional(),
              results: z.string().max(200).optional(),
              index: z.string().max(100).optional(),
              score: z.string().max(100).optional(),
            }),
            source: z.string().max(300).optional(),
          })
          .optional(),
        minScore: z.number().min(0).max(0.95).optional(),
        /** With no decision model, the least score for the reranker alone to suggest a skill or tool (default 0.5). */
        pickScore: z.number().min(0.05).max(0.99).optional(),
        candidates: z.number().int().min(5).max(200).optional(),
        docs: z.boolean().optional(),
        teamSkills: z.boolean().optional(),
        codebase: z.boolean().optional(),
        picks: z.boolean().optional(),
      })
      .optional(),
    /**
     * Model requests that fail or go silent. `stallSeconds`: how long a request may send nothing at
     * all before it is stopped and sent again (0 = never; default 300). `retries`: how many times a
     * dropped connection, 5xx, 429/529 or stall is retried before the error is shown (default 3).
     */
    connection: z
      .object({
        stallSeconds: z.number().int().min(0).max(86_400),
        retries: z.number().int().min(0).max(10),
      })
      .partial(),
    /**
     * Appearance. Cosmetic only, and deliberately **not** on invariant 5's user-scope-only
     * list: the worst a hostile workspace achieves by setting it is an ugly panel, which is
     * not a threat, and a project wanting its own accent is a reasonable thing to commit.
     *
     * Validated as a hex colour rather than accepted as any string. It is written into a CSS
     * custom property, and while `setProperty` will simply reject a malformed value, letting
     * arbitrary text reach a stylesheet is not a habit worth forming.
     */
    ui: z
      .object({
        accentColor: z
          .string()
          .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a hex colour like #22C55E'),
        /**
         * Marks text that came from the Claude CLI expert (§12b) rather than from the
         * primary model. Separate from the accent because one colour cannot mean both
         * "this is Light Code" and "this is not"; configurable because the default sits
         * close to an amber or rose accent, and only the user can see whether their
         * particular pair reads as two colours or one.
         */
        expertColor: z
          .string()
          .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a hex colour like #D97757'),
        /**
         * Light or dark in the browser, or follow the browser's own setting.
         *
         * Only meaningful for the Node host: inside VS Code the editor's theme is the answer and
         * there is nothing to choose. It exists because `prefers-color-scheme` follows the
         * *browser's* appearance setting rather than the operating system's, and a corporate
         * Edge can be pinned to light while Windows is dark — leaving someone with no way to
         * get a dark UI and no clue why. Reported from exactly that situation.
         */
        theme: z.enum(['system', 'light', 'dark']),
        /**
         * The chat's font and the code font, by family name - one the system has (Settings -> Appearance lists them) or
         * typed - and the text size in pixels (13 is the default; everything in the panel scales with it). Asked for:
         * "provide a way to increase or set font size, along to choose custom font based on available fonts in the
         * system". Absent: the editor's own. In Fire Code these are Fire Code's, for every chat.
         */
        fontFamily: z.string().min(1).max(100).regex(/^[^"\\;{}<>]+$/, 'A font family name, without quotes or ; { } < >'),
        codeFontFamily: z.string().min(1).max(100).regex(/^[^"\\;{}<>]+$/, 'A font family name, without quotes or ; { } < >'),
        fontSize: z.number().min(9).max(24),
      })
      .partial(),
    /**
     * Standard `mcpServers` shape so configs paste in from other clients unmodified (§11).
     * Global and workspace scopes both allowed — workspace wins — because an MCP server
     * is often project-specific. Note this is *deliberately not* on invariant 5's list:
     * unlike approvals, adding a server does not bypass approval, since every MCP tool
     * call is gated exactly like any other tool.
     */
    mcpServers: mcpServersSchema,
  })
  .partial()

export type LightCodeConfig = z.infer<typeof configSchema>

/**
 * The user's command rules: what always asks, and what Auto mode may run unprompted.
 *
 * Derived from the schema rather than written out again, so the panel that edits these and the
 * loader that validates them cannot drift — §15's single-schema rule, which this file already
 * applies to `WorkspaceApprovals`.
 */
export type CommandRules = NonNullable<LightCodeConfig['commands']>

export class ConfigValidationError extends Error {
  constructor(
    message: string,
    readonly issues: z.core.$ZodIssue[],
  ) {
    super(message)
    this.name = 'ConfigValidationError'
  }
}

/** Parses and validates raw JSON text. `undefined` input (no file yet) yields `{}`. */
export function parseConfig(raw: string | undefined): LightCodeConfig {
  if (raw === undefined) return {}

  let json: unknown
  try {
    /*
     * A byte-order mark is not JSON, but Notepad and Windows PowerShell put one at the start of a
     * file they save as UTF-8, so a config edited by hand on Windows was refused as "not valid
     * JSON" over an invisible character. Found when a test wrote a config with Set-Content.
     */
    json = JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new ConfigValidationError(
      `Config file is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      [],
    )
  }

  const result = configSchema.safeParse(json)
  if (!result.success) {
    throw new ConfigValidationError(
      `Config file failed validation: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`,
      result.error.issues,
    )
  }
  const config = result.data
  for (const id of config.readOnlyStoreIds ?? []) {
    const store = config.vectorStores?.[id]
    if (store !== undefined) store.readOnly = true
  }
  return config
}
