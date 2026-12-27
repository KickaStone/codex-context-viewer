// Optional real CLI integration. Never installs into the user's Codex home.
import { execFileSync, spawn } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const temp = await mkdtemp(join(tmpdir(), 'codex-context-check-'))
const home = join(temp, 'home')
await mkdir(home)
const env = { ...process.env, CODEX_HOME: home, CODEX_CONTEXT_RUNTIME: join(temp, 'runtime') }
delete env.CODEX_THREAD_ID
const options = { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20000 }
const run = (bin, ...args) => execFileSync(bin, args, options).trim()
const node = (...args) => run(process.execPath, ...args)
const marketplace = 'codex-context-local'
const manifest = JSON.parse(await readFile(join(root, 'plugins/codex-context/plugin.json'), 'utf8'))
const installed = join(home, 'plugins/cache', marketplace, manifest.name, manifest.version)
const cli = join(installed, 'dist/context.cjs')
async function scanSkills() {
  const client = spawn('codex', ['app-server', '--listen', 'stdio://'], {
    ...options,
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  const send = (id, method, params) =>
    client.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  const exit = new Promise((ok) => client.once('exit', ok))
  try {
    send(1, 'initialize', {
      clientInfo: { name: 'codex_context_test', version: manifest.version },
      capabilities: { experimentalApi: true },
    })
    for await (const line of createInterface({ input: client.stdout })) {
      const result = JSON.parse(line)
      assert.equal(result.error, undefined)
      if (result.id === 1) {
        send(undefined, 'initialized', {})
        send(2, 'skills/list', { cwds: [root], forceReload: true })
      } else if (result.id === 2) {
        const items = result.result.data
        const matches = (x) => x.path?.includes(marketplace)
        assert.equal(items.flatMap((x) => x.errors || []).filter(matches).length, 0)
        return items.flatMap((x) => x.skills || []).filter(matches)
      }
    }
    throw Error('Codex app server did not return the skill list')
  } finally {
    client.stdin.end()
    client.kill()
    await exit
  }
}
try {
  node('scripts/plugin.mjs', 'install')
  node('scripts/plugin.mjs', 'install')
  const result = JSON.parse(run('codex', 'plugin', 'list', '--marketplace', marketplace, '--json'))
  assert.ok(result.installed.some((p) => p.name === manifest.name && p.enabled && p.version === manifest.version))
  for (const file of [
    'dist/context.cjs',
    'dist/worker.cjs',
    'dist/app.js',
    'dist/app.css',
    'skills/context/SKILL.md',
  ]) {
    assert.deepEqual(
      await readFile(join(installed, file)),
      await readFile(join(root, 'plugins/codex-context', file)),
    )
  }
  const registered = await scanSkills()
  assert.equal(registered.length, 1)
  assert.equal(registered[0].name, manifest.name + ':context')
  assert.equal(registered[0].enabled, true)
  console.log('✓ Codex detected $' + registered[0].name + ' in an isolated home')
  const info = JSON.parse(node(cli, 'summary', '--demo', '--json'))
  assert.equal(info.steps, 56)
  const { url, pid } = JSON.parse(node(cli, 'open', '--demo', '--panel', '--port', '0', '--no-open', '--json'))
  const location = new URL(url)
  assert.equal(location.hostname, '127.0.0.1')
  assert.equal(new URLSearchParams(location.hash.slice(1)).get('tab'), 'panel')
  assert.equal((await fetch(location.origin)).status, 200)
  assert.equal(JSON.parse(node('plugins/codex-context/dist/context.cjs', 'status', '--demo', '--json')).pid, pid)
  node(cli, 'stop', '--demo')
  console.log('✓ Installed bundle opened, reused and stopped the demo')
  node('scripts/plugin.mjs', 'remove')
  assert.equal((await scanSkills()).length, 0)
  console.log('✓ Uninstalled plugin and marketplace')
} finally {
  try {
    node('plugins/codex-context/dist/context.cjs', 'stop', '--demo')
  } catch {}
  await rm(temp, { recursive: true, force: true, maxRetries: 3 })
}
