import type { HostToUiMessage } from '@light-code/core/browser'

export interface OpenCodeSuggestion {
  value: string
  note?: string
}

/**
 * What `message` answers to `#` or `@` typed in OpenCode's web page, or undefined when it is not the answer. Specialists
 * are only those that can be asked now; for `@`, only other codebases and the files in one (`name:path`) - OpenCode
 * lists this codebase's files itself.
 */
export function openCodeSuggestions(message: HostToUiMessage, kind: '#' | '@', query: string): OpenCodeSuggestion[] | undefined {
  if (kind === '#') {
    if (message.type !== 'agents') return undefined
    const typed = query.toLowerCase()
    return message.roles
      .filter((role) => role.available && role.enabled !== false && (role.role.toLowerCase().startsWith(typed) || role.name.toLowerCase().startsWith(typed)))
      .map((role) => ({ value: `#${role.role}`, note: `${role.name} · ${role.label}` }))
  }
  if (message.type !== 'mentionCandidates' || message.query !== query) return undefined
  return message.paths
    .filter((path) => /^[\w.-]{2,}:/.test(path))
    .map((path) => ({ value: `@${path}`, note: path.endsWith(':') ? 'Codebase' : '' }))
}
