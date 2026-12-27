import {
  add,
  bill,
  billedKey,
  dayKey,
  emptyBill,
  emptyDay,
  emptyParts,
  emptyTiming,
  emptyUsage,
  mergeDays,
  sum,
  tally,
} from './metrics'
import {
  commandFiles,
  changesOf,
  makeCommand,
  resolveFile,
  simpleToolFiles,
  statusOf,
  durationMs,
} from './activity'
import {
  contentOf,
  estimate,
  list,
  messages,
  modelOf,
  num,
  obj,
  parseObject,
  pretty,
  preview,
  schemas,
  shortHash,
  str,
  timestamp,
  toolName,
  usageOf,
  type Piece,
  type Raw,
} from './content'
import { TurnClock } from './timing'
import type {
  AgentEvent,
  Billed,
  Body,
  ContextEvent,
  Day,
  EventKind,
  Item,
  Parsed,
  Parts,
  Session,
  Step,
  Summary,
  Usage,
} from './types'

export type SourceInfo = {
  id: string
  title: string
  mtime: number
  archived: boolean
  format: string
  revision: string
}
type Call = {
  it: Item
  args: string
  time: number
  activity: boolean
  skills: Set<string>
  command?: number
  target?: string
}
type Frame = {
  boundary: number
  parts: Parts
  weights: Billed
  calls: number[]
  answer?: number
  generated: Billed
  thoughts: Item[]
}
const dispatch = /^(?:functions\.)?(?:shell|shell_command|exec_command|bash|pwsh|terminal|run_command)$/
const agentTool =
  /(?:^|\.)(spawn_agent|send_input|send_message|followup_task|resume_agent|wait_agent|close_agent|interrupt_agent|wait_agents)$/
const userKinds = new Set(['UserMessage', 'user_message'])
const placeholder = '—'

function newSummary(src: SourceInfo): Summary {
  return {
    id: src.id,
    title: src.title,
    project: '',
    cwd: '',
    archived: src.archived,
    format: src.format,
    revision: src.revision,
    model: placeholder,
    started: 0,
    updated: 0,
    state: 'unknown',
    turns: 0,
    steps: 0,
    userCount: 0,
    answers: 0,
    compactions: 0,
    errors: 0,
    lastUser: '',
    current: 0,
    parts: emptyParts(),
    usage: emptyUsage(),
    timing: emptyTiming(),
    billed: emptyBill(),
    days: [],
    warnings: [],
  }
}
export class Rollout {
  readonly session: Session
  readonly bodies = new Map<number, Body>()
  private readonly meta: Summary
  private readonly source: SourceInfo
  private readonly detail: boolean
  private readonly days = new Map<string, Day>()
  private readonly calls = new Map<string, Call>()
  private readonly seen = new Set<string>()
  private readonly pairedItems = new Set<string>()
  private readonly counts = new Map<string, number>()
  private readonly turnBoundaries: number[] = []
  private nextBody = -1
  private line = 0
  private time = 0
  private turnId = ''
  private clock?: TurnClock
  private lastCall?: Call
  private lastUser?: number
  private frame?: Frame
  private active: Item[] = []
  private parts = emptyParts()
  private weights = emptyBill()
  private restoring = false
  private inherited = false
  private hasMeta = false
  private base = ''
  private basePending = false
  private firstUser = ''
  private lastCount = -1
  private lastRecord = -1
  private lastMeasuredAt = -1
  private pendingCompaction?: ContextEvent
  private pendingUser?: { text: string; time: number }
  private pendingAnswer?: { text: string; time: number }
  private recordInStep = false
  private lastStep?: Step
  private lastWindowBeforeCompact = 0

