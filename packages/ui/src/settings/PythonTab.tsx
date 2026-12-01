import type { PythonEnvVariable, PythonSettings, PythonStatus } from '@light-code/core/browser'
import { useEffect, useState, type ReactElement } from 'react'

import { CheckTeamTools } from './CheckTeamTools.js'
import {
  colors,
  fontFamily,
  labelStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  textFieldStyle,
  fs,
} from '../theme.js'
import { Select } from '../Select.js'
import { PathField, type BrowseRequest } from './PathField.js'
import { MigrateFolder, type MigrateFolderProps } from './MigrateFolder.js'
import { S3Section, type S3SectionProps } from './S3Section.js'
import { DeleteEverywhere } from './DeleteEverywhere.js'
import type { Transport } from '@light-code/core/browser'
import { Panel } from './Panel.js'
import { SecretInput } from './CredentialPicker.js'

const monospace = 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))'

export interface PythonTabProps {
  /** Reads the same connections the Skills tab manages; no editing here on purpose. */
  s3?: Omit<S3SectionProps, 'kind' | 'manageConnections'> | undefined
  /** Copying tools in from a folder that used to hold them. See `MigrateFolder`. */
  migrate?: Omit<MigrateFolderProps, 'kind'> | undefined
  status: PythonStatus | undefined
  /** What is saved in config — the source for these fields. See the `python` message. */
  settings: PythonSettings | undefined
  onBrowse: (request: BrowseRequest) => void
  pickedPath: { purpose: string; path: string } | undefined
  onSave: (settings: {
    dynamicTools: 'off' | 'on'
    uvPath: string
    toolsDir: string
    venvPath: string
    interpreterPath: string
    libraryFolders: string[]
    bannedCalls: string[]
    timeoutSeconds: number
    indexUrl: string
    offline: boolean
    /**
     * Every variable, always — which is what makes removing one possible.
     *
     * A secret with no `value` means "keep what is stored": the form was never shown it, so it
     * has nothing to send back and must not be read as clearing it.
     */
    env: { name: string; value?: string; secret: boolean }[]
  }) => void
  /** Opens a tool's source in an editor tab, which is where editing belongs. */
  onOpenFile: (path: string) => void
  /**
   * Which provider writes tool source, and what there is to choose from.
   *
   * Here rather than in Providers because it is a decision about *making tools* — the question
   * arrives while you are setting this up, not while you are managing credentials.
   */
  programming?: {
    profiles: { id: string; label: string }[]
    selectedId: string | undefined
    onSelect: (id: string) => void
  }
  /** Names the exact file: two folders can hold one name, and only one row was clicked. */
  onDeleteTool: (name: string, filePath: string) => void
  /** For "Delete everywhere", which talks to the host itself. Absent: not offered. */
  transport?: Transport | undefined
  /**
   * Hides the version of a bucket tool on offer now, deleting nothing. The only honest "remove"
   * for a copy the next sync would bring straight back. Absent: the button is not shown.
   */
  onDeclineTool?: ((name: string) => void) | undefined
  /** Undoes a decline. Absent on a host that does not offer it; the button is then not shown. */
  onRestoreTool?: ((name: string) => void) | undefined
  /** Re-pins a tool the user has edited by hand — see the hash pin in `registry.ts`. */
  onApproveTool: (name: string) => void
}

/**
 * A variable as this form holds it.
 *
 * `value` is always a string here even for a secret, where it starts empty and means "unchanged".
 * Modelling it as optional would put the "did the user type something" question in two places —
 * the field and the flag — which is the drift this project keeps paying for.
 */
interface EnvRow {
  name: string
  value: string
  secret: boolean
  /** Whether storage already holds a value, so the box can say "Set — replace?" honestly. */
  hasValue: boolean
}

function toRow(variable: PythonEnvVariable): EnvRow {
  return {
    name: variable.name,
    value: variable.secret ? '' : (variable.value ?? ''),
    secret: variable.secret,
    hasValue: variable.hasValue === true,
  }
}

