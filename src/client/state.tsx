import { createContext, useContext, useEffect, useState } from 'react'
import type { Catalog, Prices, Session, Summary } from '../core/types'
import { standard } from '../core/prices'
import type { Metric } from '../core/timeline'
export type { Metric } from '../core/timeline'

export type Tab = 'context' | 'fleet' | 'conversation' | 'panel'
export type Range = 'today' | '7d' | '30d' | 'all'
export type Prefs = {
  theme: 'light' | 'dark' | 'auto'
  lang: 'zh' | 'en'
  polling: boolean
  sidebar: boolean
  range: Range
  metric: Metric
  unit: 'step' | 'turn'
  mode: 'total' | 'delta'
  baseline: 'step' | 'turn'
  sort: 'time' | 'size' | 'name'
  files: 'count' | 'lines' | 'path' | 'last'
  autoFit: number
  prices: Prices
  density: 'standard' | 'compact'
  markdown: boolean
  grouped: boolean
  showFleet: boolean
  showStats: boolean
}
export const defaults: Prefs = {
  theme: 'auto',
  lang: 'zh',
  polling: true,
  sidebar: true,
  range: '30d',
  metric: 'duration',
  unit: 'step',
  mode: 'total',
  baseline: 'step',
  sort: 'time',
  files: 'count',
  autoFit: 100,
  prices: standard,
  density: 'standard',
  markdown: false,
  grouped: false,
  showFleet: true,
  showStats: true,
}
const prefKey = 'ccv:prefs:1'
export function loadPrefs(): Prefs {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(prefKey) || '{}') }
  } catch {
    return defaults
  }
}
export function applyPrefs(prefs: Prefs) {
  const html = document.documentElement
  html.lang = prefs.lang === 'en' ? 'en' : 'zh-CN'
  html.dataset.theme =
    prefs.theme === 'auto' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : prefs.theme
  html.dataset.density = prefs.density
  try {
    localStorage.setItem(prefKey, JSON.stringify(prefs))
  } catch {
    /* private mode */
  }
}
export const t = (zh: string, en: string) => (document.documentElement.lang === 'en' ? en : zh)
export const labels: Record<string, [string, string]> = {
  system: ['系统提示词', 'System'],
  tools: ['工具定义', 'Tool schemas'],
  user: ['用户消息', 'User input'],
  inject: ['注入内容', 'Injections'],
  skill: ['技能注入', 'Skills'],
  assistant: ['助手消息', 'Assistant'],
  tool: ['工具结果', 'Tool results'],
  calls: ['工具调用', 'Tool calls'],
  reasoning: ['推理', 'Reasoning'],
  answers: ['模型回复', 'Answers'],
  other: ['其他', 'Other'],
  wait: ['模型等待', 'Model wait'],
  answer: ['回复生成', 'Generation'],
  execution: ['工具执行', 'Tools'],
  compact: ['压缩', 'Compaction'],
  prune: ['回滚', 'Rollback'],
  model: ['模型切换', 'Model change'],
  mode: ['模式切换', 'Mode change'],
  agent: ['Agent 协作', 'Agents'],
  plan: ['计划', 'Plan'],
  error: ['异常', 'Error'],
  question: ['询问', 'Question'],
  web: ['网页搜索', 'Web'],
  message: ['消息', 'Message'],
  report: ['回报', 'Report'],
  delegate: ['委派', 'Delegation'],
  stop: ['终止', 'Stop'],
  running: ['进行中', 'Running'],
  complete: ['运行结束', 'Run ended'],
  done: ['已完成', 'Completed'],
  failed: ['失败', 'Failed'],
  aborted: ['已中断', 'Interrupted'],
  unknown: ['未确认', 'Unknown'],
  read: ['读取', 'Read'],
  write: ['写入', 'Write'],
  search: ['搜索', 'Search'],
  image: ['图片', 'Images'],
  call: ['调用', 'Call'],
  schema: ['定义', 'Schema'],
  result: ['结果', 'Result'],
  summary: ['压缩摘要', 'Summary'],
  all: ['全部', 'All'],
  turn: ['轮次', 'Turn'],
  step: ['步骤', 'Step'],
  latest: ['最新', 'Newest'],
}
export const label = (key: string) => (Object.hasOwn(labels, key) ? t(...labels[key]) : key)
export const color: Record<string, string> = {
  system: 'var(--color-indigo-500)',
  tools: 'var(--color-amber-500)',
  user: 'var(--color-green-500)',
  inject: 'var(--color-purple-500)',
  skill: 'var(--color-orange-500)',
  assistant: 'var(--color-blue-500)',
  tool: 'var(--color-teal-500)',
  calls: 'var(--color-teal-500)',
  reasoning: '#8c55ee',
  answers: 'var(--color-pink-500)',
  other: '#96a3b8',
  wait: 'var(--color-blue-500)',
  answer: 'var(--color-pink-500)',
  execution: 'var(--color-teal-500)',
  compact: '#e05c65',
  prune: '#9b68e3',
  model: '#3476eb',
  mode: '#5660ee',
  agent: '#0eb4a4',
  plan: '#20a671',
  error: 'var(--danger)',
  question: '#c48427',
  web: '#3587cf',
  delegate: '#8261ee',
  message: '#3877ed',
  report: '#00ab82',
  stop: '#dd4663',
  read: '#3587e7',
  write: '#12af77',
  search: '#d49422',
  image: '#dc59a4',
  complete: '#66929f',
}
export function fmt(n: number | undefined, precision = 1) {
  if (n == null || !Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  const div = a >= 1e9 ? 1e9 : a >= 1e6 ? 1e6 : a >= 1e3 ? 1e3 : 1
  return (
    Number((n / div).toFixed(div === 1 ? 0 : precision)) +
    (div === 1e9 ? 'B' : div === 1e6 ? 'M' : div === 1e3 ? 'k' : '')
  )
}
export const signed = (n: number) => (n > 0 ? '+' : '') + fmt(n)
export const full = (v?: number) => (v == null ? '—' : v.toLocaleString('en-US'))
export const pct = (n: number, d?: number, prec = 1) =>
  d && Number.isFinite(n / d) ? ((100 * n) / d).toFixed(prec) + '%' : '—'
export const money = (v: number | null) =>
  v == null
    ? '—'
    : '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: v < 0.1 ? 4 : 2 })
export const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 8)
export function dateText(ms: number, year = false) {
  const d = new Date(ms)
  return [year ? d.getFullYear() : null, d.getMonth() + 1, d.getDate()]
    .filter((n) => n != null)
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
}
export function duration(ms: number | undefined) {
  if (ms == null || !Number.isFinite(ms)) return '—'
  if (ms === 0) return '0s'
  if (ms < 1) return '<1ms'
  if (ms < 1000) return Math.round(ms) + 'ms'
  if (ms < 60000) return Number((ms / 1000).toFixed(1)) + 's'
  const s = Math.round(ms / 1000)
  return s >= 3600
    ? Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm'
    : Math.floor(s / 60) + 'm ' + (s % 60) + 's'
}
export function ago(time: number) {
  const min = Math.max(0, Math.floor((Date.now() - time) / 60000))
  if (min < 1) return t('刚刚', 'now')
  if (min < 60) return min + t(' 分钟前', 'm ago')
  if (min < 1440) return Math.floor(min / 60) + t(' 小时前', 'h ago')
  if (min < 10080) return Math.floor(min / 1440) + t(' 天前', 'd ago')
  return dateText(time)
}
export const warnings: Record<string, [string, string]> = {
  noWindow: ['日志未提供窗口上限。', 'Window limit not recorded.'],
  noMeta: ['缺少会话元数据。', 'Session metadata is missing.'],
  unmetered: ['部分步骤没有用量记录，累计值只含实报数。', 'Unmetered steps are excluded from usage totals.'],
  inherited: ['包含继承的上下文，已排除继承用量。', 'Inherited messages are shown without double-counting usage.'],
  incompleteCompaction: ['未记录压缩后的完整消息列表。', 'Full replacement history was unavailable.'],
  opaqueSummary: ['部分压缩摘要未记录可读文本。', 'Some compaction summaries have no readable text.'],
  malformed: ['跳过了不完整或无效的日志行。', 'Skipped partial or malformed records.'],
  missingParent: ['找不到完整的历史分页或父会话。', 'A page or parent session is missing.'],
  unknownItems: ['有未支持的消息类型。', 'Some message types are unsupported.'],
}
export function familyOf(id: string, all: Summary[]) {
  const ids = new Set([id]),
    map = new Map(all.map((s) => [s.id, s]))
  for (const key of ids) {
    const p = map.get(key)?.parent
    if (p && map.has(p)) ids.add(p)
    for (const s of all) if (s.parent === key) ids.add(s.id)
  }
  return all
    .filter((s) => ids.has(s.id))
    .sort((a, b) => Number(!!a.parent) - Number(!!b.parent) || a.started - b.started)
}

