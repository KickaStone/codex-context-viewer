import {
  categories,
  type Billed,
  type Day,
  type Item,
  type Parts,
  type Prices,
  type Tally,
  type Timing,
  type Usage,
} from './types'

export const emptyUsage = (): Usage => ({ input: 0, cached: 0, write: 0, output: 0, reasoning: 0, total: 0 })
export const emptyParts = (): Parts => ({
  system: 0,
  tools: 0,
  user: 0,
  inject: 0,
  skill: 0,
  assistant: 0,
  tool: 0,
})
export const emptyTiming = (): Timing => ({ wait: 0, reasoning: 0, answer: 0, tools: 0, other: 0 })
export const emptyBill = (): Billed => ({
  system: 0,
  tools: 0,
  user: 0,
  inject: 0,
  skill: 0,
  calls: 0,
  reasoning: 0,
  answers: 0,
  other: 0,
})
export const emptyDay = (date: string): Day => ({
  date,
  turns: 0,
  steps: 0,
  usage: emptyUsage(),
  timing: emptyTiming(),
  billed: emptyBill(),
  tools: [],
  programs: [],
  skills: [],
  byModel: [],
})
export function sum(data: Record<string, number>) {
  return Object.values(data).reduce((a, b) => a + b, 0)
}
export function add<T extends Record<string, number>>(to: T, values: T) {
  for (const key of Object.keys(to) as (keyof T)[]) to[key] = (to[key] + values[key]) as T[keyof T]
  return to
}
export function tally(list: Tally[], name: string, time: number, count = 1) {
  if (!name) return
  const row = list.find((r) => r.name === name)
  if (row) {
    row.time = Math.max(row.time, time)
    row.count += count
  } else list.push({ name, count, time })
}
export function mergeDays(days: Day[]) {
  const total = emptyDay('')
  for (const day of days) {
    total.turns += day.turns
    total.steps += day.steps
    add(total.usage, day.usage)
    add(total.timing, day.timing)
    add(total.billed, day.billed)
    for (const key of ['skills', 'tools', 'programs'] as const)
      for (const item of day[key]) tally(total[key], item.name, item.time, item.count)
    for (const { model, long, ...usage } of day.byModel) {
      const existing = total.byModel.find((m) => m.model === model && m.long === long)
      if (existing) Object.assign(existing, add(usage, existing))
      else total.byModel.push({ model, long, ...usage })
    }
  }
  for (const key of ['skills', 'tools', 'programs'] as const)
    total[key].sort((a, b) => b.count - a.count || b.time - a.time)
  return total
}
export function dayKey(time: number) {
  const date = new Date(time)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}
export function shiftDay(key: string, n: number) {
  const date = new Date(key + 'T12:00:00')
  date.setDate(date.getDate() + n)
  return dayKey(date.getTime())
}
export function visibleAt(items: Item[], boundary: number) {
  return items.filter((it) => it.id <= boundary && (it.removedAt == null || it.removedAt > boundary))
}
export function partsOf(items: Item[]) {
  const result = emptyParts()
  for (const it of items) result[it.category] += it.tokens
  return result
}
// Largest remainder allocation keeps chart totals equal to the source even after rounding.
export function allocate<T extends Record<string, number>>(weights: T, total: number): T {
  const size = sum(weights)
  const factor = size === 0 ? 0 : total / size
  const entries = Object.entries(weights).map(([key, value]) => ({ key, scaled: value * factor }))
  const result = Object.fromEntries(entries.map((e) => [e.key, Math.floor(e.scaled)]))
  const rest = total - sum(result)
  entries.sort((a, b) => (b.scaled % 1) - (a.scaled % 1))
  if (size) for (const { key } of entries.slice(0, rest)) result[key]++
  return result as T
}
export function scaleParts(parts: Parts, total: number): Parts {
  return allocate(parts, total)
}
export function billedKey(it: Item): keyof Billed {
  if (it.category === 'tool' || it.kind === 'call') return 'calls'
  if (it.category === 'assistant') return it.kind === 'reasoning' ? 'reasoning' : 'answers'
  return it.category
}
export function bill(weights: Billed, usage: Usage, generated: Billed) {
  const parts = allocate(weights, usage.input)
  const nonThinking = Math.max(0, usage.output - usage.reasoning)
  const calls =
    generated.calls + generated.answers === 0
      ? 0
      : Math.round((nonThinking * generated.calls) / (generated.calls + generated.answers))
  parts.calls += calls
  parts.reasoning += Math.min(usage.reasoning, usage.output)
  if (generated.answers) parts.answers += nonThinking - calls
  parts.other += Math.max(0, usage.total - sum(parts))
  return parts
}
export function costOf(day: Day, prices: Prices) {
  let total = 0,
    covered = 0
  for (const m of day.byModel) {
    const rate = Object.hasOwn(prices, m.model) ? prices[m.model] : null
    if (!rate) continue
    const long = rate.long && m.long
    const input =
      (m.input - m.cached - m.write) * rate.input + m.cached * rate.cached + m.write * (rate.write ?? rate.input)
    total += (input * (long ? 2 : 1) + m.output * rate.output * (long ? 1.5 : 1)) / 1e6
    covered += m.total
  }
  return { value: covered ? total : null, covered, missing: day.usage.total - covered }
}
export function deltaOf(next: Parts, prev: Parts) {
  const diff = emptyParts()
  for (const cat of categories) diff[cat] = next[cat] - prev[cat]
  return diff
}
export const unique = <T>(list: T[]) => Array.from(new Set(list))
