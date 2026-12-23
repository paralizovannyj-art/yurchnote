import { createContext, isValidElement, useContext, useMemo, useState, type MouseEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { mentionRe } from '../lib/mentions'
import ReactMarkdown from 'react-markdown'
import { Check, Loader2, Plus } from 'lucide-react'
import { usePick } from '../store'
import { prio, useOpenTask } from './ui'
import { findTask, parseTaskRef } from '../lib/taskRef'
import { createTask } from '../lib/tasks'
import { REVEAL, notePath } from '../lib/notesNav'
import { uid } from '../lib/positions'
import { mediaKindFromSrc } from '../lib/media'
import { escapeInlineText, nextFence } from '../lib/markdownText'
import { markTextColors, rehypeTextColor } from '../lib/textColors'
import { scrollToHeading, type DocHeading } from '../lib/headings'
import { TocList } from './TocList'
import { openLightbox } from './ImageLightbox'
import { GlassAudioPlayer, GlassVideoPlayer } from './MediaPlayers'
import {
  isMarkdownTableDivider,
  isMarkdownTableRow,
  LEGACY_TOGGLE_END_RE,
  legacyToggleTitle,
  markdownToDoc,
  parseCalloutVariant,
  splitTableCells,
  type CalloutVariant,
} from './editor/markdownCodec'

const SAFE_DATA_MEDIA_RE = /^data:(?:image\/(?:png|jpe?g|gif|webp|avif)|video\/(?:mp4|webm)|audio\/(?:mpeg|mp3|wav|x-wav|wave|vnd\.wave|ogg)|application\/ogg);base64,[a-zA-Z0-9+/=]+$/

const CALLOUT_EMOJI: Record<CalloutVariant, string> = {
  idea: '💡',
  warn: '⚠️',
  game: '🎮',
  info: '🔧',
}

function safeUrlTransform(url: string): string {
  const trimmed = url.trim()
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('tel:') ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('/') ||
    SAFE_DATA_MEDIA_RE.test(trimmed)
  ) {
    return trimmed
  }
  return ''
}

const TASK_LINE_RE = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\](\s+.*)$/

export function toggleMarkdownCheckbox(md: string, lineIndex: number): string {
  const lines = md.split('\n')
  const line = lines[lineIndex]
  if (line === undefined) return md
  lines[lineIndex] = line.replace(TASK_LINE_RE, (_m, prefix, mark, rest) => {
    const next = mark === ' ' ? 'x' : ' '
    return `${prefix}[${next}]${rest}`
  })
  return lines.join('\n')
}

function replaceWikiOutsideCode(line: string, mentions: RegExp | null): string {
  const parts = line.split(/(`+[^`]*`+)/g)
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part
      return part.replace(/\[\[([^\]\n]+)\]\]/g, (_m, raw: string) => {
        const trimmed = raw.trim()
        if (!trimmed) return _m
        if (/^note:/i.test(trimmed)) {
          const rest = trimmed.slice(5).trim()
          const pipeIdx = rest.indexOf('|')
          const display = (pipeIdx >= 0 ? rest.slice(pipeIdx + 1).trim() : rest) || 'Заметка'
          const safeLabel = display.replace(/[\\[\]]/g, '\\$&')
          return `[${safeLabel}](#noteref:${encodeURIComponent(rest)})`
        }
        const safeLabel = (parseTaskRef(trimmed).title || 'Задача').replace(/[\\[\]]/g, '\\$&')
        return `[${safeLabel}](#taskref:${encodeURIComponent(trimmed)})`
      }).split(/(!?\[[^\]\n]*\]\([^\s)]*\))/g).map((x, j) => (j % 2 === 1 || !mentions ? x : x.replace(mentions, '[$&](#mention)'))).join('')
    })
    .join('')
}

function preprocessMarkdown(md: string, lineOffset: number, mentions: RegExp | null): string {
  const lines = md.split('\n')
  let fence: string | null = null
  return lines
    .map((line, idx) => {
      const wasInFence = fence !== null
      fence = nextFence(fence, line)
      if (wasInFence || fence) return line
      let out = line
      const cbMatch = out.match(TASK_LINE_RE)
      if (cbMatch) {
        const checked = cbMatch[2].toLowerCase() === 'x' ? '1' : '0'
        out = `${cbMatch[1]}[chk](#cb:${lineOffset + idx}:${checked})${cbMatch[3]}`
      }
      const toc = out.match(/^([\s>]*)\[\[toc\]\]\s*$/i)
      if (toc) return `${toc[1]}[toc](#toc)`
      return replaceWikiOutsideCode(markTextColors(out), mentions)
    })
    .join('\n')
}

