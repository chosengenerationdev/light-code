/** cross-spawn has no bundled types; it is `child_process.spawn` with Windows' `.cmd` launchers handled. */
declare module 'cross-spawn' {
  import type { spawn } from 'node:child_process'
  const crossSpawn: typeof spawn
  export default crossSpawn
}
