import { createHash } from 'node:crypto'
import type { Attachment, Body, Category, ItemKind, Usage } from './types'
import { emptyUsage } from './metrics'

// The rollout format is versioned by Codex, with optional and renamed fields.
// Normalize at the boundary and never pass an entire log object to the browser.
export type Raw = Record<string, any>
export const obj = (value: unknown): Raw =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : {}
export const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])
export const str = (v: unknown): string => (typeof v === 'string' ? v : '')
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0)
export function timestamp(v: unknown, fallback: number) {
  const t = typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(str(v))
  return Number.isFinite(t) && t > 0 && t < 8640000000000000 ? Math.round(t) : fallback
}
export function parseObject(v: unknown): Raw {
  if (typeof v !== 'string') return obj(v)
  try {
    return obj(JSON.parse(v))
  } catch {
    return {}
  }
}
export const preview = (s: string, n = 160) =>
  s
    .slice(0, n * 3)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, n)
const hidden =
  /^(?:encrypted_content|encryptedContent|raw_content|internal_chat_message_metadata_passthrough|creator_account_id|creator_user_id)$/
export const pretty = (v: unknown): string =>
  typeof v === 'string' ? v : (JSON.stringify(v, (k, x) => (hidden.test(k) ? undefined : x), 2) ?? '')