type Segment =
  | { kind: 'md'; text: string; startLine: number }
  | { kind: 'table'; headers: string[]; rows: string[][] }

function splitMarkdownSegments(md: string): Segment[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const segments: Segment[] = []
  let buf: string[] = []
  let bufStart = 0
  let fence: string | null = null
  let toggleDepth = 0
  let i = 0

  const flushBuf = () => {
    if (buf.length > 0) {
      segments.push({ kind: 'md', text: buf.join('\n'), startLine: bufStart })
      buf = []
    }
  }

  while (i < lines.length) {
    const line = lines[i]
    const wasInFence = fence !== null
    fence = nextFence(fence, line)
    if (wasInFence || fence) {
      if (buf.length === 0) bufStart = i
      buf.push(line)
      i++
      continue
    }

    if (!fence) {
      // Старый спойлер: обёртка убирается, номера строк для галочек сохраняются
      const title = legacyToggleTitle(line)
      if (title !== null || (toggleDepth > 0 && LEGACY_TOGGLE_END_RE.test(line))) {
        flushBuf()
        toggleDepth += title !== null ? 1 : -1
        if (title) segments.push({ kind: 'md', text: `**${escapeInlineText(title)}**`, startLine: i })
        i++
        continue
      }

      // GFM Table
      if (i + 1 < lines.length && isMarkdownTableRow(line) && isMarkdownTableDivider(lines[i + 1])) {
        flushBuf()
        const headers = splitTableCells(line)
        const colCount = Math.max(1, headers.length)
        i += 2
        const rows: string[][] = []
        while (i < lines.length && isMarkdownTableRow(lines[i]) && !isMarkdownTableDivider(lines[i])) {
          const cells = splitTableCells(lines[i])
          rows.push(Array.from({ length: colCount }, (_, idx) => cells[idx] ?? ''))
          i++
        }
        segments.push({ kind: 'table', headers, rows })
        continue
      }
    }

    if (buf.length === 0) bufStart = i
    buf.push(line)
    i++
  }

  flushBuf()
  return segments
}

function hasCheckboxChild(children: ReactNode): boolean {
  const arr = Array.isArray(children) ? children : [children]
  for (const child of arr) {
    if (!isValidElement(child)) continue
    const props = child.props as { href?: string; children?: ReactNode }
    if (typeof props.href === 'string' && props.href.startsWith('#cb:')) return true
    if (props.children && hasCheckboxChild(props.children)) return true
  }
  return false
}

function extractCalloutFromBlockquote(children: ReactNode): { variant: CalloutVariant; rest: ReactNode } | null {
  const arr = (Array.isArray(children) ? children : [children]).filter((c) => !(typeof c === 'string' && !c.trim()))
  if (arr.length === 0) return null
  const first = arr[0]
  if (!isValidElement(first)) return null
  const firstProps = first.props as { children?: ReactNode }
  const firstKids = Array.isArray(firstProps.children) ? [...firstProps.children] : [firstProps.children]
  const headText = typeof firstKids[0] === 'string' ? firstKids[0] : ''
  const m = headText.match(/^\s*\[!(IDEA|WARN|WARNING|GAME|GAMEPLAY|INFO|NOTE|TECH)\]\s*(.*)$/is)
  if (!m) return null
  const variant = parseCalloutVariant(m[1])
  if (!variant) return null
  const remainder = m[2] ?? ''
  firstKids[0] = remainder
  const cleanedFirstKids = firstKids.filter((k) => k !== '' && k !== null && k !== undefined)
  const restNodes: ReactNode[] = []
  if (cleanedFirstKids.length > 0) {
    restNodes.push(<p key="co-first">{cleanedFirstKids}</p>)
  }
  restNodes.push(...arr.slice(1))
  return { variant, rest: restNodes }
}

function NoteRefChip({ raw }: { raw: string }) {
  const { notes, note_folders, add, me } = usePick('notes', 'note_folders', 'add', 'me')
  const navigate = useNavigate()

  const pipeIdx = raw.indexOf('|')
  const noteId = pipeIdx >= 0 ? raw.slice(0, pipeIdx).trim() : ''
  const title = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : raw.trim()

  const found =
    (noteId ? notes.find((n) => n.id === noteId) : undefined) ??
    (title ? notes.find((n) => n.title.trim().toLowerCase() === title.toLowerCase()) : undefined)

  if (found) {
    const folder = found.folder_id ? note_folders.find((f) => f.id === found.folder_id) : undefined
    return (
      <button
        type="button"
        className="note-ref"
        title={folder ? `${found.title} · Папка: ${folder.name}` : found.title}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          navigate(notePath(found.id), REVEAL)
        }}
      >
        <span className="note-ref-ic">{found.icon || '📄'}</span>
        <span>{found.title}</span>
      </button>
    )
  }

  const label = title || 'Заметка'
  return (
    <button
      type="button"
      className="note-ref missing"
      title={`Заметка «${label}» не найдена — нажмите, чтобы создать`}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const now = new Date().toISOString()
        const id = uid()
        const maxPos = notes.reduce((acc, n) => Math.max(acc, n.position ?? 0), 0)
        add('notes', {
          id,
          title: label,
          content: '',
          icon: '📄',
          folder_id: null,
          pinned: false,
          position: maxPos + 1,
          cover_url: null,
          cover_y: 50,
          updated_by: me?.id ?? null,
          updated_at: now,
          created_at: now,
        })
        navigate(notePath(id), REVEAL)
      }}
    >
      <Plus size={11} />
      <span>{label}</span>
    </button>
  )
}

