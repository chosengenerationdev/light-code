/**
 * `fire-open-code --cli` (docs/fire-open-code.md): the user's own OpenCode, in this terminal, with our tools.
 *
 * This host has already started its tool server (`--opencode-tools`, the session open with no page). Here we write
 * Fire Open Code's layered `opencode.json` into Fire Open Code's own data folder - never the user's OpenCode folders -
 * and run the installed `opencode` with `OPENCODE_CONFIG` pointing at it. OpenCode then starts our relay
 * (`--opencode-mcp`), which reaches this process's session with the token in its environment.
 *
 * The terminal belongs to OpenCode while it runs: nothing here prints after it starts, and a tool waiting for approval
 * opens this host's page (where Light Code's approval card is) instead of writing a line.
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import fs from 'node:fs/promises'
import { createServer } from 'node:net'
import path from 'node:path'
import { FetchHttpClient, openCodeFolder, openCodeInstructions, openCodeMajor, TOOLS_TOKEN_ENV, TOOLS_URL_ENV, type OpenCodeApi } from '@light-code/core'

/**
 * The program an npm launcher names. `opencode.cmd`, `opencode.ps1` and the extensionless `opencode` script each say
 * `<their folder>/node_modules/<package>/bin/opencode.exe` - `opencode-ai` for OpenCode 1, `@opencode/cli` for 2.
 * Read, never run: starting a `.cmd` directly is what Windows refuses with error 193 ("not a valid Win32 application").
 */
