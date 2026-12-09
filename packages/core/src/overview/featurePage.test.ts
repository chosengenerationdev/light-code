import { describe, expect, it } from 'vitest'

import { HELP_TOPICS } from '../help/topics.js'
import { createConfluenceWritePageTool } from '../confluence/tools.js'
import type { ConfluenceClient } from '../confluence/client.js'
import type { ToolExecutionContext } from '../tools/types.js'
import { featurePageMarkdown, featurePageStorage, GROUPS, ONLY_HERE } from './featurePage.js'

/** Every opened tag closed, in order - Confluence refuses a page that is not well-formed XHTML. */
function wellFormed(xml: string): string | undefined {
  const stack: string[] = []
  const body = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
  for (const match of body.matchAll(/<(\/?)([A-Za-z][\w:-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, name, , selfClosing] = match
    if (name === undefined) continue
    if (selfClosing === '/') continue
    if (closing === '/') {
      const open = stack.pop()
      if (open !== name) return `</${name}> closes <${open ?? 'nothing'}>`
    } else stack.push(name)
  }
  return stack.length > 0 ? `<${stack.join('>, <')}> never closed` : undefined
}

const setup = {
  providers: [{ label: 'Gateway <main>', wire: 'OpenAI-compatible', baseUrl: 'https://llm.example.com/v1', model: 'glm-5', signIn: 'Apigee with a client certificate' }],
  mcpServers: ['filesystem'],
  search: [{ label: 'Team search', kind: 'opensearch' }],
  devops: ['Jira (https://jira.example.com)'],
}

describe('the Light Code and Fire Code page', () => {
  it('is well-formed storage format, whatever is put in it', () => {
    for (const products of ['both', 'light', 'fire'] as const) {
      const page = featurePageStorage({ products, setup, notes: '## Install\n\nUse the **internal** registry & ask <the team>.', sources: [{ title: 'Wiki: AI tools', url: 'https://wiki.example.com/x' }], contact: 'A & B' })
      expect(wellFormed(page), products).toBeUndefined()
      expect(page.startsWith('<ac:layout>')).toBe(true)
    }
  })

  it('escapes what it is given, and says what only these do', () => {
    const page = featurePageStorage({ setup, contact: 'x <script>' })
    expect(page).toContain('Gateway &lt;main&gt;')
    expect(page).not.toContain('<script>')
    expect(page).toContain('not built in to OpenCode or Roo Code')
    for (const row of ONLY_HERE) expect(page).toContain(row.capability)
    expect(page).toContain('https://llm.example.com/v1')
  })

  it('leaves out the other product’s features when the page is about one', () => {
    const light = featurePageStorage({ products: 'light' })
    expect(light).not.toContain('Agentic Jira workspace')
    expect(light).not.toContain('<h2>Fire Code</h2>')
    expect(featurePageStorage({ products: 'fire' })).toContain('Agentic Jira workspace')
    expect(featurePageStorage({ onboarding: false })).not.toContain('Get started')
  })

  it('names only help topics that exist', () => {
    const ids = new Set(HELP_TOPICS.map((t) => t.id))
    for (const group of GROUPS) for (const item of group.items) if (item.topic !== undefined) expect(ids.has(item.topic), `${item.name} → ${item.topic}`).toBe(true)
    expect(ids.has('product-overview')).toBe(true)
    expect(featurePageMarkdown()).toContain('light-code-overview')
  })

  it('confluence_write_page builds it from the template, shows it, and never shows a credential', async () => {
    const created: { title: string; body: string }[] = []
    const client = {
      createPage: async (page: { title: string; body: string }) => {
        created.push(page)
        return { id: '1', title: page.title, url: 'https://wiki.example.com/1' }
      },
      attach: async () => undefined,
    } as unknown as ConfluenceClient
    const tool = createConfluenceWritePageTool({ client: async () => client, defaultSpace: 'TEAM', setupSummary: async () => setup })
    const input = { template: 'light-code-overview' as const, includeMySetup: true, notes: 'Install from the company portal.', sources: ['AI tools | https://wiki.example.com/ai'] }
    const preview = await tool.preview!(input, {} as ToolExecutionContext)
    expect(preview.kind).toBe('diff')
    const after = (preview as { after: string }).after
    expect(after).toContain('Install from the company portal.')
    expect(after).toContain('glm-5')
    expect(after).not.toMatch(/apiKeyRef|tokenRef|secret:/)
    const result = await tool.execute(input, {} as ToolExecutionContext)
    expect(String(result.content)).toContain('Created "Light Code: features and getting started"')
    expect(after).toContain('<a href="https://wiki.example.com/ai">AI tools</a>')
    expect(after).not.toContain('Agentic Jira workspace')
    expect(created[0]!.body).toBe(after)
    await expect(tool.preview!({ ...input, markdown: '# x' } as never, {} as ToolExecutionContext)).rejects.toThrow(/not more than one/)
  })

  it('has a Fire Code page with Fire Code’s own features and install, and a Light Code page without them', async () => {
    const pages: { title: string; body: string }[] = []
    const client = {
      createPage: async (page: { title: string; body: string }) => {
        pages.push(page)
        return { id: String(pages.length), title: page.title, url: 'u' }
      },
      attach: async () => undefined,
    } as unknown as ConfluenceClient
    const tool = createConfluenceWritePageTool({ client: async () => client, defaultSpace: 'TEAM' })
    await tool.execute({ template: 'fire-code-overview' }, {} as ToolExecutionContext)
    await tool.execute({ template: 'light-code-overview' }, {} as ToolExecutionContext)
    const [fire, light] = pages
    expect(fire!.title).toBe('Fire Code: features and getting started')
    expect(fire!.body).toContain('Agentic Jira workspace')
    expect(fire!.body).toContain('@chosengeneration/fire-code')
    expect(fire!.body).not.toContain('@chosengeneration/light-code')
    expect(light!.body).toContain('@chosengeneration/light-code')
    expect(light!.body).not.toContain('Monitoring dashboard')
    for (const page of pages) {
      expect(wellFormed(page.body)).toBeUndefined()
      // Every macro carries its schema version, as Confluence writes them itself.
      expect(page.body.match(/<ac:structured-macro (?!ac:schema-version="1")/g)).toBeNull()
    }
  })

  it('drops characters XML does not allow, so a pasted wiki excerpt cannot break the page', () => {
    const page = featurePageStorage({ products: 'light', notes: 'Bad\u0001char', contact: 'x\u0002y' })
    expect([...page].some((ch) => ch.charCodeAt(0) < 9)).toBe(false)
    expect(page).toContain('Badchar')
  })
})