export function shortHash(data: string) {
  return createHash('sha256').update(data).digest('hex').slice(0, 20)
}
export function estimate(text: string): number {
  // Approximate density for mixed CJK prose, code and Latin text. Counts are
  // reconciled against measured input when the provider supplies it.
  if (!text) return 0
  let units = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    units += c < 128 ? 1 : c < 0x2e80 ? 2 : 4
  }
  return Math.ceil(units / 4) + 4
}
export function usageOf(value: unknown): Usage {
  const raw = obj(value),
    usage = emptyUsage()
  usage.input = num(raw.input_tokens ?? raw.inputTokens ?? raw.prompt_tokens)
  usage.output = num(raw.output_tokens ?? raw.outputTokens ?? raw.completion_tokens)
  usage.cached = Math.min(
    usage.input,
    num(raw.cached_input_tokens ?? raw.cachedInputTokens ?? raw.input_tokens_details?.cached_tokens),
  )
  usage.write = Math.min(
    usage.input - usage.cached,
    num(raw.cache_write_input_tokens ?? raw.cacheWriteInputTokens),
  )
  usage.reasoning = Math.min(
    usage.output,
    num(raw.reasoning_output_tokens ?? raw.reasoningOutputTokens ?? raw.output_tokens_details?.reasoning_tokens),
  )
  usage.total = num(raw.total_tokens ?? raw.totalTokens) || usage.input + usage.output
  return usage
}
function attachment(block: Raw, keep: boolean): Attachment {
  const url = str(block.image_url?.url ?? block.image_url ?? block.url ?? block.file_data)
  const image = /image/i.test(str(block.type))
  const match = /^data:(image\/(?:png|jpeg|jpg|gif|webp|avif));base64,/i.exec(url)
  const name = str(block.filename ?? block.name ?? block.path) || (image ? 'image' : 'file')
  const bytes = match ? Math.floor(((url.length - match[0].length) * 3) / 4) : num(block.size) || undefined
  const data =
    keep && match && bytes && bytes <= 16 * 1024 * 1024 && !/[^A-Za-z0-9+/=]/.test(url.slice(match[0].length))
      ? url
      : undefined
  return { type: image ? 'image' : 'file', name, bytes, data }
}
export function contentOf(value: unknown, keep: boolean): Body {
  if (typeof value === 'string') return { text: value }
  if (!Array.isArray(value)) return { text: pretty(value) }
  const text: string[] = [],
    attachments: Attachment[] = []
  for (const block of value) {
    if (typeof block === 'string') text.push(block)
    else if (/^(input_|output_)?(image|file)$|^local_image$/i.test(str(block?.type)))
      attachments.push(attachment(block, keep))
    else if (typeof block?.text === 'string') text.push(block.text)
    else if (block) text.push(pretty(block))
  }
  return { text: text.join('\n'), ...(attachments.length ? { attachments } : {}) }
}
export function toolName(p: Raw) {
  const ns = str(p.namespace)
  const name = str(p.name ?? p.tool)
  return ns && !name.startsWith(ns + '.') ? ns + '.' + name : name || 'tool'
}
export function skillName(text: string) {
  return (
    /(?:^|[\\/])([^\\/\s'"]{1,100})[\\/]SKILL\.md\b/i.exec(text)?.[1] ||
    /<name>([^<]{1,100})<\/name>/i.exec(text)?.[1]
  )
}
function classify(role: string, kind: string, text: string): [Category, string] {
  if (role === 'assistant') return ['assistant', 'assistant']
  if (role === 'system' || kind === 'model.base_instructions') return ['system', 'system']
  if (/host_skills|skills\.catalog/.test(kind) || /^\s*<skills_instructions>/.test(text))
    return ['skill', 'host_skills.instructions']
  if (/(?:^|_|\.)skills?\./.test(kind) || /^\s*<(?:skill|skills_instructions)>/.test(text))
    return ['skill', skillName(text) || kind || 'skill']
  if (kind === 'agents_md.instructions' || /^\s*(?:# AGENTS\.md instructions|<INSTRUCTIONS>)/i.test(text))
    return ['inject', 'AGENTS.md']
  if (kind === 'environments.environment_context' || /^\s*<environment_context>/.test(text))
    return ['inject', 'environment_context']
  if (kind === 'user.text' || kind === 'user.image') return ['user', 'user']
  if (
    role === 'developer' &&
    (!kind || kind === 'generic.developer_instructions' || kind === 'model.instructions')
  )
    return ['system', 'developer']
  if (
    role === 'user' &&
    (!kind || kind === 'unknown') &&
    !/^\s*<(?:turn_aborted|permissions instructions|subagent_notification|developer_instructions|app-context|context-compact|context_summary|local-command)/.test(
      text,
    )
  )
    return ['user', 'user']
  return ['inject', kind || role || 'context']
}
export interface Piece extends Body {
  category: Category
  kind: ItemKind
  name: string
  source?: string
  phase?: string
  tokens?: number
}
export function messages(p: Raw, keep: boolean): Piece[] {
  const role = str(p.role)
  const kinds = list(p.internal_chat_message_metadata_passthrough?.content_item_kinds)
  const blocks = Array.isArray(p.content) ? p.content : [p.content]
  const groups: Piece[] = []
  for (let i = 0; i < blocks.length; i++) {
    const raw = blocks[i]
    const body = contentOf([raw], keep)
    const source = str(kinds[i])
    const [category, name] = classify(role, source, body.text)
    const prev = groups.at(-1)
    if (prev && prev.category === category && prev.name === name) {
      if (body.text) prev.text += (prev.text ? '\n' : '') + body.text
      if (body.attachments) (prev.attachments ??= []).push(...body.attachments)
    } else if (body.text || body.attachments)
      groups.push({
        ...body,
        category,
        kind: category === 'assistant' ? 'answer' : 'message',
        name,
        source: source || role,
        phase: str(p.phase) || undefined,
      })
  }
  return groups
}
export function schemas(raw: unknown, ns = ''): Piece[] {
  return list(raw).flatMap((value) => {
    const t = obj(value)
    const name = str(t.name ?? t.function?.name) || str(t.type) || 'tool'
    if (Array.isArray(t.tools)) return schemas(t.tools, name)
    const source = ns || str(t.namespace) || /^mcp__([^_]+)/.exec(name)?.[1] || 'Codex'
    return [
      { name: ns ? ns + '.' + name : name, source, category: 'tools', kind: 'schema', text: pretty(t) } as Piece,
    ]
  })
}
export function modelOf(m: unknown) {
  return str(m) || str(obj(m).slug) || str(obj(m).model)
}