export function exeNamedInLauncher(launcher: string): string | undefined {
  let text: string
  try {
    text = readFileSync(launcher, 'utf8')
  } catch {
    return undefined
  }
  const folder = path.dirname(launcher)
  for (const match of text.matchAll(/node_modules[^"'\s]*?\.exe/gi)) {
    const candidate = path.join(folder, match[0].replace(/\//g, path.sep))
    if (existsSync(candidate)) return candidate
  }
  // Known package layouts, for an OpenCode launcher this cannot read - never for some other file beside them.
  if (path.parse(launcher).name.toLowerCase() !== 'opencode') return undefined
  for (const pkg of [['@opencode', 'cli'], ['opencode-ai']]) {
    const candidate = path.join(folder, 'node_modules', ...pkg, 'bin', 'opencode.exe')
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

/**
 * NO_PROXY for OpenCode with loopback always in it. OpenCode's screen talks to its own server on 127.0.0.1 (OpenCode 2,
 * `--server`), and our relay and host listen there too. With HTTP_PROXY set - typical in an office terminal, where a
 * profile script sets it, while a window started from the Start menu has none - those requests went to the proxy,
 * which cannot reach this PC's loopback, and OpenCode stopped with "UnknownError: An error occurred in
 * effect.tryPromise". The user's own entries are kept; both spellings are set, as tools read either.
 */
export function loopbackNoProxy(env: NodeJS.ProcessEnv): Record<string, string> {
  const existing = (env.NO_PROXY ?? env.no_proxy ?? '').split(',').map((entry) => entry.trim()).filter((entry) => entry.length > 0)
  const wanted = ['127.0.0.1', 'localhost', '::1']
  const merged = [...existing, ...wanted.filter((entry) => !existing.some((have) => have.toLowerCase() === entry))]
  const value = merged.join(',')
  return { NO_PROXY: value, no_proxy: value }
}

/** What someone gave as "OpenCode" - the program, npm's launcher, or a folder holding either - as a program to start. */
export function resolveOpenCode(given: string): string | undefined {
  if (given.length === 0 || !existsSync(given)) return undefined
  if (statSync(given).isDirectory()) {
    for (const name of ['opencode.exe', 'opencode.cmd', 'opencode']) {
      const found = resolveOpenCode(path.join(given, name))
      if (found !== undefined) return found
    }
    return undefined
  }
  if (process.platform !== 'win32' || given.toLowerCase().endsWith('.exe')) return given
  return exeNamedInLauncher(given)
}

/** Where the user's OpenCode is, without running a shell: chosen (`FIRE_OPEN_CODE_OPENCODE`), on PATH, or behind npm's launcher. */
export function findOpenCode(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const override = env.FIRE_OPEN_CODE_OPENCODE
  if (override !== undefined && override.length > 0) {
    const found = resolveOpenCode(override)
    if (found !== undefined) return found
  }
  const pathVar = env.PATH ?? env.Path ?? ''
  const folders = pathVar.split(path.delimiter).filter((folder) => folder.length > 0)
  const windows = process.platform === 'win32'
  for (const folder of folders) {
    const direct = path.join(folder, windows ? 'opencode.exe' : 'opencode')
    if (existsSync(direct)) return direct
    if (windows) {
      for (const launcher of ['opencode.cmd', 'opencode.ps1', 'opencode']) {
        const file = path.join(folder, launcher)
        if (!existsSync(file)) continue
        const found = exeNamedInLauncher(file)
        if (found !== undefined) return found
      }
    }
  }
  return undefined
}

const majors = new Map<string, { stamp: string; api: OpenCodeApi }>()

/** The OpenCode's major version (`opencode --version`): 2.x is started and driven differently. Kept per program file. */
export async function openCodeApiOf(program: string): Promise<OpenCodeApi> {
  let stamp: string
  try {
    const info = statSync(program)
    stamp = `${String(info.size)}:${String(info.mtimeMs)}`
  } catch {
    return 1
  }
  const known = majors.get(program)
  if (known !== undefined && known.stamp === stamp) return known.api
  const api = await new Promise<OpenCodeApi>((resolve) => {
    execFile(program, ['--version'], { timeout: 20_000, windowsHide: true }, (error, stdout) => {
      resolve(error === null ? openCodeMajor(String(stdout)) : 1)
    })
  })
  majors.set(program, { stamp, api })
  return api
}

/** Fire Open Code's folder for one codebase's layered config: inside our data folder, named from the folder's path. */
export function layerDirFor(dataDir: string, workspaceRoot: string): string {
  const normalised = process.platform === 'win32' ? path.resolve(workspaceRoot).toLowerCase() : path.resolve(workspaceRoot)
  const slug = path.basename(workspaceRoot).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 40) || 'codebase'
  return path.join(dataDir, 'opencode', `${slug}-${createHash('sha256').update(normalised).digest('hex').slice(0, 10)}`)
}

/** Writes a file whole (temp and rename), so OpenCode never reads half a config. */
async function writeWhole(file: string, text: string): Promise<void> {
  const temp = `${file}.${String(process.pid)}.tmp`
  await fs.writeFile(temp, text, 'utf8')
  await fs.rename(temp, file)
}

export interface OpenCodeCliOptions {
  dataDir: string
  workspaceRoot: string
  /** The tool server's address and the token both it and the relay hold. */
  toolsUrl: string
  token: string
  /** The local session's layered config, from the bridge. */
  layer: (input: { relayCommand: string[]; instructionsPath: string }) => Promise<{ config: Record<string, unknown>; environment: Record<string, string>; missingSecrets: string[]; missingText?: string; skippedProviders?: { label: string; reason: string }[]; instructions?: string }>
  /** Arguments after `--cli`, passed to opencode unchanged. */
  passThrough: string[]
  /** How the relay is started: this Node and this bundle. */
  relayCommand?: string[]
}

/** What starting OpenCode with our layer needs: the program, the layered config, and the variables to give it. */
export interface PreparedOpenCode {
  /** The user's own OpenCode, or undefined when none was found. */
  opencode: string | undefined
  configPath: string
  /** OPENCODE_CONFIG, the tool server's address and token, and the values of secrets the layer names as `{env:}`. */
  environment: Record<string, string>
  missingSecrets: string[]
  /** The missing secrets in words: which provider or server, and where to enter it. */
  missingText: string
  /** Provider profiles OpenCode could not be given, with why. */
  skippedProviders: { label: string; reason: string }[]
}

/**
 * How OpenCode starts our relay: the small `relay.cjs` beside this bundle when it is there (each relay is one process per
 * MCP server per chat, and the whole host bundle cost about 97 MB in each), else this bundle with `--opencode-mcp`.
 */
export function defaultRelayCommand(bundle: string | undefined): string[] {
  if (bundle !== undefined) {
    const slim = path.join(path.dirname(bundle), 'relay.cjs')
    if (path.resolve(slim) !== path.resolve(bundle) && existsSync(slim)) return [process.execPath, slim, '--opencode-mcp']
  }
  return [process.execPath, ...(bundle !== undefined ? [bundle] : []), '--opencode-mcp']
}

/** Writes the layer into our data folder (never the user's OpenCode folders) and says how to start OpenCode on it. */
export async function prepareOpenCode(options: Omit<OpenCodeCliOptions, 'passThrough'>): Promise<PreparedOpenCode> {
  const dir = layerDirFor(options.dataDir, options.workspaceRoot)
  // Never anywhere but our own data folder: the user's OpenCode setup is not ours to write (docs/fire-open-code.md).
  if (!path.resolve(dir).startsWith(path.resolve(options.dataDir) + path.sep)) throw new Error(`Refusing to write OpenCode's layer outside ${options.dataDir}.`)
  await fs.mkdir(dir, { recursive: true })
  const instructionsPath = path.join(dir, 'fire-open-code.md')
  const relayCommand = options.relayCommand ?? defaultRelayCommand(process.argv[1])
  const layer = await options.layer({ relayCommand, instructionsPath })
  // The session's own text names the other codebases and what may be read outside; the fixed text is the fallback.
  await writeWhole(instructionsPath, layer.instructions ?? openCodeInstructions())
  const configPath = path.join(dir, 'opencode.json')
  await writeWhole(configPath, `${JSON.stringify(layer.config, null, 2)}\n`)
  return {
    opencode: findOpenCode(),
    configPath,
    environment: { ...layer.environment, ...loopbackNoProxy(process.env), OPENCODE_CONFIG: configPath, [TOOLS_URL_ENV]: options.toolsUrl.replace(/\/+$/, ''), [TOOLS_TOKEN_ENV]: options.token },
    missingSecrets: layer.missingSecrets,
    missingText: layer.missingText ?? '',
    skippedProviders: layer.skippedProviders ?? [],
  }
}

/** Prepares the layer and runs OpenCode in this terminal; resolves with its exit code. */
export async function runOpenCodeCli(options: OpenCodeCliOptions): Promise<number> {
  if (findOpenCode() === undefined) {
    process.stderr.write(
      'fire-opencode: OpenCode was not found on PATH. Install it as you normally would (npm i -g @opencode/cli, or opencode-ai for 1.x),\n' +
        'or set FIRE_OPEN_CODE_OPENCODE to its program. Fire Open Code uses the OpenCode you have; it does not bring one.\n',
    )
    return 2
  }
  const prepared = await prepareOpenCode(options)
  const opencode = prepared.opencode ?? 'opencode'
  if (prepared.missingSecrets.length > 0) {
    process.stderr.write(`fire-opencode: ${prepared.missingText.length > 0 ? prepared.missingText : `no value is stored for ${prepared.missingSecrets.join(', ')}.`}\n`)
  }
  /*
   * OpenCode 2 talks to a background service by default, which was started without our layer and would not see it -
   * and that service is the user's, never ours to touch. This run gets a private `opencode serve` with our layer,
   * and OpenCode is pointed at it with `--server`. (`--standalone` did not apply OPENCODE_CONFIG, measured on 2.5.1.)
   */
  let env: NodeJS.ProcessEnv = { ...process.env, ...prepared.environment }
  let passThrough = options.passThrough
  let server: { stop: () => void } | undefined
  if ((await openCodeApiOf(opencode)) === 2 && !passThrough.includes('--server') && !passThrough.includes('--standalone')) {
    const started = await startPrivateServer(opencode, options.workspaceRoot, env)
    if (started === undefined) {
      process.stderr.write(`fire-opencode: OpenCode's server (${opencode} serve) did not start.\n`)
      return 2
    }
    server = started
    env = { ...env, OPENCODE_PASSWORD: started.password }
    passThrough = [...passThrough, '--server', started.url]
  }
  try {
    return await new Promise<number>((resolve) => {
      const child = spawn(opencode, passThrough, {
        cwd: openCodeFolder(options.workspaceRoot),
        stdio: 'inherit',
        env,
        windowsHide: false,
      })
      child.on('error', (error) => {
        process.stderr.write(`fire-opencode: could not start ${opencode}: ${error.message}\n`)
        resolve(2)
      })
      child.on('exit', (code) => resolve(code ?? 0))
    })
  } finally {
    server?.stop()
  }
}

/**
 * A private OpenCode 2 server for this run, on a free loopback port, with a password only this process and the
 * OpenCode it starts know. Ready once it answers and has begun connecting its MCP servers: OpenCode 2 lists them
 * only from then on, so a subcommand like `mcp list` run sooner says none are configured.
 */
async function startPrivateServer(
  opencode: string,
  workspaceRoot: string,
  env: NodeJS.ProcessEnv,
): Promise<{ url: string; password: string; stop: () => void } | undefined> {
  const port = await freePort()
  const password = randomBytes(24).toString('base64url')
  const child = spawn(opencode, ['serve', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: openCodeFolder(workspaceRoot),
    stdio: 'ignore',
    env: { ...env, OPENCODE_PASSWORD: password },
    windowsHide: true,
  })
  let exited = false
  child.on('error', () => {
    exited = true
  })
  child.on('exit', () => {
    exited = true
  })
  const stop = (): void => {
    if (!exited) child.kill()
  }
  const url = `http://127.0.0.1:${String(port)}`
  const http = new FetchHttpClient()
  const headers = { authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}` }
  // The spelling OpenCode is started in (openCodeFolder): any other opens the project a second time.
  const where = `location%5Bdirectory%5D=${encodeURIComponent(openCodeFolder(workspaceRoot))}`
  const deadline = Date.now() + 90_000
  let answered = false
  while (Date.now() < deadline && !exited) {
    try {
      const response = await http.request(`${url}/api/${answered ? 'mcp' : 'info'}?${where}`, { method: 'GET', headers })
      if (response.status === 200) {
        if (!answered) {
          answered = true
          continue
        }
        const body = await response.json<{ data?: { status?: { status?: string } }[] }>()
        const listed = body.data ?? []
        // Every server listed and settled (connected or failed); after 30 s, whatever there is.
        const settled = listed.length > 0 && listed.every((server) => server.status?.status !== 'pending')
        if (settled || Date.now() > deadline - 60_000) return { url, password, stop }
      } else if (answered) return { url, password, stop }
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  stop()
  return undefined
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address()
      const port = typeof address === 'object' && address !== null ? address.port : 0
      probe.close(() => resolve(port))
    })
  })
}