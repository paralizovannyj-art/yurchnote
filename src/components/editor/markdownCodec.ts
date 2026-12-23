import type { JSONContent } from '@tiptap/react'
import { mediaKindFromSrc } from '../../lib/media'
import {
  escapeInlineText, escapeLineStarts, nextFence, protectEscapes, restoreEscapes, restoreRaw,
} from '../../lib/markdownText'
import { COLOR_NAMES_RE, isTextColor } from '../../lib/textColors'

export type CalloutVariant = 'idea' | 'warn' | 'game' | 'info'

const MEDIA_TOKEN_RE = /(?<!\\)!\[([^\]]*)\]\((https?:\/\/(?:\([^\s()]*\)|[^\s)])+|data:(?:(?:image|video|audio)\/[a-zA-Z0-9.+-]+|application\/ogg);base64,[a-zA-Z0-9+/=]+)\)/g

export function splitTableCells(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1)
  const cells: string[] = []
  let cur = ''
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|'
      i++
    } else if (ch === '|') {
      cells.push(cur.trim())
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur.trim())
  return cells
}

export function isMarkdownTableRow(line: string): boolean {
  const t = line.trim()
  if (!t || !t.includes('|')) return false
  if (!t.startsWith('|') && !t.endsWith('|')) return false
  return splitTableCells(t).length >= 1
}

export function isMarkdownTableDivider(line: string): boolean {
  const t = line.trim()
  if (!t || !t.includes('|')) return false
  const cells = splitTableCells(t)
  if (cells.length === 0) return false
  return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()))
}

