import { describe, expect, it } from 'vitest'

import { composeHandoff, handoffFacts } from '../agent/handoff.js'
import { isTransientError } from '../agent/transient.js'
import { isContextOverflow } from '../context/compact.js'
import type { ChatMessage, StreamChunk } from '../providers/types.js'
import { WebChatAnswers } from './answers.js'
import { createWebChatModels, webChatWindow } from './driver.js'
import { earlierExchanges, limitInAnswer, limitInError, newSessionWays, WebChatFull, withLearnedLimit, withSavedFreshIds } from './limit.js'
import type { WebChatSetup } from './setup.js'

/** Asked for: "web chat will have context limit too, when it hits it, we should start a new session with it". */

const SETUP: WebChatSetup = {
  version: 1,
  pageUrl: 'https://ai-chat.example.internal/chat',
  request: { path: '/api', method: 'POST', headers: {}, fromPage: [], body: '{"conversation_id":"abc","q":"%%LIGHT_CODE_QUESTION%%"}', encoding: 'json' },
  response: { kind: 'text' },
  capturedAt: '2026-12-31',
}

describe('telling that the web chat is full', () => {
  it.each([
    'This conversation is too long. Please start a new chat.',
    'You have reached the maximum length for this conversation, but you can keep talking by starting a new chat.',
    'The prompt is too long: 210000 tokens > 200000 maximum',
    'Your message exceeds the maximum number of characters allowed.',
    'Maximum context length exceeded.',
  ])('knows %s', (text) => {
    expect(limitInAnswer(text)).toBe(true)
    expect(limitInError(`The web chat answered HTTP 400: ${text}`)).toBe(true)
  })
  it.each([
    'You have reached your message limit for today. Try again tomorrow or upgrade.',
    'HTTP 429: too many requests, the chat has reached its rate limit',
    'Nothing was sent. The web chat did not take a.zip: "The file is too large, the message exceeds the limit".',
    'The web chat answered HTTP 500: internal error',
    'The web chat page did not finish opening. Check that you are signed in to it in Chrome.',
  ])('does not take %s for it', (text) => {
    expect(limitInError(text)).toBe(false)
    expect(limitInAnswer(text)).toBe(false)
  })
  it.each([
    'I shortened the subject line, because the message is too long for the old mail server.',
    'Done. The loop now stops when the input reaches the maximum length.',
    `${'The analysis. '.repeat(40)}This conversation is too long, start a new chat.`,
    'The function start_session opens a new session.',
  ])('leaves an ordinary answer alone: %s', (text) => expect(limitInAnswer(text)).toBe(false))

  it('is worded so the agent loop hands off, and does not retry', () => {
    const { message } = new WebChatFull('Please start a new chat.')
    expect(isContextOverflow(message)).toBe(true)
    expect(isTransientError(message)).toBe(false)
    expect(new WebChatFull(message).message).toBe(message)
  })
})

describe('a new conversation there', () => {
  it('renews the ids the request names, then opens the window afresh', () => {
    const path = ['conversation_id']
    expect(newSessionWays(SETUP, { window: false, fresh: true })).toEqual([
      { window: false, fresh: false, freshIds: [{ path, as: 'uuid' }] },
      { window: false, fresh: false, freshIds: [{ path, as: 'null' }] },
      { window: true, fresh: true },
    ])
    expect(newSessionWays(SETUP, { window: true, fresh: false })).toEqual([{ window: true, fresh: true }])
  })
  it('has nothing left to try when the question already had one of its own', () => {
    expect(newSessionWays(SETUP, { window: true, fresh: true })).toEqual([])
    expect(newSessionWays({ ...SETUP, freshIds: [{ path: ['conversation_id'], as: 'uuid' }] }, { window: false, fresh: true })).toEqual([])
  })
  it('keeps the way that worked with the model it worked for', () => {
    const ids = [{ path: ['conversation_id'], as: 'uuid' as const }]
    const { request, response } = SETUP
    const two: WebChatSetup = { ...SETUP, model: 'a', captured: { b: { request, response } } }
    expect(withSavedFreshIds(two, undefined, ids).freshIds).toEqual(ids)
    expect(withSavedFreshIds(two, 'b', ids)).toMatchObject({ captured: { b: { freshIds: ids } } })
    expect(withSavedFreshIds(two, 'b', ids).freshIds).toBeUndefined()
  })
  it('is given what was asked and answered before', () => {
    const answers = new WebChatAnswers()
    expect(earlierExchanges(answers)).toBeUndefined()
    for (let n = 1; n <= 9; n += 1) answers.add({ question: `Question ${String(n)}`, text: 'x'.repeat(5000) })
    const carried = earlierExchanges(answers) ?? ''
    expect(carried).toContain('Question 9')
    expect(carried).not.toContain('Question 1\n')
    expect(carried.length).toBeLessThan(13_000)
  })
})

describe('driving a chat', () => {
  const chat = async (ask: () => Promise<{ text: string }>, content = 'Hi'): Promise<{ chunks: StreamChunk[]; error?: Error; learned: number[] }> => {
    const chunks: StreamChunk[] = []
    const learned: number[] = []
    const models = createWebChatModels({ setup: () => Promise.resolve(SETUP), problem: () => Promise.resolve(undefined), ask, tooLong: (chars) => (learned.push(chars), Promise.resolve()) })
    try {
      for await (const chunk of models.chat({ model: 'web-chat', messages: [{ role: 'user', content }], tools: [{ name: 'read_file', description: 'Read.', parameters: {} }] })) chunks.push(chunk)
    } catch (error) {
      return { chunks, error: error as Error, learned }
    }
    return { chunks, learned }
  }
  it('says it is full, whether refused or told so in an answer', async () => {
    for (const ask of [() => Promise.reject(new Error('The web chat answered HTTP 413: ')), () => Promise.resolve({ text: 'This conversation is too long. Please start a new chat.' })]) {
      const { chunks, error, learned } = await chat(ask, 'x'.repeat(50_000))
      expect(isContextOverflow(error?.message ?? '')).toBe(true)
      expect(chunks.filter((chunk) => chunk.type === 'text')).toEqual([])
      expect(learned[0]).toBeGreaterThan(50_000)
    }
  })
  it('learns the length for that model only, and never too little', () => {
    const learned = withLearnedLimit(SETUP, 'pro', 100_000)
    expect(webChatWindow(learned, 'pro')).toBe(21_250)
    expect(webChatWindow(learned)).toBe(webChatWindow(SETUP))
    expect(withLearnedLimit(SETUP, 'pro', 5_000)).toBeUndefined()
    expect(withLearnedLimit(learned as WebChatSetup, 'pro', 200_000)).toBeUndefined()
  })
})

describe('one handoff after another', () => {
  it("keeps the user's own words whole, and the title plain", () => {
    const first: ChatMessage[] = [{ role: 'user', content: 'Fix the totals.\n\nKeep the API.' }, { role: 'user', content: 'Also the tests.' }]
    const opening = composeHandoff('## Goal\n> not theirs', handoffFacts(first), 'Fix the totals.')
    const facts = handoffFacts([{ role: 'user', content: opening }, { role: 'user', content: 'And the docs.' }])
    expect(facts.userMessages).toEqual(['Fix the totals.\n\nKeep the API.', 'Also the tests.', 'And the docs.'])
    expect(composeHandoff('x', facts, 'Handoff: Fix the totals.').split('\n')[0]).toBe('# Handoff: Fix the totals.')
  })
})
