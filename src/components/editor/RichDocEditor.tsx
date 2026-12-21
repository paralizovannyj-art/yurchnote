import {
  useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Placeholder, TrailingNode } from '@tiptap/extensions'
import {
  Bold, CheckSquare, Code, Heading1, Heading2, Heading3, ImagePlus, Italic,
  Link2, List, ListOrdered, Minus, Plus, Quote, Strikethrough, Type,
} from 'lucide-react'
import { api } from '../../data'
import { useStore } from '../../store'
import { prio } from '../ui'
import { createTask } from '../../lib/tasks'
import { DocImage, TaskRefNode } from './extensions'
import { docToMarkdown, markdownToDoc } from './markdownCodec'

export interface DocHeading {
  id: string
  level: number
  text: string
  pos: number
}

export interface RichEditorHandle {
  focus(): void
  scrollToPos(pos: number): void
  clear(): void
}

const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif'

function cleanAlt(file: File): string {
  const base = file.name ? file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim() : ''
  return base || 'скриншот'
}

type PopupState =
  | { kind: 'slash'; from: number; to: number; query: string; left: number; top: number }
  | { kind: 'wiki'; from: number; to: number; query: string; left: number; top: number }

interface SlashCommand {
  id: string
  label: string
  hint: string
  keywords: string
  icon: React.ReactNode
  run: (editor: Editor) => void
}

function detectTrigger(editor: Editor, allowSlash: boolean): PopupState | null {
  if (!editor.isEditable || !editor.state.selection.empty) return null
  const { $from } = editor.state.selection
  const parentText = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC')
  const blockStart = $from.start()

  // Check [[ task link trigger
  const lastWiki = parentText.lastIndexOf('[[')
  if (lastWiki >= 0) {
    const query = parentText.slice(lastWiki + 2)
    if (!query.includes(']]') && !query.includes('\uFFFC')) {
      const coords = editor.view.coordsAtPos($from.pos)
      return {
        kind: 'wiki',
        from: blockStart + lastWiki,
        to: $from.pos,
        query,
        left: Math.min(coords.left, window.innerWidth - 290),
        top: Math.min(coords.bottom + 6, window.innerHeight - 280),
      }
    }
  }

  // Check / slash command trigger
  if (allowSlash) {
    const slashMatch = parentText.match(/(?:^|\s)\/([^\s/]*)$/)
    if (slashMatch) {
      const query = slashMatch[1]
      const slashIndex = parentText.length - query.length - 1
      const coords = editor.view.coordsAtPos($from.pos)
      return {
        kind: 'slash',
        from: blockStart + slashIndex,
        to: $from.pos,
        query,
        left: Math.min(coords.left, window.innerWidth - 270),
        top: Math.min(coords.bottom + 6, window.innerHeight - 320),
      }
    }
  }

  return null
}

function extractHeadings(editor: Editor): DocHeading[] {
  const out: DocHeading[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      const text = node.textContent.trim()
      if (text) out.push({ id: `h-${pos}`, level: Number(node.attrs.level ?? 1), text, pos })
    }
  })
  return out
}

