import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, expect, it } from 'vitest'

import { startServer, type RunningServer } from './server.js'

/**
 * Reported: "when a new branch chat is created, looks like we are not copying the vs code settings from master
 * folder to branch folder, so i always had to copy the settings manually". A git worktree holds only what git
 * tracks, and .vscode is usually not committed. A session opened on a branch folder with no .vscode now copies
 * the main checkout's - on a running host, on a real worktree.
 */

let running: RunningServer | undefined
const folders: string[] = []
afterEach(async () => {
  await running?.close()
  running = undefined
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true }).catch(() => undefined)
})

const git = (cwd: string, ...args: string[]): void => {
  execFileSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=T', ...args], { cwd, stdio: 'ignore' })
}

async function repoWithBranchFolder(): Promise<{ root: string; main: string; branch: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-branch-vscode-'))
  folders.push(root)
  const main = path.join(root, 'shop')
  await fs.mkdir(main)
  git(main, 'init', '-b', 'main')
  await fs.writeFile(path.join(main, 'app.py'), 'print(1)\n')
  git(main, 'add', '.')
  git(main, 'commit', '-m', 'first')
  // Not committed: VS Code's settings and launch configurations, as is usual.
  await fs.mkdir(path.join(main, '.vscode'))
  await fs.writeFile(path.join(main, '.vscode', 'settings.json'), '{ "python.testing.pytestEnabled": true }\n')
  await fs.writeFile(path.join(main, '.vscode', 'launch.json'), '{ "version": "0.2.0", "configurations": [] }\n')
  const branch = path.join(root, 'shop.worktrees', 'feature-x')
  git(main, 'worktree', 'add', '-b', 'feature/x', branch)
  return { root, main, branch }
}

async function openSession(workspaceRoot: string, dataDir: string, config: object): Promise<void> {
  const configFile = path.join(dataDir, 'config.json')
  await fs.writeFile(configFile, JSON.stringify(config))
  running = await startServer({ workspaceRoot, dataDir, configFile, clientAssets: {}, ripgrepPath: () => undefined, noToken: true, logSink: () => undefined })
  const url = running.url
  await fetch(`${url}/api/poll`, { headers: { Origin: url } })
}

const exists = (file: string): Promise<boolean> => fs.stat(file).then(() => true, () => false)
async function waitFor(file: string): Promise<boolean> {
  for (let i = 0; i < 100; i += 1) {
    if (await exists(file)) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return false
}

it("copies the main checkout's .vscode into a branch folder that has none", async () => {
  const { root, branch } = await repoWithBranchFolder()
  expect(await exists(path.join(branch, '.vscode'))).toBe(false)
  await fs.mkdir(path.join(root, 'data'), { recursive: true })
  await openSession(branch, path.join(root, 'data'), {})
  expect(await waitFor(path.join(branch, '.vscode', 'launch.json'))).toBe(true)
  // The files are copied one after another; under load the second may land a moment after the first.
  expect(await waitFor(path.join(branch, '.vscode', 'settings.json'))).toBe(true)
  expect(await fs.readFile(path.join(branch, '.vscode', 'settings.json'), 'utf8')).toContain('pytestEnabled')
}, 30_000)

it("leaves a branch folder's own .vscode alone, and copies nothing when switched off", async () => {
  const { root, branch } = await repoWithBranchFolder()
  const data = path.join(root, 'data')
  await fs.mkdir(data, { recursive: true })
  await fs.mkdir(path.join(branch, '.vscode'))
  await fs.writeFile(path.join(branch, '.vscode', 'settings.json'), '{ "mine": true }\n')
  await openSession(branch, data, {})
  await new Promise((resolve) => setTimeout(resolve, 1500))
  expect(await fs.readFile(path.join(branch, '.vscode', 'settings.json'), 'utf8')).toContain('mine')
  expect(await exists(path.join(branch, '.vscode', 'launch.json'))).toBe(false)
  await running?.close()
  running = undefined

  await fs.rm(path.join(branch, '.vscode'), { recursive: true })
  await openSession(branch, data, { branches: { copyVscode: false } })
  await new Promise((resolve) => setTimeout(resolve, 1500))
  expect(await exists(path.join(branch, '.vscode'))).toBe(false)
}, 30_000)
