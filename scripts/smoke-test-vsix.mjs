#!/usr/bin/env node
/**
 * Loads a packaged VSIX's `extension.js` the way the extension host would, and calls
 * `activate`.
 *
 * This exists because of a real bug. `@vscode/ripgrep` was imported from core, which put a
 * top-level `require` for it into the bundle — but the package is not inside the VSIX under
 * `--no-dependencies`. Every published install would have failed to activate with
 * `MODULE_NOT_FOUND`, and **`pnpm build`, `pnpm typecheck`, `pnpm test` and `vsce package`
 * all passed**. Nothing in the pipeline looked at the artifact.
 *
 * The `vscode` module is stubbed, so this proves the bundle *loads and activates* — not
 * that the UI works. That is what MANUAL_VERIFICATION.md is for.
 *
 *   node scripts/smoke-test-vsix.mjs apps/vscode/light-code-vscode-win32-x64-0.1.0.vsix
 */

import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractArchive } from './extract.mjs'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function findVsix() {
  const fromArg = process.argv[2]
  if (fromArg !== undefined) return path.resolve(fromArg)

  const dir = path.join(repoRoot, 'apps', 'vscode')
  const candidates = fs.readdirSync(dir).filter((name) => name.endsWith('.vsix'))
  if (candidates.length === 0) throw new Error('No .vsix found. Run `pnpm package` first.')
  if (candidates.length > 1) throw new Error(`Several .vsix files found; name one explicitly:\n  ${candidates.join('\n  ')}`)
  return path.join(dir, candidates[0])
}

