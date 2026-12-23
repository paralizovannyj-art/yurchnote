import { Extension } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { findAnchor, LEAF, makeAnchor, type Anchor, type Span } from '../../lib/commentAnchor'

export interface CommentMark extends Anchor {
  id: string
  /** Решённые не подсвечиваются, но место за ними сохраняется */
  resolved: boolean
}

interface Range { from: number; to: number }
interface MarksState { items: CommentMark[]; active: string | null; ranges: Map<string, Range> }

export const commentMarksKey = new PluginKey<MarksState>('commentMarks')

/** Документ одной строкой и перевод мест в ней в позиции редактора */
function flatten(doc: PMNode) {
  let text = ''
  const blocks: { start: number; pos: number; size: number }[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    if (blocks.length) text += '\n'
    blocks.push({ start: text.length, pos: pos + 1, size: node.content.size })
    // Каждый знак и каждый вложенный элемент занимает ровно одну позицию
    node.forEach((child) => { text += child.isText ? child.text : child.type.name === 'hardBreak' ? '\n' : LEAF.repeat(child.nodeSize) })
    return false
  })
  const last = (test: (b: (typeof blocks)[number]) => boolean) => blocks.filter(test).pop()
  return {
    text,
    toRange({ start, end }: Span): Range | null {
      const a = blocks.find((b) => start < b.start + b.size)
      const b = last((x) => x.start < end)
      if (!a || !b) return null
      const from = a.pos + Math.max(0, start - a.start)
      const to = b.pos + Math.min(b.size, end - b.start)
      return to > from ? { from, to } : null
    },
    toSpan({ from, to }: Range): Span {
      const a = blocks.find((b) => from <= b.pos + b.size)
      const b = last((x) => x.pos <= to)
      return {
        start: a ? a.start + Math.max(0, from - a.pos) : text.length,
        end: b ? b.start + Math.min(b.size, to - b.pos) : 0,
      }
    },
  }
}
type Flat = ReturnType<typeof flatten>

function locate(flat: Flat, item: Anchor): Range | null {
  const span = findAnchor(flat.text, item)
  return span && flat.toRange(span)
}

export function selectionAnchor(state: EditorState): Anchor | null {
  const flat = flatten(state.doc)
  return makeAnchor(flat.text, flat.toSpan(state.selection))
}

/** Где комментарий сейчас, с учётом правок после его создания */
export function currentAnchor(state: EditorState, id: string): Anchor | null {
  const range = commentMarksKey.getState(state)?.ranges.get(id)
  if (!range) return null
  const flat = flatten(state.doc)
  return makeAnchor(flat.text, flat.toSpan(range))
}

/** Комментарии, которые по сохранённой цитате уже не найти: цитату нужно обновить */
export function movedAnchors(state: EditorState): { id: string; anchor: Anchor }[] {
  const marks = commentMarksKey.getState(state)
  if (!marks || marks.ranges.size === 0) return []
  const flat = flatten(state.doc)
  return marks.items.flatMap((item) => {
    const range = marks.ranges.get(item.id)
    if (!range) return []
    const found = locate(flat, item)
    if (found && found.from < range.to && found.to > range.from && flat.text.includes(item.quote)) return []
    const anchor = makeAnchor(flat.text, flat.toSpan(range))
    return anchor ? [{ id: item.id, anchor }] : []
  })
}

/** Комментарии, чей текст есть в заметке, по порядку */
export function commentOrder(state: EditorState): string[] {
  const ranges = commentMarksKey.getState(state)?.ranges ?? new Map<string, Range>()
  return [...ranges].sort((a, b) => a[1].from - b[1].from || a[1].to - b[1].to).map(([id]) => id)
}

export const commentFrom = (state: EditorState, id: string): number | null =>
  commentMarksKey.getState(state)?.ranges.get(id)?.from ?? null

/** Самый короткий из комментариев под этим местом: длинный можно открыть рядом */
export function commentAt(state: EditorState, pos: number): string | null {
  const marks = commentMarksKey.getState(state)
  const hits = marks?.items.flatMap((i) => {
    const r = marks.ranges.get(i.id)
    return r && !i.resolved && r.from <= pos && pos <= r.to ? [{ id: i.id, size: r.to - r.from }] : []
  }) ?? []
  return hits.sort((a, b) => a.size - b.size)[0]?.id ?? null
}

export const setCommentMarks = (state: EditorState, items: CommentMark[], active: string | null) =>
  state.tr.setMeta(commentMarksKey, { items, active }).setMeta('addToHistory', false)

export function commentMarksPlugin() {
  return new Plugin<MarksState>({
    key: commentMarksKey,
    state: {
      init: () => ({ items: [], active: null, ranges: new Map() }),
      apply(tr, old) {
        const meta = tr.getMeta(commentMarksKey) as Pick<MarksState, 'items' | 'active'> | undefined
        if (!meta && (!tr.docChanged || old.items.length === 0)) return old
        const { items, active } = meta ?? old
        // Чужой текст приходит заменой целого куска: точнее найти цитату заново, чем двигать границы
        const refind = !!meta || !!tr.getMeta('preventUpdate')
        let flat: Flat | undefined
        const ranges = new Map<string, Range>()
        for (const item of items) {
          const prev = old.ranges.get(item.id)
          let range: Range | null = null
          if (prev) {
            const from = tr.mapping.map(prev.from, 1)
            const to = tr.mapping.map(prev.to, -1)
            if (to > from) range = { from, to }
          }
          if (refind || !range) range = locate(flat ??= flatten(tr.doc), item) ?? range
          if (range) ranges.set(item.id, range)
        }
        return { items, active, ranges }
      },
    },
    props: {
      decorations(state) {
        const marks = commentMarksKey.getState(state)
        if (!marks || marks.ranges.size === 0) return null
        return DecorationSet.create(state.doc, marks.items.flatMap((item) => {
          const range = marks.ranges.get(item.id)
          const active = item.id === marks.active
          if (!range || (item.resolved && !active)) return []
          return [Decoration.inline(range.from, range.to, { class: 'comment-mark' + (active ? ' active' : '') })]
        }))
      },
    },
  })
}

export const CommentMarks = Extension.create({
  name: 'commentMarks',
  addProseMirrorPlugins: () => [commentMarksPlugin()],
})
