import type { ProbeTarget } from '@light-code/core/browser'
import { IndexProbe } from './IndexProbe.js'
import { IndexingProgress, type IndexingProgressState } from './IndexingProgress.js'
import type { ToolCatalogueEntry } from '@light-code/core/browser'
import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { badgeStyle, colors, fontFamily, labelStyle, secondaryButtonStyle, textFieldStyle, fs } from '../theme.js'
import { Panel } from './Panel.js'
import { LanguageServersSection, type LanguageServersState } from './LanguageServersSection.js'
import type { LspSettings } from '@light-code/core/browser'
import { disabledWhen } from '../disabledWhen.js'

const monospace = 'var(--lc-code-font-family, var(--vscode-editor-font-family, monospace))'

export interface ToolsTabProps {
  tools: ToolCatalogueEntry[]
  /**
   * The tool documentation index, which belongs here rather than in MCP.
   *
   * It covers every tool - built-in, MCP and Python alike - so a button living inside the MCP tab
   * described only part of what it did, and left the other two kinds with no visible control at
   * all. One index, one place.
   */
  docsIndex: { enabled: boolean; retrievalReady: boolean; indexing: boolean; result: string | undefined } | undefined
  onIndexDocs: () => void
  onClearDocs: () => void
  /**
   * Re-asks the host for the catalogue.
   *
   * The list *is* pushed whenever a tool is registered or a server connects, so this is not the
   * primary path — it is for the cases a push cannot cover: a tool file edited outside the
   * editor, a server that changed what it offers without saying so, and the ordinary human need
   * to confirm rather than assume. A list you cannot make refresh is one you stop trusting.
   */
  onRefreshTools: () => void
  probe: { running: boolean; result: { query: string; text: string; error?: string } | undefined }
  onProbe: (query: string, target: ProbeTarget) => void
  onClearProbe: () => void
  progress: IndexingProgressState | undefined
  onStopIndexing: () => void

  /** True when tool schemas are being kept out of the prompt. */
  dispatcher: boolean
  /** Excel and Outlook on this machine: whether they can be reached, and whether they are on. */
  office: { supported: boolean; excel: boolean; outlook: boolean; teams?: boolean }
  onSetOffice: (excel: boolean, outlook: boolean, teams: boolean) => void
  /**
   * How long any one tool call may take, in seconds, when nothing more specific applies.
   *
   * Undefined means each kind of tool keeps its own default. This is the fallback, not the rule:
   * a per-tool timeout wins, then a per-server one, then this.
   */
  toolTimeoutSeconds?: number
  onSetToolTimeout: (seconds?: number) => void
  /**
   * A limit for one tool, by the name the model calls. Undefined clears it.
   *
   * Where it is stored depends on the tool — an MCP tool's goes with its server so it travels
   * with a pasted config — but that is the host's problem, not the reader's: one box per row.
   */
  onSetToolTimeoutFor: (name: string, seconds?: number) => void
  /** Language servers for after-edit diagnostics; undefined until the host answers. */
  lsp?: LanguageServersState | undefined
  onSaveLsp?: (settings: LspSettings) => void
  onRefreshLsp?: () => void
}

const SOURCE_LABELS: Record<ToolCatalogueEntry['source'], string> = {
  'built-in': 'Built in',
  mcp: 'MCP servers',
  python: 'Python tools',
}

const GROUP_LABELS: Record<string, string> = {
  read: 'reads',
  edit: 'edits',
  command: 'runs commands',
  mcp: 'mcp',
  always: 'always available',
}

/**
 * Everything the assistant can call, in one place.
 *
 * Until now the only complete catalogue was inside the schedule editor's permission picker —
 * which is a strange place to have to go to answer "what can it actually do", and it was built
 * for deciding what an unattended job may use rather than for reading. The built-in tools
 * appeared nowhere else at all.
 *
 * **Read-only, deliberately.** What a tool *is* belongs to whatever created it: an MCP server's
 * tools change when its config does, Python tools are files on disk, and built-ins are the
 * product. Editing here would mean a second place to change things that already have one, which
 * is the drift §15's single-schema rule exists to prevent. Enabling and disabling stays in the
 * MCP tab, where the thing being changed is the server.
 */
