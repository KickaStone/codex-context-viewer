// Explicit, opt-in check of local logs. Only aggregate diagnostics go to stdout.
// Never include thread IDs, titles, directories, prompts, commands or text.
import { homedir } from 'node:os'
import path from 'node:path'
import { stat } from 'node:fs/promises'
import { discover, lines } from '../src/server/files'
import { readSession } from '../src/server/read'
import { partsOf, sum, visibleAt } from '../src/core/metrics'
import { usageOf } from '../src/core/content'
import { categories, type Parts } from '../src/core/types'

const home = process.env.CODEX_HOME || path.join(homedir(), '.codex')
const { sources, errors } = await discover(home)
const info = {
  physical: 0,
  zstd: 0,
  gzip: 0,
  threads: sources.size,
  loaded: 0,
  errors,
  changedDuringScan: 0,
  checkedUsage: 0,
  usageMismatch: 0,
  categoryMismatch: 0,
  checkedSnapshots: 0,
  snapshotMismatch: 0,
  turns: 0,
  steps: 0,
  largestSteps: 0,
  unmetered: 0,
  commands: 0,
  compactions: 0,
  subagents: 0,
}
const warnings: Record<string, number> = {}
function compare(a: Parts, b: Parts) {
  info.checkedSnapshots++
  if (categories.some((k) => a[k] !== b[k])) info.snapshotMismatch++
}
const sorted = Array.from(sources.values()).sort((a, b) => b.mtime - a.mtime)
for (const src of sorted.slice(0, Number(process.argv[2]) || undefined)) {
  try {
    for (let page: typeof src | undefined = src; page; page = page.previous) {
      info.physical++
      info.zstd += Number(page.format === 'zstd')
      info.gzip += Number(page.format === 'gzip')
    }
    const {
      session: { meta, commands, steps, items },
    } = await readSession(src, sources, false)
    info.loaded++
    info.commands += commands.length
    info.compactions += meta.compactions
    info.subagents += Number(!!meta.parent)
    info.turns += meta.turns
    info.steps += meta.steps
    info.largestSteps = Math.max(info.largestSteps, steps.length)
    info.unmetered += steps.filter((s) => s.source === 'estimate').length
    if (sum(meta.billed) !== meta.usage.total) info.categoryMismatch++
    for (const w of meta.warnings) warnings[w] = (warnings[w] || 0) + 1
    compare(meta.parts, partsOf(visibleAt(items, Infinity)))
    const stride = Math.max(1, Math.ceil((steps.length * items.length) / 15000000))
    for (let i = 0; i < steps.length; i += stride) {
      const step = steps[i]
      compare(step.parts, partsOf(visibleAt(items, step.boundary)))
    }

    // Cross-check against the independent request stream on the latest page.
    // For resumed threads use the page's final thread total as the control.
    let records = 0,
      total = 0,
      last = 0
    const seen = new Set<string>()
    for await (const { row } of lines(src.path)) {
      const p = row?.payload
      if (
        row?.type !== 'token_usage_record' ||
        !p ||
        (p.thread_id && p.thread_id !== src.id) ||
        (p.response_id && seen.has(p.response_id))
      )
        continue
      if (p.response_id) seen.add(p.response_id)
      total += usageOf(p.usage).total
      last = usageOf(p.thread_token_usage).total
      records++
    }
    if ((await stat(src.path)).mtimeMs !== src.mtime) {
      info.changedDuringScan++
      continue
    }
    if (records && (!src.previous || last)) {
      info.checkedUsage++
      if (meta.usage.total !== (src.previous ? last : total)) info.usageMismatch++
    }
  } catch {
    info.errors++
  }
}
console.log(JSON.stringify({ info, warnings }, null, 2))
if (info.errors || info.usageMismatch || info.categoryMismatch || info.snapshotMismatch) process.exitCode = 1
