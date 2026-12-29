import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import fs from 'node:fs/promises'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { TLSSocket } from 'node:tls'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { FetchHttpClient } from '../../platform/http.js'
import type { SecretStore } from '../../platform/secrets.js'
import { listModels } from '../models.js'
import { testConnection } from '../testConnection.js'
import type { ProviderProfile } from '../types.js'
import { type AuthStrategyContext, createAuthStrategy, createCertLoader, mtlsIdentity } from './factory.js'

/**
 * Reported from real use: a provider with mutual TLS and a token "is not respecting the certificate config added under
 * network tab", and its gateway lists models at an address of its own. A real server that refuses a caller without a
 * client certificate stands in for that gateway: one path issues tokens, another lists the models.
 */
const secrets = (values: Record<string, string> = {}): SecretStore =>
  ({ get: async (key: string) => values[key], set: async () => undefined, delete: async () => undefined, clear: async () => undefined, backendName: () => 'fake' }) as SecretStore

function openssl(): boolean {
  try {
    execFileSync('openssl', ['version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

describe('whose certificate a mutual-TLS provider presents', () => {
  const auth = (certs: object = {}) => ({ type: 'apigeeMtls' as const, certs, apigee: {} })
  const globalTls = { certFile: 'C:/certs/me.crt', keyFile: 'C:/certs/me.key', passphraseRef: 'network' }

  it('is the one in Settings → Network when the provider names none', () => {
    const found = mtlsIdentity(auth(), { globalTls })
    expect(found?.from).toBe('network')
    expect(found?.files).toMatchObject(globalTls)
  })
  it("is the provider's own when it names one", () => {
    expect(mtlsIdentity(auth({ pfxFile: 'C:/own.pfx' }), { globalTls })?.from).toBe('profile')
    expect(mtlsIdentity(auth({ certDir: 'C:/own' }), { globalTls })?.from).toBe('profile')
  })
  it('falls back to the certificate directory, as before, and to nothing', () => {
    expect(mtlsIdentity(auth(), { defaultCertDir: 'C:/certs' })?.from).toBe('directory')
    expect(mtlsIdentity(auth(), { globalTls: { caFile: 'C:/ca.pem' } })).toBeUndefined()
  })
  it('says where to add one when there is none', async () => {
    await expect(createCertLoader(auth(), { secrets: secrets(), http: new FetchHttpClient(), baseUrl: 'https://gw.test' })()).rejects.toThrow(/Settings → Network/)
  })
})

describe.skipIf(!openssl())('against a gateway that requires a client certificate', () => {
  let dir: string
  let server: https.Server
  let base: string
  const seen: { url: string; mine: boolean; authorization: string | undefined }[] = []

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-network-cert-'))
    const make = (name: string): void => {
      execFileSync(
        'openssl',
        ['req', '-x509', '-newkey', 'rsa:2048', '-keyout', path.join(dir, `${name}.key`), '-out', path.join(dir, `${name}.crt`), '-days', '30', '-nodes', '-subj', `${process.platform === 'win32' ? '/' : ''}/CN=${name}`, '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'],
        { stdio: 'ignore' },
      )
    }
    make('gateway')
    make('office-user')
    const user = new X509Certificate(await fs.readFile(path.join(dir, 'office-user.crt'))).fingerprint256
    server = https.createServer(
      { key: await fs.readFile(path.join(dir, 'gateway.key')), cert: await fs.readFile(path.join(dir, 'gateway.crt')), ca: await fs.readFile(path.join(dir, 'office-user.crt')), requestCert: true, rejectUnauthorized: true },
      (req, res) => {
        seen.push({ url: req.url ?? '', mine: (req.socket as TLSSocket).getPeerCertificate().fingerprint256 === user, authorization: req.headers.authorization })
        res.setHeader('Content-Type', 'application/json')
        if (req.url === '/oauth/token') res.end(JSON.stringify({ access_token: 'issued', expires_in: 600 }))
        else if (req.url === '/catalogue/v2/deployments?kind=chat') res.end(JSON.stringify({ result: { items: [{ deployment: 'office-qwen' }, { deployment: 'office-glm' }] } }))
        else {
          res.statusCode = 404
          res.end('{}')
        }
      },
    )
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    base = `https://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  })
  afterAll(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
    await fs.rm(dir, { recursive: true, force: true })
  })

  const context = (globalTls: AuthStrategyContext['globalTls']): AuthStrategyContext => ({ secrets: secrets(), http: new FetchHttpClient(), baseUrl: `${base}/llm/v1`, ...(globalTls !== undefined ? { globalTls } : {}) })
  const profile = (endpoints?: ProviderProfile['endpoints']): ProviderProfile => ({ id: 'gw', label: 'Gateway', wireFormat: 'openai', baseUrl: `${base}/llm/v1`, model: 'office-qwen', auth: { type: 'apigeeMtls', certs: {}, apigee: { clientId: 'me' } }, ...(endpoints !== undefined ? { endpoints } : {}) })
  const network = () => ({ certFile: path.join(dir, 'office-user.crt'), keyFile: path.join(dir, 'office-user.key'), caFile: path.join(dir, 'gateway.crt') })

  it('uses only what Settings → Network holds: certificate and CA, for the token and for the model list', async () => {
    const http = new FetchHttpClient()
    const p = profile({ modelsUrl: `${base}/catalogue/v2/deployments?kind=chat`, modelsList: 'result.items', modelId: 'deployment' })
    const listed = await listModels(http, p, createAuthStrategy(p.auth, context(network())))
    expect(listed.warning).toBeUndefined()
    expect(listed.ids).toEqual(['office-glm', 'office-qwen'])
    expect(seen.map((request) => request.mine)).toEqual([true, true])
    expect(seen[1]?.authorization).toBe('Bearer issued')
  })

  it('skips verification for the token request too when Settings → Network says so', async () => {
    const { certFile, keyFile } = network()
    const noCa = { certFile, keyFile }
    const strategy = createAuthStrategy(profile().auth, context({ ...noCa, rejectUnauthorized: false }))
    await expect(strategy.resolveHeaders()).resolves.toEqual({ Authorization: 'Bearer issued' })
    await expect(createAuthStrategy(profile().auth, context(noCa)).resolveHeaders()).rejects.toThrow(/could not be verified/)
  })

  it('says in Test Connection where the certificate came from, and points at the address when the list is elsewhere', async () => {
    const p = profile()
    const result = await testConnection(p, context(network()), new FetchHttpClient())
    expect(result.steps.map((step) => step.status)).toEqual(['ok', 'ok', 'note'])
    expect(result.steps[0]?.detail).toContain('Settings → Network')
    expect(result.steps[2]?.detail).toContain('Addresses')
  })
})