function TaskRefChip({ raw }: { raw: string }) {
  const { tasks, columns, milestones } = usePick('tasks', 'columns', 'milestones')
  const { open } = useOpenTask()

  const ref = parseTaskRef(raw)
  // Без номера возможна и совсем старая запись: [[id или название|подпись]]
  const pipeIdx = ref.taskId ? -1 : raw.indexOf('|')
  const lookup = pipeIdx >= 0 ? raw.slice(0, pipeIdx).trim() : ref.title
  const display = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : ref.title

  const found = findTask(tasks, { taskId: ref.taskId || lookup, title: lookup })

  if (found) {
    const isDone = !!columns.find((c) => c.id === found.column_id)?.is_done
    const stage = milestones.find((m) => m.id === found.milestone_id)
    const p = prio(found.priority)
    return (
      <button
        type="button"
        className={'task-ref' + (isDone ? ' done' : '')}
        title={stage ? `${found.title} · Этап: ${stage.title}` : found.title}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(found.id) }}
      >
        {isDone
          ? <span className="task-ref-check"><Check size={10} /></span>
          : <span className="dot" style={{ background: p.color }} />}
        <span>{(pipeIdx >= 0 && display) || found.title}</span>
      </button>
    )
  }

  return (
    <button
      type="button"
      className="task-ref missing"
      title={`Задача «${display}» ещё не создана — нажмите, чтобы создать и открыть`}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        const t = createTask(display)
        if (t) open(t.id, true)
      }}
    >
      <Plus size={11} />
      <span>{display}</span>
    </button>
  )
}

// Весь текст целиком: оглавление видит заголовки всего документа, а не только своего фрагмента
const RootMarkdown = createContext<string | null>(null)

type DocJson = ReturnType<typeof markdownToDoc>

/** own — текст без ссылок на заметки и задачи: на странице у них своё название и значок */
type TocHeading = DocHeading & { own: string }

function collectHeadings(node: DocJson, out: TocHeading[] = []): TocHeading[] {
  if (node.type === 'heading') {
    const text = plainText(node).trim()
    if (text) out.push({ id: `h-${out.length}`, level: Number(node.attrs?.level ?? 1), text, pos: out.length, own: squash(plainText(node, false)) })
  } else {
    node.content?.forEach((c) => collectHeadings(c, out))
  }
  return out
}

function plainText(node: DocJson, refs = true): string {
  if (node.type === 'noteRef' || node.type === 'taskRef') {
    return refs ? String(node.attrs?.title || (node.type === 'noteRef' ? 'Заметка' : '')) : ''
  }
  if (node.type === 'hardBreak') return ' '
  return node.text ?? (node.content ?? []).map((c) => plainText(c, refs)).join('')
}

const squash = (text: string) => text.replace(/\s+/g, '')

function ownText(el: HTMLElement): string {
  const copy = el.cloneNode(true) as HTMLElement
  copy.querySelectorAll('.note-ref, .task-ref').forEach((x) => x.remove())
  return squash(copy.textContent ?? '')
}

function TocView() {
  const md = useContext(RootMarkdown) ?? ''
  const headings = useMemo(() => collectHeadings(markdownToDoc(md)), [md])
  const [root, setRoot] = useState<HTMLElement | null>(null)
  const pick = (index: number) => {
    // Не все заголовки могут быть отрисованы, поэтому сверяем по тексту, а не по общему номеру
    const { level, own } = headings[index]
    const nth = headings.slice(0, index).filter((h) => h.level === level && h.own === own).length
    const same = Array.from(root?.closest('.md')?.querySelectorAll<HTMLElement>(`h${level}`) ?? [])
      .filter((h) => ownText(h) === own)
    const el = same[nth] ?? same[same.length - 1]
    if (el) scrollToHeading(el)
  }
  return (
    <span ref={setRoot} className="doc-toc readonly" role="navigation" aria-label="Оглавление" onClick={(e: MouseEvent) => e.stopPropagation()}>
      <TocList headings={headings} onPick={pick} />
    </span>
  )
}

