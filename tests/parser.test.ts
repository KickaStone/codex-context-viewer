import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Rollout } from '../src/core/rollout'
import {
  add,
  allocate,
  bill,
  costOf,
  emptyBill,
  emptyDay,
  emptyUsage,
  mergeDays,
  partsOf,
  sum,
  visibleAt,
} from '../src/core/metrics'
import { contentOf, messages, schemas, usageOf, type Raw } from '../src/core/content'
import { TurnClock } from '../src/core/timing'
import { standard } from '../src/core/prices'
import { demoData } from '../src/server/demo'

const source = { id: 'demo', title: '', mtime: Date.now(), revision: '1', archived: false, format: 'jsonl' }
const start = new Date(2026, 0, 2, 11).getTime()
function sample(meta: Raw = {}, detail = true) {
  const parser = new Rollout(source, detail)
  let line = 0
  function row(type: string, payload: Raw, time = start + line * 100) {
    parser.ingest({ timestamp: new Date(time).toISOString(), type, payload }, ++line)
  }
  const event = (type: string, fields: Raw = {}) => row('event_msg', { type, ...fields })
  const item = (type: string, fields: Raw = {}) => row('response_item', { type, ...fields })
  const msg = (role: string, text: string) => item('message', { role, content: [{ type: 'text', text }] })
  const record = (n: number, input: number, output: number, total: number, extra: Raw = {}) =>
    row('token_usage_record', {
      response_id: 'response-' + n,
      thread_id: 'demo',
      usage: { input_tokens: input, output_tokens: output, total_tokens: input + output, ...extra },
      thread_token_usage: { total_tokens: total },
    })
  const count = (input: number, output: number, total: number, window = 258400) =>
    event('token_count', {
      info: {
        last_token_usage: { input_tokens: input, output_tokens: output, total_tokens: input + output },
        total_token_usage: { total_tokens: total },
        model_context_window: window,
      },
    })
  row('session_meta', { id: 'demo', cwd: '/repo/atlas', base_instructions: { text: 'Base prompt' }, ...meta })
  event('task_started', { turn_id: 'one', model_context_window: 258400 })
  row('turn_context', { turn_id: 'one', model: 'gpt-5.4', effort: 'high' })
  return { row, event, item, msg, record, count, parser }
}
test('double reporting, repeated updates and reasoning subsets are counted once', () => {
  const { parser, item, msg, event, record, count } = sample()
  msg('developer', 'Base prompt')
  msg('user', 'Please check tests')
  event('user_message', { message: 'Please check tests' })
  item('reasoning', { summary: [{ text: 'Public recap' }], encrypted_content: 'PRIVATE' })
  msg('assistant', 'Tests pass.')
  record(1, 1500, 95, 1595, { cached_input_tokens: 1320, reasoning_output_tokens: 71 })
  record(1, 1500, 95, 1595)
  count(1500, 95, 1595)
  count(1500, 95, 1595)
  event('task_complete')
  const { session, bodies } = parser.finish()
  assert.equal(session.meta.steps, 1)
  assert.equal(session.meta.turns, 1)
  assert.equal(session.meta.userCount, 1)
  assert.equal(session.meta.usage.total, 1595)
  assert.equal(session.meta.usage.cached, 1320)
  assert.equal(session.meta.usage.reasoning, 71)
  assert.equal(session.meta.measured, 1595)
  assert.equal(session.meta.current, 1595)
  assert.equal(session.items.filter((i) => i.category === 'system').length, 1)
  assert.equal(session.items.find((i) => i.kind === 'reasoning')?.tokens, 71)
  assert.equal(JSON.stringify([...bodies]).includes('PRIVATE'), false)
  assert.equal(sum(session.meta.billed), 1595)
  assert.equal(session.meta.billed.reasoning, 71)
  assert.equal(session.meta.billed.answers, 24)
  assert.equal(session.meta.state, 'done')
})
test('legacy token_count stream, prompt snapshots precede output and include earlier tools', () => {
  const { parser, msg, item, count, event } = sample()
  msg('user', 'read README')
  item('function_call', {
    name: 'exec_command',
    call_id: 'foo',
    arguments: JSON.stringify({ cmd: 'cat README.md' }),
  })
  count(75, 18, 93)
  item('function_call_output', {
    call_id: 'foo',
    output: 'Process exited with code 0\nWall time: 0.3 seconds\nOutput:\nHello',
  })
  count(75, 18, 93)
  msg('assistant', 'Hi')
  count(130, 5, 228)
  event('task_complete')
  const { session: s } = parser.finish()
  const [a, b] = s.steps
  assert.equal(s.steps.length, 2)
  assert.equal(a.source, 'count')
  assert.equal(a.parts.assistant, 0)
  assert.equal(a.parts.tool, 0)
  assert.ok(b.parts.tool > 0)
  assert.ok(b.parts.assistant > 0)
  assert.equal(s.meta.usage.total, 228)
  assert.equal(b.delta, 55)
  assert.equal(s.commands.length, 1)
  assert.equal(s.commands[0].duration, 300)
  assert.equal(s.commands[0].status, 'done')
  assert.equal(s.files[0].path, '/repo/atlas/README.md')
  const call = s.items.find((i) => i.kind === 'call')!
  assert.equal(s.items[call.pair! - 1].pair, call.id)
  for (const step of s.steps) assert.deepEqual(partsOf(visibleAt(s.items, step.boundary)), step.parts)
})
test('modern code mode logs prefer completed shell activity and support parallel outputs', () => {
  const { parser, msg, item, record, event, count } = sample()
  msg('user', 'check')
  item('custom_tool_call', { name: 'exec', call_id: 'id', input: 'await tools.exec_command({cmd:"pnpm test"})' })
  record(1, 200, 81, 281)
  const command = {
    id: 'subcall',
    type: 'CommandExecution',
    command: ['/bin/bash', '-lc', 'pnpm test'],
    status: 'failed',
    exit_code: 2,
    duration: { secs: 1, nanos: 500000000 },
    aggregated_output: 'oops',
  }
  event('item_completed', { item: command })
  event('item_completed', { item: command })
  event('item_completed', {
    item: {
      ...command,
      id: 'read',
      command: ['sh', '-c', 'cat .agents/skills/fix/SKILL.md'],
      status: 'completed',
      exit_code: 0,
    },
  })
  item('custom_tool_call_output', { call_id: 'id', output: [{ type: 'input_text', text: 'Loaded skill' }] })
  count(200, 81, 281)
  const s = parser.finish().session
  assert.equal(s.commands.length, 2)
  assert.equal(s.commands[0].status, 'failed')
  assert.equal(s.commands[0].duration, 1500)
  assert.deepEqual(s.commands[0].programs, ['pnpm'])
  assert.equal(s.meta.days[0].skills[0].name, 'fix')
  assert.equal(s.items.at(-1)?.step, 1)
  assert.ok(s.meta.current > 281)
})
test('compaction replaces the active window while historical prompts still resolve', () => {
  const { parser, msg, row, count, event } = sample()
  msg('user', 'old question')
  msg('assistant', 'old answer')
  count(100000, 1500, 101500)
  row('compacted', {
    replacement_history: [
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'new question' }] },
      { type: 'compaction', encrypted_content: 'OPAQUE' },
    ],
  })
  count(3500, 0, 101500)
  msg('assistant', 'next')
  count(4000, 300, 105800)
  event('item_completed', { item: { type: 'ContextCompaction', id: 'compact' } })
  const { session: s, bodies } = parser.finish()
  assert.equal(s.meta.compactions, 1)
  assert.equal(s.steps.length, 2)
  assert.equal(s.meta.usage.total, 105800)
  assert.ok(s.events.find((e) => e.kind === 'compact')!.delta! < 0)
  assert.ok(visibleAt(s.items, s.steps[0].boundary).some((i) => i.preview === 'old question'))
  assert.equal(
    visibleAt(s.items, s.steps[1].boundary).some((i) => i.preview === 'old question'),
    false,
  )
  assert.ok(visibleAt(s.items, Infinity).some((i) => i.preview === 'new question'))
  assert.ok(s.meta.warnings.includes('opaqueSummary'))
  assert.ok(!JSON.stringify([...bodies]).includes('OPAQUE'))
  assert.equal(s.meta.userCount, 1)
})
test('message metadata distinguishes injected environment, selected skills, and actual user input', () => {
  const pieces = messages(
    {
      role: 'user',
      content: [
        { text: '# AGENTS.md instructions' },
        { text: 'env' },
        { text: '<skill><name>design</name></skill>' },
        { text: 'request' },
      ],
      internal_chat_message_metadata_passthrough: {
        content_item_kinds: [
          'agents_md.instructions',
          'environments.environment_context',
          'skills.selected_skill_instructions',
          'user.text',
        ],
      },
    },
    true,
  )
  assert.deepEqual(
    pieces.map((i) => i.category),
    ['inject', 'inject', 'skill', 'user'],
  )
  assert.equal(pieces[2].name, 'design')
  const tools = schemas([
    { type: 'namespace', name: 'files', tools: [{ name: 'read', parameters: { type: 'object' } }] },
  ])
  assert.equal(tools[0].name, 'files.read')
  assert.equal(tools[0].source, 'files')
})
test('public summaries only, no loading attachments from URLs or paths', () => {
  const body = contentOf(
    [
      { type: 'input_image', image_url: 'https://example.invalid/track' },
      { type: 'input_image', image_url: 'data:image/svg+xml;base64,c2VjcmV0' },
      { type: 'input_image', image_url: 'data:image/png;base64,YWJj' },
      { type: 'file', path: '/etc/hostname' },
    ],
    true,
  )
  assert.equal(body.attachments?.length, 4)
  assert.deepEqual(
    body.attachments?.map((a) => a.data),
    [undefined, undefined, 'data:image/png;base64,YWJj', undefined],
  )
  assert.equal(body.attachments?.[2].bytes, 3)
  const { parser, item } = sample()
  item('reasoning', { content: [{ text: 'private' }], encrypted_content: 'private', raw_content: ['private'] })
  assert.ok(!JSON.stringify([...parser.finish().bodies]).includes('private'))
})
test('unknown usage remains unavailable instead of charging guessed tokens', () => {
  const { parser, msg, event } = sample()
  msg('user', 'hi')
  msg('assistant', 'hello')
  event('turn_aborted', { reason: 'cancelled' })
  const s = parser.finish().session
  assert.equal(s.meta.usage.total, 0)
  assert.equal(s.steps[0].source, 'estimate')
  assert.equal(s.meta.state, 'aborted')
  assert.equal(s.meta.measured, undefined)
  assert.ok(s.meta.current > 0)
})
test('turn rollback retains audit records and drops active items', () => {
  const { parser, msg, event, count } = sample()
  msg('user', 'first')
  msg('assistant', 'answer')
  count(20, 20, 40)
  event('task_complete')
  event('task_started', { turn_id: 'two' })
  msg('user', 'second')
  msg('assistant', 'answer')
  count(100, 20, 160)
  event('task_complete')
  event('thread_rolled_back', { num_turns: 1 })
  const s = parser.finish().session
  assert.equal(s.meta.usage.total, 160)
  assert.equal(s.meta.turns, 2)
  assert.deepEqual(
    visibleAt(s.items, Infinity)
      .filter((i) => i.category === 'user')
      .map((i) => i.preview),
    ['first'],
  )
  assert.equal(s.events.at(-1)?.kind, 'prune')
})
test('timing folds overlapping tools and assistant spans, not idle gaps', () => {
  const clock = new TurnClock(10)
  clock.span('wait', 10, 160)
  clock.span('reasoning', 20, 60)
  clock.span('answer', 60, 90)
  clock.span('tools', 90, 160)
  clock.span('tools', 105, 185)
  const timing = clock.finish(210)
  assert.equal(sum(timing), 200)
  assert.deepEqual(timing, { wait: 10, reasoning: 40, answer: 30, tools: 95, other: 25 })
})
test('cache, output subsets, long prompt rate boundary, missing models and mixing pricing buckets', () => {
  const usage = usageOf({
    input_tokens: 1000,
    cached_input_tokens: 400,
    cache_write_input_tokens: 100,
    output_tokens: 150,
    reasoning_output_tokens: 70,
  })
  assert.equal(usage.total, 1150)
  const day = emptyDay('2026-01-02')
  day.usage = usage
  day.byModel.push({ model: 'gpt-6.3-astra', long: false, ...usage })
  const short = costOf(day, standard)
  assert.equal(short.value, (500 * 8 + 400 * 0.4 + 100 * 10 + 150 * 40) / 1e6)
  const long = emptyDay('2026-01-02')
  long.usage = usage
  long.byModel.push({ model: 'gpt-6.3-astra', long: true, ...usage })
  const combined = mergeDays([day, day, long])
  assert.equal(combined.byModel.length, 2)
  assert.equal(combined.usage.total, 3450)
  assert.equal(
    costOf(combined, standard).value,
    short.value! * 2 + (500 * 16 + 400 * 0.8 + 100 * 20 + 150 * 60) / 1e6,
  )
  assert.deepEqual(costOf(combined, {}), { value: null, covered: 0, missing: 3450 })
  assert.deepEqual(add(emptyUsage(), usage), usage)
})
test('all allocated shares sum exactly to measured counts', () => {
  for (let i = 0; i < 500; i++) {
    const value = allocate({ first: i % 9, second: 2, third: 13 }, i)
    assert.equal(sum(value), i)
    const usage = { ...emptyUsage(), input: i, output: i + 1, reasoning: Math.floor(i * 0.4), total: 2 * i + 1 }
    const parts = bill({ ...emptyBill(), user: 1, calls: 3 }, usage, { ...emptyBill(), answers: 2, calls: 1 })
    assert.equal(sum(parts), usage.total)
    assert.ok(Object.values(parts).every((n) => n >= 0))
  }
})
test('demo uses the production parser, including multi-agent and historic snapshots', () => {
  const sessions = demoData()
  const root = sessions[0].session
  assert.equal(root.steps.length, 56)
  assert.equal(root.meta.compactions, 1)
  assert.equal(root.agents.filter((a) => a.kind === 'delegate').length, 3)
  assert.equal(sessions.filter((s) => s.session.meta.parent).length, 4)
  for (const { session: s } of sessions) {
    assert.equal(sum(s.meta.billed), s.meta.usage.total)
    assert.ok(s.meta.timing.answer > 0)
    for (const step of s.steps) assert.deepEqual(partsOf(visibleAt(s.items, step.boundary)), step.parts)
  }
})

