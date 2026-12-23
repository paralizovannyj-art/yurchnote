import type { Node as PMNode } from '@tiptap/pm/model'
import { TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'

const LISTS = new Set(['bulletList', 'orderedList', 'taskList'])
export const isList = (node: PMNode) => LISTS.has(node.type.name)

/** Курсор внутрь блока, который начинается в pos; у картинки или таблицы — рядом */
function cursorInto(tr: Transaction, pos: number): Transaction {
  const at = Math.min(pos + 1, tr.doc.content.size)
  return tr.setSelection(TextSelection.near(tr.doc.resolve(at)))
}

function around(state: EditorState, pos: number) {
  const $pos = state.doc.resolve(pos)
  const node = $pos.nodeAfter
  if (!node) return null
  const $end = state.doc.resolve(pos + node.nodeSize)
  return { node, prev: $pos.nodeBefore, next: $end.nodeAfter, parent: $pos.parent, isLastNext: $end.index() === $end.parent.childCount - 1 }
}

export function canMoveBlock(state: EditorState, pos: number, dir: -1 | 1): boolean {
  const b = around(state, pos)
  if (!b) return false
  if (dir < 0) return !!b.prev
  // Пустая строка в конце заметки служебная: редактор всегда держит её последней
  const tail = b.parent === state.doc && b.isLastNext && b.next?.type.name === 'paragraph' && b.next.content.size === 0
  return !!b.next && !tail
}

export function moveBlock(state: EditorState, pos: number, dir: -1 | 1): Transaction | null {
  const b = around(state, pos)
  if (!b || !canMoveBlock(state, pos, dir)) return null
  const to = dir < 0 ? pos - b.prev!.nodeSize : pos + b.next!.nodeSize
  return cursorInto(state.tr.delete(pos, pos + b.node.nodeSize).insert(to, b.node), to).scrollIntoView()
}

export function duplicateBlock(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos)
  if (!node) return null
  const to = pos + node.nodeSize
  return cursorInto(state.tr.insert(to, node), to).scrollIntoView()
}

export function deleteBlock(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos)
  if (!node) return null
  return state.tr.delete(pos, pos + node.nodeSize)
}

/** Файл ещё загружается: копия такого блока никогда не получила бы свой адрес */
export function isUploading(node: PMNode): boolean {
  let found = !!node.attrs.uploading
  node.descendants((n) => { if (n.attrs.uploading) found = true })
  return found
}
