import type { Catalog, Fleet, Parsed, Session, Summary } from '../core/types'
import { readSession } from './read'
import { demoData } from './demo'
import { discover, type Source } from './files'

export class DataError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}
function memberOf(session: Session): Fleet['members'][number] {
  const own = session.items.filter((it) => !it.inherited && !it.restored)
  const last = own.findLast((it) => it.kind === 'answer')
  const first = own.find((it) => it.kind === 'agent' || it.category === 'user')
  return {
    id: session.meta.id,
    events: session.agents,
    steps: session.steps.map(({ n, start, end, delta }) => ({ n, start, end, delta })),
    last: last?.preview,
    lastId: last?.id,
    lastFp: last?.fingerprint,
    first: first?.preview,
  }
}
export class Store {
  private sources = new Map<string, Source>()
  private summaries = new Map<string, Summary>()
  private members = new Map<string, Fleet['members'][number]>()
  private failures = new Map<string, string>()
  private errors = 0
  private pending = new Map<string, Source>()
  private revision = 0
  private busy = false
  private scanning?: Promise<void>
  private loaded = new Map<string, { parsed: Parsed; size: number }>()
  private loading = new Map<string, Promise<Parsed>>()
  private lastScan = 0
  private demoSet?: Map<string, Parsed>

  constructor(
    private home: string,
    private demo = false,
  ) {
    if (demo) {
      const dataset = demoData()
      this.demoSet = new Map(dataset.map((p) => [p.session.meta.id, p]))
      this.summaries = new Map(dataset.map((p) => [p.session.meta.id, p.session.meta]))
      this.members = new Map(dataset.map((p) => [p.session.meta.id, memberOf(p.session)]))
      this.revision++
    }
  }
  async refresh(force = false) {
    if (this.demoSet) return
    if (this.scanning) return this.scanning
    if (!force && Date.now() - this.lastScan < 1800) return
    this.scanning = this.scan().finally(() => {
      this.scanning = undefined
    })
    return this.scanning
  }
  private async scan() {
    const { sources, errors } = await discover(this.home)
    let dirty = this.errors !== errors || this.sources.size !== sources.size
    this.errors = errors
    for (const [id, old] of this.sources) {
      if (sources.get(id)?.revision !== old.revision) {
        dirty = true
        this.loaded.delete(id)
        this.failures.delete(id)
        this.pending.delete(id)
        if (!sources.has(id)) {
          this.summaries.delete(id)
          this.members.delete(id)
        }
      }
    }
    this.sources = sources
    for (const src of [...sources.values()].sort((a, b) => b.mtime - a.mtime)) {
      if (this.summaries.get(src.id)?.revision !== src.revision && this.failures.get(src.id) !== src.revision)
        this.pending.set(src.id, src)
    }
    if (dirty) this.revision++
    this.lastScan = Date.now()
    if (!this.busy) void this.process()
  }
  private keep(src: Source, session: Session) {
    if (this.sources.get(src.id)?.revision !== src.revision) return false
    this.summaries.set(src.id, session.meta)
    this.members.set(src.id, memberOf(session))
    this.failures.delete(src.id)
    this.pending.delete(src.id)
    this.revision++
    return true
  }
  private async process() {
    this.busy = true
    try {
      while (this.pending.size) {
        const src = this.pending.values().next().value!
        try {
          const { session } = await readSession(src, this.sources, false)
          this.keep(src, session)
        } catch {
          if (this.sources.get(src.id)?.revision === src.revision) {
            this.pending.delete(src.id)
            this.failures.set(src.id, src.revision)
            this.revision++
          }
        }
        await new Promise<void>((done) => setImmediate(done))
      }
    } finally {
      this.busy = false
    }
  }
  async catalog(force = false): Promise<Catalog> {
    await this.refresh(force)
    const sessions = [...this.summaries.values()].sort((a, b) => b.updated - a.updated || a.id.localeCompare(b.id))
    return {
      revision: this.revision,
      sessions,
      total: this.demoSet?.size ?? this.sources.size,
      pending: this.pending.size,
      errors: this.errors + this.failures.size,
      demo: this.demo,
      current: this.demoSet ? 'example-0' : process.env.CODEX_THREAD_ID,
    }
  }
  async complete() {
    await this.refresh()
    while (this.busy) await new Promise((r) => setTimeout(r, 30))
    return this.catalog()
  }
  async read(id: string): Promise<Parsed> {
    if (this.demoSet) {
      const parsed = this.demoSet.get(id)
      if (!parsed) throw new DataError(404, 'missing')
      return parsed
    }
    await this.refresh()
    const cached = this.loaded.get(id)
    if (cached) {
      this.loaded.delete(id)
      this.loaded.set(id, cached)
      return cached.parsed
    }
    const src = this.sources.get(id)
    if (!src) throw new DataError(404, 'missing')
    const inflight = this.loading.get(src.revision)
    if (inflight) return inflight
    const task = readSession(src, this.sources)
      .then((parsed) => {
        if (this.keep(src, parsed.session)) {
          let size = 0
          for (const body of parsed.bodies.values())
            size += body.text.length * 2 + (body.attachments || []).reduce((n, a) => n + (a.data?.length || 0), 0)
          this.loaded.set(id, { parsed, size })
          let used = 0
          for (const [key, entry] of [...this.loaded].reverse()) {
            used += entry.size
            if (
              (used > 96 * 1024 * 1024 || (this.loaded.size > 6 && key === this.loaded.keys().next().value)) &&
              key !== id
            )
              this.loaded.delete(key)
          }
        }
        return parsed
      })
      .catch(() => {
        throw new DataError(422, 'unreadable')
      })
      .finally(() => this.loading.delete(src.revision))
    this.loading.set(src.revision, task)
    return task
  }
  async fleet(id: string): Promise<Fleet> {
    if (!this.members.has(id)) await this.read(id)
    const all = this.summaries
    const ids = new Set([id])
    for (const key of ids) {
      const parent = all.get(key)?.parent
      if (parent && all.has(parent)) ids.add(parent)
      for (const child of all.values()) if (child.parent === key) ids.add(child.id)
    }
    const members: Fleet['members'] = []
    for (const key of ids) {
      const member = this.members.get(key)
      if (member) members.push(member)
    }
    return { members }
  }
  async request(pathname: string, query: URLSearchParams) {
    if (pathname === '/api/catalog') {
      const catalog = await this.catalog(query.get('revision') === '-1')
      if (query.get('revision') === String(catalog.revision))
        return { revision: catalog.revision, pending: catalog.pending }
      return catalog
    }
    const match = /^\/api\/sessions\/([a-zA-Z0-9_-]{1,128})(?:\/(fleet|body|search))?$/.exec(pathname)
    if (!match) throw new DataError(404, 'missing')
    const [, id, part] = match
    if (part === 'fleet') return this.fleet(id)
    const { session, bodies } = await this.read(id)
    if (!part) return session
    if (part === 'search') {
      const q = query.get('q')?.trim().toLowerCase().slice(0, 500)
      if (!q) return []
      return session.items
        .filter(
          (it) =>
            it.name.toLowerCase().includes(q) ||
            it.source?.toLowerCase().includes(q) ||
            bodies.get(it.id)?.text.toLowerCase().includes(q),
        )
        .map((it) => it.id)
    }
    const n = Number(query.get('id'))
    const body = bodies.get(n)
    if (!body || !Number.isInteger(n)) throw new DataError(404, 'missing')
    if (query.get('fp') && session.items[n - 1]?.fingerprint !== query.get('fp'))
      throw new DataError(409, 'changed')
    return body
  }
}