export function ToolsTab(props: ToolsTabProps): ReactElement {
  const [query, setQuery] = useState('')

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle.length === 0) return props.tools
    // Name and description both, because a user looking for "read a spreadsheet" knows what
    // they want it to do and not what it is called — which is the same reason `search_docs`
    // exists for the model.
    return props.tools.filter(
      (tool) =>
        tool.name.toLowerCase().includes(needle) || tool.description.toLowerCase().includes(needle),
    )
  }, [props.tools, query])

  const bySource = useMemo(() => {
    const groups = new Map<ToolCatalogueEntry['source'], ToolCatalogueEntry[]>()
    for (const tool of matches) {
      const existing = groups.get(tool.source)
      if (existing === undefined) groups.set(tool.source, [tool])
      else existing.push(tool)
    }
    return groups
  }, [matches])

  const hidden = props.tools.filter((tool) => !tool.advertised).length

  return (
    <div style={{ padding: 12, overflowY: 'auto', fontFamily, fontSize: fs(13), color: colors.foreground }}>
      <h3 style={{ margin: '0 0 4px' }}>Tools</h3>
      <p style={{ color: colors.muted, fontSize: fs(11), marginTop: 0 }}>
        Everything the assistant can call right now — built in, from your MCP servers, and your
        own Python tools. Read-only: each is configured where it comes from.
      </p>

      {props.dispatcher && (
        <p style={{ color: colors.muted, fontSize: fs(11) }}>
          {/*
            Said plainly because the dispatcher invites exactly one misreading: that a shorter
            prompt means a shorter tool list. A hidden tool is still callable — the model finds
            it with `search_docs` and calls it through `call_tool`.
          */}
          {hidden} of these are kept out of the system prompt to save space. They are still
          callable — the assistant looks them up when it needs one. Turn that off in{' '}
          <strong>Search</strong> if you would rather it saw them all.
        </p>
      )}

      {props.docsIndex !== undefined && (
        <Panel
          id="tools.docsIndex"
          title="Tool documentation index"
          summary={
            props.docsIndex.indexing
              ? 'Indexing…'
              : !props.docsIndex.enabled
                ? 'Not used'
                : props.docsIndex.retrievalReady
                  ? (props.docsIndex.result ?? 'Automatic')
                  : 'Matching by name'
          }
        >
          <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
            Tool schemas are kept out of every request and looked up on demand, so a tool has to be
            indexed before it can be found by meaning. That happens on its own a few seconds after
            anything changes &mdash; this is for when you would rather not wonder.{' '}
            {props.docsIndex.enabled
              ? props.docsIndex.retrievalReady
                ? ''
                : 'No embedding model is configured, so tools are matched on names and descriptions instead. They stay findable either way. Set one under Search to index by meaning.'
              : 'Looking tools up on demand is switched off under Search, so every tool is listed in full in each request and there is nothing to index.'}
          </p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              style={secondaryButtonStyle()}
              /*
                Disabled with the reason above it, never hidden.

                The section used to disappear whenever the dispatcher was off, which is how a
                control becomes invisible to precisely the person hunting for it - the same
                mistake as the alias button that only worked once something else had been saved.
                This codebase already settled that question for the Office toggles.
              */
              {...disabledWhen([!props.docsIndex.enabled, 'Looking tools up on demand is switched off under Search, so there is nothing to index.'], [props.docsIndex.indexing, 'Indexing already.'], [!props.docsIndex.retrievalReady, 'No embedding model is set under Search, so tools are matched by name and there is nothing to index.'])}
              onClick={props.onIndexDocs}
            >
              {props.docsIndex.indexing ? 'Indexing…' : 'Reindex tool documentation'}
            </button>
            {/*
              Scoped to tools, and the label says so, because tools and skills share one
              collection - an unscoped clear pressed here would take every skill with it.
            */}
            <button
              type="button"
              style={secondaryButtonStyle()}
              {...disabledWhen([!props.docsIndex.enabled, 'Looking tools up on demand is switched off under Search, so there is nothing to index.'], [props.docsIndex.indexing, 'Indexing - wait for it to finish.'], { enabledTitle: 'Removes tool entries from the documentation index. Skills are left alone.' })}
              onClick={props.onClearDocs}
            >
              Clear tool entries
            </button>
            {props.docsIndex.result !== undefined && (
              <span style={{ color: colors.muted, fontSize: fs(11) }}>{props.docsIndex.result}</span>
            )}
          </div>
          <IndexingProgress progress={props.progress} onStop={props.onStopIndexing} />
          <IndexProbe
            target="docs"
            label="Search indexed tool documentation"
            hint="Runs the same lookup the assistant uses to find a tool. Skills share this index."
            running={props.probe.running}
            result={props.probe.result}
            onProbe={props.onProbe}
          onClear={props.onClearProbe}
          />
        </Panel>
      )}

      <OfficeSection office={props.office} onSet={props.onSetOffice} />

      <LanguageServersSection lsp={props.lsp} onSave={(settings) => props.onSaveLsp?.(settings)} onRefresh={() => props.onRefreshLsp?.()} />


      <TimeoutSection value={props.toolTimeoutSeconds} onSet={props.onSetToolTimeout} />

      <Panel id="tools.catalogue" title="All tools" summary={`${String(props.tools.length)} tools`} defaultOpen>
      <div style={{ margin: '0 0 10px' }}>
        <label htmlFor="lc-tools-search" style={labelStyle()}>
          Search
        </label>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            id="lc-tools-search"
            type="search"
            value={query}
            placeholder="e.g. read a spreadsheet"
            onChange={(event) => setQuery(event.target.value)}
            style={{ ...textFieldStyle(), flex: 1 }}
          />
          <button
            type="button"
            style={secondaryButtonStyle()}
            title="Re-ask for the catalogue. It updates on its own when a tool is added — this is for when you would rather not wonder."
            onClick={props.onRefreshTools}
          >
            Refresh
          </button>
        </div>
      </div>

      <p style={{ color: colors.muted, fontSize: fs(11) }}>
        {matches.length} of {props.tools.length} {props.tools.length === 1 ? 'tool' : 'tools'}
      </p>

      {props.tools.length === 0 && (
        <p style={{ color: colors.muted, fontSize: fs(12) }}>
          Nothing yet. Open a folder and configure a provider — the built-in tools appear once a
          session can start.
        </p>
      )}

      {[...bySource.entries()].map(([source, tools]) => (
        <div key={source} style={{ marginTop: 14 }}>
          <strong style={{ fontSize: fs(12) }}>
            {SOURCE_LABELS[source]} <span style={{ color: colors.muted }}>({tools.length})</span>
          </strong>

          {tools.map((tool) => (
            <div key={tool.name} style={{ padding: '6px 0', borderBottom: `1px solid ${colors.border}` }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontFamily: monospace, fontSize: fs(12) }}>{tool.name}</span>
                <span style={{ ...badgeStyle(), fontSize: fs(9) }}>{GROUP_LABELS[tool.group] ?? tool.group}</span>
                {tool.server !== undefined && (
                  <span style={{ ...badgeStyle(), fontSize: fs(9) }} title={`From the ${tool.server} server`}>
                    {tool.server}
                  </span>
                )}
                {!tool.advertised && (
                  <span
                    style={{ ...badgeStyle(), fontSize: fs(9) }}
                    title="Registered but kept out of the system prompt. Still callable — the assistant looks it up first."
                  >
                    looked up
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 2 }}>
                <div style={{ color: colors.muted, fontSize: fs(11), flex: 1, minWidth: 0 }}>{tool.description}</div>
                {/*
                  This tool's own limit, showing the number that will actually apply.

                  Placeholder rather than value when the limit is inherited, so "120 because the
                  server says so" and "120 because I set it here" are visibly different states —
                  otherwise clearing the box would look like it changed nothing.
                */}
                <input
                  inputMode="numeric"
                  aria-label={`Timeout for ${tool.name}`}
                  title={
                    tool.timeoutSeconds === undefined
                      ? 'Seconds this tool may take. Blank leaves it to whatever runs it.'
                      : tool.timeoutIsOwn === true
                        ? `${String(tool.timeoutSeconds)}s, set on this tool. Clear it to inherit again.`
                        : `${String(tool.timeoutSeconds)}s, inherited. Type a number to set one just for this tool.`
                  }
                  defaultValue={tool.timeoutIsOwn === true ? String(tool.timeoutSeconds) : ''}
                  placeholder={tool.timeoutSeconds === undefined ? 's' : String(tool.timeoutSeconds)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur()
                  }}
                  onBlur={(event) => {
                    const raw = event.target.value.trim()
                    if (raw.length === 0) {
                      if (tool.timeoutIsOwn === true) props.onSetToolTimeoutFor(tool.name)
                      return
                    }
                    const seconds = Number(raw)
                    // Refused rather than clamped: a typo must not become a limit nobody chose.
                    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
                      event.target.value = tool.timeoutIsOwn === true ? String(tool.timeoutSeconds) : ''
                      return
                    }
                    if (seconds !== tool.timeoutSeconds || tool.timeoutIsOwn !== true) {
                      props.onSetToolTimeoutFor(tool.name, Math.round(seconds))
                    }
                  }}
                  style={{
                    width: 54,
                    flexShrink: 0,
                    background: colors.inputBackground,
                    color: tool.timeoutIsOwn === true ? colors.accent : colors.inputForeground,
                    border: `1px solid ${tool.timeoutIsOwn === true ? colors.accent : colors.inputBorder}`,
                    borderRadius: 2,
                    padding: '0 4px',
                    fontFamily,
                    fontSize: fs(11),
                    textAlign: 'right',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      ))}

      {props.tools.length > 0 && matches.length === 0 && (
        <p style={{ color: colors.muted, fontSize: fs(12), marginTop: 12 }}>
          Nothing matches “{query.trim()}”.
        </p>
      )}
      </Panel>
    </div>
  )
}

/**
 * Excel and Outlook on this machine.
 *
 * ## Why it is off, and why the wording is blunt
 *
 * Switching these on lets the assistant read the workbooks someone has open and the mail in
 * their local Outlook. That is a large grant and nothing about the phrase "Office integration"
 * conveys it, so the copy says what it means. It is user-scope only in config for the same
 * reason: a repository must never be able to turn it on.
 *
 * ## Why the toggles are disabled rather than hidden off Windows
 *
 * Hiding them would leave someone on a Mac wondering where the feature went. Disabled with the
 * reason answers the question in place.
 */
function OfficeSection(props: {
  office: { supported: boolean; excel: boolean; outlook: boolean; teams?: boolean }
  onSet: (excel: boolean, outlook: boolean, teams: boolean) => void
}): ReactElement {
  const { office } = props
  const teams = office.teams === true
  const summary = !office.supported
    ? 'Windows only'
    : [office.excel ? 'Excel' : undefined, office.outlook ? 'Outlook' : undefined, teams ? 'Teams' : undefined]
        .filter((part) => part !== undefined)
        .join(' + ') || 'Off'
  return (
    <Panel id="tools.office" title="Excel, Outlook and Teams" summary={summary}>
      <div style={{ opacity: office.supported ? 1 : 0.6 }}>
      <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
        {office.supported
          ? 'Lets the assistant attach to the Office applications already running here. Off by ' +
            'default: nothing is started and nothing is read until you switch one on.'
          : 'Windows only — this uses COM to attach to a running Office application, which exists ' +
            'nowhere else. The tools are absent on this machine rather than present and failing.'}
      </p>

      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 6, cursor: office.supported ? 'pointer' : 'not-allowed' }}>
        <input
          type="checkbox"
          checked={office.excel}
          {...disabledWhen([!office.supported, 'Excel, Outlook and Teams are reached only on Windows, from a Light Code running on your own desktop.'])}
          onChange={(event) => props.onSet(event.target.checked, office.outlook, teams)}
          style={{ marginTop: 2 }}
        />
        <span>
          <span style={{ display: 'block', fontSize: fs(13) }}>Excel</span>
          <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
            Read cells and formulas from open workbooks, trace where a value comes from, and read
            or replace VBA. <strong>It can read any workbook you have open</strong>, including
            unsaved ones. Replacing a macro always asks first and shows the code.
          </span>
        </span>
      </label>

      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: office.supported ? 'pointer' : 'not-allowed' }}>
        <input
          type="checkbox"
          checked={office.outlook}
          {...disabledWhen([!office.supported, 'Excel, Outlook and Teams are reached only on Windows, from a Light Code running on your own desktop.'])}
          onChange={(event) => props.onSet(office.excel, event.target.checked, teams)}
          style={{ marginTop: 2 }}
        />
        <span>
          <span style={{ display: 'block', fontSize: fs(13) }}>Outlook</span>
          <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
            Search and read mail from the Outlook installed here. <strong>Read-only</strong> —
            nothing can send, reply, delete or move a message. Message text becomes part of the
            conversation, so it goes to your model provider like anything else you paste in.
          </span>
        </span>
      </label>

      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 6, cursor: office.supported ? 'pointer' : 'not-allowed' }}>
        <input
          type="checkbox"
          checked={teams}
          {...disabledWhen([!office.supported, 'Excel, Outlook and Teams are reached only on Windows, from a Light Code running on your own desktop.'])}
          onChange={(event) => props.onSet(office.excel, office.outlook, event.target.checked)}
          style={{ marginTop: 2 }}
        />
        <span>
          <span style={{ display: 'block', fontSize: fs(13) }}>Teams</span>
          <span style={{ display: 'block', color: colors.muted, fontSize: fs(11) }}>
            Open a chat with a colleague with a message already typed in, such as a pull request
            link. <strong>It cannot send</strong> — you press Send in Teams. Uses the Teams app
            installed here and your own account; no Graph API.
          </span>
        </span>
      </label>
      </div>
    </Panel>
  )
}

