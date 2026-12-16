import { describe, expect, it } from 'vitest'

import { TurnTiming } from './turnTiming.js'

/** A clock the test moves by hand. */
function clock(): { now: () => number; advance: (ms: number) => void } {
  let at = 1_000_000
  return { now: () => at, advance: (ms) => (at += ms) }
}

describe('where the time before a reply went', () => {
  it('says nothing when the reply started quickly', () => {
    const c = clock()
    const t = new TurnTiming(c.now(), c.now)
    t.mark('settings')
    c.advance(800)
    t.request()
    c.advance(2_000)
    t.output()
    expect(t.describe()).toBeUndefined()
  })

  it("names Light Code's slow steps when its preparation took the time", () => {
    const c = clock()
    const t = new TurnTiming(c.now(), c.now)
    t.mark('settings')
    c.advance(300)
    t.mark('MCP servers and Python tools')
    c.advance(31_000)
    t.mark('skills')
    c.advance(2_500)
    t.request()
    c.advance(1_200)
    t.output()
    const said = t.describe() ?? ''
    expect(said).toContain('took 35 s to start')
    expect(said).toContain('MCP servers and Python tools 31 s')
    expect(said).toContain('skills 2.5 s')
    expect(said).not.toContain('settings')
    expect(said).toContain('Most of the wait was Light Code getting ready')
  })

  it("says when the model's server took the time, and when it was asked again", () => {
    const c = clock()
    const t = new TurnTiming(c.now(), c.now)
    t.mark('settings')
    c.advance(400)
    t.request()
    c.advance(20_000)
    t.request()
    c.advance(25_000)
    t.output()
    const said = t.describe() ?? ''
    expect(said).toContain("The model's server took 45 s")
    expect(said).toContain('asked 2 times')
    expect(said).toContain("Most of the wait was the model's server")
  })
})
