import { constants, createReadStream } from 'node:fs'
import { lstat, opendir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { createGunzip, createZstdDecompress } from 'node:zlib'
import { createInterface } from 'node:readline'
import { pipeline } from 'node:stream/promises'
import { PassThrough } from 'node:stream'
import { obj, shortHash, str, type Raw } from '../core/content'

export interface Source {
  id: string
  path: string
  title: string
  mtime: number
  revision: string
  archived: boolean
  format: string
  previous?: Source
}
export const validId = (id: string) => /^[A-Za-z0-9_-]{1,128}$/.test(id)
const fileFormat = /\.jsonl(?:\.(zst|gz))?$/i
const uuid = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_[0-9a-f-]{36})?\.jsonl/i
const openFlags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0)

async function readTitles(home: string) {
  const out = new Map<string, string>()
  try {
    const file = path.join(home, 'session_index.jsonl')
    const stat = await lstat(file)
    if (!stat.isFile() || stat.size > 64 * 1024 * 1024) return out
    const raw = await readFile(file, { encoding: 'utf8', flag: openFlags })
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue
      try {
        const value = obj(JSON.parse(line))
        if (str(value.thread_name ?? value.title))
          out.set(
            str(value.id ?? value.thread_id),
            str(value.thread_name ?? value.title)
              .trim()
              .slice(0, 500),
          )
      } catch {
        /* skip partially written entries */
      }
    }
  } catch {
    /* optional index */
  }
  return out
}

export async function discover(home: string) {
  const titles = await readTitles(home)
  const sources = new Map<string, Source>()
  let errors = 0
  async function walk(dir: string, archived: boolean, level: number) {
    if (level > 8) return
    try {
      const stat = await lstat(dir)
      if (!stat.isDirectory()) return
      for await (const ent of await opendir(dir)) {
        const file = path.join(dir, ent.name)
        if (ent.isDirectory()) {
          await walk(file, archived, level + 1)
          continue
        }
        if (!ent.isFile() || !fileFormat.test(ent.name)) continue
        try {
          const st = await lstat(file)
          if (!st.isFile()) continue
          const id = uuid.exec(ent.name)?.[1] || (await headerId(file)) || 'log-' + shortHash(file)
          const title = titles.get(id) || ''
          const format = ent.name.endsWith('.zst') ? 'zstd' : ent.name.endsWith('.gz') ? 'gzip' : 'jsonl'
          const revision = shortHash([file, st.size, st.ino, st.mtimeMs, title].join('|'))
          const source: Source = { path: file, archived, format, id, title, revision, mtime: st.mtimeMs }
          const old = sources.get(id)
          if (!old) sources.set(id, source)
          else {
            // A resumed thread can have a new page named <thread>_<page>.
            // Its history_base points back to a prefix in the preceding file.
            const stamp = (s: Source) => path.basename(s.path).replace(fileFormat, '')
            if (stamp(old) === stamp(source)) {
              if (old.mtime < source.mtime || (old.mtime === source.mtime && format === 'jsonl'))
                sources.set(id, { ...source, previous: old.previous })
            } else if (stamp(old) < stamp(source)) {
              source.previous = old
              sources.set(id, source)
            } else {
              let cur = old
              while (cur.previous && stamp(cur.previous) > stamp(source)) cur = cur.previous
              source.previous = cur.previous
              cur.previous = source
            }
          }
        } catch {
          errors++
        }
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') errors++
    }
  }
  await Promise.all([
    walk(path.join(home, 'sessions'), false, 0),
    walk(path.join(home, 'archived_sessions'), true, 0),
  ])
  for (const head of sources.values()) {
    for (let page = head.previous; page; page = page.previous)
      head.revision = shortHash(head.revision + '|' + page.revision)
  }
  return { sources, errors }
}
async function headerId(file: string) {
  for await (const { row } of lines(file)) {
    const id = str(row?.payload?.id ?? row?.payload?.session_id)
    return validId(id) ? id : undefined
  }
}
export async function* lines(
  file: string,
  limit?: number,
): AsyncGenerator<{ row?: Raw; line: number; bytes: number }> {
  const input = createReadStream(file, { flags: openFlags as unknown as string, highWaterMark: 256 * 1024 })
  const output = new PassThrough()
  const codec = file.endsWith('.zst') ? createZstdDecompress() : file.endsWith('.gz') ? createGunzip() : undefined
  const streaming = codec ? pipeline(input, codec, output) : pipeline(input, output)
  const failure = streaming.catch((err) => err)
  const reader = createInterface({ input: output, crlfDelay: Infinity, terminal: false })
  let line = 0
  try {
    for await (const raw of reader) {
      if (limit !== undefined && line >= limit) return
      line++
      if (!raw.trim()) continue
      const bytes = Buffer.byteLength(raw) + 1
      let row: Raw | undefined
      try {
        const parsed = obj(JSON.parse(raw))
        if (typeof parsed.type === 'string') row = parsed
      } catch {
        /* tolerate a partial last line and resume on the next scan */
      }
      yield { row, line, bytes }
    }
    const err = await failure
    if (err) throw err
  } finally {
    reader.close()
    output.destroy()
    codec?.destroy()
    input.destroy()
  }
}
