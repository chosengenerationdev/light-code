import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'

/**
 * Every option the command line gives `startServer` must be declared in `ServerOptions` and handed on to the session.
 * Each is added with a conditional spread, which TypeScript does not check for unknown keys - so `--codebase-dir` was
 * parsed, passed and silently dropped for months (found in Fire Open Code 0.3.17's memory work: every chat kept its own
 * checkpoints, venv and codebase instructions). The defect is a missing line, invisible to any test of the session.
 */
it('forwards every option the command line passes to startServer', () => {
  const cli = readFileSync(path.join(__dirname, 'cli.ts'), 'utf8')
  const server = readFileSync(path.join(__dirname, 'server.ts'), 'utf8')
  const start = cli.indexOf('const server = await startServer({')
  expect(start).toBeGreaterThan(0)
  let depth = 0
  let end = start
  for (let i = cli.indexOf('{', start); i < cli.length; i += 1) {
    if (cli[i] === '{') depth += 1
    else if (cli[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  const call = cli.slice(start, end)
  // Keys written as `{ key }` or `{ key: ...` inside a conditional spread.
  const keys = new Set([...call.matchAll(/\?\s*\{\s*([A-Za-z]+)\s*(?:[:}])/g)].map((m) => m[1] as string))
  expect(keys.has('codebaseDir')).toBe(true)
  const declared = server.slice(server.indexOf('export interface ServerOptions'), server.indexOf('export async function startServer'))
  for (const key of keys) {
    expect(declared, `${key} is passed by cli.ts but not declared in ServerOptions`).toMatch(new RegExp(`\\n\\s*${key}\\??:`))
  }
  for (const key of ['codebaseDir', 'mcpBroker']) {
    expect(server, `${key} is not handed on to the session`).toContain(`options.${key} !== undefined ? { ${key}: options.${key} }`)
  }
})
