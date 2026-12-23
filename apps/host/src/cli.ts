#!/usr/bin/env node
/**
 * Replaced at build time by esbuild's `define` with the version from `package.json`.
 *
 * Declared rather than imported: the bundle has no manifest beside it to read, which is the same
 * reason the operator guide and the Python worker are inlined. The fallback is a visible string
 * rather than a plausible number, because a *wrong* version is worse than an obviously absent one
 * — the entire reason anybody asks is to find out whether they are on the copy they think.
 */
declare const __LC_VERSION__: string | undefined
const VERSION =
  typeof __LC_VERSION__ === 'string' ? __LC_VERSION__ : 'unknown (not a packaged build)'

/*
 * First, and before anything that might read a web global at import time.
 *
 * A dependency written against Node 18 that captures `fetch` or `ReadableStream` at module scope
 * would capture the absence instead, and fail later with a ReferenceError naming nothing in this
 * repository. `nodeCompat.test.ts` asserts this import stays at the top.
 */
import { installNodeCompat } from './nodeCompat.js'
import { installCrashDiagnostics } from './crashDiagnostics.js'
import { publicAddressFor, publicLaunchUrl } from './publicUrl.js'

const compat = installNodeCompat()

import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { parseVaultKey } from './vaultCrypto.js'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import envPaths from 'env-paths'
import { checkConnectionFile, describeProxyEnvironment, findFireCodeHelper, findFireCodeQdrant, openFireCodeVault, type FireCodeVault, JUPYTER_CONNECTION_ENV, personalLibraryDir, sharedMachineApprovalsFile, parseJupyterHubSpec, type JupyterHubSpec } from '@light-code/core'
import type { IdentityProvider } from './identity.js'
import { PythonToolIdentity, resolveIdentity } from './identityTool.js'
import { ProxyHeaderIdentity, validateTrustedProxies } from './proxyIdentity.js'
import { adminListPolicy } from './roles.js'
import { gunzipSync } from 'node:zlib'
import { CLIENT_ASSET_BYTES } from './generated/clientAssets.js'
import { SOURCE_PACK } from './generated/sourcePack.js'
import { OPERATOR_GUIDE } from './generated/operatorGuide.js'
import { guidePage } from './guideHtml.js'
import { renderGuide } from './guideText.js'
import { SharedConfigStore } from './sharedConfig.js'
import { startServer } from './server.js'
import { StdioControl } from './controlChannel.js'
import { runOpenCodeRelay } from './opencodeRelay.js'
import { openCodeApiOf, prepareOpenCode, runOpenCodeCli } from './opencodeCli.js'
import { randomBytes } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { MCP_BROKER_PIPE_ENV, MCP_BROKER_TOKEN_ENV, openCodeFolder, openWithDefaultApp, type OpenCodeApi, type PreparedReport } from '@light-code/core'

/**
 * The line of a failure that actually says what went wrong.
 *
 * A Python traceback ends with the useful sentence and begins with a header; taking the first
 * line printed "The identity function failed:" and nothing else, which is a banner telling the
 * reader only that they must go and look somewhere else.
 */
function lastMeaningfulLine(problem: string): string {
  const lines = problem
    .split(String.fromCharCode(10))
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.endsWith(':'))
  return lines[lines.length - 1] ?? problem.trim()
}

/**
 * `npx light-code` — starts a local server and opens the system browser.
 *
 * Loopback and single-user by default. `--server` shares it, which changes one thing:
 * **configuration becomes read-only for everyone except the administrators named on the
 * command line**.
 *
 * **`--server` does not make multi-user hosting safe.** Every user's shell commands, MCP
 * servers and Python tools still run as *this process's* account, over this account's files.
 * Locking configuration stops a user repointing the gateway or spawning a server of their
 * choosing; it does not stop them reading anything this account can read. §14's real fix — one
 * OS account or container per session — is still not built, and `docs/hosting.md` says so in
 * those terms.
 */