export function RichDocEditor({
  value,
  onChange,
  onUploadingChange,
  onHeadingsChange,
  onSubmitShortcut,
  editable = true,
  placeholder = 'Начните писать… Введите «/» для блоков или Ctrl+V, чтобы вставить фото прямо в текст',
  variant = 'document',
  editorApiRef,
}: {
  value: string
  onChange?: (md: string) => void
  onUploadingChange?: (uploading: boolean) => void
  onHeadingsChange?: (headings: DocHeading[]) => void
  onSubmitShortcut?: () => void
  editable?: boolean
  placeholder?: string
  variant?: 'document' | 'field' | 'comment'
  editorApiRef?: MutableRefObject<RichEditorHandle | null>
}) {
  const tasks = useStore((s) => s.tasks)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const lastEmittedRef = useRef<string>(value)
  const uploadingCountRef = useRef(0)
  const popupRef = useRef<PopupState | null>(null)
  const [popup, setPopup] = useState<PopupState | null>(null)
  const [menuIdx, setMenuIdx] = useState(0)
  const menuIdxRef = useRef(0)
  menuIdxRef.current = menuIdx
  popupRef.current = popup

  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onUploadingRef = useRef(onUploadingChange)
  onUploadingRef.current = onUploadingChange
  const onHeadingsRef = useRef(onHeadingsChange)
  onHeadingsRef.current = onHeadingsChange
  const onSubmitRef = useRef(onSubmitShortcut)
  onSubmitRef.current = onSubmitShortcut

  const allowSlash = variant !== 'comment'
  const showToolbar = editable && variant !== 'comment'

  const uploadInlineFiles = useCallback(async (ed: Editor, files: File[], insertPos?: number) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (imgs.length === 0) return

    for (const file of imgs) {
      const uploadId = crypto.randomUUID()
      const blobUrl = URL.createObjectURL(file)
      const alt = cleanAlt(file)

      const nodeSpec = {
        type: 'docImage',
        attrs: { src: blobUrl, alt, width: null, uploading: true, uploadId },
      }

      if (insertPos !== undefined) {
        ed.chain().focus().insertContentAt(insertPos, nodeSpec).run()
      } else {
        ed.chain().focus().insertContent(nodeSpec).run()
      }

      uploadingCountRef.current += 1
      onUploadingRef.current?.(true)

      try {
        const remoteUrl = await api.uploadImage(file)
        if (!ed.isDestroyed) {
          let foundPos: number | null = null
          ed.state.doc.descendants((n, pos) => {
            if (n.type.name === 'docImage' && n.attrs.uploadId === uploadId) {
              foundPos = pos
              return false
            }
            return true
          })
          if (foundPos !== null) {
            const tr = ed.state.tr
              .setNodeMarkup(foundPos, undefined, {
                ...ed.state.doc.nodeAt(foundPos)?.attrs,
                src: remoteUrl,
                uploading: false,
                uploadId: null,
              })
              .setMeta('addToHistory', false)
            ed.view.dispatch(tr)
            const md = docToMarkdown(ed.getJSON())
            lastEmittedRef.current = md
            onChangeRef.current?.(md)
          }
        }
      } catch (err) {
        if (!ed.isDestroyed) {
          let foundPos: number | null = null
          ed.state.doc.descendants((n, pos) => {
            if (n.type.name === 'docImage' && n.attrs.uploadId === uploadId) {
              foundPos = pos
              return false
            }
            return true
          })
          if (foundPos !== null) {
            const node = ed.state.doc.nodeAt(foundPos)
            if (node) {
              const tr = ed.state.tr.delete(foundPos, foundPos + node.nodeSize).setMeta('addToHistory', false)
              ed.view.dispatch(tr)
            }
          }
        }
        useStore.getState().toast('Не удалось загрузить изображение: ' + (err as Error).message)
      } finally {
        uploadingCountRef.current = Math.max(0, uploadingCountRef.current - 1)
        onUploadingRef.current?.(uploadingCountRef.current > 0)
        setTimeout(() => URL.revokeObjectURL(blobUrl), 1500)
      }
    }
  }, [])

  const slashCommands = useMemo<SlashCommand[]>(() => [
    { id: 'p', label: 'Текст', hint: 'Обычный абзац', keywords: 'текст абзац text p', icon: <Type size={14} />, run: (ed) => ed.chain().focus().setParagraph().run() },
    { id: 'h1', label: 'Заголовок 1', hint: 'Крупный раздел', keywords: 'заголовок h1 1 title', icon: <Heading1 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
    { id: 'h2', label: 'Заголовок 2', hint: 'Подраздел', keywords: 'заголовок h2 2', icon: <Heading2 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
    { id: 'h3', label: 'Заголовок 3', hint: 'Мелкий заголовок', keywords: 'заголовок h3 3', icon: <Heading3 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
    { id: 'task', label: 'Чек-лист', hint: 'Список с галочками', keywords: 'чек лист задачи todo check', icon: <CheckSquare size={14} />, run: (ed) => ed.chain().focus().toggleTaskList().run() },
    { id: 'ul', label: 'Маркированный список', hint: 'Пункты с точками', keywords: 'список буллит list ul', icon: <List size={14} />, run: (ed) => ed.chain().focus().toggleBulletList().run() },
    { id: 'ol', label: 'Нумерованный список', hint: '1. 2. 3.', keywords: 'нумерованный список 1 ol', icon: <ListOrdered size={14} />, run: (ed) => ed.chain().focus().toggleOrderedList().run() },
    { id: 'quote', label: 'Врезка / Цитата', hint: 'Выделить важную мысль', keywords: 'врезка цитата callout quote', icon: <Quote size={14} />, run: (ed) => ed.chain().focus().toggleBlockquote().run() },
    { id: 'code', label: 'Блок кода', hint: 'Фрагмент кода или формула', keywords: 'код code', icon: <Code size={14} />, run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
    { id: 'img', label: 'Фото / GIF в текст', hint: 'Вставить прямо в это место', keywords: 'фото картинка скрин изображение gif img', icon: <ImagePlus size={14} />, run: () => fileInputRef.current?.click() },
    {
      id: 'wiki',
      label: 'Ссылка на задачу',
      hint: 'Упомянуть задачу с доски',
      keywords: 'задача ссылка task wiki',
      icon: <Link2 size={14} />,
      run: (ed) => { ed.chain().focus().insertContent('[[').run() },
    },
    { id: 'hr', label: 'Разделитель', hint: 'Горизонтальная линия', keywords: 'линия разделитель hr', icon: <Minus size={14} />, run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  ], [])

  const filteredSlash = useMemo(() => {
    if (popup?.kind !== 'slash') return []
    const q = popup.query.trim().toLowerCase()
    if (!q) return slashCommands
    return slashCommands.filter((c) => c.label.toLowerCase().includes(q) || c.keywords.includes(q))
  }, [popup, slashCommands])

  const filteredWiki = useMemo(() => {
    if (popup?.kind !== 'wiki') return []
    const q = popup.query.trim().toLowerCase()
    return tasks.filter((t) => !q || t.title.toLowerCase().includes(q)).slice(0, 7)
  }, [popup, tasks])

  const filteredSlashRef = useRef(filteredSlash)
  filteredSlashRef.current = filteredSlash
  const filteredWikiRef = useRef(filteredWiki)
  filteredWikiRef.current = filteredWiki

  const applySlashRef = useRef<(ed: Editor, cmd: SlashCommand) => void>(() => {})
  const applyWikiRef = useRef<(ed: Editor, title: string, createIfMissing?: boolean) => void>(() => {})

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: !editable, autolink: true },
        underline: false,
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
      TrailingNode,
      DocImage,
      TaskRefNode,
    ],
    content: markdownToDoc(value),
    editable,
    editorProps: {
      attributes: {
        class: `rich-prosemirror variant-${variant}`,
      },
      handlePaste(view, event) {
        if (!view.editable) return false
        const items = Array.from(event.clipboardData?.items ?? [])
        const files: File[] = []
        for (const item of items) {
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const f = item.getAsFile()
            if (f) files.push(f)
          }
        }
        if (files.length === 0) return false
        event.preventDefault()
        if (editorRef.current) void uploadInlineFiles(editorRef.current, files)
        return true
      },
      handleDrop(view, event, _slice, moved) {
        if (moved || !view.editable) return false
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
        if (files.length === 0) return false
        event.preventDefault()
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (editorRef.current) void uploadInlineFiles(editorRef.current, files, coords?.pos)
        return true
      },
      handleKeyDown(_view, event) {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && onSubmitRef.current) {
          event.preventDefault()
          onSubmitRef.current()
          return true
        }
        const curPopup = popupRef.current
        if (!curPopup || !editorRef.current) return false

        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setPopup(null)
          return true
        }

        if (curPopup.kind === 'slash') {
          const list = filteredSlashRef.current
          if (list.length === 0) return false
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setMenuIdx((i) => (i + 1) % list.length)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setMenuIdx((i) => (i - 1 + list.length) % list.length)
            return true
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            const chosen = list[Math.min(menuIdxRef.current, list.length - 1)]
            if (chosen) applySlashRef.current(editorRef.current, chosen)
            return true
          }
        }

        if (curPopup.kind === 'wiki') {
          const list = filteredWikiRef.current
          const q = curPopup.query.trim()
          const hasCreate = q.length > 0 && !list.some((t) => t.title.toLowerCase() === q.toLowerCase())
          const total = list.length + (hasCreate ? 1 : 0)
          if (total === 0) return false
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setMenuIdx((i) => (i + 1) % total)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setMenuIdx((i) => (i - 1 + total) % total)
            return true
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            if (menuIdxRef.current < list.length) {
              applyWikiRef.current(editorRef.current, list[menuIdxRef.current].title)
            } else if (hasCreate) {
              applyWikiRef.current(editorRef.current, q, true)
            }
            return true
          }
        }

        return false
      },
    },
    onUpdate({ editor: ed }) {
      const md = docToMarkdown(ed.getJSON())
      lastEmittedRef.current = md
      onChangeRef.current?.(md)
      onHeadingsRef.current?.(extractHeadings(ed))
      const trig = detectTrigger(ed, allowSlash)
      setPopup(trig)
      if (trig) setMenuIdx(0)
    },
    onSelectionUpdate({ editor: ed }) {
      const trig = detectTrigger(ed, allowSlash)
      setPopup(trig)
      if (trig) setMenuIdx(0)
    },
    onCreate({ editor: ed }) {
      onHeadingsRef.current?.(extractHeadings(ed))
    },
  })

  const editorRef = useRef<Editor | null>(null)
  editorRef.current = editor

  applySlashRef.current = (ed, cmd) => {
    const cur = popupRef.current
    if (cur) ed.chain().focus().deleteRange({ from: cur.from, to: cur.to }).run()
    setPopup(null)
    cmd.run(ed)
  }

  applyWikiRef.current = (ed, title, createIfMissing) => {
    const cur = popupRef.current
    let finalTitle = title
    if (createIfMissing) {
      const t = createTask(title)
      if (t) finalTitle = t.title
    }
    if (cur) {
      ed.chain()
        .focus()
        .deleteRange({ from: cur.from, to: cur.to })
        .insertContent([
          { type: 'taskRef', attrs: { title: finalTitle } },
          { type: 'text', text: ' ' },
        ])
        .run()
    }
    setPopup(null)
  }

  useEffect(() => {
    if (!editor) return
    editor.setEditable(editable)
    if (!editable) setPopup(null)
  }, [editor, editable])

  useEffect(() => {
    if (!editor || uploadingCountRef.current > 0 || editor.isFocused) return
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value
      editor.commands.setContent(markdownToDoc(value), { emitUpdate: false })
      onHeadingsRef.current?.(extractHeadings(editor))
    }
  }, [editor, value])

  useEffect(() => {
    if (!editorApiRef) return
    editorApiRef.current = editor
      ? {
          focus: () => editor.commands.focus(),
          scrollToPos: (pos: number) => {
            try {
              const dom = editor.view.nodeDOM(pos) as HTMLElement | null
              dom?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            } catch { /* ignore */ }
          },
          clear: () => {
            lastEmittedRef.current = ''
            editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }, { emitUpdate: false })
          },
        }
      : null
  }, [editor, editorApiRef])

  useEffect(() => {
    if (!popup) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('.slash-menu')) return
      setPopup(null)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [popup])

  if (!editor) return null

  return (
    <div className={`rich-editor variant-${variant}` + (!editable ? ' readonly' : '')}>
      {showToolbar && (
        <div className="rich-toolbar">
          <button type="button" className={'rt-btn' + (editor.isActive('heading', { level: 1 }) ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleHeading({ level: 1 }).run() }} title="Заголовок 1">
            <Heading1 size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('heading', { level: 2 }) ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleHeading({ level: 2 }).run() }} title="Заголовок 2">
            <Heading2 size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('heading', { level: 3 }) ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleHeading({ level: 3 }).run() }} title="Заголовок 3">
            <Heading3 size={14} />
          </button>
          <span className="rt-sep" />
          <button type="button" className={'rt-btn' + (editor.isActive('bold') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleBold().run() }} title="Жирный (Ctrl+B)">
            <Bold size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('italic') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleItalic().run() }} title="Курсив (Ctrl+I)">
            <Italic size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('strike') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleStrike().run() }} title="Зачёркнутый">
            <Strikethrough size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('code') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleCode().run() }} title="Код">
            <Code size={14} />
          </button>
          <span className="rt-sep" />
          <button type="button" className={'rt-btn' + (editor.isActive('taskList') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleTaskList().run() }} title="Чек-лист">
            <CheckSquare size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('bulletList') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleBulletList().run() }} title="Маркированный список">
            <List size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('orderedList') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleOrderedList().run() }} title="Нумерованный список">
            <ListOrdered size={14} />
          </button>
          <button type="button" className={'rt-btn' + (editor.isActive('blockquote') ? ' on' : '')} onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleBlockquote().run() }} title="Врезка / Цитата">
            <Quote size={14} />
          </button>
          <button type="button" className="rt-btn" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().setHorizontalRule().run() }} title="Разделитель">
            <Minus size={14} />
          </button>
          <span className="rt-sep" />
          <button type="button" className="rt-btn" onMouseDown={(e) => { e.preventDefault(); fileInputRef.current?.click() }} title="Вставить фото прямо в текст (также Ctrl+V)">
            <ImagePlus size={14} />
          </button>
          <button type="button" className="rt-btn" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().insertContent('[[').run() }} title="Упомянуть задачу с доски ([[)">
            <Link2 size={14} />
          </button>
        </div>
      )}

      <EditorContent editor={editor} />

      <input
        ref={fileInputRef}
        type="file"
        accept={IMAGE_ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0 && editor) void uploadInlineFiles(editor, files)
        }}
      />

      {popup?.kind === 'slash' && filteredSlash.length > 0 && createPortal(
        <div className="slash-menu glass" style={{ left: popup.left, top: popup.top }}>
          <div className="slash-head">Блоки</div>
          {filteredSlash.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              className={'slash-item' + (idx === menuIdx ? ' on' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                applySlashRef.current(editor, cmd)
              }}
            >
              <span className="slash-ic">{cmd.icon}</span>
              <span className="slash-meta">
                <span className="slash-label">{cmd.label}</span>
                <span className="slash-hint">{cmd.hint}</span>
              </span>
            </button>
          ))}
        </div>,
        document.body,
      )}

      {popup?.kind === 'wiki' && createPortal(
        <div className="slash-menu glass" style={{ left: popup.left, top: popup.top }}>
          <div className="slash-head">Ссылка на задачу</div>
          {filteredWiki.map((t, idx) => (
            <button
              key={t.id}
              type="button"
              className={'slash-item' + (idx === menuIdx ? ' on' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                applyWikiRef.current(editor, t.title)
              }}
            >
              <span className="dot" style={{ background: prio(t.priority).color }} />
              <span className="slash-label">{t.title}</span>
            </button>
          ))}
          {popup.query.trim() && !filteredWiki.some((t) => t.title.toLowerCase() === popup.query.trim().toLowerCase()) && (
            <button
              type="button"
              className={'slash-item create' + (menuIdx === filteredWiki.length ? ' on' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                applyWikiRef.current(editor, popup.query.trim(), true)
              }}
            >
              <Plus size={14} />
              <span className="slash-label">Создать «{popup.query.trim()}»</span>
            </button>
          )}
          {filteredWiki.length === 0 && !popup.query.trim() && (
            <div className="muted" style={{ padding: '6px 10px', fontSize: 12 }}>Начните вводить название задачи…</div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
