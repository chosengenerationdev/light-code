import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { modelGatewayTarget } from '@light-code/core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * "mtls and oauth providers are not available under it to use" (Fire Open Code). A running host, in front of a gateway that
 * refuses anybody without a client certificate and a token it issued itself: OpenCode's request must arrive with both.
 * With LC_OPENCODE_E2E=1 the real OpenCode asks, on folders of its own.
 */
const TOKEN = 'test-token-0123456789abcdef'

function openssl(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe.skipIf(!openssl())('a mutual-TLS provider for OpenCode', () => {
  let dir: string
  let gateway: https.Server
  let running: RunningServer
  const asked: { url: string; authorization: string | undefined; body: string }[] = []

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-oc-models-'))
    const certs = path.join(dir, 'certs')
    const work = path.join(dir, 'work')
    await fs.mkdir(certs)
    await fs.mkdir(work)
    for (const name of ['gateway', 'me']) {
      execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', path.join(certs, `${name}.key`), '-out', path.join(certs, `${name}.crt`), '-days', '30', '-nodes', '-subj', `${process.platform === 'win32' ? '/' : ''}/CN=${name}`, '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'], { stdio: 'ignore' })
    }
    const pem = (name: string): Promise<Buffer> => fs.readFile(path.join(certs, name))
    gateway = https.createServer({ key: await pem('gateway.key'), cert: await pem('gateway.crt'), ca: await pem('me.crt'), requestCert: true, rejectUnauthorized: true }, (req, res) => {
      let body = ''
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')))
      req.on('end', () => {
        asked.push({ url: req.url ?? '', authorization: req.headers.authorization, body })
        if (req.url === '/oauth/token') return void res.setHeader('content-type', 'application/json').end(JSON.stringify({ access_token: 'issued', expires_in: 600 }))
        if (req.url !== '/v1/chat/completions') return void res.writeHead(404).end('{}')
        if (req.headers.authorization !== 'Bearer issued') return void res.writeHead(401).end('{}')
        res.setHeader('content-type', 'text/event-stream')
        res.write(`data: ${JSON.stringify({ id: 'a', object: 'chat.completion.chunk', created: 1, model: 'office', choices: [{ index: 0, delta: { role: 'assistant', content: 'PONG-7431' }, finish_reason: null }] })}\n\n`)
        res.write(`data: ${JSON.stringify({ id: 'a', object: 'chat.completion.chunk', created: 1, model: 'office', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })}\n\n`)
        res.end('data: [DONE]\n\n')
      })
    })
    await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve))
    const configFile = path.join(dir, 'config.json')
    await fs.writeFile(
      configFile,
      JSON.stringify({
        tls: { certFile: path.join(certs, 'me.crt'), keyFile: path.join(certs, 'me.key'), caFile: path.join(certs, 'gateway.crt') },
        profiles: [{ id: 'office', label: 'Office', wireFormat: 'openai', baseUrl: `https://127.0.0.1:${String((gateway.address() as AddressInfo).port)}/v1`, model: 'office', auth: { type: 'apigeeMtls', certs: {}, apigee: { clientId: 'me' } } }],
        activeProfileId: 'office',
        openCode: { profileId: 'office', model: 'office' },
      }),
    )
    running = await startServer({ workspaceRoot: work, dataDir: path.join(dir, 'data'), configFile, clientAssets: {}, ripgrepPath: () => undefined, logSink: () => undefined, openCodeToken: TOKEN, eagerSession: true })
  }, 60_000)

  afterAll(async () => {
    await running?.close()
    gateway?.closeAllConnections()
    gateway?.close()
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  })

  const ask = (headers: Record<string, string>, target = '/api/opencode/models/office/chat/completions'): Promise<Response> =>
    fetch(`${running.url}${target}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ model: 'office', stream: true, messages: [{ role: 'user', content: 'ping' }] }) })

  it('reaches the gateway with the certificate and an issued token, neither of which OpenCode ever has', async () => {
    const answer = await ask({ authorization: `Bearer ${TOKEN}` })
    expect(answer.status).toBe(200)
    expect(await answer.text()).toContain('PONG-7431')
    const chat = asked.find((each) => each.url === '/v1/chat/completions')
    expect(chat?.authorization).toBe('Bearer issued')
    expect(JSON.parse(chat?.body ?? '')).toMatchObject({ messages: [{ role: 'user', content: 'ping' }] })
  }, 60_000)

  it('refuses anyone without the token, and any address but the chat', async () => {
    const chats = (): number => asked.filter((each) => !each.url.endsWith('/models') && each.url !== '/oauth/token').length
    const before = chats()
    expect((await ask({})).status).toBe(401)
    expect((await ask({ authorization: 'Bearer wrong-token-0123456789abc' })).status).toBe(401)
    expect((await ask({ authorization: `Bearer ${TOKEN}` }, '/api/opencode/models/office/admin')).status).toBe(404)
    expect((await ask({ authorization: `Bearer ${TOKEN}` }, '/api/opencode/models/other/chat/completions')).status).toBe(404)
    expect(chats()).toBe(before)
    expect(modelGatewayTarget('/api/opencode/models/office')).toBeUndefined()
  }, 60_000)

  it.skipIf(process.env['LC_OPENCODE_E2E'] !== '1')('answers the real OpenCode', async () => {
    const layer = await (await running.openCode())?.layer({ relayCommand: ['node'], instructionsPath: path.join(dir, 'i.md') })
    await fs.writeFile(path.join(dir, 'i.md'), 'Be brief.')
    const config = path.join(dir, 'opencode.json')
    await fs.writeFile(config, JSON.stringify(layer?.config))
    const own = path.join(dir, 'xdg')
    const env = {
      ...process.env,
      XDG_DATA_HOME: path.join(own, 'data'), XDG_CONFIG_HOME: path.join(own, 'config'), XDG_CACHE_HOME: path.join(own, 'cache'), XDG_STATE_HOME: path.join(own, 'state'),
      OPENCODE_CONFIG: config, LIGHTCODE_TOOLS_URL: running.url, LIGHTCODE_TOOLS_TOKEN: TOKEN, NO_PROXY: '127.0.0.1,localhost',
    }
    const output = await new Promise<string>((resolve) => {
      const child = spawn('opencode', ['run', '-m', 'firecode-office/office', 'ping'], { cwd: path.join(dir, 'work'), env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
      let text = ''
      child.stdout.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')))
      child.stderr.on('data', (chunk: Buffer) => (text += chunk.toString('utf8')))
      const timer = setTimeout(() => execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }), 100_000)
      child.on('close', () => {
        clearTimeout(timer)
        resolve(text)
      })
    })
    expect(output, output).toContain('PONG-7431')
  }, 130_000)
})