async function main(): Promise<void> {
  /*
   * More of Node's background threads, set before anything uses them. File reads, DNS lookups and some crypto share
   * one small pool (4 by default): one slow network path or a slow name lookup can hold all four, and every other
   * file read waits behind it. Reported: a chat took four and a half minutes to load its skills and Python tools -
   * plain file reads, finishing together, the shape of a starved pool. Only takes effect if set this early; a value
   * the user set themselves is kept.
   */
  process.env['UV_THREADPOOL_SIZE'] ??= '32'
  // Everything after a lone -- is OpenCode's (fire-open-code --cli), never read as a flag of ours.
  const allArgs = process.argv.slice(2)
  const passThroughAt = allArgs.indexOf('--')
  const args = passThroughAt >= 0 ? allArgs.slice(0, passThroughAt) : allArgs
  if (args.includes('--help') || args.includes('-h')) {
    process.stdout.write(usage())
    return
  }

  /*
   * The operator guide, from the terminal.
   *
   * Printed rather than opened in a browser: this is read while setting a server up, frequently
   * over SSH on a box with no browser and often piped into `less`. It is the same document as
   * `docs/hosting.md`, baked into the bundle so it exists in a published install where there is
   * no `docs/` directory at all.
   */
  /*
   * Fire Open Code: one of the user's MCP servers, started in its working folder (`--mcp-run <folder> -- program
   * args...`). OpenCode 1.x has no working folder for an MCP server, so the layer starts it through this, which
   * starts the program there with stdin, stdout and stderr passed straight through and exits with its code.
   */
  if (args[0] === '--mcp-run') {
    const folder = args[1]
    const rest = passThroughAt >= 0 ? allArgs.slice(passThroughAt + 1) : []
    if (folder === undefined || rest.length === 0) {
      process.stderr.write('light-code --mcp-run <folder> -- <program> [arguments]\n')
      process.exit(2)
    }
    // cross-spawn, as the MCP SDK starts a server for Light Code: an npm `.cmd` launcher (npx, uv) starts on Windows too.
    const { default: crossSpawn } = await import('cross-spawn')
    const child = crossSpawn(rest[0] as string, rest.slice(1), { cwd: folder, stdio: 'inherit', windowsHide: true })
    child.on('error', (error) => {
      process.stderr.write(`Could not start ${rest[0] as string} in ${folder}: ${error.message}\n`)
      process.exit(127)
    })
    child.on('exit', (code) => process.exit(code ?? 1))
    return
  }
  // Fire Open Code: OpenCode starts this as its `firecode` MCP server; it relays to the codebase's host.
  if (args.includes('--opencode-mcp')) {
    const at = args.indexOf('--mcp-server')
    await runOpenCodeRelay(at >= 0 ? args[at + 1] : undefined)
    return
  }

  if (args.includes('--guide')) {
    /*
     * A page, because a guide is something you read and a wall of markdown in a console is the
     * format people were trying to get away from.
     *
     * Written to a temp file and opened with the OS handler rather than served: no port, no
     * process left running, and it works with no network at all — which matters, because the
     * deployment this guide is written for is frequently airgapped.
     *
     * `--no-open` still prints, which is the right answer over SSH and when piping into a pager.
     */
    if (args.includes('--no-open')) {
      process.stdout.write(renderGuide(process.stdout.isTTY === true))
      process.stdout.write('\n')
      return
    }
    const file = path.join(os.tmpdir(), 'light-code-guide.html')
    await fs.writeFile(file, guidePage(OPERATOR_GUIDE), 'utf8')
    process.stdout.write(`Opening the guide: ${file}\n(--guide --no-open prints it instead.)\n`)
    openBrowser(pathToFileURL(file).href)
    return
  }

  /*
   * The source, for somewhere GitHub cannot be reached.
   *
   * Baked into this bundle, so the single file `--export-pkg` writes carries its own source as
   * well as the application. One thing to take in, which is the whole point where nothing can be
   * downloaded on arrival.
   */
  if (args.includes('--export-code')) {
    await exportCode(valueOf(args, '--export-code'))
    return
  }

  /*
   * A copy of this bundle, to carry somewhere that has Node and nothing else.
   *
   * Asked for by somebody whose colleagues can install Node but cannot reach an artifactory: a
   * tarball is no use if `npm install` cannot resolve it. The server has bundled its own
   * dependencies for a while for that reason; inlining the browser assets finished the job, so
   * this file needs nothing beside it.
   *
   * **It copies the running file rather than a build artifact kept for the purpose.** There is
   * then nothing that can go stale: what you hand over is byte-for-byte what just ran. The
   * alternative — building a second `standalone.js` and shipping it — is one more thing to
   * rebuild and exactly the shape that once put a dead `extension.js` in a VSIX (§19).
   */
  if (args.includes('--export-pkg')) {
    await exportPackage(valueOf(args, '--export-pkg'))
    return
  }

  /*
   * An unrecognised flag is reported, not ignored.
   *
   * A stale `npx` cache served a version that predated `--server`, which accepted the flag
   * silently and started in single-user mode — so the operator believed configuration was
   * locked when it was not. A flag that does nothing is worse than one that errors, and worse
   * still when the thing it was supposed to do is a restriction.
   */
  /*
   * Answered before anything else, including the unknown-flag check.
   *
   * It is the one question worth asking *because* something else went wrong, so it must work on a
   * copy too old to understand whatever else was typed.
   */
  if (args.includes('--version') || args.includes('-v')) {
    process.stdout.write(`${VERSION}\n`)
    return
  }

  const unknown = args.filter((arg) => arg.startsWith('--') && !KNOWN_FLAGS.has(arg))
  if (unknown.length > 0) {
    process.stderr.write(
      `light-code: unknown option${unknown.length === 1 ? '' : 's'} ${unknown.join(', ')}\n` +
        `If you expected this to work, you may be on an older cached copy. This one is ` +
        `${VERSION}. Try:\n  npx @chosengeneration/light-code@latest --help\n`,
    )
    process.exit(2)
  }

  /*
   * `--admin` changed meaning, so the old form is an error rather than a reinterpretation.
   *
   * It used to take an id — `--admin alice` named an administrator. It is now a boolean that
   * opens the administrator's URL, and ids moved to `--admin-id`. Silently accepting the old
   * spelling would name nobody and open admin mode instead, which is the precise failure this
   * CLI already learned once with an unknown flag: something that quietly does the wrong thing
   * beats something that errors, only for the person who wrote it.
   */
  const strayAdminValue = valuesOf(args, '--admin')
  if (strayAdminValue.length > 0) {
    process.stderr.write(
      `light-code: --admin no longer takes a value.\n` +
        `  --admin           opens the administrator's interface\n` +
        `  --admin-id <id>   names an administrator (repeatable)\n` +
        `Did you mean: --admin-id ${strayAdminValue.join(' --admin-id ')}\n`,
    )
    process.exit(2)
  }

  const serverMode = args.includes('--server')
  const adminMode = args.includes('--admin')
  const adminIds = valuesOf(args, '--admin-id')
  const trustedProxies = valuesOf(args, '--trust-proxy')
  const userHeader = valueOf(args, '--user-header')
  /*
   * Who this server is running as, according to a function the operator wrote.
   *
   * Requested for an environment whose own libraries are the only thing that knows. See
   * `identityTool.ts` for why it runs here, before any session, rather than as a registered tool:
   * the tool registry lives behind per-user config, and reading the config of a user you have not
   * identified yet has no good end.
   */
  const identityTool = valueOf(args, '--identity-tool')
  const identityPython = valueOf(args, '--identity-python') ?? 'python3'
  /*
   * Where credentials come from, when the environment's own libraries hold them.
   *
   * A secret store source rather than a tool the assistant can call: the places that need a
   * credential are the gateway key, a search cluster's username and password, a certificate
   * passphrase and an MCP server's environment, and every one of those already resolves through
   * `SecretStore`. A tool the model called would put the password in the transcript.
   */
  const credentialTool = valueOf(args, '--credential-tool')
  const credentialPython = valueOf(args, '--credential-python') ?? identityPython
  /*
   * The Jupyter kernel this session's Python tools run inside.
   *
   * For the case this exists for: a notebook launches Light Code and wants its tools to see the
   * session's own state. The notebook passes its own connection file, because a kernel is the
   * only thing that knows which kernel it is - `from ipykernel import get_connection_file`.
   *
   * Set into the environment rather than threaded through `startServer`, because that variable
   * is what the Python worker reads in any case, and a second route to the same fact is the
   * drift this repository keeps paying for. It also means a notebook that spawns us can set the
   * variable directly and skip the flag entirely.
   */
  const jupyterKernel = valueOf(args, '--jupyter-kernel')
  if (jupyterKernel !== undefined) {
    const resolved = path.resolve(jupyterKernel)
    const check = await checkConnectionFile(resolved)
    if (!check.ok) {
      // Refused at startup rather than at the first tool call, for Test Connection's reason
      // (section 10): a path that is wrong should say so while somebody is looking at it.
      process.stderr.write(`light-code: ${check.problem}
`)
      process.exitCode = 1
      return
    }
    process.env[JUPYTER_CONNECTION_ENV] = resolved
  }
  const workspaceRoot = path.resolve(valueOf(args, '--workspace') ?? process.cwd())
  const dataDir = valueOf(args, '--data-dir') ?? envPaths('light-code', { suffix: '' }).data
  /*
   * Settings and secrets kept somewhere other than the data directory.
   *
   * For Light Code Fire Code, which points a codebase at a config that already exists (the VS Code
   * extension's, say) and shares one secrets file across every codebase it runs. One person's
   * files only: on a shared server every user would be handed the same settings and keys.
   */
  const configFileArg = valueOf(args, '--config-file')
  const secretsFileArg = valueOf(args, '--secrets-file')
  if ((configFileArg !== undefined || secretsFileArg !== undefined) && args.includes('--server')) {
    process.stderr.write(
      'light-code: --config-file and --secrets-file are for one person on their own machine, and --server has many users. Leave them out on a shared server.\n',
    )
    process.exitCode = 1
    return
  }
  const configFile = configFileArg === undefined ? undefined : path.resolve(configFileArg)
  const secretsFile = secretsFileArg === undefined ? undefined : path.resolve(secretsFileArg)
  /*
   * Fire Code's vault: the key that encrypts the secrets file arrives as the first line on
   * stdin, never as an argument (visible in the process list) or a variable (inherited by every
   * command the agent runs). And the list of saved credentials, for the settings pickers.
   */
  let secretsKey: Buffer | undefined
  if (args.includes('--secrets-key-stdin')) {
    secretsKey = parseVaultKey(await readStdinLine())
    if (secretsKey === undefined) {
      process.stderr.write('light-code: --secrets-key-stdin expected 64 hex characters on the first line of stdin.\n')
      process.exitCode = 1
      return
    }
  }
  /*
   * `fire-opencode --cli`: the same key from the environment, because there stdin is the terminal OpenCode draws in. Read
   * and removed before anything is started, so no command, server or tool this host starts inherits it.
   */
  if (args.includes('--secrets-key-env')) {
    const given = process.env['LIGHT_CODE_SECRETS_KEY']
    delete process.env['LIGHT_CODE_SECRETS_KEY']
    secretsKey = given === undefined ? undefined : parseVaultKey(given)
    if (secretsKey === undefined) {
      process.stderr.write('light-code: --secrets-key-env expected 64 hex characters in LIGHT_CODE_SECRETS_KEY.\n')
      process.exitCode = 1
      return
    }
  }
  /*
   * Fire Code's control channel: stdin stays open after the key, and Fire Code's monitoring answers there.
   * One person's machine only - on a shared server stdin is the operator's terminal.
   */
  const control = args.includes('--control-stdin') && !args.includes('--server') ? new StdioControl() : undefined
  control?.start(stdinRest)
  // Fire Code only, like the channel: a crash there is read from the log after the fact.
  if (control !== undefined) installCrashDiagnostics(dataDir)
  const extraToolDirs = args.flatMap((arg, i) => (arg === '--extra-tool-folder' && args[i + 1] !== undefined ? [path.resolve(args[i + 1] as string)] : []))
  const fastFsArg = valueOf(args, '--fast-fs')
  /** The slim helper this package carries on Windows (`dist/bin`), used when Fire Code's is not installed. */
  const bundledHelper = (): string | undefined => {
    const candidate = path.join(__dirname, 'bin', 'fire-fs.exe')
    return process.platform === 'win32' && existsSync(candidate) ? candidate : undefined
  }
  /*
   * Fire Code passes its helper. Run on its own, on a machine where Fire Code is installed, the host uses
   * that install's helper (it records where it is) - but never on a shared server, where the helper of
   * whoever installed Fire Code on the box is not something every user should be running.
   */
  const fastFs =
    fastFsArg !== undefined && existsSync(fastFsArg)
      ? path.resolve(fastFsArg)
      : fastFsArg === undefined && !args.includes('--server')
        ? (findFireCodeHelper() ?? bundledHelper())
        : undefined
  // Fire Code's Qdrant: passed by Fire Code, else found where Fire Code is installed - never on a shared server.
  const qdrantArg = valueOf(args, '--qdrant')
  const qdrant = args.includes('--server') ? undefined : qdrantArg !== undefined && existsSync(qdrantArg) ? path.resolve(qdrantArg) : findFireCodeQdrant()
  const changeLedgerFile = valueOf(args, '--change-ledger')
  const mirrorDir = valueOf(args, '--mirror-dir')
  const codebaseDir = valueOf(args, '--codebase-dir')
  // Fire Code, every codebase on one settings file: what all their chats share, and the host that fills it at launch.
  const sharedCacheDir = valueOf(args, '--shared-cache-dir')
  // The codebases the preparing host also prepares Python for (repeatable).
  const prepareCodebases = args.flatMap((arg, i) => (arg === '--prepare-codebase' && args[i + 1] !== undefined ? [path.resolve(args[i + 1] as string)] : []))
  const prepareFile = valueOf(args, '--prepare')
  // The window's MCP server keeper (Fire Code), named in the environment and then removed from it, so nothing this
  // host starts - commands, Python, MCP servers - inherits the token.
  const mcpBroker = ((): { pipe: string; token: string } | undefined => {
    const pipe = process.env[MCP_BROKER_PIPE_ENV]
    const token = process.env[MCP_BROKER_TOKEN_ENV]
    delete process.env[MCP_BROKER_PIPE_ENV]
    delete process.env[MCP_BROKER_TOKEN_ENV]
    if (serverMode || pipe === undefined || pipe.length === 0 || token === undefined || token.length < 16) return undefined
    return { pipe, token }
  })()
  const mentionName = valueOf(args, '--mention-name')
  // A codebase that is JupyterHub folders: its connection, written by Fire Code (never a workspace file).
  const jupyterHubFile = valueOf(args, '--jupyter-hub')
  // Python tool code approved anywhere on this machine (Fire Code), shared by every codebase.
  const approvedToolsFile = valueOf(args, '--approved-tools')
  let jupyterHub: JupyterHubSpec | undefined
  if (jupyterHubFile !== undefined) {
    try {
      jupyterHub = parseJupyterHubSpec(await fs.readFile(jupyterHubFile, 'utf8'))
    } catch (error) {
      process.stderr.write(`light-code: --jupyter-hub ${jupyterHubFile}: ${error instanceof Error ? error.message : String(error)}\n`)
      process.exitCode = 1
      return
    }
  }
  /*
   * Every `--sibling-hub name=file`: the JupyterHub codebases beside this one, for `hub_browse`. A file
   * that cannot be read costs that one hub, never the launch - the codebase itself is unaffected.
   */
  const siblingHubs: { name: string; spec: JupyterHubSpec }[] = []
  for (const entry of valuesOf(args, '--sibling-hub')) {
    const at = entry.indexOf('=')
    if (at <= 0) continue
    const name = entry.slice(0, at)
    const file = entry.slice(at + 1)
    try {
      siblingHubs.push({ name, spec: parseJupyterHubSpec(await fs.readFile(file, 'utf8')) })
    } catch (error) {
      process.stderr.write(`light-code: --sibling-hub ${name}: ${error instanceof Error ? error.message : String(error)}
`)
    }
  }
  // Every `--sibling name=folder`: the other codebases open in Fire Code.
  const siblings = args
    .flatMap((arg, i) => (arg === '--sibling' && args[i + 1] !== undefined ? [args[i + 1] as string] : []))
    .map((value) => ({ name: value.slice(0, value.indexOf('=')).trim(), path: value.slice(value.indexOf('=') + 1).trim() }))
    .filter((s) => /^[A-Za-z0-9][A-Za-z0-9._-]+$/.test(s.name) && s.path.length > 0 && existsSync(s.path))
  const credentialsFileArg = valueOf(args, '--credentials-file')
  const credentialsFile = credentialsFileArg === undefined ? undefined : path.resolve(credentialsFileArg)
  const port = Number.parseInt(valueOf(args, '--port') ?? '0', 10)
  /*
   * How long the launch URL lives.
   *
   * Ten seconds suits a browser that opens itself. It is far too short when the URL has to be
   * carried by hand — into another application, a remote session, a phone — which is the case
   * this exists for. Capped at ten minutes: the token rides in a URL fragment that lands in shell
   * history and terminal scrollback, so a longer window is a longer time in which somebody reading
   * that can use it before you do.
   */
  /*
   * Serves with no bearer token at all.
   *
   * Asked for, to run locally without the launch-link exchange. Origin and Host are still
   * enforced — those are what stop a page in another tab posting to 127.0.0.1, and they are not
   * what this turns off. What it does turn off is the defence against another *process* on this
   * machine driving the agent, which §3 already declines to guarantee.
   */
  const noToken = args.includes('--no-token')
  /*
   * Names and origins to answer to beyond the ones the machine can work out for itself.
   *
   * Repeatable, like `--admin-id`. Needed for anything not derivable from this machine — a
   * reverse proxy, a container alias, or the app embedding this in an iframe.
   */
  const printUrl = args.includes('--print-url')
  const publicUrl = valueOf(args, '--public-url')
  const allowFrameAncestors = valuesOf(args, '--allow-frame-ancestor')
  const allowHosts = valuesOf(args, '--allow-host')
  const allowOrigins = valuesOf(args, '--allow-origin')
  const handoffSeconds = Math.min(
    600,
    Math.max(1, Number.parseInt(valueOf(args, '--handoff-seconds') ?? '10', 10) || 10),
  )
  /*
   * Still loopback unless asked otherwise, even in server mode. `--server` is about who owns
   * the settings; exposing the port is a separate decision that has to be made explicitly,
   * because binding every interface by accident is not a mistake anyone recovers from quietly.
   */
  const bindAddress = valueOf(args, '--bind')
  /*
   * Fire Open Code's tool host. The token comes from the environment, never the command line (any process can read
   * another's command line); the relay OpenCode starts is given the same one. One person's machine only.
   */
  // `--opencode-cli` (fire-open-code --cli) makes its own token: it starts OpenCode itself and hands it over.
  const openCodeCli = args.includes('--opencode-cli')
  const openCodeToken = openCodeCli ? randomBytes(24).toString('hex') : args.includes('--opencode-tools') ? process.env.LIGHTCODE_TOOLS_TOKEN : undefined
  if (openCodeCli && serverMode) {
    process.stderr.write('light-code: --opencode-cli cannot be used with --server.\n')
    process.exit(2)
  }
  if (!openCodeCli && args.includes('--opencode-tools') && (openCodeToken === undefined || openCodeToken.length < 16 || serverMode)) {
    process.stderr.write('light-code: --opencode-tools needs LIGHTCODE_TOOLS_TOKEN (16+ characters) in the environment, and cannot be used with --server.\n')
    process.exit(2)
  }
  // A shared server has no browser to open on the machine it runs on.
  const noOpen = args.includes('--no-open') || serverMode || printUrl

  /*
   * Shared mode needs real users, and the only source of those is the proxy in front. Refusing
   * to start without a trusted address is deliberate: the alternative is a server that appears
   * to have per-user settings while resolving everyone to the same person, which would silently
   * put one user's keys in front of another and look like it was working.
   */
  let identity: IdentityProvider | undefined
  let identityProblem: string | undefined

  if (identityTool !== undefined) {
    const resolved = await resolveIdentity({ interpreter: identityPython, file: identityTool })
    if (resolved.principal !== undefined) {
      identity = new PythonToolIdentity(resolved.principal, identityTool)
    } else {
      /*
       * Started anyway, and said loudly.
       *
       * Refusing to start would be defensible, but this function reaches libraries that are not
       * always up, and a server that will not come back because a lookup was briefly unavailable
       * is a worse failure than one that comes back saying exactly what is wrong. Storage falls
       * back to the ordinary single-user path, and the banner says so, so nobody concludes their
       * settings were lost when they were written somewhere else.
       */
      identityProblem = resolved.problem
    }
  }

  if (serverMode) {
    const bad = validateTrustedProxies(trustedProxies)
    if (bad.length > 0) {
      process.stderr.write(`light-code: --trust-proxy is not an IP address: ${bad.join(', ')}
`)
      process.exit(2)
    }
    if (trustedProxies.length === 0) {
      process.stderr.write(
        'light-code: --server needs --trust-proxy <address of your reverse proxy>.\n' +
          'Users are identified by a header the proxy sets, and a header is only believable\n' +
          'from an address you name — anything that can reach this port can type one.\n',
      )
      process.exit(2)
    }
    // A shared server has many users and the proxy is the only thing that can tell them apart,
    // so it wins over a function that answers for the process as a whole.
    identity = new ProxyHeaderIdentity({
      trustedProxies,
      ...(userHeader !== undefined ? { userHeader } : {}),
    })
  }

  /*
   * The administrator's own settings, beside the per-user directories rather than inside one.
   *
   * `--admin-id` seeds the list on every start and the interface can add to it. The command line
   * wins at startup deliberately: an operator who has locked themselves out needs a way back that
   * does not require the interface they cannot reach.
   */
  const sharedConfig = new SharedConfigStore(path.join(dataDir, 'shared.json'))
  const shared = await sharedConfig.load()
  const effectiveAdminIds = [...new Set([...shared.adminIds, ...adminIds])]
  if (adminIds.length > 0 && effectiveAdminIds.length !== shared.adminIds.length) {
    await sharedConfig.save({ adminIds: effectiveAdminIds })
  }

  const server = await startServer({
    workspaceRoot,
    dataDir,
    ...(configFile !== undefined ? { configFile } : {}),
    ...(secretsFile !== undefined ? { secretsFile } : {}),
    // Only for one person's machine: on a shared server stdout is the operator's log, not a desktop.
    ...(args.includes('--desktop-notify') && !serverMode ? { desktopNotify: true } : {}),
    ...(secretsKey !== undefined ? { secretsKey } : {}),
    ...(credentialsFile !== undefined ? { credentialsFile } : {}),
    // Not started by Fire Code, on this person's own machine: Fire Code's saved credentials when it is installed here
    // (platform/node/fireCodeVault.ts), through the helper this package carries, which has the `vault` operation.
    ...((): { fireCodeVault?: FireCodeVault } => {
      if (credentialsFile !== undefined || serverMode) return {}
      const vault = openFireCodeVault(bundledHelper() ?? fastFs)
      return vault !== undefined ? { fireCodeVault: vault } : {}
    })(),
    // Single-user only, like --config-file: on a shared server this would be every user reaching everywhere.
    ...(args.includes('--reach-anywhere') && !serverMode ? { reachAnywhere: true } : {}),
    ...(fastFs !== undefined ? { fastFs } : {}),
    // Excel, Outlook, Teams' keypress and Kerberos/NTLM: this package's own helper first, which is always as new as
    // the host; Fire Code's otherwise (inside Fire Code there is no bundled one, and its helper is the same build).
    ...((): { windowsHelper?: string } => {
      const helper = bundledHelper() ?? fastFs
      return helper !== undefined ? { windowsHelper: helper } : {}
    })(),
    ...(qdrant !== undefined ? { qdrant } : {}),
    // Fire Code's monitoring: the agent's tools while it is on, and the background executor.
    ...(control !== undefined && args.includes('--monitoring') ? { monitoring: control.channel() } : {}),
    // Asking the other codebases' agents, and answering theirs: Fire Code relays both (agents/codebaseAgents.ts).
    ...(control !== undefined ? { codebaseAgents: control.agents() } : {}),
    // The agentic workspace: Fire Code keeps the Jira queue and asks this chat to read it and work on it.
    ...(control !== undefined ? { agentic: control.agentic() } : {}),
    ...(control !== undefined && args.includes('--monitor-executor') ? { monitorExecutor: control.executor(), eagerSession: true } : {}),
    // An agentic workspace's chats are given work by Fire Code before any page opens them.
    ...(control !== undefined && args.includes('--eager-session') ? { eagerSession: true } : {}),
    ...(extraToolDirs.length > 0 ? { extraToolDirs } : {}),
    ...(args.includes('--shared-workspace') ? { sharedWorkspace: true } : {}),
    // Fire Open Code: serve our tools to OpenCode's relay, with the session open before any page (docs/fire-open-code.md).
    ...(openCodeToken !== undefined ? { openCodeToken, eagerSession: true } : {}),
    // The terminal is OpenCode's: the log goes to a file, and an approval opens the page rather than printing.
    ...(openCodeCli
      ? {
          logSink: ((file: string) => {
            mkdirSync(path.dirname(file), { recursive: true })
            return (line: string) => {
              try {
                appendFileSync(file, `${new Date().toISOString()} ${line}\n`)
              } catch {
                // A log that cannot be written must not stop the tools.
              }
            }
          })(path.join(dataDir, 'logs', 'opencode-cli.log')),
          onOpenCodeApproval: (() => {
            let lastOpened = 0
            return () => {
              // One page is enough while it is open; another only after a while.
              if (Date.now() - lastOpened < 60_000) return
              lastOpened = Date.now()
              const url = server.newLaunchUrl?.()
              if (url !== undefined) void openWithDefaultApp(url).catch(() => undefined)
            }
          })(),
        }
      : {}),
    ...(args.includes('--resume-interrupted') ? { resumeInterrupted: true } : {}),
    ...(args.includes('--no-schedules') ? { noSchedules: true } : {}),
    ...(siblings.length > 0 ? { siblings } : {}),
    ...(mirrorDir !== undefined ? { mirrorRoot: path.resolve(mirrorDir) } : {}),
    ...(codebaseDir !== undefined ? { codebaseDir: path.resolve(codebaseDir) } : {}),
    ...(sharedCacheDir !== undefined ? { sharedCacheDir: path.resolve(sharedCacheDir) } : {}),
    ...(prepareCodebases.length > 0 ? { prepareCodebases } : {}),
    // Opens the session with no page, does what a chat's start would, writes what it found and exits.
    ...(prepareFile !== undefined
      ? {
          eagerSession: true,
          onPrepared: (report: PreparedReport) => {
            try {
              mkdirSync(path.dirname(path.resolve(prepareFile)), { recursive: true })
              writeFileSync(path.resolve(prepareFile), JSON.stringify({ ...report, at: Date.now() }))
            } catch (error) {
              process.stderr.write(`light-code: could not write ${prepareFile}: ${error instanceof Error ? error.message : String(error)}\n`)
            }
            // A moment for the log and the tool list to reach the disk.
            setTimeout(() => process.exit(0), 500)
          },
        }
      : {}),
    ...(mcpBroker !== undefined ? { mcpBroker } : {}),
    ...(mentionName !== undefined && mentionName.length > 0 ? { mentionName } : {}),
    ...(jupyterHub !== undefined ? { jupyterHub } : {}),
    ...(siblingHubs.length > 0 ? { siblingHubs } : {}),
    /*
     * The machine's list of approved tool code: as named, else the one the VS Code extension and Fire Code
     * share - but never by default on a shared server, where one user's review must not stand for another's.
     */
    ...(approvedToolsFile !== undefined
      ? { machineApprovalsFile: path.resolve(approvedToolsFile) }
      : serverMode
        ? {}
        : { machineApprovalsFile: sharedMachineApprovalsFile() }),
    // "Only me" skills and tools: one person's, so never on a shared server.
    ...(serverMode ? {} : { personalDir: personalLibraryDir() }),
    /*
     * Where this host is shown, for the system prompt: the IDE the JetBrains plugin names (`--ide "PyCharm 2025.1"`),
     * Fire Code (it talks over --control-stdin), else a browser. Reported: Light Code in PyCharm said it was in VS Code.
     */
    editorName: (valueOf(args, '--ide') ?? '').trim().slice(0, 80) || (control !== undefined ? 'Fire Code' : 'a browser'),
    ...(changeLedgerFile !== undefined ? { changeLedger: { file: changeLedgerFile, chat: valueOf(args, '--chat-label') ?? 'another chat' } } : {}),
    /*
     * Decoded once, at startup.
     *
     * Per request would re-decode a megabyte of base64 for every page load, and the map is fixed
     * for the life of the process — the build produced it. This is also the last thing that read
     * from disk beside the bundle, which is what makes `--export-pkg` a single file.
     */
    clientAssets: Object.fromEntries(
      Object.entries(CLIENT_ASSET_BYTES).map(([name, encoded]) => [
        name,
        Buffer.from(encoded, 'base64'),
      ]),
    ),
    // A function because `HostServices` asks per turn — see there for the extension update
    // that made a single resolution wrong. Resolved once here and handed over as a constant:
    // nothing moves a server's own `node_modules` under it mid-run.
    ripgrepPath: ((resolved) => () => resolved)(resolveRipgrep()),
    ...(credentialTool !== undefined
      ? { credentialTool: { interpreter: credentialPython, file: credentialTool } }
      : {}),
    handoffSeconds,
    noToken,
    /*
     * A stated public address is trusted as a name and an origin.
     *
     * Otherwise `--public-url` would print a link that the server then refuses: the Host check
     * exists to catch DNS rebinding, and a proxy legitimately forwards the name the browser used.
     * Somebody who typed the address is telling us it is theirs, which is the same statement
     * `--allow-host` makes and this saves them making it twice.
     */
    allowFrameAncestors,
    allowHosts: [...allowHosts, ...trustedFromPublicUrl(publicUrl).hosts],
    allowOrigins: [...allowOrigins, ...trustedFromPublicUrl(publicUrl).origins],
    /*
     * A lapsed link is replaced rather than ending the session.
     *
     * Before this the only way back from pasting a URL a few seconds late was to stop the server
     * and start it again, losing the conversation and anything running with it. The fresh link is
     * printed to this terminal, which is where the first one was printed, so it reaches nobody it
     * had not already reached.
     *
     * Printed with a sentence, because a URL appearing on its own reads as the server having
     * restarted itself.
     */
    onHandoffLapsed: (reason) => {
      const fresh = server.newLaunchUrl?.()
      if (fresh === undefined) return
      process.stdout.write(
        `\n  That link ${reason === 'expired' ? 'expired' : 'had already been used'}. ` +
          `Here is a fresh one, good for ${String(handoffSeconds)} seconds:\n  ${fresh}\n\n`,
      )
      // The program that started this reads the prefixed line, so it can reload its pane itself.
      if (printUrl) process.stdout.write(`light-code-url: ${fresh}\n`)
    },
    port: Number.isNaN(port) ? 0 : port,
    ...(serverMode ? { roles: adminListPolicy(effectiveAdminIds), sharedConfig } : {}),
    ...(identity !== undefined ? { identity } : {}),
    ...(bindAddress !== undefined ? { bindAddress } : {}),
  })

  // The token is in the fragment, which the browser never sends to the server — that is
  // what makes it usable as a one-time handoff. It is single-use and expires in 10s.
  const launchUrl = `${server.url}${adminMode ? '/admin' : ''}/#t=${server.launchToken ?? ''}`
  if (openCodeCli && openCodeToken !== undefined) {
    const openCode = await server.openCode()
    if (openCode === undefined) {
      process.stderr.write('fire-open-code: the tool session did not start.\n')
      await server.close()
      process.exit(2)
    }
    const code = await runOpenCodeCli({
      dataDir,
      workspaceRoot,
      toolsUrl: server.url,
      token: openCodeToken,
      layer: openCode.layer,
      passThrough: passThroughAt >= 0 ? allArgs.slice(passThroughAt + 1) : [],
    })
    await server.close().catch(() => undefined)
    process.exit(code)
  }
  if (!openCodeCli && openCodeToken !== undefined) {
    // Fire Open Code's window: it runs OpenCode in a terminal tab of its own and needs to know how. The line carries
    // secret values for OpenCode's environment, so Fire Open Code reads it and never logs it.
    const openCode = await server.openCode()
    /** The environment OpenCode was last started with: a change to it (a new API key) needs a restart to reach it. */
    let startedWith = ''
    /*
     * OpenCode 2 runs a private `opencode serve` per tab (Fire Open Code starts it) that only answers with this
     * password, as Basic `opencode:<password>`. One per host process: the server and its screen get it in their
     * environment, the link sends it, and nothing else knows it.
     */
    const serverPassword = randomBytes(24).toString('base64url')
    let api: OpenCodeApi = 1
    const announce = async (restart = false): Promise<void> => {
      if (openCode === undefined) return
      try {
        const prepared = await prepareOpenCode({ dataDir, workspaceRoot, toolsUrl: server.url, token: openCodeToken, layer: openCode.layer })
        api = prepared.opencode === undefined ? 1 : await openCodeApiOf(prepared.opencode)
        const env = api === 2 ? { ...prepared.environment, OPENCODE_PASSWORD: serverPassword } : prepared.environment
        startedWith = JSON.stringify(prepared.environment)
        const args = (await openCode.link?.startArgs(api)) ?? []
        process.stdout.write(
          `light-code-opencode: ${JSON.stringify({ ready: { opencode: prepared.opencode ?? null, api, config: prepared.configPath, env, args, restart, missingSecrets: prepared.missingSecrets, missingText: prepared.missingText, skippedProviders: prepared.skippedProviders } })}\n`,
        )
      } catch (error) {
        process.stdout.write(`light-code-opencode: ${JSON.stringify({ failed: error instanceof Error ? error.message : String(error) })}\n`)
      }
    }
    if (openCode !== undefined) {
      await announce()
      /** Where on the tab's own server OpenCode's web page should open: this chat's conversation. */
      const sendWebPath = (): void => {
        void (async () => {
          const path = await openCode.link?.webPath().catch((error: unknown) => {
            process.stdout.write(`light-code-opencode: ${JSON.stringify({ web: { error: error instanceof Error ? error.message : String(error) } })}\n`)
            return null
          })
          if (path === null) return
          process.stdout.write(`light-code-opencode: ${JSON.stringify({ web: path === undefined ? { error: 'OpenCode is not running in this tab yet.' } : { path } })}\n`)
        })()
      }
      // A new session or a handoff: the web page goes to the new conversation now, not when OpenCode next restarts.
      openCode.link?.onConversationChange(sendWebPath)
      control?.onOpenCode((op, message) => {
        if (op === 'announce') void announce()
        // Fire Open Code started OpenCode on this port: follow it (plans, handoff, observers, config reloads).
        if (op === 'attach' && typeof message['port'] === 'number') {
          openCode.link?.attach(message['port'], api === 2 ? { api: 2, password: serverPassword, directory: openCodeFolder(workspaceRoot) } : {})
        }
        // The tab shows the terminal: which conversation OpenCode 2's screen should open (it starts only when looked at).
        if (op === 'terminal') {
          void (async () => {
            const args = (await openCode.link?.terminalArgs().catch(() => [])) ?? []
            process.stdout.write(`light-code-opencode: ${JSON.stringify({ terminal: { args } })}\n`)
          })()
        }
        // The tab switched to OpenCode's web page: where on the tab's own server it should open.
        if (op === 'web') sendWebPath()
        // Another OpenCode was chosen in Settings > OpenCode: prepare it, and have it started in place of this one.
        if (op === 'program' && typeof message['path'] === 'string') {
          process.env.FIRE_OPEN_CODE_OPENCODE = message['path']
          void announce(true)
        }
      })
      /*
       * A setting changed what OpenCode should have (opencode/config.ts). The layer is rewritten; a running OpenCode
       * re-reads it - unless its environment changed (a key it can only get at start) or the model was chosen, when
       * Fire Open Code starts it again on the same session.
       */
      openCode.link?.onLayerChange((change) => {
        void (async () => {
          try {
            const prepared = await prepareOpenCode({ dataDir, workspaceRoot, toolsUrl: server.url, token: openCodeToken, layer: openCode.layer })
            if (change.restart || JSON.stringify(prepared.environment) !== startedWith) await announce(true)
            else await openCode.link?.reload()
          } catch (error) {
            process.stderr.write(`OpenCode's layer could not be refreshed: ${error instanceof Error ? error.message : String(error)}\n`)
          }
        })()
      })
    } else {
      process.stdout.write(`light-code-opencode: ${JSON.stringify({ failed: 'The tool session did not start.' })}\n`)
    }
  }
  /*
   * Where a browser can actually reach this, which on a server is rarely where it binds.
   *
   * Reported from a JupyterHub host: the banner printed 127.0.0.1, there is no browser on that
   * machine, and the only way out was the hub's proxy at `/user/<name>/proxy/<port>/` — which the
   * user had to have a script written to discover. JupyterHub tells every process it starts where
   * it lives, so this is derivable rather than something to reconstruct.
   */
  const publicAddress = publicAddressFor(new URL(server.url).port === '' ? 80 : Number(new URL(server.url).port), {
    ...(publicUrl !== undefined ? { publicUrl } : {}),
    env: process.env,
  })
  process.stdout.write(
    `\nLight Code ${VERSION}\n  workspace  ${workspaceRoot}\n  data       ${dataDir}\n  listening  ${server.url}\n`,
  )
  /* What to hand the reader: the public address when one was found, the bound one otherwise. */
  const reachableUrl =
    publicAddress === undefined
      ? noToken
        ? server.url
        : launchUrl
      : publicLaunchUrl(publicAddress, adminMode, noToken ? '' : (server.launchToken ?? ''))

  /*
   * The machine-readable line, on its own and prefixed.
   *
   * A program that started this one needs to know where it went, and the banner is prose written
   * for a person: it wraps, it explains, and what it says varies with a dozen flags. Parsing that
   * is a plugin which breaks the next time a sentence is reworded.
   *
   * Prefixed rather than printed bare so a reader can scan for its own line instead of assuming an
   * ordering — a proxy warning or a Node compatibility note may legitimately come first.
   */
  if (printUrl) process.stdout.write(`light-code-url: ${reachableUrl}\n`)

  if (publicAddress !== undefined) {
    process.stdout.write(
      `  open       ${reachableUrl}
` +
        `             via ${publicAddress.source}
`,
    )
  }
  if (noToken) {
    /*
     * Printed every start rather than only when the flag is typed.
     *
     * The choice is made once and the server then listens for days. Somebody who turned this
     * on to get past a launch link on Monday is not thinking about it on Thursday, and a
     * line in the banner is the only thing that will still be in front of them.
     */
    process.stdout.write(
      `  auth       none — --no-token. Any program on this machine can drive this
` +
        `             server as you. Origin and Host are still checked, so a web page
` +
        `             cannot. Stop it when you are done.
`,
    )
  }
  /*
   * Said only when something was actually supplied, which on Node 18 and above is never.
   *
   * A line nobody needs is noise; a session behaving oddly on an old runtime should be
   * diagnosable from the banner rather than by working out which Node the user has.
   */
  if (compat.installed.length > 0) {
    process.stdout.write(
      `  node       ${compat.nodeVersion} — supplied ${String(compat.installed.length)} web global(s) Node 18 makes standard
`,
    )
  }
  /*
   * Said when the machine has a proxy configured, because that is the line that would have saved
   * a long hunt.
   *
   * Reported: every other process on a Linux server reached the gateway and this one hung.
   * `undici` ignores these variables where curl, wget and pip honour them, so we were the only
   * program going direct into a firewall that drops rather than refuses. It is honoured now — and
   * saying so on every start means the next person can see in one line which way their traffic is
   * going, instead of inferring it from a spinner.
   */
  const proxyLine = describeProxyEnvironment()
  if (proxyLine !== undefined) {
    process.stdout.write(`  proxy      ${proxyLine}\n`)
  }

  /*
   * Said on every start when a tool is configured, working or not.
   *
   * Which user your settings are filed under is not something to have to deduce, and the case
   * that matters is the one where the lookup failed: the fallback is a different directory, and
   * somebody whose configuration appears empty should be able to see why in the same place they
   * saw it come up.
   */
  if (identityTool !== undefined) {
    if (identityProblem === undefined) {
      process.stdout.write(`  user       ${identity?.describe ?? 'resolved'}\n`)
    } else {
      process.stdout.write(
        `  user       could not be resolved from ${path.basename(identityTool)} — using the ` +
          `local default\n             ${lastMeaningfulLine(identityProblem)}\n`,
      )
    }
  }

  /*
   * Said when one is configured, because "where do my passwords come from" should not have to be
   * deduced from which flags were typed. The file it names, not its contents: this line goes to a
   * terminal and frequently into a log.
   */
  if (credentialTool !== undefined) {
    process.stdout.write(
      `  secrets    ${path.basename(credentialTool)} — values stored as tool:<name> are fetched from it
`,
    )
  }

  if (serverMode) {
    const who =
      effectiveAdminIds.length === 0
        ? 'nobody — no --admin-id was given, so configuration is frozen'
        : `${String(effectiveAdminIds.length)} administrator(s)`
    process.stdout.write(`  mode       shared — settings are read-only except for ${who}\n`)
    /*
     * Printed on every start rather than left to the docs. An operator sharing this needs
     * to know that locking settings is not isolation *before* anyone else logs in.
     */
    process.stdout.write(
      `\n  Shared mode locks settings, not privileges: every user's commands run as this\n` +
        `  account, over this account's files. See docs/hosting.md before sharing it.\n`,
    )
  }
  process.stdout.write('\n')
  /*
   * Two different things to say, because the two modes hand off differently.
   *
   * Shared mode has no handoff token — the proxy authenticates every request — so printing one
   * meant printing `#t=` with nothing after it and telling the operator to paste it within ten
   * seconds. Instructions for a mechanism that is not running are worse than none: they send
   * someone looking for a token that was never minted.
   */
  if (serverMode) {
    process.stdout.write(
      `  users          ${server.url}/\n` +
        `  administrators ${server.url}/admin\n\n` +
        `Both go through your proxy. Anyone reaching /admin directly is an administrator.\n\n`,
    )
  } else {
    process.stdout.write(
      /*
       * No deadline where there is no token.
       *
       * The same flaw this file already records for shared mode, arriving through a different
       * door: printing `#t=` with nothing after it and telling somebody to paste it within ten
       * seconds sends them looking for a token that was never minted. Instructions for a
       * mechanism that is not running are worse than none.
       */
      /*
       * The *reachable* address, which on a server is not the one it binds to.
       *
       * This line is the one people copy, so printing loopback here undid the whole point of
       * working the public address out: the useful URL scrolled past above it, and the useless
       * one had the last word.
       */
      noToken
        ? `${noOpen ? 'Serving on' : 'Opening'} ${server.url}` +
            `\n(If the browser does not open, open this \u2014 there is no time limit:)` +
            `\n${reachableUrl}\n\n`
        : `${noOpen ? 'Serving on' : 'Opening'} ${server.url}` +
            `\n(If the browser does not open, paste this within ${String(handoffSeconds)} seconds:)` +
            `\n${reachableUrl}\n\n` +
            (handoffSeconds === 10
              ? '  Not long enough? Start with --handoff-seconds 120.\n' +
                '  If it does lapse, a fresh link is printed here \u2014 no need to restart.\n\n'
              : '  If it does lapse, a fresh link is printed here \u2014 no need to restart.\n\n'),
    )
  }

  if (!noOpen) openBrowser(noToken ? server.url : launchUrl)

  const shutdown = (): void => {
    process.stdout.write('\nStopping.\n')
    void server.close().then(() => process.exit(0))
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

/**
 * Every flag this version understands.
 *
 * Kept beside `usage()` deliberately — the two drift the moment they live apart, and a flag
 * missing from here is rejected outright rather than quietly ignored, which is the loud
 * failure to have.
 */
const KNOWN_FLAGS = new Set([
  '--help',
  '--export-pkg',
  '--export-code',
  '-h',
  '--version',
  '-v',
  '--handoff-seconds',
  '--workspace',
  '--port',
  '--data-dir',
  '--config-file',
  '--secrets-file',
  '--desktop-notify',
  '--secrets-key-stdin',
  '--secrets-key-env',
  '--control-stdin',
  '--monitoring',
  '--monitor-executor',
  '--eager-session',
  // Fire Open Code (docs/fire-open-code.md).
  '--opencode-cli',
  '--opencode-tools',
  '--opencode-mcp',
  '--mcp-server',
  '--extra-tool-folder',
  '--credentials-file',
  '--reach-anywhere',
  '--fast-fs',
  '--qdrant',
  '--shared-workspace',
  '--resume-interrupted',
  '--no-schedules',
  '--sibling',
  '--change-ledger',
  '--chat-label',
  '--mirror-dir',
  '--codebase-dir',
  '--shared-cache-dir',
  '--prepare-codebase',
  '--prepare',
  '--mention-name',
  '--jupyter-hub',
  '--sibling-hub',
  '--approved-tools',
  '--no-open',
  '--no-token',
  '--public-url',
  '--print-url',
  '--ide',
  '--allow-host',
  '--allow-origin',
  '--allow-frame-ancestor',
  '--server',
  '--admin',
  '--admin-id',
  '--trust-proxy',
  '--user-header',
  '--identity-tool',
  '--identity-python',
  '--credential-tool',
  '--credential-python',
  '--jupyter-kernel',
  '--bind',
  '--guide',
])

/** Every value given for a repeatable flag, so `--admin a --admin b` works. */
/**
 * The host and origin a stated public URL implies.
 *
 * Absent for a bare path — which is what JupyterHub gives, since the hub's own name is not
 * something this process is told. Nothing is guessed: a wrong entry here would widen the very
 * check it is meant to satisfy.
 */
function trustedFromPublicUrl(value: string | undefined): { hosts: string[]; origins: string[] } {
  if (value === undefined || !/^https?:\/\//i.test(value.trim())) return { hosts: [], origins: [] }
  try {
    const url = new URL(value.trim())
    return { hosts: [url.host], origins: [url.origin] }
  } catch {
    // Not a URL. Left alone rather than half-parsed: the flag is also used for the printed link,
    // and a value this cannot read is one the user should see verbatim and fix.
    return { hosts: [], origins: [] }
  }
}

function valuesOf(args: string[], flag: string): string[] {
  const values: string[] = []
  for (let index = 0; index < args.length; index++) {
    if (args[index] !== flag) continue
    const value = args[index + 1]
    if (value !== undefined && !value.startsWith('--')) values.push(value)
  }
  return values
}

function valueOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  if (index === -1) return undefined
  return args[index + 1]
}

/**
 * Ripgrep resolution stays in the host, never core — a top-level import of it from core
 * once shipped a VSIX that could not activate at all (§19). The require is inside a
 * function for the same reason: an import would be hoisted back to the top.
 */
/**
 * The first line of stdin, which Fire Code writes first - and whatever came after it on the same read,
 * which with `--control-stdin` is the start of the control channel (`controlChannel.ts`).
 */
let stdinRest = ''
function readStdinLine(): Promise<string> {
  return new Promise((resolve) => {
    let text = ''
    const done = (): void => {
      process.stdin.removeAllListeners('data')
      process.stdin.pause()
      const at = text.indexOf('\n')
      stdinRest = at === -1 ? '' : text.slice(at + 1)
      resolve(text.split(/\r?\n/)[0] ?? '')
    }
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk: string) => {
      text += chunk
      if (text.includes('\n')) done()
    })
    process.stdin.once('end', done)
  })
}

