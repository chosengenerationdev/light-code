import { spawn } from 'node:child_process'

import type { NegotiateRequest, RawResponse } from '../../tools/http.js'

/**
 * One HTTP request with Kerberos/NTLM ("Negotiate") as the signed-in Windows user, for `http_request`.
 *
 * Node has no Negotiate: it needs SSPI, which only the operating system has. The Rust helper does it
 * through WinHTTP, Windows' own HTTP stack (`fire-fs` op `negotiate`, apps/sun/native/src/negotiate.rs):
 * SPNEGO, the NTLM handshake on one connection, Kerberos tickets from the logon session, server trust from
 * the Windows certificate store, a client certificate only as a .pfx, and Windows' proxy settings unless
 * Settings -> Network names one. This is the one place outbound traffic leaves outside `HttpClient`
 * (invariant 2), recorded in CLAUDE.md.
 *
 * It went through Windows PowerShell's .NET HttpClient until the user asked for no PowerShell at all (that
 * shape raised security alerts on managed machines). Model-written text never reaches a command line
 * (§16): the request is JSON on stdin and the helper answers in JSON.
 */
export function negotiateRequest(helper: string, request: NegotiateRequest, signal?: AbortSignal): Promise<RawResponse> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const timer = setTimeout(() => child.kill(), (request.timeoutSec + 30) * 1000)
    signal?.addEventListener('abort', () => child.kill(), { once: true })
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (err += chunk))
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error(`Could not start the Rust helper for the negotiate request: ${error.message}`))
    })
    child.on('close', () => {
      clearTimeout(timer)
      let answer: { status?: number; headers?: Record<string, string>; body?: string; error?: string; ok?: boolean }
      try {
        answer = JSON.parse(out) as typeof answer
      } catch {
        reject(new Error(`The negotiate request gave no answer${err.trim().length > 0 ? `: ${err.trim().split(/\r?\n/)[0] ?? ''}` : '.'}`))
        return
      }
      if (answer.error !== undefined) {
        reject(new Error(`Could not reach ${new URL(request.url).host} with negotiate: ${answer.error}`))
        return
      }
      resolve({ status: answer.status ?? 0, headers: answer.headers ?? {}, body: Buffer.from(answer.body ?? '', 'base64') })
    })
    child.stdin.on('error', () => undefined)
    child.stdin.end(JSON.stringify({ op: 'negotiate', ...request }))
  })
}
