import { useEffect, useId, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import {
  Check,
  ChevronDown,
  Clipboard,
  Database,
  Inbox,
  LoaderCircle,
  Search,
  Timer,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react'
import { categories, type Billed, type Parts, type Timing, type Usage } from '../core/types'
import { sum } from '../core/metrics'
import { t, label, color, duration, pct, full, fmt, useApp } from './state'

export type Props = { children?: ReactNode; className?: string }
export function Panel({
  children,
  icon: Icon,
  title,
  actions,
  id,
  className = '',
  note,
}: { icon: LucideIcon; title: ReactNode; actions?: ReactNode; id?: string; note?: string } & Props) {
  return (
    <section id={id} className={'panel ' + className}>
      <header className="panel-head">
        <h2 title={note}>
          <Icon size={15} />
          {title}
        </h2>
        {actions && <div className="panel-actions">{actions}</div>}
      </header>
      {children}
    </section>
  )
}
export function IconButton({
  title,
  icon: Icon,
  onClick,
  active = false,
  className = '',
  disabled,
  size = 16,
}: {
  title: string
  icon: LucideIcon
  onClick: () => void
  active?: boolean
  className?: string
  disabled?: boolean
  size?: number
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      className={'icon-btn ' + className + (active ? ' on' : '')}
      onClick={onClick}
      disabled={disabled}
    >
      <Icon size={size} />
    </button>
  )
}
export function Segment<T extends string>({
  value,
  options,
  onChange,
  title,
  className = '',
}: {
  value: T
  options: readonly (readonly [T, ReactNode])[]
  onChange: (v: T) => void
  title?: string
  className?: string
}) {
  return (
    <div className={'segment ' + className} aria-label={title} role="group">
      {options.map(([val, text]) => (
        <button
          key={val}
          type="button"
          aria-pressed={value === val}
          className={value === val ? 'chosen' : ''}
          onClick={() => onChange(val)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder,
  autoFocus = false,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
  autoFocus?: boolean
}) {
  return (
    <label className="search-box">
      <Search size={14} />
      <input
        type="text"
        aria-label={placeholder}
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button type="button" aria-label={t('清空搜索', 'Clear search')} onClick={() => onChange('')}>
          <X size={13} />
        </button>
      )}
    </label>
  )
}
export function Empty({ children, className = '' }: Props) {
  return (
    <div className={'empty ' + className}>
      <Inbox size={22} />
      {children || t('暂无记录', 'No records')}
    </div>
  )
}
export function Loading({ children }: Props) {
  return (
    <div role="status" className="empty">
      <LoaderCircle className="spin" size={19} />
      {children ?? t('正在读取会话…', 'Reading session…')}
    </div>
  )
}
export function Failure({ error, retry }: { error: string; retry: () => void }) {
  const message =
    error === '401'
      ? t('本地访问凭据已失效，请从插件或终端重新打开。', 'Open the viewer again from the plugin or terminal.')
      : error === '404'
        ? t('没有找到这份本地会话。', 'Local session not found.')
        : error === '409'
          ? t('日志已变更，请刷新查看器。', 'The session changed. Refresh the viewer.')
          : error === '422'
            ? t('日志为空、损坏或暂时不可读。', 'Log is empty, unreadable or corrupt.')
            : t(
                '暂时无法连接查看器，检查本地服务是否在运行。',
                'Cannot reach the viewer. Check that the local service is running.',
              )
  return (
    <div className="failure" role="alert">
      <TriangleAlert size={16} />
      <span>{message}</span>
      <button className="outline" onClick={retry}>
        {t('重试', 'Retry')}
      </button>
    </div>
  )
}
export function Copy({ text, name }: { text: string; name?: string }) {
  const [done, setDone] = useState(false)
  const { toast } = useApp()
  const title = name || t('复制', 'Copy')
  return (
    <IconButton
      title={done ? t('已复制', 'Copied') : title}
      icon={done ? Check : Clipboard}
      size={14}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone(true)
          setTimeout(() => setDone(false), 1400)
        } catch {
          toast(t('复制失败，请手动选择文本。', 'Select and copy the text manually.'))
        }
      }}
    />
  )
}
export function Dialog({
  title,
  onClose,
  children,
  className = '',
}: { title: ReactNode; onClose: () => void } & Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className={className}
      aria-labelledby={id}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
    >
      <div className="dialog-wrap">
        <header>
          <h2 id={id}>{title}</h2>
          <IconButton icon={X} title={t('关闭', 'Close')} onClick={onClose} />
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  )
}
export function Dot({ name, shade }: { name?: string; shade?: string }) {
  return <i className="swatch" style={{ background: shade || color[name || ''] || 'var(--muted)' }} />
}
export function useWidth<T extends HTMLElement>(fallback = 550) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const resize = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setWidth(Math.floor(entry.contentRect.width))
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [])
  return [ref, width] as const
}
export type Slice = { name: string; value: number; shade?: string }
export const categorySlices = (parts: Parts) =>
  categories.map((key) => ({ name: key, value: parts[key], shade: color[key] }))
