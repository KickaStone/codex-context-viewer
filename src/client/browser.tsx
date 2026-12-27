import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpen,
  ChevronRight,
  Dna,
  Grid2X2,
  Image as ImageIcon,
  ListFilter,
  Maximize2,
  ArrowDownUp,
  Layers,
} from 'lucide-react'
import { categories, type Category, type Item, type Session } from '../core/types'
import { sum, visibleAt, partsOf } from '../core/metrics'
import { squarify } from '../upstream/treemap'
import { t, label, fmt, full, signed, pct, useApp, sessionPath, useData, color } from './state'
import { categorySlices, Dot, Empty, Failure, IconButton, Loading, Panel, SearchBox, Segment, Strip } from './ui'
import { ItemDetail } from './body'

export type Focus = { category?: Category; item?: number; query?: string; kind?: string }
type Props = {
  session: Session
  selected: number | null
  hover: number | null
  choose: (n: number | null) => void
  focus?: Focus
  inspect: (it: Item) => void
}
export function ItemList({
  items,
  session,
  expand,
  changes,
  focus,
  flat = false,
  positions,
  initial = 50,
}: {
  items: Item[]
  session: Session
  expand: (i: Item) => void
  changes?: Map<number, 'new' | 'gone' | Item>
  focus?: Focus
  flat?: boolean
  positions?: Map<number, number>
  initial?: number
}) {
  const [opened, setOpened] = useState<Set<number>>(new Set(focus?.item ? [focus.item] : []))
  const [count, setCount] = useState(initial)
  const ref = useRef<HTMLDivElement>(null)
  const located = useRef<Focus | undefined>(undefined)
  useEffect(() => {
    if (!focus?.item || located.current === focus) return
    const id = focus.item
    const index = items.findIndex((it) => it.id === id)
    if (index < 0) return
    setCount((c) => Math.max(c, index + 1))
    setOpened((prev) => new Set([...prev, id]))
    const frame = requestAnimationFrame(() => {
      const target = ref.current?.querySelector('[data-item="' + id + '"]')
      if (target) {
        located.current = focus
        target.scrollIntoView({ block: 'nearest' })
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [focus, items])
  if (!items.length) return <Empty>{t('没有匹配的条目', 'No matching items')}</Empty>
  return (
    <div className="item-list" ref={ref}>
      {items.slice(0, count).map((it) => {
        const open = opened.has(it.id)
        const diff = changes?.get(it.id)
        const name =
          it.kind === 'call' ||
          it.kind === 'schema' ||
          it.kind === 'result' ||
          it.kind === 'agent' ||
          it.category === 'inject' ||
          it.category === 'skill'
            ? it.name
            : it.kind === 'reasoning'
              ? label('reasoning')
              : it.kind === 'answer'
                ? label('answers')
                : it.category === 'system'
                  ? it.name
                  : label(it.category)
        return (
          <article
            key={it.id}
            data-item={it.id}
            className={'item ' + (open ? 'open ' : '') + (diff === 'gone' ? 'removed' : '')}
          >
            <div className="item-line">
              <button
                className="item-button"
                aria-expanded={open}
                onClick={() =>
                  setOpened((old) => {
                    const next = new Set(old)
                    if (open) next.delete(it.id)
                    else next.add(it.id)
                    return next
                  })
                }
                title={it.preview}
              >
                <ChevronRight size={13} />
                {flat && <span className="quiet">#{positions?.get(it.id) ?? it.id}</span>}
                <Dot name={it.category} />
                <strong>{name}</strong>
                {it.kind === 'schema' && <em>{it.source}</em>}
                {!!it.images && <ImageIcon size={13} />}
                {it.error && <span className="negative">!</span>}
                <span className="preview">
                  {it.preview ||
                    (it.kind === 'reasoning' || it.kind === 'summary' ? t('无可读摘要', 'No summary') : '')}
                </span>
                {diff && (
                  <small className={diff === 'gone' ? 'negative' : 'positive'}>
                    {diff === 'new' ? '+' : diff === 'gone' ? '−' : t('变更', 'Diff')}
                  </small>
                )}
                {it.inherited && <small>{t('继承', 'Inherited')}</small>}
                {it.restored && <small>{t('恢复', 'Restored')}</small>}
                <span className="quiet">#{it.step}</span>
                <span
                  className="mono"
                  title={it.metered ? t('日志实报输出', 'Reported output') : t('估算', 'Estimated')}
                >
                  {it.metered ? '' : '≈'}
                  {fmt(it.tokens)}
                </span>
              </button>
              <IconButton title={t('查看详情', 'Inspect')} icon={Maximize2} size={12} onClick={() => expand(it)} />
            </div>
            {open && (
              <ItemDetail
                session={session}
                it={it}
                previous={typeof diff === 'object' ? diff : undefined}
                expand={expand}
              />
            )}
          </article>
        )
      })}
      {items.length > count && (
        <button className="more" onClick={() => setCount((c) => c + 100)}>
          {t('加载更多', 'Load more')} · {items.length - count}
        </button>
      )}
    </div>
  )
}
export function compareItems(current: Item[], prev: Item[]) {
  const retained = new Set(current.map((it) => it.id))
  const previousIds = new Set(prev.map((it) => it.id))
  const byKey = new Map<string, Item[]>()
  const lookup = new Map<string, Item>()
  for (const it of prev) {
    if (retained.has(it.id)) continue
    const queue = byKey.get(it.fingerprint) ?? []
    queue.push(it)
    byKey.set(it.fingerprint, queue)
    if (it.category === 'system' || it.kind === 'schema') lookup.set(it.category + ':' + it.name, it)
  }
  const changes = new Map<number, 'new' | 'gone' | Item>()
  for (const it of current) {
    if (previousIds.has(it.id)) continue
    const same = byKey.get(it.fingerprint)?.pop()
    if (same) continue
    const before = lookup.get(it.category + ':' + it.name)
    changes.set(it.id, before ?? 'new')
  }
  const removed = [...byKey.values()].flat()
  for (const it of removed) changes.set(it.id, 'gone')
  return { changes, removed }
}
function Treemap({ items, open }: { items: Item[]; open: (it: Item) => void }) {
  const boxes = squarify(
    items
      .slice()
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 120),
    { x: 0, y: 0, w: 600, h: 280 },
  )
  return (
    <div className="treemap">
      {boxes.map(({ item, rect }, i) => {
        const text = item.name + ' · ' + fmt(item.tokens)
        return (
          <button
            key={item.id}
            title={label(item.category) + ' · ' + text}
            aria-label={text}
            onClick={() => open(item)}
            style={{
              left: rect.x / 6 + '%',
              top: rect.y / 2.8 + '%',
              width: rect.w / 6 + '%',
              height: rect.h / 2.8 + '%',
              background:
                'color-mix(in srgb, ' + color[item.category] + ' ' + (68 - (i % 4) * 9) + '%, var(--surface))',
            }}
          >
            {rect.w > 52 && rect.h > 22 && <span>{text}</span>}
          </button>
        )
      })}
    </div>
  )
}
export function ContextBrowser({ session, selected, hover, choose, focus, inspect }: Props) {
  const { settings } = useApp()
  const [base, setBase] = useState(settings.baseline)
  const [view, setView] = useState<'total' | 'delta'>('total')
  const [flat, setFlat] = useState(false)
  const [map, setMap] = useState(false)
  const [expanded, setExpanded] = useState<Set<Category>>(new Set())
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState(settings.sort)
  const [reverse, setReverse] = useState(true)
  const value = hover ?? selected
  const options = useMemo(
    () =>
      session.steps
        .slice()
        .reverse()
        .map((s) => (
          <option value={s.n} key={s.n}>
            #{s.n} · {t('第', 'T')}
            {s.turn}
            {t(' 轮', '')}
          </option>
        )),
    [session.steps, settings.lang],
  )
  const step = value ? session.steps[value - 1] : undefined
  const boundary = step?.boundary ?? Infinity
  const baseline =
    base === 'step'
      ? session.steps[(value ?? session.steps.length + 1) - 2]
      : session.steps.findLast((s) => s.turn < (step?.turn ?? session.meta.turns))
  const current = useMemo(() => visibleAt(session.items, boundary), [session, boundary])
  const prev = useMemo(() => (baseline ? visibleAt(session.items, baseline.boundary) : []), [session, baseline])
  const { removed, changes } = useMemo(() => compareItems(current, prev), [current, prev])
  const parts = useMemo(() => partsOf(current), [current])
  const before = useMemo(() => partsOf(prev), [prev])
  const total = sum(parts)
  const positions = useMemo(() => new Map(current.map((it, i) => [it.id, i + 1])), [current])
  const hasDelta = view === 'delta'
  useEffect(() => {
    if (!focus) return
    setFlat(false)
    setMap(false)
    setView('total')
    setKind(focus.kind || 'all')
    setQuery(focus.query || '')
    setSearch(focus.query || '')
    if (focus.category) setExpanded(new Set([focus.category]))
  }, [focus])
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 180)
    return () => clearTimeout(timer)
  }, [query])
  const {
    data: results,
    error,
    retry,
  } = useData<number[]>(
    search ? sessionPath(session.meta.id) + '/search?q=' + encodeURIComponent(search) : undefined,
    session.meta.revision,
  )
  const matches = useMemo(() => new Set(results), [results])
  const all = hasDelta ? [...current.filter((i) => changes.has(i.id)), ...removed] : current
  const filtered = all.filter((it) => !search || matches.has(it.id))
  const sortItems = (a: Item, b: Item) =>
    sort === 'size'
      ? b.tokens - a.tokens
      : sort === 'name'
        ? a.name.localeCompare(b.name)
        : reverse
          ? b.id - a.id
          : a.id - b.id
  const items = filtered.filter((it) => kind === 'all' || it.kind === kind).sort(sortItems)
  const actual = step ? step.usage.input : session.meta.measured
  const toggle = (category: Category) => {
    if (flat) setFlat(false)
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(category) && !flat) next.delete(category)
      else next.add(category)
      return next
    })
  }
  const actions = (
    <>
      <button
        className={'toggle ' + (flat ? 'on' : '')}
        onClick={() => {
          setFlat(!flat)
          setSort('time')
          setReverse(true)
        }}
      >
        <Dna size={13} />
        DNA
      </button>
      <select
        aria-label={t('选择步骤', 'Select step')}
        value={value || ''}
        onChange={(e) => choose(Number(e.target.value) || null)}
      >
        <option value="">{t('当前', 'Current')}</option>
        {options}
      </select>
      <Segment
        value={base}
        options={
          [
            ['step', t('比前步', 'vs step')],
            ['turn', t('比前轮', 'vs turn')],
          ] as const
        }
        onChange={setBase}
      />
      <Segment
        value={view}
        options={
          [
            ['total', t('全量', 'Total')],
            ['delta', t('增量', 'Delta')],
          ] as const
        }
        onChange={setView}
      />
    </>
  )
  return (
    <Panel
      className="browser"
      id="browser"
      title={t('上下文浏览器', 'Context browser')}
      icon={BookOpen}
      actions={actions}
    >
      <div className="browser-top">
        <div className="browser-summary">
          <b>
            {step
              ? '#' + step.n + ' · ' + t('请求输入', 'Prompt')
              : t('当前 · 下一次请求', 'Current · next request')}
          </b>
          <span>
            {t('可见估算', 'Visible')} ≈ {fmt(total)}
          </span>
          <span title={t('最近一次 Codex 计量', 'Latest Codex measurement')}>
            {step ? t('实报输入', 'Input') : t('最近实报', 'Measured')} <b>{actual ? fmt(actual) : '—'}</b>
          </span>
        </div>
        <div className="browser-strip">
          {flat ? (
            <div className="strip dna-strip">
              {current.map((it) => (
                <button
                  key={it.id}
                  title={it.name + ' · ' + full(it.tokens)}
                  style={{ width: (it.tokens / Math.max(total, 1)) * 100 + '%', background: color[it.category] }}
                  onClick={() => inspect(it)}
                />
              ))}
            </div>
          ) : (
            <Strip slices={categorySlices(parts)} onPick={(cat) => toggle(cat as Category)} />
          )}
          <IconButton
            title={t('矩形树图 · 最大 120 项', 'Treemap · top 120')}
            icon={Grid2X2}
            active={map}
            onClick={() => setMap(!map)}
            size={15}
          />
        </div>
        {map && <Treemap items={items} open={inspect} />}
        <div className="browser-filter">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder={t('搜索消息、参数和工具结果', 'Search messages, arguments and results')}
          />
          <select
            value={sort}
            aria-label={t('条目排序', 'Item sort')}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="time">{t('时间', 'Time')}</option>
            <option value="size">{t('大小', 'Size')}</option>
            <option value="name">{t('名称', 'Name')}</option>
          </select>
          <IconButton
            title={reverse ? t('改为最早优先', 'Oldest first') : t('改为最新优先', 'Newest first')}
            icon={ArrowDownUp}
            onClick={() => {
              setSort('time')
              setReverse(!reverse)
            }}
          />
        </div>
        {(flat || expanded.has('assistant') || kind !== 'all') && (
          <div className="chips mini">
            <ListFilter size={13} />
            {['all', 'reasoning', 'call', 'answer', 'result'].map((k) => (
              <button
                key={k}
                className={kind === k ? 'active' : ''}
                onClick={() => setKind(kind === k ? 'all' : k)}
              >
                {k === 'answer' ? label('answers') : label(k)}{' '}
                {k === 'all' ? filtered.length : filtered.filter((i) => i.kind === k).length}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="browser-scroll">
        {error ? (
          <Failure error={error} retry={retry} />
        ) : search && !results ? (
          <Loading />
        ) : !items.length ? (
          <Empty>
            {hasDelta && !all.length
              ? t('与基线相比没有变化', 'No changes since baseline')
              : t('没有匹配的条目', 'No matching items')}
          </Empty>
        ) : flat ? (
          <ItemList
            items={items}
            session={session}
            positions={positions}
            flat
            expand={inspect}
            changes={changes}
            focus={focus}
          />
        ) : (
          categories.map((cat) => {
            const group = items.filter((i) => i.category === cat)
            if (!group.length && (hasDelta || search || kind !== 'all')) return null
            const open = expanded.has(cat)
            const diff = parts[cat] - before[cat]
            const delta =
              current.filter((i) => i.category === cat).length - prev.filter((i) => i.category === cat).length
            return (
              <div
                key={cat}
                className={'category ' + (open ? 'expanded' : '')}
                style={{ '--cat': color[cat] } as React.CSSProperties}
              >
                <button
                  className="category-name"
                  disabled={!group.length}
                  aria-expanded={open}
                  onClick={() => toggle(cat)}
                >
                  <ChevronRight size={14} />
                  <Dot name={cat} />
                  <b>{label(cat)}</b>
                  <span>
                    {group.length} {t('项', 'items')}
                  </span>
                  {!!delta && !!prev.length && <em className={delta > 0 ? 'up' : 'down'}>{signed(delta)}</em>}
                  <i className="space" />
                  {!!diff && !!prev.length && <em className={diff > 0 ? 'up' : 'down'}>{signed(diff)}</em>}
                  <span>≈{fmt(parts[cat])}</span>
                  <span className="share">{pct(parts[cat], total, 0)}</span>
                </button>
                {open && (
                  <ItemList items={group} session={session} expand={inspect} changes={changes} focus={focus} />
                )}
              </div>
            )
          })
        )}
      </div>
      <footer className="browser-caption">
        <Layers size={13} />
        {t('可见条目', 'Visible items')} {current.length} · {t('比较基线', 'Baseline')}{' '}
        {baseline ? '#' + baseline.n : '—'} <span className="space" />
        {removed.length > 0 && (
          <span>
            {t('移除', 'Removed')} {removed.length} ·{' '}
          </span>
        )}
        {t('分类为估算', 'Estimated shares')}
      </footer>
    </Panel>
  )
}