export type Route = { id?: string; tab: Tab }
export type AppState = {
  settings: Prefs
  change: (p: Partial<Prefs>) => void
  openSettings: () => void
  catalog: Catalog
  route: Route
  navigate: (id?: string, tab?: Tab) => void
  refresh: () => void
  toast: (message: string) => void
}
export const State = createContext<AppState>(null!)
export const useApp = () => useContext(State)
const fragment = new URLSearchParams(location.hash.slice(1))
let credential = fragment.get('key') || ''
export let openedFrom = fragment.get('from')
try {
  if (fragment.has('key')) {
    sessionStorage.setItem('ccv:access', credential)
    if (openedFrom !== null) sessionStorage.setItem('ccv:from', openedFrom)
    else sessionStorage.removeItem('ccv:from')
  } else {
    credential = sessionStorage.getItem('ccv:access') || ''
    openedFrom = sessionStorage.getItem('ccv:from')
  }
} catch {
  /* Continue in memory when site storage is disabled. */
}
if (fragment.has('key')) {
  fragment.delete('key')
  fragment.delete('from')
  history.replaceState(null, '', location.pathname + (fragment.size ? '#' + fragment : ''))
}
export function getRoute(): Route {
  const hash = new URLSearchParams(location.hash.slice(1))
  const id = hash.get('session') || undefined
  const tab = hash.get('tab')
  return { id, tab: tab === 'fleet' || tab === 'conversation' || tab === 'panel' ? tab : 'context' }
}
export const threadLink = (id: string) =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ? 'codex://threads/' + id : undefined
export async function api<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch('/api/' + path, {
    headers: { Authorization: 'Bearer ' + credential },
    cache: 'no-store',
    signal,
    redirect: 'error',
  })
  if (!res.ok) throw new Error(String(res.status))
  return (await res.json()) as T
}
export const sessionPath = (id: string) => 'sessions/' + encodeURIComponent(id)
export function useData<T>(path: string | undefined, revision?: string | number) {
  const [state, set] = useState<{ path?: string; data?: T; error?: string }>({})
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!path) return
    const controller = new AbortController()
    api<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) set({ path, data })
      })
      .catch((err) => {
        if (!controller.signal.aborted)
          set((prev) => ({ path, error: err.message, data: prev.path === path ? prev.data : undefined }))
      })
    return () => controller.abort()
  }, [path, revision, attempt])
  return {
    data: path === state.path ? state.data : undefined,
    error: path === state.path ? state.error : undefined,
    retry: () => retry((x) => x + 1),
  }
}
export const isSession = (value: Session | undefined, id: string) => value && value.meta.id === id
export function download(content: string, filename: string, mime = 'application/json') {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function safeCSV(rows: (string | number)[][]) {
  return (
    '\uFEFF' +
    rows
      .map((row) =>
        row
          .map((cell) => {
            const str = String(cell)
            return (
              '"' +
              (typeof cell === 'string' && /^[\s]*[=+@-]/.test(str) ? "'" : '') +
              str.replaceAll('"', '""') +
              '"'
            )
          })
          .join(','),
      )
      .join('\r\n')
  )
}
