import { mkdtempSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { CredentialPointerStore } from '../../secrets/credentials.js'
import type { SecretStore } from '../secrets.js'
import { fireCodeDataFolder, readFireCodeCredentialList, withFireCodeCredentials, type FireCodeVault } from './fireCodeVault.js'

function memory(values: Record<string, string> = {}): SecretStore {
  const map = new Map(Object.entries(values))
  return {
    get: (k) => Promise.resolve(map.get(k)),
    set: (k, v) => Promise.resolve(void map.set(k, v)),
    delete: (k) => Promise.resolve(void map.delete(k)),
    clear: () => Promise.resolve(map.clear()),
    backendName: () => 'memory',
  }
}

const vault = (values: Record<string, string>, asked: string[] = []): FireCodeVault => ({
  folder: 'x',
  list: () => Promise.resolve([{ id: 'abc', label: 'Build server', kind: 'login' }]),
  read: (key) => {
    asked.push(key)
    return Promise.resolve(values[key])
  },
})

describe("Fire Code's saved credentials in Light Code", () => {
  test('a setting pointing at a Fire Code credential reads it from the vault', async () => {
    const store = new CredentialPointerStore(
      withFireCodeCredentials(memory({ 'profile:gw:apiKey': 'credential:abc#password' }), vault({ 'credential:abc#password': 's3cret' })),
    )
    expect(await store.get('profile:gw:apiKey')).toBe('s3cret')
  })

  test('only credential keys are asked of the vault, and a value Light Code holds itself wins', async () => {
    const asked: string[] = []
    const store = withFireCodeCredentials(memory({ 'credential:abc#password': 'mine', other: 'v' }), vault({}, asked))
    expect(await store.get('credential:abc#password')).toBe('mine')
    expect(await store.get('other')).toBe('v')
    expect(await store.get('profile:none')).toBeUndefined()
    expect(asked).toEqual([])
  })

  test('a vault that cannot be read is no value, never an error in the middle of a request', async () => {
    const broken: FireCodeVault = { folder: 'x', list: () => Promise.resolve([]), read: () => Promise.reject(new Error('DPAPI refused')) }
    expect(await withFireCodeCredentials(memory(), broken).get('credential:abc#password')).toBeUndefined()
  })

  test("names come from credentials.json, and the folder only counts where Fire Code's vault key is", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'fc-vault-'))
    expect(fireCodeDataFolder({ FIRE_CODE_HOME: dir }, 'win32')).toBeUndefined()
    writeFileSync(path.join(dir, 'vault.key'), 'x')
    writeFileSync(path.join(dir, 'credentials.json'), '﻿' + JSON.stringify({ credentials: [{ id: 'a1', label: 'Jira', kind: 'secret' }, { label: 'no id' }] }))
    expect(fireCodeDataFolder({ FIRE_CODE_HOME: dir }, 'win32')).toBe(dir)
    expect(fireCodeDataFolder({ FIRE_CODE_HOME: dir }, 'linux')).toBeUndefined()
    expect(readFireCodeCredentialList(dir)).toEqual([{ id: 'a1', label: 'Jira', kind: 'secret' }])
  })
})