function MarkdownSegment({
  text,
  startLine,
  onToggleCheckbox,
  mentions,
}: {
  text: string
  startLine: number
  onToggleCheckbox?: (lineIndex: number) => void
  mentions: RegExp | null
}) {
  const processed = preprocessMarkdown(text, startLine, mentions)
  return (
    <ReactMarkdown
      urlTransform={safeUrlTransform}
      rehypePlugins={[rehypeTextColor]}
      components={{
        blockquote: ({ node: _node, children: bqChildren, ...props }) => {
          const callout = extractCalloutFromBlockquote(bqChildren)
          if (callout) {
            return (
              <div className={`doc-callout readonly tone-${callout.variant}`}>
                <span className="doc-callout-icon" aria-hidden>{CALLOUT_EMOJI[callout.variant]}</span>
                <div className="doc-callout-body">{callout.rest}</div>
              </div>
            )
          }
          return <blockquote {...props}>{bqChildren}</blockquote>
        },
        li: ({ node: _node, children: liChildren, ...props }) => (
          <li {...props} className={hasCheckboxChild(liChildren) ? 'task-li' : undefined}>
            {liChildren}
          </li>
        ),
        img: ({ node: _node, src, alt }) => {
          if (!src) return null
          if (src.startsWith('#uploading-')) {
            return (
              <span className="img-uploading">
                <Loader2 size={14} className="spin" />
                Загрузка изображения…
              </span>
            )
          }
          const rawAlt = alt ?? ''
          const widthMatch = rawAlt.match(/^(.*?)\|w=(\d{2,4})$/)
          const cleanAlt = widthMatch ? widthMatch[1] : rawAlt
          const widthPx = widthMatch ? Number(widthMatch[2]) : null
          const kind = mediaKindFromSrc(src)
          if (kind === 'video') {
            return <GlassVideoPlayer src={src} title={cleanAlt} width={widthPx} />
          }
          if (kind === 'audio') {
            return <GlassAudioPlayer src={src} title={cleanAlt} />
          }
          return (
            <img
              className="md-img"
              src={src}
              alt={cleanAlt}
              style={widthPx ? { width: `${widthPx}px`, maxWidth: '100%' } : undefined}
              loading="lazy"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); openLightbox(src, cleanAlt) }}
            />
          )
        },
        a: ({ node: _node, href, children: aChildren, ...props }) => {
          if (href === '#toc') return <TocView />
          if (href && href.startsWith('#cb:')) {
            const [, lineStr, checkedStr] = href.split(':')
            const lineIndex = Number(lineStr)
            const checked = checkedStr === '1'
            return (
              <input
                type="checkbox"
                className="md-cb"
                checked={checked}
                disabled={!onToggleCheckbox}
                onChange={() => onToggleCheckbox?.(lineIndex)}
              />
            )
          }
          if (href === '#mention') return <span className="mention">{aChildren}</span>
          if (href && href.startsWith('#noteref:')) {
            const raw = decodeURIComponent(href.slice('#noteref:'.length))
            return <NoteRefChip raw={raw} />
          }
          if (href && href.startsWith('#taskref:')) {
            const raw = decodeURIComponent(href.slice('#taskref:'.length))
            return <TaskRefChip raw={raw} />
          }
          return <a {...props} href={href} target="_blank" rel="noopener noreferrer">{aChildren}</a>
        },
      }}
    >
      {processed}
    </ReactMarkdown>
  )
}

export function MarkdownView({
  children,
  onToggleCheckbox,
  mentions,
}: {
  children: string
  onToggleCheckbox?: (lineIndex: number) => void
  /** Имена участников, которые подсвечиваются как @упоминания */
  mentions?: string[]
}) {
  const mentionPattern = mentions ? mentionRe(mentions) : null
  const segments = splitMarkdownSegments(children)
  return (
    <RootMarkdown.Provider value={children}>
      {segments.map((seg, idx) => {
        if (seg.kind === 'table') {
          return (
            <div key={idx} className="doc-table-card readonly">
              <div className="dt-scroll">
                <table className="dt-table">
                  <thead>
                    <tr>
                      {seg.headers.map((h, ci) => (
                        <th key={ci}><span className="dt-text head">{h || '—'}</span></th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {seg.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}><span className="dt-text">{cell}</span></td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        }
        return (
          <MarkdownSegment
            key={idx}
            text={seg.text}
            startLine={seg.startLine}
            onToggleCheckbox={onToggleCheckbox}
            mentions={mentionPattern}
          />
        )
      })}
    </RootMarkdown.Provider>
  )
}
