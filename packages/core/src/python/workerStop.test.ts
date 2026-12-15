import { promises as fs } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { Logger } from '../logging/logger.js'
import { PythonWorker } from './worker.js'

/** Reported: Stop took minutes, or never stopped, while a Python tool ran. The call ignored Stop entirely. */
describe('Stop during a Python tool call', () => {
  it('ends the call at once and the worker starts again for the next one', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lc-stop-'))
    // A stand-in interpreter that never answers a call: a tool stuck in a long computation.
    const script = path.join(dir, 'worker.js')
    await fs.writeFile(script, "process.stdin.on('data', () => undefined)\n")
    try {
      const worker = new PythonWorker({ pythonPath: process.execPath, workerScript: script, cwd: dir, env: { ...process.env }, logger: new Logger(), timeoutMs: 60_000 })
      const controller = new AbortController()
      const started = Date.now()
      const call = worker.call('slow', path.join(dir, 'slow.py'), {}, { signal: controller.signal }).then(
        () => 'answered',
        (error: Error) => error.message,
      )
      setTimeout(() => controller.abort(), 100)
      expect(await call).toContain('Stopped by the user')
      expect(Date.now() - started).toBeLessThan(10_000)
      // Already stopped: refused without starting anything.
      expect(await worker.call('slow', path.join(dir, 'slow.py'), {}, { signal: controller.signal }).catch((error: Error) => error.message)).toBe('Stopped.')
      await worker.dispose()
    } finally {
      await fs.rm(dir, { recursive: true, force: true })
    }
  })
})
