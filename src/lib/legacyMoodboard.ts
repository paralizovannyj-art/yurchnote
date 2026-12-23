import { encodeUrl } from '../components/editor/markdownCodec'
import { escapeInlineText, escapeLineStarts } from './markdownText'

const PREFIX = '<!--yurchnote:moodboard-->'

/** Текст заметки в Markdown. Старые мудборды превращаются в картинки с подписями, остальное не меняется. */
export function noteMarkdown(content: string): string {
  const raw = content.trimStart()
  if (!raw.startsWith(PREFIX)) return content
  let items: unknown
  try {
    items = JSON.parse(raw.slice(PREFIX.length).trim() || '{}').items ?? []
  } catch { /* ниже */ }
  // Повреждённую запись показываем как есть, чтобы не затереть её пустой заметкой
  if (!Array.isArray(items)) return content
  const str = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '')
  return items
    .filter((it) => str(it?.src))
    .map((it) => {
      const caption = str(it.caption)
      const tag = str(it.tag)
      const note = [caption, tag && `(${tag})`].filter(Boolean).join(' ')
      return `![${caption.replace(/[[\]()]/g, '')}](${encodeUrl(str(it.src))})` + (note ? '\n\n' + escapeLineStarts(escapeInlineText(note)) : '')
    })
    .join('\n\n')
}
