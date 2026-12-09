import { describe, expect, it } from 'vitest'
import { gitCredentialFor, parseCredential } from './gitCredential.js'

/** Bitbucket through git's own sign-in: what `git credential fill` prints, read - nothing written back to git. */
describe("git's saved sign-in", () => {
  it('reads the user name and password git credential fill prints', () => {
    expect(parseCredential('protocol=https\nhost=git.example.com\nusername=a.person\npassword=s3cr=t\n')).toEqual({ username: 'a.person', password: 's3cr=t' })
    expect(parseCredential('protocol=https\r\nhost=git.example.com\r\nusername=a.person\r\npassword=x\r\n')).toEqual({ username: 'a.person', password: 'x' })
    // Nothing saved: no password, no sign-in.
    expect(parseCredential('protocol=https\nhost=git.example.com\n')).toBeUndefined()
  })

  it('answers nothing, rather than failing or prompting, when git is not there or the address is not a web one', async () => {
    expect(await gitCredentialFor('https://git.example.com', { git: 'no-such-git-program-here', timeoutMs: 5000 })).toBeUndefined()
    expect(await gitCredentialFor('ssh://git@git.example.com')).toBeUndefined()
    expect(await gitCredentialFor('not a url')).toBeUndefined()
  })
})
