import { useEffect, useRef, useState, type RefObject } from 'react'
import { NodeSelection, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import type { Editor } from '@tiptap/react'
import { ArrowDown, ArrowUp, Copy, GripVertical, Plus, Trash2 } from 'lucide-react'
import { PopMenu } from '../PopMenu'
import { canMoveBlock, deleteBlock, duplicateBlock, isList, isUploading, moveBlock } from './blockActions'

const SIZE = 24
/** Ширина поля слева от текста, в котором живёт ручка */
const GUTTER = 32

type Hit = { pos: number; dom: HTMLElement; node: PMNode }

/** Ребёнок, на высоте которого указатель; в промежутке между блоками — верхний из двух */
function childAt(view: EditorView, parent: PMNode, start: number, y: number): Hit | null {
  let hit: Hit | null = null
  parent.forEach((node, offset) => {
    const dom = view.nodeDOM(start + offset)
    if (!(dom instanceof HTMLElement)) return
    if (!hit || dom.getBoundingClientRect().top <= y) hit = { pos: start + offset, dom, node }
  })
  return hit
}

/** Блок верхнего уровня, а в списке — его пункт */
function blockAt(view: EditorView, y: number): Hit | null {
  let hit = childAt(view, view.state.doc, 0, y)
  while (hit && isList(hit.node)) {
    const list = hit
    const item = childAt(view, list.node, list.pos + 1, y)
    if (!item) return list
    const nested: Hit[] = []
    item.node.forEach((child, offset) => {
      if (!isList(child)) return
      const pos = item.pos + 1 + offset
      const dom = view.nodeDOM(pos)
      if (dom instanceof HTMLElement && dom.getBoundingClientRect().top <= y) nested.push({ pos, dom, node: child })
    })
    // Единственный пункт уносим вместе со списком, иначе от списка осталась бы пустая точка
    if (nested.length === 0) return list.node.childCount === 1 ? list : item
    hit = nested[nested.length - 1]
  }
  return hit
}

/** Ручка слева от блока: потянуть — перенести, нажать — меню */
export function BlockHandle({ editor, wrapRef, onInsertBelow }: {
  editor: Editor
  wrapRef: RefObject<HTMLElement | null>
  onInsertBelow: (pos: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [target, setTarget] = useState<{ pos: number; top: number } | null>(null)
  const [menu, setMenu] = useState(false)
  // Угасает на своём месте, а не прыгает наверх
  const topRef = useRef(0)
  if (target) topRef.current = target.top
  const busyRef = useRef(false)
  busyRef.current = menu

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    let frame = 0
    const hide = () => { if (!busyRef.current) setTarget(null) }
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || busyRef.current) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (editor.isDestroyed || busyRef.current) return
        if (e.buttons) return
        const box = editor.view.dom.getBoundingClientRect()
        const near = e.clientX >= box.left - GUTTER && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
        const under = e.target as HTMLElement
        const hit = near && (under.contains(wrap) || wrap.contains(under)) ? blockAt(editor.view, e.clientY) : null
        if (!hit) { hide(); return }
        const css = getComputedStyle(hit.dom)
        const line = parseFloat(css.lineHeight) || SIZE
        const top = Math.round(hit.dom.getBoundingClientRect().top + (parseFloat(css.paddingTop) || 0) + (line - SIZE) / 2 - wrap.getBoundingClientRect().top)
        setTarget((t) => (t && t.pos === hit.pos && t.top === top ? t : { pos: hit.pos, top }))
      })
    }
    // Текст изменился (в том числе чужой правкой): прежняя позиция уже может указывать на другой блок
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged) return
      setMenu(false)
      setTarget(null)
    }
    window.addEventListener('pointermove', onMove)
    wrap.addEventListener('keydown', hide)
    editor.on('transaction', onTransaction)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      wrap.removeEventListener('keydown', hide)
      editor.off('transaction', onTransaction)
    }
  }, [editor, wrapRef])

  const onDragStart = (e: React.DragEvent) => {
    const { view } = editor
    const dom = target && view.nodeDOM(target.pos)
    if (!target || !(dom instanceof HTMLElement)) { e.preventDefault(); return }
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, target.pos)))
    const slice = view.state.selection.content()
    const copy = view.serializeForClipboard(slice)
    e.dataTransfer.clearData()
    e.dataTransfer.setData('text/html', copy.dom.innerHTML)
    e.dataTransfer.setData('text/plain', copy.text)
    e.dataTransfer.effectAllowed = 'copyMove'
    e.dataTransfer.setDragImage(dom, 0, 0)
    view.dragging = { slice, move: true }
  }
  const onDragEnd = () => {
    const { view } = editor
    view.dragging = null
    setTarget(null)
    const { selection, doc, tr } = view.state
    // Перенесённый абзац остаётся выделенным целиком, и первая же буква заменила бы его
    if (selection instanceof NodeSelection && !selection.node.isAtom) {
      view.dispatch(tr.setSelection(TextSelection.near(doc.resolve(selection.from + 1))))
    }
  }

  const act = (fn: (state: EditorState, pos: number) => Transaction | null) => {
    if (!target) return
    const tr = fn(editor.state, target.pos)
    setMenu(false)
    if (tr) editor.view.dispatch(tr)
    editor.view.focus()
  }

  const node = menu && target ? editor.state.doc.nodeAt(target.pos) : null

  return (
    <>
      <div
        ref={ref}
        className={'block-handle' + (target ? ' shown' : '') + (menu ? ' open' : '')}
        style={{ top: topRef.current }}
        role="button"
        aria-label="Действия с блоком"
        aria-haspopup="menu"
        aria-expanded={menu}
        title="Потяните, чтобы перенести. Нажмите, чтобы открыть меню"
        draggable
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={() => { if (target) setMenu((v) => !v) }}
      >
        <GripVertical size={15} />
      </div>
      {menu && target && node && ref.current && (
        <PopMenu anchor={ref.current} align="left" label="Действия с блоком" onClose={() => setMenu(false)}>
          <button type="button" className="ctx-item" role="menuitem" onClick={() => { setMenu(false); onInsertBelow(target.pos) }}>
            <Plus size={14} /><span>Добавить блок ниже</span>
          </button>
          <button type="button" className="ctx-item" role="menuitem" disabled={isUploading(node)} onClick={() => act(duplicateBlock)}>
            <Copy size={14} /><span>Дублировать</span>
          </button>
          <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveBlock(editor.state, target.pos, -1)} onClick={() => act((s, p) => moveBlock(s, p, -1))}>
            <ArrowUp size={14} /><span>Переместить выше</span>
          </button>
          <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveBlock(editor.state, target.pos, 1)} onClick={() => act((s, p) => moveBlock(s, p, 1))}>
            <ArrowDown size={14} /><span>Переместить ниже</span>
          </button>
          <div className="ctx-sep" />
          <button type="button" className="ctx-item danger" role="menuitem" onClick={() => act(deleteBlock)}>
            <Trash2 size={14} /><span>Удалить</span>
          </button>
        </PopMenu>
      )}
    </>
  )
}
