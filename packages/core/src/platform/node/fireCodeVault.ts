import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { SecretStore } from '../secrets.js'
import type { CredentialSummary } from '../../secrets/credentials.js'
import { runFastFs } from '../../tools/fastFs.js'

/**
 * Fire Code's saved credentials, for Light Code where Fire Code is installed for this Windows user.
 *
 * Asked for: "enhance light code so it can read fire code saved credentials if needed". Fire Code keeps them in its
 * vault (`apps/sun/native/src/vault.rs`): names in `credentials.json`, values sealed in `secrets.json` under a key
 * Windows protects for this user (DPAPI). The names are read here; a value is read only when something asks for one,
 * by the Rust helper's `vault` operation, which returns just the `credential:<id>#<field>` values asked for and never
 * the key (`vault_read.rs`). Nothing is copied into Light Code's own secret storage, so a credential changed in Fire
 * Code is the one used next.
 *
 * Who may ask is unchanged: a Python tool reads one it declares in `__credentials__` (python/toolCredentials.ts), and
 * a setting may point at one with a secret reference `credential:<id>#<field>`.
 */
export interface FireCodeVault {
  folder: string
  /** Names and kinds, never values. */
  list(): Promise<CredentialSummary[]>
  /** The value of one `credential:<id>#<field>`, or undefined. */
  read(key: string): Promise<string | undefined>
}

/** Fire Code's data folder when its vault exists here (FIRE_CODE_HOME, else %LOCALAPPDATA%\fire-code). */
export function fireCodeDataFolder(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string | undefined {
  if (platform !== 'win32') return undefined
  const candidates = [env['FIRE_CODE_HOME'], env['LOCALAPPDATA'] !== undefined ? path.join(env['LOCALAPPDATA'], 'fire-code') : undefined]
  return candidates.find((dir): dir is string => dir !== undefined && existsSync(path.join(dir, 'vault.key')))
}

export const CREDENTIAL_KEY = /^credential:[A-Za-z0-9_.-]{1,200}#[A-Za-z0-9_.-]{1,200}$/

export function readFireCodeCredentialList(folder: string): CredentialSummary[] {
  try {
    const parsed = JSON.parse(readFileSync(path.join(folder, 'credentials.json'), 'utf8').replace(/^\uFEFF/, '')) as { credentials?: unknown }
    const list = Array.isArray(parsed.credentials) ? parsed.credentials : []
    return list.flatMap((entry): CredentialSummary[] => {
      const c = entry as Partial<CredentialSummary>
      if (typeof c.id !== 'string' || typeof c.label !== 'string') return []
      return [{ id: c.id, label: c.label, kind: c.kind === 'login' ? 'login' : 'secret', ...(typeof c.note === 'string' ? { note: c.note } : {}) }]
    })
  } catch {
    return []
  }
}

/** The vault through `helper` (a fire-fs that has the `vault` operation), or undefined when Fire Code has none here. */
export function openFireCodeVault(helper: string | undefined, env: NodeJS.ProcessEnv = process.env): FireCodeVault | undefined {
  const folder = fireCodeDataFolder(env)
  if (folder === undefined || helper === undefined) return undefined
  return {
    folder,
    list: () => Promise.resolve(readFireCodeCredentialList(folder)),
    read: async (key) => {
      if (!CREDENTIAL_KEY.test(key)) return undefined
      const answer = await runFastFs(helper, { op: 'vault', folder, keys: [key] })
      if (answer.ok !== true) throw new Error(typeof answer.error === 'string' ? answer.error : "Fire Code's credentials could not be read.")
      const values = answer['values'] as Record<string, unknown> | undefined
      const value = values?.[key]
      return typeof value === 'string' ? value : undefined
    },
  }
}

/**
 * A secret store that also answers `credential:<id>#<field>` from Fire Code's vault, when the store itself has no
 * such key. Writes and deletes go to the store alone: Fire Code's credentials are changed in Fire Code.
 */
export function withFireCodeCredentials(inner: SecretStore, vault: FireCodeVault): SecretStore {
  return {
    get: async (key: string): Promise<string | undefined> => {
      const own = await inner.get(key)
      if (own !== undefined || !CREDENTIAL_KEY.test(key)) return own
      try {
        return await vault.read(key)
      } catch {
        return undefined
      }
    },
    set: (key, value) => inner.set(key, value),
    delete: (key) => inner.delete(key),
    clear: () => inner.clear(),
    backendName: () => inner.backendName(),
  }
}