const vsixPath = findVsix()
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-smoke-'))
let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`)
}

try {
  extractArchive(vsixPath, staging)
  const extensionRoot = path.join(staging, 'extension')

  const manifest = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'))
  const mainPath = path.join(extensionRoot, manifest.main)

  check('manifest declares a main entry point', typeof manifest.main === 'string')
  check('the entry point is in the package', fs.existsSync(mainPath), manifest.main)

  // Every file the manifest points at must actually be present. A missing icon is a
  // marketplace rejection; a missing view icon is a broken Activity Bar.
  const referenced = [manifest.icon, ...(manifest.contributes?.viewsContainers?.activitybar ?? []).map((v) => v.icon)].filter(
    (value) => typeof value === 'string',
  )
  for (const relative of referenced) {
    check(`referenced asset exists: ${relative}`, fs.existsSync(path.join(extensionRoot, relative)))
  }

  // "Export source code" copies this file; without it the button only reports that it is missing.
  const sourceZip = path.join(extensionRoot, 'dist', 'source.zip')
  check(
    'the source archive is bundled',
    fs.existsSync(sourceZip) && fs.readFileSync(sourceZip).subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])),
    fs.existsSync(sourceZip) ? `${Math.round(fs.statSync(sourceZip).size / 1024)} KB` : 'missing',
  )

  // Mirrors resolveRipgrepPath: a universal VSIX nests binaries per platform, a
  // platform-specific one puts a single binary at the top of `bin`.
  const executable = process.platform === 'win32' ? 'rg.exe' : 'rg'
  const binDir = path.join(extensionRoot, 'dist', 'bin')
  const flat = path.join(binDir, executable)
  const perPlatform = path.join(binDir, `${process.platform}-${process.arch}`, executable)
  const universalCount = fs.existsSync(binDir)
    ? fs.readdirSync(binDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length
    : 0

  check(
    'a ripgrep binary for this platform is bundled',
    fs.existsSync(flat) || fs.existsSync(perPlatform),
    universalCount > 0 ? `universal build, ${universalCount} platforms` : 'platform-specific build',
  )

  // The slim Rust helper (directory lookup without PowerShell, fast file tools). Windows packages only.
  if (process.platform === 'win32') {
    const helper = path.join(binDir, 'fire-fs.exe')
    let ops = []
    if (fs.existsSync(helper)) {
      const answer = spawnSync(helper, [], { input: JSON.stringify({ op: 'capabilities' }), encoding: 'utf8', timeout: 10000 })
      try {
        ops = JSON.parse(answer.stdout).ops ?? []
      } catch {
        ops = []
      }
    }
    check(
      'the slim Rust helper is bundled, answers, has watch (the observers), office, teamsEnter and negotiate (no PowerShell), and leaves out dataframe',
      ops.includes('directory') && ops.includes('find') && ops.includes('watch') && ['office', 'teamsEnter', 'negotiate'].every((op) => ops.includes(op)) && !ops.includes('dataframe'),
      fs.existsSync(helper) ? `${(fs.statSync(helper).size / 1048576).toFixed(1)} MB, ${ops.length} operations` : 'missing',
    )
  }

  // Stub `vscode` before loading. The extension host injects it; Node does not have it.
  const noop = () => undefined
  const disposable = { dispose: noop }
  const stub = {
    window: {
      registerWebviewViewProvider: () => disposable,
      createOutputChannel: () => ({ appendLine: noop, dispose: noop, show: noop }),
      showInformationMessage: noop,
      showWarningMessage: noop,
      showErrorMessage: noop,
    },
    commands: { registerCommand: () => disposable, executeCommand: noop },
    // Activation tracks debug sessions so Fire Code can read one (platform/debugSession.ts).
    debug: { registerDebugAdapterTrackerFactory: () => disposable, onDidTerminateDebugSession: () => disposable, activeDebugSession: undefined },
    workspace: {
      workspaceFolders: undefined,
      getConfiguration: () => ({ get: noop }),
      onDidChangeConfiguration: () => disposable,
      findFiles: async () => [],
    },
    Uri: { file: (p) => ({ fsPath: p, toString: () => p }), joinPath: (base) => base },
    EventEmitter: class {
      constructor() {
        this.event = () => disposable
      }
      fire() {}
      dispose() {}
    },
    ExtensionMode: { Production: 1, Development: 2, Test: 3 },
  }

  const Module = (await import('node:module')).default
  const originalResolve = Module._resolveFilename
  Module._resolveFilename = function (request, ...rest) {
    if (request === 'vscode') return 'vscode'
    return originalResolve.call(this, request, ...rest)
  }
  Module._cache.vscode = { id: 'vscode', filename: 'vscode', loaded: true, exports: stub }

  const require = Module.createRequire(path.join(extensionRoot, 'noop.js'))

  let extension
  try {
    extension = require(mainPath)
    check('the bundle loads without throwing', true)
  } catch (error) {
    check('the bundle loads without throwing', false, String(error?.message ?? error))
    throw error
  }

  check('it exports activate()', typeof extension.activate === 'function')

  const storagePath = path.join(staging, 'storage')
  fs.mkdirSync(storagePath, { recursive: true })
  const context = {
    subscriptions: [],
    extensionPath: extensionRoot,
    extensionUri: { fsPath: extensionRoot },
    globalStorageUri: { fsPath: storagePath },
    workspaceState: { get: noop, update: async () => undefined },
    globalState: { get: noop, update: async () => undefined },
    secrets: { get: async () => undefined, store: async () => undefined, delete: async () => undefined, onDidChange: () => disposable },
    extensionMode: 1,
  }

  /*
   * Activation starts the relay that serves Copilot and the debugger to Fire Code, which records its pipe in
   * %LOCALAPPDATA%\light-code\lm-relay. Pointed at a temporary folder, so a smoke test never leaves a
   * file in the real one; the relay is then disposed with the rest of activation.
   */
  const relayHome = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-smoke-relay-'))
  const realLocalAppData = process.env.LOCALAPPDATA
  process.env.LOCALAPPDATA = relayHome
  try {
    await extension.activate(context)
    check('activate() completes', true)
    check('activation registered at least one disposable', context.subscriptions.length > 0, `${context.subscriptions.length}`)
    for (const subscription of context.subscriptions) subscription?.dispose?.()
  } catch (error) {
    check('activate() completes', false, String(error?.message ?? error))
  } finally {
    if (realLocalAppData === undefined) delete process.env.LOCALAPPDATA
    else process.env.LOCALAPPDATA = realLocalAppData
    fs.rmSync(relayHome, { recursive: true, force: true })
  }
} finally {
  fs.rmSync(staging, { recursive: true, force: true })
}

console.log(`\n${failures === 0 ? 'VSIX smoke test passed' : `${failures} check(s) failed`}: ${path.basename(vsixPath)}`)
process.exit(failures === 0 ? 0 : 1)
