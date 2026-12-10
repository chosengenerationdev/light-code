import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import * as os from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

/*
 * Fire Open Code starts a user's MCP server that names a working folder through `--mcp-run <folder> -- program`.
 * The first version read the program from the arguments before `--`, which never hold it, so every such server
 * failed to start under OpenCode while Fire Code's own MCP tab showed it connected. Runs the built bundle.
 */
const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'cli.cjs')

test.skipIf(!fs.existsSync(cli))('--mcp-run starts the program in the folder and passes its exit code back', () => {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-run-')))
  const result = spawnSync(
    process.execPath,
    [cli, '--mcp-run', folder, '--', process.execPath, '-e', 'console.log(process.cwd()); process.exit(3)'],
    { encoding: 'utf8' },
  )
  expect(result.status).toBe(3)
  expect(result.stdout.trim().toLowerCase()).toBe(folder.toLowerCase())
})