  constructor(source: SourceInfo, detail = true) {
    this.source = source
    this.detail = detail
    this.meta = newSummary(source)
    this.session = {
      meta: this.meta,
      items: [],
      commands: [],
      files: [],
      steps: [],
      events: [],
      agents: [],
      limits: [],
    }
  }
  warning(code: string) {
    if (!this.meta.warnings.includes(code)) this.meta.warnings.push(code)
  }
  private day(time = this.time) {
    const date = dayKey(time || this.source.mtime)
    let day = this.days.get(date)
    if (!day) {
      day = emptyDay(date)
      this.days.set(date, day)
    }
    return day
  }
  private save = (text: string): number => {
    const id = this.nextBody--
    if (this.detail) this.bodies.set(id, { text })
    return id
  }
  private get upcoming() {
    return this.session.steps.length + 1
  }
  private get passive() {
    return this.restoring || this.inherited
  }
  private location(call?: Call) {
    return {
      turn: call?.it.turn ?? this.meta.turns,
      step: call?.it.step ?? this.upcoming,
      time: this.time,
      item: call?.it.id,
    }
  }
  private event(kind: EventKind, title: string, item?: Item, extra: Partial<ContextEvent> = {}) {
    const e: ContextEvent = {
      kind,
      title: preview(title, 300),
      turn: this.meta.turns,
      step: item?.step ?? this.upcoming,
      time: this.time,
      line: this.line,
      item: item?.id,
      ...extra,
    }
    if (!this.passive) this.session.events.push(e)
    return e
  }
  private agent(kind: AgentEvent['kind'], from: string, to: string, text: string, item?: Item) {
    if (this.passive) return
    const step = item?.step ?? (kind === 'complete' ? this.lastStep?.n : undefined) ?? this.upcoming
    this.session.agents.push({
      kind,
      time: this.time,
      step,
      turn: this.meta.turns,
      from,
      to,
      text: text.slice(0, 2000),
      item: item?.id,
      fingerprint: item?.fingerprint,
      line: this.line,
    })
    this.event('agent', kind + ' · ' + (to === this.meta.id ? from : to), item, { step })
  }
  private add(piece: Piece): Item {
    const { category, kind, name, text, source, phase, attachments } = piece
    const images = attachments?.filter((a) => a.type === 'image').length || 0
    const tokens = piece.tokens ?? estimate(text) + images * 768
    const it: Item = {
      id: this.session.items.length + 1,
      line: this.line,
      time: this.time,
      turn: this.meta.turns,
      step: this.upcoming,
      category,
      kind,
      name,
      preview: preview(text),
      tokens,
      images: images || undefined,
      bytes: Buffer.byteLength(text),
      source,
      phase,
      restored: this.restoring || undefined,
      inherited: this.inherited || undefined,
      fingerprint: shortHash(
        [category, kind, name, text, ...(attachments || []).map((a) => a.name + ' ' + a.bytes)].join('\0'),
      ),
    }
    if (this.detail) this.bodies.set(it.id, { text, attachments })
    this.session.items.push(it)
    this.active.push(it)
    this.parts[category] += tokens
    this.weights[billedKey(it)] += tokens
    if (this.frame && category === 'assistant') this.frame.generated[billedKey(it)] += tokens
    return it
  }
  private remove(items: Item[]) {
    if (!items.length) return
    const gone = new Set(items)
    for (const it of gone) {
      it.removedAt = this.session.items.length + 1
      this.parts[it.category] -= it.tokens
      this.weights[billedKey(it)] -= it.tokens
    }
    this.active = this.active.filter((it) => !gone.has(it))
  }
  private flushBase() {
    if (!this.basePending) return
    this.basePending = false
    if (this.base && !this.active.some((it) => it.name === 'system' && it.category === 'system'))
      this.add({
        category: 'system',
        kind: 'message',
        name: 'system',
        text: this.base,
        source: 'base_instructions',
      })
  }
  private metadata(p: Raw) {
    if (this.hasMeta) return
    this.hasMeta = true
    const meta = this.meta
    const spawn = obj(p.source?.subagent?.thread_spawn)
    meta.version = str(p.cli_version) || undefined
    meta.cwd = str(p.cwd)
    meta.model = modelOf(p.model) || modelOf(p.base_instructions?.provenance?.model) || meta.model
    meta.provider = str(p.model_provider)
    meta.branch = str(p.git?.branch) || undefined
    meta.origin = str(p.originator) || str(p.source)
    meta.parent =
      str(p.parent_thread_id ?? spawn.parent_thread_id ?? p.attached_thread?.parent_thread_id) || undefined
    meta.fork = str(p.forked_from_id ?? p.history_base?.thread_id) || undefined
    if (meta.fork === meta.id) meta.fork = undefined
    meta.agent = str(p.agent_nickname ?? spawn.agent_nickname) || undefined
    meta.agentPath = str(p.agent_path ?? spawn.agent_path) || undefined
    meta.role = str(p.agent_role ?? spawn.agent_role) || undefined
    meta.started = timestamp(p.timestamp, this.time)
    this.base = str(p.base_instructions?.text ?? p.base_instructions)
    this.basePending = !!this.base
    for (const s of schemas(p.dynamic_tools)) this.add({ ...s, source: 'dynamic' })
  }
  private settings(p: Raw) {
    const meta = this.meta,
      model = modelOf(p.model)
    const mode = str(p.collaboration_mode?.mode ?? p.collaboration_mode_kind)
    if (
      model &&
      model !== meta.model &&
      meta.model !== placeholder &&
      (this.session.steps.length || meta.turns > 1)
    )
      this.event('model', meta.model + ' → ' + model)
    if (mode && meta.mode && mode !== meta.mode) this.event('mode', meta.mode + ' → ' + mode)
    if (mode) meta.mode = mode
    if (model) meta.model = model
    meta.window = num(p.model_context_window ?? p.context_window) || meta.window
    meta.effort = str(p.effort ?? p.reasoning_effort) || meta.effort
    meta.cwd = str(p.cwd) || meta.cwd
    meta.permissions =
      str(p.sandbox_policy?.type ?? p.permission_profile?.type ?? p.approval_policy) || meta.permissions
  }
  private turn(id: string, start = this.time, force = false) {
    if (this.inherited) return
    if (this.clock && ((!force && (!id || !this.turnId || this.turnId === id)) || (id && id === this.turnId))) {
      if (id) this.turnId = id
      return
    }
    if (this.clock) this.finishTurn(this.clock.cursor)
    this.turnBoundaries.push(this.session.items.length)
    this.turnId = id
    this.meta.turns++
    this.day(start).turns++
    this.meta.state = 'running'
    this.clock = new TurnClock(start)
    this.lastUser = undefined
    this.lastCall = undefined
    this.pendingAnswer = this.pendingUser = undefined
  }
  private finishTurn(end: number) {
    if (!this.clock) return
    this.flushUser()
    this.flushAnswer()
    if (this.frame) this.step(emptyUsage(), 'estimate')
    add(this.day(this.clock.start).timing, this.clock.finish(end))
    this.clock = undefined
    this.lastCall = undefined
    this.turnId = ''
  }
  private rememberAnswer(text: string) {
    if (!text || this.frame?.answer) return
    const last = this.lastStep?.answer
    if (
      !this.frame &&
      last &&
      this.lastStep?.turn === this.meta.turns &&
      this.session.items[last - 1].preview === preview(text)
    )
      return
    this.pendingAnswer = { text, time: this.time }
  }
  private flushAnswer() {
    const pending = this.pendingAnswer
    if (!pending) return
    this.pendingAnswer = undefined
    this.message({ role: 'assistant', content: pending.text })
  }
  private flushUser() {
    if (!this.pendingUser) return
    const user = this.pendingUser
    this.pendingUser = undefined
    this.message({ role: 'user', content: user.text })
  }
  private begin() {
    if (this.frame || this.passive) return
    this.flushBase()
    this.turn('')
    this.flushUser()
    this.frame = {
      boundary: this.session.items.length,
      parts: { ...this.parts },
      weights: { ...this.weights },
      calls: [],
      thoughts: [],
      generated: emptyBill(),
    }
    this.recordInStep = false
  }
  private message(p: Raw) {
    const pieces = messages(p, this.detail)
    for (const piece of pieces) {
      if (
        piece.category === 'system' &&
        (piece.source === 'model.base_instructions' || piece.text === this.base)
      ) {
        this.basePending = false
        if (
          this.base &&
          this.base === piece.text &&
          this.active.some((i) => i.source === 'base_instructions' || i.source === 'model.base_instructions')
        )
          continue
        this.base = piece.text
      } else if (piece.category !== 'tools') this.flushBase()
      if (piece.category === 'assistant') {
        this.pendingAnswer = undefined
        this.begin()
      }
      if (piece.category === 'user' && piece.source === 'unknown' && this.meta.fork && !this.clock) {
        piece.category = 'inject'
        piece.name = 'fork'
      }
      if (piece.category === 'user' && !this.passive) {
        if (!this.clock) this.turn('')
        this.pendingUser = undefined
      }
      const measurement =
        pieces.length === 1 && piece.category === 'assistant' ? this.counts.get(str(p.id)) : undefined
      if (measurement != null) piece.tokens = measurement
      const item = this.add(piece)
      if (measurement != null) item.metered = true
      if (piece.category === 'user') {
        this.lastUser = item.id
        if (!this.passive) {
          this.meta.userCount++
          this.meta.lastUser = preview(piece.text, 240)
          this.firstUser ||= this.meta.lastUser
        }
      }
      if (this.passive) continue
      if (piece.category === 'assistant') {
        this.meta.answers++
        if (this.frame) this.frame.answer = item.id
      } else if (piece.category === 'inject' || piece.category === 'skill') {
        const selected =
          piece.category === 'skill' &&
          piece.name !== 'host_skills.instructions' &&
          !/host_skills|catalog/.test(piece.source || '')
        if (selected) tally(this.day().skills, item.name, this.time)
        this.event(selected ? 'skill' : 'inject', item.name, item, { delta: item.tokens, estimated: true })
      }
    }
  }
  private step(usage: Usage, source: Step['source'], model?: string) {
    if (this.passive) return
    this.flushAnswer()
    this.begin()
    const f = this.frame!,
      clock = this.clock!
    const n = this.upcoming
    if (this.lastStep) this.lastStep.until = f.boundary
    const input = usage.input || sum(f.parts)
    const delta = input - (this.lastStep ? this.lastStep.usage.input || sum(this.lastStep.parts) : 0)
    if (f.thoughts.length > 0 && usage.reasoning > 0) {
      let left = usage.reasoning
      for (const [index, it] of f.thoughts.entries()) {
        const value = Math.round(left / (f.thoughts.length - index))
        this.parts.assistant += value - it.tokens
        this.weights.reasoning += value - it.tokens
        it.tokens = value
        it.metered = f.thoughts.length === 1 || undefined
        left -= value
      }
    }
    const start = Math.min(clock.cursor, this.time)
    const step: Step = {
      n,
      turn: this.meta.turns,
      time: this.time,
      start,
      end: this.time,
      boundary: f.boundary,
      until: this.session.items.length,
      parts: f.parts,
      usage,
      model: model || this.meta.model,
      window: this.meta.window,
      source,
      user: this.lastUser,
      answer: f.answer,
      calls: f.calls,
      delta,
    }
    if (this.pendingCompaction) {
      this.pendingCompaction.delta = input - this.lastWindowBeforeCompact
      this.pendingCompaction.estimated = source === 'estimate' || undefined
      this.pendingCompaction.step = n
      this.pendingCompaction = undefined
    }
    this.session.steps.push(step)
    this.lastStep = step
    this.meta.steps++
    const day = this.day(step.start)
    day.steps++
    add(day.usage, usage)
    add(day.billed, bill(f.weights, usage, f.generated))
    const long = usage.input > 272000
    const bucket = day.byModel.find((m) => m.model === step.model && m.long === long)
    if (bucket) Object.assign(bucket, add<Usage>({ ...usage }, bucket))
    else day.byModel.push({ model: step.model, long, ...usage })
    clock.span('wait', start, this.time)
    clock.cursor = this.time
    if (source !== 'estimate') {
      this.meta.measured = usage.total
      this.lastMeasuredAt = Math.max(f.boundary, f.answer || 0, f.calls.at(-1) || 0, f.thoughts.at(-1)?.id || 0)
    } else this.warning('unmetered')
    this.recordInStep = source === 'record'
    this.frame = undefined
  }
  private tokenRecord(p: Raw) {
    if (this.inherited) return
    if (p.thread_id && p.thread_id !== this.meta.id) {
      this.warning('inherited')
      return
    }
    const id = str(p.response_id)
    if (id && this.seen.has(id)) return
    if (id) this.seen.add(id)
    const usage = usageOf(p.usage)
    if (!usage.total) return
    this.lastRecord = usageOf(p.thread_token_usage).total
    // A few writers emit the UI snapshot before the durable request record.
    // Only coalesce the two when both cumulative and request counts match.
    if (
      !this.frame &&
      this.lastRecord > 0 &&
      this.lastRecord === this.lastCount &&
      this.lastStep?.source === 'count' &&
      this.lastStep.usage.total === usage.total &&
      this.lastStep.usage.input === usage.input
    ) {
      this.lastStep.source = 'record'
      this.recordInStep = true
      return
    }
    this.step(usage, 'record', modelOf(p.model))
  }
  private tokenCount(p: Raw) {
    if (this.inherited) return
    const info = obj(p.info)
    if (p.rate_limits) {
      const r = p.rate_limits
      const slots = ['primary', 'secondary'].flatMap((key) => {
        const v = r[key]
        return typeof v?.used_percent === 'number'
          ? [
              {
                name: str(r.limit_id) || key,
                used: num(v.used_percent),
                minutes: num(v.window_minutes) || undefined,
                resets: num(v.resets_at) * 1000 || undefined,
              },
            ]
          : []
      })
      if (slots.length) this.session.limits = slots
    }
    const last = usageOf(info.last_token_usage)
    const total = usageOf(info.total_token_usage)
    this.meta.window = num(info.model_context_window) || this.meta.window
    if (!last.total && !total.total) return
    const repeat =
      total.total > 0
        ? total.total === this.lastCount
        : !this.frame &&
          !this.pendingAnswer &&
          !this.pendingUser &&
          last.total === this.lastStep?.usage.total &&
          last.input === this.lastStep?.usage.input
    const shadow = (this.recordInStep && !this.frame) || (total.total > 0 && total.total === this.lastRecord)
    if (!shadow && !repeat && (!this.pendingCompaction || this.frame) && last.total) this.step(last, 'count')
    if (!last.total && total.total && this.lastRecord === -1 && total.total > this.lastCount) {
      const base = mergeDays([...this.days.values()]).usage
      const diff = emptyUsage()
      for (const k of Object.keys(diff) as (keyof Usage)[]) diff[k] = Math.max(0, total[k] - base[k])
      if (diff.total) this.step(diff, 'count')
    }
    if (this.lastStep) {
      this.lastStep.window = this.meta.window
      if (!this.frame) this.lastStep.until = this.session.items.length
    }
    if (last.total) {
      this.meta.measured = last.total
      // The sample includes generated output, but no subsequently returned tools.
      if (this.pendingCompaction) this.lastMeasuredAt = this.session.items.length
    }
    if (total.total) this.lastCount = total.total
  }