/**
 * Dynamic Python tools.
 *
 * The tab exists as much to *explain* the feature as to configure it. This is the one place
 * where the model writes code that later runs, so the panel states what that means, shows
 * exactly which tools are registered and where their source lives, and reports loudly when a
 * tool was refused — a quietly shorter tool list teaches nobody anything.
 */
export function PythonTab(props: PythonTabProps): ReactElement {
  const status = props.status
  const [confirming, setConfirming] = useState<string | undefined>(undefined)
  const [venvPath, setVenvPath] = useState('')
  const [interpreterPath, setInterpreterPath] = useState('')
  const [libraryFolders, setLibraryFolders] = useState('')
  const [bannedCalls, setBannedCalls] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [uvPath, setUvPath] = useState('')
  const [toolsDir, setToolsDir] = useState('')
  const [timeout, setTimeoutSeconds] = useState('30')
  const [indexUrl, setIndexUrl] = useState('')
  const [offline, setOffline] = useState(false)
  const [envVars, setEnvVars] = useState<EnvRow[]>([])
  const [saved, setSaved] = useState(false)

  // Routed by purpose, not by focus: the native dialog takes focus while it is open.
  useEffect(() => {
    if (props.pickedPath?.purpose === 'python.uvPath') setUvPath(props.pickedPath.path)
    if (props.pickedPath?.purpose === 'python.toolsDir') setToolsDir(props.pickedPath.path)
    if (props.pickedPath?.purpose === 'python.venvPath') setVenvPath(props.pickedPath.path)
    if (props.pickedPath?.purpose === 'python.interpreterPath')
      setInterpreterPath(props.pickedPath.path)
  }, [props.pickedPath])

  /*
   * Every field is resynced from the saved settings, not just the toggle.
   *
   * Only `enabled` was, so re-opening the tab showed blank boxes for values that were saved —
   * which reads as "nothing persisted", and would have quietly cleared them on the next save
   * from those empty fields. The resolved status stays as the *placeholder*: it reports which
   * interpreter won, which is usually not the one that was typed.
   */
  useEffect(() => {
    const saved = props.settings
    if (saved === undefined) return
    setEnabled(saved.dynamicTools === 'on')
    setUvPath(saved.uvPath ?? '')
    setToolsDir(saved.toolsDir ?? '')
    setVenvPath(saved.venvPath ?? '')
    setInterpreterPath(saved.interpreterPath ?? '')
    setLibraryFolders((saved.libraryFolders ?? []).join('\n'))
    setBannedCalls((saved.bannedCalls ?? []).join('\n'))
    setIndexUrl(saved.indexUrl ?? '')
    setOffline(saved.offline === true)
    setEnvVars((saved.env ?? []).map(toRow))
    setTimeoutSeconds(String(saved.timeoutSeconds ?? 30))
    // Any answer from the host supersedes an optimistic "Saved." from a previous click.
    setSaved(false)
  }, [props.settings])

  return (
    <div
      style={{ padding: 12, overflowY: 'auto', fontFamily, fontSize: fs(13), color: colors.foreground }}
    >
      <h3 style={{ margin: '0 0 4px' }}>Python tools</h3>
      <p style={{ color: colors.muted, fontSize: fs(11), marginTop: 0 }}>
        Lets the model write small Python tools and call them in the same conversation — useful for
        parsing, data wrangling, or anything needing a library that a shell command handles badly.
      </p>

      {/*
        Tools first and open: the list of what exists, what did not load and what waits for
        approval is what people come here for. Setup and the bucket are panels beside it.
      */}
      {status !== undefined && (
        <Panel
          id="python.tools"
          title="Tools"
          summary={`${String(status.tools.length)} registered${
            status.issues.some((issue) => !INFORMATIONAL.has(issue.kind))
              ? `, ${String(status.issues.filter((issue) => !INFORMATIONAL.has(issue.kind)).length)} need attention`
              : ''
          }`}
          defaultOpen
        >
          <ToolsStatus {...props} status={status} confirming={confirming} setConfirming={setConfirming} />
        </Panel>
      )}

      {props.s3 !== undefined && (
        <Panel
          id="python.bucket"
          title="S3 bucket"
          summary={props.s3.mirrors.some((mirror) => mirror.enabled === true) ? 'In use' : 'Not used'}
        >
          {/* No connection editing here: the list is the Skills tab's, one bucket edited in one place. */}
          <S3Section {...props.s3} kind="tools" />
          {props.migrate !== undefined && <MigrateFolder {...props.migrate} kind="tools" />}
        </Panel>
      )}

      <Panel id="python.setup" title="Setup" summary={enabled ? 'On' : 'Off'} defaultOpen={!enabled}>
      {/*
        Stated plainly and before the switch. Every other approval in Light Code gates
        *calling* something; this one gates the creation of code that runs later, which is a
        different kind of decision and the user deserves to be told so.
      */}
      <div
        style={{
          fontSize: fs(11),
          color: colors.muted,
          border: `1px solid ${colors.border}`,
          borderRadius: 3,
          padding: '8px 10px',
          margin: '10px 0',
          lineHeight: 1.5,
        }}
      >
        This is the sharpest feature in Light Code. Elsewhere you approve a tool <em>call</em>; here
        you approve a tool&apos;s <strong>source code</strong>, which then runs whenever the model
        uses it. Every create and update shows you the full diff first, and a file changed
        afterwards — by anything — is refused rather than loaded. Tools live in your workspace so
        they land in git and get reviewed like any other code. There is no sandbox: a tool runs with
        your privileges.
      </div>

      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          marginBottom: 12,
          cursor: 'pointer',
        }}
      >
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => setEnabled(event.target.checked)}
        />
        <span>Let the model create and run Python tools</span>
      </label>

      {enabled && (
        <>
          <PathField
            id="lc-py-uv"
            label="Path to uv"
            value={uvPath}
            placeholder={status?.uv?.path ?? 'uv (found on PATH)'}
            hint="Leave blank to use uv from PATH. uv is used because it reads a tool's inline dependency block natively, so the tool file is the only place its dependencies are declared."
            browse={{ purpose: 'python.uvPath', kind: 'file' }}
            onBrowse={props.onBrowse}
            onChange={setUvPath}
          />

          <PathField
            id="lc-py-tools"
            label="Where tools are kept"
            value={toolsDir}
            placeholder={status?.toolsDir ?? '.lightcode/tools'}
            hint="Leave blank for .lightcode/tools in the workspace, which is the safer default: a tool is code the model wrote, and keeping it in the repository means every change lands in git and gets reviewed. One folder only — each tool's approved content hash is recorded alongside it."
            browse={{ purpose: 'python.toolsDir', kind: 'folder' }}
            onBrowse={props.onBrowse}
            onChange={setToolsDir}
          />

          {/*
            The environment. Absent until now, which left "which Python is this actually using?"
            answerable only by reading the status line and unanswerable if you disagreed with it.
          */}
          <PathField
            id="lc-py-venv"
            label="Python environment"
            value={venvPath}
            placeholder={status?.venvPath ?? "the project's .venv, or one created for you"}
            hint="Leave blank to prefer the project's own .venv — that is where its internal libraries already are. Give a venv folder, or a python.exe directly, to override."
            browse={{ purpose: 'python.venvPath', kind: 'folder' }}
            onBrowse={props.onBrowse}
            onChange={setVenvPath}
          />

          {/*
            The other way to answer "which Python", and a different question from the one above.

            `venvPath` names an environment to *manage* — tool dependencies install into it. This
            names an interpreter to *borrow*, used only when uv is absent, with nothing installed
            into it because it belongs to whatever set it up. Both fields exist because both
            situations are real: a project with its own virtualenv, and an application that
            launched Light Code inside an environment it already built.
          */}
          <PathField
            id="lc-py-interpreter"
            label="Interpreter to use without uv"
            value={interpreterPath}
            placeholder={
              status?.venvSource === 'interpreter'
                ? status.venvPath || 'python'
                : 'python3, then python, from PATH'
            }
            hint="Only used when uv is not installed. Nothing is installed into it — a tool needing a package it does not already have is refused, naming the package."
            browse={{ purpose: 'python.interpreterPath', kind: 'file' }}
            onBrowse={props.onBrowse}
            onChange={setInterpreterPath}
          />

          <div style={{ marginBottom: 10 }}>
            <label htmlFor="lc-py-libraries" style={labelStyle()}>
              Library folders
            </label>
            <textarea
              id="lc-py-libraries"
              value={libraryFolders}
              rows={3}
              placeholder={'One folder per line, e.g. C:\\quant\\pricing\\bin'}
              onChange={(event) => setLibraryFolders(event.target.value)}
              style={{ ...textFieldStyle(), width: '100%', fontFamily: monospace, resize: 'vertical' }}
            />
            <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 2 }}>
              Folders holding your own Python libraries and the DLLs behind them (pricing libraries, say). The assistant
              uses them with <code>python_library</code> when you do not name a folder: added to the module path and the
              DLL search path, and every call still asks first. Works in Fire Code, and in VS Code when Fire Code is installed.
            </div>
          </div>

          <div style={{ marginBottom: 10 }}>
            <label htmlFor="lc-py-banned" style={labelStyle()}>
              Banned calls
            </label>
            <textarea
              id="lc-py-banned"
              value={bannedCalls}
              rows={3}
              placeholder={'One per line, e.g.\ncertainLib.certainFunction\nos.system\nsubprocess'}
              onChange={(event) => setBannedCalls(event.target.value)}
              style={{ ...textFieldStyle(), width: '100%', fontFamily: monospace, resize: 'vertical' }}
            />
            <div style={{ color: colors.muted, fontSize: fs(11), marginTop: 2 }}>
              Functions no Python tool may use - <code>module.function</code>, or a whole module. A tool that uses one is refused
              when it is created, changed, synced or loaded, with the line named. Aliases are followed (
              <code>import certainLib as c</code> then <code>c.certainFunction()</code>), and comments and strings do not count.
              Exported with the Python settings, so a team can share one list.
            </div>
          </div>

          {props.programming !== undefined && props.programming.profiles.length > 0 && (
            <div style={{ marginBottom: 10 }}>
              <label htmlFor="lc-py-writer" style={labelStyle()}>
                Which model writes the code
              </label>
              <Select
                id="lc-py-writer"
                value={props.programming.selectedId ?? ''}
                onChange={props.programming.onSelect}
                options={[
                  { value: '', label: 'The model you are chatting with' },
                  ...props.programming.profiles.map((profile) => ({
                    value: profile.id,
                    label: profile.label,
                  })),
                ]}
              />
              <p style={{ color: colors.muted, fontSize: fs(11), margin: '4px 0 0' }}>
                {props.programming.selectedId === undefined ||
                props.programming.selectedId === '' ? (
                  <>
                    The assistant writes the Python itself. Pick a different profile and it will
                    describe the tool instead, leaving the file to a model chosen for code.
                  </>
                ) : (
                  <>
                    The assistant describes what the tool must do and this profile writes the file.
                    You still approve the source before anything is saved, and the prompt says which
                    model produced it.
                  </>
                )}
              </p>
            </div>
          )}

          <div style={{ marginBottom: 10 }}>
            <label htmlFor="lc-py-index" style={labelStyle()}>
              Package index
            </label>
            <input
              id="lc-py-index"
              type="text"
              value={indexUrl}
              spellCheck={false}
              placeholder="https://artifactory.corp/api/pypi/pypi/simple"
              onChange={(event) => setIndexUrl(event.target.value)}
              style={{ ...textFieldStyle(), fontFamily: monospace }}
            />
            <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
              Where a tool&apos;s declared dependencies are fetched from. Point this at your
              internal mirror to make company packages installable — and to avoid reaching public
              PyPI at all.
            </span>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              marginBottom: 10,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={offline}
              onChange={(event) => setOffline(event.target.checked)}
            />
            <span style={{ fontSize: fs(12) }}>
              Offline — never fetch a package, use only what is already installed
            </span>
          </label>

          <div style={{ marginBottom: 12 }}>
            <label htmlFor="lc-py-timeout" style={labelStyle()}>
              Timeout per call (seconds)
            </label>
            <input
              id="lc-py-timeout"
              type="number"
              min={1}
              max={600}
              value={timeout}
              onChange={(event) => setTimeoutSeconds(event.target.value)}
              style={{ ...textFieldStyle(), width: 120 }}
            />
            <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
              A tool that exceeds this is stopped and its whole process tree killed, so a hang
              cannot hold up the conversation.
            </span>
          </div>

          <div style={{ marginBottom: 12 }}>
            <span style={labelStyle()}>Environment variables</span>
            <span style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginBottom: 6 }}>
              Set for every tool, every time one runs — the worker, and the commands that build the
              environment. Use them for the host, account or token a tool needs to reach an internal
              system, instead of writing those into the tool&apos;s source where they get committed
              and have to be changed in every tool at once.
            </span>

            {envVars.length === 0 && (
              <span
                style={{ display: 'block', color: colors.muted, fontSize: fs(11), marginBottom: 6 }}
              >
                None. Tools run with a minimal environment: no API keys, and nothing inherited that
                is not needed to start Python.
              </span>
            )}

            {envVars.map((row, index) => (
              <div
                key={index}
                style={{ display: 'flex', gap: 6, alignItems: 'flex-start', marginBottom: 6 }}
              >
                <input
                  type="text"
                  value={row.name}
                  spellCheck={false}
                  placeholder="API_HOST"
                  aria-label="Variable name"
                  onChange={(event) =>
                    setEnvVars((rows) =>
                      rows.map((existing, at) =>
                        at === index ? { ...existing, name: event.target.value } : existing,
                      ),
                    )
                  }
                  style={{ ...textFieldStyle(), fontFamily: monospace, flex: '0 0 34%' }}
                />
                <div style={{ flex: 1 }}>
                  {row.secret ? (
                    // A secret variable may be a saved credential (Fire Code), picked by name.
                    <SecretInput
                      value={row.value}
                      placeholder={row.hasValue ? 'Set — type to replace' : 'Value'}
                      ariaLabel="Variable value"
                      onChange={(value) =>
                        setEnvVars((rows) =>
                          rows.map((existing, at) => (at === index ? { ...existing, value } : existing)),
                        )
                      }
                      style={{ ...textFieldStyle(), fontFamily: monospace, width: '100%' }}
                    />
                  ) : (
                  <input
                    type="text"
                    value={row.value}
                    spellCheck={false}
                    placeholder="Value"
                    aria-label="Variable value"
                    onChange={(event) =>
                      setEnvVars((rows) =>
                        rows.map((existing, at) =>
                          at === index ? { ...existing, value: event.target.value } : existing,
                        ),
                      )
                    }
                    style={{ ...textFieldStyle(), fontFamily: monospace, width: '100%' }}
                  />
                  )}
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                      marginTop: 4,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={row.secret}
                      onChange={(event) =>
                        setEnvVars((rows) =>
                          rows.map((existing, at) =>
                            /*
                             * Switching either way clears the box.
                             *
                             * Becoming a secret, because what was typed is about to be written to
                             * storage and the field must stop showing it. Ceasing to be one,
                             * because the stored value is deleted on save and leaving the old text
                             * would offer to re-save a secret as a literal in the config file.
                             */
                            at === index
                              ? {
                                  ...existing,
                                  secret: event.target.checked,
                                  value: '',
                                  hasValue: false,
                                }
                              : existing,
                          ),
                        )
                      }
                    />
                    <span style={{ fontSize: fs(11), color: colors.muted }}>
                      Secret — keep the value in secret storage, never in the config file
                    </span>
                  </label>
                </div>
                <button
                  type="button"
                  style={secondaryButtonStyle()}
                  aria-label={`Remove ${row.name.length > 0 ? row.name : 'variable'}`}
                  onClick={() => setEnvVars((rows) => rows.filter((_, at) => at !== index))}
                >
                  Remove
                </button>
              </div>
            ))}

            <button
              type="button"
              style={secondaryButtonStyle()}
              onClick={() =>
                setEnvVars((rows) => [
                  ...rows,
                  { name: '', value: '', secret: false, hasValue: false },
                ])
              }
            >
              Add variable
            </button>

            {/*
              Named, because the alternative is a credential error inside somebody's tool.
              A variable declared secret with nothing stored is a state you land in by ticking the
              box and saving before typing the value, which is an easy and invisible mistake.
            */}
            {status !== undefined &&
              status.missingEnv !== undefined &&
              status.missingEnv.length > 0 && (
                <p style={{ color: colors.error, fontSize: fs(11), margin: '8px 0 0' }}>
                  No value is stored for {status.missingEnv.join(', ')}. Tools run without{' '}
                  {status.missingEnv.length > 1 ? 'those variables' : 'that variable'} until one is
                  set.
                </p>
              )}
          </div>
        </>
      )}

      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12 }}>
        <button
          type="button"
          style={primaryButtonStyle(false)}
          onClick={() => {
            const parsed = Number.parseInt(timeout, 10)
            props.onSave({
              dynamicTools: enabled ? 'on' : 'off',
              uvPath: uvPath.trim(),
              toolsDir: toolsDir.trim(),
              venvPath: venvPath.trim(),
              interpreterPath: interpreterPath.trim(),
              libraryFolders: libraryFolders.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0),
              bannedCalls: bannedCalls.split(/[\r\n,]+/).map((line) => line.trim()).filter((line) => line.length > 0),
              timeoutSeconds: Number.isFinite(parsed) ? parsed : 30,
              indexUrl: indexUrl.trim(),
              offline,
              env: envVars
                .filter((row) => row.name.trim().length > 0)
                .map((row) => ({
                  name: row.name.trim(),
                  secret: row.secret,
                  /*
                   * A blank secret box is "unchanged", not "empty".
                   *
                   * It is blank because nothing was ever put in it — a stored value cannot cross
                   * toward the UI (invariant 7) — so sending it would clear the token on every
                   * save from this tab, including saves that were about something else entirely.
                   */
                  ...(row.secret && row.value.length === 0 ? {} : { value: row.value }),
                })),
            })
            setSaved(true)
          }}
        >
          Save
        </button>
        {saved && <span style={{ fontSize: fs(11), color: colors.muted }}>Saved.</span>}
      </div>
      </Panel>
    </div>
  )
}

