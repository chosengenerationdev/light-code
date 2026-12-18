import { describe, expect, it } from 'vitest'
import { htmlFromReply, repairHtmlMessages } from './explain.js'

describe("repairing an alert's HTML for display", () => {
  it('asks for the same words in a better form, with what the person sees wrong', () => {
    const [system, user] = repairHtmlMessages('<td>broken', 'the table shows as text')
    expect(system?.content).toContain('Keep every word, number, name and value exactly as it is')
    expect(system?.content).toContain('no <script>')
    expect(user?.content).toContain('the table shows as text')
    expect(user?.content).toContain('<td>broken')
  })

  it('takes the HTML out of a reply that wrapped it in a fence or words', () => {
    expect(htmlFromReply('Here you go:\n```html\n<p>ok</p>\n```\nDone.')).toBe('<p>ok</p>')
    expect(htmlFromReply('Sure. <table><tr><td>1</td></tr></table> Hope it helps')).toBe('<table><tr><td>1</td></tr></table>')
    expect(htmlFromReply('<p>plain</p>')).toBe('<p>plain</p>')
  })
})