/**
 * One limit for every tool, as a fallback.
 *
 * Each kind of tool had its own timeout and there was nowhere to say "everything on this machine
 * is slow" — which is a property of the environment, not of any one tool: a slow network, a
 * workbook on a share, an interpreter on a mapped drive. Setting it in three separate places was
 * the only way to say it once.
 *
 * Deliberately a fallback rather than an override. A tool that genuinely needs ten minutes should
 * say so on its own row; raising the floor for everything would mean a hung call anywhere waits
 * ten minutes before anyone hears about it.
 */
function TimeoutSection(props: { value: number | undefined; onSet: (seconds?: number) => void }): ReactElement {
  const [draft, setDraft] = useState(props.value === undefined ? '' : String(props.value))
  useEffect(() => setDraft(props.value === undefined ? '' : String(props.value)), [props.value])

  const commit = (): void => {
    const trimmed = draft.trim()
    if (trimmed.length === 0) {
      props.onSet()
      return
    }
    const seconds = Number(trimmed)
    // Refused rather than clamped: a typo should not quietly become a limit nobody chose.
    if (!Number.isFinite(seconds) || seconds < 5 || seconds > 3600) {
      setDraft(props.value === undefined ? '' : String(props.value))
      return
    }
    props.onSet(Math.round(seconds))
  }

  return (
    <Panel
      id="tools.timeout"
      title="Tool timeout"
      summary={props.value === undefined ? 'each tool decides' : `${String(props.value)}s`}
    >
      <p style={{ color: colors.muted, fontSize: fs(11), margin: '0 0 8px' }}>
        How long any one tool call may take. Applies to MCP servers, Python tools and the Excel and
        Outlook tools alike, and to anything added later. Blank leaves each kind at its own default.
        A timeout set on a particular tool or server still wins over this.
      </p>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          inputMode="numeric"
          value={draft}
          placeholder="seconds"
          aria-label="Tool timeout in seconds"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
          style={{ ...textFieldStyle(), width: 110 }}
        />
        <span style={{ color: colors.muted, fontSize: fs(11) }}>
          {props.value === undefined ? 'each tool decides' : `${String(props.value)}s for everything`}
        </span>
      </div>
    </Panel>
  )
}
