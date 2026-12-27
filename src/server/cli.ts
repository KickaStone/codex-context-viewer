import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync, lstatSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { shortHash } from '../core/content'
import { costOf, mergeDays, scaleParts, sum } from '../core/metrics'
import { standard } from '../core/prices'
import { createService, type Connection } from './http'
import { validId, discover } from './files'
import { readSession } from './read'
import { Store } from './store'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    home: { type: 'string' },
    session: { type: 'string', short: 's' },
    port: { type: 'string' },
    idle: { type: 'string' },
    demo: { type: 'boolean' },
    overview: { type: 'boolean' },
    fleet: { type: 'boolean' },
    panel: { type: 'boolean' },
    'no-open': { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
    version: { type: 'boolean', short: 'v' },
    limit: { type: 'string' },
  },
})
const command = positionals[0] || 'open'
const demo = !!values.demo
const home = resolve(values.home || process.env.CODEX_HOME || join(homedir(), '.codex'))
const runtime = resolve(process.env.CODEX_CONTEXT_RUNTIME || join(homedir(), '.cache', 'codex-context-viewer'))
// The marketplace installs a copy. It and the checkout should open and stop
// the same viewer for this Codex home and protocol version.
const descriptor = join(runtime, shortHash(home + '|' + demo + '|v1') + '.json')
const port = Number(values.port ?? (demo ? 43128 : 43127))
// Keep real session links available when the user returns to a hidden tab.
const idle = Number(values.idle ?? (demo && command !== 'serve' ? 30 : 0))
const current = demo ? 'example-0' : (!values.home && process.env.CODEX_THREAD_ID) || ''
const target = values.session === 'current' ? current : values.session || current
const local = (s: Connection) => 'http://127.0.0.1:' + s.port
function location(s: Connection) {
  const query = new URLSearchParams({ key: s.key })
  if (!values.overview && target) query.set('session', target)
  if (!demo) query.set('from', current)
  if (!values.overview && target) {
    if (values.fleet) query.set('tab', 'fleet')
    else if (values.panel) query.set('tab', 'panel')
  }
  return local(s) + '/#' + query
}
function launch(url: string) {
  const [cmd, ...args] =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
        : ['xdg-open', url]
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true })
  child.once('error', () => console.error('请手动打开本地链接 / Open the local link manually.'))
  child.unref()
}
function report(connection: Connection, open: boolean) {
  const url = location(connection)
  if (values.json) console.log(JSON.stringify({ url, pid: connection.pid }))
  else console.log('Codex Context  ·  ' + url)
  if (open && !values['no-open']) launch(url)
}
async function check() {
  try {
    const data: Connection = JSON.parse(readFileSync(descriptor, 'utf8'))
    if (!Number.isInteger(data.port) || data.port < 1 || data.port > 65535 || !/^[\w-]{43}$/.test(data.key)) return
    const res = await fetch(local(data) + '/api/ping', {
      headers: { authorization: 'Bearer ' + data.key },
      signal: AbortSignal.timeout(1200),
      redirect: 'error',
    })
    if (res.ok && (await res.json()).ok) return data
  } catch {
    /* no live viewer */
  }
}
function persist(connection: Connection) {
  mkdirSync(runtime, { recursive: true, mode: 0o700 })
  const info = lstatSync(runtime)
  if (!info.isDirectory() || (process.getuid && (info.uid !== process.getuid() || info.mode & 0o022)))
    throw Error('Unsafe viewer runtime directory')
  const tmp = descriptor + '.' + process.pid
  writeFileSync(tmp, JSON.stringify(connection), { mode: 0o600, flag: 'wx' })
  renameSync(tmp, descriptor)
}
async function serve() {
  const viewer = createService(__dirname, home, demo, idle)
  const c = await viewer.listen(port, values.port === undefined)
  process.once('SIGINT', viewer.close)
  process.once('SIGTERM', viewer.close)
  try {
    persist(c)
    viewer.server.once('close', () => {
      try {
        if (JSON.parse(readFileSync(descriptor, 'utf8')).key === c.key) unlinkSync(descriptor)
      } catch {
        /* already stopped */
      }
    })
  } catch (err) {
    if (command === 'background') {
      viewer.close()
      throw err
    }
    console.error('无法保存启动信息，使用 Ctrl+C 停止。')
  }
  if (process.send) {
    process.send(c)
    process.disconnect()
  } else report(c, true)
}
function detached() {
  const args = [__filename, 'background', '--home', home, '--idle', String(idle)]
  if (values.port !== undefined) args.push('--port', String(port))
  if (demo) args.push('--demo')
  return new Promise<Connection>((ok, fail) => {
    const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] })
    child.once('error', fail)
    child.once('exit', () => fail(Error('无法启动查看器。请用 serve --no-open 查看诊断。')))
    child.once('message', (msg) => {
      child.unref()
      ok(msg as Connection)
    })
  })
}
async function summary() {
  const store = new Store(home, demo)
  let session
  if (!target) throw Error('无法识别当前会话。请传入 --session ID 或 --session latest。')
  if (target !== 'latest') {
    if (demo) session = (await store.read(target)).session
    else {
      const { sources } = await discover(home)
      const src = sources.get(target)
      if (src) session = (await readSession(src, sources, false)).session
    }
  } else {
    const { sessions } = await store.complete()
    const id = sessions.find((m) => !m.archived && !m.parent)?.id
    if (id) session = (await store.read(id)).session
  }
  if (!session) throw Error('未找到当前会话。可用 list 查看会话或传入 --session ID。')
  const { meta, steps, commands, files } = session
  const stats = mergeDays(meta.days)
  const data = {
    id: meta.id,
    model: meta.model,
    turns: meta.turns,
    steps: meta.steps,
    usage: meta.usage,
    window: meta.window,
    estimatedContext: meta.current,
    lastMeasured: meta.measured,
    estimatedParts: scaleParts(meta.parts, meta.current),
    visibleParts: meta.parts,
    estimatedUsd: costOf(stats, standard),
    compactions: meta.compactions,
    tools: stats.tools.reduce((a, t) => a + t.count, 0),
    commands: commands.length,
    files: new Set(files.map((f) => f.path)).size,
    activeMs: sum(meta.timing),
    warnings: meta.warnings,
    recent: steps.slice(-6).map((s) => ({
      step: s.n,
      input: s.usage.input,
      output: s.usage.output,
      cached: s.usage.cached,
      delta: s.delta,
    })),
  }
  if (values.json) console.log(JSON.stringify(data))
  else
    console.log(
      [
        'Codex Context · ' + meta.model + ' · ' + meta.id,
        '当前窗口 ≈ ' +
          meta.current.toLocaleString() +
          ' / ' +
          (meta.window?.toLocaleString() ?? '—') +
          '   累计 Token ' +
          (meta.usage.total || '—'),
        meta.turns +
          ' 轮 · ' +
          meta.steps +
          ' 步 · ' +
          data.tools +
          ' 次工具调用 · ' +
          meta.compactions +
          ' 次压缩',
        '当前占用分摊  ' +
          Object.entries(data.estimatedParts)
            .map(([k, v]) => k + ' ' + v)
            .join('  '),
        '近期步骤  ' + data.recent.map((s) => '#' + s.step + ' ' + (s.delta > 0 ? '+' : '') + s.delta).join('  '),
      ].join('\n'),
    )
}
async function main() {
  if (values.help || command === 'help') {
    console.log(`Codex Context Viewer
  context.cjs open     打开或复用本机查看器，默认空闲 30 分钟退出
  context.cjs serve    前台运行，Ctrl+C 退出
  context.cjs summary  在终端查看当前会话摘要
  context.cjs list     列出最近会话
  context.cjs status   显示本机链接
  context.cjs stop     关闭本实例
  --home DIR   --session ID|current|latest  --overview  --fleet  --panel  --demo
  --no-open    --port N (0 = random)  --idle MINUTES (0 = off)  --json  --limit N`)
    return
  }
  if (values.version) {
    console.log('1.0.1')
    return
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535 || !Number.isFinite(idle) || idle < 0)
    throw Error('Invalid port or idle timeout')
  if (target && !validId(target)) throw Error('Invalid session ID')
  if (command === 'summary') return summary()
  if (command === 'list') {
    const store = new Store(home, demo)
    const { sessions } = await store.complete()
    const items = sessions.slice(0, Math.max(1, Number(values.limit) || 20)).map((m) => ({
      id: m.id,
      title: m.title,
      updated: new Date(m.updated).toISOString(),
      model: m.model,
      tokens: m.usage.total,
      archived: m.archived,
    }))
    console.log(
      values.json
        ? JSON.stringify(items)
        : items.map((it) => [it.id, it.updated, it.tokens, it.title].join('\t')).join('\n'),
    )
    return
  }
  if (command === 'background') return serve()
  const running = await check()
  if (command === 'serve') {
    if (!running) return serve()
    if (!values.json) console.log('正在复用已运行的查看器，可用 stop 关闭。')
    return report(running, true)
  }
  if (command === 'open') {
    const connection = running ?? (await detached())
    report(connection, true)
  } else if (command === 'status' || command === 'stop') {
    if (!running) {
      console.log(values.json ? 'null' : '没有运行中的查看器。')
      return
    }
    if (command === 'status') report(running, false)
    else {
      const res = await fetch(local(running) + '/api/stop', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + running.key },
        redirect: 'error',
      })
      if (!res.ok) throw Error('Failed to stop service')
      console.log('已关闭 Codex Context。')
    }
  } else throw Error('Unknown command. Try --help')
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
