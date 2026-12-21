import { isValidElement, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import { Check, Loader2, Plus } from 'lucide-react'
import { useStore } from '../store'
import { prio, useOpenTask } from './ui'
import { createTask } from '../lib/tasks'
import { mediaKindFromSrc } from '../lib/media'
import { openLightbox } from './ImageLightbox'
import { GlassAudioPlayer, GlassVideoPlayer } from './MediaPlayers'

const SAFE_DATA_MEDIA_RE = /^data:(?:image\/(?:png|jpe?g|gif|webp|avif)|video\/(?:mp4|webm)|audio\/(?:mpeg|mp3|wav|x-wav|wave|vnd\.wave|ogg)|application\/ogg);base64,[a-zA-Z0-9+/=]+$/

function safeUrlTransform(url: string): string {
  const trimmed = url.trim()
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('mailto:') ||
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

function replaceWikiOutsideCode(line: string): string {
  const parts = line.split(/(`+[^`]*`+)/g)
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part
      return part.replace(/\[\[([^\]\n]+)\]\]/g, (_m, raw: string) => {
        const trimmed = raw.trim()
        if (!trimmed) return _m
        const safeLabel = trimmed.replace(/[\\[\]]/g, '\\$&')
        return `[${safeLabel}](#taskref:${encodeURIComponent(trimmed)})`
      })
    })
    .join('')
}

function preprocessMarkdown(md: string): string {
  const lines = md.split('\n')
  let fence: string | null = null
  return lines
    .map((line, idx) => {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/)
      if (fenceMatch) {
        const marker = fenceMatch[1][0]
        if (!fence) fence = marker
        else if (fence === marker) fence = null
        return line
      }
      if (fence) return line
      let out = line
      const cbMatch = out.match(TASK_LINE_RE)
      if (cbMatch) {
        const checked = cbMatch[2].toLowerCase() === 'x' ? '1' : '0'
        out = `${cbMatch[1]}[chk](#cb:${idx}:${checked})${cbMatch[3]}`
      }
      return replaceWikiOutsideCode(out)
    })
    .join('\n')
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

function TaskRefChip({ raw }: { raw: string }) {
  const { tasks, columns, milestones } = useStore()
  const { open } = useOpenTask()

  const pipeIdx = raw.indexOf('|')
  const lookup = pipeIdx >= 0 ? raw.slice(0, pipeIdx).trim() : raw
  const display = pipeIdx >= 0 ? raw.slice(pipeIdx + 1).trim() : raw
  const lower = lookup.toLowerCase()

  const found =
    tasks.find((t) => t.id === lookup) ??
    tasks.find((t) => t.title.trim().toLowerCase() === lower)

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
        <span>{display || found.title}</span>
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

export function MarkdownView({
  children,
  onToggleCheckbox,
}: {
  children: string
  onToggleCheckbox?: (lineIndex: number) => void
}) {
  const processed = preprocessMarkdown(children)
  return (
    <ReactMarkdown
      urlTransform={safeUrlTransform}
      components={{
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
