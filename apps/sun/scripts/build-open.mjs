// Builds Fire Open Code's npm package (docs/fire-open-code.md).
//
//   node apps/sun/scripts/build-open.mjs              # host, exe, package, tarball
//   node apps/sun/scripts/build-open.mjs --skip-host  # reuse apps/host/dist/cli.cjs as it is
//   node apps/sun/scripts/build-open.mjs --skip-exe   # reuse the exe already built (target/open) as it is
//
// The same program as Fire Code (with its own icon), installed under the name fire-opencode.exe: that name is what makes it Fire Open Code
// (`edition.rs`) - its own data folder, lock, notifications and title. Like Fire Code's package it carries
// everything prebuilt (exe, host, rg.exe, fire-fs.exe, Qdrant pinned by SHA-256, source.zip) and has no install
// scripts and no dependencies. It does not carry OpenCode: the user's own is used.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeSourceArchive } from '../../../scripts/source-archive.mjs'
import { fetchQdrant, QDRANT_VERSION } from '../../../scripts/fetch-qdrant.mjs'

const sun = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const repo = path.resolve(sun, '../..')
const native = path.join(sun, 'native')
const stage = path.join(sun, 'package-open')
const args = process.argv.slice(2)
const quote = (a) => (/\s/.test(a) ? JSON.stringify(a) : a)
const run = (command, commandArgs, cwd) =>
  execFileSync(command, commandArgs.map(quote), { cwd, stdio: 'inherit', shell: process.platform === 'win32' })

const manifest = JSON.parse(fs.readFileSync(path.join(sun, 'npm-open', 'package.json'), 'utf8'))
const version = manifest.version
if (version.split('.').some((part) => Number(part) === 66)) throw new Error(`Version ${version} contains 66; go one further.`)

if (!args.includes('--skip-host')) {
  console.log('> building the Light Code host (core, ui, host)')
  run('pnpm', ['-r', '--filter', '@chosengeneration/light-code...', 'run', 'build'], repo)
}
const host = path.join(repo, 'apps', 'host', 'dist', 'cli.cjs')
if (!fs.existsSync(host)) throw new Error(`${host} is missing. Build the host first, or drop --skip-host.`)

/*
 * The same program as Fire Code, built a second time with Fire Open Code's icon (FIRE_ICON=open-code, build.rs): the
 * icon Explorer, a pinned shortcut and the Start menu show is the one built into the exe. Its own target folder, so
 * Fire Code's exe in target/release keeps its orange icon and neither build undoes the other. The helper is shared.
 */
const openTarget = path.join(native, 'target', 'open')
if (!args.includes('--skip-exe')) {
  console.log('> building the helper (release)')
  run('cargo', ['build', '--release', '-p', 'fire-fs'], native)
  console.log('> building the exe with Fire Open Code\'s icon (release)')
  execFileSync('cargo', ['build', '--release', '-p', 'fire-code', '--target-dir', quote(openTarget)], {
    cwd: native,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env, FIRE_ICON: 'open-code' },
  })
}
const exe = path.join(openTarget, 'release', 'fire-code.exe')
const helper = path.join(native, 'target', 'release', 'fire-fs.exe')
for (const file of [exe, helper]) if (!fs.existsSync(file)) throw new Error(`${file} is missing; build without --skip-exe.`)

const ripgrep = [
  path.join(repo, '.ripgrep-cache', 'win32-x64', 'rg.exe'),
  ...fs
    .readdirSync(path.join(repo, 'node_modules', '.pnpm'), { withFileTypes: true })
    .filter((d) => d.name.startsWith('@vscode+ripgrep-win32-x64'))
    .map((d) => path.join(repo, 'node_modules', '.pnpm', d.name, 'node_modules', '@vscode', 'ripgrep-win32-x64', 'bin', 'rg.exe')),
].find((p) => fs.existsSync(p))
if (ripgrep === undefined) throw new Error('No win32-x64 rg.exe found. Run `node scripts/fetch-ripgrep.mjs win32-x64` once.')

console.log('> staging the package')
fs.mkdirSync(stage, { recursive: true })
for (const entry of fs.readdirSync(stage)) fs.rmSync(path.join(stage, entry), { recursive: true, force: true })
fs.mkdirSync(path.join(stage, 'dist', 'host'), { recursive: true })
fs.cpSync(path.join(sun, 'npm-open'), stage, { recursive: true })
fs.copyFileSync(exe, path.join(stage, 'dist', 'fire-opencode.exe'))
fs.copyFileSync(helper, path.join(stage, 'dist', 'fire-fs.exe'))
fs.copyFileSync(host, path.join(stage, 'dist', 'host', 'light-code.cjs'))
// OpenCode's MCP relay on its own, small, so each relay process does not load the whole host (docs/fire-open-code.md).
fs.copyFileSync(path.join(path.dirname(host), 'relay.cjs'), path.join(stage, 'dist', 'host', 'relay.cjs'))
fs.copyFileSync(ripgrep, path.join(stage, 'dist', 'rg.exe'))
const qdrant = fetchQdrant()
fs.mkdirSync(path.join(stage, 'dist', 'qdrant'), { recursive: true })
fs.copyFileSync(qdrant.exe, path.join(stage, 'dist', 'qdrant', 'qdrant.exe'))
fs.copyFileSync(qdrant.license, path.join(stage, 'dist', 'qdrant', 'LICENSE'))
console.log(`  qdrant ${QDRANT_VERSION}`)
const archive = writeSourceArchive(repo, path.join(stage, 'dist', 'source.zip'), `fire-open-code-${version}`)
console.log(`  source.zip: ${archive.files} files, ${Math.round(archive.bytes / 1024)} KB`)

for (const old of fs.readdirSync(sun).filter((f) => /^chosengeneration-fire-open-code-.*\.tgz$/.test(f))) fs.rmSync(path.join(sun, old))
run('npm', ['pack', '--pack-destination', sun], stage)
const tarball = path.join(sun, `chosengeneration-fire-open-code-${version}.tgz`)
console.log(`\nDone: ${path.relative(repo, tarball)} (${(fs.statSync(tarball).size / 1024 ** 2).toFixed(1)} MB)`)
console.log('  Try it: npm i -g ' + tarball)
