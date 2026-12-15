import fs from 'node:fs/promises'
import { declaredCredentials, declaredToolCalls, declaresAlwaysAsk } from './declaredCredentials.js'
import path from 'node:path'
import { z } from 'zod'
import { confine } from '../fs/confine.js'
import type { Tool, ToolPreview, ToolResult } from '../tools/types.js'
import { unwrapFencedSource, type CodeGenerator } from './codeGenerator.js'
import { describeInstallFailure, parseInlineDependencies } from './deps.js'
import { stampRevision } from '../sharing/attribution.js'
import { isInstallableRequirement } from './missingPackages.js'
import { approveTool, forgetTool, isValidToolName, toolFileName } from './registry.js'
import type { PythonWorker, WorkerToolDescription } from './worker.js'

/**
 * The three tools that let the model author its own tools.
 *
 * This is the sharpest surface in the product. Everywhere else, approval gates *calling*
 * something that already exists; here it gates the creation of a body that will run later,
 * so an injected instruction could otherwise plant a persistent code path (§13).
 *
 * Three things carry the weight:
 *
 * 1. **The preview is a real diff of the real source.** Not a summary, not the model's
 *    description of what it wrote — the file's current content against exactly what will be
 *    written (invariant 8).
 * 2. **Validation happens before approval.** The code is parsed, imported and its schema
 *    derived first, so the user is never asked to approve something that cannot even load,
 *    and the model gets the traceback back instead.
 * 3. **Approval records a hash of the approved source.** A later edit — by anything — fails
 *    the check at load time rather than running unreviewed.
 */

export interface PythonToolContext {
  toolsDir: string
  worker: PythonWorker
  /**
   * Installs a tool's PEP 723 dependencies. Absent means dependency installation is
   * unavailable, and a tool declaring any is rejected with that said plainly rather than
   * failing later on an ImportError nobody can trace back to here.
   */
  installDeps?:
    ((packages: readonly string[]) => Promise<{ installed: string[]; error?: string }>) | undefined
  /**
   * Why installing is unavailable, when it is.
   *
   * There are two quite different reasons and the advice is opposite. Without uv on a machine
   * that wanted it, the fix is to install uv. Running against an ambient interpreter — a
   * Streamlit app, a container — installing is *deliberately* withheld, because the environment
   * belongs to whatever launched us, and telling that user to configure uv sends them to change
   * the one thing that is working as intended.
   */
  installUnavailableReason?: string | undefined
  /**
   * Reloads the registry after a successful create/update/delete. Awaited, so `status()`
   * is accurate the moment the tool returns rather than a tick later.
   */
  onChanged: () => Promise<void>
  /**
   * Writes the source from a specification, using a model chosen for code.
   *
   * Optional. Absent — as in the VS Code extension — the chat model writes the file itself and
   * these tools behave exactly as they always have, down to the shape of their parameters.
   */
  generateSource?: CodeGenerator | undefined
  /**
   * Submits the source for someone else to approve, instead of saving it.
   *
   * Present only where the author may not approve their own work — a shared server, for a user who
   * is not an administrator. It returns the message the model is given, and nothing is written:
   * §13 makes the registry the boundary, and a file with no registry entry never loads, so holding
   * the file outside the tools directory is that same boundary used deliberately.
   *
   * Absent everywhere else, including the whole VS Code extension, where the person approving is
   * the person asking and the ordinary prompt is the right mechanism.
   */
  submitForReview?:
    | ((request: {
        name: string
        content: string
        existingContent: string
        producedBy?: string
      }) => Promise<string>)
    | undefined
  /**
   * Where a loaded tool of this name actually lives.
   *
   * Needed because `toolsDir` is only the *writable* folder now: a tool can come from a shared
   * one, and both editing and deleting have to know which. Absent means there are no shared
   * folders, and everything behaves exactly as it did.
   */
  findTool?: ((name: string) => { filePath: string; sourceDir: string } | undefined) | undefined
  /**
   * Team ownership (`team/admins.ts`), as for skills: a tool somebody else owns is not written - the change goes
   * to its owner or an admin, and everybody keeps the approved version until then. `existing` is the tool's
   * current source wherever it is loaded from.
   */
  teamReview?:
    | {
        needed(name: string): Promise<{ owner: string; existing: string } | undefined>
        submit(request: { name: string; content: string; existingContent: string; owner: string }): Promise<string>
        /** After a write that needed no review: records this user as the owner of a name nobody owns yet. */
        saved?(name: string): Promise<void>
      }
    | undefined
  /**
   * Publishes a tool that was just written, when tools are kept in a bucket.
   *
   * Absent unless a folder is configured and writable, so writing works exactly as before for
   * everyone else. A failure here **does not fail the write** — the file is on disk, approved and
   * callable, and losing it because a bucket was unreachable would be the worse outcome. The tool
   * result says the copy did not go up, so nothing is silently half-done.
   *
   * The same shape and the same reasoning as `write_skill`'s `onSaved`.
   */
  onSaved?: ((name: string, source: string) => Promise<void>) | undefined
  /**
   * Who a tool is attributed to and which project it belongs to. Present, every save is labelled
   * with `__author__`, `__project__`, `__version__` and `__updated__` — see
   * `sharing/attribution.ts`. The labels are part of the file, so they are in the diff the user
   * approves and in the hash that is pinned.
   */
  attribution?: (() => { author?: string | undefined; project?: string | undefined }) | undefined
  /**
   * The user's own tools, on this machine, in every project - never uploaded or committed. The same
   * choice write_skill offers; absent on a shared server, where there is no one person.
   */
  personalToolsDir?: string | undefined
  /** Where a tool written for the team goes, in a few words, for the approval prompt. */
  sharedWith?: (() => string) | undefined
}