function resolveRipgrep(): string | undefined {
  /*
   * A binary the program that started this one ships beside itself. Light Code Fire Code carries rg.exe
   * in its package rather than depending on `@vscode/ripgrep`, whose install script downloads the
   * binary from GitHub — the step that fails on an office network, and the reason Fire Code installs
   * with no scripts at all.
   */
  const bundled = process.env.LIGHT_CODE_RIPGREP
  if (bundled !== undefined && bundled.length > 0 && existsSync(bundled)) return bundled
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require('@vscode/ripgrep') as { rgPath: string }).rgPath
  } catch {
    return undefined
  }
}

/**
 * Writes a copy of this bundle somewhere it can be carried.
 *
 * ## Why it copies itself
 *
 * Nothing can go stale: what is handed over is byte-for-byte what just ran. Building a separate
 * `standalone.js` and shipping it would be one more artifact to keep in step, which is exactly the
 * shape that once put a dead `extension.js` into a VSIX (§19).
 *
 * ## Why the extension matters and is chosen rather than accepted
 *
 * Node decides a file's module kind from its extension, and this bundle is CommonJS precisely so
 * that `node light-code-pkg` works under any name. A name with an extension is taken as given —
 * somebody who asks for `.mjs` gets `.mjs` and a clear failure — but a bare name is left bare,
 * because that is the form people were told to use and CommonJS runs under it.
 *
 * `source` is passed in rather than read here so this is testable without a bundle to run.
 */