function escapeTableCell(cell: string): string {
  return String(cell ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim()
}

export function parseCalloutVariant(raw: string): CalloutVariant | null {
  const tag = raw.trim().toUpperCase()
  if (tag === 'IDEA') return 'idea'
  if (tag === 'WARN' || tag === 'WARNING') return 'warn'
  if (tag === 'GAME' || tag === 'GAMEPLAY') return 'game'
  if (tag === 'INFO' || tag === 'NOTE' || tag === 'TECH') return 'info'
  return null
}

function calloutTag(variant: string): string {
  if (variant === 'warn') return 'WARN'
  if (variant === 'game') return 'GAME'
  if (variant === 'info') return 'INFO'
  return 'IDEA'
}

function parseImageAlt(rawAlt: string): { alt: string; width: number | null } {
  const m = rawAlt.match(/^(.*?)\|w=(\d{2,4})$/)
  if (!m) return { alt: rawAlt, width: null }
  return { alt: m[1], width: Number(m[2]) }
}

function makeMediaNode(rawAlt: string, src: string): JSONContent {
  const { alt, width } = parseImageAlt(rawAlt)
  const kind = mediaKindFromSrc(src)
  if (kind === 'video') {
    return {
      type: 'docVideo',
      attrs: { src, alt, width, uploading: false, uploadId: null },
    }
  }
  if (kind === 'audio') {
    return {
      type: 'docAudio',
      attrs: { src, alt, uploading: false, uploadId: null },
    }
  }
  return {
    type: 'docImage',
    attrs: { src, alt, width, uploading: false, uploadId: null },
  }
}

// В адресе допускаются парные скобки: https://…/Doom_(1993)
const BASE_TOKEN_RE = /(\[\[([^\]\n]+)\]\]|`([^`\n]+)`|\*\*\*([^*\n]+?)\*\*\*|\*\*([^\n]+?)\*\*|~~([^\n]+?)~~|\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*|(?<![\p{L}\p{N}_])_([^_\s](?:[^_\n]*?[^_\s])?)_(?![\p{L}\p{N}_])|\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:|tel:)(?:\([^\s()]*\)|[^\s)])+)\))/u
const INLINE_TOKEN_RE = new RegExp(`${BASE_TOKEN_RE.source}|\\{(${COLOR_NAMES_RE})\\|([^\\n]+?)\\}`, 'gu')

type MarkSpec = { type: string; attrs?: Record<string, unknown> }

function parseInlineSegment(text: string, activeMarks: MarkSpec[] = []): JSONContent[] {
  const out: JSONContent[] = []
  let i = 0

  const pushText = (t: string, extra?: MarkSpec[]) => {
    if (!t) return
    const marks = extra ? [...activeMarks, ...extra] : activeMarks
    const plain = extra?.some((m) => m.type === 'code') ? restoreRaw(t) : restoreEscapes(t)
    if (marks.length > 0) out.push({ type: 'text', text: plain, marks })
    else out.push({ type: 'text', text: plain })
  }

  const tokenRe = new RegExp(INLINE_TOKEN_RE)
  let match: RegExpExecArray | null
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > i) pushText(text.slice(i, match.index))
    if (match[2] !== undefined) {
      const raw = restoreRaw(match[2]).trim()
      if (/^note:/i.test(raw)) {
        const rest = raw.slice(5).trim()
        const pipeIdx = rest.indexOf('|')
        const noteId = pipeIdx >= 0 ? rest.slice(0, pipeIdx).trim() : ''
        const title = pipeIdx >= 0 ? rest.slice(pipeIdx + 1).trim() : rest
        out.push({ type: 'noteRef', attrs: { noteId, title } })
      } else {
        out.push({ type: 'taskRef', attrs: { title: raw } })
      }
    } else if (match[3] !== undefined) {
      pushText(match[3], [{ type: 'code' }])
    } else if (match[4] !== undefined) {
      out.push(...parseInlineSegment(match[4], [...activeMarks, { type: 'bold' }, { type: 'italic' }]))
    } else if (match[5] !== undefined) {
      out.push(...parseInlineSegment(match[5], [...activeMarks, { type: 'bold' }]))
    } else if (match[6] !== undefined) {
      out.push(...parseInlineSegment(match[6], [...activeMarks, { type: 'strike' }]))
    } else if (match[7] !== undefined) {
      out.push(...parseInlineSegment(match[7], [...activeMarks, { type: 'italic' }]))
    } else if (match[8] !== undefined) {
      out.push(...parseInlineSegment(match[8], [...activeMarks, { type: 'italic' }]))
    } else if (match[9] !== undefined && match[10] !== undefined) {
      out.push(...parseInlineSegment(match[9], [...activeMarks, { type: 'link', attrs: { href: restoreRaw(match[10]) } }]))
    } else if (match[11] !== undefined) {
      out.push(...parseInlineSegment(match[12], [...activeMarks.filter((m) => m.type !== 'textColor'), { type: 'textColor', attrs: { color: match[11] } }]))
    }
    i = match.index + match[0].length
  }
  if (i < text.length) pushText(text.slice(i))
  return out
}

function parseInline(text: string): JSONContent[] {
  const lines = protectEscapes(text).split('\n')
  const out: JSONContent[] = []
  lines.forEach((line, idx) => {
    if (idx > 0) out.push({ type: 'hardBreak' })
    out.push(...parseInlineSegment(line))
  })
  return out
}

function makeParagraph(text: string): JSONContent {
  const content = parseInline(text)
  return content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
}

function pushParagraphWithImages(blocks: JSONContent[], rawText: string) {
  MEDIA_TOKEN_RE.lastIndex = 0
  let last = 0
  let m: RegExpExecArray | null
  let foundMedia = false
  while ((m = MEDIA_TOKEN_RE.exec(rawText)) !== null) {
    foundMedia = true
    const before = rawText.slice(last, m.index).trim()
    if (before) blocks.push(makeParagraph(before))
    blocks.push(makeMediaNode(m[1], m[2]))
    last = m.index + m[0].length
  }
  if (!foundMedia) {
    blocks.push(makeParagraph(rawText))
  } else {
    const tail = rawText.slice(last).trim()
    if (tail) blocks.push(makeParagraph(tail))
  }
}

const LIST_LINE_RE = /^(\s*)([-*+]|\d+[.)])(?:(\s+)(.*))?$/
const TOC_RE = /^\s*\[\[toc\]\]\s*$/i
const HR_RE = /^\s*(?:---|\*\*\*|___)\s*$/

type ListKind = 'task' | 'bullet' | 'ordered'

function parseListLine(line: string) {
  if (HR_RE.test(line)) return null
  const m = line.match(LIST_LINE_RE)
  if (!m) return null
  const indent = m[1].length
  const rest = m[4] ?? ''
  if (/^\d/.test(m[2])) {
    return { kind: 'ordered' as ListKind, indent, width: indent + m[2].length + 1, body: rest, checked: false, num: parseInt(m[2], 10) }
  }
  const task = rest.match(/^\[([ xX])\](?:\s+(.*))?$/)
  return {
    kind: (task ? 'task' : 'bullet') as ListKind,
    indent,
    width: indent + 2,
    body: task ? task[2] ?? '' : rest,
    checked: task?.[1].toLowerCase() === 'x',
    num: 1,
  }
}

const indentOf = (line: string) => line.length - line.trimStart().length

function startsBlock(lines: string[], i: number): boolean {
  const line = lines[i]
  return (
    /^\s*```/.test(line) ||
    /^\s*:::/.test(line) ||
    TOC_RE.test(line) ||
    HR_RE.test(line) ||
    /^#{1,3}\s+/.test(line) ||
    /^\s*>\s?/.test(line) ||
    /^\s*(?:[-*+]|\d+[.)])\s+/.test(line) ||
    (i + 1 < lines.length && isMarkdownTableRow(line) && isMarkdownTableDivider(lines[i + 1]))
  )
}

