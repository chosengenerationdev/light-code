#!/usr/bin/env node
'use strict'
/*
 * `fire-opencode` - your own OpenCode, with Light Code's tools (docs/fire-open-code.md).
 *
 *   fire-opencode             opens the window: one tab per chat, each OpenCode's own terminal interface
 *   fire-opencode --cli       OpenCode in this terminal, as you normally run it, with the tools added
 *   fire-opencode --cli -- run "fix the build"     everything after -- goes to opencode unchanged
 *
 * OpenCode is not in this package: the one you installed is used, and its own settings are never written. Fire Open
 * Code's settings are a layer kept in %LOCALAPPDATA%\fire-open-code and handed to OpenCode with OPENCODE_CONFIG.
 * Nothing here downloads anything; the package has no install scripts and no dependencies.
 */
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version
const args = process.argv.slice(2)
const dashes = args.indexOf('--')
const ours = dashes >= 0 ? args.slice(0, dashes) : args
const theirs = dashes >= 0 ? args.slice(dashes + 1) : []

if (ours.includes('--version') || ours.includes('-v')) {
  process.stdout.write(`${version}\n`)
  process.exit(0)
}
if (ours.includes('--help') || ours.includes('-h')) {
  process.stdout.write(`fire-opencode ${version}

Your own OpenCode with Light Code's tools: search_docs first, then the DevOps, Excel, Outlook,
data, Python and search tools, with approvals, plans and settings in Fire Open Code.

  (no options)        Open the Fire Open Code window (or bring it forward)
  --cli [-- ...]      Run OpenCode in this terminal with the tools; after -- goes to opencode
  --version, -v       Print the version
  --help, -h          This text

OpenCode itself is the one you installed (npm i -g @opencode/cli for 2.x, opencode-ai for 1.x) -
choose it in Settings > OpenCode, or set FIRE_OPEN_CODE_OPENCODE, if it is not on PATH. Its settings are never changed.
Data lives in %LOCALAPPDATA%\\fire-open-code (set FIRE_OPEN_CODE_HOME to move it).
`)
  process.exit(0)
}
if (process.platform !== 'win32') {
  process.stderr.write('Fire Open Code is a Windows application.\n')
  process.exit(1)
}

const dist = path.join(root, 'dist')
const host = path.join(dist, 'host', 'light-code.cjs')
const helpers = [
  ...(fs.existsSync(path.join(dist, 'fire-fs.exe')) ? ['--fast-fs', path.join(dist, 'fire-fs.exe')] : []),
  ...(fs.existsSync(path.join(dist, 'qdrant', 'qdrant.exe')) ? ['--qdrant', path.join(dist, 'qdrant', 'qdrant.exe')] : []),
]
const env = { ...process.env, LIGHT_CODE_RIPGREP: path.join(dist, 'rg.exe') }

if (ours.includes('--cli')) {
  const home = process.env.FIRE_OPEN_CODE_HOME || path.join(process.env.LOCALAPPDATA || path.join(require('node:os').homedir(), 'AppData', 'Local'), 'fire-open-code')
  const child = spawn(
    process.execPath,
    [host, '--opencode-cli', '--workspace', process.cwd(), '--data-dir', path.join(home, 'cli'), '--no-open', '--reach-anywhere', ...helpers, '--', ...theirs],
    { stdio: 'inherit', env },
  )
  child.on('error', (error) => {
    process.stderr.write(`fire-opencode: could not start Node: ${error.message}\n`)
    process.exit(1)
  })
  child.on('exit', (code) => process.exit(code ?? 0))
  return
}

const exe = path.join(dist, 'fire-opencode.exe')
if (!fs.existsSync(exe)) {
  process.stderr.write(`fire-opencode: ${exe} is missing. Reinstall with: npm i -g @chosengeneration/fire-open-code\n`)
  process.exit(1)
}
const child = spawn(exe, [], {
  detached: true,
  stdio: 'ignore',
  env: { ...env, FIRE_OPEN_CODE: '1', FIRE_CODE_NODE: process.execPath, FIRE_CODE_HOST: host },
})
child.on('error', (error) => {
  process.stderr.write(`fire-opencode: could not start ${exe}: ${error.message}\n`)
  process.exit(1)
})
child.unref()
