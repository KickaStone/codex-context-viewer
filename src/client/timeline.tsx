import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChartNoAxesCombined,
  ChevronsRight,
  Dna,
  Maximize2,
  Minus,
  Plus,
  RotateCcw,
} from 'lucide-react'
import { categories, type Category, type Session, type Item, type ContextEvent } from '../core/types'
import { sum } from '../core/metrics'
import { series, axes, highlights, type Point, type Metric } from '../core/timeline'
import { t, fmt, label, clock, signed, full, duration, useApp, color } from './state'
import { Empty, IconButton, Panel, Segment, useWidth, Dot } from './ui'

type Props = {
  session: Session
  selected: number | null
  hover: number | null
  choose: (n: number | null) => void
  onHover: (n: number | null) => void
  inspect: (it: Item) => void
  expandCategory: (cat: Category) => void
}
function flagSymbol(event: ContextEvent) {
  return {
    compact: '↓',
    prune: '↶',
    model: 'M',
    mode: '⇄',
    skill: 'S',
    agent: 'A',
    question: '?',
    error: '!',
    plan: 'P',
    web: 'W',
    inject: '+',
  }[event.kind]
}
const toMetric = (n: number, metric: Metric) =>
  metric === 'duration' ? duration(n) : metric === 'cache' ? Math.round(n) + '%' : fmt(n) + '/s'

// Bound SVG nodes even for thousands of messages. Each category gets one
// compound path, and sub-pixel bands accumulate before being drawn.
function dnaPaths(p: Point, items: Item[], width: number, base: number, scale: number) {
  const factor = (p.total / Math.max(1, sum(p.step.parts))) * scale
  const paths = new Map<Category, string>()
  let seen = 0,
    edge = base
  for (const it of items) {
    if (it.id > p.step.boundary) break
    if (it.removedAt != null && it.removedAt <= p.step.boundary) continue
    seen += it.tokens
    const y = base - Math.round(seen * factor * 2) / 2
    if (y === edge) continue
    paths.set(it.category, (paths.get(it.category) || '') + 'M0 ' + edge + 'h' + width + 'V' + y + 'H0Z')
    edge = y
  }
  return [...paths].map(([cat, d]) => <path key={cat} d={d} fill={color[cat]} data-category={cat} />)
}
const top = 27,
  bottom = 22,
  height = 216,
  left = 42,
  hg = height - top - bottom