/** Разбирает список с учётом отступов: вложенные списки, абзацы и переносы остаются внутри пункта. */
function parseList(lines: string[], from: number): { node: JSONContent; next: number } {
  const first = parseListLine(lines[from])!
  const items: JSONContent[] = []
  let i = from
  while (i < lines.length) {
    const head = parseListLine(lines[i])
    if (!head || head.kind !== first.kind || head.indent > first.indent + 1) break
    i++
    const text = [head.body]
    const inner: string[] = []
    let inText = true
    let fence: string | null = null
    while (i < lines.length) {
      const line = lines[i]
      if (!line.trim()) {
        let k = i + 1
        while (k < lines.length && !lines[k].trim()) k++
        if (k >= lines.length || indentOf(lines[k]) < head.indent + 2) break
        inText = false
        inner.push('')
        i++
        continue
      }
      const indented = indentOf(line) >= head.indent + 2
      if (inText && !parseListLine(line) && !startsBlock(lines, i)) {
        text.push(line.trimStart())
        i++
        continue
      }
      if (!indented && !fence) break
      inText = false
      const dedented = line.slice(Math.min(head.width, indentOf(line)))
      fence = nextFence(fence, dedented)
      inner.push(dedented)
      i++
    }
    const children = inner.some((l) => l.trim()) ? markdownToDoc(inner.join('\n')).content ?? [] : []
    const content = [makeParagraph(text.join('\n')), ...children]
    items.push(
      head.kind === 'task'
        ? { type: 'taskItem', attrs: { checked: head.checked }, content }
        : { type: 'listItem', content },
    )
  }
  if (first.kind === 'ordered') return { node: { type: 'orderedList', attrs: { start: first.num }, content: items }, next: i }
  return { node: { type: first.kind === 'task' ? 'taskList' : 'bulletList', content: items }, next: i }
}

