import { test } from 'node:test'
import assert from 'node:assert/strict'
import { series, axes, highlights } from '../src/core/timeline'
import { demoData } from '../src/server/demo'
import { add, emptyUsage, sum } from '../src/core/metrics'

const { session } = demoData()[0]
test('turn chart shows the last prompt and sums the usage of all requests', () => {
  const points = series(session, 'turn', 'total', 'cache')
  assert.equal(points.length, session.meta.turns)
  let prev = 0
  for (const p of points) {
    const steps = session.steps.filter((s) => s.turn === p.step.turn)
    assert.equal(p.total, steps.at(-1)?.usage.input)
    assert.equal(p.start, steps[0].n)
    assert.deepEqual(
      p.usage,
      steps.reduce((acc, s) => add(acc, s.usage), emptyUsage()),
    )
    assert.equal(p.metric, (p.usage.cached / p.usage.input) * 100)
    assert.equal(p.delta, p.total - prev)
    prev = p.total
  }
  assert.deepEqual(
    points.reduce((acc, p) => add(acc, p.usage), emptyUsage()),
    session.meta.usage,
  )
})
test('adaptive signed stacks use equal space for increases and decreases', () => {
  const points = series(session, 'step', 'delta', 'cache')
  const { largest, smallest, slowest } = highlights(points)
  assert.ok(largest && largest.start > 1)
  assert.equal(smallest?.start, 35)
  assert.equal(slowest?.ms, Math.max(...points.map((p) => p.ms)))
  assert.deepEqual(axes(points, true, 'cache'), { high: 100, low: 100, maxMetric: 100 })
  assert.deepEqual(axes(points.slice(0, 1), true, 'cache'), { high: 100, low: 0, maxMetric: 100 })
  for (const p of points) {
    assert.equal(p.positive - p.negative, p.delta)
    assert.equal(sum(p.value), p.delta)
  }
})
test('empty timelines and busy timelines have finite axes', () => {
  assert.deepEqual(axes([], false, 'speed'), { high: 1, low: 0, maxMetric: 1 })
  assert.deepEqual(highlights([]), { smallest: undefined, largest: undefined, slowest: undefined })
  const item = series(session, 'step', 'total', 'speed')[0]
  assert.equal(axes(Array(160000).fill(item), false, 'speed').high, item.total)
})
