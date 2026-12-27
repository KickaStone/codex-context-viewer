import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowUpRight, ChevronsDown, FileCode2, Files, SquareTerminal } from 'lucide-react'
import type { Command, FileOp, Item, Session } from '../core/types'
import { t, label, clock, duration, pct, color, signed, useApp } from './state'
import { unique } from '../core/metrics'
import { BodyView } from './body'
import { Copy, Dot, Empty, Fold, Panel, SearchBox, Segment } from './ui'
import { nameColorOf } from '../upstream/nameColor'

type Props = {
  session: Session
  selected: number | null
  inspect: (it: Item) => void
  choose: (n: number | null) => void
}
export type ActivityFocus = { file?: string; event?: string; program?: string }
function Filters({
  kinds,
  values,
  kind,
  setKind,
}: {
  kinds: string[]
  values: string[]
  kind: string
  setKind: (k: string) => void
}) {
  return (
    <div className="chips">
      {['all', ...kinds].map((k) => {
        const n = k === 'all' ? values.length : values.filter((v) => v === k).length
        if (!n && k !== 'all' && kind !== k) return null
        return (
          <button
            key={k}
            aria-pressed={kind === k}
            className={kind === k ? 'active' : ''}
            onClick={() => setKind(k === kind ? 'all' : k)}
          >
            {label(k)} <span>{n}</span>
          </button>
        )
      })}
    </div>
  )
}
function Limit({ num, total, more }: { num: number; total: number; more: () => void }) {
  return total > num ? (
    <button className="more" onClick={more}>
      <ChevronsDown size={14} />
      {t('加载更多', 'Load more')} · {total - num}
    </button>
  ) : null
}
export function Events({ session, selected, inspect, choose, focus }: { focus?: ActivityFocus } & Props) {
  const [kind, setKind] = useState('all')
  const [query, setQuery] = useState('')
  const [count, setCount] = useState(60)
  const [order, setOrder] = useState<'latest' | 'old'>('latest')
  const events = session.events
  useEffect(() => {
    if (focus?.event) {
      setKind(focus.event)
      setQuery('')
    }
  }, [focus])
  const filtered = events.filter(
    (e) =>
      (kind === 'all' || kind === e.kind) &&
      [e.title, label(e.kind), '#' + e.step].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  if (order === 'latest') filtered.reverse()
  return (
    <Panel
      className="events"
      title={t('上下文事件', 'Context events')}
      icon={Activity}
      id="events"
      actions={
        <>
          <span className="count">
            {filtered.length} / {events.length}
          </span>
          <Segment
            value={order}
            onChange={setOrder}
            options={
              [
                ['old', t('最早', 'Oldest')],
                ['latest', label('latest')],
              ] as const
            }
          />
        </>
      }
    >
      <div className="filter-bar">
        <Filters
          kinds={unique(events.map((e) => e.kind))}
          values={events.map((e) => e.kind)}
          kind={kind}
          setKind={setKind}
        />
        <SearchBox value={query} onChange={setQuery} placeholder={t('筛选事件', 'Search events')} />
      </div>
      <div className="log-list scroll">
        {!filtered.length && <Empty />}
        {filtered.slice(0, count).map((ev, i) => {
          const it = ev.item ? session.items[ev.item - 1] : undefined
          const description = ev.title === 'compaction' ? t('上下文已压缩', 'Context compacted') : ev.title
          return (
            <div key={ev.line + '-' + i} className={'event-row ' + (ev.step === selected ? 'current' : '')}>
              <button
                className="step-link"
                onClick={() => choose(ev.step > session.steps.length ? null : ev.step)}
                title={t('定位步骤', 'Go to step')}
              >
                #{ev.step}
              </button>
              <button
                className="event-text"
                title={description}
                onClick={() => (it ? inspect(it) : choose(ev.step > session.steps.length ? null : ev.step))}
              >
                <Dot shade={color[ev.kind]} />
                <b>{label(ev.kind)}</b>
                <span>{description}</span>
              </button>
              {ev.delta != null && (
                <span className={ev.delta >= 0 ? 'positive' : 'negative'}>
                  {ev.estimated ? '≈' : ''}
                  {signed(ev.delta)}
                </span>
              )}
              <time>{clock(ev.time)}</time>
            </div>
          )
        })}
        <Limit num={count} total={filtered.length} more={() => setCount((c) => c + 100)} />
      </div>
    </Panel>
  )
}
function Path({ path, cwd }: { path: string; cwd: string }) {
  const display =
    cwd && (path.startsWith(cwd + '/') || path.startsWith(cwd + '\\')) ? path.slice(cwd.length + 1) : path
  const parts = display.split(/[\\/]/)
  const name = parts.pop()
  return (
    <span className="file-path" title={path}>
      <span>{parts.length ? parts.join('/') + '/' : ''}</span>
      <b>{name}</b>
    </span>
  )
}
function diffCount(ops: FileOp[]) {
  let added = 0,
    removed = 0
  for (const op of ops)
    if (!op.error) {
      added += op.added || 0
      removed += op.removed || 0
    }
  return { added, removed }
}
function Lines({ delta }: { delta: ReturnType<typeof diffCount> }) {
  return delta.added || delta.removed ? (
    <span className="lines">
      <span className="positive">+{delta.added}</span> <span className="negative">−{delta.removed}</span>
    </span>
  ) : null
}
export function FileActivity({ session, selected, inspect, choose, focus }: { focus?: ActivityFocus } & Props) {
  const { settings } = useApp()
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState(settings.files)
  const [count, setCount] = useState(50)
  useEffect(() => {
    if (focus?.file) {
      setKind(focus.file)
      setQ('')
    }
  }, [focus])
  const ops = session.files.filter((op) => !selected || op.step <= selected)
  const byPath = new Map<string, FileOp[]>()
  for (const op of ops) {
    if ((kind !== 'all' && op.kind !== kind) || !op.path.toLowerCase().includes(q.trim().toLowerCase())) continue
    if (!byPath.has(op.path)) byPath.set(op.path, [])
    byPath.get(op.path)!.push(op)
  }
  const groups = [...byPath.entries()].map(([path, ops]) => ({ path, ops, ...diffCount(ops), last: ops.at(-1)! }))
  groups.sort((a, b) =>
    sort === 'count'
      ? b.ops.length - a.ops.length || b.last.time - a.last.time
      : sort === 'last'
        ? b.last.time - a.last.time
        : sort === 'path'
          ? a.path.localeCompare(b.path)
          : b.added + b.removed - a.added - a.removed,
  )
  return (
    <Panel
      id="files"
      className="file-card"
      title={t('文件活动', 'File activity')}
      icon={Files}
      actions={
        <>
          <span className="count">
            {selected ? '≤ #' + selected + ' · ' : ''}
            {groups.length} {t('个文件', 'files')}
          </span>
          <Lines delta={diffCount([...byPath.values()].flat())} />
          <select
            value={sort}
            aria-label={t('文件排序', 'File ordering')}
            onChange={(e) => setSort(e.target.value as typeof sort)}
          >
            <option value="count">{t('次数', 'Count')}</option>
            <option value="last">{t('最近', 'Recent')}</option>
            <option value="lines">{t('改动行数', 'Lines')}</option>
            <option value="path">{t('路径', 'Path')}</option>
          </select>
        </>
      }
    >
      <div className="filter-bar">
        <Filters
          kinds={['read', 'write', 'search', 'image']}
          values={ops.map((op) => op.kind)}
          kind={kind}
          setKind={setKind}
        />
        <SearchBox value={q} onChange={setQ} placeholder={t('搜索文件路径', 'Search paths')} />
      </div>
      <div className="log-list scroll">
        {!groups.length && <Empty />}
        {groups.slice(0, count).map((g) => (
          <Fold
            key={g.path}
            title={
              <>
                <FileCode2 size={15} className="file-icon" />
                <Path path={g.path} cwd={session.meta.cwd} />
                <Lines delta={g} />
                <span className="space" />
                {unique(g.ops.map((o) => o.kind)).map((k) => (
                  <span className="op" key={k}>
                    <Dot name={k} />
                    {label(k)} {g.ops.filter((o) => o.kind === k).length}
                  </span>
                ))}
              </>
            }
          >
            <div className="path-full">
              <code>{g.path}</code>
              <Copy text={g.path} />
            </div>
            {g.ops
              .slice()
              .reverse()
              .map((op, i) => {
                const command = op.command != null ? session.commands[op.command] : null
                return (
                  <div key={i} className="operation">
                    <div>
                      <button
                        className="step-link"
                        onClick={() => choose(op.step > session.steps.length ? null : op.step)}
                      >
                        #{op.step}
                      </button>
                      <b>{label(op.kind)}</b> <span>{op.tool}</span>
                      {op.inferred && <em>{t('推断', 'Inferred')}</em>}
                      {op.error && <em className="negative">{label('failed')}</em>}
                      {!!op.hits && (
                        <em>
                          {op.hits} {t('处命中', 'hits')}
                        </em>
                      )}
                      <Lines delta={diffCount([op])} />
                      <span className="space" />
                      <time>{clock(op.time)}</time>
                      {op.item && (
                        <button
                          className="text-btn"
                          title={t('查看工具调用', 'Inspect tool')}
                          onClick={() => inspect(session.items[op.item! - 1])}
                        >
                          <ArrowUpRight size={15} />
                        </button>
                      )}
                    </div>
                    {command && <code className="clip">{command.text}</code>}
                    {op.body && <BodyView id={op.body} session={session} />}
                  </div>
                )
              })}
          </Fold>
        ))}
        <Limit num={count} total={groups.length} more={() => setCount((c) => c + 100)} />
      </div>
      <div className="caption">
        {t(
          '命令推断的路径已标记。行数来自日志中的补丁。',
          'Inferred paths are marked. Line totals come from recorded patches.',
        )}
      </div>
    </Panel>
  )
}
function CommandEntry({ cmd, session, choose, inspect }: { cmd: Command } & Props) {
  return (
    <Fold
      className="command-line"
      title={
        <>
          <i className={'status-dot ' + cmd.status} />
          <code>{cmd.text}</code>
          {cmd.exit != null && cmd.exit !== 0 && <span className="negative">exit {cmd.exit}</span>}
          <span>{duration(cmd.duration)}</span>
          <span className="step-id">#{cmd.step}</span>
        </>
      }
    >
      <div className="command-body">
        <div className="body-meta">
          <b>{label(cmd.status)}</b>
          <span>
            {clock(cmd.time)} · {cmd.source}
          </span>{' '}
          <code>{cmd.cwd}</code>
          <span className="space" />
          <button className="text-btn" onClick={() => choose(cmd.step > session.steps.length ? null : cmd.step)}>
            #{cmd.step}
          </button>
          {cmd.item && (
            <button className="text-btn" onClick={() => inspect(session.items[cmd.item! - 1])}>
              {t('工具调用', 'Tool call')}
              <ArrowUpRight size={13} />
            </button>
          )}
        </div>
        {cmd.fullCommand ? (
          <BodyView session={session} id={cmd.fullCommand} />
        ) : (
          <div className="cmd-copy">
            <pre>{cmd.text}</pre>
            <Copy text={cmd.text} />
          </div>
        )}
        <BodyView session={session} id={cmd.body} />
      </div>
    </Fold>
  )
}
export function Commands(props: Props & { focus?: ActivityFocus }) {
  const { session, focus } = props
  const [q, setQ] = useState('')
  const [program, setProgram] = useState('')
  const [status, setStatus] = useState('all')
  const [count, setCount] = useState(60)
  const [order, setOrder] = useState<'latest' | 'slow' | 'first'>('latest')
  const all = session.commands
  const programs = useMemo(() => {
    const map = new Map<string, number>()
    for (const c of all) for (const p of c.programs) map.set(p, (map.get(p) || 0) + 1)
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [all])
  useEffect(() => {
    if (focus?.program != null) {
      setProgram(focus.program)
      setQ(focus.program)
      setStatus('all')
    }
  }, [focus])
  const commands = all.filter(
    (c) =>
      (status === 'all' || c.status === status) &&
      (program
        ? c.programs.includes(program)
        : (c.text + ' ' + c.cwd + ' #' + c.step).toLowerCase().includes(q.toLowerCase().trim())),
  )
  if (order === 'latest') commands.reverse()
  else if (order === 'slow') commands.sort((a, b) => (b.duration || 0) - (a.duration || 0))
  const ms = all.reduce((a, c) => a + (c.duration || 0), 0)
  return (
    <Panel
      id="commands"
      className="commands-card"
      title={t('命令执行', 'Command executions')}
      icon={SquareTerminal}
      actions={
        <>
          <span className="count">
            {commands.length} / {all.length}
          </span>
          <span>
            {t('累计耗时', 'Total duration')} {duration(ms)}
          </span>
        </>
      }
    >
      {!all.length ? (
        <Empty />
      ) : (
        <div className="commands-area">
          <aside className="programs">
            <b>
              {t('程序分布', 'Programs')} <span className="count">{programs.length}</span>
            </b>
            <div className="scroll">
              {programs.map(([name, n]) => (
                <button
                  key={name}
                  className={name === program ? 'active' : ''}
                  onClick={() => {
                    const next = name === program ? '' : name
                    setProgram(next)
                    setQ(next)
                  }}
                >
                  <span>
                    <Dot shade={nameColorOf(name)} />
                    <code>{name}</code>
                    <b>× {n}</b>
                  </span>
                  <i style={{ width: pct(n, programs[0][1]), background: nameColorOf(name) }} />
                </button>
              ))}
            </div>
          </aside>
          <div className="command-list">
            <div className="filter-bar">
              <Filters
                kinds={['done', 'failed', 'running', 'aborted', 'unknown']}
                values={all.map((c) => c.status)}
                kind={status}
                setKind={setStatus}
              />
              <SearchBox
                value={q}
                onChange={(s) => {
                  setQ(s)
                  setProgram('')
                }}
                placeholder={t('搜索命令、目录或 #步骤', 'Search command, cwd, #step')}
              />
              <Segment
                value={order}
                onChange={setOrder}
                options={
                  [
                    ['latest', label('latest')],
                    ['first', t('最早', 'First')],
                    ['slow', t('最慢', 'Slowest')],
                  ] as const
                }
              />
            </div>
            <div className="scroll">
              {commands.length ? (
                commands.slice(0, count).map((c) => <CommandEntry {...props} cmd={c} key={c.body} />)
              ) : (
                <Empty />
              )}
              <Limit num={count} total={commands.length} more={() => setCount((c) => c + 100)} />
            </div>
          </div>
        </div>
      )}
    </Panel>
  )
}