export function markdownToDoc(md: string): JSONContent {
  if (!md || !md.trim()) {
    return { type: 'doc', content: [{ type: 'paragraph' }] }
  }

  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const blocks: JSONContent[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]

    // Empty line
    if (!line.trim()) {
      i++
      continue
    }

    // Fenced code block
    const fence = line.match(/^\s*(`{3,})\s*([^\s`]*)\s*$/)
    if (fence) {
      const lang = fence[2] || null
      const closeRe = new RegExp(`^\\s*\`{${fence[1].length},}\\s*$`)
      const codeLines: string[] = []
      i++
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({
        type: 'codeBlock',
        attrs: lang ? { language: lang } : {},
        content: codeLines.join('\n') ? [{ type: 'text', text: codeLines.join('\n') }] : [],
      })
      continue
    }

    // Collapsible toggle block (:::toggle Summary ... :::)
    const toggleOpen = line.match(/^\s*:::(toggle(?:-closed)?)(?:\s+(.*))?$/i)
    if (toggleOpen) {
      const open = !toggleOpen[1].toLowerCase().endsWith('-closed')
      const summary = (toggleOpen[2] ?? '').trim() || 'Спойлер'
      const innerLines: string[] = []
      let depth = 1
      let innerFence: string | null = null
      i++
      while (i < lines.length && depth > 0) {
        const wasInFence = innerFence !== null
        innerFence = nextFence(innerFence, lines[i])
        if (wasInFence || innerFence) {
          innerLines.push(lines[i])
        } else if (/^\s*:::toggle(?:-closed)?(?:\s+.*)?$/i.test(lines[i])) {
          depth++
          innerLines.push(lines[i])
        } else if (/^\s*:::\s*$/.test(lines[i])) {
          depth--
          if (depth > 0) innerLines.push(lines[i])
        } else {
          innerLines.push(lines[i])
        }
        i++
      }
      const innerBody = innerLines.join('\n').trim()
      const innerDoc = innerBody ? markdownToDoc(innerBody).content : undefined
      blocks.push({
        type: 'docToggle',
        attrs: { summary, open },
        content: innerDoc && innerDoc.length > 0 ? innerDoc : [{ type: 'paragraph' }],
      })
      continue
    }

    // Markdown GFM Table
    if (i + 1 < lines.length && isMarkdownTableRow(line) && isMarkdownTableDivider(lines[i + 1])) {
      const headers = splitTableCells(line)
      const colCount = Math.max(1, headers.length)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && isMarkdownTableRow(lines[i]) && !isMarkdownTableDivider(lines[i])) {
        const rawCells = splitTableCells(lines[i])
        const normalized = Array.from({ length: colCount }, (_, idx) => rawCells[idx] ?? '')
        rows.push(normalized)
        i++
      }
      if (rows.length === 0) rows.push(Array.from({ length: colCount }, () => ''))
      blocks.push({
        type: 'docTable',
        attrs: { headers, rows },
      })
      continue
    }

    // Оглавление
    if (TOC_RE.test(line)) {
      blocks.push({ type: 'docToc' })
      i++
      continue
    }

    // Horizontal rule
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) {
      blocks.push({ type: 'horizontalRule' })
      i++
      continue
    }

    // Heading 1..3
    const h = line.match(/^(#{1,3})\s+(.*)$/)
    if (h) {
      const level = h[1].length as 1 | 2 | 3
      const content = parseInline(h[2].trim())
      blocks.push({ type: 'heading', attrs: { level }, content })
      i++
      continue
    }

    // Blockquote or Callout (> [!IDEA|WARN|GAME|INFO])
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''))
        i++
      }
      const calloutMatch = quoteLines[0]?.match(/^\[!(IDEA|WARN|WARNING|GAME|GAMEPLAY|INFO|NOTE|TECH)\]\s*(.*)$/i)
      if (calloutMatch) {
        const variant = parseCalloutVariant(calloutMatch[1]) ?? 'idea'
        const restLines: string[] = []
        if (calloutMatch[2]?.trim()) restLines.push(calloutMatch[2].trim())
        restLines.push(...quoteLines.slice(1))
        const bodyMd = restLines.join('\n').trim()
        const innerDoc = bodyMd ? markdownToDoc(bodyMd).content : undefined
        blocks.push({
          type: 'docCallout',
          attrs: { variant },
          content: innerDoc && innerDoc.length > 0 ? innerDoc : [{ type: 'paragraph' }],
        })
        continue
      }
      const qBlocks = markdownToDoc(quoteLines.join('\n')).content ?? []
      blocks.push({ type: 'blockquote', content: qBlocks.length ? qBlocks : [{ type: 'paragraph' }] })
      continue
    }

    // Списки: маркированный, нумерованный и чек-лист
    if (parseListLine(line)) {
      const { node, next } = parseList(lines, i)
      blocks.push(node)
      i = next
      continue
    }

    // Paragraph (may contain inline images)
    const paraLines: string[] = [line]
    i++
    while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) {
      paraLines.push(lines[i])
      i++
    }
    pushParagraphWithImages(blocks, paraLines.join('\n'))
  }

  return { type: 'doc', content: blocks.length ? blocks : [{ type: 'paragraph' }] }
}

function encodeUrl(url: string): string {
  return url.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')
}

function serializeParagraph(node: JSONContent): string {
  return escapeLineStarts(serializeInline(node.content))
}

