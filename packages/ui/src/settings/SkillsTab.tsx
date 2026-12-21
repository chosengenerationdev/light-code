import { aliasProblem, formatAliases, parseAliases, type HostToUiMessage, type ProbeTarget, type TeamSkillState, type UiToHostMessage } from '@light-code/core/browser'

/** The whole publish report, as the host sent it (never copied field by field - a new field would be dropped). */
export type TeamSkillsResult = Omit<Extract<HostToUiMessage, { type: 'teamSkillsPublished' }>, 'type'>

const SEND_REASON: Record<string, string> = {
  new: 'new',
  changed: 'changed',
  asked: 'sent again',
  model: 'new embedding model',
  unread: 'pool unreadable',
}
import { IndexProbe } from './IndexProbe.js'
import { IndexingProgress, type IndexingProgressState } from './IndexingProgress.js'
import { useEffect, useState, type ReactElement } from 'react'
import { badgeStyle, colors, fontFamily, labelStyle, primaryButtonStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { FolderListEditor } from './FolderListEditor.js'
import { ReadOnlySkillsSection } from './ReadOnlySkillsSection.js'
import { MigrateFolder, type MigrateFolderProps } from './MigrateFolder.js'
import { S3Section, type S3SectionProps } from './S3Section.js'
import { DismissableProblems } from './DismissableProblems.js'
import { CheckIcon } from '../icons.js'
import { Panel } from './Panel.js'
import { disabledWhen } from '../disabledWhen.js'
import { SkillDefaultsEditor } from './SkillDefaultsEditor.js'
import { DeleteEverywhere } from './DeleteEverywhere.js'
import { SkillPicturesPanel } from './SkillPictures.js'
import type { Transport } from '@light-code/core/browser'

const monospace = 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))'

/**
 * The S3 half, passed straight through to `S3Section`.
 *
 * The connection list lives here because pointing skill storage at a bucket is what people come to
 * this tab to do — and it is shared: the Python tab picks from the same list rather than keeping
 * its own, since one bucket edited in two places is the drift this project has paid for most.
 */
export type SkillsTabS3 = Omit<S3SectionProps, 'kind' | 'manageConnections'>

/** Copying skills in from a folder that used to hold them. See `MigrateFolder`. */
export type SkillsTabMigrate = Omit<MigrateFolderProps, 'kind'>

