import { protectEscapes, restoreRaw } from './markdownText'

/** Имя цвета хранится в тексте как {red|слово}, оттенок задаёт тема (--tc-*). */
export const TEXT_COLORS = [
  { id: 'gray', label: 'Серый' },
  { id: 'red', label: 'Красный' },
  { id: 'orange', label: 'Оранжевый' },
  { id: 'yellow', label: 'Жёлтый' },
  { id: 'green', label: 'Зелёный' },
  { id: 'cyan', label: 'Голубой' },
  { id: 'blue', label: 'Синий' },
  { id: 'purple', label: 'Фиолетовый' },
] as const

const NAMES = TEXT_COLORS.map((c) => c.id as string)

export const COLOR_NAMES_RE = NAMES.join('|')
const COLOR_RE = new RegExp(`\\{(${COLOR_NAMES_RE})\\|([^\\n]+?)\\}`, 'g')

export function isTextColor(value: unknown): value is string {
  return typeof value === 'string' && NAMES.includes(value)
}

// Метки остаются в окружении обычных скобок: рядом с пунктуацией **жирный** разбирается как задумано
const MARK_BASE = 0xe100
const MARK_END = '\ue1ff'
export const COLOR_MARK_RE = /\{([\ue100-\ue1fe])\||\}\ue1ff\}/g

/** Заменяет {red|…} вне кода служебными метками, которые потом собирает rehypeTextColor. */
export function markTextColors(line: string): string {
  if (!line.includes('{')) return line
  return protectEscapes(line)
    .split(/(`+[^`]*`+)/g)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(COLOR_RE, (_m, name: string, body: string) =>
            `{${String.fromCharCode(MARK_BASE + NAMES.indexOf(name))}|${body}}${MARK_END}}`),
    )
    .map(restoreRaw)
    .join('')
}

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

function wrapColors(node: HastNode) {
  if (!node.children) return
  const root: HastNode[] = []
  let target = root
  for (const child of node.children) {
    wrapColors(child)
    if (child.type !== 'text' || !child.value) {
      target.push(child)
      continue
    }
    const text = child.value
    let last = 0
    for (const m of text.matchAll(COLOR_MARK_RE)) {
      if (m.index > last) target.push({ type: 'text', value: text.slice(last, m.index) })
      last = m.index + m[0].length
      if (m[1]) {
        const name = NAMES[m[1].charCodeAt(0) - MARK_BASE]
        const span: HastNode = { type: 'element', tagName: 'span', properties: { className: ['tc', `tc-${name}`] }, children: [] }
        root.push(span)
        target = span.children!
      } else {
        target = root
      }
    }
    if (last < text.length) target.push({ type: 'text', value: text.slice(last) })
  }
  node.children = root
}

export function rehypeTextColor() {
  return (tree: unknown) => wrapColors(tree as HastNode)
}

/** Убирает из текста разметку цвета и маркер оглавления: для поиска и превью. */
export function stripNoteSyntax(md: string): string {
  const out = md.replace(/^([\s>]*)\[\[toc\]\][ \t]*$/gim, '$1')
  return out.includes('{') ? restoreRaw(protectEscapes(out).replace(COLOR_RE, '$2')) : out
}
