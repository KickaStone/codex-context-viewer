import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  ChartPie,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Folder,
  FolderOpen,
  LayoutDashboard,
  Menu,
  Moon,
  Network,
  PanelLeft,
  PanelRight,
  Maximize2,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react'
import { type Catalog, type Session, type Summary } from '../core/types'
import {
  t,
  api,
  applyPrefs,
  loadPrefs,
  getRoute,
  openedFrom,
  threadLink,
  sessionPath,
  useData,
  State,
  ago,
  type Prefs,
  type Tab,
  useApp,
} from './state'
import { Dialog, Empty, Failure, IconButton, Loading, SearchBox } from './ui'
import { Overview } from './overview'
import { ExportDialog, SessionView } from './session'
import { FleetPage } from './fleet'
import { Settings as SettingsDialog } from './settings'
import './style.css'
import './dashboard.css'
import './responsive.css'

const initial = loadPrefs()
applyPrefs(initial)
const blank: Catalog = { revision: -1, sessions: [], total: 0, pending: 0, errors: 0, demo: false }
function useCatalog(live: boolean) {
  const [catalog, set] = useState(blank)
  const [error, fail] = useState('')
  const [busy, loading] = useState(false)
  const revision = useRef(-1)
  const request = useRef<AbortController | null>(null)
  const refresh = useCallback(async (force = false) => {
    if (request.current && !force) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    if (force) loading(true)
    try {
      const data = await api<Catalog>('catalog?revision=' + (force ? -1 : revision.current), controller.signal)
      if (controller.signal.aborted) return
      fail('')
      if (data.sessions) {
        revision.current = data.revision
        if (openedFrom !== null) data.current = openedFrom || undefined
        set(data)
      }
    } catch (e) {
      if (!controller.signal.aborted) fail((e as Error).message)
    } finally {
      if (!controller.signal.aborted) {
        loading(false)
        request.current = null
      }
    }
  }, [])
  useEffect(() => {
    void refresh()
    return () => {
      request.current?.abort()
      request.current = null
    }
  }, [refresh])
  useEffect(() => {
    if (!live && !catalog.pending) return
    const tick = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(tick, catalog.pending ? 550 : 4000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [catalog.pending, live, refresh])
  return { catalog, error, busy, refresh }
}
function Title({ s }: { s: Summary }) {
  return (
    <>
      <i className={'status-dot ' + s.state} />
      {s.archived && <Archive size={12} />}
      <span>{s.title}</span>
      <time>{ago(s.updated)}</time>
    </>
  )
}
function Sidebar({ close, search, mobile }: { close: () => void; search: () => void; mobile: boolean }) {
  const { catalog, route, navigate, openSettings, settings, change } = useApp()
  const groups = useMemo(() => {
    const groups = new Map<string, Summary[]>()
    for (const s of catalog.sessions) {
      if (s.archived && s.id !== route.id) continue
      if (!groups.has(s.cwd)) groups.set(s.cwd, [])
      groups.get(s.cwd)!.push(s)
    }
    return [...groups]
  }, [catalog.sessions, route.id])
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const [more, setMore] = useState<string[]>([])
  const selected = catalog.sessions.find((m) => m.id === route.id)
  useEffect(() => {
    if (selected) setOpened((prev) => ({ ...prev, [selected.cwd]: true }))
  }, [selected?.id])
  const current = catalog.current && catalog.sessions.find((m) => m.id === catalog.current)
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/icon.svg" width="26" height="26" alt="" />
        <strong>
          Codex <span>Context</span>
        </strong>
        <IconButton title={t('收起侧栏', 'Collapse sidebar')} icon={mobile ? X : PanelLeft} onClick={close} />
      </div>
      <button className="quick-search" onClick={search}>
        <Search size={15} />
        {t('搜索会话', 'Search sessions')}
        <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd>
      </button>
      <nav>
        <button className={!route.id ? 'selected' : ''} onClick={() => navigate()}>
          <LayoutDashboard size={16} />
          {t('上下文洞察', 'Context insights')}
        </button>
        {current && (
          <button className={route.id === current.id ? 'here' : ''} onClick={() => navigate(current.id)}>
            <ChartPie size={16} />
            {t('当前会话', 'Current thread')}
            <ArrowRight size={14} />
          </button>
        )}
      </nav>
      <div className="sidebar-label">
        <b>{t('工作区', 'Workspaces')}</b>
        <span>{groups.length}</span>
      </div>
      <div className="workspace-list scroll">
        {groups.map(([cwd, all], i) => {
          const open = Object.hasOwn(opened, cwd) ? opened[cwd] : i < 3 || cwd === selected?.cwd
          const visible = more.includes(cwd) ? all : all.filter((s, j) => j < 6 || s.id === route.id)
          const Icon = open ? FolderOpen : Folder
          return (
            <div className="workspace" key={cwd}>
              <button
                className="project-name"
                title={cwd}
                onClick={() => setOpened((prev) => ({ ...prev, [cwd]: !open }))}
                aria-expanded={open}
              >
                <Icon size={15} />
                <b>{all[0].project}</b>
                <span>{all.length}</span>
                <ChevronDown size={13} />
              </button>
              {open && (
                <div className="side-list">
                  {visible.map((s) => (
                    <button
                      key={s.id}
                      className={(s.id === route.id ? 'selected ' : '') + (s.parent ? 'child' : '')}
                      onClick={() => navigate(s.id)}
                      title={s.title}
                    >
                      <Title s={s} />
                    </button>
                  ))}
                  {visible.length < all.length && (
                    <button className="side-more" onClick={() => setMore([...more, cwd])}>
                      {t('另有 ', 'Show ')}
                      {all.length - visible.length}
                      {t(' 个会话', ' more')}
                      <ChevronRight size={11} />
                    </button>
                  )}
                </div>
              )}
            </div>
          )
        })}
        {!groups.length && (
          <div className="caption">
            {catalog.pending ? t('正在索引…', 'Indexing…') : t('暂无工作区', 'No workspaces')}
          </div>
        )}
      </div>
      <footer>
        <button className="side-settings" onClick={openSettings}>
          <Settings size={16} />
          {t('查看器设置', 'Settings')}
        </button>
        <IconButton
          title={t('切换明暗主题', 'Toggle theme')}
          icon={settings.theme === 'dark' ? Sun : Moon}
          onClick={() => change({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        />
        <div>
          <ShieldCheck size={14} />
          {catalog.demo ? t('演示数据', 'Demo data') : t('仅本机 · 只读', 'Local · read-only')}
          <span>v1.0.1</span>
        </div>
      </footer>
    </aside>
  )
}
function Finder({ close }: { close: () => void }) {
  const { catalog, navigate } = useApp()
  const [q, setQ] = useState('')
  const [index, setIndex] = useState(0)
  const matches = catalog.sessions.filter((s) =>
    [s.title, s.id, s.cwd, s.model, s.agent, s.lastUser].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  const list = useRef<HTMLDivElement>(null)
  const pick = (n: number) => {
    if (matches[n]) {
      navigate(matches[n].id)
      close()
    }
  }
  useEffect(() => {
    list.current?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }, [index])
  return (
    <Dialog title={t('搜索会话', 'Search sessions')} onClose={close} className="finder">
      <div
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => Math.max(0, Math.min(matches.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))))
          }
          if (e.key === 'Enter') pick(index)
        }}
      >
        <SearchBox
          autoFocus
          value={q}
          onChange={(x) => {
            setQ(x)
            setIndex(0)
          }}
          placeholder={t('搜索标题、工作区、模型、ID 或用户消息', 'Title, workspace, model, ID or user message')}
        />
        <div className="search-results scroll" ref={list}>
          {matches.map((s, i) => (
            <button key={s.id} className={i === index ? 'selected' : ''} onClick={() => pick(i)}>
              <div>
                <Title s={s} />
              </div>
              <small>
                {s.project} · {s.model} · {s.id}
              </small>
            </button>
          ))}
          {!matches.length && <Empty>{t('没有匹配的会话', 'No matches')}</Empty>}
        </div>
      </div>
    </Dialog>
  )
}
function Shell() {
  const [settings, setPrefs] = useState(initial)
  const [route, setRoute] = useState(getRoute)
  const [dialog, show] = useState<'settings' | 'search' | 'export' | ''>('')
  const [notice, toast] = useState('')
  const [mobile, setMobile] = useState(window.innerWidth < 960)
  const [side, setSide] = useState(false)
  const { catalog, error, busy, refresh } = useCatalog(settings.polling)
  const [refreshN, bump] = useState(0)
  const { sessions } = catalog
  const current =
    route.id === 'current'
      ? catalog.current
      : route.id === 'latest'
        ? sessions.find((s) => !s.parent && !s.archived)?.id
        : route.id
  const id = current && /^[\w-]+$/.test(current) ? current : undefined
  const meta = sessions.find((m) => m.id === id)
  const detail = useData<Session>(id ? sessionPath(id) : undefined, (meta?.revision || '') + '-' + refreshN)
  const session = detail.data
  const active = session?.meta || meta
  const panel = !!id && route.tab === 'panel'
  const sideShown = !panel && (mobile ? side : settings.sidebar)
  const hide = () => (mobile ? setSide(false) : change({ sidebar: false }))
  const change = useCallback(
    (p: Partial<Prefs>) => {
      const next = { ...settings, ...p }
      applyPrefs(next)
      setPrefs(next)
    },
    [settings],
  )
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const update = () => applyPrefs(settings)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [settings])
  function navigate(id?: string, tab: Tab = 'context') {
    const args = new URLSearchParams()
    if (id) args.set('session', id)
    if (tab !== 'context') args.set('tab', tab)
    const next = args.size ? '#' + args : ''
    if (location.hash !== next) history.pushState(null, '', location.pathname + next)
    setRoute({ id, tab })
    setSide(false)
  }
  async function reload() {
    await refresh(true)
    bump((n) => n + 1)
  }
  useEffect(() => {
    const pop = () => setRoute(getRoute())
    const resize = () => setMobile(window.innerWidth < 960)
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show((d) => (d === 'search' ? '' : 'search'))
      } else if (e.key === 'Escape') setSide(false)
    }
    window.addEventListener('hashchange', pop)
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('hashchange', pop)
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: 0 })
  }, [id, route.tab])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => toast(''), 2600)
    return () => clearTimeout(timer)
  }, [notice])
  const tabs: [Tab, ReactNode, typeof ChartPie][] = [
    ['context', t('上下文', 'Context'), ChartPie],
    ['fleet', t('编队', 'Fleet'), Network],
    ['conversation', t('会话记录', 'Transcript'), FileText],
  ]
  const openSettings = () => show('settings')
  const loading = catalog.revision < 0 || (!sessions.length && catalog.pending)
  const isLive = settings.polling && !error
  return (
    <State.Provider
      value={{
        catalog,
        route: { id, tab: route.tab },
        settings,
        change,
        openSettings,
        refresh: reload,
        navigate,
        toast,
      }}
    >
      <div className="shell">
        {mobile && sideShown && (
          <button type="button" aria-label={t('关闭菜单', 'Close menu')} className="veil" onClick={hide} />
        )}
        {sideShown && <Sidebar mobile={mobile} close={hide} search={() => show('search')} />}
        <div className="stage">
          <header className="topbar">
            <div className="top-title">
              {panel ? (
                <IconButton
                  icon={Maximize2}
                  title={t('完整仪表板', 'Full dashboard')}
                  onClick={() => navigate(id)}
                />
              ) : (
                !sideShown && (
                  <IconButton
                    icon={mobile ? Menu : PanelLeft}
                    title={t('打开侧栏', 'Open sidebar')}
                    onClick={() => (mobile ? setSide(true) : change({ sidebar: true }))}
                  />
                )
              )}
              {id && !panel && (
                <IconButton
                  icon={ArrowLeft}
                  title={t('返回洞察', 'Back to insights')}
                  onClick={() => navigate()}
                />
              )}
              <strong title={active?.title}>
                {id ? active?.title || t('读取会话', 'Reading session') : t('全部工作区', 'All workspaces')}
              </strong>
              {active && (
                <span className="meta-hint">
                  <Box size={13} />
                  {active.project} · {active.model}
                </span>
              )}
              <i className="space" />
              {catalog.demo && <em className="demo-tag">{t('演示', 'Demo')}</em>}
              {session && threadLink(session.meta.id) && (
                <a
                  className="return-to-app"
                  href={threadLink(session.meta.id)}
                  title={t('在 Codex 中打开本会话', 'Open this thread in Codex')}
                >
                  Codex <ArrowUpRight size={14} />
                </a>
              )}
              <button
                className={'live ' + (isLive ? '' : 'paused')}
                title={isLive ? t('暂停自动刷新', 'Pause updates') : t('恢复自动刷新', 'Resume updates')}
                onClick={() => change({ polling: !settings.polling })}
              >
                <i />
                {catalog.pending
                  ? catalog.total - catalog.pending + ' / ' + catalog.total
                  : isLive
                    ? t('实时', 'Live')
                    : t('已暂停', 'Paused')}
              </button>
              <IconButton
                icon={RefreshCw}
                title={t('刷新', 'Refresh')}
                className={busy ? 'rotating' : ''}
                onClick={reload}
              />
              <IconButton
                icon={Search}
                title={t('搜索会话', 'Search sessions') + ' · Ctrl K'}
                onClick={() => show('search')}
              />
              {session && (
                <IconButton
                  icon={Download}
                  title={t('导出统计', 'Export statistics')}
                  onClick={() => show('export')}
                />
              )}
              <IconButton icon={Settings} title={t('设置', 'Settings')} onClick={openSettings} />
            </div>
            {id && !panel && (
              <nav className="tabs">
                {tabs
                  .filter(([key]) => key !== 'fleet' || settings.showFleet || route.tab === 'fleet')
                  .map(([key, title, Icon]) => (
                    <button
                      className={route.tab === key ? 'active' : ''}
                      key={key}
                      onClick={() => navigate(id, key)}
                    >
                      <Icon size={15} />
                      {title}
                    </button>
                  ))}
                {route.tab === 'context' && (
                  <div className="jump-links">
                    {[
                      ['timeline', t('时间线', 'Timeline')],
                      ['browser', t('浏览器', 'Browser')],
                      ['events', t('事件', 'Events')],
                      ['files', t('文件', 'Files')],
                      ['commands', t('命令', 'Commands')],
                    ].map(([key, title]) => (
                      <button
                        key={key}
                        onClick={() => document.getElementById(key)?.scrollIntoView({ block: 'start' })}
                      >
                        {title}
                      </button>
                    ))}
                  </div>
                )}
                <button
                  className="open-panel"
                  title={t('精简面板', 'Quick panel')}
                  aria-label={t('精简面板', 'Quick panel')}
                  onClick={() => navigate(id, 'panel')}
                >
                  <PanelRight size={15} />
                  <span>{t('精简面板', 'Quick panel')}</span>
                </button>
              </nav>
            )}
            {!!catalog.pending && (
              <div
                className="scan-progress"
                style={{ width: 100 - (catalog.pending / catalog.total) * 100 + '%' }}
              />
            )}
          </header>
          <main>
            {error && <Failure error={error} retry={reload} />}
            {!!catalog.errors && (
              <div className="warning">
                {catalog.errors} {t('份日志或目录无法读取，已跳过。', 'unreadable logs or directories skipped.')}
              </div>
            )}
            {id ? (
              <>
                {detail.error && <Failure error={detail.error} retry={detail.retry} />}
                {session ? (
                  route.tab === 'fleet' ? (
                    <FleetPage key={id} session={session} />
                  ) : (
                    <SessionView key={id} session={session} />
                  )
                ) : (
                  !detail.error && <Loading />
                )}
              </>
            ) : loading ? (
              !error && <Loading>{t('正在索引本机 Codex 会话…', 'Indexing local Codex sessions…')}</Loading>
            ) : !catalog.sessions.length ? (
              <Empty>
                <b>{t('未找到本机会话', 'No local sessions found')}</b>
                <p>
                  {t(
                    '请确认 CODEX_HOME 下的 sessions 或 archived_sessions 目录包含 Codex 日志。',
                    'Check sessions or archived_sessions under CODEX_HOME.',
                  )}
                </p>
                <button className="outline" onClick={reload}>
                  {t('重新扫描', 'Rescan')}
                </button>
              </Empty>
            ) : (
              <Overview />
            )}
          </main>
        </div>
        {dialog === 'settings' && <SettingsDialog close={() => show('')} />}
        {dialog === 'search' && <Finder close={() => show('')} />}
        {dialog === 'export' && session && <ExportDialog session={session} close={() => show('')} />}
        {notice && (
          <div role="status" className="toast">
            {notice}
          </div>
        )}
      </div>
    </State.Provider>
  )
}
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <Failure error="render" retry={() => location.reload()} /> : this.props.children
  }
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <Shell />
  </Boundary>,
)
