import { add, deltaOf, emptyParts, emptyUsage, scaleParts, sum } from './metrics'
import type { ContextEvent, Parts, Session, Step, Usage } from './types'

export type Metric = 'duration' | 'cache' | 'speed' | 'none'
export interface Point {
  step: Step
  start: number
  value: Parts
  total: number
  delta: number
  metric: number
  events: ContextEvent[]
  ms: number
  usage: Usage
  positive: number
  negative: number
}

// A turn has many measured requests. Its last prompt is the plotted snapshot,
// while the usage counters in the brief sum *all* requests within the turn.
export function series(session: Session, unit: 'step' | 'turn', mode: 'total' | 'delta', metric: Metric): Point[] {
  const grouped: Step[][] = []
  for (const step of session.steps) {
    if (unit === 'turn' && grouped.at(-1)?.[0].turn === step.turn) grouped.at(-1)!.push(step)
    else grouped.push([step])
  }
  let prev = emptyParts(),
    previousTotal = 0
  const flags = new Map<number, ContextEvent[]>()
  for (const event of session.events) {
    if (event.kind === 'inject') continue
    if (!flags.has(event.step)) flags.set(event.step, [])
    flags.get(event.step)!.push(event)
  }
  return grouped.map((group) => {
    const step = group.at(-1)!
    const total = step.usage.input || sum(step.parts)
    const parts = scaleParts(step.parts, total)
    const value = mode === 'delta' ? deltaOf(parts, prev) : parts
    const ms = group.reduce((a, s) => a + Math.max(0, s.end - s.start), 0)
    const usage = group.reduce((acc, s) => add(acc, s.usage), emptyUsage())
    const second =
      metric === 'cache'
        ? (usage.cached / Math.max(1, usage.input)) * 100
        : metric === 'speed'
          ? (usage.output / Math.max(1, ms)) * 1000
          : ms
    const events = group.flatMap((s) => flags.get(s.n) || [])
    const delta = total - previousTotal
    const positive = Object.values(value).reduce((a, n) => a + Math.max(n, 0), 0)
    const negative = Object.values(value).reduce((a, n) => a + Math.max(-n, 0), 0)
    prev = parts
    previousTotal = total
    return { step, start: group[0].n, value, total, delta, metric: second, ms, events, usage, positive, negative }
  })
}

export function axes(points: Point[], adaptive: boolean, metric: Metric) {
  let high = 0,
    low = 0,
    maxMetric = 1
  for (const p of points) {
    high = Math.max(high, p.positive)
    low = Math.max(low, p.negative)
    maxMetric = Math.max(maxMetric, p.metric)
  }
  if (adaptive) {
    high = high ? 100 : 0
    low = low ? 100 : 0
  }
  if (!low && !high) high = adaptive ? 100 : 1
  if (metric === 'cache') maxMetric = 100
  return { high, low, maxMetric }
}

export function highlights(points: Point[]) {
  let largest: Point | undefined, smallest: Point | undefined, slowest: Point | undefined
  for (const point of points) {
    if (point.start !== 1 && point.delta > (largest?.delta ?? 0)) largest = point
    if (point.delta < (smallest?.delta ?? 0)) smallest = point
    if (point.ms > (slowest?.ms ?? 0)) slowest = point
  }
  return { largest, smallest, slowest }
}
