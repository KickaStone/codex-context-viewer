export const categories = ['system', 'tools', 'user', 'inject', 'skill', 'assistant', 'tool'] as const
export type Category = (typeof categories)[number]
export type Parts = Record<Category, number>
export const billedKeys = [
  'system',
  'tools',
  'user',
  'inject',
  'skill',
  'calls',
  'reasoning',
  'answers',
  'other',
] as const
export type Billed = Record<(typeof billedKeys)[number], number>
export type Usage = {
  input: number
  cached: number
  write: number
  output: number
  reasoning: number
  total: number
}
export type Timing = { wait: number; reasoning: number; answer: number; tools: number; other: number }
export type Tally = { name: string; count: number; time: number }
export type ModelUsage = Usage & { model: string; long: boolean }
export interface Day {
  date: string
  turns: number
  steps: number
  usage: Usage
  billed: Billed
  timing: Timing
  tools: Tally[]
  skills: Tally[]
  programs: Tally[]
  byModel: ModelUsage[]
}

export type State = 'running' | 'done' | 'aborted' | 'failed' | 'unknown'
export type ItemKind = 'message' | 'call' | 'result' | 'reasoning' | 'answer' | 'schema' | 'summary' | 'agent'
export interface Item {
  id: number
  line: number
  time: number
  turn: number
  step: number
  category: Category
  kind: ItemKind
  name: string
  preview: string
  tokens: number
  metered?: boolean
  images?: number
  bytes: number
  source?: string
  phase?: string
  pair?: number
  error?: boolean
  // A boundary is the number of items consumed, before the first output of a step.
  removedAt?: number
  restored?: boolean
  inherited?: boolean
  fingerprint: string
}
export interface Attachment {
  type: 'image' | 'file'
  name: string
  bytes?: number
  data?: string
}
export interface Body {
  text: string
  attachments?: Attachment[]
}

export interface Step {
  n: number
  turn: number
  time: number
  start: number
  end: number
  boundary: number
  until: number
  parts: Parts
  usage: Usage
  window?: number
  model: string
  source: 'record' | 'count' | 'estimate'
  compact?: boolean
  user?: number
  answer?: number
  calls: number[]
  delta: number
}
export type EventKind =
  'inject' | 'skill' | 'compact' | 'prune' | 'model' | 'mode' | 'agent' | 'plan' | 'error' | 'question' | 'web'
export interface ContextEvent {
  time: number
  turn: number
  step: number
  line: number
  kind: EventKind
  title: string
  item?: number
  delta?: number
  estimated?: boolean
}
export interface Command {
  time: number
  step: number
  turn: number
  text: string
  fullCommand?: number
  cwd: string
  programs: string[]
  status: State
  exit?: number
  duration?: number
  item?: number
  body: number
  source: string
}
export type Operation = 'read' | 'write' | 'search' | 'image'
export interface FileOp {
  time: number
  turn: number
  step: number
  path: string
  kind: Operation
  tool: string
  added?: number
  removed?: number
  hits?: number
  item?: number
  command?: number
  inferred?: boolean
  error?: boolean
  body?: number
}
export interface AgentEvent {
  time: number
  kind: 'delegate' | 'message' | 'report' | 'wait' | 'stop' | 'complete'
  step: number
  turn: number
  from: string
  to: string
  text: string
  item?: number
  fingerprint?: string
  line: number
}
export interface Limit {
  name: string
  used: number
  minutes?: number
  resets?: number
}
export interface Summary {
  id: string
  title: string
  project: string
  cwd: string
  archived: boolean
  format: string
  revision: string
  version?: string
  model: string
  effort?: string
  provider?: string
  mode?: string
  branch?: string
  origin?: string
  permissions?: string
  parent?: string
  fork?: string
  agent?: string
  agentPath?: string
  role?: string
  started: number
  updated: number
  state: State
  turns: number
  steps: number
  userCount: number
  answers: number
  compactions: number
  errors: number
  lastUser: string
  window?: number
  current: number
  measured?: number
  parts: Parts
  usage: Usage
  timing: Timing
  billed: Billed
  days: Day[]
  warnings: string[]
}
export interface Session {
  meta: Summary
  steps: Step[]
  items: Item[]
  events: ContextEvent[]
  commands: Command[]
  files: FileOp[]
  agents: AgentEvent[]
  limits: Limit[]
}
export interface Parsed {
  session: Session
  bodies: Map<number, Body>
}
export interface Catalog {
  revision: number
  sessions: Summary[]
  total: number
  pending: number
  errors: number
  demo: boolean
  current?: string
}
export interface Fleet {
  members: Array<{
    id: string
    events: AgentEvent[]
    steps: Pick<Step, 'start' | 'end' | 'delta' | 'n'>[]
    last?: string
    lastId?: number
    lastFp?: string
    first?: string
  }>
}
export type Prices = Record<
  string,
  { input: number; cached: number; output: number; write?: number; long?: boolean }
>
