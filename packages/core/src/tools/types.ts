import type { DiagnosticsProvider } from '../lsp/manager.js'
import type { AskUserFormParams, FormAnswer } from './askUserForm.js'
import type { z } from 'zod'
import type { PathDenylist } from '../fs/denylist.js'
import type { FileSystem } from '../platform/filesystem.js'
import type { Terminal } from '../platform/terminal.js'

export type ToolGroup = 'read' | 'edit' | 'command' | 'mcp' | 'always'

/**
 * Groups that can be auto-approved. `always` is excluded because it is never gated at
 * all — control tools perform no work, so there is nothing to approve.
 */
export type ApprovableGroup = Exclude<ToolGroup, 'always'>

export interface ToolResult {
  content: string
  isError?: boolean
  /** Present for tools that touch a specific file, so the loop can track consecutive mistakes per file. */
  path?: string
  /**
   * Pictures the tool fetched for the model to look at — the images on a Confluence page.
   *
   * A side channel rather than part of `content`, because a tool message is text on every wire
   * format this product speaks. The loop sends them as a user message straight after the result,
   * which is the path a screenshot pasted mid-turn already takes, and only when the model accepts
   * images; otherwise the result says they were not shown.
   */
  images?: { label: string; mediaType: string; data: string }[]
}

export interface ToolExecutionContext {
  fs: FileSystem
  terminal: Terminal
  workspaceRoot: string
  denylist: PathDenylist
  /**
   * Confined, normalized paths read via `read_file` this session. `write_to_file`/
   * `apply_diff` refuse to touch an *existing* file that isn't in this set — cheap
   * invariant, eliminates a class of hallucinated edits. See CLAUDE.md §6.
   */
  readFiles: Set<string>
  /**
   * What each read file looked like when read (`readStamps.ts`), so a write can refuse a file that
   * changed since - another chat in Fire Code, the user, or another program. Optional: absent means the
   * check is skipped, which is how tests and older call sites behave.
   */
  readStamps?: Map<string, string>
  /** Files this chat's edit tools changed, so Rollback can undo only those when chats share a codebase. */
  changedFiles?: Set<string>
  /**
   * Called after an edit tool wrote a file, with what to tell the model about it - a JupyterHub
   * codebase saves the file to the hub here (`jupyter/mirror.ts`). Absent everywhere else.
   */
  afterEdit?: (realPath: string) => Promise<string | undefined>
  /**
   * Something to tell the model with a file it read - the user's defaults for a skill's placeholders
   * (`skills/defaults.ts`), placed where the skill's "ask the user" instruction is. Absent elsewhere.
   */
  annotateRead?: (realPath: string) => string | undefined
  /** Language-server diagnostics, where the host has them (`lsp/manager.ts`; VS Code's own in the extension). */
  diagnostics?: DiagnosticsProvider
  /**
   * Extra directories tools may **read** from, beyond the workspace.
   *
   * For files that genuinely live elsewhere — a network share of logs being the case that
   * prompted this, and on Windows that means a UNC path the workspace can never contain.
   *
   * Read-only by construction: `resolveToolPath` ignores these when a tool is writing, because
   * checkpoints only snapshot the workspace and an edit outside it could not be rolled back.
   */
  readRoots?: string[]
  /**
   * `anywhere` (Fire Code): read any path - every drive and share - and write any path with the
   * user's approval each time. The deny list and `fs/reach.ts`'s floor still apply. Absent means the
   * workspace rules above, which is every other host.
   */
  reach?: 'anywhere'
  /**
   * Values made visible to whatever this session spawns — shell commands, Python tools.
   *
   * Optional and absent in the VS Code extension, which has one user and their own environment
   * already. The Node host supplies it because a shared server has to answer "whose value" —
   * see `session/variables.ts`, and note especially that these are **not secrets**: everything
   * spawned runs as the service account, so another user's agent can read them.
   */
  sessionEnv?: Record<string, string>
  /**
   * Asks the user whether a path outside every allowed root may be read.
   *
   * Pre-registering every share before the assistant can look at anything is a lot of friction
   * for a permission the user is perfectly able to grant when it is actually needed — and the
   * prompt is *better* evidence than the setting, because it names the real resolved path
   * rather than blessing a whole tree in advance (invariant 8).
   *
   * Absent means refuse, which is what an unattended scheduled run gets: there is nobody to
   * ask, so a run cannot widen its own filesystem access.
   */
  requestPathAccess?: (realPath: string) => Promise<boolean>
  /**
   * True once the user has typed a message or given a reaction this turn has not read yet. `wait`
   * polls it so a long wait ends the moment somebody has something to say.
   */
  hasNewUserInput?: () => boolean
  /**
   * Everything the user has written in this conversation - typed messages, and the documents they
   * attached or mentioned in them - and never a tool's output. `http_request` may only call a host
   * found here: the user's own words are the one thing an injected instruction cannot write.
   */
  userText?: () => string
  /** The user's most recent message alone - what they are asking for now (`monitor_create` reads "personal" in it). */
  lastUserText?: () => string
  /**
   * Shows the user a form and waits for it.
   *
   * Absent means nobody is there to fill one in — an unattended scheduled run — and
   * `ask_user_form` then says so rather than blocking a job forever. Same shape and same
   * reasoning as `requestPathAccess` above.
   */
  requestForm?: (request: AskUserFormParams) => Promise<FormAnswer>
  /**
   * Draws an SVG as a PNG, at twice its size. Done by the open chat page, the only part of this that can draw; absent
   * where no page exists. `savePicture.ts`.
   */
  rasterize?: (picture: { svg: string; width: number; height: number; scale?: number }) => Promise<{ bytes: Uint8Array } | { error: string }>
  /**
   * Absolute path to the `rg` executable, supplied by the host.
   *
   * Core deliberately does **not** import `@vscode/ripgrep`. That package resolves a
   * platform-specific binary on disk, which makes it a platform concern (§4) — and
   * importing it from core put a top-level `require` into the bundled extension for a
   * package that is not inside the VSIX, so loading the published extension failed
   * outright with `MODULE_NOT_FOUND`. Build, typecheck and package all passed; only
   * installing it revealed the problem.
   *
   * Omitted disables the ripgrep-backed paths, which degrade rather than throw.
   */
  ripgrepPath?: string
  signal?: AbortSignal
}

