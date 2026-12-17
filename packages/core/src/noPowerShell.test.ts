import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Light Code, Fire Code and the Rust helper start no PowerShell of their own.
 *
 * Asked for by the user: "some times it raises securities issue, please replace them with rust based tools".
 * A hidden `powershell.exe -ExecutionPolicy Bypass` or `-EncodedCommand` started by an editor is exactly the
 * shape endpoint security flags, and it did, on managed machines. Excel and Outlook (`fire-fs office`), the
 * Teams keypress (`teamsEnter`), Kerberos/NTLM requests (`negotiate`) and the company directory all run in
 * the Rust helper now.
 *
 * Two places start PowerShell only because the person chose it, and stay:
 * - Fire Code's Settings → Environment runs the user's own startup script, and a `.ps1` needs PowerShell
 *   (apps/sun/native/src/environment.rs).
 * - `commands.shell` may be set to PowerShell for the agent's commands; the default is cmd.exe. That goes
 *   through the configured shell, not a call here.
 */
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const ALLOWED = new Set(['apps/sun/native/src/environment.rs'])
const SCANNED = ['packages', 'apps', 'addons']
const SKIP_DIRS = new Set(['node_modules', 'dist', 'target', 'build', 'out', '.gradle', 'generated', 'vendor'])

function sources(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name) || name.startsWith('.')) continue
    const full = path.join(dir, name)
    if (statSync(full).isDirectory()) sources(full, found)
    else if (/\.(ts|tsx|mjs|cjs|js|rs|kt)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) found.push(full)
  }
  return found
}

/** A Rust file without its `#[cfg(test)] mod … { … }` blocks, wherever they sit (braces counted). */
function withoutTestModules(text: string): string {
  let out = text
  for (let match = /#\[cfg\(test\)\]\s*mod \w+\s*\{/.exec(out); match !== null; match = /#\[cfg\(test\)\]\s*mod \w+\s*\{/.exec(out)) {
    let depth = 0
    let end = out.length
    for (let i = match.index + match[0].length - 1; i < out.length; i++) {
      if (out[i] === '{') depth++
      else if (out[i] === '}' && --depth === 0) {
        end = i + 1
        break
      }
    }
    out = out.slice(0, match.index) + out.slice(end)
  }
  return out
}

const STARTS_POWERSHELL = [
  /\b(spawn|execFile|spawnSync|execFileSync|exec|execSync)\(\s*['"`](powershell|pwsh)(\.exe)?['"`]/i,
  /Command::new\(\s*"(powershell|pwsh)(\.exe)?"\s*\)/i,
  /-EncodedCommand/,
]

describe('no PowerShell', () => {
  it('is started by no product code, except the user\'s own startup script', () => {
    const offenders: string[] = []
    for (const top of SCANNED) {
      for (const file of sources(path.join(ROOT, top))) {
        const relative = path.relative(ROOT, file).replace(/\\/g, '/')
        if (ALLOWED.has(relative) || relative.includes('/scripts/')) continue
        const text = readFileSync(file, 'utf8')
        // A Rust file's own tests are not product code.
        const product = relative.endsWith('.rs') ? withoutTestModules(text) : text
        product.split('\n').forEach((line, index) => {
          if (line.trim().startsWith('//') || line.trim().startsWith('*')) return
          if (STARTS_POWERSHELL.some((pattern) => pattern.test(line))) offenders.push(`${relative}:${String(index + 1)}: ${line.trim()}`)
        })
      }
    }
    expect(offenders).toEqual([])
  })

  it('keeps no PowerShell scripts in the product', () => {
    const scripts: string[] = []
    for (const top of ['packages', 'addons']) {
      const walk = (dir: string): void => {
        for (const name of readdirSync(dir)) {
          if (SKIP_DIRS.has(name) || name.startsWith('.')) continue
          const full = path.join(dir, name)
          if (statSync(full).isDirectory()) walk(full)
          else if (/\.ps(1|m1)$/i.test(name)) scripts.push(path.relative(ROOT, full))
        }
      }
      walk(path.join(ROOT, top))
    }
    expect(scripts).toEqual([])
  })
})
