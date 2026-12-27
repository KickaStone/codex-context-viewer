import type { Timing } from './types'
import { emptyTiming } from './metrics'

type Phase = keyof Timing
type Span = { kind: Phase; start: number; end: number }
// Resolve overlapping item spans once. Parallel tools must not make a turn
// longer than its measured wall time.
export class TurnClock {
  private spans: Span[] = []
  start = 0
  cursor = 0
  constructor(start: number) {
    this.start = this.cursor = start
  }
  span(kind: Phase, start: number, end: number) {
    if (!start || end <= start) return
    this.spans.push({ kind, start, end })
  }
  finish(end: number) {
    const timing = emptyTiming()
    const events: { t: number; kind: Phase; delta: number }[] = []
    for (const span of this.spans) {
      const a = Math.max(span.start, this.start),
        b = Math.min(end, span.end)
      if (a >= b) continue
      events.push({ t: a, kind: span.kind, delta: 1 }, { t: b, kind: span.kind, delta: -1 })
    }
    events.sort((a, b) => a.t - b.t)
    const active = emptyTiming()
    let prev = this.start
    for (const ev of events) {
      const phase: Phase = active.tools
        ? 'tools'
        : active.reasoning
          ? 'reasoning'
          : active.answer
            ? 'answer'
            : active.wait
              ? 'wait'
              : 'other'
      timing[phase] += ev.t - prev
      active[ev.kind] += ev.delta
      prev = ev.t
    }
    timing.other += Math.max(0, end - prev)
    return timing
  }
}
