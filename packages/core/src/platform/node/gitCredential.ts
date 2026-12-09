import { spawn } from 'node:child_process'

/**
 * The sign-in git already has for a site: whatever `git push` uses (Git Credential Manager, the Windows credential
 * store, a credential file). Asked for so Bitbucket's REST calls can use the same access when no token works.
 *
 * `git credential fill` asks the configured helpers and prints what they hold. It never prompts here: no terminal
 * (`GIT_TERMINAL_PROMPT=0`), no Git Credential Manager window (`GCM_INTERACTIVE=never`, `credential.interactive=false`)
 * and no askpass program - a missing sign-in is an answer, not a dialog. Nothing is written back to git: this reads only.
 *
 * The value stays in this process. It is never put in a setting, a log or a message to the panel (invariant 7), and
 * is kept for five minutes so one look at the queue does not start git for every request.
 */
export interface GitCredential {
  username: string
  password: string
}

const CACHE_MS = 5 * 60 * 1000
const cache = new Map<string, { at: number; value: GitCredential }>()

/** Parses `git credential fill`'s output: key=value lines. */
export function parseCredential(output: string): GitCredential | undefined {
  const values = new Map<string, string>()
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf('=')
    if (at > 0) values.set(line.slice(0, at), line.slice(at + 1))
  }
  const username = values.get('username') ?? ''
  const password = values.get('password') ?? ''
  return password.length > 0 ? { username, password } : undefined
}

export async function gitCredentialFor(siteUrl: string, options: { git?: string; timeoutMs?: number } = {}): Promise<GitCredential | undefined> {
  let url: URL
  try {
    url = new URL(siteUrl)
  } catch {
    return undefined
  }
  const protocol = url.protocol.replace(/:$/, '')
  if (protocol !== 'https' && protocol !== 'http') return undefined
  const key = `${protocol}://${url.host}`
  const cached = cache.get(key)
  if (cached !== undefined && Date.now() - cached.at < CACHE_MS) return cached.value
  // Values come from the configured site address, never from a model; still sent on stdin, never on a command line.
  const request = `protocol=${protocol}\nhost=${url.host}\n\n`
  const output = await new Promise<string | undefined>((resolve) => {
    let child
    try {
      child = spawn(options.git ?? 'git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '', GCM_GUI_PROMPT: 'false' },
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
    } catch {
      resolve(undefined)
      return
    }
    let out = ''
    const timer = setTimeout(() => {
      child.kill()
      resolve(undefined)
    }, options.timeoutMs ?? 20_000)
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
    child.on('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? out : undefined)
    })
    // A git that exits before reading must not end this process with an unheard EPIPE.
    child.stdin.on('error', () => undefined)
    child.stdin.end(request)
  })
  const value = output !== undefined ? parseCredential(output) : undefined
  if (value !== undefined) cache.set(key, { at: Date.now(), value })
  return value
}

/** Forgets what was read, after the site refused it. */
export function forgetGitCredential(siteUrl: string): void {
  try {
    const url = new URL(siteUrl)
    cache.delete(`${url.protocol.replace(/:$/, '')}://${url.host}`)
  } catch {
    // nothing kept for an address that does not parse
  }
}