export async function writePackageCopy(
  source: string,
  target: string | undefined,
): Promise<string> {
  const destination = path.resolve(target ?? 'light-code-pkg')
  await fs.mkdir(path.dirname(destination), { recursive: true })
  await fs.copyFile(source, destination)
  return destination
}

/**
 * Writes the baked source tree into a directory.
 *
 * ## Why files rather than an archive
 *
 * A zip or a tar would need a format implementing or a dependency adding, and the person on the
 * other end wants a working tree, not a file to unpack. Writing the files directly skips both.
 *
 * ## Why it refuses a directory that is not empty
 *
 * It writes several hundred files. Pointed at a folder somebody is already working in, the damage
 * is indistinguishable from a bad merge and there is nothing to undo it with — this is precisely
 * the machine where there is no `git`. Refusing costs one command; the other way round costs a
 * day. An existing *empty* directory is fine, which is what a freshly made one is.
 */
export async function writeSourceTree(pack: string, target: string): Promise<number> {
  if (pack.length === 0) {
    throw new Error(
      'This build carries no source. That happens when the bundle was not produced by ' +
        '`pnpm build` — see apps/host/esbuild.mjs.',
    )
  }

  const destination = path.resolve(target)
  try {
    const existing = await fs.readdir(destination)
    if (existing.length > 0) {
      throw new Error(
        `${destination} is not empty. Give a new directory — this writes several hundred files ` +
          'and will not merge them into work that is already there.',
      )
    }
  } catch (error) {
    // Not existing is the ordinary case, and the only one worth continuing past.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const files = JSON.parse(
    gunzipSync(Buffer.from(pack, 'base64')).toString('utf8'),
  ) as Record<string, string>

  for (const [relative, contents] of Object.entries(files)) {
    /*
     * Every path is checked, although every path came from our own build.
     *
     * This writes to an arbitrary directory on somebody's machine, and "the build would not
     * produce that" is not a boundary — the same rule `syncFromS3` follows about keys from a
     * bucket that is trusted.
     */
    if (relative.split('/').includes('..') || path.isAbsolute(relative)) {
      throw new Error(`Refusing to write "${relative}": it would land outside ${destination}.`)
    }
    const file = path.join(destination, relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, contents, 'utf8')
  }
  return Object.keys(files).length
}