/**
 * Status, refused tools and registered tools — split out of `PythonTab` so it sits inside its
 * panel without the tab's body growing into one function hundreds of lines long.
 */
function ToolsStatus(
  props: PythonTabProps & {
    status: PythonStatus
    confirming: string | undefined
    setConfirming: (value: string | undefined) => void
  },
): ReactElement {
  const { status, confirming, setConfirming } = props
  return (
        <div>
          <strong style={{ fontSize: fs(12) }}>Status</strong>
          <div
            style={{
              fontSize: fs(11),
              marginTop: 4,
              color: status.ready || status.starting === true ? colors.muted : status.enabled ? colors.error : colors.muted,
            }}
          >
            {status.detail}
          </div>

          {status.enabled && props.transport !== undefined && <CheckTeamTools transport={props.transport} />}

          {status.enabled && (
            <div style={{ fontSize: fs(11), color: colors.muted, marginTop: 6, fontFamily: monospace }}>
              <div>tools: {status.toolsDir || '—'}</div>
              <div>
                venv: {status.venvPath || '—'}{' '}
                {status.venvSource === 'workspace'
                  ? `(this project's${status.venvIsUvManaged ? ', uv-managed' : ''})`
                  : status.venvSource === 'configured'
                    ? '(configured)'
                    : status.venvSource === 'created'
                      ? '(created by Light Code)'
                      : ''}
              </div>
            </div>
          )}

          {/*
            Refused tools are shown, not merely logged. A silently shorter tool list is the
            one outcome that teaches nobody anything — and a hash mismatch is either an
            attack or a mistake, both of which need saying out loud.
          */}
          {status.issues.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <strong
                style={{
                  fontSize: fs(12),
                  // Red only when something here actually needs attention.
                  color: status.issues.some((issue) => !INFORMATIONAL.has(issue.kind)) ? colors.error : colors.muted,
                }}
              >
                Not loaded
              </strong>
              {status.issues.map((issue) => {
                /*
                 * Where the file is decides what can be done about it, so it is worked out once.
                 * Only the folder this machine writes to can be deleted from; a copy in a bucket
                 * folder would be brought straight back by the next sync.
                 */
                const deletable = sameFolder(issue.filePath, status.toolsDir)
                const informational = INFORMATIONAL.has(issue.kind)
                return (
                <div key={issue.filePath} style={{ marginTop: 4 }}>
                  {/*
                    A shadowed or declined copy is not an error: the tool it shares a name with is
                    running, or you chose to hide it. Painting those red is what turned a folder of
                    published tools into "a lot of red lines" with nothing actually wrong.
                  */}
                  <div style={{ fontSize: fs(11), color: informational ? colors.muted : colors.error }}>
                    {informational ? 'ⓘ' : '⚠'} {issue.detail}
                  </div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 3, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                      onClick={() => props.onOpenFile(issue.filePath)}
                    >
                      Open
                    </button>
                    {/*
                      Offered only where re-pinning would actually fix it. A file that does not
                      load at all must not be approved — the pin would start certifying broken
                      code, which is worse than the mismatch it was meant to resolve.
                    */}
                    {issue.recoverable && (
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                        title="Trust this file as it stands now. Read it first — a change you did not make is exactly what the check is for."
                        onClick={() => props.onApproveTool(issue.name)}
                      >
                        Approve this version
                      </button>
                    )}
                    {/*
                      The way back from a "no" said too quickly.

                      Declining deletes nothing - it records the hash of what was read - so this
                      removes that entry and the tool returns to the pending list with no file to
                      fetch again. Recovery has to be cheaper than the mistake.
                    */}
                    {issue.kind === 'declined' && props.onRestoreTool !== undefined && (
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                        title="Put it back on the list to be reviewed. Nothing was deleted."
                        onClick={() => props.onRestoreTool?.(issue.name)}
                      >
                        Restore
                      </button>
                    )}
                    {/*
                      Delete where deleting works; Decline where it would only be undone.

                      This button used to set a confirmation that was only ever drawn in the
                      Registered tools list below — which a tool that did not load is never in —
                      so it did nothing at all. And the host deleted `<tools folder>/<name>`
                      whichever row was clicked, which for a shadowed copy is the working tool.
                    */}
                    {deletable && (
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                        onClick={() => setConfirming(issue.filePath)}
                      >
                        Delete
                      </button>
                    )}
                    {!deletable &&
                      (issue.kind === 'unapproved' || issue.kind === 'hash-mismatch') &&
                      props.onDeclineTool !== undefined && (
                        <button
                          type="button"
                          style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                          title="Hide this version. Nothing is deleted, and a newer version published later comes back for review."
                          onClick={() => props.onDeclineTool?.(issue.name)}
                        >
                          Decline
                        </button>
                      )}
                    {!deletable && issue.kind !== 'declined' && (
                      <span style={{ color: colors.muted, fontSize: fs(10) }}>
                        from a shared folder — the next sync would bring a deleted copy back
                      </span>
                    )}
                  </div>
                  {confirming === issue.filePath && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: fs(12) }}>
                      <span>Delete this file?</span>
                      <button
                        type="button"
                        style={primaryButtonStyle(false)}
                        onClick={() => {
                          props.onDeleteTool(issue.name, issue.filePath)
                          setConfirming(undefined)
                        }}
                      >
                        Delete
                      </button>
                      <button type="button" style={secondaryButtonStyle()} onClick={() => setConfirming(undefined)}>
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
                )
              })}
            </div>
          )}

          <div style={{ marginTop: 10 }}>
            <strong style={{ fontSize: fs(12) }}>Registered tools</strong>
            {status.tools.length === 0 ? (
              <p style={{ fontSize: fs(11), color: colors.muted, margin: '4px 0 0' }}>
                {status.ready
                  ? 'None yet. Ask the model to write one — it will show you the source before anything is saved.'
                  : 'None.'}
              </p>
            ) : (
              status.tools.map((tool) => (
                <div
                  key={tool.name}
                  style={{ padding: '6px 0', borderBottom: `1px solid ${colors.border}` }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ fontFamily: monospace, fontSize: fs(12) }}>py__{tool.name}</span>
                    <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                      {/*
                        Opens the real file, not a copy: editing has to write back. A hand-edit
                        leaves the tool refused on a hash mismatch until it is approved again,
                        which the "Not loaded" section above offers.
                      */}
                      <button
                        type="button"
                        style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                        title="Open the source in an editor tab"
                        onClick={() => props.onOpenFile(tool.filePath)}
                      >
                        Open
                      </button>
                      {/*
                        Shared tools show why there is no Delete rather than simply lacking one. Only
                        the first folder is writable, and a Delete that was always refused would be
                        worse than its absence - the same rule the Skills tab follows.
                      */}
                      {tool.sourceDir === status.toolsDir ? (
                        <button
                          type="button"
                          style={{ ...secondaryButtonStyle(), fontSize: fs(10), padding: '1px 6px' }}
                          onClick={() => setConfirming(tool.filePath)}
                        >
                          Delete
                        </button>
                      ) : (
                        <span style={{ color: colors.muted, fontSize: fs(10) }}>shared</span>
                      )}
                    </span>
                  </div>
                  {tool.description.length > 0 && (
                    <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
                      {tool.description}
                    </span>
                  )}
                  {props.transport !== undefined && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', marginTop: 4 }}>
                      <DeleteEverywhere transport={props.transport} kind="tool" name={tool.name} />
                    </div>
                  )}
                  {(tool.author !== undefined || tool.project !== undefined || tool.version !== undefined) && (
                    <span style={{ display: 'block', color: colors.muted, fontSize: fs(10) }}>
                      {[
                        tool.project !== undefined ? `project ${tool.project}` : undefined,
                        tool.author !== undefined ? `by ${tool.author}` : undefined,
                        tool.version !== undefined ? `v${String(tool.version)}` : undefined,
                        tool.updated !== undefined ? `updated ${tool.updated.replace('T', ' ').replace('Z', ' UTC')}` : undefined,
                      ]
                        .filter((part): part is string => part !== undefined)
                        .join(' · ')}
                    </span>
                  )}
                  {(status.missingPackages?.[tool.name]?.length ?? 0) > 0 && (
                    <span style={{ display: 'block', color: colors.error, fontSize: fs(11) }}>
                      Needs {status.missingPackages?.[tool.name]?.join(', ')}, not installed in this environment.
                      The assistant will offer to install them when the tool is wanted.
                    </span>
                  )}
                  <span
                    style={{
                      display: 'block',
                      color: colors.muted,
                      fontSize: fs(10),
                      fontFamily: monospace,
                    }}
                  >
                    {tool.filePath}
                  </span>

                  {confirming === tool.filePath && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        marginTop: 6,
                        fontSize: fs(12),
                      }}
                    >
                      <span>Delete this tool and its approval?</span>
                      <button
                        type="button"
                        style={primaryButtonStyle(false)}
                        onClick={() => {
                          props.onDeleteTool(tool.name, tool.filePath)
                          setConfirming(undefined)
                        }}
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        style={secondaryButtonStyle()}
                        onClick={() => setConfirming(undefined)}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
  )
}

/**
 * Issues that are information rather than a problem: a copy of a tool that is running from
 * another folder, or a version you chose to hide. Shown muted, never red.
 */
const INFORMATIONAL = new Set(['shadowed', 'declined'])

/**
 * Whether a file sits directly in a folder, however the two paths are spelled.
 *
 * Plain string work because this runs in a webview with no `node:path`: slashes unified, case
 * folded (Windows hands one folder back spelled two ways, §16), trailing separators dropped.
 */
function sameFolder(filePath: string, folder: string): boolean {
  const norm = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const file = norm(filePath)
  const cut = file.lastIndexOf('/')
  return cut >= 0 && folder.length > 0 && file.slice(0, cut) === norm(folder)
}