function serializeListItem(marker: string, item: JSONContent): string {
  const pad = ' '.repeat(/^\d/.test(marker) ? marker.length : 2)
  const body = (item.content ?? [])
    .map((child, i) => {
      if (i === 0 && child.type === 'paragraph') return serializeParagraph(child).replace(/^\[([ xX])\](?=\s|$)/, '\\[$1]')
      const text = serializeBlock(child)
      if (!text) return ''
      return (/List$/.test(child.type ?? '') ? '\n' : '\n\n') + text
    })
    .join('')
  return marker + body.split('\n').map((l, i) => (i === 0 || !l ? l : pad + l)).join('\n')
}

function serializeInline(nodes?: JSONContent[]): string {
  if (!nodes) return ''
  return nodes
    .map((node, i) => {
      if (node.type === 'hardBreak') return '\n'
      if (node.type === 'taskRef') {
        const title = String(node.attrs?.title ?? '').trim()
        // Пробел отличает задачу «toc» от маркера оглавления
        if (title.toLowerCase() === 'toc') return `[[${title} ]]`
        return title ? `[[${title}]]` : ''
      }
      if (node.type === 'noteRef') {
        const noteId = String(node.attrs?.noteId ?? '').trim()
        const title = String(node.attrs?.title ?? '').replace(/\[/g, '(').replace(/\]/g, ')').trim()
        if (noteId && title) return `[[note:${noteId}|${title}]]`
        if (title) return `[[note:${title}]]`
        if (noteId) return `[[note:${noteId}|Заметка]]`
        return ''
      }
      if (node.type === 'text') {
        const marks = node.marks ?? []
        const has = (type: string) => marks.some((m) => m.type === type)
        const text = node.text ?? ''
        // Код с обратной кавычкой внутри такой записью не выразить: сохраняем его обычным текстом
        if (has('code') && !text.includes('`')) return `\`${text}\``
        // «!» вплотную к ссылке превратил бы её в картинку
        const beforeLink = text.endsWith('!') && !!nodes[i + 1]?.marks?.some((m) => m.type === 'link')
        if (marks.every((m) => m.type === 'code')) {
          return beforeLink ? `${escapeInlineText(text.slice(0, -1))}\\!` : escapeInlineText(text)
        }
        // Пробелы выносим за границы разметки, иначе **слово ** не распознаётся
        const [, lead, core, tail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!
        if (!core) return text
        const link = marks.find((m) => m.type === 'link' && m.attrs?.href)
        let out = escapeInlineText(core)
        const color = marks.find((m) => m.type === 'textColor')?.attrs?.color
        const colored = isTextColor(color)
        if (link) out = out.replace(/\]/g, '\\]')
        if (colored) out = out.replace(/\}/g, '\\}')
        if (has('italic')) out = `*${out}*`
        if (has('bold')) out = `**${out}**`
        if (has('strike')) out = `~~${out}~~`
        if (link) {
          const href = encodeUrl(String(link.attrs!.href))
          out = `[${out}](${colored ? href.replace(/\}/g, '%7D') : href})`
        }
        if (colored) out = `{${color}|${out}}`
        return lead + out + tail
      }
      return ''
    })
    .join('')
}