/**
 * What executing a tool would actually do, computed by the tool itself — never the
 * model's description of its own intent. This is invariant 8 ("approval UI shows ground
 * truth") expressed as a type: the approval prompt renders only these.
 */
export type ToolPreview =
  /** The literal command line that will be run, verbatim. */
  | { kind: 'command'; command: string; cwd: string }
  /** A real diff, produced by running the edit against the file's current content. */
  | {
      kind: 'diff'
      path: string
      before: string
      after: string
      /**
       * One line of provenance, shown above the diff.
       *
       * For source a *different* model wrote — the programming provider. Where a change came
       * from is part of what the user is judging, and the approval prompt is the only place it
       * can be said before the file exists.
       */
      note?: string
      /**
       * The file is outside the workspace (Fire Code's "reach anywhere"). Always asked about, whatever is
       * auto-approved, and the prompt says it cannot be rolled back - checkpoints cover the workspace.
       */
      outsideWorkspace?: boolean
    }
  /** Fallback for tools with nothing richer to show — the resolved parameters. */
  | { kind: 'text'; text: string }

export interface Tool<TParams = Record<string, unknown>> {
  name: string
  group: ToolGroup
  description: string
  parametersSchema: z.ZodType<TParams>
  /**
   * Authoritative JSON Schema, when the tool has one that did not come from zod — MCP
   * servers supply their own. Preferred over converting `parametersSchema`, because
   * round-tripping through zod can silently drop keywords the provider relies on
   * (CLAUDE.md §11 calls schema translation a silent-failure source).
   */
  rawJsonSchema?: unknown
  /**
   * Which project and author the tool says it belongs to — a Python tool's `__project__` and
   * `__author__`. Absent for built-in and MCP tools, which belong to no project. Read by searches
   * scoped to a project (`sharing/scope.ts`); never sent to a provider.
   */
  project?: string
  author?: string
  /**
   * Every call asks, whatever is auto-approved, and the prompt offers no "Always allow". A Python tool
   * declaring `__always_ask__ = True` sets it (`python/declaredCredentials.ts`).
   */
  alwaysAsk?: boolean
  execute(params: TParams, context: ToolExecutionContext): Promise<ToolResult>
  /**
   * Computes ground truth for the approval prompt without performing the action. Tools
   * that change the world (edit, command) must implement this; read-only tools may
   * omit it and fall back to showing their arguments.
   */
  preview?(params: TParams, context: ToolExecutionContext): Promise<ToolPreview>
}