export function Donut({
  slices,
  center,
  caption,
  size = 92,
  thickness = 10,
  highlight,
  onHighlight,
}: {
  slices: Slice[]
  center?: string
  caption?: string
  size?: number
  thickness?: number
  highlight?: string
  onHighlight?: (name?: string) => void
}) {
  const total = slices.reduce((n, s) => n + s.value, 0)
  let pos = 0
  const r = (size - thickness) / 2 - 1,
    c = 2 * Math.PI * r
  return (
    <div className="donut" style={{ height: size, width: size }}>
      <svg
        width={size}
        height={size}
        role="img"
        aria-label={slices.map((s) => label(s.name) + ' ' + pct(s.value, total)).join(', ')}
      >
        <g
          transform={'translate(' + size / 2 + ' ' + size / 2 + ') rotate(-90)'}
          fill="none"
          strokeWidth={thickness}
        >
          <circle r={r} stroke="var(--track)" />
          {slices.map((s) => {
            if (!s.value || !total) return null
            const length = (c * s.value) / total,
              offset = pos
            pos += length
            return (
              <circle
                key={s.name}
                r={r}
                stroke={s.shade ?? color[s.name]}
                strokeDasharray={Math.max(0.15, length - (length > 2 && total !== s.value ? 1 : 0)) + ' ' + c}
                strokeDashoffset={-offset}
                opacity={highlight && highlight !== s.name ? 0.3 : 1}
                onMouseEnter={() => onHighlight?.(s.name)}
                onMouseLeave={() => onHighlight?.()}
              >
                <title>{label(s.name) + ' · ' + pct(s.value, total, 2)}</title>
              </circle>
            )
          })}
        </g>
      </svg>
      {center && (
        <div>
          <strong>{center}</strong>
          {caption && <small>{caption}</small>}
        </div>
      )}
    </div>
  )
}
export function Strip({
  slices,
  limit,
  onPick,
  height,
  highlight,
}: {
  slices: Slice[]
  limit?: number
  onPick?: (name: string) => void
  height?: number
  highlight?: string
}) {
  const total = Math.max(
    limit || 0,
    slices.reduce((n, s) => n + s.value, 0),
  )
  return (
    <div className="strip" style={{ height }}>
      {slices
        .filter((s) => s.value > 0)
        .map((s, i) => {
          const style: CSSProperties = {
            width: (s.value / total) * 100 + '%',
            background: s.shade ?? color[s.name],
            opacity: highlight && highlight !== s.name ? 0.35 : 1,
          }
          const title = label(s.name) + ' · ' + full(s.value) + ' · ' + pct(s.value, total, 2)
          return onPick ? (
            <button aria-label={title} key={i} style={style} title={title} onClick={() => onPick(s.name)} />
          ) : (
            <span key={i} style={style} title={title} />
          )
        })}
    </div>
  )
}
function StatsCard({
  data,
  usage,
  navigate,
  timing = false,
}: {
  data: Billed | Timing
  usage: Usage
  timing?: boolean
  navigate?: (key: string) => void
}) {
  const total = sum(data)
  const [highlight, set] = useState<string>()
  const slices = Object.entries(data)
    .filter(([k, v]) => timing || k !== 'other' || v)
    .map(([k, value]) => ({ name: timing && k === 'tools' ? 'execution' : k, value }))
  const subtitle = timing ? t('活跃时长', 'Active time') : t('累计用量', 'Total tokens')
  const title = timing ? t('耗时统计', 'Time breakdown') : t('Token 统计', 'Token breakdown')
  const speed = (usage.output / Math.max(1, total - ((data as Timing).tools || 0))) * 1000
  return (
    <Panel
      className="stats-card"
      icon={timing ? Timer : Database}
      title={title}
      actions={
        <span className="subtle">
          {timing
            ? t('平均输出', 'Avg output') + ' ' + (speed && total ? fmt(speed) + ' tok/s' : '—')
            : t('缓存命中', 'Cached') + ' ' + pct(usage.cached, usage.input, 2)}
        </span>
      }
      note={
        timing
          ? t(
              '活跃时间按轮次统计。并行工具的时间只计一次，其余依据事件时间估算。',
              'Time per turn. Concurrent tool intervals are merged.',
            )
          : t(
              '累计用量为日志实报。各分类按每一步的可见内容比例估算。',
              'Total usage from Codex. Category shares estimated per request.',
            )
      }
    >
      <div className="stats-content">
        <Donut
          slices={slices}
          center={timing ? duration(total) : fmt(total)}
          caption={subtitle}
          highlight={highlight}
          onHighlight={set}
        />
        <div className="stats-key">
          {slices.map((s) => (
            <button
              key={s.name}
              className={highlight === s.name ? 'hovered' : ''}
              onFocus={() => set(s.name)}
              onBlur={() => set(undefined)}
              onMouseEnter={() => set(s.name)}
              onMouseLeave={() => set(undefined)}
              disabled={!navigate}
              title={label(s.name) + '  ' + (timing ? duration(s.value) : '≈ ' + full(s.value))}
              onClick={() => navigate?.(s.name)}
            >
              <Dot name={s.name} />
              <div>
                <b>{label(s.name)}</b>
                <small>{timing ? duration(s.value) : '≈' + fmt(s.value)}</small>
              </div>
              <strong>{pct(s.value, total)}</strong>
            </button>
          ))}
        </div>
      </div>
      <Strip slices={slices} height={5} highlight={highlight} />
    </Panel>
  )
}
export function Stats({
  billed,
  timing,
  usage,
  navigate,
}: {
  billed: Billed
  timing: Timing
  usage: Usage
  navigate?: (key: string) => void
}) {
  return (
    <div className="twin stats-pair">
      <StatsCard data={billed} usage={usage} navigate={navigate} />
      <StatsCard data={timing} usage={usage} timing />
    </div>
  )
}
export function Fold({
  children,
  title,
  open = false,
  className = '',
}: { title: ReactNode; open?: boolean } & Props) {
  const [show, set] = useState(open)
  return (
    <div className={'fold ' + className}>
      <button type="button" aria-expanded={show} className="fold-title" onClick={() => set(!show)}>
        <ChevronDown size={14} />
        {title}
      </button>
      {show && children}
    </div>
  )
}