async function exportCode(target: string | undefined): Promise<void> {
  const destination = path.resolve(target ?? 'light-code-src')
  const count = await writeSourceTree(SOURCE_PACK, destination)
  process.stdout.write(
    `Wrote ${String(count)} files to ${destination}\n` +
      `\n` +
      `To build it there:\n` +
      `  cd ${path.basename(destination)}\n` +
      `  pnpm install --ignore-scripts\n` +
      `  pnpm build
` +
      `  node apps/host/dist/cli.cjs\n` +
      `\n` +
      `The lockfile travels with it, so install resolves the same versions rather than\n` +
      `whatever is newest on your mirror. This is the Node half: the VS Code extension\n` +
      `(apps/vscode) is not included, so the root package and smoke scripts are not either.\n`,
  )
}

async function exportPackage(target: string | undefined): Promise<void> {
  /*
   * `__filename` rather than `process.argv[1]`.
   *
   * An installed package is reached through a shim in `node_modules/.bin`, and argv[1] is that
   * shim — copying it would hand somebody a two-line launcher that points at a `node_modules`
   * they do not have. `__filename` is this bundle, which is the thing worth carrying. It exists
   * because the bundle is CommonJS; see `esbuild.mjs` for why it is.
   */
  const written = await writePackageCopy(__filename, target)
  const size = (await fs.stat(written)).size
  process.stdout.write(
    `Wrote ${written} (${String(Math.round(size / 1024))} KB)\n` +
      `\n` +
      `Copy it to a machine with Node ${'≥'} 17 and run:\n` +
      `  node ${path.basename(written)}\n` +
      `\n` +
      `It needs nothing else — no npm install, no node_modules, no network.\n` +
      `ripgrep is not bundled; search_files and list_files use a built-in search\n` +
      `instead, which is slower on very large repositories and otherwise the same.\n`,
  )
}