test('legacy events supply missing text without duplicating an already measured response', () => {
  const { parser, msg, event, count } = sample()
  event('user_message', { message: 'help' })
  msg('user', 'help')
  msg('assistant', 'first reply')
  count(10, 5, 15)
  event('agent_message', { message: 'first reply' })
  event('task_complete')
  event('task_started', { turn_id: 'two' })
  event('user_message', { message: 'again' })
  event('agent_message', { message: 'second reply' })
  count(30, 7, 52)
  event('task_complete')
  const { session: s } = parser.finish()
  assert.equal(s.meta.userCount, 2)
  assert.equal(s.meta.turns, 2)
  assert.equal(s.steps.length, 2)
  assert.equal(s.meta.answers, 2)
  assert.equal(s.items[s.steps[1].answer! - 1].preview, 'second reply')
  assert.equal(s.meta.usage.total, 52)
  assert.equal(s.meta.current, 37)
})
test('measured content counts override text estimates, opaque content stays private', () => {
  const { parser, event, item, record } = sample()
  event('item_completed', {
    item: { type: 'AgentMessage', id: 'a', content: [{ text: 'Yes' }] },
    content_token_count: 2,
  })
  item('message', { id: 'a', role: 'assistant', content: [{ text: 'Yes' }] })
  record(1, 100, 2, 102)
  const { session: s } = parser.finish()
  const reply = s.items.at(-1)!
  assert.equal(reply.tokens, 2)
  assert.equal(reply.metered, true)
  assert.equal(s.meta.answers, 1)
  assert.equal(s.meta.current, 102)
})
test('tool results arriving before usage are kept in the live window and failures counted once', () => {
  const { parser, event, msg, item, record, count } = sample()
  msg('user', 'run')
  item('custom_tool_call', { name: 'exec', call_id: 'exec1', input: 'run a group' })
  event('item_completed', {
    item: {
      type: 'CommandExecution',
      id: 'bad',
      command: ['bash', '-lc', 'npm test'],
      exit_code: 1,
      status: 'failed',
    },
  })
  event('item_completed', {
    item: {
      type: 'CommandExecution',
      id: 'good',
      command: ['bash', '-lc', 'pwd'],
      exit_code: 0,
      status: 'completed',
    },
  })
  item('custom_tool_call_output', { call_id: 'exec1', output: 'result with errors' })
  record(1, 240, 21, 261)
  count(240, 21, 261)
  const { session: s } = parser.finish()
  assert.equal(s.events.filter((e) => e.kind === 'error').length, 1)
  assert.equal(s.items.at(-1)?.error, true)
  assert.equal(s.meta.current, 261 + s.items.at(-1)!.tokens)
  assert.ok(s.steps[0].end > s.steps[0].start)
})
test('legacy shell failure is attributed once, missing duration stays unknown', () => {
  const { parser, item, count } = sample()
  item('function_call', { name: 'exec_command', call_id: 'shell', arguments: '{"cmd":"npm test"}' })
  count(50, 25, 75)
  item('function_call_output', { call_id: 'shell', output: 'Process exited with code 1' })
  const { session: s } = parser.finish()
  assert.equal(s.commands[0].duration, undefined)
  assert.equal(s.commands[0].status, 'failed')
  assert.equal(s.meta.errors, 1)
  assert.equal(s.events[0].step, 1)
})

