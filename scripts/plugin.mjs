import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
function run(...args) {
  const result = spawnSync('codex', ['plugin', ...args], { cwd: root, stdio: 'inherit', shell: false })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
if (process.argv[2] === 'install') {
  if (!existsSync(root + 'plugins/codex-context/dist/context.cjs')) throw Error('Run npm run build first')
  run('marketplace', 'add', root)
  run('add', 'codex-context@codex-context-local')
} else if (process.argv[2] === 'remove') {
  run('remove', 'codex-context@codex-context-local')
  run('marketplace', 'remove', 'codex-context-local')
} else throw Error('Expected install or remove')