function openBrowser(url: string): void {
  const command =
    process.platform === 'win32' ? 'cmd' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  // `start` needs an empty title argument first, or it treats the URL as the window title.
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
  try {
    spawn(command, args, { detached: true, stdio: 'ignore' }).unref()
  } catch {
    // Headless or no handler registered. The URL is already printed above.
  }
}

function usage(): string {
  return `light-code — a local Light Code server in your browser

Usage: light-code [options]

  --workspace <dir>   Folder to work in (default: current directory)
  --version, -v       Print the version and exit
  --ide <name>        The IDE showing this panel (the JetBrains plugin passes it),
                      so the assistant knows it is not in VS Code
  --port <n>          Port to bind (default: an unused one)
  --data-dir <dir>    Where config, secrets and task history live
  --config-file <file>   Use this config.json instead of the one in the data
                      directory - an existing one, such as the VS Code
                      extension's, is used in place (not with --server)
  --secrets-file <file>  Keep secrets in this file instead (not with --server)
  --desktop-notify    Print each notification from the notify tool as a line
                      prefixed light-code-notify: for the program that started
                      this one (Light Code Fire Code shows them as Windows notifications)
  --secrets-key-stdin Read the key that encrypts --secrets-file from the first
                      line of stdin (64 hex characters). Used by Fire Code
  --secrets-key-env   The same key from LIGHT_CODE_SECRETS_KEY, removed from the
                      environment at once. Used by fire-opencode --cli
  --reach-anywhere    Let the assistant read any drive or share and write
                      anywhere, asking every time it writes outside the
                      workspace (not with --server). Used by Fire Code
  --resume-interrupted  Continue the turn the last run was cut off in (Fire Code
                      passes it after the agent stopped unexpectedly)
  --shared-workspace  Other agents work in this folder too (Fire Code's
                      chat tabs): Rollback undoes only this chat's files
  --sibling <name>=<folder>  Another codebase the agent may read, mentioned as
                      @name:path (repeatable; used by Fire Code)
  --change-ledger <file>  Shared by chats on one codebase: who changed which file,
                      so Rollback asks before undoing another chat's work
  --chat-label <name>  This chat's name in that ledger
  --mention-name <name>  This codebase's own @name, so @name:path works here too
  --jupyter-hub <file>  The workspace is a copy of folders on a JupyterHub server:
                      keep it in step and run code there (written by Fire Code)
  --sibling-hub <name=file>  Another codebase's JupyterHub connection, for
                      read-only hub_browse from this one (repeatable; Fire Code)
  --approved-tools <file>  Python tool code approved on this machine, shared by
                      every host given the same file: identical tools are
                      reviewed once (Fire Code)
  --mirror-dir <dir>  Keep copies of bucket folders here, shared with other
                      hosts on this machine (Fire Code), so a tool approved
                      once is approved for every codebase
  --codebase-dir <dir> What every chat on this codebase shares (Fire Code):
                      checkpoint objects, the created Python venv, index
                      bookkeeping and the codebase instructions
  --shared-cache-dir <dir>  What every codebase's chats share when they all use
                      one settings file (Fire Code): uv, the created venv, the
                      package check and the MCP servers' tool lists
  --prepare <file>    Do what a chat does when it starts (skills, Python, every
                      MCP server's tools), write a report to <file> and exit
  --prepare-codebase <dir>  With --prepare: also prepare this codebase's Python
                      (its venv, its tools' packages, approvals) (repeatable)
  --no-schedules      Leave this codebase's schedules to another process
                      (Fire Code's extra chat tabs, so a job runs once)
  --fast-fs <exe>     The fire-fs helper: adds find_files, read_many_files,
                      big_file and query_table
  --credentials-file <file>  Saved credentials offered in every secret field
                      (names only; values live in the secrets file)
  --no-open           Print the URL instead of launching a browser
  --no-token          Serve with no bearer token, so any request to the port is
                      accepted. Origin and Host are still checked, so a page in
                      another tab still cannot reach it — but any program running
                      as you can. For a local machine you trust.
  --handoff-seconds <n>  How long the launch link stays valid (default 10, max 600).
                      Raise it when carrying the URL by hand. It rides in the URL
                      fragment, so a longer window is longer for anyone reading
                      your scrollback to use it first.
  --server            Shared mode: configuration is read-only for everyone
                      except the administrators named below
  --admin             Open the administrator's interface (/admin) instead
  --admin-id <id>     An administrator's identity id (repeatable)
  --trust-proxy <ip>  Believe the user header from this address (repeatable).
                      Required in shared mode; without it every request is
                      refused, which is the safe direction to fail
  --user-header <h>   Header carrying the user id (default X-Forwarded-User)
  --identity-tool <f> Python file defining run() -> str, returning the current user id.
                      Settings, secrets and history are filed under whatever it returns.
  --identity-python <p>  Interpreter to run it with (default python3)
  --credential-tool <f>  Python file defining run(name) -> str or dict. A secret stored as
                      tool:<name> is fetched from it instead of being kept on disk; use
                      tool:<name>#field to pick one field of a dict.
  --credential-python <p>  Interpreter for it (defaults to --identity-python)
  --bind <address>    Interface to listen on (default: 127.0.0.1). Use 0.0.0.0 to
                      reach it from another machine; it then answers to this
                      machine's own hostname and addresses as well as localhost
  --print-url         Print the launch URL on its own line, prefixed light-code-url:,
                      then serve. For a program starting this and needing to know
                      where it went — an IDE plugin, a script. Implies --no-open.
  --public-url <u>    The address this is reachable at from a browser, when that is not
                      the one it binds. Printed as the link to open, and trusted as a
                      host and origin.
                      Under JupyterHub give only the hub's base URL — the
                      /user/<you>/proxy/<port>/ part is worked out, including the
                      port, which you cannot know before it starts.
  --allow-frame-ancestor <o>  A FURTHER origin allowed to embed this page in a
                      frame. The page's own origin is always allowed, so a proxy
                      serving it under your host - JupyterLab, say - can frame it
                      with no flag at all. Name one here only to embed it from a
                      different origin: framing is how clickjacking reaches an
                      approval dialog, so those are named rather than guessed.
  --allow-host <h>    An extra name to answer to, e.g. a reverse proxy or a
                      container alias (repeatable)
  --allow-origin <o>  An extra origin allowed to call it, e.g. an app embedding
                      this in an iframe (repeatable)
  --guide             Open the operator guide in your browser — setting up
                      shared mode, who can change what, and what it does not
                      protect against. Add --no-open to print it instead
  --export-pkg [file] Write a single-file copy of this bundle (default
                      light-code-pkg). Run it anywhere with Node and nothing
                      else: no npm install, no node_modules, no network
  --export-code [dir] Write the Node source it was built from (default
                      light-code-src), for working on it where this
                      repository cannot be reached
  -h, --help          This message

Binds 127.0.0.1 unless --bind says otherwise. Anything that can reach the port
can read your files and run commands, so it is protected by a session token the
launch URL carries once; see docs/hosting.md.

--server locks *settings*, not privileges: every user's commands still run as
this process's account, over this account's files. It is appropriate where all
users are already trusted with everything the others can reach, and nowhere
else. Read docs/hosting.md before sharing it.
`
}

