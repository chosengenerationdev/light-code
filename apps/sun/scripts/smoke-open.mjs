// Installs the packed Fire Open Code tarball the way a user would and proves it works.
//
//   node apps/sun/scripts/smoke-open.mjs
//
// - No install scripts and no dependencies (the promise that makes office installs work).
// - `npm i -g` into an empty prefix gives a working `fire-opencode` with every file present.
// - `fire-opencode --cli -- mcp list` runs the installed OpenCode with our layer, and OpenCode reports the
//   `lightcode` server connected - the whole tool path, through the real OpenCode. Skipped, and said so, when no
//   OpenCode is installed here.
// - The window, as fire-opencode.exe, starts a chat's host, writes the layer only inside its own data folder, starts
//   OpenCode in a terminal (2.x: its own `opencode serve` and the screen on it), and killing the window ends them all.
//   Only processes this run started are counted, so an OpenCode already open on this machine is not mistaken for one.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const sun = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(sun, 'npm-open', 'package.json'), 'utf8'))
const tarball = path.join(sun, `chosengeneration-fire-open-code-${manifest.version}.tgz`)
const fail = (message) => {
  console.error(`FAIL ${message}`)
  process.exit(1)
}
const ok = (message) => console.log(`ok   ${message}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

if (!fs.existsSync(tarball)) fail(`${tarball} is missing - run node apps/sun/scripts/build-open.mjs first.`)
for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublish']) {
  if (manifest.scripts?.[hook] !== undefined) fail(`the package has an install-time script (${hook})`)
}
for (const kind of ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies']) {
  if (manifest[kind] !== undefined && Object.keys(manifest[kind]).length > 0) fail(`the package declares ${kind}`)
}
ok('no install scripts, no dependencies')

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'foc-smoke-'))
const prefix = path.join(work, 'prefix')
execFileSync('npm', ['install', '-g', '--prefix', JSON.stringify(prefix), '--no-audit', '--no-fund', JSON.stringify(tarball)], { stdio: 'inherit', shell: true })
const installed = path.join(prefix, 'node_modules', '@chosengeneration', 'fire-open-code')
for (const file of ['bin/fire-opencode.cjs', 'dist/fire-opencode.exe', 'dist/fire-fs.exe', 'dist/host/light-code.cjs', 'dist/host/relay.cjs', 'dist/rg.exe', 'dist/qdrant/qdrant.exe', 'dist/qdrant/LICENSE', 'dist/source.zip', 'README.md', 'LICENSE']) {
  if (!fs.existsSync(path.join(installed, file))) fail(`installed package lacks ${file}`)
}
ok('installed with plain npm; every file present, Qdrant included')
const launcher = JSON.stringify(path.join(prefix, 'fire-opencode.cmd'))
const printed = execFileSync(launcher, ['--version'], { encoding: 'utf8', shell: true }).trim()
if (printed !== manifest.version) fail(`fire-opencode --version printed "${printed}", expected ${manifest.version}`)
ok(`fire-opencode --version -> ${printed}`)

const home = path.join(work, 'home')
const repo = path.join(work, 'repo')
fs.mkdirSync(repo, { recursive: true })
fs.writeFileSync(path.join(repo, 'README.md'), '# smoke\n')
const findOpenCode = () => {
  try {
    return execFileSync('where.exe', ['opencode'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().length > 0
  } catch {
    return false
  }
}
const haveOpenCode = findOpenCode()

if (haveOpenCode) {
  const listed = execFileSync(launcher, ['--cli', '--', 'mcp', 'list'], { cwd: repo, encoding: 'utf8', shell: true, env: { ...process.env, FIRE_OPEN_CODE_HOME: home }, timeout: 120_000 })
  if (!/firecode/.test(listed) || !/connected/i.test(listed)) fail(`opencode mcp list did not show firecode connected:\n${listed}`)
  ok('fire-opencode --cli: the installed OpenCode reports firecode connected')
} else {
  console.log('skip --cli check: no OpenCode installed on this machine')
}

const listProcesses = () =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.Name -in 'node.exe','opencode.exe' } | ForEach-Object { [string]$_.ProcessId + ' ' + $_.Name + ' ' + $_.CommandLine }"], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0)
    .map((line) => ({ pid: line.split(' ')[0], line: line.slice(line.indexOf(' ') + 1) }))
// What was running before the window started - someone's own OpenCode, another Fire Open Code - is not ours.
const before = new Set(listProcesses().map((p) => p.pid))
fs.mkdirSync(home, { recursive: true })
fs.writeFileSync(
  path.join(home, 'state.json'),
  JSON.stringify({
    projects: [{ id: 'psmoke', name: 'smoke', path: repo, configMode: 'new', configFile: path.join(home, 'projects', 'psmoke', 'config.json'), keepAwake: false, lastUsed: 1 }],
    settings: { lastProject: 'psmoke', startRecent: false, notifications: false },
  }),
)
const exe = spawn(path.join(installed, 'dist', 'fire-opencode.exe'), [], {
  env: {
    ...process.env,
    FIRE_OPEN_CODE_HOME: home,
    FIRE_CODE_NODE: process.execPath,
    FIRE_CODE_HOST: path.join(installed, 'dist', 'host', 'light-code.cjs'),
  },
  stdio: 'ignore',
})
const layerRoot = path.join(home, 'projects', 'psmoke', 'opencode')
let layer
for (let waited = 0; waited < 90_000 && layer === undefined; waited += 500) {
  await sleep(500)
  if (fs.existsSync(layerRoot)) {
    const dir = fs.readdirSync(layerRoot).map((d) => path.join(layerRoot, d, 'opencode.json')).find((f) => fs.existsSync(f))
    if (dir !== undefined) layer = dir
  }
}
if (layer === undefined) {
  exe.kill()
  fail('the window did not prepare the OpenCode layer within 90s')
}
const parsed = JSON.parse(fs.readFileSync(layer, 'utf8'))
if (parsed.mcp?.firecode === undefined) fail('the layer has no firecode MCP server')
ok('the window wrote the layer inside its own data folder, with the firecode server')

const processes = () =>
  listProcesses()
    .filter((p) => !before.has(p.pid))
    .map((p) => p.line)
    .filter((line) => line.includes(home) || (line.startsWith('opencode.exe') && /--port|--server/.test(line)))
if (haveOpenCode) {
  let terminal = false
  for (let waited = 0; waited < 30_000 && !terminal; waited += 500) {
    await sleep(500)
    terminal = processes().some((line) => line.startsWith('opencode.exe'))
  }
  if (!terminal) fail('OpenCode did not start in a terminal tab')
  ok('OpenCode started in the chat\'s terminal tab')
}
execFileSync('taskkill', ['/PID', String(exe.pid), '/F'], { stdio: 'ignore' })
await sleep(2000)
if (processes().length > 0) fail(`something outlived the window:\n${processes().join('\n')}`)
ok('closing the window ended the host and OpenCode')

fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 })
console.log('\nFire Open Code smoke test passed.')