function serializeBlock(node: JSONContent): string {
  switch (node.type) {
    case 'paragraph':
      return serializeParagraph(node)
    case 'heading': {
      const level = Number(node.attrs?.level ?? 1)
      const text = serializeInline(node.content).replace(/\n/g, ' ').trim()
      return text ? `${'#'.repeat(Math.min(3, Math.max(1, level)))} ${text}` : ''
    }
    case 'docImage': {
      if (node.attrs?.uploading) return ''
      const src = String(node.attrs?.src ?? '')
      if (!src || src.startsWith('blob:')) return ''
      const alt = String(node.attrs?.alt ?? 'скриншот').replace(/[[\]()]/g, '')
      const w = node.attrs?.width ? Math.round(Number(node.attrs.width)) : null
      const altWithW = w && w > 0 ? `${alt}|w=${w}` : alt
      return `![${altWithW}](${encodeUrl(src)})`
    }
    case 'docVideo': {
      if (node.attrs?.uploading) return ''
      const src = String(node.attrs?.src ?? '')
      if (!src || src.startsWith('blob:')) return ''
      const alt = String(node.attrs?.alt ?? 'клип').replace(/[[\]()]/g, '')
      const w = node.attrs?.width ? Math.round(Number(node.attrs.width)) : null
      const altWithW = w && w > 0 ? `${alt}|w=${w}` : alt
      return `![${altWithW}](${encodeUrl(src)})`
    }
    case 'docAudio': {
      if (node.attrs?.uploading) return ''
      const src = String(node.attrs?.src ?? '')
      if (!src || src.startsWith('blob:')) return ''
      const alt = String(node.attrs?.alt ?? 'звук').replace(/[[\]()]/g, '')
      return `![${alt}](${encodeUrl(src)})`
    }
    case 'docTable': {
      const rawHeaders = Array.isArray(node.attrs?.headers) ? (node.attrs.headers as unknown[]).map(String) : ['Параметр', 'Значение']
      const headers = rawHeaders.length > 0 ? rawHeaders : ['Параметр', 'Значение']
      const colCount = headers.length
      const rawRows = Array.isArray(node.attrs?.rows) ? (node.attrs.rows as unknown[]) : []
      const rows = rawRows.map((r) => {
        const arr = Array.isArray(r) ? r.map(String) : []
        return Array.from({ length: colCount }, (_, idx) => arr[idx] ?? '')
      })
      const headLine = `| ${headers.map(escapeTableCell).join(' | ')} |`
      const divLine = `| ${headers.map(() => '---').join(' | ')} |`
      const bodyLines = (rows.length > 0 ? rows : [Array.from({ length: colCount }, () => '')])
        .map((r) => `| ${r.map(escapeTableCell).join(' | ')} |`)
      return [headLine, divLine, ...bodyLines].join('\n')
    }
    case 'docCallout': {
      const tag = calloutTag(String(node.attrs?.variant ?? 'idea'))
      const body = docToMarkdown({ type: 'doc', content: node.content ?? [] })
      if (!body) return `> [!${tag}]\n> `
      const quoted = body.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')
      return `> [!${tag}]\n${quoted}`
    }
    case 'docToggle': {
      const tag = node.attrs?.open === false ? 'toggle-closed' : 'toggle'
      const summary = String(node.attrs?.summary ?? 'Спойлер').replace(/\r?\n/g, ' ').trim() || 'Спойлер'
      const body = docToMarkdown({ type: 'doc', content: node.content ?? [] })
      return `:::${tag} ${summary}\n${body}\n:::`
    }
    case 'bulletList':
      return (node.content ?? []).map((li) => serializeListItem('- ', li)).join('\n')
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1) || 1
      return (node.content ?? []).map((li, idx) => serializeListItem(`${start + idx}. `, li)).join('\n')
    }
    case 'taskList':
      return (node.content ?? [])
        .map((ti) => serializeListItem(`- [${ti.attrs?.checked ? 'x' : ' '}] `, ti))
        .join('\n')
    case 'blockquote':
      return docToMarkdown({ type: 'doc', content: node.content ?? [] })
        .split('\n')
        .map((l) => (l ? `> ${l}` : '>'))
        .join('\n')
    case 'codeBlock': {
      const lang = node.attrs?.language ? String(node.attrs.language) : ''
      const code = (node.content ?? []).map((n) => n.text ?? '').join('')
      const longest = Math.max(2, ...(code.match(/`{3,}/g) ?? []).map((m) => m.length))
      const fence = '`'.repeat(longest + 1)
      return `${fence}${lang}\n${code}\n${fence}`
    }
    case 'docToc':
      return '[[toc]]'
    case 'horizontalRule':
      return '---'
    default:
      return ''
  }
}

export function docToMarkdown(doc: JSONContent): string {
  const blocks = (doc.content ?? []).map(serializeBlock)
  // Trim trailing empty paragraphs created by TrailingNode
  while (blocks.length > 0 && blocks[blocks.length - 1] === '') blocks.pop()
  return blocks.filter((b, i) => b !== '' || (i > 0 && blocks[i - 1] !== '')).join('\n\n').trim()
}