  private call(p: Raw) {
    const name = toolName(p)
    const args = str(p.input ?? p.arguments) || pretty(p.arguments ?? p.action ?? p.input ?? p)
    this.begin()
    const item = this.add({
      category: 'assistant',
      kind: 'call',
      name,
      text: args,
      source: str(p.namespace) || undefined,
    })
    const call: Call = { it: item, args, time: this.time, activity: false, skills: new Set() }
    if (p.call_id || p.id) this.calls.set(str(p.call_id ?? p.id), call)
    this.lastCall = call
    if (this.passive) return
    this.frame?.calls.push(item.id)
    tally(this.day().tools, name, this.time)
    const parsed = parseObject(args)
    const actor = agentTool.exec(name)?.[1]
    if (actor) {
      const target =
        str(parsed.target ?? parsed.id ?? parsed.agent_id ?? parsed.task_name) || list(parsed.ids).join(', ')
      const kind =
        actor === 'spawn_agent'
          ? 'delegate'
          : actor.startsWith('wait')
            ? 'wait'
            : /interrupt|close/.test(actor)
              ? 'stop'
              : 'message'
      call.target = target
      this.agent(kind, this.meta.id, target, str(parsed.message ?? parsed.prompt) || args, item)
    }
    if (/request_user_input|ask_user/.test(name)) this.event('question', name, item)
    if (/update_plan|todo_write/.test(name)) this.event('plan', name, item)
    if (/web_search|web\.run/.test(name)) this.event('web', str(parsed.query) || name, item)
  }
  private command(data: Raw, output: string, call?: Call, source?: string) {
    const loc = this.location(call)
    const command = makeCommand(loc, data, output, this.save, this.meta.cwd, source)
    if (!command.text) return
    const index = this.session.commands.push(command) - 1
    for (const program of command.programs) tally(this.day().programs, program, this.time)
    this.session.files.push(...commandFiles(command, index, data.parsed_cmd, output))
    if (call) {
      call.activity = true
      call.command = index
    }
    if (command.status === 'failed' || command.status === 'aborted') {
      this.event('error', command.programs[0] || command.source, call?.it)
      if (call) call.it.error = true
    }
    const pattern = /(?:^|[\\/])([^"'\s\\/]{1,100})[\\/]SKILL\.md\b/gi
    if (
      /(?:^|[\s;&|])(?:cat|sed|head|read|less|bat|Get-Content|tail)\s/i.test(command.text) &&
      command.status !== 'failed'
    ) {
      for (const match of command.text.matchAll(pattern)) {
        const skill = match[1]
        if (call?.skills.has(skill)) continue
        call?.skills.add(skill)
        tally(this.day().skills, skill, this.time)
        this.event('skill', skill, call?.it)
      }
    }
  }
  private output(p: Raw) {
    const id = str(p.call_id)
    const call = id ? this.calls.get(id) : undefined
    const body = contentOf(p.output ?? p.result ?? p.content, this.detail)
    const name = call?.it.name ?? (p.name ? toolName(p) : 'tool')
    const output = body.text
    const detail = parseObject(output)
    const status = statusOf(detail.metadata ?? detail, output)
    const error = status.status === 'failed' || status.status === 'aborted' || !!p.is_error
    const injected = !call && !!p.name && !id
    // Older shell logs have no CommandExecution event. Record the command
    // before classifying the result, so SKILL.md reads have the right category.
    if (!this.passive && call && !call.activity && dispatch.test(name)) {
      const args = parseObject(call.args)
      const seconds = detail.metadata?.duration_seconds
      const data = {
        ...args,
        ...detail.metadata,
        exit_code: status.exit ?? detail.metadata?.exit_code,
        duration: status.duration ?? (typeof seconds === 'number' ? seconds * 1000 : undefined),
        status: error ? 'failed' : status.status,
      }
      this.command(data, str(detail.output) || output, call, name)
    }
    const skills = Array.from(call?.skills || [])
    const item = this.add({
      ...body,
      category: injected ? 'inject' : skills.length ? 'skill' : 'tool',
      kind: 'result',
      name: skills.length ? skills.join(', ') : name,
      source: name,
    })
    const reported = !!call?.it.error
    item.error = reported || error || undefined
    if (call) {
      item.pair = call.it.id
      item.turn = call.it.turn
      item.step = call.it.step
      call.it.pair = item.id
      call.it.error = item.error
      this.calls.delete(id)
      if (this.lastCall === call) this.lastCall = undefined
    }
    if (this.passive) return
    if (injected) this.event('inject', name, item, { delta: item.tokens, estimated: true })
    if (call) {
      const loc = this.location(call)
      if (!call.activity)
        this.session.files.push(...simpleToolFiles(loc, name, call.args, this.meta.cwd, this.save, error))
      if (agentTool.test(name)) {
        const target = str(detail.agent_id ?? detail.agentId ?? detail.thread_id)
        const event = this.session.agents.find((e) => e.item === call.it.id)
        if (event && target) event.to = target
      }
      if (call.it.error) item.error = true
      const clock = this.clock
      if (clock) {
        clock.span('tools', call.time, this.time)
        if (!this.frame) clock.cursor = Math.max(clock.cursor, this.time)
      }
    }
    if (error && !reported && call?.command == null) this.event('error', name, item)
    if (this.lastStep && this.lastStep.n === item.step) {
      this.lastStep.end = Math.max(this.time, this.lastStep.end)
      this.lastStep.until = this.session.items.length
    }
  }
  private response(p: Raw) {
    switch (p.type) {
      case 'message':
        this.message(p)
        break
      case 'additional_tools':
      case 'tool_search_output': {
        const tools = schemas(p.tools)
        for (const tool of tools) {
          const prior = this.active.filter((it) => it.kind === 'schema' && it.name === tool.name)
          if (prior.length) this.remove(prior)
          this.add(tool)
        }
        break
      }
      case 'function_call':
      case 'custom_tool_call':
      case 'local_shell_call':
      case 'web_search_call':
      case 'tool_search_call':
      case 'image_generation_call':
        this.call(
          p.type.endsWith('_call') && !p.name
            ? { ...p, name: p.type === 'local_shell_call' ? 'shell' : p.type }
            : p,
        )
        break
      case 'function_call_output':
      case 'custom_tool_call_output':
      case 'tool_result':
        this.output(p)
        break
      case 'reasoning': {
        // Only use the model's public summary. Never serialize opaque reasoning.
        this.begin()
        const summary = contentOf(p.summary, this.detail)
        const it = this.add({
          ...summary,
          category: 'assistant',
          kind: 'reasoning',
          name: 'reasoning',
          tokens: this.counts.get(str(p.id)) ?? estimate(summary.text),
        })
        this.frame?.thoughts.push(it)
        break
      }
      case 'agent_message': {
        const body = contentOf(p.content, this.detail)
        const item = this.add({
          ...body,
          kind: 'agent',
          name: str(p.author) || 'agent',
          category: 'inject',
          source: str(p.recipient),
        })
        const from = str(p.author),
          to = str(p.recipient)
        if (this.meta.parent && !this.firstUser) this.firstUser = preview(body.text)
        this.agent(
          /FINAL_ANSWER|task_complete|<subagent_notification>/.test(body.text) ? 'report' : 'message',
          from,
          to,
          body.text,
          item,
        )
        break
      }
      case 'compaction':
      case 'compaction_summary': {
        const text = str(p.text ?? p.summary ?? p.message)
        this.add({ category: 'inject', kind: 'summary', name: 'compaction', text, source: 'Codex' })
        if (!text) this.warning('opaqueSummary')
        break
      }
      case 'configuration_update':
        if (str(p.reasoning?.effort)) this.meta.effort = p.reasoning.effort
        break
      case 'ghost_snapshot':
        break
      default:
        if (p.type) this.warning('unknownItems')
    }
  }
  private compact(p: Raw) {
    if (this.frame && !this.inherited) this.step(emptyUsage(), 'estimate')
    const last = this.lastStep
    if (
      last &&
      ((p.compaction_response_id && this.seen.has(p.compaction_response_id)) ||
        (!last.answer && !last.calls.length && last.source === 'record'))
    )
      last.compact = true
    this.lastWindowBeforeCompact = this.meta.measured || sum(this.parts)
    const before = sum(this.parts)
    const replacement = list(p.replacement_history)
    this.remove([...this.active])
    this.calls.clear()
    this.lastCall = undefined
    this.restoring = true
    this.basePending = !!this.base
    if (replacement.length) {
      for (const raw of replacement) this.response(obj(raw))
    } else {
      this.flushBase()
      this.add({
        category: 'inject',
        name: 'compaction',
        kind: 'summary',
        text: str(p.message ?? p.summary),
        source: 'Codex',
      })
      this.warning('incompleteCompaction')
    }
    this.flushBase()
    this.restoring = false
    if (!this.inherited) {
      this.meta.compactions++
      this.pendingCompaction = this.event(
        'compact',
        'compaction',
        this.active.find((it) => it.kind === 'summary'),
        { delta: sum(this.parts) - before, estimated: true },
      )
    }
    this.meta.measured = undefined
    this.lastMeasuredAt = -1
  }
  private completed(p: Raw) {
    const item = obj(p.item)
    const type = str(item.type)
    const id = str(item.id)
    const key = type + '|' + id
    if (id && this.pairedItems.has(key)) return
    if (id) this.pairedItems.add(key)
    const start = num(p.started_at_ms),
      end = num(p.completed_at_ms)
    if (p.content_token_count != null && id) this.counts.set(id, num(p.content_token_count))
    const clock = this.clock
    if (userKinds.has(type)) {
      const content = contentOf(item.content, false).text
      if (content && !this.lastUser) this.pendingUser = { text: content, time: this.time }
      return
    }
    if (type === 'AgentMessage' || type === 'Reasoning') {
      clock?.span(type === 'Reasoning' ? 'reasoning' : 'answer', start, end)
      if (type === 'AgentMessage') this.rememberAnswer(contentOf(item.content, false).text)
      return
    }
    if (type === 'ContextCompaction' || type === 'Plan' || type === 'FunctionCallOutput') return
    const call = this.calls.get(str(item.call_id ?? id)) ?? this.lastCall
    const loc = this.location(call)
    const duration = durationMs(item.duration ?? item.durationMs)
    if (clock) clock.span('tools', start || (duration ? this.time - duration : this.time), end || this.time)
    if (type === 'CommandExecution') {
      this.command(
        item,
        str(item.aggregated_output ?? item.formatted_output ?? item.stdout) || str(item.stderr),
        call,
        'shell',
      )
    } else if (type === 'FileChange') {
      const failed = statusOf(item).status === 'failed'
      this.session.files.push(...changesOf(loc, item.changes, this.meta.cwd, this.save, failed))
      if (failed) {
        this.event('error', 'apply_patch', call?.it)
        if (call) call.it.error = true
      }
      if (call) call.activity = true
    } else if (type === 'ImageView') {
      if (str(item.path))
        this.session.files.push({
          ...loc,
          kind: 'image',
          tool: 'view_image',
          path: resolveFile(this.meta.cwd, item.path),
        })
      if (call) call.activity = true
    } else if (type === 'SubAgentActivity' || type === 'CollabAgentToolCall') {
      const target = str(item.agent_thread_id) || list(item.receiver_thread_ids).join(', ') || str(item.agent_path)
      const existing = call && this.session.agents.find((e) => e.item === call.it.id && e.kind !== 'report')
      if (item.kind === 'completed') {
        // Codex also records the actual agent_message. A lifecycle notification
        // has no body and must not be attributed to a nearby wait or exec call.
        this.agent('complete', target, this.meta.id, '')
      } else if (existing) {
        if (target) existing.to = target
      } else
        this.agent(
          item.kind === 'started' || item.tool === 'spawnAgent' ? 'delegate' : 'message',
          this.meta.id,
          target,
          str(item.agent_path),
          call?.it,
        )
    } else if (type === 'McpToolCall' || type === 'DynamicToolCall') {
      const name = [item.server ?? item.namespace, item.tool].filter(Boolean).join('.')
      if (name && call?.it.name !== name) tally(this.day().tools, name, this.time)
      if (item.success === false || item.result?.isError) {
        this.event('error', name, call?.it)
        if (call) call.it.error = true
      }
    } else if (type === 'WebSearch' || (type === 'Extension' && /web|search/i.test(str(item.kind)))) {
      this.event('web', str(item.query) || str(item.action?.url) || 'web', call?.it)
      if (!call?.it.name.includes('web_search')) tally(this.day().tools, 'web_search', this.time)
    }
  }

  private eventMsg(p: Raw) {
    if (this.inherited) return
    switch (p.type) {
      case 'task_started':
      case 'turn_started': {
        const time = timestamp(p.started_at, this.time)
        this.turn(str(p.turn_id), time, true)
        this.settings(p)
        break
      }
      case 'thread_settings_applied':
        this.settings(obj(p.thread_settings))
        break
      case 'token_count':
        this.tokenCount(p)
        break
      case 'item_completed':
        this.completed(p)
        break
      case 'user_message': {
        if (!this.clock) this.turn(str(p.turn_id))
        const msg = str(p.message)
        if (!this.lastUser || this.session.items[this.lastUser - 1]?.preview !== preview(msg))
          this.pendingUser = { text: msg, time: this.time }
        break
      }
      case 'agent_message':
        this.rememberAnswer(str(p.message))
        break
      case 'task_complete':
      case 'turn_complete':
      case 'turn_aborted': {
        if (this.clock && num(p.duration_ms) && this.time - num(p.duration_ms) > 0)
          this.clock.start = this.time - num(p.duration_ms)
        this.finishTurn(this.time)
        this.meta.state = p.type === 'turn_aborted' ? 'aborted' : p.error ? 'failed' : 'done'
        if (this.meta.state !== 'done')
          this.event('error', str(p.reason ?? p.error?.message) || p.type, undefined, {
            step: this.lastStep?.n ?? this.upcoming,
          })
        break
      }
      case 'error':
        this.event('error', str(p.message) || 'error')
        break
      case 'thread_rolled_back':
      case 'turns_rolled_back': {
        const count = num(p.num_turns ?? p.turns)
        if (!count) break
        const cutoff = this.turnBoundaries.at(-count) ?? 0
        const old = sum(this.parts)
        this.remove(
          this.active.filter((it) => it.id > cutoff && it.category !== 'system' && it.category !== 'tools'),
        )
        this.event('prune', 'rollback × ' + count, undefined, { delta: sum(this.parts) - old, estimated: true })
        this.turnBoundaries.splice(-count)
        this.meta.measured = undefined
        break
      }
      case 'exec_command_end':
        this.completed({ item: { ...p, type: 'CommandExecution', id: p.call_id } })
        break
      case 'patch_apply_end':
        this.completed({ item: { ...p, type: 'FileChange', id: p.call_id } })
        break
      case 'view_image_tool_call':
        this.completed({ item: { ...p, type: 'ImageView', id: p.call_id } })
        break
      case 'mcp_tool_call_end':
        this.completed({ item: { ...p, ...p.invocation, type: 'McpToolCall', id: p.call_id } })
        break
      case 'collab_agent_spawn_end':
      case 'collab_agent_interaction_end': {
        const call = this.calls.get(str(p.call_id))
        const target = str(p.new_thread_id ?? p.receiver_thread_id ?? p.agent_id)
        const existing = call && this.session.agents.find((e) => e.item === call.it.id)
        if (existing && target) existing.to = target
        else if (!existing)
          this.agent(
            p.type === 'collab_agent_spawn_end' ? 'delegate' : 'message',
            this.meta.id,
            target,
            str(p.prompt),
            call?.it,
          )
        break
      }
    }
  }
  ingest(row: Raw, line: number, inherited = false) {
    this.line = line
    this.inherited = inherited
    this.time = timestamp(row.timestamp, this.time || this.source.mtime)
    const p = obj(row.payload)
    if (!inherited) {
      this.meta.updated = Math.max(this.time, this.meta.updated)
      if (!this.meta.started) this.meta.started = this.time
    }
    switch (row.type) {
      case 'session_meta':
        if (!inherited) this.metadata(p)
        break
      case 'response_item':
        this.response(p)
        break
      case 'turn_context':
        if (!inherited) {
          if (this.clock) this.turn(str(p.turn_id))
          this.settings(p)
        }
        break
      case 'token_usage_record':
        this.tokenRecord(p)
        break
      case 'event_msg':
        this.eventMsg(p)
        break
      case 'compacted':
        this.compact(p)
        break
    }
  }
  finish(): Parsed {
    this.inherited = false
    this.finishTurn(this.time)
    this.flushBase()
    const { meta } = this
    if (this.lastStep) this.lastStep.until = this.session.items.length
    meta.started ||= this.source.mtime
    meta.updated ||= meta.started
    meta.project = meta.cwd.split(/[\\/]/).filter(Boolean).at(-1) || meta.cwd || placeholder
    meta.title ||= this.firstUser || meta.agent || meta.agentPath || meta.id
    meta.days = Array.from(this.days.values()).sort((a, b) => a.date.localeCompare(b.date))
    if (!meta.days.length) meta.days.push(emptyDay(dayKey(meta.updated)))
    const total = mergeDays(meta.days)
    meta.usage = total.usage
    meta.billed = total.billed
    meta.timing = total.timing
    meta.parts = this.parts
    meta.current = sum(this.parts)
    if (meta.measured && this.lastMeasuredAt >= 0) {
      const after = this.active.filter((it) => it.id > this.lastMeasuredAt && it.category !== 'assistant')
      meta.current = meta.measured + after.reduce((n, i) => n + i.tokens, 0)
    }
    if (!meta.window) this.warning('noWindow')
    if (!this.hasMeta) this.warning('noMeta')
    meta.errors = this.session.events.filter((e) => e.kind === 'error').length
    if (meta.state === 'running' && Date.now() - meta.updated > 15 * 60 * 1000) meta.state = 'unknown'
    return { session: this.session, bodies: this.bodies }
  }
}