const audienceParam = z
  .enum(['me', 'team'])
  .optional()
  .describe(
    'Who the tool is for. "me": kept only for this user, on this computer, in every project - never shared. ' +
      '"team" (the default - leave this out): saved where the team shares tools. Use "me" ONLY when the user ' +
      'explicitly says the tool is personal, private or just for them; do not ask. Omit when updating: the tool stays where it is.',
  )

/** Which writable folder a tool goes in: personal for "me" (or a tool already there), else the save folder. */
function toolFolder(context: PythonToolContext, name: string, audience: 'me' | 'team' | undefined): { dir: string; personal: boolean } {
  const personal = context.personalToolsDir
  if (audience === 'me') {
    if (personal === undefined) throw new Error('Keeping a tool to yourself is not available here (a shared server has no personal folder).')
    return { dir: personal, personal: true }
  }
  if (audience === undefined && personal !== undefined) {
    const existing = context.findTool?.(name)
    if (existing !== undefined && path.resolve(existing.sourceDir) === path.resolve(personal)) return { dir: personal, personal: true }
  }
  return { dir: context.toolsDir, personal: false }
}

function toolAudienceNote(context: PythonToolContext, personal: boolean): string | undefined {
  if (context.personalToolsDir === undefined) return undefined
  return personal
    ? 'For: only you - kept in your personal tools on this computer, used in every project, never uploaded or committed'
    : 'For: the team - ' + (context.sharedWith?.() ?? 'saved in this project')
}

const createParams = z.object({
  name: z
    .string()
    .describe(
      'Tool name: lowercase letters, digits and underscores. Becomes py__<name> and <name>.py.',
    ),
  audience: audienceParam,
  source: z
    .string()
    .describe(
      'The complete Python file. Must define `run`. Use type hints — the parameter schema is derived from them. ' +
        'The module docstring becomes the tool description; document parameters in a Google-style Args: block. ' +
        'Declare dependencies in a PEP 723 inline block if you need any. ' +
        'Read a host, account or token from os.environ rather than writing it into the file — ' +
        'the user sets those once in Settings → Python and every tool gets them. Say which ' +
        'variable you expect if it is not already set.',
    ),
})
export type CreatePythonToolParams = z.infer<typeof createParams>

/**
 * The same tool when a programming provider is configured: describe it, do not write it.
 *
 * A separate schema rather than one with both fields optional. Offering `source` *and*
 * `specification` and asking the model to pick invites it to send both, or to send a
 * specification that is really source, and the failure is a file nobody meant to write. One field
 * means one instruction.
 *
 * The shape is fixed for a session — it depends on configuration, not on the turn — so the prompt
 * prefix stays byte-stable (§12).
 */
const specifyParams = z.object({
  name: z
    .string()
    .describe(
      'Tool name: lowercase letters, digits and underscores. Becomes py__<name> and <name>.py.',
    ),
  audience: audienceParam,
  specification: z
    .string()
    .describe(
      'What the tool must do, in prose. A model configured for code writes the file from this; you do not ' +
        'write Python here. Say what it takes, what it returns, and any library or endpoint it must use. ' +
        'The user approves the generated source before anything runs.',
    ),
})
export type SpecifyPythonToolParams = z.infer<typeof specifyParams>

