/**
 * The user's own OpenCode skill folders, for Fire Open Code (docs/fire-open-code.md, "Skills and tools").
 *
 * Under Fire Open Code these join Light Code's skill search path as read-only extras, so `search_docs` finds them with
 * Light Code's own skills and OpenCode no longer lists every skill in its prompt. Nothing here writes to them: they are
 * read, indexed and named, never changed, published, uploaded or deleted - and outside Fire Open Code nothing reads them.
 *
 * Where OpenCode looks (its documentation): `.opencode/skills` in the project and `~/.config/opencode/skills`, plus the
 * Claude-compatible `.claude/skills` and the agent-standard `.agents/skills`, in the project and in the home folder.
 * The singular `skill` spelling of OpenCode's own folders is read too, as older OpenCode used it.
 */
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

const PROJECT_FOLDERS = [
  ['.opencode', 'skills'],
  ['.opencode', 'skill'],
  ['.claude', 'skills'],
  ['.agents', 'skills'],
] as const

const HOME_FOLDERS = [
  ['.config', 'opencode', 'skills'],
  ['.config', 'opencode', 'skill'],
  ['.claude', 'skills'],
  ['.agents', 'skills'],
] as const

function isFolder(candidate: string): boolean {
  try {
    return existsSync(candidate) && statSync(candidate).isDirectory()
  } catch {
    return false
  }
}

/**
 * Every OpenCode skill folder that exists for this project and user, project first. `configHome` is
 * `XDG_CONFIG_HOME` when set (OpenCode honours it), replacing `~/.config`.
 */
export function openCodeSkillFolders(workspaceRoot: string | undefined, home: string, configHome?: string): string[] {
  const out: string[] = []
  if (workspaceRoot !== undefined) for (const parts of PROJECT_FOLDERS) out.push(path.join(workspaceRoot, ...parts))
  for (const parts of HOME_FOLDERS) {
    if (parts[0] === '.config' && configHome !== undefined && configHome.length > 0) out.push(path.join(configHome, ...parts.slice(1)))
    else out.push(path.join(home, ...parts))
  }
  const seen = new Set<string>()
  return out.filter((dir) => {
    const key = process.platform === 'win32' ? path.resolve(dir).toLowerCase() : path.resolve(dir)
    if (seen.has(key)) return false
    seen.add(key)
    return isFolder(dir)
  })
}

/**
 * OpenCode `edit` rules refusing writes into these folders, so a skill or Python tool is created through Light Code
 * (`write_skill`, `create_python_tool`: shown for approval, labelled, shared where it should be) rather than by
 * OpenCode writing a file. A folder inside the project is named as OpenCode names a file there - relative - and
 * every folder by its full path too (OpenCode 2 names a file outside the project in full, with `/`).
 */
export function protectedFolderRules(folders: readonly string[], workspaceRoot: string | undefined): Record<string, string> {
  return folderRules(folders, workspaceRoot, 'deny')
}

/**
 * OpenCode `read` and `external_directory` rules letting it read skill files where Light Code itself may: bucket and
 * team copies sit in Fire Code's data folder, which the reach rules otherwise refuse (`fs/reach.ts`) - in Light Code
 * those folders are read roots for the same reason. Placed after the refusals; OpenCode takes the last match.
 */
export function readableFolderRules(folders: readonly string[], workspaceRoot: string | undefined): Record<string, string> {
  return folderRules(folders, workspaceRoot, 'allow')
}

function folderRules(folders: readonly string[], workspaceRoot: string | undefined, value: 'allow' | 'deny'): Record<string, string> {
  const rules: Record<string, string> = {}
  for (const folder of folders) {
    const full = path.resolve(folder).replace(/\\/g, '/')
    rules[`${full}/*`] = value
    // Windows drive letters arrive in either case.
    if (/^[A-Za-z]:/.test(full)) {
      rules[`${full[0]!.toLowerCase()}${full.slice(1)}/*`] = value
      rules[`${full[0]!.toUpperCase()}${full.slice(1)}/*`] = value
    }
    if (workspaceRoot !== undefined) {
      const relative = path.relative(workspaceRoot, folder)
      if (relative.length > 0 && !relative.startsWith('..') && !path.isAbsolute(relative)) rules[`${relative.replace(/\\/g, '/')}/*`] = value
    }
  }
  return rules
}
