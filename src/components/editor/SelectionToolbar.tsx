import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { useEditorState, type Editor } from '@tiptap/react'
import { Bold, Check, CheckSquare, Code, ExternalLink, Italic, Link2, MessageSquarePlus, Pencil, Strikethrough, Unlink } from 'lucide-react'
import { normalizeHref } from '../../lib/links'
import { StyleMenu } from './EditorToolbar'
import { TextColorButton } from './TextColorButton'
import { keepSelectionKey } from './keepSelection'

const GAP = 8

function place(editor: Editor, el: HTMLElement) {
  const { from, to } = editor.state.selection
  const a = editor.view.coordsAtPos(from)
  const b = editor.view.coordsAtPos(to, -1)
  const w = el.offsetWidth
  const h = el.offsetHeight
  const oneLine = Math.abs(a.top - b.top) < 4
  const mid = oneLine ? (a.left + b.right) / 2 : a.left + w / 2
  // Выше выделения на телефоне появляется системное меню «Копировать», поэтому там панель снизу
  const touch = window.matchMedia('(hover: none)').matches
  const above = a.top - h - GAP
  const below = b.bottom + GAP + (touch ? 16 : 0)
  const top = !touch && above >= 56 ? above : below + h <= window.innerHeight - GAP ? below : Math.max(56, above)
  el.style.left = Math.max(GAP, Math.min(mid - w / 2, window.innerWidth - w - GAP)) + 'px'
  el.style.top = top + 'px'
  el.style.visibility = b.bottom < 56 || a.top > window.innerHeight ? 'hidden' : ''
}

