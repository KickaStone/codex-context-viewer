import { Rollout } from '../core/rollout'
import { num, obj, str } from '../core/content'
import { lines, type Source } from './files'

// A fork may refer to a page that was current *before* another resume. The
// ordinal is local to that page. Match the uncompressed byte offset when the
// writer supplied one instead of appending later turns to the fork.
async function referencedPage(head: Source, ordinal: number, offset: number) {
  if (!head.previous) return head
  let candidate: Source | undefined = head
  while (candidate) {
    let bytes = 0
    for await (const entry of lines(candidate.path, ordinal)) {
      if (!offset && entry.line === 1) {
        const base = entry.row?.payload?.history_base
        if (base?.thread_id === candidate.id && ordinal <= num(base.end_ordinal_exclusive)) break
        return candidate
      }
      bytes += entry.bytes
      if (bytes > offset) break
      if (entry.line === ordinal && bytes === offset) return candidate
    }
    candidate = candidate.previous
  }
}

export async function readSession(src: Source, sources: Map<string, Source>, detail = true) {
  const parser = new Rollout(src, detail)
  const seen = new Set<string>()
  async function read(file: Source, depth = 0, until?: number) {
    if (seen.has(file.path) || depth > 8) {
      parser.warning('missingParent')
      return
    }
    seen.add(file.path)
    let inheritedUntil = 0,
      valid = 0
    for await (const { row, line } of lines(file.path, until)) {
      if (!row) {
        parser.warning('malformed')
        continue
      }
      valid++
      const payload = obj(row.payload)
      if (row.type === 'session_meta') {
        if (valid === 1) inheritedUntil = num(payload.subagent_history_start_ordinal)
        if (depth === 0 && valid === 1) parser.ingest(row, line)
        const base = obj(payload.history_base)
        const parentId = str(base.thread_id)
        if (parentId && num(base.end_ordinal_exclusive)) {
          const same = parentId === file.id
          const head = same ? file.previous : sources.get(parentId)
          const ordinal = num(base.end_ordinal_exclusive)
          try {
            const parent = head && (await referencedPage(head, ordinal, num(base.end_byte_offset)))
            if (!parent) parser.warning('missingParent')
            else {
              if (!same) parser.warning('inherited')
              await read(parent, depth + Number(!same), ordinal)
            }
          } catch {
            parser.warning('missingParent')
          }
        }
        continue
      }
      // Legacy migrated subagent logs sometimes report the length of the entire
      // file in this field. Use the first owned settings boundary in that case.
      if (inheritedUntil && valid === 2) {
        inheritedUntil = 0
        let start = 0
        for await (const r of lines(file.path, until)) {
          const p = obj(r.row?.payload)
          if (p.type === 'task_started') start = r.line
          if (p.type === 'thread_settings_applied' && p.thread_id === file.id) {
            inheritedUntil = r.line - 1
            break
          }
          if (r.row?.type === 'token_usage_record' && p.thread_id === file.id) {
            inheritedUntil = Math.max(0, start - 1)
            break
          }
        }
      }
      const inherited = depth > 0 || line <= inheritedUntil
      if (inherited) parser.warning('inherited')
      parser.ingest(row, line, inherited)
    }
    if (!valid) throw Error('Empty or unrecognized session')
  }
  await read(src)
  return parser.finish()
}
