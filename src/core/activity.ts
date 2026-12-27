import path from 'node:path'
import { programsOfCommand } from '../upstream/programs'
import { list, num, obj, parseObject, pretty, str, type Raw } from './content'
import type { Command, FileOp, State, Operation } from './types'
import { unique } from './metrics'

type Location = { time: number; turn: number; step: number; item?: number }
type SaveBody = (text: string) => number
const winPath = /^(?:[a-z]:[\\/]|\\\\)/i
export function resolveFile(cwd: string, name: string) {
  if (!name || name[0] === '~' || name[0] === '$') return name
  const lib = winPath.test(cwd) || winPath.test(name) ? path.win32 : path.posix
  return lib.isAbsolute(name) ? lib.normalize(name) : lib.join(cwd, name)
}
export function commandLine(command: unknown) {
  if (!Array.isArray(command)) return str(command)
  const args = command.filter((x) => typeof x === 'string')
  const i = args.findIndex((x) => /^-(?:[il]*c|command)$/i.test(x))
  return i !== -1 ? args.slice(i + 1).join(' ') : args.join(' ')
}
export function durationMs(v: unknown) {
  if (typeof v === 'number') return num(v)
  if (v && typeof v === 'object') return num(obj(v).secs) * 1000 + num(obj(v).nanos) / 1e6
}
export function statusOf(item: Raw, output = ''): Pick<Command, 'status' | 'exit' | 'duration'> {
  const status = str(item.status).toLowerCase()
  const match = /(?:process exited with code|exit code:|exit_code[":\s]+)\s*(-?\d+)/i.exec(output.slice(0, 800))
  const exit = typeof item.exit_code === 'number' ? item.exit_code : match ? Number(match[1]) : undefined
  const elapsed = /Wall (?:time|clock):\s*([\d.]+)\s*seconds/i.exec(output.slice(0, 800))
  const duration =
    durationMs(item.duration ?? item.duration_ms) ?? (elapsed ? Math.round(Number(elapsed[1]) * 1000) : undefined)
  let state: State = 'unknown'
  if (status.includes('cancel') || status.includes('abort') || /aborted by user/i.test(output.slice(0, 200)))
    state = 'aborted'
  else if (
    /failed|declined|error|denied/.test(status) ||
    item.success === false ||
    (exit != null && exit !== 0) ||
    item.result?.isError ||
    item.error ||
    /^(\s*error:|failed to execute|execution error:)/i.test(output)
  )
    state = 'failed'
  else if (
    /in_progress|running|inprogress/.test(status) ||
    /Process running with session ID/i.test(output.slice(0, 500))
  )
    state = 'running'
  else if (/complete|success|done/.test(status) || exit === 0) state = 'done'
  return { status: state, exit, duration }
}
export function makeCommand(
  loc: Location,
  data: Raw,
  output: string,
  save: SaveBody,
  defaultCwd: string,
  source = 'shell',
): Command {
  const cmd = commandLine(data.command ?? data.cmd ?? data.code)
  const text = cmd.slice(0, 2048)
  const ps = /powershell|pwsh/i.test(str(data.command?.[0]) + ' ' + source)
  const programs = unique(
    programsOfCommand(cmd.slice(0, 32768), ps ? 'pwsh' : 'bash').filter((x) => x.length <= 110),
  )
  const body = save(output)
  const fullCommand = cmd.length > text.length ? save(cmd) : undefined
  return {
    ...loc,
    source,
    text,
    fullCommand,
    cwd: str(data.cwd ?? data.workdir) || defaultCwd,
    programs,
    ...statusOf(data, output),
    body,
  }
}

export function patchOps(loc: Location, text: string, cwd: string, save: SaveBody, error = false): FileOp[] {
  const result: FileOp[] = []
  for (const block of text.split(/(?=^\*\*\* (?:Add|Update|Delete) File: )/m)) {
    const match = /^\*\*\* (Add|Update|Delete) File: (.+)/.exec(block)
    if (!match) continue
    const name = /^\*\*\* Move to: (.+)$/m.exec(block)?.[1] || match[2]
    result.push({
      ...loc,
      path: resolveFile(cwd, name.trim()),
      kind: 'write',
      tool: 'apply_patch',
      added: countLines(block, '+'),
      removed: match[1] === 'Delete' ? undefined : countLines(block, '-'),
      error,
      body: save(block),
    })
  }
  return result
}
const countLines = (s: string, prefix: string) =>
  s.split('\n').reduce((n, t) => n + (t.startsWith(prefix) && !t.startsWith(prefix.repeat(3) + ' ') ? 1 : 0), 0)
const lineCount = (s: string) => (s ? s.split('\n').length - Number(s.endsWith('\n')) : 0)
export function changesOf(loc: Location, raw: unknown, cwd: string, save: SaveBody, error = false): FileOp[] {
  return Object.entries(obj(raw)).map(([file, value]) => {
    const change = obj(value)
    const delta = str(change.unified_diff ?? change.diff),
      body = str(change.content ?? change.contents)
    return {
      ...loc,
      kind: 'write',
      tool: 'apply_patch',
      error,
      path: resolveFile(cwd, str(change.move_path) || file),
      added: delta ? countLines(delta, '+') : change.type === 'add' ? lineCount(body) : undefined,
      removed: delta ? countLines(delta, '-') : change.type === 'delete' && body ? lineCount(body) : undefined,
      body: save(delta || body || pretty(change)),
    }
  })
}
// Conservative shell tokenization. Only inspect literals, never expand or execute
// anything from a log. Structured parsed_cmd takes priority over inferred paths.
function wordsOf(cmd: string) {
  return (cmd.match(/"[^"]*"|'[^']*'|[^\s]+/g) ?? []).map((w) => w.replace(/^(['"])(.*)\1$/, '$2'))
}
function literal(s: string) {
  return s && s.length <= 768 && !/^(-|\/dev\/|https?:|[(){}])/.test(s) && !/[\x00-\x1f$`*?|<>&=]/.test(s)
}
export function commandFiles(command: Command, index: number, parsed: unknown, output: string): FileOp[] {
  const { cwd, time, turn, step, item, status } = command
  const found = new Map<string, FileOp>()
  function put(name: string, kind: Operation, tool: string, inferred = false, hits?: number, base = cwd) {
    if (!name || name.length > 4096 || name.includes('\0') || (inferred && !literal(name))) return
    const file = resolveFile(base, name)
    const key = kind + ' ' + file
    const old = found.get(key)
    if (old) {
      if (hits) old.hits = (old.hits || 0) + hits
      return
    }
    found.set(key, {
      time,
      turn,
      step,
      item,
      command: index,
      kind,
      tool,
      path: file,
      inferred,
      hits,
      error: status === 'failed' || status === 'aborted',
    })
  }
  for (const p of list(parsed)) {
    if (!p) continue
    const file = str(p.path ?? p.name)
    if (p.type === 'read') put(file, 'read', 'read')
    else if (p.type === 'search' || p.type === 'list_files') put(file || '.', 'search', p.type)
  }
  let base = cwd,
    search = false
  // Avoid interpreting command examples inside here-documents or scripts.
  for (const segment of command.text
    .split(/<</, 1)[0]
    .split(/\s*(?:&&|\|\||[|;\n])\s*/)
    .slice(0, 70)) {
    const [raw, ...args] = wordsOf(segment.trim())
    if (!raw) continue
    const program = path.basename(raw).toLowerCase()
    const operands = args.filter((w, i) => literal(w) && !/^\d+$/.test(w) && !/^\d*>>?$/.test(args[i - 1] || ''))
    if (program === 'cd' && operands[0]) {
      base = resolveFile(base, operands[0])
      continue
    }
    if (/^(cat|less|more|bat|head|tail|wc|nl|sed|awk|get-content|type)$/.test(program)) {
      if (program === 'sed' || program === 'awk') operands.shift()
      for (const file of operands) put(file, 'read', program, true, undefined, base)
    } else if (/^(rg|grep|egrep|ag|find|ls|fd|select-string)$/.test(program)) {
      search = true
      const target = operands.length > 1 || /^(ls|find)$/.test(program) ? operands.at(-1) : undefined
      if (target || found.size === 0) put(target || '.', 'search', program, true, undefined, base)
    } else if (/^(touch|tee|cp|mv|set-content|out-file)$/.test(program) && operands.length) {
      put(operands.at(-1)!, 'write', program, true, undefined, base)
    }
    if (/^(echo|printf|cat|tee|sed|python3?|node)$/.test(program)) {
      const target = /(?:^|\s)>>?\s*(['"]?)([^'"\s]+)\1(?:\s|$)/.exec(segment)
      if (target) put(target[2], 'write', program, true, undefined, base)
    }
  }
  if (search && /(?:^|\s)(?:rg|grep)\s/.test(command.text)) {
    for (const ln of output.slice(0, 150000).split('\n').slice(0, 2000)) {
      const file = /^([^:\n]{1,350}\.[a-z0-9_-]{1,20}):\d+:/i.exec(ln)?.[1]
      if (file && found.size < 300) put(file, 'search', 'search', true, 1, base)
    }
  }
  return [...found.values()]
}
export function simpleToolFiles(
  loc: Location,
  name: string,
  input: string,
  cwd: string,
  save: SaveBody,
  error = false,
): FileOp[] {
  const args = parseObject(input)
  if (/(?:^|\.)apply_patch$/.test(name))
    return patchOps(loc, str(args.patch ?? args.input) || input, cwd, save, error)
  const file = str(args.path ?? args.file_path ?? args.filePath ?? args.filename)
  if (!file) return []
  let kind: Operation
  if (/(?:view_image|read_image)$/.test(name)) kind = 'image'
  else if (/(?:read_file|read|open_file|view_file)$/.test(name)) kind = 'read'
  else if (/(?:write_file|edit_file|write|edit)$/.test(name)) kind = 'write'
  else if (/(?:glob|grep|search)$/.test(name)) kind = 'search'
  else return []
  return [
    {
      ...loc,
      kind,
      tool: name,
      path: resolveFile(cwd, file),
      error,
      ...(kind === 'write'
        ? { added: lineCount(str(args.content ?? args.new_string)), removed: lineCount(str(args.old_string)) }
        : {}),
    },
  ]
}