const ticks = [0, 0.25, 0.5, 0.75, 1]
function capacityFor(width: number, zoom: number, dna: boolean) {
  return Math.min(dna ? 80 : Infinity, Math.max(3, Math.round(width / zoom)))
}
export function Timeline({ session, selected, hover, choose, onHover, inspect, expandCategory }: Props) {
  const { settings } = useApp()
  const [unit, setUnit] = useState(settings.unit)
  const [mode, setMode] = useState(settings.mode)
  const [metric, setMetric] = useState(settings.metric)
  const [dna, setDna] = useState(false)
  const [adaptive, setAdaptive] = useState(settings.mode === 'delta')
  const [fit, setFit] = useState(session.steps.length >= settings.autoFit && settings.autoFit > 0)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState(0)
  const [ref, w] = useWidth<HTMLDivElement>()
  const svg = useRef<SVGSVGElement>(null)
  const points = useMemo(() => series(session, unit, mode, metric), [session, unit, mode, metric])
  const { largest, smallest, slowest } = useMemo(() => highlights(points), [points])
  const right = metric === 'none' ? 8 : 45,
    plot = Math.max(120, w - left - right)
  const chosen = hover ?? selected
  const idx = chosen ? points.findIndex((p) => p.start <= chosen && p.step.n >= chosen) : points.length - 1
  const maxBars = Math.max(4, Math.floor(plot / 16))
  const capacity = fit ? points.length : capacityFor(maxBars, zoom, dna)
  const position = Math.min(offset, Math.max(0, points.length - capacity))
  const first = Math.max(0, points.length - position - capacity)
  const shown = useMemo(() => points.slice(first, first + capacity), [points, first, capacity])
  const unitWidth = plot / Math.max(shown.length, fit ? 1 : Math.min(8, capacity))
  const { high: hi, low: lo, maxMetric } = useMemo(() => axes(shown, adaptive, metric), [shown, adaptive, metric])
  const base = top + (hg * hi) / (hi + lo)
  const x = (i: number) => left + unitWidth * (i + 0.5)
  const p = points[idx] ?? points.at(-1)
  const lastSelected = useRef<string>('')
  useLayoutEffect(() => {
    const next = [selected, unit, fit, dna].join('/')
    if (next === lastSelected.current) return
    lastSelected.current = next
    if (!selected) return
    const n = points.findIndex((point) => point.start <= selected && point.step.n >= selected)
    if (n >= 0 && (n < first || n >= first + capacity))
      setOffset(Math.max(0, points.length - n - 1 - Math.floor(capacity / 2)))
  }, [selected, unit, fit, dna, points, capacity, first])
  const reset = () => {
    setOffset(0)
    setZoom(1)
    onHover(null)
  }
  const setScale = (z: number, anchor = 0.5) => {
    const next = Math.max(0.15, Math.min(3, z))
    const size = capacityFor(maxBars, next, dna)
    const target = points.length - (first + Math.floor(shown.length * anchor)) - Math.floor(size * (1 - anchor))
    setFit(false)
    setZoom(next)
    setOffset(Math.max(0, Math.min(points.length - size, target)))
  }
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      const delta = e.deltaX || (e.shiftKey ? e.deltaY : 0)
      if (e.ctrlKey || e.metaKey || e.altKey) {
        e.preventDefault()
        const anchor = Math.max(0, Math.min(1, (e.clientX - el.getBoundingClientRect().left - left) / plot))
        setScale((fit ? maxBars / points.length : zoom) * (e.deltaY > 0 ? 0.8 : 1.25), anchor)
      } else if (delta && !fit && points.length > capacity) {
        e.preventDefault()
        setOffset(Math.max(0, Math.min(points.length - capacity, position - Math.sign(delta) * 3)))
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [points, first, shown, capacity, position, plot, zoom, fit, dna])
  const thin = unitWidth < 5
  const width = Math.max(0.1, unitWidth - (thin ? 0 : Math.min(2, unitWidth * 0.13)))
  const path = useMemo(
    () =>
      shown
        .map((point, i) => (i ? 'L' : 'M') + x(i) + ' ' + (top + hg - (point.metric / maxMetric) * hg))
        .join(' '),
    [shown, unitWidth, maxMetric],
  )
  // Keep the heavy chart static during hover. Only the selection outline,
  // active brief and linked browser need to follow the pointer.
  const columns = useMemo(
    () =>
      shown.map((point, i) => {
        let up = 0,
          down = 0
        const marker =
          point.events.find((ev) => ev.kind === 'compact') ||
          point.events.find((ev) => ev.kind === 'error') ||
          point.events[0]
        // A category can lose a few tokens solely due to rounding. Use the same
        // denominator on both sides so that tiny losses stay visually small.
        const movement = Math.max(1, point.positive + point.negative)
        const topScale = adaptive ? (base - top) / movement : hg / (hi + lo)
        const bottomScale = adaptive ? (height - bottom - base) / movement : hg / (hi + lo)
        const nth = unit === 'step' ? point.step.n : point.step.turn
        const textVisible =
          i === 0 ||
          i === shown.length - 1 ||
          (nth % Math.max(1, Math.ceil(38 / unitWidth)) === 0 &&
            unitWidth * i > 32 &&
            unitWidth * (shown.length - i - 1) > 32)
        return (
          <g
            key={point.step.n}
            data-step={point.step.n}
            onMouseEnter={() => onHover(point.step.n)}
            className="column"
          >
            <title>
              {label(unit) +
                ' ' +
                nth +
                ' · ' +
                full(point.total) +
                ' tokens · ' +
                duration(point.ms) +
                (marker ? '\n' + point.events.map((ev) => label(ev.kind) + ' ' + ev.title).join('\n') : '')}
            </title>
            <rect x={x(i) - unitWidth / 2} width={unitWidth} y={0} height={height} fill="transparent" />
            <g transform={'translate(' + (x(i) - width / 2) + ' 0)'}>
              {dna
                ? dnaPaths(point, session.items, width, base, topScale)
                : categories.map((k) => {
                    const v = point.value[k]
                    if (!v) return null
                    const h = Math.abs(v) * (v > 0 ? topScale : bottomScale)
                    const pos = v > 0 ? base - up - h : base + down
                    if (v > 0) up += h
                    else down += h
                    return (
                      <rect
                        key={k}
                        y={pos}
                        width={width}
                        height={Math.max(0.15, h)}
                        fill={color[k]}
                        data-category={k}
                      >
                        <title>{label(unit) + ' ' + nth + ' · ' + label(k) + ' ≈ ' + full(v) + ' tokens'}</title>
                      </rect>
                    )
                  })}
            </g>
            {marker && (!thin || marker.kind === 'compact') && (
              <g>
                <line
                  x1={x(i)}
                  x2={x(i)}
                  y1={17}
                  y2={height - bottom}
                  stroke={color[marker.kind]}
                  strokeDasharray="2 3"
                  pointerEvents="none"
                />
                <rect
                  x={x(i) - 6}
                  width="12"
                  y="4"
                  height="13"
                  rx="3"
                  fill="var(--surface)"
                  stroke={color[marker.kind]}
                />
                <text x={x(i)} y={14} textAnchor="middle" style={{ fill: color[marker.kind], fontWeight: 700 }}>
                  {flagSymbol(marker)}
                </text>
              </g>
            )}
            {textVisible && (
              <text x={x(i)} y={height - 5} textAnchor="middle">
                {nth}
              </text>
            )}
          </g>
        )
      }),
    [shown, unitWidth, width, adaptive, dna, base, hi, lo, unit, session, settings.lang, onHover],
  )

  const controls = (
    <>
      <button
        className={'toggle ' + (dna ? 'on' : '')}
        aria-pressed={dna}
        title={t('按消息顺序绘制', 'Show message order')}
        onClick={() => {
          setDna(!dna)
          setFit(false)
          setMode('total')
          setAdaptive(false)
          reset()
        }}
      >
        <Dna size={13} />
        DNA
      </button>
      <button
        className={'toggle ' + (adaptive ? 'on' : '')}
        aria-pressed={adaptive}
        title={t('按每列独立缩放', 'Scale each stack independently')}
        onClick={() => {
          setAdaptive(!adaptive)
          setDna(false)
        }}
      >
        {t('自适应', 'Scale')}
      </button>
      <button
        className={'toggle ' + (fit ? 'on' : '')}
        aria-pressed={fit}
        onClick={() => {
          setFit(!fit)
          setDna(false)
          reset()
        }}
      >
        <Maximize2 size={11} />
        {t('总览', 'Fit')}
      </button>
      <select
        value={metric}
        aria-label={t('时间线指标', 'Timeline metric')}
        onChange={(e) => setMetric(e.target.value as Metric)}
      >
        <option value="duration">{t('耗时', 'Duration')}</option>
        <option value="speed">{t('输出速度', 'Speed')}</option>
        <option value="cache">{t('缓存命中率', 'Cache')}</option>
        <option value="none">{t('无曲线', 'None')}</option>
      </select>
      <Segment
        value={unit}
        onChange={(v) => {
          setUnit(v)
          reset()
        }}
        options={
          [
            ['step', label('step')],
            ['turn', label('turn')],
          ] as const
        }
      />
      <Segment
        value={mode}
        onChange={(v) => {
          setMode(v)
          setAdaptive(v === 'delta')
          if (v === 'delta') setDna(false)
        }}
        options={
          [
            ['total', t('全量', 'Total')],
            ['delta', t('增量', 'Delta')],
          ] as const
        }
      />
    </>
  )
  return (
    <Panel
      id="timeline"
      className="timeline"
      title={t('上下文时间线', 'Context timeline')}
      icon={ChartNoAxesCombined}
      actions={controls}
    >
      <div ref={ref} className="plot">
        {!shown.length || !p ? (
          <Empty>{t('暂无请求记录', 'No requests yet')}</Empty>
        ) : (
          <>
            <div className="plot-note">
              <span>
                {label(unit)} {unit === 'step' ? p.step.n : p.step.turn}{' '}
                <span className="quiet">/ {points.length}</span>
              </span>
              <span>
                {unit === 'turn' ? t('末步输入', 'Final input') : t('输入', 'Input')}{' '}
                <b>
                  {!p.step.usage.input && '≈'}
                  {fmt(p.total)}
                </b>
              </span>
              <span className={p.delta < 0 ? 'negative' : 'positive'}>{signed(p.delta)}</span>
              {metric !== 'none' && (
                <span className="metric-key">
                  <i />
                  {toMetric(p.metric, metric)}
                </span>
              )}
            </div>
            <svg
              width={w}
              height={height}
              className="chart"
              tabIndex={0}
              role="group"
              ref={svg}
              aria-label={t('上下文时间线，左右键选择', 'Timeline, use left and right arrows')}
              onMouseLeave={() => onHover(null)}
              onClick={(e) => {
                const target = e.target as SVGElement
                const n = Number(target.closest('[data-step]')?.getAttribute('data-step'))
                if (!n) return
                onHover(null)
                choose(selected === n ? null : n)
                const category = target.getAttribute('data-category') as Category | null
                if (selected !== n && category) expandCategory(category)
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault()
                  choose(
                    points[Math.min(points.length - 1, Math.max(0, idx + (e.key === 'ArrowLeft' ? -1 : 1)))].step
                      .n,
                  )
                }
                if (e.key === 'Home') {
                  e.preventDefault()
                  choose(points[0].step.n)
                }
                if (e.key === 'End') {
                  e.preventDefault()
                  choose(points.at(-1)!.step.n)
                }
                if (e.key === 'Escape') {
                  setOffset(0)
                  choose(null)
                }
              }}
            >
              {ticks.map((f) => (
                <g key={f}>
                  <line
                    x1={left}
                    x2={w - right}
                    y1={top + hg * f}
                    y2={top + hg * f}
                    stroke="var(--border)"
                    strokeDasharray="3 3"
                  />
                  <text x={left - 5} y={top + hg * f + 3} textAnchor="end">
                    {adaptive ? Math.round(hi - f * (hi + lo)) + '%' : fmt(hi - f * (hi + lo))}
                  </text>
                  {metric !== 'none' && (
                    <text x={w - right + 5} y={top + hg * f + 3}>
                      {toMetric(maxMetric * (1 - f), metric)}
                    </text>
                  )}
                </g>
              ))}
              {idx >= first && idx < first + shown.length && (
                <rect
                  x={x(idx - first) - unitWidth / 2}
                  width={unitWidth}
                  y={0}
                  height={height}
                  fill="var(--accent-soft)"
                  pointerEvents="none"
                />
              )}
              {columns}
              {lo > 0 && (
                <line x1={left} x2={w - right} y1={base} y2={base} stroke="var(--ink)" pointerEvents="none" />
              )}
              {metric !== 'none' && (
                <g fill="none" pointerEvents="none">
                  <path d={path} stroke="var(--surface)" strokeWidth={3} />
                  <path d={path} stroke="var(--line)" strokeWidth={1.35} />
                </g>
              )}
              {idx >= first && idx < first + shown.length && (
                <rect
                  x={x(idx - first) - width / 2}
                  y={top - 2}
                  width={width}
                  height={hg + 4}
                  fill="none"
                  stroke="var(--ink)"
                  strokeWidth="1.4"
                  rx="2"
                  pointerEvents="none"
                />
              )}
            </svg>
            <div className="plot-footer">
              <IconButton
                icon={Minus}
                size={13}
                title={t('缩小', 'Zoom out')}
                onClick={() => setScale(zoom / 1.4)}
                disabled={fit || zoom <= 0.15}
              />
              <IconButton
                icon={Plus}
                size={13}
                title={t('放大', 'Zoom in')}
                onClick={() => setScale(fit ? 1 : zoom * 1.4)}
                disabled={!fit && zoom >= 3}
              />
              <input
                aria-label={t('横向滚动', 'Timeline position')}
                type="range"
                min={0}
                max={Math.max(0, points.length - capacity)}
                value={Math.max(0, points.length - capacity - position)}
                disabled={points.length <= capacity}
                onChange={(e) => setOffset(points.length - capacity - Number(e.target.value))}
              />
              <span>
                {first + 1}–{first + shown.length} / {points.length}
              </span>
              <IconButton
                icon={ChevronsRight}
                title={t('跳至最新', 'Jump to latest')}
                size={14}
                onClick={() => {
                  setOffset(0)
                  choose(null)
                }}
              />
            </div>
            {points.length > 1 && (
              <div className="highlights">
                {(
                  [
                    [largest, t('最大增长', 'Max growth')],
                    [smallest, t('最大回落', 'Max drop')],
                    [slowest, t('最久', 'Slowest')],
                  ] as const
                ).map(
                  ([point, title], i) =>
                    point && (
                      <button
                        key={i}
                        aria-pressed={selected === point.step.n}
                        onClick={() => choose(point.step.n)}
                      >
                        {title}
                        <small>#{unit === 'turn' ? point.step.turn : point.step.n}</small>
                        <b className={i === 0 ? 'positive' : i === 1 ? 'negative' : ''}>
                          {i < 2 ? signed(point.delta) : duration(point.ms)}
                        </b>
                      </button>
                    ),
                )}
              </div>
            )}
            <Brief
              session={session}
              point={p}
              inspect={inspect}
              choose={choose}
              pinned={!!selected}
              next={points[idx + 1]?.step.n}
            />
          </>
        )}
      </div>
    </Panel>
  )
}