/** Панель над выделенным текстом. Если курсор просто стоит в ссылке — показывает её адрес. */
export function SelectionToolbar({ editor, wrapRef, blocked, onCreateTask, onComment }: {
  editor: Editor
  wrapRef: RefObject<HTMLElement | null>
  /** Открыто другое меню («/» или «[[») */
  blocked: boolean
  onCreateTask: () => void
  /** Есть только в заметках. Комментировать можно и при чтении */
  onComment?: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [linkInput, setLinkInput] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [pressing, setPressing] = useState(false)
  // Панель закрыли клавишей Esc: не показываем, пока выделение не изменится
  const [dismissed, setDismissed] = useState('')
  // При чтении фокуса в тексте нет, поэтому смотрим на выделение самой страницы
  const [pageSelection, setPageSelection] = useState(false)

  const s = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const { selection, doc } = ed.state
      const text = !(selection instanceof NodeSelection) && !selection.empty
        && !!doc.textBetween(selection.from, selection.to, ' ', ' ').trim() && !ed.isActive('codeBlock')
      return {
        from: selection.from,
        to: selection.to,
        text,
        empty: selection.empty,
        focused: ed.isFocused,
        editable: ed.isEditable,
        href: String(ed.getAttributes('link').href ?? ''),
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        strike: ed.isActive('strike'),
        code: ed.isActive('code'),
      }
    },
  })

  const key = `${s.from}:${s.to}`
  const editing = linkInput !== null
  const mode = blocked || pressing ? null
    : !s.editable ? (onComment && s.text && pageSelection ? 'read' : null)
    : editing ? 'edit'
    : !s.focused || dismissed === key ? null
    : s.text ? 'format'
    : s.empty && s.href ? 'link' : null

  const keepSelection = (on: boolean) => {
    if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(keepSelectionKey, on).setMeta('addToHistory', false))
  }
  const openLink = () => {
    setError(false)
    setLinkInput(s.href)
    keepSelection(true)
  }
  const closeLink = (refocus: boolean) => {
    setLinkInput(null)
    keepSelection(false)
    if (refocus) editor.commands.focus(undefined, { scrollIntoView: false })
  }
  const applyLink = () => {
    const raw = (linkInput ?? '').trim()
    if (!raw) {
      closeLink(false)
      editor.chain().focus().extendMarkRange('link').unsetLink().run()
      return
    }
    const href = normalizeHref(raw)
    if (!href) { setError(true); return }
    closeLink(false)
    editor.chain().focus().extendMarkRange('link').setLink({ href }).command(({ tr }) => {
      // Курсор за ссылкой, и дальше пишется обычный текст
      tr.setSelection(TextSelection.near(tr.doc.resolve(tr.selection.to), -1))
      tr.removeStoredMark(editor.schema.marks.link)
      return true
    }).run()
    setDismissed(`${editor.state.selection.from}:${editor.state.selection.to}`)
  }

  const live = useRef({ mode, key, canLink: false, openLink })
  live.current = { mode, key, canLink: s.editable && (s.text || !!s.href), openLink }

  const readable = !s.editable && !!onComment
  useEffect(() => {
    if (!readable) return
    const update = () => {
      const sel = window.getSelection()
      setPageSelection(!!sel && !sel.isCollapsed && !!wrapRef.current?.contains(sel.anchorNode) && !!wrapRef.current.contains(sel.focusNode))
    }
    update()
    document.addEventListener('selectionchange', update)
    return () => document.removeEventListener('selectionchange', update)
  }, [readable, wrapRef])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    // Пока тянут мышью, панель не мешает выделять
    const onDown = (e: PointerEvent) => {
      if (e.button === 0 && (e.target as HTMLElement).closest('.ProseMirror')) setPressing(true)
    }
    const onUp = () => setPressing(false)
    const onKey = (e: KeyboardEvent) => {
      const cur = live.current
      if (e.key === 'Escape' && (cur.mode === 'format' || cur.mode === 'link') && !document.querySelector('.ctx-menu, .color-menu')) {
        e.preventDefault()
        e.stopPropagation()
        setDismissed(cur.key)
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK' && cur.canLink && (e.target as HTMLElement).isContentEditable) {
        // Без выделения Ctrl+K по-прежнему открывает общий поиск
        e.preventDefault()
        e.stopPropagation()
        cur.openLink()
      }
    }
    wrap.addEventListener('pointerdown', onDown)
    wrap.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    return () => {
      wrap.removeEventListener('pointerdown', onDown)
      wrap.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
  }, [wrapRef])

  useLayoutEffect(() => {
    if (!mode) return
    const update = () => {
      if (ref.current && !editor.isDestroyed) place(editor, ref.current)
    }
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [editor, mode, key, s.href, error])

  // Нажали мимо поля с адресом
  useEffect(() => {
    if (!editing) return
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeLink(false)
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  // Правку закончили, не дописав адрес
  useEffect(() => {
    if (!s.editable && editing) closeLink(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.editable])

  if (!mode) return null

  const mark = (on: boolean, label: string, icon: React.ReactNode, run: () => void) => (
    <button
      type="button"
      className={'rt-btn' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={run}
    >
      {icon}
    </button>
  )

  return createPortal(
    <div
      ref={ref}
      className="sel-toolbar"
      role="toolbar"
      aria-label={mode === 'format' || mode === 'read' ? 'Действия с выделенным' : 'Ссылка'}
      onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault() }}
    >
      {mode === 'read' ? (
        <button type="button" className="rt-btn rt-text" onClick={onComment}>
          <MessageSquarePlus size={14} />Комментировать
        </button>
      ) : mode === 'edit' ? (
        <form className="sel-link-form" noValidate onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); applyLink() }}>
          <input
            autoFocus
            type="url"
            className={error ? 'bad' : ''}
            aria-label="Адрес ссылки"
            aria-invalid={error}
            placeholder="Вставьте адрес"
            value={linkInput ?? ''}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => { setLinkInput(e.target.value); setError(false) }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              closeLink(true)
            }}
          />
          <button type="submit" className="rt-btn" aria-label="Сохранить ссылку" title="Сохранить (Enter)"><Check size={14} /></button>
          {error && <span className="sel-link-error" role="alert">Проверьте адрес, например site.ru</span>}
        </form>
      ) : mode === 'link' ? (
        <>
          <a className="sel-link-url" href={s.href} target="_blank" rel="noopener noreferrer" title={s.href}>
            <ExternalLink size={13} /><span>{s.href.replace(/^(https?:\/\/|mailto:|tel:)/, '')}</span>
          </a>
          {mark(false, 'Изменить ссылку (Ctrl+K)', <Pencil size={13} />, openLink)}
          {mark(false, 'Убрать ссылку', <Unlink size={14} />, () => editor.chain().focus().extendMarkRange('link').unsetLink().setTextSelection(s.from).run())}
        </>
      ) : (
        <>
          <StyleMenu editor={editor} />
          <span className="rt-sep" />
          {mark(s.bold, 'Жирный (Ctrl+B)', <Bold size={14} />, () => editor.chain().focus().toggleBold().run())}
          {mark(s.italic, 'Курсив (Ctrl+I)', <Italic size={14} />, () => editor.chain().focus().toggleItalic().run())}
          {mark(s.strike, 'Зачёркнутый', <Strikethrough size={14} />, () => editor.chain().focus().toggleStrike().run())}
          {mark(s.code, 'Код', <Code size={14} />, () => editor.chain().focus().toggleCode().run())}
          <TextColorButton editor={editor} />
          <span className="rt-sep" />
          {mark(!!s.href, 'Ссылка (Ctrl+K)', <Link2 size={14} />, openLink)}
          <button type="button" className="rt-btn rt-text" title="Создать задачу из выделенного текста" aria-label="Создать задачу из выделенного текста" onClick={onCreateTask}>
            <CheckSquare size={14} />Задача
          </button>
          {onComment && mark(false, 'Комментировать', <MessageSquarePlus size={14} />, onComment)}
        </>
      )}
    </div>,
    document.body,
  )
}
