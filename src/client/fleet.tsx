import { useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesColumn,
  ClipboardList,
  MessagesSquare,
  Network,
  Orbit,
  Radio,
  Users,
} from 'lucide-react'
import { sum, unique } from '../core/metrics'
import type { AgentEvent, Body, Fleet, Session, Summary } from '../core/types'
import {
  t,
  clock,
  dateText,
  duration,
  familyOf,
  fmt,
  full,
  label,
  pct,
  sessionPath,
  useApp,
  useData,
} from './state'
import { categorySlices, Dot, Empty, Failure, Fold, Loading, Panel, SearchBox, Segment, Strip } from './ui'
import { TextView } from './body'
const palette = ['#3866eb', '#19b779', '#9157df', '#e89c28', '#34aabd', '#d94685', '#7766de', '#b89934']
const agentName = (m: Summary) =>
  m.agent || m.agentPath?.split('/').at(-1) || (m.parent ? m.title : t('主控', 'Main'))
type Event = AgentEvent & { source: string; key: string }
type Row = { m: Summary; name: string; shade: string; member?: Fleet['members'][number] }
function fleetData(family: Summary[], fleet: Fleet) {
  const byName = new Map<string, string>()
  const rows = family.map((m, i) => {
    const name = agentName(m)
    for (const key of [
      m.id,
      name,
      m.agentPath,
      m.agent,
      m.parent ? undefined : '/root',
      m.parent ? undefined : 'root',
    ])
      if (key) byName.set(key, m.id)
    return { m, name, shade: palette[i % palette.length], member: fleet.members.find((r) => r.id === m.id) }
  })
  const events: Event[] = []
  for (const { member } of rows) {
    if (!member) continue
    for (const e of member.events) {
      const from = byName.get(e.from) || e.from || member.id
      const to = byName.get(e.to) || e.to
      const duplicate = events.findLast(
        (other) =>
          other.kind === e.kind &&
          other.source !== member.id &&
          other.from === from &&
          other.to === to &&
          other.text === e.text &&
          Math.abs(other.time - e.time) < 10000,
      )
      if (!duplicate)
        events.push({ ...e, from, to, source: member.id, key: member.id + '-' + e.line + '-' + events.length })
    }
  }
  events.sort((a, b) => a.time - b.time)
  return { rows, events }
}
function bucketsFor(rows: Row[]) {
  const steps = rows
    .flatMap((r) => (r.member?.steps || []).map((s) => ({ ...s, id: r.m.id })))
    .sort((a, b) => a.start - b.start)
  let activeMs = 0,
    end = 0
  const starts = steps.map((s) => {
    const from = Math.max(s.start, end)
    const x = Math.max(0, activeMs - Math.max(0, end - s.start))
    activeMs += Math.max(0, s.end - from)
    end = Math.max(end, s.end)
    return x
  })
  const size = Math.max(60000, Math.ceil(activeMs / 60000 / 80) * 60000)
  const count = Math.max(1, Math.ceil(activeMs / size))
  const bins = Array.from({ length: count }, () => new Map<string, number>())
  for (const [i, s] of steps.entries()) {
    const bin = bins[Math.min(count - 1, Math.floor(starts[i] / size))]
    bin.set(s.id, (bin.get(s.id) || 0) + Math.max(s.delta, 0))
  }
  const max = Math.max(1, ...bins.map((b) => [...b.values()].reduce((a, v) => a + v, 0)))
  return { bins, size, max, activeMs }
}
function FleetChart({ rows, select, current }: { rows: Row[]; select: (id: string) => void; current: string }) {
  const [hover, set] = useState<number | null>(null)
  const [pin, setPin] = useState<number | null>(null)
  const { bins, size, max, activeMs } = useMemo(() => bucketsFor(rows), [rows])
  const index = hover ?? pin
  const currentBin = index == null ? null : bins[index]
  const vals = rows.map((r) => (currentBin ? currentBin.get(r.m.id) || 0 : r.m.usage.total))
  const all = vals.reduce((a, b) => a + b, 0)
  return (
    <Panel
      title={t('上下文新增与用量', 'Context growth & usage')}
      icon={ChartNoAxesColumn}
      actions={
        <span>
          {t('活跃', 'Active')} {duration(activeMs)} · {duration(size)} / {t('列', 'bin')}
        </span>
      }
    >
      <div className="fleet-chart">
        <div>
          <div className="chart-description">
            <b>{t('新增输入', 'Added input')}</b>{' '}
            <span>{t('按活跃时间合并，已排除压缩回落', 'Active time, decreases excluded')}</span>
          </div>
          <div className="bins" onMouseLeave={() => set(null)}>
            {bins.map((b, i) => (
              <button
                key={i}
                onMouseEnter={() => set(i)}
                onClick={() => setPin(pin === i ? null : i)}
                className={index === i ? 'pinned' : ''}
                title={duration(i * size) + ' · ' + full([...b.values()].reduce((a, b) => a + b, 0)) + ' tokens'}
              >
                {rows.map((r) => (
                  <i
                    key={r.m.id}
                    style={{
                      height: pct(b.get(r.m.id) || 0, max, 4),
                      background: r.shade,
                      opacity: current && current !== r.m.id ? 0.35 : 1,
                    }}
                  />
                ))}
              </button>
            ))}
          </div>
          <div className="axis">
            <span>0</span>
            <span>{duration(activeMs / 2)}</span>
            <span>{duration(activeMs)}</span>
          </div>
        </div>
        <div className="legend-usage">
          <div>
            <b>{currentBin ? t('该时段新增', 'Added in bin') : t('总 Token 用量', 'Total tokens')}</b>
            <strong>{fmt(all)}</strong>
          </div>
          <div className="scroll">
            {rows.map((r, i) => (
              <button className={current === r.m.id ? 'active' : ''} key={r.m.id} onClick={() => select(r.m.id)}>
                <Dot shade={r.shade} />
                <b>{r.name}</b>
                <span>
                  <i style={{ width: pct(vals[i], Math.max(...vals, 1)), background: r.shade }} />
                </span>
                <code>{fmt(vals[i])}</code>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Panel>
  )
}
function Tree({
  rows,
  active,
  pick,
  id,
}: {
  rows: Row[]
  active: string
  pick: (id: string) => void
  id: string
}) {
  const { navigate } = useApp()
  const map = new Set(rows.map((r) => r.m.id))
  const seen = new Set<string>()
  const subtree = (r: Row, depth = 0): React.ReactNode => {
    const { m, shade, name } = r
    if (seen.has(m.id) || depth > 32) return null
    seen.add(m.id)
    const children = rows.filter((x) => x.m.parent === m.id)
    return (
      <li key={m.id}>
        <article
          className={'agent-node ' + (active === m.id ? 'chosen' : '')}
          style={{ '--node': shade } as React.CSSProperties}
        >
          <button onClick={() => pick(m.id)} title={m.title}>
            <div>
              <i className={'status-dot ' + m.state} />
              <b>{name}</b>
              {id === m.id && <em>{t('当前', 'Current')}</em>}
            </div>
            <span>{m.model}</span>
            <strong>{fmt(m.usage.total)} tokens</strong>
            <Strip
              slices={categorySlices(m.parts)}
              limit={m.current && m.window ? (sum(m.parts) * m.window) / m.current : undefined}
              height={6}
            />
            <div>
              <span>
                {m.steps} {t('步', 'steps')} · {duration(sum(m.timing))}
              </span>
              <b>{pct(m.current, m.window)}</b>
            </div>
          </button>
          <button className="open-agent" title={t('打开会话', 'Open thread')} onClick={() => navigate(m.id)}>
            <ArrowUpRight size={15} />
          </button>
        </article>
        {!!children.length && <ul>{children.map((c) => subtree(c, depth + 1))}</ul>}
      </li>
    )
  }
  const roots = rows.filter((r) => !r.m.parent || !map.has(r.m.parent))
  return (
    <div className={'agent-tree scroll' + (rows.length > 6 ? ' tree-list' : '')}>
      <ul>{(roots.length ? roots : rows.slice(0, 1)).map((r) => subtree(r))}</ul>
    </div>
  )
}
function EventBody({ event }: { event: Pick<Event, 'item' | 'source' | 'fingerprint' | 'text' | 'kind'> }) {
  const { data, error, retry } = useData<Body>(
    event.item
      ? sessionPath(event.source) +
          '/body?id=' +
          event.item +
          (event.fingerprint ? '&fp=' + event.fingerprint : '')
      : undefined,
  )
  if (error) return <Failure error={error} retry={retry} />
  if (event.item && !data) return <Loading />
  if (data) {
    if (event.kind === 'delegate' || event.kind === 'message') {
      try {
        const args = JSON.parse(data.text)
        const message = args.message ?? args.prompt
        if (typeof message === 'string' && event.text === message.slice(0, 2000))
          return <TextView data={{ text: message }} />
      } catch {
        /* plain message body */
      }
    }
    return <TextView data={data} />
  }
  return <TextView data={{ text: event.text || t('仅记录了运行状态。', 'Status event only.') }} />
}
function FleetDetail({ session, data, family }: { session: Session; data: Fleet; family: Summary[] }) {
  const { navigate } = useApp()
  const { rows, events } = useMemo(() => fleetData(family, data), [family, data])
  const [active, setActive] = useState('')
  const [q, setQ] = useState('')
  const [kind, setKind] = useState('all')
  const [sort, setSort] = useState<'latest' | 'old'>('latest')
  const [selected, select] = useState('')
  const [task, setTask] = useState<'all' | 'running' | 'done' | 'other'>('all')
  const pick = (id: string) => {
    setActive(active === id ? '' : id)
    select('')
  }
  const name = (id: string) => rows.find((r) => r.m.id === id)?.name || id || t('其他成员', 'Other agents')
  const group = events.filter((e) => !active || e.to === active || e.from === active || e.source === active)
  const feed = group.filter(
    (e) =>
      (kind === 'all' || e.kind === kind) &&
      [e.text, name(e.from), name(e.to)].join(' ').toLowerCase().includes(q.toLowerCase()),
  )
  if (sort === 'latest') feed.reverse()
  const event = feed.find((e) => e.key === selected) ?? feed[0]
  const show = (ev: Event) => {
    select(ev.key)
    requestAnimationFrame(() => document.getElementById('fleet-feed')?.scrollIntoView({ block: 'nearest' }))
  }
  const jobs = rows.filter((r) => r.m.parent && (!active || r.m.id === active || r.m.parent === active))
  const jobsShown = jobs.filter(
    ({ m }) => task === 'all' || task === m.state || (task === 'other' && !['running', 'done'].includes(m.state)),
  )
  return (
    <div className="content fleet">
      <div className="fleet-banner">
        <div>
          <div className="eyebrow">
            <Orbit size={14} /> AGENT NETWORK
          </div>
          <h1>{t('多 Agent 编队', 'Agent fleet')}</h1>
          <span>
            {active
              ? t('已选中 ', 'Focused on ') + name(active)
              : t('点击节点查看该成员的任务与消息', 'Select an agent to inspect its tasks and messages')}
          </span>
        </div>
        <div className="fleet-numbers">
          {[
            [t('成员', 'Agents'), rows.length],
            [label('running'), rows.filter((r) => r.m.state === 'running').length],
            [t('子任务', 'Tasks'), rows.filter((r) => r.m.parent).length],
            [t('事件', 'Events'), events.length],
          ].map(([name, n]) => (
            <div key={name}>
              <span>{name}</span>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
      </div>
      <FleetChart rows={rows} select={pick} current={active} />
      <div className="twin fleet-panels">
        <Panel
          icon={Network}
          title={t('Agent 网络', 'Agent network')}
          actions={
            active ? (
              <button className="text-btn" onClick={() => pick('')}>
                {t('全部成员', 'All agents')}
              </button>
            ) : null
          }
        >
          <Tree rows={rows} active={active} pick={pick} id={session.meta.id} />
          {rows.length === 1 && (
            <div className="caption">
              {t('当前日志没有关联的子 Agent 或父会话。', 'No related local agent threads were found.')}
            </div>
          )}
        </Panel>
        <div className="collab">
          <Panel
            title={t('跨 Agent 协作', 'Collaboration')}
            icon={MessagesSquare}
            actions={
              <span>
                {feed.length} / {events.length}
              </span>
            }
          >
            {feed.length ? (
              <div className="lanes scroll">
                {rows.map((r) => (
                  <div className="lane" key={r.m.id}>
                    <button className="lane-agent" onClick={() => pick(r.m.id)}>
                      <Dot shade={r.shade} />
                      <b>{r.name}</b>
                    </button>
                    {feed.slice(0, 150).map((ev) => (
                      <div className="lane-slot" key={ev.key}>
                        {(ev.from === r.m.id || ev.to === r.m.id) && (
                          <button
                            title={clock(ev.time) + ' · ' + label(ev.kind) + ' · ' + ev.text}
                            style={{
                              borderColor: r.shade,
                              background: ev.key === event?.key ? r.shade : 'var(--surface)',
                            }}
                            onClick={() => show(ev)}
                          >
                            {ev.from === r.m.id ? '↑' : '↓'}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <Empty />
            )}
          </Panel>
          <Panel
            title={t('协作任务', 'Tasks')}
            icon={ClipboardList}
            actions={
              <Segment
                value={task}
                onChange={setTask}
                options={
                  [
                    ['all', label('all')],
                    ['running', label('running')],
                    ['done', label('done')],
                    ['other', label('other')],
                  ] as const
                }
              />
            }
          >
            <div className="jobs scroll">
              {jobsShown.length ? (
                jobsShown.map(({ m, name, member, shade }) => {
                  const assignment = events.find((e) => e.kind === 'delegate' && e.to === m.id)
                  return (
                    <Fold
                      key={m.id}
                      title={
                        <>
                          <Dot shade={shade} />
                          <b>{name}</b>
                          <span className="clip">{m.title}</span>
                          <span className="space" />
                          <em>{label(m.state)}</em>
                        </>
                      }
                    >
                      <div className="job">
                        {assignment ? (
                          <>
                            <b>{t('任务描述', 'Assignment')}</b>
                            <EventBody event={assignment} />
                          </>
                        ) : (
                          <p>{member?.first || m.lastUser || t('未记录任务描述', 'No task description')}</p>
                        )}
                        {member?.last && (
                          <>
                            <b>{t('最近回复', 'Latest reply')}</b>
                            <EventBody
                              event={{
                                source: m.id,
                                item: member.lastId,
                                fingerprint: member.lastFp,
                                text: member.last,
                                kind: 'report',
                              }}
                            />
                          </>
                        )}
                        <button className="link" onClick={() => navigate(m.id, 'conversation')}>
                          {t('查看完整会话', 'Read transcript')} <ArrowUpRight size={13} />
                        </button>
                      </div>
                    </Fold>
                  )
                })
              ) : (
                <Empty>{t('没有匹配的委派任务', 'No matching tasks')}</Empty>
              )}
            </div>
          </Panel>
        </div>
      </div>
      <Panel
        title={t('事件检查', 'Event inspector')}
        icon={Radio}
        id="fleet-feed"
        actions={
          <Segment
            value={sort}
            onChange={setSort}
            options={
              [
                ['old', t('最早', 'Oldest')],
                ['latest', label('latest')],
              ] as const
            }
          />
        }
      >
        <div className="filter-bar">
          <div className="chips">
            {['all', ...unique(events.map((e) => e.kind))].map((k) => (
              <button key={k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {label(k)} {group.filter((e) => k === 'all' || e.kind === k).length}
              </button>
            ))}
          </div>
          <SearchBox value={q} onChange={setQ} placeholder={t('搜索成员和消息', 'Search members and messages')} />
        </div>
        {event ? (
          <div className="feed-grid">
            <div className="feed-list scroll">
              {feed.map((e) => (
                <button
                  key={e.key}
                  className={e.key === event.key ? 'selected' : ''}
                  onClick={() => select(e.key)}
                >
                  <span>
                    <time>{clock(e.time)}</time> <b>{name(e.from)}</b>
                    <ArrowRight size={13} />
                    <b>{name(e.to)}</b>
                    <i className="space" />
                    <Dot name={e.kind} />
                    {label(e.kind)}
                  </span>
                  <p>{e.text || label(e.kind)}</p>
                </button>
              ))}
            </div>
            <div className="feed-detail">
              <header>
                {dateText(event.time, true)} {clock(event.time)} · {name(event.source)} · L{event.line} · #
                {event.step}
              </header>
              <div className="parties">
                {unique([event.from, event.to]).map((id) => (
                  <button
                    className="outline"
                    key={id}
                    disabled={!rows.some((r) => r.m.id === id)}
                    onClick={() => navigate(id)}
                  >
                    <Users size={14} />
                    {name(id)}
                    <ArrowUpRight size={14} />
                  </button>
                ))}
              </div>
              <EventBody event={event} key={event.key} />
            </div>
          </div>
        ) : (
          <Empty>{t('没有匹配的协作事件', 'No matching events')}</Empty>
        )}
      </Panel>
    </div>
  )
}
export function FleetPage({ session }: { session: Session }) {
  const { catalog } = useApp()
  const family = useMemo(() => familyOf(session.meta.id, catalog.sessions), [catalog.sessions, session.meta])
  const { data, error, retry } = useData<Fleet>(
    sessionPath(session.meta.id) + '/fleet',
    family.map((m) => m.revision).join('-'),
  )
  return (
    <>
      {error && <Failure error={error} retry={retry} />}
      {data ? <FleetDetail session={session} data={data} family={family} /> : !error && <Loading />}
    </>
  )
}
