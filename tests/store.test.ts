import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, appendFile, rm, symlink, rename, readFile } from 'node:fs/promises'
import { gzipSync, zstdCompressSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { discover } from '../src/server/files'
import { Store } from '../src/server/store'
import { readSession } from '../src/server/read'
import { patchOps, changesOf, commandFiles, makeCommand, simpleToolFiles } from '../src/core/activity'
import { programsOfCommand } from '../src/upstream/programs'
import { squarify } from '../src/upstream/treemap'
import { textDiff } from '../src/upstream/promptDiff'

async function temp(t: TestContext) {
  const home = await mkdtemp(path.join(tmpdir(), 'viewer-test-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  await mkdir(path.join(home, 'sessions', '2026', '12', '28'), { recursive: true })
  await mkdir(path.join(home, 'archived_sessions'))
  return home
}
const row = (type: string, payload: object) => ({ timestamp: '2026-12-27T05:00:00.123Z', type, payload })
const msg = (role: string, text: string) =>
  row('response_item', { type: 'message', role, content: [{ type: 'input_text', text }] })
const ev = (type: string) => row('event_msg', { type })
const meta = (id: string, extra: object = {}) => row('session_meta', { id, cwd: '/project/app', ...extra })
const rec = (id: string, r: string, total = 50) =>
  row('token_usage_record', {
    thread_id: id,
    response_id: r,
    model: 'gpt-5.4',
    usage: { input_tokens: 40, output_tokens: 10, total_tokens: 50 },
    thread_token_usage: { total_tokens: total },
  })
const rows = (id: string) => [
  meta(id),
  ev('task_started'),
  msg('user', 'human question'),
  msg('assistant', 'agent reply'),
  rec(id, 'one'),
  ev('task_complete'),
]
const log = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n'
const query = (params: Record<string, string> = {}) => new URLSearchParams(params)
test('missing Codex home gives an empty catalogue without creating session directories', async (t) => {
  const home = await temp(t)
  const store = new Store(path.join(home, 'unused'))
  const data = await store.complete()
  assert.equal(data.total, 0)
  assert.equal(data.errors, 0)
  await assert.rejects(() => store.read('unknown'), { status: 404 })
})
test('discover JSONL, gzip and zstd archives, skip symlinks and keep latest index title', async (t) => {
  const home = await temp(t)
  const dir = path.join(home, 'sessions/2026/12/28')
  await writeFile(path.join(dir, 'thread.jsonl'), log(rows('first')))
  await writeFile(path.join(dir, 'thread.jsonl.gz'), gzipSync(log(rows('second'))))
  await writeFile(path.join(home, 'archived_sessions/other.jsonl.zst'), zstdCompressSync(log(rows('archive'))))
  await writeFile(
    path.join(home, 'session_index.jsonl'),
    log([
      { id: 'first', thread_name: 'old' },
      { id: 'first', thread_name: 'renamed' },
    ]) + '{',
  )
  await writeFile(path.join(home, 'hidden.jsonl'), log(rows('hidden')))
  await symlink(path.join(home, 'hidden.jsonl'), path.join(dir, 'bad.jsonl'))
  const store = new Store(home)
  const data = await store.complete()
  assert.equal(data.total, 3)
  assert.equal(data.errors, 0)
  assert.equal(data.pending, 0)
  assert.equal(data.sessions.find((s) => s.id === 'first')?.title, 'renamed')
  assert.equal(data.sessions.find((s) => s.archived)?.id, 'archive')
  assert.deepEqual(new Set(data.sessions.map((s) => s.format)), new Set(['jsonl', 'zstd', 'gzip']))
  assert.ok(data.sessions.every((s) => s.usage.total === 50))
  assert.ok(!JSON.stringify(data).includes('agent reply'))
  await assert.rejects(() => store.read('hidden'), { status: 404 })
})
test('refresh handles partial tails, truncation, archive moves and deletion', async (t) => {
  const home = await temp(t)
  const file = path.join(home, 'sessions/live.jsonl')
  const header = log(rows('live').slice(0, 3))
  const tail = log(rows('live').slice(3))
  await writeFile(file, header + tail.slice(0, 12))
  const store = new Store(home)
  let result = await store.complete()
  assert.ok(result.sessions[0].warnings.includes('malformed'))
  const revision = result.revision
  await appendFile(file, tail.slice(12))
  await store.refresh(true)
  result = await store.complete()
  assert.ok(result.revision > revision)
  assert.equal(result.sessions[0].usage.total, 50)
  assert.equal(result.sessions[0].warnings.includes('malformed'), false)
  assert.equal(await readFile(file, 'utf8'), header + tail)
  await writeFile(file, header)
  await store.refresh(true)
  assert.equal((await store.read('live')).session.meta.usage.total, 0)
  const archived = path.join(home, 'archived_sessions/live.jsonl')
  await rename(file, archived)
  await store.refresh(true)
  assert.equal((await store.complete()).sessions[0].archived, true)
  await rm(archived)
  await store.refresh(true)
  assert.equal((await store.complete()).total, 0)
  await assert.rejects(() => store.read('live'), { status: 404 })
})
test('same-thread pages and forks use parent boundaries, charges belong to owner', async (t) => {
  const home = await temp(t)
  const id = '00333333-1234-ffff-0000-112233445566'
  const pageId = '70000000-1234-ffff-0000-112233445566'
  const parent = path.join(home, 'sessions/rollout-2026-01-01T10-10-10-' + id + '.jsonl.zst')
  const next = path.join(home, 'sessions/rollout-2026-01-01T11-10-10-' + id + '_' + pageId + '.jsonl')
  await writeFile(parent, zstdCompressSync(log([...rows(id), msg('user', 'outside prefix')])))
  await writeFile(
    next,
    log([
      meta(id, { history_base: { thread_id: id, end_ordinal_exclusive: 6 } }),
      ev('task_started'),
      msg('user', 'second question'),
      msg('assistant', 'second answer'),
      rec(id, 'two', 100),
      ev('task_complete'),
    ]),
  )
  await writeFile(
    path.join(home, 'sessions/fork.jsonl'),
    log([meta('fork', { history_base: { thread_id: id, end_ordinal_exclusive: 6 } }), ...rows('fork').slice(1)]),
  )
  const { sources } = await discover(home)
  assert.equal(sources.size, 2)
  const a = (await readSession(sources.get(id)!, sources)).session
  assert.equal(a.meta.usage.total, 100)
  assert.equal(a.meta.turns, 2)
  assert.equal(
    a.items.some((i) => i.preview === 'outside prefix'),
    false,
  )
  const b = (await readSession(sources.get('fork')!, sources)).session
  assert.equal(b.meta.usage.total, 50)
  assert.ok(b.items.some((i) => i.inherited))
  assert.equal(b.meta.userCount, 1)
  assert.equal(b.meta.fork, id)
})
test('subagent prefix is visible without replaying parent usage, fleet expands from a child', async (t) => {
  const home = await temp(t)
  await writeFile(path.join(home, 'sessions/main.jsonl'), log(rows('main')))
  const child = [
    meta('child', {
      source: { subagent: { thread_spawn: { parent_thread_id: 'main', agent_nickname: 'alpha' } } },
      subagent_history_start_ordinal: 7,
    }),
    ...rows('main'),
    ...rows('child').slice(1),
  ]
  await writeFile(path.join(home, 'sessions/child.jsonl'), log(child))
  const store = new Store(home)
  await store.complete()
  const s = (await store.read('child')).session
  assert.equal(s.meta.usage.total, 50)
  assert.equal(s.meta.agent, 'alpha')
  assert.equal(s.meta.parent, 'main')
  assert.ok(s.items.some((it) => it.inherited))
  assert.equal((await store.fleet('child')).members.length, 2)
})
test('bodies and full-text search are lazy and keyed by known IDs only', async (t) => {
  const home = await temp(t)
  const data = rows('test')
  data[3] = msg('assistant', 'x'.repeat(5000) + 'needle')
  await writeFile(path.join(home, 'sessions/test.jsonl'), log(data))
  const store = new Store(home)
  const { session } = await store.read('test')
  assert.ok(!JSON.stringify(session).includes('needle'))
  assert.deepEqual(await store.request('/api/sessions/test/search', query({ q: 'NEEDLE' })), [2])
  const it = session.items[1]
  assert.deepEqual(await store.request('/api/sessions/test/body', query({ id: '2', fp: it.fingerprint })), {
    text: 'x'.repeat(5000) + 'needle',
    attachments: undefined,
  })
  await assert.rejects(() => store.request('/api/sessions/test/body', query({ id: '2', fp: 'stale' })), {
    status: 409,
  })
  await assert.rejects(() => store.request('/api/sessions/test/body', query({ id: '../../some-file' })), {
    status: 404,
  })
  await assert.rejects(() => store.request('/api/sessions/../body', query()), { status: 404 })
})
test('invalid compressed file is isolated from readable logs', async (t) => {
  const home = await temp(t)
  await writeFile(path.join(home, 'sessions/rollout-12345678-1234-1234-abcd-111111111111.jsonl.zst'), 'corrupt')
  await writeFile(path.join(home, 'sessions/test.jsonl'), log(rows('ok')))
  const catalog = await new Store(home).complete()
  assert.equal(catalog.errors, 1)
  assert.equal(catalog.sessions.length, 1)
  assert.equal(catalog.sessions[0].id, 'ok')
})
test('path and patch analysis never read files, support Windows, patch moves and multi-file updates', () => {
  const loc = { step: 1, turn: 1, time: 0 },
    save = () => -1
  const patch =
    '*** Begin Patch\n*** Update File: old.ts\n*** Move to: next.ts\n@@\n-a\n+b\n+c\n*** Add File: hello.ts\n+export {}\n*** End Patch'
  const ops = patchOps(loc, patch, '/repo', save)
  assert.deepEqual(
    ops.map((o) => [o.path, o.added, o.removed]),
    [
      ['/repo/next.ts', 2, 1],
      ['/repo/hello.ts', 1, 0],
    ],
  )
  const delta = changesOf(
    loc,
    {
      'a.ts': { type: 'update', unified_diff: '--- a\n+++ b\n+a\n-b\n+c' },
      'b.ts': { type: 'add', content: 'text\n' },
    },
    'C:\\repo',
    save,
  )
  assert.equal(delta[0].path, 'C:\\repo\\a.ts')
  assert.equal(delta[0].added, 2)
  assert.equal(delta[0].removed, 1)
  assert.equal(delta[1].added, 1)
  assert.equal(simpleToolFiles(loc, 'view_image', '{"path":"img.png"}', '/repo', save)[0].kind, 'image')
})
test('scanner understands wrappers, pipeline, PowerShell, search hits, and infers literal paths', () => {
  assert.ok(programsOfCommand('cd app && env MODE=test pnpm run test | grep passed').includes('pnpm'))
  assert.ok(programsOfCommand('Get-Content src/main.ts', 'pwsh').includes('Get-Content'))
  const cmd = makeCommand(
    { time: 0, turn: 1, step: 2 },
    { cmd: 'rg -n "key" src', exit_code: 0 },
    '',
    () => -2,
    '/repo',
  )
  const files = commandFiles(cmd, 1, [{ type: 'search', path: 'src' }], 'src/a.ts:1:key\nsrc/a.ts:3:key')
  assert.equal(files.find((f) => f.path === '/repo/src/a.ts')?.hits, 2)
  assert.equal(files.find((f) => f.path === '/repo/src')?.inferred, false)
})
test('ported treemap preserves area and diff preserves order', () => {
  const boxes = squarify([{ tokens: 3 }, { tokens: 1 }, { tokens: 0 }], { x: 0, y: 0, w: 200, h: 50 })
  assert.equal(boxes.length, 2)
  assert.equal(boxes[0].rect.w * boxes[0].rect.h, 7500)
  assert.deepEqual(
    textDiff('a\nb', 'a\nc').map((x) => x.type),
    ['same', 'del', 'ins'],
  )
})

test('a manual refresh immediately invalidates the detail cache', async (t) => {
  const home = await temp(t)
  const file = path.join(home, 'sessions/live.jsonl')
  await writeFile(file, log(rows('live')))
  const store = new Store(home)
  await store.complete()
  const before = await store.read('live')
  await appendFile(file, log([ev('task_started'), msg('user', 'new request')]))
  await store.request('/api/catalog', query({ revision: '-1' }))
  const after = await store.read('live')
  assert.equal(before.session.meta.turns, 1)
  assert.equal(after.session.meta.turns, 2)
})
test('a fork referencing an older physical page cannot see later parent messages', async (t) => {
  const home = await temp(t)
  const first = log(rows('original'))
  const ref = { thread_id: 'original', end_ordinal_exclusive: 6, end_byte_offset: Buffer.byteLength(first) }
  await writeFile(path.join(home, 'sessions/001.jsonl.zst'), zstdCompressSync(first))
  await writeFile(
    path.join(home, 'sessions/002.jsonl'),
    log([
      meta('original', { history_base: ref }),
      ev('task_started'),
      msg('user', 'later question'),
      msg('assistant', 'later answer'),
      rec('original', 'two', 100),
      ev('task_complete'),
    ]),
  )
  await writeFile(
    path.join(home, 'sessions/fork.jsonl'),
    log([meta('fork', { history_base: ref }), ...rows('fork').slice(1)]),
  )
  const store = new Store(home)
  const a = (await store.read('original')).session
  const b = (await store.read('fork')).session
  assert.equal(a.meta.usage.total, 100)
  assert.equal(b.meta.usage.total, 50)
  assert.ok(a.items.some((i) => i.preview === 'later question'))
  assert.ok(!b.items.some((i) => i.preview.includes('later')))
  assert.equal(b.items.filter((i) => i.inherited && i.category === 'user').length, 1)
})
test('long commands have a short list preview and a separate, lossless command body', () => {
  const long = 'printf ' + '你好'.repeat(6000)
  const bodies = new Map<number, string>()
  const save = (text: string) => {
    const id = -bodies.size - 1
    bodies.set(id, text)
    return id
  }
  const cmd = makeCommand(
    { time: 0, turn: 1, step: 2 },
    { cmd: long, duration: { secs: 0, nanos: 60000 } },
    'output',
    save,
    '/repo',
  )
  assert.equal(cmd.text.length, 2048)
  assert.equal(bodies.get(cmd.fullCommand!), long)
  assert.equal(bodies.get(cmd.body), 'output')
  assert.equal(cmd.duration, 0.06)
})

test('an output redirect never counts as a read of the destination', () => {
  const cmd = makeCommand({ time: 0, turn: 1, step: 1 }, { cmd: 'cat from.txt > to.txt' }, '', () => -1, '/repo')
  const files = commandFiles(cmd, 0, [], '')
  assert.deepEqual(
    files.map((o) => [o.kind, o.path]),
    [
      ['read', '/repo/from.txt'],
      ['write', '/repo/to.txt'],
    ],
  )
})
