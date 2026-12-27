import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  BookText,
  Boxes,
  ChartPie,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  DatabaseZap,
  FileJson,
  FileSpreadsheet,
  Folder,
  GitBranch,
  Network,
  Terminal,
} from 'lucide-react'
import { categories, type Category, type Item, type Session, type Tally } from '../core/types'
import { costOf, mergeDays, sum, scaleParts } from '../core/metrics'
import { nameColorOf } from '../upstream/nameColor'
import {
  clock,
  color,
  dateText,
  download,
  duration,
  familyOf,
  fmt,
  full,
  label,
  money,
  pct,
  safeCSV,
  signed,
  t,
  threadLink,
  useApp,
  warnings,
  sessionPath,
  useData,
} from './state'
import { categorySlices, Copy, Dialog, Dot, Panel, SearchBox, Segment, Stats, Strip, Failure, Loading } from './ui'
import { Commands, Events, FileActivity, type ActivityFocus } from './activity'
import { ContextBrowser, ItemList, type Focus } from './browser'
import { Inspector } from './body'
import { Timeline } from './timeline'

function TallyRow({ title, rows, onClick }: { title: string; rows: Tally[]; onClick: (name: string) => void }) {
  return (
    <div className="fact">
      <div>
        <b>{title}</b>
        <strong>{full(rows.reduce((a, v) => a + v.count, 0))}</strong>
      </div>
      <div>
        {rows.slice(0, 4).map((it) => (
          <button key={it.name} title={it.name} onClick={() => onClick(it.name)}>
            <Dot shade={nameColorOf(it.name)} />
            <span>{it.name}</span> <b>{it.count}</b>
          </button>
        ))}
        {!rows.length && <span className="quiet">—</span>}
        {rows.length > 4 && <span className="quiet">+{rows.length - 4}</span>}
      </div>
    </div>
  )
}
function reveal(id: string) {
  requestAnimationFrame(() =>
    document.getElementById(id)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    }),
  )
}
function HeaderStats({
  session,
  focus,
  activity,
  info,
}: {
  session: Session
  focus: (f: Focus) => void
  activity: (a: ActivityFocus) => void
  info: () => void
}) {
  const { catalog, navigate, settings } = useApp()
  const { meta } = session
  const total = useMemo(() => mergeDays(meta.days), [meta])
  const cost = costOf(total, settings.prices)
  const family = useMemo(() => familyOf(meta.id, catalog.sessions), [meta.id, catalog.sessions])
  const related = family.reduce((v, m) => v + m.usage.total, 0)
  const facts = [
    [t('轮次', 'Turns'), meta.turns, '--teal', () => reveal('timeline')],
    [t('步骤', 'Steps'), meta.steps, '--accent', () => reveal('timeline')],
    [
      t('技能加载', 'Skill loads'),
      total.skills.reduce((a, row) => a + row.count, 0),
      '--purple',
      () => focus({ category: 'skill' }),
    ],
    [t('模型回复', 'Replies'), meta.answers, '--green', () => focus({ category: 'assistant', kind: 'answer' })],
  ] as const
  const events = ['inject', 'compact', 'prune', 'error'].map((key) => ({
    key,
    count: session.events.filter((e) => e.kind === key).length,
  }))
  const limits = session.limits
  return (
    <div className="session-top">
      <Panel
        title={t('上下文统计', 'Context stats')}
        icon={DatabaseZap}
        className="session-stats"
        actions={
          <button className="text-btn quiet" onClick={info}>
            <CircleHelp size={14} />
            {t('统计口径', 'How it works')}
          </button>
        }
      >
        <div className="counters">
          {facts.map(([name, count, shade, run]) => (
            <button key={name} onClick={run}>
              <strong style={{ color: 'var(' + shade + ')' }}>{full(count)}</strong>
              <span>{name}</span>
            </button>
          ))}
          <div className="event-summary">
            <span>{t('上下文事件', 'Events')}</span>
            <div>
              {events.map(({ key, count }) => (
                <button key={key} style={{ color: color[key] }} onClick={() => activity({ event: key })}>
                  {label(key)} <b>{count}</b>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="facts-grid">
          <div className="fact">
            <div>
              <b>{t('输入输出', 'Input & files')}</b>
              <strong>{full(meta.userCount + session.files.length)}</strong>
            </div>
            <div>
              <button onClick={() => focus({ category: 'user' })}>
                <Dot name="user" />
                {t('用户', 'User')} <b>{meta.userCount}</b>
              </button>
              {['read', 'write', 'search', 'image'].map((k) => (
                <button key={k} onClick={() => activity({ file: k })}>
                  <Dot name={k} />
                  {label(k)} <b>{session.files.filter((op) => op.kind === k).length}</b>
                </button>
              ))}
            </div>
          </div>
          <TallyRow
            title={label('calls')}
            rows={total.tools}
            onClick={(name) => focus({ query: name, category: 'assistant', kind: 'call' })}
          />
          <TallyRow
            title={t('命令中的程序', 'Shell programs')}
            rows={total.programs}
            onClick={(name) => activity({ program: name })}
          />
          <div className="fact">
            <div>
              <button onClick={() => navigate(meta.id, 'fleet')}>
                <Network size={13} />
                <b>{t('多 Agent 编队', 'Agent fleet')}</b>
                <ChevronRight size={12} />
              </button>
              <strong>{fmt(related || meta.usage.total)} tokens</strong>
            </div>
            <div>
              <span>
                {t('当前会话', 'This session')} <b>{fmt(meta.usage.total)}</b>
              </span>
              <button onClick={() => navigate(meta.id, 'fleet')}>
                {t('关联 Agent', 'Related agents')} <b>{Math.max(0, family.length - 1)}</b>
                <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>
      </Panel>
      <Panel
        className="session-meta"
        title={t('会话信息', 'Session')}
        icon={Boxes}
        actions={
          <button className="text-btn quiet" onClick={info}>
            {t('详情', 'Details')} <ChevronRight size={12} />
          </button>
        }
      >
        <dl>
          <div>
            <dt>
              <Folder size={13} />
              {t('项目', 'Project')}
            </dt>
            <dd title={meta.cwd}>{meta.project}</dd>
          </div>
          <div>
            <dt>
              <GitBranch size={13} />
              {t('分支', 'Branch')}
            </dt>
            <dd title={meta.branch}>{meta.branch || '—'}</dd>
          </div>
          <div>
            <dt>{t('模型', 'Model')}</dt>
            <dd title={meta.model}>
              {meta.model} {meta.effort && <em>{meta.effort}</em>}
            </dd>
          </div>
          <div>
            <dt>{t('API 估算', 'API estimate')}</dt>
            <dd>
              <button className="link" onClick={info}>
                {cost.missing && cost.value != null ? t('部分 ', 'Partial ') : ''}
                {money(cost.value)}
              </button>
            </dd>
          </div>
        </dl>
        {limits.length ? (
          <div className="limits">
            {limits.slice(0, 2).map((l, i) => (
              <div key={i} title={l.resets ? new Date(l.resets).toLocaleString() : l.name}>
                <span>
                  {l.minutes ? duration(l.minutes * 60000) : l.name} {t('额度已用', 'used')}
                </span>
                <div>
                  <i style={{ width: Math.min(100, l.used) + '%' }} />
                </div>
                <b>{l.used}%</b>
              </div>
            ))}
          </div>
        ) : (
          <div className="session-id">
            <code>{meta.id}</code>
            <Copy text={meta.id} />
          </div>
        )}
      </Panel>
    </div>
  )
}
function Composition({ session, focus }: { session: Session; focus: (value: Focus) => void }) {
  const meta = session.meta,
    parts = scaleParts(meta.parts, meta.current)
  const total = sum(parts)
  const used = meta.window ? meta.current / meta.window : 0
  return (
    <Panel
      className="composition"
      title={t('当前上下文', 'Current context')}
      icon={ChartPie}
      actions={
        <span className="subtle">
          {meta.provider && meta.provider + ' · '}
          {meta.model}
        </span>
      }
      note={t(
        '按可见条目的估算比例分摊当前占用。浏览器显示各条目的原始估算。',
        'Window allocated using estimated shares. The browser shows unscaled estimates.',
      )}
    >
      <div className="window-size">
        <span title={full(meta.current) + ' / ' + full(meta.window)}>
          <strong>≈{fmt(meta.current)}</strong> / {fmt(meta.window)} tokens
        </span>
        <span>
          <strong className={used > 0.9 ? 'negative' : ''}>{pct(meta.current, meta.window)}</strong>{' '}
          {t('已用', 'used')}
        </span>
      </div>
      <Strip
        height={15}
        slices={categorySlices(parts)}
        limit={used && used <= 1 ? total / used : total}
        onPick={(category) => focus({ category: category as Category })}
      />
      <div className="composition-key">
        {categories.map((cat) => (
          <button key={cat} title={label(cat) + ' ≈ ' + full(parts[cat])} onClick={() => focus({ category: cat })}>
            <Dot name={cat} />
            <b>{label(cat)}</b>
            <span>≈{fmt(parts[cat])}</span>
            <small>{pct(parts[cat], total, 0)}</small>
          </button>
        ))}
      </div>
      <div className="caption">
        {t('剩余约', 'Remaining ≈')} {meta.window ? fmt(Math.max(0, meta.window - meta.current)) : '—'} ·{' '}
        {t('最近一次实报', 'Last measured')} {full(meta.measured)} · {t('按可见内容分摊', 'Estimated shares')}
      </div>
    </Panel>
  )
}
function QuickHistory({
  session,
  selected,
  choose,
}: {
  session: Session
  selected: number | null
  choose: (n: number | null) => void
}) {
  const { catalog, navigate } = useApp()
  const { meta, steps } = session
  const family = familyOf(meta.id, catalog.sessions)
  const recent = steps.slice(-8)
  const max = Math.max(1, ...recent.map((s) => s.usage.input || sum(s.parts)))
  return (
    <>
      <Panel
        className="recent"
        title={t('最近的请求', 'Recent requests')}
        icon={ChartNoAxesCombined}
        actions={
          <button className="text-btn" onClick={() => navigate(meta.id)}>
            {t('完整仪表板', 'Full dashboard')}
            <ChevronRight size={13} />
          </button>
        }
      >
        <div className="recent-bars">
          {recent.map((s) => {
            const input = s.usage.input || sum(s.parts)
            return (
              <button
                key={s.n}
                className={s.n === selected ? 'on' : ''}
                onClick={() => choose(selected === s.n ? null : s.n)}
                title={'#' + s.n + ' · ' + full(input) + ' tokens · ' + duration(s.end - s.start)}
              >
                <div style={{ height: 'calc((100% - 3.4em) * ' + Math.max(0.01, input / max) + ')' }}>
                  {categories.map(
                    (c) => s.parts[c] > 0 && <i key={c} style={{ flex: s.parts[c], background: color[c] }} />,
                  )}
                </div>
                <span>#{s.n}</span>
                <b className={s.delta < 0 ? 'negative' : 'positive'}>{signed(s.delta)}</b>
              </button>
            )
          })}
          {!recent.length && <span className="quiet">{t('暂无请求记录', 'No requests yet')}</span>}
        </div>
        <div className="recent-footer">
          <span>
            {meta.turns} {t('轮', 'turns')} · {meta.steps} {t('步', 'steps')} · {t('压缩', 'Compactions')}{' '}
            {meta.compactions}
          </span>
          {selected ? (
            <button className="text-btn" onClick={() => choose(null)}>
              {t('回到当前', 'Current')}
            </button>
          ) : (
            <span>
              {t('累计', 'Total')} {fmt(meta.usage.total)} tokens
            </span>
          )}
        </div>
      </Panel>
      {family.length > 1 && (
        <Panel
          className="quick-agents"
          title={t('Agent 网络', 'Agent network')}
          icon={Network}
          actions={
            <button className="text-btn" onClick={() => navigate(meta.id, 'fleet')}>
              {t('编队', 'Fleet')}
              <ArrowRight size={13} />
            </button>
          }
        >
          <div className="scroll">
            {family.map((m) => (
              <button
                className={m.id === meta.id ? 'on' : ''}
                key={m.id}
                onClick={() => navigate(m.id, 'panel')}
                title={m.title}
              >
                <i className={'status-dot ' + m.state} />
                <b>{m.agent || m.agentPath || (!m.parent ? t('主控', 'Main') : m.title)}</b>
                <Strip slices={categorySlices(m.parts)} height={7} />
                <span>≈{fmt(m.current)}</span>
                <small>{pct(m.current, m.window, 0)}</small>
              </button>
            ))}
          </div>
        </Panel>
      )}
    </>
  )
}
function LinkedContext({
  session,
  inspect,
  selected,
  choose,
  focus,
  setFocus,
  focusCurrent,
  panel,
}: {
  session: Session
  inspect: (it: Item) => void
  selected: number | null
  choose: (n: number | null) => void
  focus?: Focus
  setFocus: (f: Focus) => void
  focusCurrent: (f: Focus) => void
  panel: boolean
}) {
  const [hover, setHover] = useState<number | null>(null)
  const props = {
    session,
    selected,
    inspect,
    choose: (n: number | null) => {
      setHover(null)
      choose(n)
    },
    hover,
  }
  return (
    <div className="twin main-context">
      <div className="left-context">
        <Composition session={session} focus={focusCurrent} />
        {panel ? (
          <QuickHistory session={session} selected={selected} choose={choose} />
        ) : (
          <Timeline {...props} onHover={setHover} expandCategory={(category) => setFocus({ category })} />
        )}
      </div>
      <ContextBrowser {...props} focus={focus} />
    </div>
  )
}
export function ContextPage({
  session,
  inspect,
  focusRequest,
}: {
  session: Session
  inspect: (it: Item) => void
  focusRequest?: Focus
}) {
  const { route, settings } = useApp()
  const [selected, choose] = useState<number | null>(null)
  const [focus, setFocus] = useState<Focus>()
  const [active, setActive] = useState<ActivityFocus>()
  const [info, setInfo] = useState(false)
  const show = (f: Focus) => {
    setFocus(f)
    reveal('browser')
  }
  useEffect(() => {
    if (!focusRequest) return
    const it = session.items[(focusRequest.item || 0) - 1]
    if (it) {
      const point = session.steps.find(
        (s) => s.boundary >= it.id && (it.removedAt == null || s.boundary < it.removedAt),
      )
      choose(it.removedAt && point ? point.n : null)
      show(focusRequest)
    }
  }, [focusRequest])
  useEffect(() => {
    if (selected && selected > session.steps.length) choose(null)
  }, [session])
  const focusCurrent = (f: Focus) => {
    choose(null)
    show(f)
  }
  const activity = (request: ActivityFocus) => {
    setActive(request)
    if (request.file) choose(null)
    reveal(request.file ? 'files' : request.event ? 'events' : 'commands')
  }
  const navigate = (k: string) =>
    k === 'other'
      ? setInfo(true)
      : focusCurrent(
          k === 'calls'
            ? { category: 'tool' }
            : k === 'answers' || k === 'reasoning'
              ? { category: 'assistant', kind: k === 'answers' ? 'answer' : k }
              : { category: k as Category },
        )
  const props = { session, selected, inspect, choose }
  const main = (
    <LinkedContext
      {...props}
      focus={focus}
      setFocus={setFocus}
      focusCurrent={focusCurrent}
      panel={route.tab === 'panel'}
    />
  )
  if (route.tab === 'panel') return <div className="content session-content quick-mode">{main}</div>
  return (
    <div className="content session-content">
      <HeaderStats session={session} focus={focusCurrent} activity={activity} info={() => setInfo(true)} />
      {settings.showStats && <Stats {...session.meta} navigate={navigate} />}
      {main}
      <div className="twin activity-grid">
        <Events
          {...props}
          focus={active}
          choose={(n) => {
            choose(n)
            reveal('timeline')
          }}
        />
        <FileActivity
          {...props}
          focus={active}
          choose={(n) => {
            choose(n)
            reveal('timeline')
          }}
        />
      </div>
      <Commands
        {...props}
        focus={active}
        choose={(n) => {
          choose(n)
          reveal('timeline')
        }}
      />
      {info && <InfoDialog session={session} close={() => setInfo(false)} />}
    </div>
  )
}
export function Conversation({ session, inspect }: { session: Session; inspect: (it: Item) => void }) {
  const [kind, setKind] = useState<'chat' | 'all' | 'tool'>('chat')
  const [query, set] = useState('')
  const [reverse, setReverse] = useState(false)
  const [search, setSearch] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 180)
    return () => clearTimeout(timer)
  }, [query])
  const { data, error, retry } = useData<number[]>(
    search ? sessionPath(session.meta.id) + '/search?q=' + encodeURIComponent(search) : undefined,
    session.meta.revision,
  )
  const matches = useMemo(() => new Set(data), [data])
  const items = session.items.filter(
    (i) =>
      !i.restored &&
      (kind === 'all' ||
        (kind === 'chat'
          ? i.kind === 'answer' || i.kind === 'agent' || i.category === 'user'
          : i.kind === 'call' || i.kind === 'result')) &&
      (!search || matches.has(i.id)),
  )
  if (reverse) items.reverse()
  return (
    <div className="content">
      <Panel
        title={t('会话记录', 'Transcript')}
        icon={BookText}
        actions={
          <>
            <span className="count">{items.length}</span>
            <Segment
              value={kind}
              onChange={setKind}
              options={
                [
                  ['chat', t('对话', 'Messages')],
                  ['tool', t('工具', 'Tools')],
                  ['all', label('all')],
                ] as const
              }
            />
          </>
        }
      >
        <div className="filter-bar">
          <SearchBox
            placeholder={t('搜索会话全文、工具名或参数', 'Search full messages, tools or arguments')}
            value={query}
            onChange={set}
          />
          <button className="outline" onClick={() => setReverse(!reverse)}>
            {reverse ? t('最新优先', 'Newest first') : t('最早优先', 'Oldest first')}
          </button>
        </div>
        {error ? (
          <Failure error={error} retry={retry} />
        ) : search && !data ? (
          <Loading />
        ) : (
          <ItemList items={items} session={session} expand={inspect} flat />
        )}
      </Panel>
    </div>
  )
}
function InfoDialog({ session, close }: { session: Session; close: () => void }) {
  const { meta: m } = session
  const { settings, openSettings, navigate, catalog } = useApp()
  const data = mergeDays(m.days)
  const cost = costOf(data, settings.prices)
  const rows = [
    ['ID', m.id],
    [t('工作区', 'Workspace'), m.cwd],
    [
      t('来源', 'Source'),
      [m.origin, m.version && 'v' + m.version, m.format, m.archived ? t('已归档', 'Archived') : '']
        .filter(Boolean)
        .join(' · '),
    ],
    [t('开始', 'Start'), dateText(m.started, true) + ' ' + clock(m.started)],
    [t('更新', 'Updated'), dateText(m.updated, true) + ' ' + clock(m.updated)],
    [t('权限', 'Permissions'), m.permissions],
    [t('模型', 'Model'), m.model + ' · ' + (m.effort || '—')],
    [t('模式', 'Mode'), m.mode],
    [t('累计输入', 'Total input'), full(m.usage.input)],
    [t('缓存读取 / 写入', 'Cache read / write'), full(m.usage.cached) + ' / ' + full(m.usage.write)],
    [t('输出 / 其中推理', 'Output / reasoning'), full(m.usage.output) + ' / ' + full(m.usage.reasoning)],
    [t('总 Token', 'Tokens'), full(m.usage.total)],
    [
      t('API 估算', 'Estimated API cost'),
      money(cost.value) + ' · ' + t('价格覆盖 ', 'Rates cover ') + pct(cost.covered, m.usage.total),
    ],
  ]
  return (
    <Dialog
      title={t('会话详情与统计口径', 'Session details & measurement')}
      onClose={close}
      className="info-dialog"
    >
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {v || '—'}
              {v && <Copy text={v} />}
            </dd>
          </div>
        ))}
      </dl>
      {[m.parent, m.fork].map(
        (id, i) =>
          id && (
            <div key={i}>
              <b>{i ? t('分叉来源', 'Forked from') : t('父 Agent', 'Parent')}</b>{' '}
              <button
                className="link"
                disabled={!catalog.sessions.some((s) => s.id === id)}
                onClick={() => navigate(id)}
              >
                {id}
              </button>
            </div>
          ),
      )}
      <div className="cmd-copy">
        <Terminal size={15} />
        <code>codex resume {m.id}</code>
        <Copy text={'codex resume ' + m.id} />
      </div>
      {threadLink(m.id) && (
        <a className="return-to-app" href={threadLink(m.id)}>
          {t('在 Codex 中打开本会话', 'Open this thread in Codex')}
          <ArrowUpRight size={14} />
        </a>
      )}
      {!!m.warnings.length && (
        <ul className="notes">
          {m.warnings.map((w) => (
            <li key={w}>{warnings[w] ? t(...warnings[w]) : w}</li>
          ))}
        </ul>
      )}
      <p>
        {t(
          '累计 Token 按请求实报相加，包含缓存输入。推理是输出的一部分。当前占用以最近一次用量加上尚未计量的可见内容估算。',
          'Usage adds reported requests, including cache reads. Reasoning is part of output. Current context adds visible new content to the latest measurement.',
        )}
      </p>
      <p>
        {t(
          '当前上下文和时间线按可见内容的占比分摊窗口或请求输入。浏览器保留原始估算，合计可能不同。耗时按轮次计算，重叠的工具执行只计一次。',
          'The window and timeline use estimated shares of measured usage. Browser totals use visible items only and can differ. Concurrent tool durations are merged.',
        )}
      </p>
      <p>
        {t(
          '以标准 API 单价估算，不代表实际扣款。额度为日志最后一次采样。',
          'Cost uses standard API rates and may differ from actual charges. Limits are the last logged sample.',
        )}
      </p>
      {session.limits.map((l, i) => (
        <p key={i}>
          {l.name} · {l.minutes ? duration(l.minutes * 60000) : ''} · {l.used}%{' '}
          {l.resets ? t('重置于 ', 'resets ') + new Date(l.resets).toLocaleString() : ''}
        </p>
      ))}
      <button
        className="outline"
        onClick={() => {
          close()
          openSettings()
        }}
      >
        {t('设置模型单价', 'Edit rates')}
      </button>
    </Dialog>
  )
}
export function ExportDialog({ session, close }: { session: Session; close: () => void }) {
  const { meta, steps } = session
  const { settings } = useApp()
  const name = 'context-' + meta.id
  const data = mergeDays(meta.days)
  const payload = {
    model: meta.model,
    turns: meta.turns,
    steps: meta.steps,
    window: meta.window,
    estimatedContext: meta.current,
    lastMeasured: meta.measured,
    usage: meta.usage,
    estimatedParts: scaleParts(meta.parts, meta.current),
    visibleParts: meta.parts,
    timing: meta.timing,
    estimatedUsd: costOf(data, settings.prices),
    warnings: meta.warnings,
  }
  const csv = safeCSV([
    [
      'step',
      'turn',
      'timestamp',
      'model',
      'input',
      'cache_read',
      'cache_write',
      'output',
      'reasoning',
      'total',
      'duration_ms',
      'input_delta',
      'source',
    ],
    ...steps.map((s) => [
      s.n,
      s.turn,
      new Date(s.time).toISOString(),
      s.model,
      s.usage.input,
      s.usage.cached,
      s.usage.write,
      s.usage.output,
      s.usage.reasoning,
      s.usage.total,
      s.end - s.start,
      s.delta,
      s.source,
    ]),
  ])
  const markdown = [
    '# Codex Context · ' + meta.model,
    '',
    t('累计用量', 'Total usage') + ' · ' + full(meta.usage.total),
    t('当前占用', 'Context') + ' ≈ ' + fmt(meta.current) + ' / ' + fmt(meta.window),
    '',
    '| ' + t('分类', 'Category') + ' | ' + t('估算 Token', 'Estimated tokens') + ' |',
    '| --- | ---: |',
    ...Object.entries(payload.estimatedParts).map(([k, v]) => '| ' + label(k) + ' | ' + full(v) + ' |'),
  ].join('\n')
  return (
    <Dialog title={t('导出统计', 'Export statistics')} onClose={close} className="export">
      <p>
        {t(
          '只导出指标和模型信息。消息正文、文件路径、工具参数和命令均不包含在内。',
          'Only metrics and model information are included. Messages, paths, arguments and commands are omitted.',
        )}
      </p>
      <button className="outline" onClick={() => download(JSON.stringify(payload, null, 2), name + '.json')}>
        <FileJson />
        JSON · {t('会话指标', 'Statistics')}
      </button>
      <button className="outline" onClick={() => download(csv, name + '.csv', 'text/csv')}>
        <FileSpreadsheet />
        CSV · {t('逐步用量', 'Request usage')}
      </button>
      <button className="outline" onClick={() => download(markdown, name + '.md', 'text/markdown')}>
        <BookText />
        Markdown · {t('上下文摘要', 'Summary')}
      </button>
    </Dialog>
  )
}
export function SessionView({ session }: { session: Session }) {
  const { route, navigate } = useApp()
  const [item, inspect] = useState<Item>()
  const [request, setRequest] = useState<Focus>()
  return (
    <>
      {route.tab === 'conversation' ? (
        <Conversation session={session} inspect={inspect} />
      ) : (
        <ContextPage session={session} inspect={inspect} focusRequest={request} />
      )}
      {item && (
        <Inspector
          session={session}
          item={item}
          close={() => inspect(undefined)}
          jump={(it) => {
            setRequest({ category: it.category, item: it.id })
            if (route.tab === 'conversation') navigate(session.meta.id)
          }}
        />
      )}
    </>
  )
}
