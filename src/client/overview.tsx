import { useMemo, useState } from 'react'
import {
  Archive,
  Boxes,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronDown,
  Download,
  Folder,
  FolderTree,
  Layers,
  SquareTerminal,
  X,
  type LucideIcon,
} from 'lucide-react'
import { costOf, dayKey, mergeDays, shiftDay, sum, unique } from '../core/metrics'
import type { Day, Summary, Tally } from '../core/types'
import { nameColorOf } from '../upstream/nameColor'
import { ago, download, duration, fmt, full, label, money, pct, safeCSV, t, useApp, type Range } from './state'
import { categorySlices, Donut, Dot, Empty, IconButton, Panel, SearchBox, Segment, Stats } from './ui'

type Filter = { group: 'skills' | 'programs' | 'tools'; name: string }
function Heatmap({
  days,
  select,
  current,
  end,
}: {
  days: Day[]
  select: (date: string) => void
  current: string
  end: string
}) {
  const [by, set] = useState<'tokens' | 'sessions'>('tokens')
  const map = new Map<string, number>()
  for (const day of days) map.set(day.date, (map.get(day.date) || 0) + (by === 'tokens' ? day.usage.total : 1))
  const last = shiftDay(end, (7 - new Date(end + 'T12:00:00').getDay()) % 7)
  const dates = Array.from({ length: 63 }, (_, i) => shiftDay(last, i - 62))
  const peak = Math.max(1, ...dates.map((d) => map.get(d) || 0))
  const levels = [0, 1, 2, 3, 4]
  return (
    <Panel
      className="heatmap"
      icon={CalendarDays}
      title={t('活跃度', 'Activity')}
      actions={
        <Segment
          value={by}
          onChange={set}
          options={
            [
              ['sessions', t('会话', 'Chats')],
              ['tokens', 'Token'],
            ] as const
          }
        />
      }
    >
      <div className="heat-content">
        <div className="weekdays">
          {[t('一', 'M'), '', t('三', 'W'), '', t('五', 'F'), '', t('日', 'S')].map((day, i) => (
            <span key={i}>{day}</span>
          ))}
        </div>
        <div className="heat-grid">
          {dates.map((d, i) => {
            const val = map.get(d) || 0,
              level = val ? Math.max(1, Math.ceil(Math.sqrt(val / peak) * 4)) : 0
            const tooltip = d + ' · ' + full(val) + (by === 'tokens' ? ' tokens' : t(' 个会话', ' sessions'))
            return (
              <button
                key={d}
                title={tooltip}
                aria-label={tooltip}
                className={'heat l' + level + (current === d ? ' selected' : '')}
                disabled={d > dayKey(Date.now())}
                onClick={() => select(d)}
              >
                {i % 7 === 0 && (i === 0 || dates[i - 7].slice(5, 7) !== d.slice(5, 7)) && (
                  <span>
                    {Number(d.slice(5, 7))}
                    {t('月', '')}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
      <footer>
        {t('少', 'Less')}
        {levels.map((n) => (
          <i className={'heat l' + n} key={n} />
        ))}
        {t('多', 'More')}
      </footer>
    </Panel>
  )
}
function UsageChart({ days, end, select }: { days: Day[]; end: string; select: (date: string) => void }) {
  const { settings } = useApp()
  const dates = Array.from({ length: 7 }, (_, i) => shiftDay(end, i - 6))
  const points = dates.map((date) => {
    const day = mergeDays(days.filter((d) => d.date === date))
    return { date, tokens: day.usage.total, cost: costOf(day, settings.prices).value }
  })
  const high = Math.max(...points.map((d) => d.tokens), 1),
    peak = Math.max(...points.map((d) => d.cost || 0), 0.01)
  return (
    <Panel
      icon={ChartNoAxesColumn}
      title={t('近 7 天用量', 'Last 7 days')}
      className="usage-chart"
      actions={
        <div className="legend">
          <Dot name="assistant" />
          Token <Dot name="tool" />
          {t('估算费用', 'Est. cost')}
        </div>
      }
    >
      <div className="usage-body">
        {[1, 0.75, 0.5, 0.25, 0].map((a) => (
          <div className="usage-grid" key={a} style={{ bottom: a * 100 + '%' }}>
            <span>{fmt(high * a)}</span>
            <i />
            <span>{money(peak * a)}</span>
          </div>
        ))}
        {points.map((d) => (
          <button
            key={d.date}
            title={d.date + ' · ' + full(d.tokens) + ' tokens · ' + money(d.cost)}
            onClick={() => select(d.date)}
          >
            <i style={{ height: pct(d.tokens, high) }} />
            <i style={{ height: pct(d.cost || 0, peak) }} />
            <span>{d.date.slice(5)}</span>
          </button>
        ))}
      </div>
    </Panel>
  )
}
function Ranks({
  title,
  icon,
  group,
  rows,
  selected,
  onPick,
}: {
  title: string
  icon: LucideIcon
  group: Filter['group']
  rows: Tally[]
  selected?: Filter
  onPick: (filter: Filter) => void
}) {
  const [q, setQ] = useState('')
  const [sort, set] = useState<'count' | 'latest'>('count')
  const matches = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()))
  const max = rows[0]?.count || 1
  if (sort === 'latest') matches.sort((a, b) => b.time - a.time)
  return (
    <Panel
      title={title}
      icon={icon}
      className="ranks"
      actions={
        <Segment
          value={sort}
          onChange={set}
          options={
            [
              ['count', t('次数', 'Count')],
              ['latest', t('最近', 'Recent')],
            ] as const
          }
        />
      }
    >
      <div className="rank-info">
        {rows.length} {t('种', 'kinds')} · {full(rows.reduce((a, r) => a + r.count, 0))} {t('次', 'uses')}
      </div>
      <SearchBox value={q} onChange={setQ} placeholder={t('搜索', 'Search ') + title} />
      <div className="scroll ranking">
        {matches.length ? (
          matches.map((row) => (
            <button
              className={selected?.group === group && selected.name === row.name ? 'active' : ''}
              key={row.name}
              title={row.name}
              onClick={() => onPick({ group, name: row.name })}
            >
              <Dot shade={nameColorOf(row.name)} />
              <code>{row.name}</code>
              <b>×{row.count}</b>
              <small>{ago(row.time)}</small>
              <i style={{ background: nameColorOf(row.name), width: pct(row.count, max) }} />
            </button>
          ))
        ) : (
          <Empty />
        )}
      </div>
    </Panel>
  )
}
function SessionCard({ session: m, day }: { session: Summary; day: Day }) {
  const { navigate, settings } = useApp()
  return (
    <button className="session-card" title={m.cwd} onClick={() => navigate(m.id)}>
      <div>
        <strong>{m.title}</strong>
        <time>{ago(m.updated)}</time>
      </div>
      <div className="card-tags">
        <span>
          <Folder size={12} />
          {m.project}
        </span>
        {m.parent && <span>Agent</span>}
        {m.archived && <Archive size={13} />}
        <i className="space" />
        <span>{m.model}</span>
      </div>
      <div className="card-stats">
        <Donut
          slices={categorySlices(m.parts)}
          size={67}
          thickness={7}
          center={fmt(m.current)}
          caption={pct(m.current, m.window)}
        />
        <dl>
          <div>
            <dt>{t('轮次', 'Turns')}</dt>
            <dd>
              {day.turns} {t('轮', 'turns')} · {day.steps} {t('步', 'steps')}
            </dd>
          </div>
          <div>
            <dt>{t('Token 用量', 'Usage')}</dt>
            <dd>{fmt(day.usage.total)}</dd>
          </div>
          <div>
            <dt>{t('API 估算', 'API estimate')}</dt>
            <dd>{money(costOf(day, settings.prices).value)}</dd>
          </div>
        </dl>
      </div>
      <div className="preview">{m.lastUser || m.agentPath || m.id}</div>
    </button>
  )
}
type Row = { m: Summary; day: Day }
function WorkspaceGroup({ rows, initial }: { rows: Row[]; initial: boolean }) {
  const { settings } = useApp()
  const [open, toggle] = useState(initial)
  const [limit, more] = useState(12)
  const workspace = rows[0].m
  const data = mergeDays(rows.map((r) => r.day))
  return (
    <section className="workspace-group">
      <button className="group-header" aria-expanded={open} onClick={() => toggle(!open)}>
        <ChevronDown size={14} />
        <Folder size={15} />
        <strong className="clip">{workspace.project}</strong>
        <span className="count">{rows.length}</span>
        <small className="clip" title={workspace.cwd}>
          {workspace.cwd}
        </small>
        <i className="space" />
        <b>{fmt(data.usage.total)} tokens</b>
        <span>{money(costOf(data, settings.prices).value)}</span>
      </button>
      {open && (
        <>
          <div className="session-cards">
            {rows.slice(0, limit).map(({ m, day }) => (
              <SessionCard session={m} day={day} key={m.id} />
            ))}
          </div>
          {limit < rows.length && (
            <button className="more" onClick={() => more(limit + 24)}>
              {t('加载更多会话', 'Load more sessions')} · {rows.length - limit}
            </button>
          )}
        </>
      )}
    </section>
  )
}
export function Overview() {
  const { settings, change, catalog } = useApp()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'updated' | 'tokens' | 'context'>('updated')
  const [status, setStatus] = useState('all')
  const [scope, setScope] = useState('all')
  const [project, setProject] = useState('')
  const [rank, setRank] = useState<Filter>()
  const [range, setRange] = useState<Range | 'custom'>(settings.range)
  const [specific, setSpecific] = useState('')
  const [count, setCount] = useState(24)
  const today = dayKey(Date.now())
  const from = (r: string) =>
    r === 'today' ? today : r === '7d' ? shiftDay(today, -6) : r === '30d' ? shiftDay(today, -29) : ''
  const [dates, setDates] = useState([from(settings.range), today])
  const start = specific || (range === 'custom' ? dates[0] : from(range))
  const end = specific || (range === 'custom' ? dates[1] : today)
  const chooseDay = (day: string) => {
    setSpecific(specific === day ? '' : day)
    setRank(undefined)
  }
  const setPreset = (v: Range) => {
    change({ range: v })
    setRange(v)
    setDates([from(v), today])
    setSpecific('')
    setRank(undefined)
  }
  const projects = useMemo(() => unique(catalog.sessions.map((s) => s.cwd)).filter(Boolean), [catalog.sessions])
  const rows = useMemo(
    () =>
      catalog.sessions.filter(
        (s) =>
          (!project || s.cwd === project) &&
          (status === 'all' || (status === 'archive' ? s.archived : !s.archived)) &&
          (scope === 'all' || (scope === 'agent' ? !!s.parent : !s.parent)) &&
          [s.title, s.lastUser, s.agent, s.agentPath, s.cwd, s.id, s.model]
            .join(' ')
            .toLowerCase()
            .includes(q.trim().toLowerCase()),
      ),
    [catalog.sessions, q, project, scope, status],
  )
  const allDays = useMemo(() => rows.flatMap((m) => m.days), [rows])
  const inRange = useMemo(
    () =>
      rows
        .map((m) => ({ m, days: m.days.filter((d) => (!start || d.date >= start) && (!end || d.date <= end)) }))
        .filter((r) => r.days.length),
    [rows, start, end],
  )
  const tallies = useMemo(() => mergeDays(inRange.flatMap((r) => r.days)), [inRange])
  const filtered = useMemo(
    () =>
      inRange
        .filter(({ days }) => !rank || days.some((d) => d[rank.group].some((r) => r.name === rank.name)))
        .map(({ m, days }) => ({ m, day: mergeDays(days) })),
    [inRange, rank],
  )
  const data = rank ? mergeDays(filtered.map((r) => r.day)) : tallies
  const ordered = filtered
    .slice()
    .sort((a, b) =>
      sort === 'tokens'
        ? b.day.usage.total - a.day.usage.total
        : sort === 'context'
          ? b.m.current - a.m.current
          : b.m.updated - a.m.updated,
    )
  const groups = new Map<string, Row[]>()
  if (settings.grouped)
    for (const r of ordered) {
      if (!groups.has(r.m.cwd)) groups.set(r.m.cwd, [])
      groups.get(r.m.cwd)!.push(r)
    }
  const cost = costOf(data, settings.prices)
  const kpi = [
    [
      t('全部会话', 'Sessions'),
      full(filtered.length),
      t('含归档 ', 'Archived ') + filtered.filter((r) => r.m.archived).length,
    ],
    [t('Token 消耗', 'Token usage'), fmt(data.usage.total), full(data.turns) + t(' 轮', ' turns')],
    [
      t('API 估算', 'API estimate'),
      money(cost.value),
      t('单价覆盖 ', 'Priced ') + pct(cost.covered, data.usage.total, 0),
    ],
    [t('缓存命中', 'Cache hit'), pct(data.usage.cached, data.usage.input, 2), fmt(data.usage.cached) + ' tokens'],
    [
      t('工具调用', 'Tools'),
      full(data.tools.reduce((a, b) => a + b.count, 0)),
      t('执行 ', 'Runtime ') + duration(data.timing.tools),
    ],
    [t('活跃时长', 'Active time'), duration(sum(data.timing)), full(data.steps) + t(' 次请求', ' requests')],
  ]
  function exportRows() {
    const rows = filtered.map(({ m, day }) => [
      m.model,
      day.turns,
      day.steps,
      day.usage.input,
      day.usage.cached,
      day.usage.output,
      day.usage.total,
      sum(day.timing),
      costOf(day, settings.prices).value ?? '',
    ])
    download(
      safeCSV([
        ['model', 'turns', 'steps', 'input', 'cached', 'output', 'tokens', 'active_ms', 'estimated_usd'],
        ...rows,
      ]),
      'codex-insights.csv',
      'text/csv',
    )
  }
  return (
    <div className="content overview">
      <header className="overview-bar">
        <h1>{t('上下文洞察', 'Context insights')}</h1>
        <IconButton icon={Download} title={t('导出匿名统计 CSV', 'Export anonymous CSV')} onClick={exportRows} />
        <i className="space" />
        <div className="dates">
          {[0, 1].map((i) => (
            <input
              type="date"
              key={i}
              aria-label={i ? t('结束日期', 'End date') : t('开始日期', 'Start date')}
              value={i ? end : start}
              max={i ? today : end || today}
              min={i ? start : undefined}
              onChange={(e) => {
                const next = [start, end]
                next[i] = e.target.value
                setSpecific('')
                setDates(next)
                setRange('custom')
              }}
            />
          ))}
        </div>
        <Segment
          value={range}
          onChange={(v) => setPreset(v as Range)}
          options={
            [
              ['today', t('今天', 'Today')],
              ['7d', t('近 7 天', '7 days')],
              ['30d', t('近 30 天', '30 days')],
              ['all', label('all')],
            ] as const
          }
        />
      </header>
      {(specific || rank) && (
        <div className="selected-filters">
          {specific && (
            <button onClick={() => setSpecific('')}>
              {specific}
              <X size={13} />
            </button>
          )}
          {rank && (
            <button onClick={() => setRank(undefined)}>
              {rank.name}
              <X size={13} />
            </button>
          )}
        </div>
      )}
      <div className="twin overview-top">
        <div className="kpis">
          {kpi.map(([name, value, note]) => (
            <div key={name}>
              <b>{name}</b>
              <strong>{value}</strong>
              <small>{note}</small>
            </div>
          ))}
        </div>
        <UsageChart days={allDays} end={end || today} select={chooseDay} />
      </div>
      <Stats billed={data.billed} timing={data.timing} usage={data.usage} />
      <div className="insight-grid">
        <Heatmap
          days={allDays}
          end={range === 'custom' ? dates[1] || today : today}
          current={specific}
          select={chooseDay}
        />
        {(['skills', 'tools', 'programs'] as const).map((g, i) => (
          <Ranks
            key={g}
            icon={[Layers, Boxes, SquareTerminal][i]}
            group={g}
            title={[t('技能加载', 'Skill loads'), label('calls'), t('命令执行', 'Programs')][i]}
            rows={tallies[g]}
            selected={rank}
            onPick={(f) => setRank(rank?.group === f.group && rank.name === f.name ? undefined : f)}
          />
        ))}
      </div>
      <div className="overview-filters">
        <h2>
          {t('会话', 'Sessions')} <span className="count">{filtered.length}</span>
        </h2>
        <button
          className={'toggle ' + (settings.grouped ? 'on' : '')}
          title={t('按工作区分组', 'Group by workspace')}
          aria-pressed={settings.grouped}
          onClick={() => change({ grouped: !settings.grouped })}
        >
          <FolderTree size={14} />
          {t('分组', 'Group')}
        </button>
        <SearchBox
          value={q}
          onChange={setQ}
          placeholder={t(
            '搜索标题、目录、模型或最后一条用户消息',
            'Search title, project, model, last user message',
          )}
        />
        <select
          aria-label={t('归档状态', 'Archive status')}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">{t('含已归档', 'Include archived')}</option>
          <option value="main">{t('未归档', 'Unarchived')}</option>
          <option value="archive">{t('仅归档', 'Archived only')}</option>
        </select>
        <select
          aria-label={t('会话角色', 'Session type')}
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        >
          <option value="all">{t('全部角色', 'All roles')}</option>
          <option value="main">{t('主会话', 'Main threads')}</option>
          <option value="agent">{t('子 Agent', 'Subagents')}</option>
        </select>
        <Segment
          value={sort}
          onChange={setSort}
          options={
            [
              ['updated', t('最近更新', 'Recent')],
              ['tokens', t('总 Token', 'Usage')],
              ['context', t('当前上下文', 'Context')],
            ] as const
          }
        />
      </div>
      <div className="project-pills chips">
        <button className={!project ? 'active' : ''} onClick={() => setProject('')}>
          {label('all')}
        </button>
        {projects.map((cwd) => (
          <button
            key={cwd}
            title={cwd}
            className={project === cwd ? 'active' : ''}
            onClick={() => setProject(project === cwd ? '' : cwd)}
          >
            {cwd.split(/[\\/]/).at(-1) || cwd}
          </button>
        ))}
      </div>
      {!filtered.length ? (
        <Empty>
          {t('当前条件下没有会话', 'No matching sessions')}
          <button
            className="outline"
            onClick={() => {
              setPreset('all')
              setQ('')
              setScope('all')
              setStatus('all')
              setProject('')
            }}
          >
            {t('显示全部会话', 'Show all sessions')}
          </button>
        </Empty>
      ) : settings.grouped ? (
        [...groups].map(([cwd, rows], i) => <WorkspaceGroup key={cwd} rows={rows} initial={i < 4} />)
      ) : (
        <div className="session-cards">
          {ordered.slice(0, count).map(({ m, day }) => (
            <SessionCard session={m} day={day} key={m.id} />
          ))}
        </div>
      )}
      {!settings.grouped && filtered.length > count && (
        <button className="more" onClick={() => setCount(count + 24)}>
          {t('加载更多会话', 'Load more sessions')}
        </button>
      )}
    </div>
  )
}