const deleteParams = z.object({
  name: z.string().describe('The tool to remove.'),
})
export type DeletePythonToolParams = z.infer<typeof deleteParams>

/**
 * Resolves a tool's path, refusing anything that escapes the tools directory.
 *
 * The name arrives from the model, so it is untrusted input being turned into a filesystem
 * path — `confine` plus a strict name pattern, exactly as every other path-taking tool does.
 */
async function resolveToolPath(toolsDir: string, name: string): Promise<string> {
  if (!isValidToolName(name)) {
    throw new Error(
      `"${name}" is not a valid tool name. Use lowercase letters, digits and underscores, starting with a letter.`,
    )
  }
  // Created first: `confine` calls `realpath` on the root, which fails if it does not exist
  // — and the tools directory legitimately does not until the first tool is written.
  await fs.mkdir(toolsDir, { recursive: true })
  // Argument order is (requestedPath, root), and the request must be absolute — a bare
  // filename resolves against the process CWD, which is not the workspace.
  return confine(path.join(toolsDir, toolFileName(name)), toolsDir)
}

async function readIfPresent(filePath: string): Promise<string> {
  try {
    return await fs.readFile(filePath, 'utf8')
  } catch {
    return ''
  }
}

/** Shared by create and update — they differ only in wording and in what already exists. */
function makeWriteTool(
  context: PythonToolContext,
  options: {
    name: 'create_python_tool' | 'update_python_tool' | 'create_collector_tool'
    description: string
    mustExist: boolean
    /**
     * A last check, after the module loads and before the approval is recorded.
     *
     * For a collector, which has a *contract* on what it returns and not merely on whether it
     * imports. Without this the shape is only discovered when a sync runs — possibly at three in
     * the morning, days later, with the failure attributed to the dataset rather than to the tool
     * that was written for it. Reported exactly that way.
     *
     * `reject` rolls the file back and is what the model is told — a tool that cannot do its job
     * is never registered as though it could. `warn` saves it and appends a note, for the case
     * where the code may be fine and simply could not be exercised on this machine: a collector
     * reaching a source whose credentials do not exist yet is an ordinary order to work in.
     */
    verify?: (
      name: string,
      filePath: string,
    ) => Promise<{ reject?: string; warn?: string } | undefined>
  },
): Tool<CreatePythonToolParams> {
  const generator = context.generateSource

  /**
   * Where the source comes from.
   *
   * With a programming provider the chat model sends a specification and this produces the file;
   * without one the chat model wrote it already. Cached per `name`+input for the length of a
   * single tool call, because `preview()` and `execute()` are separate calls and generating twice
   * would show the user one file and write another — the exact thing invariant 8 forbids.
   */
  const pending = new Map<string, Promise<{ source: string; producedBy?: string }>>()

  const sourceFor = async (
    params: CreatePythonToolParams & { specification?: string },
  ): Promise<{ source: string; producedBy?: string }> => {
    if (generator === undefined || params.specification === undefined) {
      return { source: params.source }
    }
    const key = `${params.name}::${params.specification}`
    let inFlight = pending.get(key)
    if (inFlight === undefined) {
      const toolPath = resolveToolPath(toolFolder(context, params.name, params.audience).dir, params.name)
      inFlight = (async () => {
        // An update is a change, not a rewrite, so the generator is shown what is already there.
        const before = await readIfPresent(await toolPath)
        const generated = await generator({
          toolName: params.name,
          specification: params.specification ?? '',
          ...(before.length > 0 ? { existingSource: before } : {}),
        })
        return { source: unwrapFencedSource(generated.source), producedBy: generated.producedBy }
      })()
      pending.set(key, inFlight)
    }
    return inFlight
  }

  /*
   * The labelled source computed for a preview, reused by the write it approves. The label
   * carries the time of the save and the two calls run at different moments; stamping twice would
   * write — and pin — bytes nobody was shown (invariant 8).
   */
  const labelled = new Map<string, string>()
  const label = (name: string, source: string, before: string): string => {
    if (context.attribution === undefined) return source
    const key = `${name}\u0000${source}\u0000${before}`
    const cached = labelled.get(key)
    if (cached !== undefined) return cached
    const stamped = stampRevision('tool', source, before.length > 0 ? before : undefined, context.attribution(), new Date())
    labelled.clear()
    labelled.set(key, stamped)
    return stamped
  }

  return {
    name: options.name,
    group: 'edit',
    description: options.description,
    parametersSchema: (generator !== undefined
      ? specifyParams
      : createParams) as unknown as typeof createParams,

    /**
     * A real diff of the real file: its current content against exactly the bytes that
     * will be written. Not a summary and not the model's account of what it wrote
     * (invariant 8) — this *is* the thing the user is approving, and the same string is
     * later hashed, so what was reviewed is what can run.
     */
    async preview(params): Promise<ToolPreview> {
      const target = toolFolder(context, params.name, params.audience)
      const filePath = await resolveToolPath(target.dir, params.name)
      const team = target.personal ? undefined : await context.teamReview?.needed(params.name).catch(() => undefined)
      const before = team?.existing ?? (await readIfPresent(filePath))
      const generated = await sourceFor(params)
      const source = label(params.name, generated.source, before)
      const producedBy = generated.producedBy
      /*
       * The generated bytes, not the specification. This is what will be written and what gets
       * hashed, so it is what has to be reviewed (invariant 8) — and where it came from is part
       * of the judgement, since source a second model wrote is not source this conversation did.
       */
      // Where it came from, and - said plainly, not left to be spotted - which saved credentials it reads.
      const reads = declaredCredentials(source)
      const notes = [
        ...(producedBy !== undefined ? [`Written by ${producedBy}`] : []),
        ...(reads.length > 0 ? [`Reads saved credentials: ${reads.join(', ')}`] : []),
        ...(declaredToolCalls(source).length > 0 ? [`Calls tools: ${declaredToolCalls(source).join(', ')}`] : []),
        ...(declaresAlwaysAsk(source) ? ['Always asks before every run, for everyone who has this tool (__always_ask__ = True)'] : []),
        ...[toolAudienceNote(context, target.personal)].filter((note): note is string => note !== undefined),
        ...(team !== undefined ? [`Owned by ${team.owner}: sent to them (or a team admin) for approval, and not used by anyone, you included, until approved`] : []),
      ]
      return {
        kind: 'diff',
        path: filePath,
        before,
        after: source,
        ...(notes.length > 0 ? { note: notes.join(' · ') } : {}),
      }
    },

    async execute(params): Promise<ToolResult> {
      try {
        const target = toolFolder(context, params.name, params.audience)
        const filePath = await resolveToolPath(target.dir, params.name)
        // Before anything is written: a change to somebody else's tool writes nothing at all.
        const team = target.personal ? undefined : await context.teamReview?.needed(params.name)
        const before = team?.existing ?? (await readIfPresent(filePath))

        if (options.mustExist && before.length === 0) {
          return {
            content: `There is no tool called "${params.name}" to update. Use create_python_tool.`,
            isError: true,
          }
        }
        if (!options.mustExist && before.length > 0) {
          return {
            content: `A tool called "${params.name}" already exists. Use update_python_tool to change it.`,
            isError: true,
          }
        }

        // The same promise `preview` resolved, so the approved bytes are the written bytes.
        const generated = await sourceFor(params)
        const source = label(params.name, generated.source, before)
        const producedBy = generated.producedBy

        /*
         * Submitted rather than saved, where the author cannot approve their own work. Checked
         * before anything is written: a file that appeared and then had to be removed would be
         * loadable for as long as it existed, and "briefly" is not a security property.
         */
        if (context.submitForReview !== undefined) {
          return {
            content: await context.submitForReview({
              name: params.name,
              content: source,
              existingContent: before,
              ...(producedBy !== undefined ? { producedBy } : {}),
            }),
          }
        }
        if (team !== undefined && context.teamReview !== undefined) {
          return { content: await context.teamReview.submit({ name: params.name, content: source, existingContent: before, owner: team.owner }) }
        }

        await fs.mkdir(target.dir, { recursive: true })
        await fs.writeFile(filePath, source, 'utf8')
        if (!target.personal) void context.teamReview?.saved?.(params.name).catch(() => undefined)

        /*
         * Puts the file back as it was. Leaving a broken or unapproved .py behind would sit
         * in the workspace and be reported as an issue on every load — noise from a mistake
         * the model already knows about and can fix.
         */
        const restore = async (): Promise<void> => {
          if (before.length > 0) await fs.writeFile(filePath, before, 'utf8')
          else await fs.rm(filePath, { force: true })
        }

        /*
         * Dependencies first. The validation step imports the module, so a declared package
         * that is not installed surfaces as an ImportError from deep inside the worker —
         * technically accurate and completely unhelpful. Installing first means the failure,
         * when it comes, names the package and the index it was looked for on.
         */
        const declared = parseInlineDependencies(source)
        if (declared.length > 0) {
          if (context.installDeps === undefined) {
            await restore()
            return {
              content:
                `This tool declares dependencies (${declared.join(', ')}) but they cannot be installed. ` +
                (context.installUnavailableReason ??
                  'uv could not be found. Ask the user to configure uv in Settings → Python.') +
                ' Rewrite the tool using only the standard library and whatever is already importable, ' +
                'or ask the user to install the package themselves.',
              isError: true,
            }
          }
          const install = await context.installDeps(declared)
          if (install.error !== undefined) {
            await restore()
            return { content: describeInstallFailure(install), isError: true }
          }
        }

        let described: WorkerToolDescription
        try {
          described = await context.worker.validate(params.name, filePath)
        } catch (error) {
          await restore()

          const message = error instanceof Error ? error.message : String(error)
          const traceback = (error as { traceback?: string }).traceback
          // The traceback is the payload: it is what lets the model fix its own code.
          return {
            content: `The tool was not saved.\n\n${message}\n\n${traceback ?? ''}`.trim(),
            isError: true,
          }
        }

        /*
         * Proven to *work*, not merely to load, where there is a contract to check.
         *
         * Run before the approval is recorded and rolled back on failure, so the file on disk and
         * the registry never disagree about whether a tool is usable.
         */
        let verifyWarning: string | undefined
        if (options.verify !== undefined) {
          const outcome = await options.verify(params.name, filePath)
          if (outcome?.reject !== undefined) {
            await restore()
            return { content: `The tool was not saved.\n\n${outcome.reject}`, isError: true }
          }
          verifyWarning = outcome?.warn
        }

        // Only now, with the source proven to load, is the approval recorded — pinned to
        // exactly the bytes that were shown in the diff.
        await approveTool(target.dir, params.name, source, described)
        await context.onChanged()

        /*
         * Reported, never thrown: see `onSaved`. The file is on disk, approved and callable, so
         * a bucket that could not be reached must not undo any of that.
         */
        let publishProblem: string | undefined
        // A personal tool is never uploaded: that is the whole of what "only me" means.
        if (context.onSaved !== undefined && !target.personal) {
          try {
            await context.onSaved(params.name, source)
          } catch (error) {
            publishProblem = error instanceof Error ? error.message : String(error)
          }
        }

        return {
          content:
            `Saved and registered as py__${params.name}.\n` +
            (verifyWarning === undefined ? '' : `\n${verifyWarning}\n\n`) +
            (publishProblem === undefined
              ? ''
              : `Saved here, but NOT copied to the bucket: ${publishProblem}

`) +
            `Description: ${described.description || '(none — add a module docstring)'}\n` +
            `Parameters: ${JSON.stringify(described.schema)}\n\n` +
            // Accurate about *when*. The tool block is fixed for the whole turn so the
            // prompt-cache prefix stays byte-stable (§12), which means a tool created now
            // becomes callable on the next message rather than later in this one. Saying
            // "callable now" would have the model try it and fail.
            'It will be available as a tool from your next message onward.',
          path: filePath,
        }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}

export function createCreatePythonTool(context: PythonToolContext): Tool<CreatePythonToolParams> {
  return makeWriteTool(context, {
    name: 'create_python_tool',
    mustExist: false,
    /*
     * Opens by claiming the word "tool", because the observed failure was the model reaching
     * for `write_to_file` when the user asked it to "write a tool" — producing a standalone
     * script that nothing can call. Both tools write Python to a file; only this one registers
     * it, and the description has to make that the obvious reading.
     */
    description:
      'THE way to create a tool when the user asks for one. Writes a Python tool and registers it, so it becomes ' +
      'callable as py__<name> from the next message onwards. Use this — not write_to_file — for anything described ' +
      'as a "tool", and for work awkward in shell commands: parsing, data transformation, anything needing a library. ' +
      'Define a `run` function with type hints; the schema and description are derived from the code, so there is no ' +
      'metadata to keep in sync. The user must approve the source before it is saved. ' +
      'A tool can call other tools: `import light_code` then ' +
      '`light_code.call_tool("py__other", x=1)` or `light_code.call_tool("server__tool", ...)`. ' +
      'Only other Python tools and MCP tools can be reached that way — running commands, editing ' +
      'files and creating tools are deliberately out of reach from inside a tool body. The user ' +
      'approves each nested call as they would any other, so use it for composing work rather ' +
      'than for slipping past a prompt. ' +
      'Passwords and tokens are never written into a tool: in Fire Code, declare the saved credentials ' +
      'it needs at module level, `__credentials__ = ["Corp LDAP"]`, and read one with ' +
      '`light_code.credential("Corp LDAP")` (a string, or {"username", "password"} for a login). ' +
      'Never print or return a credential. ' +
      'If the user says the tool must always ask before it runs (no "always allow", for anyone), put ' +
      '`__always_ask__ = True` at module level: every run then asks, for everybody who has the tool.',
  })
}

/**
 * Writing a tool whose job is to feed a custom dataset.
 *
 * ## Why this is its own tool and not a note in `create_python_tool`
 *
 * Exactly the reasoning that gave `create_python_tool` its opening sentence. Asked to "write a
 * tool", the model reached for `write_to_file` and produced a standalone script nothing could
 * call — because `write_to_file` was advertised and the right tool had to be inferred. The same
 * failure happened one level down and was reported: asked for a collector, it produced an
 * ordinary Python tool returning something a person would read, and the mismatch surfaced only
 * when a sync ran, days later, reported as a dataset failing rather than as a tool that was
 * written wrong.
 *
 * **A capability the model has to infer is one it will sometimes not infer.** So the contract
 * gets a tool whose name is the job.
 *
 * ## Why it runs the tool before saving it
 *
 * Because a collector has a contract on what it *returns*, and loading proves only that it
 * imports. Running it once with no arguments and parsing the result moves the failure from a
 * scheduled sync — unattended, attributed to the wrong thing — to the moment of creation, where
 * the model still has the source in hand and can fix it in one turn.
 *
 * A collector that legitimately returns nothing on an empty source passes: `[]` is a successful
 * sync, not a failure, and refusing it would force people to fake data to get a tool saved.
 */
export function createCollectorTool(
  context: PythonToolContext & {
    /** Runs the freshly written tool and reports what is wrong with its output, if anything. */
    checkCollector: (
      name: string,
      filePath: string,
    ) => Promise<{ reject?: string; warn?: string } | undefined>
  },
): Tool<CreatePythonToolParams> {
  return makeWriteTool(context, {
    name: 'create_collector_tool',
    mustExist: false,
    verify: context.checkCollector,
    description:
      'THE way to create a tool that feeds a custom dataset. Use this — not create_python_tool — ' +
      'whenever the user wants the assistant to be able to search something it cannot reach: ' +
      'tickets, wiki pages, rows from an internal system, anything behind a library or an API. ' +
      'The tool must return a LIST OF DICTS, each with a stable `id` and a `text` to index, and ' +
      'optionally `title`, `url`, `timestamp` (epoch MILLIseconds) and `tags` (flat strings). ' +
      "`id` must be the source's own identifier and stable across runs, or every sync duplicates " +
      'the corpus instead of updating it. `text` is what gets embedded — put the meaning in it, ' +
      'not an id and a status code. Do NOT return a formatted report, a summary, or a string: a ' +
      'collector returns something a search can index, not something a person reads. It is called ' +
      'with `since` (epoch ms of the last successful sync, or None first time) so it can fetch ' +
      'only what changed. Return [] when there is nothing new — that is success. ' +
      'This runs the tool once before saving and refuses it if the shape is wrong, so a mistake ' +
      'is caught here rather than by a sync days later. The user configures the dataset ' +
      'afterwards in Settings → Custom data.',
  })
}

export function createUpdatePythonTool(context: PythonToolContext): Tool<CreatePythonToolParams> {
  return makeWriteTool(context, {
    name: 'update_python_tool',
    mustExist: true,
    description:
      'Replace the source of an existing Python tool. Send the complete file, not a patch. ' +
      'The user must approve the change before it is saved.',
  })
}

const installParams = z.object({
  packages: z
    .array(z.string().min(1))
    .min(1)
    .max(20)
    .describe('Package names as pip takes them, e.g. "pandas" or "httpx>=0.27".'),
  reason: z.string().optional().describe('Which tool needs them, in a few words, for the user.'),
})
export type InstallPackagesParams = z.infer<typeof installParams>

/**
 * Installs packages into the environment Python tools run in.
 *
 * Asked for directly: when a tool needs a library this machine's environment lacks, the assistant
 * should say so and, with the user's agreement, install it. `command` group and in
 * `ALWAYS_ASK_TOOLS`, because it fetches and runs other people's code — the approval shows the
 * literal command, built by the same function that runs it. Never available to a schedule, where
 * nobody would see what was being installed.
 */
export function createInstallPackagesTool(
  context: PythonToolContext & { installCommand: (packages: readonly string[]) => string },
): Tool<InstallPackagesParams> {
  const invalid = (packages: readonly string[]): string[] => packages.filter((entry) => !isInstallableRequirement(entry))
  return {
    name: 'install_python_packages',
    group: 'command',
    description:
      'Install Python packages into the environment Python tools (py__*) run in. Use when a tool ' +
      'needs a package that is not installed — its description says so — and only after asking the ' +
      'user. Uses the configured package index. The user sees the exact command before it runs.',
    parametersSchema: installParams,
    async preview(params): Promise<ToolPreview> {
      const bad = invalid(params.packages)
      if (bad.length > 0) return { kind: 'text', text: `Refused: not package names — ${bad.join(', ')}.` }
      return { kind: 'command', command: context.installCommand(params.packages), cwd: context.toolsDir }
    },
    async execute(params): Promise<ToolResult> {
      const bad = invalid(params.packages)
      if (bad.length > 0) return { content: `Not package names: ${bad.join(', ')}.`, isError: true }
      if (context.installDeps === undefined) {
        return { content: context.installUnavailableReason ?? 'Installing packages is not available here.', isError: true }
      }
      const result = await context.installDeps(params.packages)
      await context.onChanged()
      if (result.error !== undefined) return { content: describeInstallFailure(result), isError: true }
      return {
        content: `Installed ${result.installed.join(', ')}. Tools that needed them can be used from the next message.`,
      }
    },
  }
}

/** The writable folder a tool is deleted from: the personal one when it lives there, else the save folder. */
function deletableToolFolder(context: PythonToolContext, name: string): string {
  const existing = context.findTool?.(name)
  const personal = context.personalToolsDir
  if (existing !== undefined && personal !== undefined && path.resolve(existing.sourceDir) === path.resolve(personal)) return personal
  return context.toolsDir
}

export function createDeletePythonTool(context: PythonToolContext): Tool<DeletePythonToolParams> {
  return {
    name: 'delete_python_tool',
    group: 'edit',
    description: 'Remove a Python tool and its registration.',
    parametersSchema: deleteParams,

    async preview(params): Promise<ToolPreview> {
      const filePath = await resolveToolPath(deletableToolFolder(context, params.name), params.name)
      // Shown as a diff to nothing, so the user sees exactly what is being removed rather
      // than just its name.
      return { kind: 'diff', path: filePath, before: await readIfPresent(filePath), after: '' }
    },

    async execute(params): Promise<ToolResult> {
      try {
        /*
         * Only the writable folder can be deleted from.
         *
         * A shared folder is a mirror of somebody else's, and one person's assistant must not be
         * able to remove a tool every colleague depends on. Said explicitly rather than left to
         * `force: true`, which would report success while deleting nothing — the tool would still
         * be listed afterwards with no explanation. The same rule skills already follow.
         */
        const existing = context.findTool?.(params.name)
        const own = deletableToolFolder(context, params.name)
        if (
          existing !== undefined &&
          path.resolve(existing.sourceDir) !== path.resolve(own)
        ) {
          return {
            content:
              `py__${params.name} lives in ${existing.sourceDir}, which is a read-only tools ` +
              'folder. Delete it where it is published, or remove the folder in Settings.',
            isError: true,
          }
        }

        const filePath = await resolveToolPath(own, params.name)
        await fs.rm(filePath, { force: true })
        await forgetTool(own, params.name)
        await context.onChanged()
        return { content: `Removed py__${params.name}.`, path: filePath }
      } catch (error) {
        return { content: error instanceof Error ? error.message : String(error), isError: true }
      }
    },
  }
}

/**
 * Adapts a registered Python tool into the ordinary `Tool` interface.
 *
 * The same move MCP tools make, and for the same reason: the agent loop, the approval gate
 * and mode filtering then treat a Python tool exactly like `execute_command`, with no
 * special-casing anywhere upstream. It is approval-gated for free.
 *
 * Group is `command`, not `read` — this executes arbitrary code, so it belongs with the
 * other thing that does, and Ask mode excludes it.
 */
export function adaptPythonTool(
  registered: {
    name: string
    description: string
    schema: Record<string, unknown>
    filePath: string
  },
  context: {
    worker: PythonWorker
    timeoutMs?: number
    /** Packages this tool needs that the environment lacks. See `missingPackages.ts`. */
    missingPackages?: string[] | undefined
    /** Whether `install_python_packages` can act here. */
    canInstall?: boolean
    /** From the tool's own header, for searches scoped to a project or author. */
    project?: string | undefined
    author?: string | undefined
    /** The tool declares `__always_ask__ = True`: every call asks, with no "Always allow". */
    alwaysAsk?: boolean | undefined
    /**
     * Blanks saved-credential values this session handed to Python tools, before the result
     * reaches the model - a tool that prints or returns the password it was given must not put it
     * into the conversation.
     */
    redact?: ((text: string) => string) | undefined
  },
): Tool<Record<string, unknown>> {
  const clean = context.redact ?? ((text: string) => text)
  const missing = context.missingPackages ?? []
  /*
   * Said in the description, so the model knows *before* calling — which is when it can still
   * tell the user and ask. Changes only when the environment does, like the tool list itself.
   */
  const needs =
    missing.length === 0
      ? ''
      : context.canInstall === true
        ? `NEEDS PACKAGES NOT INSTALLED HERE: ${missing.join(', ')}. Before calling it, tell the user and ask whether to install them with install_python_packages. `
        : `NEEDS PACKAGES NOT INSTALLED HERE: ${missing.join(', ')}. Light Code cannot install into this Python environment; tell the user which packages to install before calling it. `
  return {
    name: `py__${registered.name}`,
    group: 'command',
    ...(context.project !== undefined ? { project: context.project } : {}),
    ...(context.author !== undefined ? { author: context.author } : {}),
    ...(context.alwaysAsk === true ? { alwaysAsk: true } : {}),
    description:
      needs +
      (registered.description.length > 0 ? registered.description : `Python tool "${registered.name}".`),
    // Permissive locally; the schema the model sees is the derived one, passed through
    // untouched rather than round-tripped through zod, which would drop keywords (§11).
    parametersSchema: z.record(z.string(), z.unknown()),
    rawJsonSchema: registered.schema,

    async preview(params): Promise<ToolPreview> {
      return {
        kind: 'text',
        text: `Run ${registered.filePath}\n\nrun(${JSON.stringify(params, null, 2)})`,
      }
    },

    async execute(params, run): Promise<ToolResult> {
      try {
        const call = await context.worker.call(registered.name, registered.filePath, params, {
          ...(run?.signal !== undefined ? { signal: run.signal } : {}),
          // Reloaded every call: the file is the source of truth, and an edit between calls
          // must take effect without restarting the session (§13).
          reload: true,
          ...(context.timeoutMs !== undefined ? { timeoutMs: context.timeoutMs } : {}),
        })
        const printed = call.stdout.trim()
        const value =
          typeof call.result === 'string' ? call.result : JSON.stringify(call.result, null, 2)
        return { content: clean(printed.length > 0 ? `${value}\n\n--- stdout ---\n${printed}` : value) }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const traceback = (error as { traceback?: string }).traceback
        const text = traceback !== undefined ? `${message}\n\n${traceback}` : message
        // A missing module is the one failure the user can fix in a click, so say how.
        const module = /No module named ['"]([\w.]+)['"]/.exec(text)?.[1]
        const advice =
          module === undefined
            ? ''
            : context.canInstall === true
              ? `\n\nThe module "${module}" is not installed in the tools' Python environment. Ask the user whether to install the package that provides it (install_python_packages), then call this tool again.`
              : `\n\nThe module "${module}" is not installed in the tools' Python environment, and Light Code cannot install into it. Tell the user which package to install.`
        return { content: clean(text + advice), isError: true }
      }
    },
  }
}
