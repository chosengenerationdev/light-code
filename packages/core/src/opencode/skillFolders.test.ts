import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { buildOpenCodeLayer } from './config.js'
import { openCodeSkillFolders, protectedFolderRules } from './skillFolders.js'

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe("the user's OpenCode skills under Fire Open Code", () => {
  it("finds OpenCode's skill folders that exist, project first, and no others", () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'oc-skills-'))
    made.push(root)
    const project = path.join(root, 'project')
    const home = path.join(root, 'home')
    mkdirSync(path.join(project, '.opencode', 'skills'), { recursive: true })
    mkdirSync(path.join(home, '.config', 'opencode', 'skills'), { recursive: true })
    mkdirSync(path.join(home, '.claude', 'skills'), { recursive: true })
    expect(openCodeSkillFolders(project, home)).toEqual([
      path.join(project, '.opencode', 'skills'),
      path.join(home, '.config', 'opencode', 'skills'),
      path.join(home, '.claude', 'skills'),
    ])
    // XDG_CONFIG_HOME replaces ~/.config, as OpenCode reads it.
    const xdg = path.join(root, 'xdg')
    mkdirSync(path.join(xdg, 'opencode', 'skill'), { recursive: true })
    expect(openCodeSkillFolders(undefined, home, xdg)).toEqual([path.join(xdg, 'opencode', 'skill'), path.join(home, '.claude', 'skills')])
  })

  it('refuses OpenCode writes into skill and tool folders, by full path and, inside the project, by relative path', () => {
    const project = path.resolve('D:/work/app')
    const rules = protectedFolderRules([path.join(project, '.lightcode', 'skills'), path.resolve('C:/Users/me/.config/opencode/skills')], project)
    expect(rules['.lightcode/skills/*']).toBe('deny')
    if (process.platform === 'win32') {
      expect(rules['D:/work/app/.lightcode/skills/*']).toBe('deny')
      expect(rules['d:/work/app/.lightcode/skills/*']).toBe('deny')
      expect(rules['C:/Users/me/.config/opencode/skills/*']).toBe('deny')
    }
    expect(Object.keys(rules).some((key) => key.startsWith('..'))).toBe(false)
  })

  it("turns OpenCode's skill listing off, keeps its other permissions, and lets it read skill folders after the reach refusals", () => {
    const skills = path.resolve('C:/Users/me/AppData/Local/fire-code/mirrors/s3/a/skills-1')
    const layer = buildOpenCodeLayer({
      relayCommand: ['node', 'cli.cjs', '--opencode-mcp'],
      instructionsPath: 'i.md',
      skillPaths: [skills],
      reachAnywhere: true,
      skillFolders: [skills],
      protectedFolders: [skills, path.resolve('D:/work/app/.lightcode/tools')],
      workspaceRoot: path.resolve('D:/work/app'),
    })
    const permission = layer.config['permission'] as Record<string, unknown>
    expect(permission['skill']).toBe('deny')
    // No skills.paths: OpenCode no longer lists Light Code's skills in its prompt.
    expect(layer.config['skills']).toBeUndefined()
    const read = permission['read'] as Record<string, string>
    const keys = Object.keys(read)
    const full = `${skills.replace(/\\/g, '/')}/*`
    // The refusal of Fire Code's data folder comes first, the allowance for its skill copies after it.
    expect(read[full]).toBe('allow')
    expect(keys.indexOf(full)).toBeGreaterThan(keys.findIndex((key) => key.includes('fire-code')))
    expect((permission['edit'] as Record<string, string>)['.lightcode/tools/*']).toBe('deny')
    expect(permission['external_directory']).toBe('allow')
  })
})