test('agent runtime completion is separate from the report and does not open a nearby tool', () => {
  const { parser, item, event, msg, record } = sample()
  msg('user', 'delegate this')
  item('function_call', {
    name: 'spawn_agent',
    call_id: 'call1',
    arguments: JSON.stringify({ task_name: 'analysis', message: 'review docs' }),
  })
  record(1, 200, 50, 250)
  event('item_completed', { item: { type: 'SubAgentActivity', kind: 'started', agent_thread_id: 'thread1' } })
  item('function_call_output', { call_id: 'call1', output: '{"agent_id":"thread1"}' })
  item('function_call', { name: 'wait_agent', call_id: 'call2', arguments: '{}' })
  record(2, 300, 20, 570)
  event('item_completed', { item: { type: 'SubAgentActivity', kind: 'completed', agent_thread_id: 'thread1' } })
  item('agent_message', { author: 'thread1', recipient: 'demo', content: [{ text: 'FINAL_ANSWER\nReviewed.' }] })
  const { session: s } = parser.finish()
  assert.deepEqual(
    s.agents.map((e) => e.kind),
    ['delegate', 'wait', 'complete', 'report'],
  )
  assert.equal(s.agents[0].to, 'thread1')
  assert.equal(s.agents[2].item, undefined)
  assert.equal(s.agents[2].step, 2)
  assert.equal(s.agents[3].fingerprint, s.items.at(-1)?.fingerprint)
})

