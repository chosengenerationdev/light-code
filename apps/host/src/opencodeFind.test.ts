/**
 * Finding the user's OpenCode (opencodeCli.ts). Reported: after upgrading to OpenCode 2 Fire Open Code no longer
 * found it - 2.x is npm's `@opencode/cli`, not `opencode-ai` - and pointing FIRE_OPEN_CODE_OPENCODE at npm's
 * `opencode.cmd` failed with Windows error 193, because a .cmd is not a program. The launchers below are npm's own
 * text, as installed for each version.
 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { exeNamedInLauncher, findOpenCode, loopbackNoProxy, resolveOpenCode } from './opencodeCli.js'

const CMD = (pkg: string): string =>
  `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\n"%dp0%\\node_modules\\${pkg}\\bin\\opencode.exe"   %*\r\n`
const SH = (pkg: string): string => `#!/bin/sh\nbasedir=$(dirname "$(echo "$0" | sed -e 's,\\\\,/,g')")\nexec "$basedir/node_modules/${pkg}/bin/opencode.exe"   "$@"\n`

function npmFolder(pkg: string): { folder: string; exe: string } {
  const folder = mkdtempSync(path.join(os.tmpdir(), 'lc-opencode-'))
  const exe = path.join(folder, 'node_modules', ...pkg.split('/'), 'bin', 'opencode.exe')
  mkdirSync(path.dirname(exe), { recursive: true })
  writeFileSync(exe, 'MZ')
  writeFileSync(path.join(folder, 'opencode.cmd'), CMD(pkg.replace('/', '\\')))
  writeFileSync(path.join(folder, 'opencode'), SH(pkg))
  return { folder, exe }
}

describe.runIf(process.platform === 'win32')('finding OpenCode', () => {
  for (const pkg of ['@opencode/cli', 'opencode-ai']) {
    it(`reads the program out of npm's launchers for ${pkg}`, () => {
      const { folder, exe } = npmFolder(pkg)
      expect(exeNamedInLauncher(path.join(folder, 'opencode.cmd'))).toBe(exe)
      expect(exeNamedInLauncher(path.join(folder, 'opencode'))).toBe(exe)
      // The variable or a Browse may name the launcher, or the folder: either way the program is what runs.
      expect(resolveOpenCode(path.join(folder, 'opencode.cmd'))).toBe(exe)
      expect(resolveOpenCode(folder)).toBe(exe)
      expect(findOpenCode({ FIRE_OPEN_CODE_OPENCODE: path.join(folder, 'opencode.cmd'), PATH: '' })).toBe(exe)
      expect(findOpenCode({ PATH: folder })).toBe(exe)
    })
  }

  it('names nothing for a file that is not OpenCode, even beside an OpenCode install', () => {
    const { folder } = npmFolder('@opencode/cli')
    writeFileSync(path.join(folder, 'other.cmd'), '@echo hello\r\n')
    expect(resolveOpenCode(path.join(folder, 'other.cmd'))).toBeUndefined()
    expect(findOpenCode({ FIRE_OPEN_CODE_OPENCODE: path.join(folder, 'other.cmd'), PATH: '' })).toBeUndefined()
  })
})

describe('loopbackNoProxy', () => {
  it("keeps the user's NO_PROXY and always adds loopback, so OpenCode never sends its own server's requests to a proxy", () => {
    expect(loopbackNoProxy({})).toEqual({ NO_PROXY: '127.0.0.1,localhost,::1', no_proxy: '127.0.0.1,localhost,::1' })
    expect(loopbackNoProxy({ no_proxy: '.corp.example, LOCALHOST' }).NO_PROXY).toBe('.corp.example,LOCALHOST,127.0.0.1,::1')
  })
})
