import { describe, expect, it } from 'vitest'
import { parseInline, looksLikeMarkdown } from './parse.js'

describe('pictures in Markdown', () => {
  it('reads ![alt](path), a path in <> with spaces, and a title, without disturbing links', () => {
    expect(parseInline('See ![Step 1](shots/01.png) then [docs](https://x.example)')).toEqual([
      { kind: 'text', text: 'See ' },
      { kind: 'image', src: 'shots/01.png', alt: 'Step 1' },
      { kind: 'text', text: ' then ' },
      { kind: 'link', href: 'https://x.example', children: [{ kind: 'text', text: 'docs' }] },
    ])
    expect(parseInline('![a](<C:\\Users\\Ann Lee\\shot 1.png>)')).toEqual([{ kind: 'image', src: 'C:\\Users\\Ann Lee\\shot 1.png', alt: 'a' }])
    expect(parseInline('![](images/x.png "the title")')).toEqual([{ kind: 'image', src: 'images/x.png', alt: '' }])
    expect(looksLikeMarkdown('![a](b.png)')).toBe(true)
  })
  it('keeps emphasis and code working around a picture', () => {
    expect(parseInline('**bold** ![p](a.png) `code`').map((n) => n.kind)).toEqual(['strong', 'text', 'image', 'text', 'code'])
  })
})