export interface SkillsTabProps {
  s3?: SkillsTabS3 | undefined
  /** Copying skills in from a folder that used to hold them. */
  migrate?: SkillsTabMigrate | undefined
  skills: {
    name: string
    description: string
    filePath: string
    /** File names of the pictures kept with it. The bytes are fetched only when one is opened. */
    images?: string[]
    /**
     * Reference files kept with it — a template to fill in, a config to start from.
     *
     * Listed, never fetched. There is nothing useful to show of a workbook in a settings panel,
     * and unlike a picture these are measured in megabytes. Somebody who wants to touch one opens
     * the skill and works in the folder beside it.
     */
    files?: string[]
    sourceDir?: string
    always?: boolean
    author?: string
    project?: string
    version?: number
    updated?: string
    /**
     * Set when the skill came from a bucket mirror.
     *
     * The local copy is a cache the sync will replace, so removing it here would achieve nothing;
     * the bucket is the only place it can go. `canDelete` is false for a read-only connection,
     * with `reason` said out loud rather than the button quietly doing nothing.
     */
    bucket?: { label: string; canDelete: boolean; reason?: string }
    /** Placeholders found in its text, offered for defaults. */
    placeholders?: string[]
    /** In the user's personal folder - kept to themself, never shared, and theirs to remove. */
    personal?: boolean
    /** Fire Open Code: one of the user's own OpenCode skills, read where it is. */
    openCode?: boolean
  }[]
  /** This user's answers to skills' placeholders, by skill then placeholder. */
  skillDefaults?: Record<string, Record<string, string>> | undefined
  onSaveSkillDefaults?: ((skill: string, values: Record<string, string>) => void) | undefined
  /**
   * Pictures already fetched, keyed `skill/image`.
   *
   * Held by the caller rather than here so they survive this tab being unmounted and remounted —
   * reopening Settings would otherwise re-fetch every picture somebody had already looked at.
   */
  skillImages?: Record<string, { dataUri?: string; problem?: string }> | undefined
  onRequestSkillImage?: ((skill: string, image: string) => void) | undefined
  issues: { filePath: string; detail: string }[]
  /** Where new skills are written. Undefined when no folder is open. */
  skillsDir?: string | undefined
  /** Read-only folders searched after `skillsDir`. */
  extraDirs: string[]
  /** Fire Open Code: the user's own OpenCode skill folders, read-only. Absent elsewhere. */
  openCodeSkillDirs?: string[] | undefined
  /** The configured value rather than the resolved one, so the field round-trips what was typed. */
  configuredDir: string
  onDelete: (name: string) => void
  /**
   * Asks what removing a bucket skill would delete. Lists; changes nothing.
   *
   * Two steps because this is the one delete here that reaches other people: the confirmation
   * shows the literal objects rather than a count, and what runs is what was on screen.
   */
  onPreviewBucketDelete?: ((name: string, sourceDir: string) => void) | undefined
  onDeleteFromBucket?: ((name: string, sourceDir: string, keys: string[]) => void) | undefined
  /** The plan that came back, while a confirmation is open. */
  bucketDeletePlan?:
    | { name: string; sourceDir: string; label: string; keys: string[]; error?: string }
    | undefined
  onCancelBucketDelete?: (() => void) | undefined
  /** Opens the skill in an editor tab. A skill is markdown; editing it is editing a file. */
  onOpenFile: (path: string) => void
  /** For "Delete everywhere", which talks to the host itself. Absent: not offered. */
  transport?: Transport | undefined
  /** Opens the standing-instructions skill, creating it from a template the first time. */
  onOpenStandingSkill: () => void
  /** Opens this codebase's instructions, creating the file empty the first time. */
  onOpenCodebaseInstructions?: (() => void) | undefined
  /**
   * Reindexes skill documentation only.
   *
   * It happens on its own a few seconds after any change, so this is for the times you would
   * rather not wonder — and it is scoped to skills, so pressing it cannot disturb tools.
   */
  onReindex: () => void
  onClearIndex: () => void
  probe: { running: boolean; result: { query: string; text: string; error?: string } | undefined }
  onProbe: (query: string, target: ProbeTarget) => void
  onClearProbe: () => void
  /** The bar for the skills reindex, which is the one this button starts. */
  indexProgress: IndexingProgressState | undefined
  onStopIndexing: () => void
  indexing: boolean
  /** The last run, as one line. Undefined when nothing has run in this session. */
  indexResult: string | undefined
  /** `paths` undefined: only the save folder changed. */
  onSaveDirs: (dir: string, paths: string[] | undefined) => void
  /**
   * The team's shared skills.
   *
   * `alias` is what the team agreed to call the pool; without one there is nothing to publish
   * to and the section explains that rather than offering a button that cannot work.
   */
  team: {
    /**
     * Every name the pool answers to, most specific first.
     *
     * A list because one collection can be a squad's and the whole department's at once, and each
     * is a level of sharing. The first is what a search defaults to, so the order is an answer and
     * is kept as typed rather than sorted.
     */
    aliases?: string[]
    /**
     * The collection this machine publishes into, resolved.
     *
     * Shown because everyone publishes to their **own** and the alias spans them — so the one
     * thing somebody needs when attaching an alias by hand, or matching what they see in the
     * cluster against what Light Code writes, is this name. It was computed in four places and
     * displayed in none.
     */
    collection?: string
    onSaveAliases: (aliases: string[]) => void
    /** Sends new and changed skills (or all with `all`) except those kept private, which it saves first. */
    onPublish: (keepPrivate: string[], all?: boolean) => void
    /** Every loaded skill's name, for choosing what to send. Optional: a fresh install has none. */
    skillNames?: string[]
    /** Skills kept out of the pool, as saved. */
    keepPrivate?: string[]
    onSaveSelection?: (keepPrivate: string[]) => void
    onClear: () => void
    onStop: () => void
    publishing?: boolean
    progress: IndexingProgressState | undefined
    result: TeamSkillsResult | undefined
    /**
     * Which of *this machine's own* skills currently have a matching document in the
     * collection — undefined until asked for, so a stale answer is never shown as current.
     */
    status?: { name: string; state: TeamSkillState }[] | undefined
    statusError?: string | undefined
    statusLoading?: boolean | undefined
    onRefreshStatus: () => void
    /**
     * "Can this machine see the team's skills, and whose?" — the real tool, run by hand.
     *
     * Optional because `SettingsNavigation.test.tsx` renders every tab with nothing configured,
     * the state a fresh install is in; the section renders without it rather than throwing.
     */
    probe?: { running: boolean; result: { query: string; text: string; error?: string } | undefined }
    onProbe?: (query: string, target: ProbeTarget) => void
    onClearProbe?: () => void
  }
}

/**
 * What the model has been told to remember about this workspace.
 *
 * The tab exists mainly so the list is *visible*. A skill's description is injected into every
 * future conversation, so it is not something the user should have to browse the filesystem to
 * discover — and a malformed one was previously dropped with nothing but a log line.
 */
/**
 * Pooling skills across a team.
 *
 * User-requested and called important: *"eventually i want to collect skills from all the team
 * members and maintain common skills storage"*. Everyone keeps their own collection and an alias
 * makes them searchable together — the same shape as codebase indexes, and for the same reason:
 * one shared collection would have every republish racing every other.
 *
 * Publishing is a button rather than something that happens on save. Sending what you have
 * taught your assistant to colleagues is a decision, and one worth making deliberately.
 */