function Brief({
  session,
  point,
  inspect,
  choose,
  pinned,
  next,
}: {
  session: Session
  point: Point
  inspect: Props['inspect']
  choose: Props['choose']
  pinned: boolean
  next?: number
}) {
  const { step, ms, start, events } = point
  const prev = session.steps[start - 2]
  const added = session.items
    .slice(prev?.boundary ?? 0, step.boundary)
    .filter((i) => i.kind === 'result' || i.category === 'user' || i.kind === 'summary' || i.category === 'skill')
  const response = session.items
    .slice(session.steps[start - 1].boundary, step.until)
    .filter((i) => i.kind === 'call' || i.kind === 'answer')
  const user = step.user ? session.items[step.user - 1] : undefined
  const u = point.usage
  const row = (title: string, items: Item[], shade: string) => (
    <div className="brief-row" key={title}>
      <b style={{ color: shade }}>{title}</b>
      <div>
        {items.length
          ? items.map((i) => (
              <button key={i.id} onClick={() => inspect(i)} title={i.preview}>
                <Dot name={i.category} />
                {i.kind === 'call' || i.kind === 'result' ? i.name : i.preview || label(i.kind)}
              </button>
            ))
          : '—'}
      </div>
    </div>
  )
  return (
    <div className="brief">
      <header>
        <IconButton
          icon={ArrowLeft}
          size={13}
          title={t('上一步', 'Previous step')}
          disabled={start === 1}
          onClick={() => choose(start - 1)}
        />
        <strong>
          {t('第', 'Turn ')}
          {step.turn}
          {t(' 轮', '')} · #{start}
          {start !== step.n && '–' + step.n}
        </strong>
        <IconButton
          icon={ArrowRight}
          size={13}
          title={t('下一步', 'Next step')}
          disabled={!next}
          onClick={() => choose(next ?? null)}
        />
        <span>
          {clock(step.time)} · {duration(ms)}
        </span>
        {pinned && (
          <button onClick={() => choose(null)} className="text-btn">
            <RotateCcw size={12} />
            {t('当前', 'Live')}
          </button>
        )}
      </header>
      <div className="actuals">
        {start !== step.n && <span>{t('全轮累计', 'Turn total')}</span>}
        {[
          [t('输入', 'Input'), u.input],
          [t('输出', 'Output'), u.output],
          [t('缓存', 'Cache'), u.cached],
          [t('推理', 'Reasoning'), u.reasoning],
        ].map(([title, v]) => (
          <span key={title}>
            {title} <b>{u.total ? full(Number(v)) : '—'}</b>
          </span>
        ))}
      </div>
      {user && row(t('用户', 'User'), [user], 'var(--green)')}
      {row(t('新增', 'In'), added, 'var(--teal)')}
      {row(t('响应', 'Out'), response, 'var(--accent)')}
      {events.length > 0 && (
        <div className="brief-flags">
          {events.slice(0, 4).map((e, i) => (
            <span key={i} title={e.title}>
              <Dot name={e.kind} />
              {label(e.kind)} {e.delta ? signed(e.delta) : ''}
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
