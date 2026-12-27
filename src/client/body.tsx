import { useMemo, useState } from 'react'
import MarkdownIt from 'markdown-it'
import { ArrowUpRight, File, FileText, Image as ImageIcon, LockKeyhole, Maximize2 } from 'lucide-react'
import { textDiff } from '../upstream/promptDiff'
import type { Attachment, Body, Item, Session } from '../core/types'
import { clock, fmt, full, label, sessionPath, t, useApp, useData } from './state'
import { Copy, Dialog, Dot, Empty, Failure, IconButton, Loading, Segment } from './ui'

// External images and links in historical tool output never initiate requests.
// markdown-it escapes raw HTML; only its own, network-free markup is rendered.
const md = new MarkdownIt({ html: false, linkify: false, typographer: false, breaks: true })
md.renderer.rules.image = (tokens, index) => md.utils.escapeHtml(tokens[index].content || '[image]')
md.renderer.rules.link_open = () => '<span class="md-link">'
md.renderer.rules.link_close = () => '</span>'
export function Rich({ text }: { text: string }) {
  const html = useMemo(() => md.render(text), [text])
  return <div className="markdown" dangerouslySetInnerHTML={{ __html: html }} />
}
function AttachmentView({ file }: { file: Attachment }) {
  const [zoom, setZoom] = useState(false)
  const [size, setSize] = useState('')
  return (
    <div className="attachment">
      {file.data ? (
        <button onClick={() => setZoom(true)} title={t('放大图片', 'Enlarge')}>
          <img
            src={file.data}
            alt={file.name}
            loading="lazy"
            onLoad={(e) => setSize(e.currentTarget.naturalWidth + ' × ' + e.currentTarget.naturalHeight)}
          />
        </button>
      ) : file.type === 'image' ? (
        <ImageIcon size={24} />
      ) : (
        <File size={24} />
      )}
      <div>
        <b>{file.name}</b>
        <small>
          {[
            size,
            file.bytes ? fmt(file.bytes) + 'B' : '',
            file.data ? '' : t('日志未内嵌可预览内容', 'No inline preview'),
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </div>
      {zoom && (
        <Dialog title={file.name} className="lightbox" onClose={() => setZoom(false)}>
          <img src={file.data} alt={file.name} />
        </Dialog>
      )}
    </div>
  )
}
export function TextView({
  data,
  previous,
  kind = 'message',
  initialRaw,
  expand,
}: {
  data: Body
  previous?: Body
  kind?: string
  initialRaw?: boolean
  expand?: () => void
}) {
  const { settings } = useApp()
  const hasDiff = previous && previous.text !== data.text
  const [view, setView] = useState<'raw' | 'md' | 'diff'>(
    hasDiff ? 'diff' : settings.markdown && !initialRaw ? 'md' : 'raw',
  )
  const [fullText, setFullText] = useState(false)
  const long = !fullText && data.text.length > 60000
  const text = long ? data.text.slice(0, 60000) : data.text
  const rendered = view === 'diff' && !hasDiff ? 'raw' : view
  const diff = useMemo(
    () =>
      rendered === 'diff' && previous ? textDiff(previous.text.slice(0, long ? 60000 : undefined), text) : [],
    [rendered, previous, text, long],
  )
  const output =
    rendered === 'diff'
      ? diff.map((line) => (line.type === 'del' ? '-' : line.type === 'ins' ? '+' : ' ') + line.text).join('\n')
      : data.text
  return (
    <div className="body-view">
      {!!data.text && (
        <>
          <div className="body-actions">
            <span>
              {full(data.text.split('\n').length)} {t('行', 'lines')}
            </span>
            <Segment
              value={rendered}
              onChange={(v) => setView(v)}
              options={
                hasDiff
                  ? [
                      ['raw', t('原文', 'Raw')],
                      ['md', 'Markdown'],
                      ['diff', t('差异', 'Diff')],
                    ]
                  : [
                      ['raw', t('原文', 'Raw')],
                      ['md', 'Markdown'],
                    ]
              }
            />
            <Copy text={output} />
            {expand && (
              <IconButton
                icon={Maximize2}
                size={13}
                title={t('在大窗口打开', 'Open in dialog')}
                onClick={expand}
              />
            )}
          </div>
          {rendered === 'md' ? (
            <Rich text={text} />
          ) : rendered === 'diff' ? (
            <pre className="diff">
              {diff.map((line, i) => (
                <span key={i} className={line.type}>
                  {line.type === 'del' ? '− ' : line.type === 'ins' ? '+ ' : '  '}
                  {line.text}
                  {'\n'}
                </span>
              ))}
            </pre>
          ) : (
            <pre>{text}</pre>
          )}
          {long && (
            <button className="text-btn" onClick={() => setFullText(true)}>
              {t('展开全文', 'Show full text')} · {full(data.text.length)}
            </button>
          )}
        </>
      )}
      {!data.text &&
        !data.attachments?.length &&
        (kind === 'reasoning' || kind === 'summary' ? (
          <div className="opaque">
            <LockKeyhole size={14} />
            {t('Codex 未写入可读摘要。', 'Codex did not store a readable summary.')}
          </div>
        ) : (
          <Empty>{t('没有文本内容', 'No text content')}</Empty>
        ))}
      {data.attachments?.map((file, i) => (
        <AttachmentView key={i} file={file} />
      ))}
    </div>
  )
}
export function BodyView({
  session,
  id,
  item,
  previous,
  expand,
}: {
  session: Session
  id: number
  item?: Item
  previous?: Item
  expand?: () => void
}) {
  const path = sessionPath(session.meta.id) + '/body?id='
  const { data, error, retry } = useData<Body>(path + id + (item ? '&fp=' + item.fingerprint : ''))
  const old = useData<Body>(previous ? path + previous.id + '&fp=' + previous.fingerprint : undefined)
  if (error) return <Failure error={error} retry={retry} />
  if (!data || (previous && !old.data && !old.error)) return <Loading />
  return (
    <TextView
      data={data}
      previous={old.data}
      kind={item?.kind}
      initialRaw={!item || item.kind === 'call' || item.kind === 'schema'}
      expand={expand}
    />
  )
}
export function ItemDetail({
  session,
  it,
  previous,
  expand,
  showPair = true,
}: {
  session: Session
  it: Item
  previous?: Item
  expand?: (it: Item) => void
  showPair?: boolean
}) {
  const pair = showPair && it.pair ? session.items[it.pair - 1] : null
  const list = pair ? (it.kind === 'call' ? [it, pair] : [pair, it]) : [it]
  return (
    <div className="item-detail">
      {list.map((item) => (
        <div key={item.id} className="detail-block">
          <div className="body-meta">
            <Dot name={item.category} />
            <b>
              {item.name === 'assistant' || item.name === 'user' || item.name === item.kind
                ? label(item.name)
                : item.name}
            </b>
            <span>{label(item.kind)}</span>
            {item.error && <strong className="negative">{t('异常', 'Error')}</strong>}
            {item.source && item.source !== item.name && <code>{item.source}</code>}
            <span>{clock(item.time)}</span>
            <span>
              #{item.step} · L{item.line}
            </span>
            <span>
              {item.metered ? t('实报输出 ', 'Reported output ') : '≈'}
              {full(item.tokens)} tokens
            </span>
          </div>
          <BodyView
            session={session}
            id={item.id}
            item={item}
            previous={item === it ? previous : undefined}
            expand={expand ? () => expand(item) : undefined}
          />
        </div>
      ))}
    </div>
  )
}
export function Inspector({
  session,
  item,
  close,
  jump,
}: {
  session: Session
  item: Item
  close: () => void
  jump?: (item: Item) => void
}) {
  return (
    <Dialog
      title={
        <>
          <FileText size={17} />
          {label(item.category)} · #{item.id}
        </>
      }
      className="inspector"
      onClose={close}
    >
      {jump && (
        <button
          className="text-btn"
          onClick={() => {
            close()
            jump(item)
          }}
        >
          {t('在上下文浏览器中定位', 'Locate in browser')} <ArrowUpRight size={14} />
        </button>
      )}
      <ItemDetail session={session} it={item} />
    </Dialog>
  )
}