export function TeamSkillsSection(props: SkillsTabProps['team']): ReactElement {
  /*
   * Read once, with an absent list meaning none.
   *
   * A fresh install has no aliases at all, and that is the state `SettingsNavigation.test.tsx`
   * renders every tab in — the path this component has to survive before anybody has configured
   * anything. Derived here so no later line has to remember.
   */
  const aliases = props.aliases ?? []
  const saved = formatAliases(aliases)
  const [alias, setAlias] = useState(saved)
  const [confirmingClear, setConfirmingClear] = useState(false)
  useEffect(() => setAlias(saved), [saved])
  // Compared as parsed lists, so re-typing the same names in a different spacing is not an edit.
  const unsaved = formatAliases(parseAliases(alias)) !== saved
  /*
   * Checked as it is typed, with the same rule the host applies on save. A name with a space or
   * a capital used to be saved as-is and then fail on every machine that used it, which is how
   * team search came to look dead with nothing pointing at the name. Capitals are simply lowered
   * (the host does the same), so only genuinely unusable names are refused here.
   */
  // What goes to the pool: every loaded skill not kept private. Held here so a tick shows at once;
  // the saved list comes back with the next skills message.
  const skillNames = props.skillNames ?? []
  const savedPrivate = JSON.stringify(props.keepPrivate ?? [])
  const [keepPrivate, setKeepPrivate] = useState<string[]>(props.keepPrivate ?? [])
  useEffect(() => setKeepPrivate(JSON.parse(savedPrivate) as string[]), [savedPrivate])
  const sendCount = skillNames.filter((name) => !keepPrivate.includes(name)).length
  const choose = (next: string[]): void => {
    setKeepPrivate(next)
    props.onSaveSelection?.(next)
  }
  const aliasError = alias
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .map(aliasProblem)
    .find((problem) => problem !== undefined)

  return (
    <Panel
      id="skills.team"
      title="Team skills"
      summary={aliases.length > 0 ? aliases.join(', ') : 'No team name set'}
    >
      <p style={{ margin: '0 0 8px', color: colors.muted, fontSize: fs(11) }}>
        One name covering every teammate&rsquo;s skills, so the assistant can search what other
        people have taught theirs. Everyone publishes to their own collection; set the same alias
        on each machine. Colleagues&rsquo; skills are returned in full, because they have no file
        on your disk to open. <strong>OpenSearch only.</strong>
      </p>

      {/*
        Your own collection, named.

        The section already says "everyone publishes to their own collection" and then never said
        which — so attaching an alias by hand, or matching what is in the cluster against what
        Light Code writes, meant guessing. Read-only: it is derived from the owner and the
        workspace, and `embedder.indexName` is where it is changed.
      */}
      {props.collection !== undefined && (
        <div style={{ marginBottom: 10, fontSize: fs(11), color: colors.muted }}>
          This machine publishes into{' '}
          <code style={{ fontFamily: monospace, color: colors.foreground }}>{props.collection}</code>
        </div>
      )}

      <label htmlFor="lc-skills-alias" style={labelStyle()}>
        Shared skills aliases <span style={{ color: colors.muted, fontWeight: 400 }}>(optional)</span>
      </label>
      <input
        id="lc-skills-alias"
        type="text"
        value={alias}
        spellCheck={false}
        placeholder="e.g. my-team-skills, platform-skills"
        onChange={(event) => setAlias(event.target.value)}
        style={textFieldStyle()}
      />
      <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 4 }}>
        Separate several with commas, most specific first &mdash; a squad, a department, everyone.
        The first is the one a search uses when it is not told which. Up to 8. Lowercase letters,
        digits, <code style={{ fontFamily: monospace }}>. _ - +</code>, no spaces &mdash; and{' '}
        <strong>exactly the same names on every colleague&rsquo;s machine</strong>, or they search
        a pool nobody publishes to.
      </span>
      {aliasError !== undefined && (
        <span role="alert" style={{ display: 'block', color: colors.error, fontSize: fs(11), marginTop: 4 }}>
          {aliasError}
        </span>
      )}

      {/*
        Two separate acts, and the labels say which is which.

        "Save alias" was doing double duty in people's heads: naming the pool and sending skills
        to it are different things, and only the second moves any data. Step numbers make the
        order explicit, because the second cannot work before the first.
      */}
      <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          type="button"
          style={secondaryButtonStyle()}
          {...disabledWhen([aliasError !== undefined, 'Fix the name shown above first.'], [!unsaved, 'Nothing has changed since the last save.'])}
          onClick={() => props.onSaveAliases(parseAliases(alias))}
        >
          {unsaved ? '1. Save these names' : '1. Names saved'}
        </button>
        <button
          type="button"
          style={primaryButtonStyle(aliases.length === 0)}
          {...disabledWhen([aliases.length === 0, 'Save a team pool name first (step 1).'], [props.publishing === true, 'Sending is already running.'], { enabledTitle: 'Sends skills that are new or edited since the team last got them; unchanged ones are left as they are' })}
          onClick={() => props.onPublish(keepPrivate)}
        >
          {props.publishing === true ? 'Sending…' : '2. Send new and changed skills to the team'}
        </button>
        <button
          type="button"
          style={secondaryButtonStyle()}
          {...disabledWhen([aliases.length === 0, 'Save a team pool name first (step 1).'], [props.publishing === true, 'Sending is already running.'], { enabledTitle: `Embeds and sends all ${String(sendCount)} ticked skill(s) again, changed or not - only needed if the pool looks wrong` })}
          onClick={() => props.onPublish(keepPrivate, true)}
        >
          Send all again
        </button>
      </div>

      {/*
        Which skills go. Asked for: "user should be able to select which skills should go, as some
        skills he can keep for himself". Saved as ticked, so the choice holds for every later Send;
        a skill kept private that an earlier Send put in the pool is taken back by the next one.
      */}
      {skillNames.length > 0 && (
        <details style={{ marginTop: 10 }} open={keepPrivate.length > 0}>
          <summary style={{ cursor: 'pointer', fontSize: fs(12) }}>
            Choose which skills to send ({String(sendCount)} of {String(skillNames.length)})
          </summary>
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '4px 0 6px' }}>
            Untick a skill to keep it to yourself. The choice is remembered; a skill you untick after sending it is
            taken back from the pool the next time you send.
          </p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
            <button type="button" style={secondaryButtonStyle()} {...disabledWhen([keepPrivate.length === 0, 'Every skill is already ticked.'])} onClick={() => choose([])}>
              Send all
            </button>
            <button type="button" style={secondaryButtonStyle()} {...disabledWhen([sendCount === 0, 'No skill is ticked.'])} onClick={() => choose(skillNames)}>
              Keep all to myself
            </button>
          </div>
          {skillNames.map((name) => (
            <label key={name} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!keepPrivate.includes(name)}
                onChange={(event) =>
                  choose(event.target.checked ? keepPrivate.filter((each) => each !== name) : [...keepPrivate, name])
                }
              />
              <span style={{ fontFamily: monospace, fontSize: fs(12) }}>{name}</span>
              {keepPrivate.includes(name) && <span style={{ color: colors.muted, fontSize: fs(11) }}>kept to yourself</span>}
            </label>
          ))}
        </details>
      )}

      {/*
        Taking it back is as much a part of publishing as sending it, and there was no way to.

        Confirmed inline rather than done on the first click: this is the one control here that
        removes something other people can see.
      */}
      <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {confirmingClear ? (
          <>
            <span style={{ fontSize: fs(11) }}>Remove every skill you have published?</span>
            <button
              type="button"
              style={primaryButtonStyle(false)}
              onClick={() => {
                setConfirmingClear(false)
                props.onClear()
              }}
            >
              Remove them
            </button>
            <button type="button" style={secondaryButtonStyle()} onClick={() => setConfirmingClear(false)}>
              Keep them
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              style={secondaryButtonStyle()}
              {...disabledWhen([aliases.length === 0, 'Save a team pool name first (step 1).'], [props.publishing === true, 'Sending is already running.'])}
              onClick={() => setConfirmingClear(true)}
            >
              Remove mine from the pool
            </button>
            <span style={{ color: colors.muted, fontSize: fs(11) }}>
              Only your own copies. Colleagues publish to their own collections, so this cannot
              reach theirs.
            </span>
          </>
        )}
      </div>

      <IndexingProgress progress={props.progress} onStop={props.onStop} />

      {props.result?.error !== undefined && (
        <span style={{ display: 'block', color: colors.error, fontSize: fs(11), marginTop: 6 }}>
          {props.result.error}
        </span>
      )}
      {props.result?.error === undefined && props.result?.cleared !== undefined && (
        <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 6 }}>
          {`Removed ${String(props.result.cleared)} published skill(s).`}
        </span>
      )}
      {props.result?.error === undefined &&
        props.result?.cleared === undefined &&
        props.result?.count !== undefined && (
          <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginTop: 6 }}>
            {props.result.count === 0 && (props.result.unchanged ?? 0) > 0
              ? `Nothing new to send: all ${String(props.result.unchanged)} skill(s) are already in "${props.result.collection ?? ''}" as they are here. `
              : `Sent ${String(props.result.count)} new or changed skill(s) to "${props.result.collection ?? ''}"${(props.result.unchanged ?? 0) > 0 ? `; ${String(props.result.unchanged)} already up to date` : ''}. `}
            {props.result.modelChanged === true ? 'All were sent because the embedding model changed since the last send. ' : ''}
            {props.result.withdrawn !== undefined && props.result.withdrawn > 0
              ? `Took back ${String(props.result.withdrawn)} you now keep to yourself. `
              : ''}
            Sending again replaces your own copies and never touches anyone else&rsquo;s.
            {props.result.sent !== undefined && props.result.sent.length > 0 && (
              <span style={{ display: 'block', marginTop: 4 }}>
                {`Sent: ${props.result.sent
                  .slice(0, 40)
                  .map((each) => `${each.name} (${SEND_REASON[each.reason] ?? each.reason})`)
                  .join(', ')}${props.result.sent.length > 40 ? `, and ${String(props.result.sent.length - 40)} more` : ''}.`}
              </span>
            )}
            {props.result.poolNote !== undefined && (
              <span style={{ display: 'block', marginTop: 4, color: colors.warning }}>{props.result.poolNote}</span>
            )}
          </span>
        )}

      {/*
        A live check against the collection, not a memory of the last publish — a skill sent a
        minute ago and edited since should not still read as "indexed". Same reasoning §12e gives
        for checking locality against the filesystem rather than trusting a stored label.

        Covers every currently loaded skill, matching what "Send my skills to the team" actually
        sends — including ones brought in from a bucket. It used to exclude those, on the
        reasoning that "indexed" should mean "you authored it"; but publish was never given that
        restriction, so a skill living entirely in a synced folder could be genuinely published
        and still show as structurally uncheckable here. Narrow both together, or neither.
      */}
      <div style={{ marginTop: 14, borderTop: `1px solid ${colors.border}`, paddingTop: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: fs(12) }}>Skills in the index</strong>
          <button
            type="button"
            style={secondaryButtonStyle()}
            {...disabledWhen([aliases.length === 0, 'Save a team pool name first (step 1).'], [props.statusLoading === true, 'Checking already.'])}
            onClick={props.onRefreshStatus}
          >
            {props.statusLoading === true ? 'Checking…' : 'Check status'}
          </button>
        </div>
        {props.statusError !== undefined && (
          <span style={{ display: 'block', color: colors.error, fontSize: fs(11) }}>{props.statusError}</span>
        )}
        {props.statusError === undefined &&
          props.status !== undefined &&
          (props.status.length === 0 ? (
            <p style={{ color: colors.muted, fontSize: fs(11), margin: 0 }}>None loaded.</p>
          ) : (
            <div>
              {props.status.map((entry) => (
                <div
                  key={entry.name}
                  style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '3px 0' }}
                >
                  {/*
                    Colour is never the only signal — the word beside it carries the same fact,
                    for anyone who cannot tell the dots apart.
                  */}
                  <span
                    aria-hidden
                    title={STATUS_WORDS[entry.state]}
                    style={{
                      display: 'inline-block',
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      background:
                        entry.state === 'indexed' ? colors.accent : entry.state === 'private' ? colors.muted : colors.error,
                      flexShrink: 0,
                    }}
                  />
                  <span style={{ fontFamily: monospace, fontSize: fs(12) }}>{entry.name}</span>
                  <span style={{ color: colors.muted, fontSize: fs(11) }}>{STATUS_WORDS[entry.state]}</span>
                </div>
              ))}
            </div>
          ))}
      </div>

      {/*
        The other side of the question. Everything above is "did mine get there"; this is "can
        this machine see the team's", which is the one a colleague has to answer on *their*
        machine when they say they cannot see yours. It runs the assistant's own tool and says,
        per name, whose skills came back — or exactly which setting is missing.
      */}
      {props.onProbe !== undefined && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${colors.border}`, paddingTop: 10 }}>
          <strong style={{ fontSize: fs(12) }}>Test team search</strong>
          <IndexProbe
            target="teamSkills"
            label="Search the team's skills"
            hint="Runs the same search the assistant uses, and says whose skills each name returns."
            running={props.probe?.running === true}
            result={props.probe?.result}
            onProbe={props.onProbe}
            onClear={() => props.onClearProbe?.()}
          />
        </div>
      )}
    </Panel>
  )
}

/** One wording per state, shared by the dot's tooltip and the text beside it. */
const STATUS_WORDS: Record<TeamSkillState, string> = {
  indexed: 'indexed',
  stale: 'changed since sent — send again',
  missing: 'not sent',
  private: 'kept to yourself',
  withdraw: 'kept to yourself, but an earlier copy is in the pool — send again to take it back',
}

export function SkillsTab(props: SkillsTabProps): ReactElement {
  const [confirming, setConfirming] = useState<string | undefined>(undefined)

  const standing = props.skills.find((skill) => skill.always === true)
  return (
    <div style={{ padding: 12, overflowY: 'auto', fontFamily, fontSize: fs(13), color: colors.foreground }}>
      <h3 style={{ margin: '0 0 4px' }}>Skills</h3>
      <p style={{ color: colors.muted, fontSize: fs(11), marginTop: 0 }}>
        Notes the assistant keeps about this workspace — internal libraries, conventions, anything
        you would otherwise explain again each time. Tell it something durable and it will offer to
        record one; you approve the text before it is written.
      </p>

      {/*
        Each part of the tab is a panel, and the list — the part people come here for — is open.
        Asked for directly: the tab had grown into one long column of unrelated sections.
      */}
      <Panel
        id="skills.list"
        title="Your skills"
        summary={`${String(props.skills.length)} skill${props.skills.length === 1 ? '' : 's'}${
          props.issues.length > 0 ? `, ${String(props.issues.length)} not loaded` : ''
        }`}
        defaultOpen
      >
      <p style={{ color: colors.muted, fontSize: fs(11), marginTop: 0 }}>
        Only each <strong>description</strong> below is loaded into every conversation. The bodies are
        read on demand, so a long skill costs nothing until it is relevant.
        {props.skillsDir !== undefined && (
          <>
            {' '}
            They are plain markdown in <code style={{ fontFamily: monospace }}>{props.skillsDir}</code>, so
            they land in git and can be reviewed like any other file.
          </>
        )}
      </p>

      {/*
        Shown rather than only logged. A skill that is silently not offered is impossible to
        diagnose from the chat — the same reasoning as refused Python tools.
      */}
      <DismissableProblems
        title="Not loaded"
        problems={props.issues.map((issue) => `${issue.filePath} — ${issue.detail}`)}
      />

      <SkillList {...props} confirming={confirming} setConfirming={setConfirming} />
      </Panel>

      {/*
        The standing instructions, given their own panel.

        A skill with `always: true` behaves differently from every other one — its whole body is in
        every request rather than its description — and the flag is a line of frontmatter that
        silently does nothing when mistyped. Neither of those should be discoverable only by
        reading the source, so the tab states which skill it is, or offers to create it.
      */}
      {/*
        Codebase instructions come first because they rank first: written for this one codebase,
        they are what every chat on it is told, ahead of standing instructions that may come from a
        team bucket and apply everywhere. Kept outside the repository, so a cloned repository cannot
        write them.
      */}
      {props.onOpenCodebaseInstructions !== undefined && (
        <Panel id="skills.codebase" title="Codebase instructions">
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
            Instructions for <strong>this codebase</strong>, given to every chat on it before the
            standing instructions below - where the two disagree, these win, and what you say in a chat
            wins over both. Kept on this machine, not in the repository. Paid for on every request, so
            keep them short.
          </p>
          <button type="button" style={secondaryButtonStyle()} onClick={props.onOpenCodebaseInstructions}>
            Edit codebase instructions
          </button>
        </Panel>
      )}

      <Panel id="skills.standing" title="Standing instructions" summary={standing?.name ?? 'None'}>
        {standing === undefined ? (
          <>
            <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
              One skill can be included in <strong>every</strong> session, in full, rather than
              offered by name — for the things you would otherwise repeat at the start of each
              conversation. It is paid for on every request, so keep it short.
            </p>
            <button type="button" style={secondaryButtonStyle()} onClick={props.onOpenStandingSkill}>
              Create standing instructions
            </button>
          </>
        ) : (
          <>
            <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
              <strong>{standing.name}</strong> is included in every session, in full. Remove{' '}
              <code style={{ fontFamily: monospace }}>always: true</code> from its frontmatter to make
              it an ordinary skill again.
            </p>
            <button type="button" style={secondaryButtonStyle()} onClick={props.onOpenStandingSkill}>
              Edit standing instructions
            </button>
          </>
        )}
      </Panel>

      {/*
        Moved to Settings → Project with the other shared names: an alias, an index prefix and a
        project name are one decision about how this machine appears to the team, and were spread
        across three tabs. The per-skill "sent / changed" marks below still read its status.
      */}
      <p style={{ color: colors.muted, fontSize: fs(11), margin: '8px 0' }}>
        Sharing skills with the team — the shared names, sending, and checking what colleagues can
        see — is in <strong>Settings → Project → Team skills</strong>.
      </p>

      <Panel id="skills.index" title="Index and search" summary={props.indexing ? 'Reindexing…' : props.indexResult}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <button type="button" style={secondaryButtonStyle()} {...disabledWhen([props.indexing, 'Reindexing already.'])} onClick={props.onReindex}>
          {props.indexing ? 'Reindexing…' : 'Reindex skills'}
        </button>
        {/* Scoped to skills: the collection is shared with tool documentation. */}
        <button
          type="button"
          style={secondaryButtonStyle()}
          {...disabledWhen([props.indexing, 'Reindexing - wait for it to finish.'], { enabledTitle: 'Removes skill entries from the documentation index. Tools are left alone.' })}
          onClick={props.onClearIndex}
        >
          Clear skill entries
        </button>
        <span style={{ color: colors.muted, fontSize: fs(11) }}>
          {props.indexResult ??
            'Reindexed automatically a few seconds after any change. This forces it now, for skills only.'}
        </span>
      </div>
      <IndexingProgress progress={props.indexProgress} onStop={props.onStopIndexing} />

      {/*
        Here as well as in Search, because this is where you are when you wonder whether a skill
        you just wrote can actually be found.
      */}
      <IndexProbe
        target="docs"
        label="Search indexed tools and skills"
        hint="Runs the same lookup the assistant uses to find a skill. Covers tool documentation too - they share one index."
        running={props.probe.running}
        result={props.probe.result}
        onProbe={props.onProbe}
        onClear={props.onClearProbe}
      />
      </Panel>

      {props.s3 !== undefined && (
        <Panel
          id="skills.bucket"
          title="S3 bucket"
          summary={props.s3.mirrors.some((mirror) => mirror.enabled === true) ? 'In use' : 'Not used'}
        >
          <S3Section {...props.s3} kind="skills" manageConnections />
          {props.migrate !== undefined && <MigrateFolder {...props.migrate} kind="skills" />}
        </Panel>
      )}

      {props.openCodeSkillDirs !== undefined && props.openCodeSkillDirs.length > 0 && props.transport !== undefined && (
        <Panel id="skills.opencode" title="Your OpenCode skills" summary={`${String(props.skills.filter((skill) => skill.openCode === true).length)} found, read-only`}>
          <OpenCodeSkills dirs={props.openCodeSkillDirs} count={props.skills.filter((skill) => skill.openCode === true).length} transport={props.transport} />
        </Panel>
      )}

      <Panel id="skills.folders" title="Folders" summary={props.skillsDir}>
        <FolderListEditor
          primary={props.configuredDir}
          primaryPlaceholder={props.skillsDir ?? '.lightcode/skills'}
          primaryLabel="Where new skills are saved"
          primaryHint="Leave blank for .lightcode/skills in the workspace. Creating, editing and deleting all happen here. Folders to read skills from without changing them are under Read-only skills."
          extras={props.extraDirs}
          extrasLabel="Also read skills from"
          extrasHint="Edited under Read-only skills."
          hideExtras={props.transport !== undefined}
          onSave={(dir, extras) => props.onSaveDirs(dir, props.transport !== undefined ? undefined : extras)}
        />
      </Panel>
      {props.transport !== undefined && (
        <Panel id="skills.readonly" title="Read-only skills" summary="Folders and indexes your agent reads but nobody here changes">
          <ReadOnlySkillsSection transport={props.transport} />
        </Panel>
      )}
    </div>
  )
}

/**
 * Fire Open Code: the user's own OpenCode skills. They already work here - found with search_docs like any skill - and
 * stay exactly as they are; copying one in makes it a Light Code skill (editable with write_skill, shareable). Copied,
 * never moved: the confirmation names every skill first, and a name already in Light Code is left alone.
 */
export function OpenCodeSkills(props: { dirs: string[]; count: number; transport: NonNullable<SkillsTabProps['transport']> }): ReactElement {
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ color: colors.muted, fontSize: fs(12) }}>
        {props.count === 0 ? 'No skills in these folders yet' : `${String(props.count)} skill${props.count === 1 ? '' : 's'}`} - found with search like
        any skill, and never changed here:
        {props.dirs.map((dir) => (
          <div key={dir}>
            <code style={{ fontFamily: monospace }}>{dir}</code>
          </div>
        ))}
      </div>
      <div style={{ color: colors.muted, fontSize: fs(12) }}>
        Copy them into Light Code to edit them the Light Code way and share them. Your OpenCode skills stay as they are.
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={secondaryButtonStyle()} {...disabledWhen([props.count === 0, 'There are no OpenCode skills to copy.'], { enabledTitle: 'Copies them into your personal skills: only you get them.' })} onClick={() => props.transport.post({ type: 'adoptOpenCodeSkills', audience: 'me' } satisfies UiToHostMessage)}>
          Copy into my skills (only me)
        </button>
        <button type="button" style={secondaryButtonStyle()} {...disabledWhen([props.count === 0, 'There are no OpenCode skills to copy.'], { enabledTitle: 'Copies them where new skills are saved, shared with the team as a new skill would be.' })} onClick={() => props.transport.post({ type: 'adoptOpenCodeSkills', audience: 'team' } satisfies UiToHostMessage)}>
          Copy for the team
        </button>
      </div>
    </div>
  )
}

/**
 * The skill list itself, split out of `SkillsTab` so it can sit inside a panel without the tab's
 * body becoming one function several hundred lines long.
 */
function SkillList(
  props: SkillsTabProps & { confirming: string | undefined; setConfirming: (name: string | undefined) => void },
): ReactElement {
  const { confirming, setConfirming } = props
  return (
      <div style={{ marginTop: 14 }}>
        {props.skills.length === 0 ? (
          <p style={{ color: colors.muted, fontSize: fs(12) }}>
            {props.skillsDir === undefined
              ? 'Open a folder — skills belong to a workspace.'
              : 'None yet. Explain something about this codebase and the assistant will offer to record it.'}
          </p>
        ) : (
          props.skills.map((skill) => {
            /*
              From the last "Check status" run in Project → Team skills, not a live call per row — this
              list can be long, and a network round trip per skill on every render is not a cost
              anyone asked to pay. So it reflects the most recent check rather than the instant,
              the same way the dedicated status list does; re-run Check status to refresh it.
            */
            // Current only: a skill changed since it was sent is not what colleagues are reading.
            const teamIndexed = props.team.status?.find((entry) => entry.name === skill.name)?.state === 'indexed'
            return (
            <div key={skill.name} style={{ padding: '8px 0', borderBottom: `1px solid ${colors.border}` }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
                <strong style={{ fontFamily: monospace, fontSize: fs(12) }}>{skill.name}</strong>
                {/*
                  Marked rather than hidden. A skill from a shared folder behaves identically
                  in conversation, so the only place the difference shows is here — and the
                  Remove button being absent needs an explanation beside it.
                */}
                {skill.personal === true ? (
                  <span style={{ ...badgeStyle(), fontSize: fs(9) }} title={`Kept to yourself: ${skill.sourceDir ?? ''} - used in every project on this computer, never uploaded or committed`}>
                    only you
                  </span>
                ) : (
                  skill.sourceDir !== undefined && props.skillsDir !== undefined && skill.sourceDir !== props.skillsDir && (
                    <span style={{ ...badgeStyle(), fontSize: fs(9) }} title={`Read-only, from ${skill.sourceDir}`}>
                      shared
                    </span>
                  )
                )}
                {/*
                  Positive-only: absence means "not confirmed indexed", which covers both "never
                  published" and "not checked yet" — and a row of red crosses on a list nobody has
                  checked would read as a report rather than as what it is.
                */}
                {teamIndexed && (
                  <span
                    title="In the team index, as of the last status check"
                    style={{ display: 'inline-flex', color: colors.accent }}
                  >
                    <CheckIcon size={12} />
                  </span>
                )}
                <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
                  {/*
                    Offered for shared skills too. Reading one is how you find out what the
                    assistant has been told about your codebase, and that is worth having
                    whether or not you may edit it.
                  */}
                  <button
                    type="button"
                    style={secondaryButtonStyle()}
                    title="Open this skill in an editor tab"
                    onClick={() => props.onOpenFile(skill.filePath)}
                  >
                    Open
                  </button>
                  {skill.personal === true || skill.sourceDir === undefined || props.skillsDir === undefined || skill.sourceDir === props.skillsDir ? (
                    <button type="button" style={secondaryButtonStyle()} onClick={() => setConfirming(skill.name)}>
                      Remove
                    </button>
                  ) : skill.bucket !== undefined ? (
                    /*
                      A bucket skill is read-only *on disk* and deletable in the bucket, which is
                      not the same thing — and saying only "read-only" is what left somebody with
                      no way to remove a skill at all. The reason is shown when it genuinely
                      cannot be deleted, so the absence of a button is explained rather than
                      merely observed.
                    */
                    skill.bucket.canDelete && props.onPreviewBucketDelete !== undefined ? (
                      <button
                        type="button"
                        style={secondaryButtonStyle()}
                        title={`Delete this skill from ${skill.bucket.label}, for everyone`}
                        onClick={() =>
                          props.onPreviewBucketDelete?.(skill.name, skill.sourceDir ?? '')
                        }
                      >
                        Delete from bucket
                      </button>
                    ) : (
                      <span style={{ color: colors.muted, fontSize: fs(10) }}>
                        {skill.bucket.reason ?? 'read-only'}
                      </span>
                    )
                  ) : (
                    <span style={{ color: colors.muted, fontSize: fs(10) }}>read-only</span>
                  )}
                </span>
              </div>
              <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 2 }}>{skill.description}</div>
              {props.transport !== undefined && (
                <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 4 }}>
                  <DeleteEverywhere transport={props.transport} kind="skill" name={skill.name} />
                </div>
              )}
              {props.transport !== undefined && (
                <SkillPicturesPanel
                  transport={props.transport}
                  skill={skill.name}
                  canAdd={skill.openCode !== true && (skill.personal === true || skill.sourceDir === undefined || props.skillsDir === undefined || skill.sourceDir === props.skillsDir)}
                  whyNot={skill.bucket !== undefined ? `This is the copy of a skill kept in ${skill.bucket.label} - pictures are added where it is written.` : undefined}
                />
              )}
              {(skill.author !== undefined || skill.project !== undefined || skill.version !== undefined) && (
                <div style={{ color: colors.muted, fontSize: fs(10), marginTop: 2 }}>
                  {[
                    skill.project !== undefined ? `project ${skill.project}` : undefined,
                    skill.author !== undefined ? `by ${skill.author}` : undefined,
                    skill.version !== undefined ? `v${String(skill.version)}` : undefined,
                    skill.updated !== undefined ? `updated ${skill.updated.replace('T', ' ').replace('Z', ' UTC')}` : undefined,
                  ]
                    .filter((part): part is string => part !== undefined)
                    .join(' · ')}
                </div>
              )}
              <div style={{ color: colors.muted, fontSize: fs(10), fontFamily: monospace, marginTop: 2 }}>
                {skill.filePath}
              </div>

              {props.onSaveSkillDefaults !== undefined && (
                <SkillDefaultsEditor
                  skill={skill.name}
                  placeholders={skill.placeholders ?? []}
                  values={props.skillDefaults?.[skill.name] ?? {}}
                  onSave={(values) => props.onSaveSkillDefaults?.(skill.name, values)}
                />
              )}

              {/*
                The pictures, shown on demand.

                Names arrive with the skill and the bytes do not, so opening one is a request.
                That keeps the common case — a list of skills nobody is inspecting — free, and
                it is the same reason the diagram is a `data:` URI rather than a served file:
                the webview's policy allows that and nothing else.
              */}
              {(skill.images ?? []).length > 0 && (
                <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {(skill.images ?? []).map((image) => {
                    const key = `${skill.name}/${image}`
                    const loaded = props.skillImages?.[key]
                    return (
                      <div key={key}>
                        {loaded?.dataUri === undefined ? (
                          <button
                            type="button"
                            style={secondaryButtonStyle()}
                            onClick={() => props.onRequestSkillImage?.(skill.name, image)}
                          >
                            {loaded?.problem === undefined ? `Show ${image}` : `Retry ${image}`}
                          </button>
                        ) : (
                          <figure style={{ margin: 0 }}>
                            <img
                              src={loaded.dataUri}
                              alt={image}
                              /* Bounded, because a screenshot is often far wider than this panel. */
                              style={{
                                maxWidth: '100%',
                                borderRadius: 4,
                                border: `1px solid ${colors.border}`,
                                display: 'block',
                              }}
                            />
                            <figcaption
                              style={{ color: colors.muted, fontSize: fs(11), marginTop: 2, fontFamily: monospace }}
                            >
                              {image}
                            </figcaption>
                          </figure>
                        )}
                        {loaded?.problem !== undefined && (
                          <div style={{ color: colors.error, fontSize: fs(11) }}>{loaded.problem}</div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/*
                Reference files: named, with no way to open one from here.

                Deliberate — see the prop. The point of listing them is that a skill carrying a
                template should not look identical to one that does not, which is the whole
                difference between "why does it not know about the form" and "there it is".
              */}
              {(skill.files ?? []).length > 0 && (
                <div style={{ marginTop: 6, fontSize: fs(11), color: colors.muted }}>
                  <span>Reference files: </span>
                  <span style={{ fontFamily: monospace }}>{(skill.files ?? []).join(', ')}</span>
                </div>
              )}

              {/*
                The bucket confirmation, showing the literal objects.

                Invariant 8 applied to a delete: a count is a description of what is about to
                happen, and the keys are the thing itself. It also says who else this reaches,
                because that is the part that makes this different from removing a local file -
                somebody reading "Delete?" has no way to know a colleague loses it too.
              */}
              {props.bucketDeletePlan?.name === skill.name && (
                <div
                  style={{
                    marginTop: 6,
                    padding: 8,
                    border: `1px solid ${colors.error}`,
                    borderRadius: 4,
                    fontSize: fs(12),
                  }}
                >
                  {props.bucketDeletePlan.error !== undefined ? (
                    <>
                      <div style={{ color: colors.error }}>{props.bucketDeletePlan.error}</div>
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), marginTop: 6 }}
                        onClick={() => props.onCancelBucketDelete?.()}
                      >
                        Close
                      </button>
                    </>
                  ) : props.bucketDeletePlan.keys.length === 0 ? (
                    <>
                      {/* A real answer, not a failure: somebody may already have removed it. */}
                      <div>
                        Nothing for &quot;{skill.name}&quot; is in {props.bucketDeletePlan.label} any
                        more. The local copy will go when you close this.
                      </div>
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), marginTop: 6 }}
                        onClick={() => props.onCancelBucketDelete?.()}
                      >
                        Close
                      </button>
                    </>
                  ) : (
                    <>
                      <div style={{ fontWeight: 600 }}>
                        Delete {props.bucketDeletePlan.keys.length} object(s) from{' '}
                        {props.bucketDeletePlan.label}?
                      </div>
                      <div style={{ color: colors.muted, marginTop: 2 }}>
                        This removes it from the bucket for everyone who syncs it, and it cannot be
                        undone from here. Your local copy goes too.
                      </div>
                      <ul
                        style={{
                          margin: '6px 0 0 0',
                          padding: '0 0 0 16px',
                          fontFamily: monospace,
                          fontSize: fs(11),
                          maxHeight: 160,
                          overflowY: 'auto',
                        }}
                      >
                        {props.bucketDeletePlan.keys.map((key) => (
                          <li key={key}>{key}</li>
                        ))}
                      </ul>
                      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                        <button
                          type="button"
                          style={{ ...primaryButtonStyle(false), background: colors.error }}
                          onClick={() => {
                            // The keys that were shown, not a fresh listing - so what runs is what
                            // was on screen. See `s3/remove.ts`.
                            props.onDeleteFromBucket?.(
                              skill.name,
                              props.bucketDeletePlan?.sourceDir ?? '',
                              props.bucketDeletePlan?.keys ?? [],
                            )
                            props.onCancelBucketDelete?.()
                          }}
                        >
                          Delete from bucket
                        </button>
                        <button
                          type="button"
                          style={secondaryButtonStyle()}
                          onClick={() => props.onCancelBucketDelete?.()}
                        >
                          Keep
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {confirming === skill.name && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: fs(12) }}>
                  <span>Delete this skill file?</span>
                  <button
                    type="button"
                    style={primaryButtonStyle(false)}
                    onClick={() => {
                      props.onDelete(skill.name)
                      setConfirming(undefined)
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" style={secondaryButtonStyle()} onClick={() => setConfirming(undefined)}>
                    Keep
                  </button>
                </div>
              )}
            </div>
            )
          })
        )}
      </div>
  )
}
