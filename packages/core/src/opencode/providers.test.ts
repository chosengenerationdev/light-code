import { describe, expect, it } from 'vitest'
import type { ProviderProfile } from '../providers/types.js'
import { buildOpenCodeLayer, openCodeProviderId, secretVariable, toOpenCodeProviders } from './config.js'

const base = (overrides: Partial<ProviderProfile>): ProviderProfile =>
  ({ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: 'https://gw.example/v1', model: 'qwen3-32b', auth: { type: 'none' }, ...overrides }) as ProviderProfile

describe("Fire Open Code's providers in OpenCode", () => {
  it('gives an API-key profile to OpenCode with the key as an environment reference, never its value', () => {
    const secrets: Record<string, string> = {}
    const { providers, skipped } = toOpenCodeProviders(
      [base({ auth: { type: 'apiKey', apiKeyRef: 'profile:gw:apiKey' }, modelCapabilities: { contextWindow: 131072, supportsVision: false }, modelOverrides: { 'glm-5.3': { supportsVision: false } } })],
      secrets,
    )
    expect(skipped).toEqual([])
    const entry = providers[openCodeProviderId({ id: 'gw' })] as { npm: string; options: { apiKey: string; baseURL: string }; models: Record<string, { limit?: { context: number } }> }
    expect(entry.npm).toBe('@ai-sdk/openai-compatible')
    expect(entry.options.baseURL).toBe('https://gw.example/v1')
    expect(entry.options.apiKey).toBe(`{env:${secretVariable('profile:gw:apiKey')}}`)
    expect(secrets[secretVariable('profile:gw:apiKey')]).toBe('profile:gw:apiKey')
    // Every model the profile knows shows in OpenCode's picker; the known window travels with the current one.
    expect(Object.keys(entry.models).sort()).toEqual(['glm-5.3', 'qwen3-32b'])
    expect(entry.models['qwen3-32b']?.limit?.context).toBe(131072)
  })

  it('names an env: key and header values by their variable, and maps each wire format', () => {
    const secrets: Record<string, string> = {}
    const { providers } = toOpenCodeProviders(
      [
        base({ id: 'a', wireFormat: 'anthropic', auth: { type: 'apiKey', apiKeyRef: 'env:ANTHROPIC_KEY' } }),
        base({ id: 'g', wireFormat: 'gemini', auth: { type: 'header', headers: [{ name: 'Authorization', valueRef: 'gw:token', prefix: 'Bearer ' }] } }),
      ],
      secrets,
    )
    const a = providers['firecode-a'] as { npm: string; options: { apiKey: string } }
    const g = providers['firecode-g'] as { npm: string; options: { headers: Record<string, string> } }
    expect(a.npm).toBe('@ai-sdk/anthropic')
    expect(a.options.apiKey).toBe('{env:ANTHROPIC_KEY}')
    expect(g.npm).toBe('@ai-sdk/google')
    expect(g.options.headers['Authorization']).toBe(`Bearer {env:${secretVariable('gw:token')}}`)
  })

  it('gives a token command to the host, and skips only Copilot where VS Code cannot be reached', () => {
    const { providers, skipped } = toOpenCodeProviders(
      [base({ id: 'c', label: 'Copilot', wireFormat: 'vscode-lm' }), base({ id: 't', label: 'Token', auth: { type: 'tokenCommand', tokenCommand: { command: ['x'] } } })],
      {},
    )
    expect(Object.keys(providers)).toEqual(['firecode-t'])
    expect(skipped.map((s) => s.label)).toEqual(['Copilot'])
  })

  it('puts the providers in the layer without writing a secret into it', () => {
    const layer = buildOpenCodeLayer({ relayCommand: ['node', 'host.cjs', '--opencode-mcp'], instructionsPath: 'i.md', skillPaths: [], profiles: [base({ auth: { type: 'apiKey', apiKeyRef: 'profile:gw:apiKey' } })] })
    expect(Object.keys(layer.config['provider'] as object)).toEqual(['firecode-gw'])
    expect(JSON.stringify(layer.config)).not.toContain('profile:gw:apiKey')
    expect(Object.values(layer.secretEnvironment)).toContain('profile:gw:apiKey')
    // The user's own default model is left alone unless one is chosen.
    expect(layer.config['model']).toBeUndefined()
  })
})