test('a UI count followed by its durable record and repeated last-only samples charge once', () => {
  const { msg, event, record, count, parser } = sample()
  msg('user', 'Start')
  msg('assistant', 'Done')
  count(55, 9, 64)
  record(1, 55, 9, 64)
  event('token_count', { info: { last_token_usage: { input_tokens: 55, output_tokens: 9, total_tokens: 64 } } })
  const s = parser.finish().session
  assert.equal(s.meta.steps, 1)
  assert.equal(s.steps[0].source, 'record')
  assert.equal(s.meta.usage.total, 64)
})
test('two same-sized requests are distinct when only last counts are available', () => {
  const { msg, event, parser } = sample()
  const report = () =>
    event('token_count', { info: { last_token_usage: { input_tokens: 50, output_tokens: 10 } } })
  msg('user', 'Start')
  msg('assistant', 'Go')
  report()
  report()
  msg('assistant', 'Next')
  report()
  const s = parser.finish().session
  assert.equal(s.meta.steps, 2)
  assert.equal(s.meta.usage.total, 120)
})
test('legacy skill loads and catalog entries have separate tally semantics', () => {
  const { msg, item, count, parser } = sample()
  msg('developer', '<skills_instructions>skills/ui/SKILL.md</skills_instructions>')
  msg('user', 'check UI')
  item('function_call', {
    call_id: 'skill1',
    name: 'exec_command',
    arguments: JSON.stringify({ cmd: 'cat .agents/skills/ui/SKILL.md' }),
  })
  count(111, 19, 130)
  item('function_call_output', { call_id: 'skill1', output: 'Process exited with code 0\n## UI' })
  const s = parser.finish().session
  assert.equal(s.items.find((i) => i.kind === 'result')?.category, 'skill')
  assert.deepEqual(
    s.meta.days[0].skills.map((r) => [r.name, r.count]),
    [['ui', 1]],
  )
})
