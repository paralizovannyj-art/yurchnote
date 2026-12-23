import { useRef, useState, type ReactNode } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import {
  Check, CheckSquare, ChevronDown, Code, Heading1, Heading2, Heading3, List, Plus, Quote, Type,
} from 'lucide-react'
import { PopMenu } from '../PopMenu'
import { HistoryButtons } from './HistoryButtons'

type BlockStyle = 'p' | 'h1' | 'h2' | 'h3' | 'quote' | 'code'

const STYLES: { id: BlockStyle; label: string; icon: ReactNode }[] = [
  { id: 'p', label: 'Текст', icon: <Type size={14} /> },
  { id: 'h1', label: 'Заголовок 1', icon: <Heading1 size={14} /> },
  { id: 'h2', label: 'Заголовок 2', icon: <Heading2 size={14} /> },
  { id: 'h3', label: 'Заголовок 3', icon: <Heading3 size={14} /> },
  { id: 'quote', label: 'Цитата', icon: <Quote size={14} /> },
  { id: 'code', label: 'Блок кода', icon: <Code size={14} /> },
]

function currentStyle(ed: Editor): BlockStyle {
  for (const level of [1, 2, 3] as const) if (ed.isActive('heading', { level })) return `h${level}`
  if (ed.isActive('codeBlock')) return 'code'
  if (ed.isActive('blockquote')) return 'quote'
  return 'p'
}

function applyStyle(ed: Editor, style: BlockStyle, current: BlockStyle) {
  if (style === current) { ed.commands.focus(); return }
  const chain = ed.chain().focus()
  if (current === 'quote') chain.unsetBlockquote()
  if (style === 'p') chain.setParagraph()
  else if (style === 'quote') chain.setParagraph().setBlockquote()
  else if (style === 'code') chain.setCodeBlock()
  else chain.setHeading({ level: Number(style[1]) as 1 | 2 | 3 })
  chain.run()
}

/** Выбор стиля строки. Есть и в верхней панели, и в панели над выделением. */
export function StyleMenu({ editor }: { editor: Editor }) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = useEditorState({ editor, selector: ({ editor: ed }) => currentStyle(ed) })
  const label = STYLES.find((s) => s.id === current)!.label

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={'rt-btn rt-text' + (open ? ' open' : '')}
        title="Стиль текста"
        aria-label={`Стиль текста: ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        {label}<ChevronDown size={12} />
      </button>
      {open && btnRef.current && (
        <PopMenu anchor={btnRef.current} align="left" label="Стиль текста" onClose={() => setOpen(false)}>
          {STYLES.map((s) => (
            <button
              key={s.id}
              type="button"
              className="ctx-item"
              role="menuitemradio"
              aria-checked={s.id === current}
              onClick={() => { setOpen(false); applyStyle(editor, s.id, current) }}
            >
              {s.icon}<span className="ctx-text">{s.label}</span>
              {s.id === current && <Check size={13} />}
            </button>
          ))}
        </PopMenu>
      )}
    </>
  )
}

export interface InsertItem {
  id: string
  label: string
  icon: ReactNode
  run: (editor: Editor) => void
}

function InsertMenu({ editor, items }: { editor: Editor; items: InsertItem[] }) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={'rt-btn rt-text' + (open ? ' open' : '')}
        title="Вставить блок"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Plus size={14} />Вставить
      </button>
      {open && btnRef.current && (
        <PopMenu anchor={btnRef.current} align="left" label="Вставить блок" onClose={() => setOpen(false)}>
          {items.map((it) => (
            <button key={it.id} type="button" className="ctx-item" role="menuitem" onClick={() => { setOpen(false); it.run(editor) }}>
              {it.icon}<span className="ctx-text">{it.label}</span>
            </button>
          ))}
          <div className="ctx-sep" />
          <div className="note-menu-info">Все блоки и шаблоны — по «/» в тексте</div>
        </PopMenu>
      )}
    </>
  )
}

export function EditorToolbar({ editor, insertItems, onPointerIntoToolbar }: {
  editor: Editor
  insertItems: InsertItem[]
  onPointerIntoToolbar: () => void
}) {
  const active = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({ list: ed.isActive('bulletList'), check: ed.isActive('taskList') }),
  })
  return (
    <div className="rich-toolbar" role="toolbar" aria-label="Оформление" onMouseDownCapture={onPointerIntoToolbar}>
      <HistoryButtons editor={editor} />
      <span className="rt-sep" />
      <StyleMenu editor={editor} />
      <span className="rt-sep" />
      <button
        type="button"
        className={'rt-btn' + (active.list ? ' on' : '')}
        aria-pressed={active.list}
        aria-label="Список"
        title="Список"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <List size={14} />
      </button>
      <button
        type="button"
        className={'rt-btn' + (active.check ? ' on' : '')}
        aria-pressed={active.check}
        aria-label="Чек-лист"
        title="Чек-лист"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => editor.chain().focus().toggleTaskList().run()}
      >
        <CheckSquare size={14} />
      </button>
      <span className="rt-sep" />
      <InsertMenu editor={editor} items={insertItems} />
    </div>
  )
}