/**
 * Only when this file is what Node was asked to run.
 *
 * It used to start unconditionally, which is fine for a bundle nobody imports and wrong the moment
 * anything does: a test that imported `writeSourceTree` from here **started a server**, bound a
 * port and printed a launch URL into the test output. Nothing failed, which is what made it worth
 * fixing — a stray listener in a test run is the kind of thing that is blamed on something else
 * weeks later.
 *
 * `typeof` guards on both, because these are CommonJS globals and the tests run this file as ESM,
 * where referencing either directly is a ReferenceError rather than `undefined`.
 */
const isEntryPoint =
  typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module

/*
 * The host is the agent: if it ends, the chat ends mid-investigation (reported: "agent suddenly crashes"). One stray
 * error - a write to a child process that just died, a socket that closed under a reply - is an 'error' event or a
 * rejection nothing caught, and Node's default for those is to stop the process. Here they are written to the log
 * (Fire Code keeps the previous run's as host.previous.log) and the host carries on: every turn and tool call has
 * its own error handling, and losing the whole session for one of them is the worse outcome.
 */
function keepRunning(kind: string, error: unknown): void {
  const text = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error)
  process.stderr.write(`[error] ${kind}, kept running: ${text}\n`)
}

if (isEntryPoint) {
  process.on('uncaughtException', (error) => keepRunning('uncaught exception', error))
  process.on('unhandledRejection', (reason) => keepRunning('unhandled rejection', reason))
  void main().catch((error: unknown) => {
    process.stderr.write(`light-code: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  })
}
