/**
 * What OpenCode is shown is Fire Code's name, not Light Code's (Fire Open Code 0.3.1): the MCP server, the tools it
 * lists, the layer's permissions and the provider ids. Inside the host every tool keeps its own name.
 */
import { describe, expect, it } from 'vitest'
import { buildOpenCodeLayer, OPENCODE_SERVER_NAME, openCodeProviderId } from './config.js'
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
    expect(Object.keys(permission).sort()).toEqual([...ADVERTISED_TO_OPENCODE].map((tool) => `firecode_${openCodeToolName(tool)}`).sort())
    expect(permission['firecode_help']).toBe('allow')
    expect(openCodeProviderId({ id: 'Gateway 1' })).toBe('firecode-gateway-1')
  })

  it('tells OpenCode the names it will actually see', () => {
    const text = openCodeInstructions()
    expect(text).toContain('`firecode_search_docs`')
    expect(text).toContain('`firecode_call_tool`')
    expect(text).toContain('`firecode_help`')
    expect(text).not.toMatch(/lightcode/i)
  })
})
