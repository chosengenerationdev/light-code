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
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { openCodeInstructions, TOOLS_TOKEN_ENV, TOOLS_URL_ENV } from '@light-code/core'

/** Where the user's OpenCode is, without running a shell: on PATH as an exe, or the npm shim's own package binary. */
export function findOpenCode(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const override = env.FIRE_OPEN_CODE_OPENCODE
  if (override !== undefined && override.length > 0 && existsSync(override)) return override
  const pathVar = env.PATH ?? env.Path ?? ''
  const folders = pathVar.split(path.delimiter).filter((folder) => folder.length > 0)
  const windows = process.platform === 'win32'
  for (const folder of folders) {
    const direct = path.join(folder, windows ? 'opencode.exe' : 'opencode')
    if (existsSync(direct)) return direct
    if (windows && existsSync(path.join(folder, 'opencode.cmd'))) {
      // npm's shim: the real binary sits in the package it installed beside it.
      const packaged = path.join(folder, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe')
      if (existsSync(packaged)) return packaged
    }
  }
  return undefined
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
  layer: (input: { relayCommand: string[]; instructionsPath: string }) => Promise<{ config: Record<string, unknown>; environment: Record<string, string>; missingSecrets: string[]; missingText?: string; skippedProviders?: { label: string; reason: string }[] }>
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

/** Writes the layer into our data folder (never the user's OpenCode folders) and says how to start OpenCode on it. */
export async function prepareOpenCode(options: Omit<OpenCodeCliOptions, 'passThrough'>): Promise<PreparedOpenCode> {
  const dir = layerDirFor(options.dataDir, options.workspaceRoot)
  // Never anywhere but our own data folder: the user's OpenCode setup is not ours to write (docs/fire-open-code.md).
  if (!path.resolve(dir).startsWith(path.resolve(options.dataDir) + path.sep)) throw new Error(`Refusing to write OpenCode's layer outside ${options.dataDir}.`)
  await fs.mkdir(dir, { recursive: true })
  const instructionsPath = path.join(dir, 'fire-open-code.md')
  await writeWhole(instructionsPath, openCodeInstructions())
  const relayCommand = options.relayCommand ?? [process.execPath, ...(process.argv[1] !== undefined ? [process.argv[1]] : []), '--opencode-mcp']
  const layer = await options.layer({ relayCommand, instructionsPath })
  const configPath = path.join(dir, 'opencode.json')
  await writeWhole(configPath, `${JSON.stringify(layer.config, null, 2)}\n`)
  return {
    opencode: findOpenCode(),
    configPath,
    environment: { ...layer.environment, OPENCODE_CONFIG: configPath, [TOOLS_URL_ENV]: options.toolsUrl, [TOOLS_TOKEN_ENV]: options.token },
    missingSecrets: layer.missingSecrets,
    missingText: layer.missingText ?? '',
    skippedProviders: layer.skippedProviders ?? [],
  }
}

/** Prepares the layer and runs OpenCode in this terminal; resolves with its exit code. */
export async function runOpenCodeCli(options: OpenCodeCliOptions): Promise<number> {
  if (findOpenCode() === undefined) {
    process.stderr.write(
      'fire-open-code: OpenCode was not found on PATH. Install it as you normally would (for example `npm i -g opencode-ai`),\n' +
        'or set FIRE_OPEN_CODE_OPENCODE to its executable. Fire Open Code uses the OpenCode you have; it does not bring one.\n',
    )
    return 2
  }
  const prepared = await prepareOpenCode(options)
  const opencode = prepared.opencode ?? 'opencode'
  if (prepared.missingSecrets.length > 0) {
    process.stderr.write(`fire-open-code: ${prepared.missingText.length > 0 ? prepared.missingText : `no value is stored for ${prepared.missingSecrets.join(', ')}.`}\n`)
  }
  return new Promise<number>((resolve) => {
    const child = spawn(opencode, options.passThrough, {
      cwd: options.workspaceRoot,
      stdio: 'inherit',
      env: { ...process.env, ...prepared.environment },
      windowsHide: false,
    })
    child.on('error', (error) => {
      process.stderr.write(`fire-open-code: could not start ${opencode}: ${error.message}\n`)
      resolve(2)
    })
    child.on('exit', (code) => resolve(code ?? 0))
  })
}