/**
 * What OpenCode is shown is Fire Code's name, not Light Code's (Fire Open Code 0.3.1): the MCP server, the tools it
 * lists, the layer's permissions and the provider ids. Inside the host every tool keeps its own name.
 */
import { describe, expect, it } from 'vitest'
import { buildOpenCodeLayer, fileReachPermissions, OPENCODE_SERVER_NAME, openCodeProviderId, toOpenCodeMcp } from './config.js'
import { ADVERTISED_TO_OPENCODE, openCodeInstructions, openCodeToolName, toolNameFromOpenCode } from './surface.js'

describe('names OpenCode sees', () => {
  it('calls the server firecode and shows the help tool as help', () => {
    expect(OPENCODE_SERVER_NAME).toBe('firecode')
    expect(openCodeToolName('light_code_help')).toBe('help')
    expect(toolNameFromOpenCode('help')).toBe('light_code_help')
    expect(openCodeToolName('call_tool')).toBe('call_tool')
    expect(toolNameFromOpenCode('call_tool')).toBe('call_tool')
  })

  it('allows exactly the advertised tools under their shown names, and names providers firecode-', () => {
    const layer = buildOpenCodeLayer({ relayCommand: ['r'], instructionsPath: 'i', skillPaths: [] })
    expect(Object.keys(layer.config['mcp'] as object)).toEqual(['firecode'])
    const permission = layer.config['permission'] as Record<string, string>
    // Our tools allowed, and OpenCode's own skill listing off (skills are found with search_docs under Fire Open Code).
    expect(Object.keys(permission).sort()).toEqual([...[...ADVERTISED_TO_OPENCODE].map((tool) => `firecode_${openCodeToolName(tool)}`), 'skill'].sort())
    expect(permission['skill']).toBe('deny')
    expect(permission['firecode_help']).toBe('allow')
    expect(openCodeProviderId({ id: 'Gateway 1' })).toBe('firecode-gateway-1')
  })

  it('with reach: reads anywhere, asks before writing a full path, refuses key folders and Windows', () => {
    const plain = buildOpenCodeLayer({ relayCommand: ['r'], instructionsPath: 'i', skillPaths: [] }).config['permission'] as Record<string, unknown>
    expect(plain['external_directory']).toBeUndefined()
    expect(plain['edit']).toBeUndefined()
    const permission = buildOpenCodeLayer({ relayCommand: ['r'], instructionsPath: 'i', skillPaths: [], reachAnywhere: true }).config['permission'] as Record<string, Record<string, string> | string>
    expect(permission['external_directory']).toBe('allow')
    const edit = permission['edit'] as Record<string, string>
    const read = permission['read'] as Record<string, string>
    // Files inside the project arrive relative and match none of these; the user's own rules apply to them.
    expect(edit['?:/*']).toBe('ask')
    expect(edit['/*']).toBe('ask')
    // OpenCode 1.x names a neighbouring folder's file relative to the project.
    expect(edit['../*']).toBe('ask')
    expect(edit['..*/.ssh/*']).toBe('deny')
    expect(edit['?:/windows/*']).toBe('deny')
    expect(read['?:*/.ssh/*']).toBe('deny')
    expect(read['/*/.ssh/*']).toBe('deny')
    expect(read['?:*.pfx']).toBe('deny')
    expect(read['?:*/.npmrc']).toBe('deny')
    // Never a rule a file inside the project could match: those arrive relative, never starting with `..`.
    expect(Object.keys(read).some((pattern) => !pattern.startsWith('?:') && !pattern.startsWith('/') && !pattern.startsWith('..'))).toBe(false)
    expect(Object.keys(edit).some((pattern) => !pattern.startsWith('?:') && !pattern.startsWith('/') && !pattern.startsWith('..'))).toBe(false)
    // OpenCode takes the last matching rule: the general ask first, refusals after it.
    const keys = Object.keys(edit)
    expect(keys.indexOf('?:/*')).toBeLessThan(keys.indexOf('?:*/.ssh/*'))
    expect(keys.indexOf('/*')).toBeLessThan(keys.indexOf('/*/.ssh/*'))
  })

  it("decides as OpenCode's own matcher would, for the paths each version gives it", () => {
    // OpenCode's matcher (1.14.19 and 2.5.1 alike): `\` becomes `/` on both sides, `*` is anything, `?` one
    // character, case ignored; the last rule that matches decides. 1.x may also sort rules by length first.
    const matches = (value: string, pattern: string): boolean => {
      const re = pattern.replaceAll('\\', '/').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
      return new RegExp(`^${re}$`, 'si').test(value.replaceAll('\\', '/'))
    }
    const decide = (rules: Record<string, string>, value: string, byLength: boolean): string | undefined => {
      const ordered = Object.entries(rules)
      if (byLength) ordered.sort(([a], [b]) => a.length - b.length || a.localeCompare(b))
      let decision: string | undefined
      for (const [pattern, action] of ordered) if (matches(value, pattern)) decision = action
      return decision
    }
    const { read, edit } = fileReachPermissions()
    for (const byLength of [false, true]) {
      // Edits: 2.x gives a full path outside, 1.x a path relative to the project (`..` beside it).
      expect(decide(edit, 'src/app.ts', byLength)).toBeUndefined()
      expect(decide(edit, 'C:/other/app.ts', byLength)).toBe('ask')
      expect(decide(edit, '..\\other\\app.ts', byLength)).toBe('ask')
      expect(decide(edit, '\\\\server\\share\\x.txt', byLength)).toBe('ask')
      expect(decide(edit, '..\\..\\Users\\me\\.ssh\\config', byLength)).toBe('deny')
      expect(decide(edit, 'C:\\Windows\\System32\\x.dll', byLength)).toBe('deny')
      expect(decide(edit, 'D:\\certs\\client.PFX', byLength)).toBe('deny')
      // Reads: a full path in both versions.
      expect(decide(read, 'C:\\other\\app.ts', byLength)).toBeUndefined()
      expect(decide(read, '\\\\server\\share\\report.xlsx', byLength)).toBeUndefined()
      expect(decide(read, 'C:\\Users\\me\\.ssh\\id_ed25519', byLength)).toBe('deny')
      expect(decide(read, '\\\\server\\share\\.aws\\credentials', byLength)).toBe('deny')
      expect(decide(read, 'C:\\Users\\me\\AppData\\Roaming\\Microsoft\\Credentials\\x', byLength)).toBe('deny')
    }
  })

  it('starts MCP servers as Light Code does: split arguments, the working folder, a minute rather than 5 seconds', () => {
    const secrets: Record<string, string> = {}
    const servers = toOpenCodeMcp(
      {
        fast: { command: 'C:\\py\\python.exe', args: ['server.py --port 0'], cwd: 'D:\\tools\\fast' },
        plain: { command: 'uvx', args: ['some-server'] },
        slow: { command: 'x', timeout: 300 },
        web: { url: 'https://mcp.example.test/mcp' },
      },
      secrets,
      { launcher: ['node', 'cli.cjs'] },
    )
    expect(servers['fast']).toMatchObject({ type: 'local', command: ['node', 'cli.cjs', '--mcp-run', 'D:\\tools\\fast', '--', 'C:\\py\\python.exe', 'server.py', '--port', '0'], timeout: 60_000 })
    expect(servers['fast']?.['cwd']).toBeUndefined()
    expect(servers['plain']).toMatchObject({ command: ['uvx', 'some-server'], timeout: 60_000 })
    expect(servers['slow']?.['timeout']).toBe(300_000)
    expect(servers['web']).toMatchObject({ type: 'remote', timeout: 60_000 })
    // Light Code's own allowance, when set, is what a server without one gets.
    expect(toOpenCodeMcp({ a: { command: 'x' } }, secrets, { timeoutSeconds: 120 })['a']?.['timeout']).toBe(120_000)
    // The layer itself never starts a second copy: each server is relayed to the one Light Code runs.
    const layer = buildOpenCodeLayer({ relayCommand: ['node', 'cli.cjs', '--opencode-mcp'], instructionsPath: 'i', skillPaths: [], mcpServers: { fast: { command: 'py', cwd: 'D:\\f' }, off: { command: 'x', disabled: true } } })
    const mcp = layer.config['mcp'] as Record<string, { type: string; url: string; enabled: boolean; headers: Record<string, string> }>
    expect(mcp['fast']).toMatchObject({ type: 'remote', url: '{env:LIGHTCODE_TOOLS_URL}/api/opencode/mcp-http/fast' })
    expect(mcp['off']?.enabled).toBe(false)
    expect(mcp['fast']?.headers).toEqual({ 'x-lightcode-tools-token': '{env:LIGHTCODE_TOOLS_TOKEN}' })
  })

  it('names the other codebases and what may be read outside', () => {
    const text = openCodeInstructions({ codebases: [{ name: 'payments', path: 'D:\\work\\payments' }], hubCodebases: ['models'], reachAnywhere: true })
    expect(text).toContain('**payments**: `D:\\work\\payments`')
    expect(text).toContain('**models**')
    expect(text).toContain('`hub_browse`')
    expect(text).toContain('`ask_codebase_agent`')
    expect(text).toContain('Windows shared folders')
    expect(openCodeInstructions()).not.toContain('Other codebases')
    expect(openCodeInstructions()).not.toContain('Files outside this project')
  })

  it('says which codebase this tab is before listing the others (reported: tab 7 answered codebase 1)', () => {
    const text = openCodeInstructions({
      current: { name: 'codebase-7', path: 'D:\\work\\seven' },
      codebases: [{ name: 'codebase-1', path: 'D:\\work\\one' }],
    })
    expect(text).toContain('**codebase-7**, folder `D:\\work\\seven`')
    expect(text.indexOf('D:\\work\\seven')).toBeLessThan(text.indexOf('D:\\work\\one'))
    expect(text).toContain('not the one you are working in')
  })

  it('tells OpenCode the names it will actually see', () => {
    const text = openCodeInstructions()
    expect(text).toContain('`firecode_search_docs`')
    expect(text).toContain('`firecode_call_tool`')
    expect(text).toContain('`firecode_help`')
    expect(text).not.toMatch(/lightcode/i)
  })
})
