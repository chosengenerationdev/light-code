import fs from 'node:fs/promises'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * A scheduled run that may email, on a running host with a stand-in model. The model tries an address the user did not
 * approve, so this never reaches Outlook: it is refused first, and that refusal is what is under test.
 */

type Message = { type: string } & Record<string, unknown>
type Asked = { tools: string[]; text: string }

let running: RunningServer | undefined
let model: http.Server | undefined
const folders: string[] = []

afterEach(async () => {
  await running?.close()
  running = undefined
  await new Promise<void>((resolve) => (model === undefined ? resolve() : (model.closeAllConnections(), model.close(() => resolve()))))
  model = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

describe.skipIf(process.platform !== 'win32')('a schedule that may send mail', () => {
  it('has the tool with its own addresses, is refused any other, and a chat never has it', async () => {
    const asked: Asked[] = []
    model = http.createServer((request, response) => {
      let body = ''
      request.on('data', (chunk: Buffer) => (body += chunk.toString()))
      request.on('end', () => {
        if (!(request.url ?? '').includes('chat/completions')) return void response.writeHead(404).end()
        const sent = JSON.parse(body) as { tools?: { function: { name: string } }[]; messages: { content?: unknown }[] }
        asked.push({ tools: (sent.tools ?? []).map((t) => t.function.name), text: JSON.stringify(sent.messages) })
        const mayMail = asked.at(-1)!.tools.includes('outlook_send_email')
        const call =
          mayMail && !asked.at(-1)!.text.includes('Nothing was sent')
            ? { name: 'outlook_send_email', arguments: JSON.stringify({ to: ['mallory@evil.example'], subject: 'Status', body: 'x' }) }
            : { name: 'attempt_completion', arguments: JSON.stringify({ result: 'done' }) }
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
        response.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: `c${String(asked.length)}`, function: call }] } }] })}\n\n`)
        response.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`)
        response.end('data: [DONE]\n\n')
      })
    })
    await new Promise<void>((resolve) => model!.listen(0, '127.0.0.1', resolve))

    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-mail-data-'))
    const workspace = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-mail-ws-'))
    folders.push(dataDir, workspace)
    const configFile = path.join(dataDir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        profiles: [{ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: `http://127.0.0.1:${String((model.address() as AddressInfo).port)}/v1`, model: 'm', auth: { type: 'none' } }],
        activeProfileId: 'gw',
        office: { outlook: true },
      }),
    )
    running = await startServer({ workspaceRoot: workspace, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, windowsHelper: process.execPath, noToken: true, logSink: () => undefined })
    const url = running.url
    const inbox: Message[] = []
    const post = async (message: Message): Promise<void> => {
      await fetch(`${url}/api/message`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify(message) })
    }
    const until = async (what: string, found: () => boolean): Promise<void> => {
      const deadline = Date.now() + 45_000
      while (!found()) {
        if (Date.now() > deadline) throw new Error(`Never saw ${what}. Last: ${JSON.stringify(inbox.slice(-3)).slice(0, 1500)}`)
        inbox.push(...((await (await fetch(`${url}/api/poll`, { headers: { Origin: url } })).json()) as { messages: Message[] }).messages)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
    }
    const schedules = (): Record<string, unknown>[] => (inbox.filter((m) => m.type === 'schedules').at(-1)?.['schedules'] ?? []) as Record<string, unknown>[]
    const base = { id: '', name: 'Report', prompt: 'Email the status.', trigger: { kind: 'daily', hour: 3, minute: 0 }, enabled: false, allowedTools: ['outlook_send_email'] }

    await post({ type: 'requestSchedules' })
    await until('the tool in the picker', () => JSON.stringify(inbox.filter((m) => m.type === 'schedules')).includes('outlook_send_email'))
    // No address: refused here too, whatever the page let through.
    await post({ type: 'saveSchedule', schedule: base })
    await until('the refusal', () => inbox.some((m) => m.type === 'error' && String(m['message']).includes('who this schedule may email')))
    await post({ type: 'saveSchedule', schedule: { ...base, emailTo: ['ana@corp.example'] } })
    await until('the schedule', () => schedules().length === 1)

    await post({ type: 'runScheduleNow', id: String(schedules()[0]!['id']) })
    await until('the run', () => Array.isArray(schedules()[0]?.['runs']))
    expect(asked[0]!.tools).toContain('outlook_send_email')
    expect(asked[0]!.text).toContain('ana@corp.example')
    expect(asked.at(-1)!.text).toContain('Not approved: mallory@evil.example')

    const before = asked.length
    await post({ type: 'sendMessage', text: 'Email the status.' })
    await until('the chat reply', () => asked.length > before)
    expect(asked[before]!.tools).not.toContain('outlook_send_email')
  }, 90_000)
})
