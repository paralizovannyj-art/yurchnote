import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  DndContext, DragOverlay, PointerSensor, closestCenter, pointerWithin,
  useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDown, ArrowUp, Bold, Check, CheckSquare, ChevronDown, ChevronRight, Copy,
  FolderPlus, GripVertical, Heading2, ImagePlus, Link2, MoreHorizontal,
  PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Search, Trash2,
} from 'lucide-react'
import { useStore, byPos } from '../../store'
import { ConfirmDialog, EmptyState, MarkdownView, prio, toggleMarkdownCheckbox, useEsc } from '../../components/ui'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import { createTask } from '../../lib/tasks'
import { useMediaEditor } from '../../lib/imageUpload'
import { DeleteFolderModal, FolderModal } from './FolderModal'
import type { Note, NoteFolder } from '../../data/types'

type ViewMode = 'edit' | 'split' | 'preview'
type SidebarCtx =
  | { kind: 'folder'; folderId: string; x: number; y: number }
  | { kind: 'note'; noteId: string; x: number; y: number }

function getInitialMode(): ViewMode {
  const saved = localStorage.getItem('notes-view-mode')
  if (saved === 'edit' || saved === 'split' || saved === 'preview') return saved
  return typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'split' : 'edit'
}

function detectWikiTrigger(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor)
  const lastOpen = before.lastIndexOf('[[')
  if (lastOpen < 0) return null
  const afterOpen = before.slice(lastOpen + 2)
  if (afterOpen.includes(']]') || afterOpen.includes('\n')) return null
  return { start: lastOpen, query: afterOpen }
}

function DraggableNoteItem({
  note,
  active,
  showPin,
  onSelect,
  onContext,
}: {
  note: Note
  active: boolean
  showPin?: boolean
  onSelect: () => void
  onContext: (x: number, y: number) => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: 'note:' + note.id })
  return (
    <div
      ref={setNodeRef}
      className={'note-item' + (active ? ' active' : '') + (isDragging ? ' dragging' : '')}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onContext(e.clientX, e.clientY)
      }}
      {...attributes}
      {...listeners}
    >
      <span>{note.icon}</span>
      <span className="nt">{note.title}</span>
      {showPin && <Pin size={12} />}
    </div>
  )
}

function SortableFolderGroup({
  folder,
  items,
  isCollapsed,
  currentId,
  isDraggingNote,
  onToggle,
  onCreateNote,
  onSelectNote,
  onFolderMenu,
  onNoteMenu,
  onEditFolder,
}: {
  folder: NoteFolder
  items: Note[]
  isCollapsed: boolean
  currentId?: string
  isDraggingNote: boolean
  onToggle: () => void
  onCreateNote: () => void
  onSelectNote: (id: string) => void
  onFolderMenu: (x: number, y: number) => void
  onNoteMenu: (noteId: string, x: number, y: number) => void
  onEditFolder: () => void
}) {
  const { attributes, listeners, setNodeRef: setSortRef, transform, transition, isDragging } = useSortable({ id: 'folder:' + folder.id })
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: 'drop-folder:' + folder.id, disabled: !isDraggingNote })

  return (
    <div
      ref={setSortRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={'folder-group' + (isDragging ? ' dragging' : '') + (isOver ? ' drop-over' : '')}
    >
      <div ref={setDropRef} className="folder-drop-zone">
        <div
          className="folder-head"
          onClick={onToggle}
          onDoubleClick={(e) => { e.stopPropagation(); onEditFolder() }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onFolderMenu(e.clientX, e.clientY)
          }}
        >
          <button
            type="button"
            className="folder-grip"
            title="Перетащить папку"
            onClick={(e) => e.stopPropagation()}
            {...attributes}
            {...listeners}
          >
            <GripVertical size={11} />
          </button>
          {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          <span className="folder-icon">{folder.icon}</span>
          <span className="dot" style={{ background: folder.color, width: 6, height: 6 }} />
          <span className="folder-name">{folder.name}</span>
          <span className="folder-cnt">{items.length}</span>
          <div className="folder-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="icon-btn sm"
              onClick={onCreateNote}
              title={`Новая заметка в «${folder.name}»`}
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                onFolderMenu(r.right, r.bottom + 4)
              }}
              title="Управление папкой"
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        </div>

        {!isCollapsed && (
          items.length > 0 ? (
            items.map((n) => (
              <DraggableNoteItem
                key={n.id}
                note={n}
                active={currentId === n.id}
                onSelect={() => onSelectNote(n.id)}
                onContext={(x, y) => onNoteMenu(n.id, x, y)}
              />
            ))
          ) : (
            <button type="button" className="folder-empty" onClick={onCreateNote}>
              <Plus size={12} />Пусто — создать заметку
            </button>
          )
        )}
      </div>
    </div>
  )
}

function DropSection({
  id,
  disabled,
  children,
}: {
  id: string
  disabled: boolean
  children: (isOver: boolean) => React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled })
  return <div ref={setNodeRef} className={'folder-group' + (isOver ? ' drop-over' : '')}>{children(isOver)}</div>
}

function SidebarContextMenu({
  ctx,
  folders,
  allCollapsed,
  onClose,
  onCreateNoteInFolder,
  onEditFolder,
  onMoveFolder,
  onToggleCollapseAll,
  onDeleteFolder,
  onNewFolderForNote,
  onDuplicateNote,
}: {
  ctx: SidebarCtx
  folders: NoteFolder[]
  allCollapsed: boolean
  onClose: () => void
  onCreateNoteInFolder: (folderId: string) => void
  onEditFolder: (folder: NoteFolder) => void
  onMoveFolder: (folderId: string, dir: -1 | 1) => void
  onToggleCollapseAll: () => void
  onDeleteFolder: (folder: NoteFolder) => void
  onNewFolderForNote: (noteId: string) => void
  onDuplicateNote: (note: Note) => void
}) {
  const { notes, patch, del, me } = useStore()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: ctx.x, top: ctx.y })
  const [confirmDel, setConfirmDel] = useState(false)

  useEsc(onClose)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const pad = 12
    const left = Math.max(pad, Math.min(ctx.x, window.innerWidth - el.offsetWidth - pad))
    const top = Math.max(pad, Math.min(ctx.y, window.innerHeight - el.offsetHeight - pad))
    setPos({ left, top })
  }, [ctx.x, ctx.y])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onScroll = () => onClose()
    const onResize = () => onClose()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [onClose])

  if (ctx.kind === 'folder') {
    const folder = folders.find((f) => f.id === ctx.folderId)
    if (!folder) return null
    const idx = folders.findIndex((f) => f.id === folder.id)

    return (
      <div ref={ref} className="ctx-menu glass" role="menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
        <button type="button" className="ctx-item" role="menuitem" onClick={() => { onCreateNoteInFolder(folder.id); onClose() }}>
          <Plus size={14} /><span>Новая заметка в папке</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" onClick={() => { onEditFolder(folder); onClose() }}>
          <Pencil size={14} /><span>Изменить папку…</span>
        </button>
        <div className="ctx-sep" />
        <button type="button" className="ctx-item" role="menuitem" disabled={idx <= 0} onClick={() => { onMoveFolder(folder.id, -1); onClose() }}>
          <ArrowUp size={14} /><span>Переместить выше</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" disabled={idx >= folders.length - 1} onClick={() => { onMoveFolder(folder.id, 1); onClose() }}>
          <ArrowDown size={14} /><span>Переместить ниже</span>
        </button>
        <button type="button" className="ctx-item" role="menuitem" onClick={() => { onToggleCollapseAll(); onClose() }}>
          {allCollapsed ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{allCollapsed ? 'Развернуть все папки' : 'Свернуть все папки'}</span>
        </button>
        <div className="ctx-sep" />
        <button type="button" className="ctx-item danger" role="menuitem" onClick={() => { onDeleteFolder(folder); onClose() }}>
          <Trash2 size={14} /><span>Удалить папку</span>
        </button>
      </div>
    )
  }

  const note = notes.find((n) => n.id === ctx.noteId)
  if (!note) return null

  const moveNoteTo = (folderId: string | null) => {
    const f = folders.find((x) => x.id === folderId)
    patch('notes', note.id, {
      folder_id: folderId,
      folder: f?.name ?? '',
      updated_at: new Date().toISOString(),
      updated_by: me?.id ?? null,
    })
    onClose()
  }

  return (
    <div ref={ref} className="ctx-menu glass" role="menu" style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}>
      <button
        type="button"
        className="ctx-item"
        role="menuitem"
        onClick={() => { patch('notes', note.id, { pinned: !note.pinned }); onClose() }}
      >
        {note.pinned ? <PinOff size={14} /> : <Pin size={14} />}
        <span>{note.pinned ? 'Открепить' : 'Закрепить'}</span>
      </button>
      <button type="button" className="ctx-item" role="menuitem" onClick={() => { onDuplicateNote(note); onClose() }}>
        <Copy size={14} /><span>Дублировать заметку</span>
      </button>
      <div className="ctx-sep" />
      <div className="ctx-section">
        <span className="ctx-label">Переместить в папку</span>
        {folders.map((f) => (
          <button key={f.id} type="button" className="ctx-item" role="menuitem" onClick={() => moveNoteTo(f.id)}>
            <span>{f.icon}</span>
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
            {note.folder_id === f.id && <Check size={13} />}
          </button>
        ))}
        <button type="button" className="ctx-item" role="menuitem" onClick={() => moveNoteTo(null)}>
          <span>📄</span>
          <span style={{ flex: 1 }}>Без папки</span>
          {!note.folder_id && <Check size={13} />}
        </button>
        <button type="button" className="ctx-item" role="menuitem" onClick={() => { onNewFolderForNote(note.id); onClose() }}>
          <FolderPlus size={14} /><span>Новая папка…</span>
        </button>
      </div>
      <div className="ctx-sep" />
      <button
        type="button"
        className={'ctx-item danger' + (confirmDel ? ' confirming' : '')}
        role="menuitem"
        onClick={() => {
          if (!confirmDel) { setConfirmDel(true); return }
          del('notes', note.id)
          onClose()
        }}
      >
        <Trash2 size={14} />
        <span>{confirmDel ? 'Точно удалить? Нажмите ещё раз' : 'Удалить заметку'}</span>
      </button>
    </div>
  )
}

function Editor({
  note,
  folders,
  listHidden,
  onToggleList,
  onCreateFolderForNote,
}: {
  note: Note
  folders: NoteFolder[]
  listHidden: boolean
  onToggleList: () => void
  onCreateFolderForNote: (noteId: string) => void
}) {
  const { patch, del, profiles, tasks, me } = useStore()
  const [title, setTitle] = useState(note.title)
  const [icon, setIcon] = useState(note.icon)
  const [mode, setMode] = useState<ViewMode>(getInitialMode)
  const [wiki, setWiki] = useState<{ start: number; end: number; query: string } | null>(null)
  const [wikiIdx, setWikiIdx] = useState(0)
  const [confirm, setConfirm] = useState(false)

  const iconRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const bodyMedia = useMediaEditor(note.content, contentRef)
  const deletedRef = useRef(false)
  const latestRef = useRef({ title, content: bodyMedia.serialized, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null })
  latestRef.current = { title, content: bodyMedia.serialized, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null }

  useEffect(() => { if (document.activeElement !== titleRef.current) setTitle(note.title) }, [note.title])
  useEffect(() => { if (document.activeElement !== iconRef.current) setIcon(note.icon) }, [note.icon])

  const changeMode = (m: ViewMode) => {
    setMode(m)
    localStorage.setItem('notes-view-mode', m)
  }

  const dirty = title !== note.title || bodyMedia.serialized !== note.content || icon !== note.icon

  const flush = () => {
    if (deletedRef.current) return
    const cur = latestRef.current
    const cleanTitle = cur.title.trim() || 'Без названия'
    const cleanIcon = cur.icon || '📄'
    if (cleanTitle !== cur.noteTitle || cur.content !== cur.noteContent || cleanIcon !== cur.noteIcon) {
      patch('notes', note.id, {
        title: cleanTitle,
        content: cur.content,
        icon: cleanIcon,
        updated_at: new Date().toISOString(),
        updated_by: cur.meId,
      })
    }
  }

  useEffect(() => {
    if (!dirty || bodyMedia.uploading) return
    const h = setTimeout(flush, 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, bodyMedia.serialized, bodyMedia.uploading, icon])

  useEffect(() => {
    return () => flush()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id])

  const updateWiki = (text: string, cursor: number) => {
    const hit = detectWikiTrigger(text, cursor)
    if (hit) {
      setWiki({ start: hit.start, end: cursor, query: hit.query })
      setWikiIdx(0)
    } else {
      setWiki(null)
    }
  }

  const wikiMatches = useMemo(() => {
    if (!wiki) return []
    const q = wiki.query.trim().toLowerCase()
    return tasks
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .slice(0, 7)
  }, [wiki, tasks])

  const insertWikiTask = (taskTitle: string) => {
    if (!wiki) return
    const before = bodyMedia.text.slice(0, wiki.start)
    const after = bodyMedia.text.slice(wiki.end)
    const suffix = after.startsWith(']]') ? after.slice(2) : after
    const inserted = `[[${taskTitle}]]`
    const next = before + inserted + suffix
    const nextCursor = before.length + inserted.length
    bodyMedia.setText(next)
    setWiki(null)
    requestAnimationFrame(() => {
      if (contentRef.current) {
        contentRef.current.focus()
        contentRef.current.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  const createAndInsertTask = () => {
    if (!wiki || !wiki.query.trim()) return
    const t = createTask(wiki.query.trim())
    insertWikiTask(t ? t.title : wiki.query.trim())
  }

  const insertSnippet = (beforeText: string, afterText = '', triggerWiki = false) => {
    const el = contentRef.current
    if (!el) {
      bodyMedia.setText((c) => c + beforeText + afterText)
      return
    }
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = bodyMedia.text.slice(start, end)
    const next = bodyMedia.text.slice(0, start) + beforeText + selected + afterText + bodyMedia.text.slice(end)
    const caret = start + beforeText.length + selected.length
    bodyMedia.setText(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(caret, caret)
      if (triggerWiki) updateWiki(next, caret)
    })
  }

  const onEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (wiki) {
      const hasCreate = wiki.query.trim().length > 0 && !wikiMatches.some((t) => t.title.toLowerCase() === wiki.query.trim().toLowerCase())
      const total = wikiMatches.length + (hasCreate ? 1 : 0)
      if (e.key === 'ArrowDown' && total > 0) {
        e.preventDefault()
        setWikiIdx((i) => (i + 1) % total)
        return
      }
      if (e.key === 'ArrowUp' && total > 0) {
        e.preventDefault()
        setWikiIdx((i) => (i - 1 + total) % total)
        return
      }
      if (e.key === 'Enter' && total > 0) {
        e.preventDefault()
        if (wikiIdx < wikiMatches.length) insertWikiTask(wikiMatches[wikiIdx].title)
        else createAndInsertTask()
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setWiki(null)
        return
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const el = e.currentTarget
      const pos = el.selectionStart
      if (pos !== el.selectionEnd) return
      const lineStart = bodyMedia.text.lastIndexOf('\n', pos - 1) + 1
      const currentLine = bodyMedia.text.slice(lineStart, pos)
      const emptyCb = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s*$/)
      if (emptyCb) {
        e.preventDefault()
        const next = bodyMedia.text.slice(0, lineStart) + bodyMedia.text.slice(pos)
        bodyMedia.setText(next)
        requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart))
        return
      }
      const cbLine = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s+.+/)
      if (cbLine) {
        e.preventDefault()
        const ins = `\n${cbLine[1]}[ ] `
        const next = bodyMedia.text.slice(0, pos) + ins + bodyMedia.text.slice(pos)
        const nextPos = pos + ins.length
        bodyMedia.setText(next)
        requestAnimationFrame(() => el.setSelectionRange(nextPos, nextPos))
      }
    }
  }

  const handleToggleCheckbox = (lineIndex: number) => {
    const next = toggleMarkdownCheckbox(bodyMedia.serialized, lineIndex)
    if (next === bodyMedia.serialized) return
    bodyMedia.replaceFromMarkdown(next)
    patch('notes', note.id, {
      content: next,
      updated_at: new Date().toISOString(),
      updated_by: me?.id ?? null,
    })
  }

  const who = profiles.find((p) => p.id === note.updated_by)
  const validFolderId = folders.some((f) => f.id === note.folder_id) ? note.folder_id! : ''
  const showEditor = mode === 'edit' || mode === 'split'
  const showPreview = mode === 'preview' || mode === 'split'

  return (
    <div className="note-editor">
      <div className="note-head">
        <button
          type="button"
          className="icon-btn sm"
          onClick={onToggleList}
          title={listHidden ? 'Показать список заметок' : 'Скрыть список заметок'}
        >
          {listHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <input ref={iconRef} className="icon-input" value={icon} maxLength={4} onChange={(e) => setIcon(e.target.value)} />
        <input ref={titleRef} className="title-input" placeholder="Без названия" value={title} onChange={(e) => setTitle(e.target.value)} />

        <select
          className="select inline note-folder-sel"
          value={validFolderId}
          onChange={(e) => {
            if (e.target.value === '__new__') { onCreateFolderForNote(note.id); return }
            const nextId = e.target.value || null
            const nextFolder = folders.find((f) => f.id === nextId)
            patch('notes', note.id, {
              folder_id: nextId,
              folder: nextFolder?.name ?? '',
              updated_at: new Date().toISOString(),
              updated_by: me?.id ?? null,
            })
          }}
          title="Папка заметки"
        >
          <option value="">📄 Без папки</option>
          {folders.map((f) => <option key={f.id} value={f.id}>{f.icon} {f.name}</option>)}
          <option value="__new__">+ Новая папка…</option>
        </select>

        <div className="seg">
          <button type="button" className={mode === 'edit' ? 'on' : ''} onClick={() => changeMode('edit')}>Правка</button>
          <button type="button" className={'split-btn' + (mode === 'split' ? ' on' : '')} onClick={() => changeMode('split')}>Рядом</button>
          <button type="button" className={mode === 'preview' ? 'on' : ''} onClick={() => changeMode('preview')}>Просмотр</button>
        </div>

        <button type="button" className="icon-btn" onClick={() => patch('notes', note.id, { pinned: !note.pinned })} title={note.pinned ? 'Открепить' : 'Закрепить'}>
          {note.pinned ? <PinOff size={16} /> : <Pin size={16} />}
        </button>
        <button type="button" className="icon-btn" onClick={() => setConfirm(true)} title="Удалить">
          <Trash2 size={16} />
        </button>
      </div>

      <div className="note-subbar">
        <span className="muted" style={{ fontSize: 12 }}>
          Изменено {who ? who.name + ', ' : ''}{relTime(note.updated_at)}
        </span>
        {showEditor && (
          <div className="note-toolbar">
            <button type="button" className="tool-btn" onClick={bodyMedia.openFilePicker} disabled={bodyMedia.uploading} title="Прикрепить картинку или GIF (также Ctrl+V)">
              <ImagePlus size={13} />{bodyMedia.uploading ? 'Загрузка…' : 'Картинка'}
            </button>
            <button type="button" className="tool-btn" onClick={() => insertSnippet('\n- [ ] ')} title="Вставить чек-бокс (- [ ])">
              <CheckSquare size={13} />Чек-бокс
            </button>
            <button type="button" className="tool-btn" onClick={() => insertSnippet('[[', '', true)} title="Вставить ссылку на задачу ([[)">
              <Link2 size={13} />[[Задача]]
            </button>
            <button type="button" className="tool-btn" onClick={() => insertSnippet('\n## ')} title="Заголовок">
              <Heading2 size={13} />
            </button>
            <button type="button" className="tool-btn" onClick={() => insertSnippet('**', '**')} title="Жирный">
              <Bold size={13} />
            </button>
          </div>
        )}
      </div>

      {wiki && showEditor && (
        <div className="wiki-suggest">
          <div className="wiki-head">
            <span>Ссылка на задачу</span>
            <span className="muted">↑↓ выбрать · Enter вставить · Esc закрыть</span>
          </div>
          {wikiMatches.map((t, i) => (
            <button
              key={t.id}
              type="button"
              className={'wiki-opt' + (i === wikiIdx ? ' on' : '')}
              onMouseDown={(e) => { e.preventDefault(); insertWikiTask(t.title) }}
            >
              <span className="dot" style={{ background: prio(t.priority).color }} />
              <span>{t.title}</span>
            </button>
          ))}
          {wiki.query.trim() && !wikiMatches.some((t) => t.title.toLowerCase() === wiki.query.trim().toLowerCase()) && (
            <button
              type="button"
              className={'wiki-opt create' + (wikiIdx === wikiMatches.length ? ' on' : '')}
              onMouseDown={(e) => { e.preventDefault(); createAndInsertTask() }}
            >
              <Plus size={13} />
              <span>Создать задачу «{wiki.query.trim()}» и вставить ссылку</span>
            </button>
          )}
          {wikiMatches.length === 0 && !wiki.query.trim() && (
            <div className="muted" style={{ padding: '4px 8px', fontSize: 12 }}>Начните вводить название задачи…</div>
          )}
        </div>
      )}

      <div className={'note-body' + (mode === 'split' ? ' split' : '')}>
        {showEditor && (
          <div className="note-edit-pane" onDragOver={bodyMedia.onDragOver} onDrop={bodyMedia.onDrop}>
            <textarea
              ref={contentRef}
              className="note-textarea"
              placeholder={'Пишите диздок здесь.\n\n• Ctrl+V или перетащите картинку / GIF\n• - [ ] Чек-лист (Enter продолжает список)\n• [[Название задачи]] — быстрая ссылка на задачу'}
              value={bodyMedia.text}
              onChange={(e) => {
                bodyMedia.setText(e.target.value)
                updateWiki(e.target.value, e.target.selectionStart)
              }}
              onClick={(e) => updateWiki(e.currentTarget.value, e.currentTarget.selectionStart)}
              onKeyDown={onEditorKeyDown}
              onPaste={bodyMedia.onPaste}
            />
            {bodyMedia.renderGallery()}
          </div>
        )}
        {showPreview && (
          <div className="md note-preview">
            {bodyMedia.serialized.trim()
              ? <MarkdownView onToggleCheckbox={handleToggleCheckbox}>{bodyMedia.serialized}</MarkdownView>
              : <span className="muted">Здесь появится предпросмотр заметки…</span>}
          </div>
        )}
      </div>

      {bodyMedia.fileInput}
      {confirm && (
        <ConfirmDialog
          text={`Заметка «${note.title}» будет удалена.`}
          onConfirm={() => { deletedRef.current = true; del('notes', note.id) }}
          onClose={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

export default function NotesPage() {
  const { notes, note_folders, add, patch, del, me, toast } = useStore()
  const [q, setQ] = useState('')
  const [folderFilter, setFolderFilter] = useState<string>('') // '' = all, '__none__' = uncategorized, or folder.id
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [listHidden, setListHidden] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [folderModal, setFolderModal] = useState<{ folder: NoteFolder | null; assignNoteId?: string } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<NoteFolder | null>(null)
  const [ctx, setCtx] = useState<SidebarCtx | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const folders = useMemo(() => [...note_folders].sort(byPos), [note_folders])
  const folderIdSet = useMemo(() => new Set(folders.map((f) => f.id)), [folders])

  const isDraggingNote = !!dragId && dragId.startsWith('note:')
  const dragNote = isDraggingNote ? notes.find((n) => n.id === dragId.slice(5)) : undefined
  const dragFolder = dragId?.startsWith('folder:') ? folders.find((f) => f.id === dragId.slice(7)) : undefined

  const collisionDetection: CollisionDetection = (args) => {
    const activeId = String(args.active.id)
    if (activeId.startsWith('folder:')) {
      const folderContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('folder:'))
      return closestCenter({ ...args, droppableContainers: folderContainers })
    }
    const dropContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return id.startsWith('drop-folder:') || id === 'drop-pinned'
    })
    return pointerWithin({ ...args, droppableContainers: dropContainers })
  }

  const effectiveFolderId = (n: Note) => (n.folder_id && folderIdSet.has(n.folder_id) ? n.folder_id : null)

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return notes
      .filter((n) => {
        const fid = effectiveFolderId(n)
        const folderObj = fid ? folders.find((f) => f.id === fid) : undefined
        const matchesFilter =
          !folderFilter ||
          (folderFilter === '__none__' ? fid === null : fid === folderFilter)
        const matchesQuery =
          !query ||
          (n.title + ' ' + n.content + ' ' + (folderObj?.name ?? '')).toLowerCase().includes(query)
        return matchesFilter && matchesQuery
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, q, folderFilter, folders, folderIdSet])

  const pinnedNotes = useMemo(() => filtered.filter((n) => n.pinned), [filtered])
  const uncategorizedAll = useMemo(() => notes.filter((n) => effectiveFolderId(n) === null), [notes, folderIdSet]) // eslint-disable-line react-hooks/exhaustive-deps
  const uncategorizedVisible = useMemo(() => filtered.filter((n) => !n.pinned && effectiveFolderId(n) === null), [filtered, folderIdSet]) // eslint-disable-line react-hooks/exhaustive-deps

  const notesByFolder = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const n of filtered) {
      if (n.pinned) continue
      const fid = effectiveFolderId(n)
      if (!fid) continue
      const arr = map.get(fid) ?? []
      arr.push(n)
      map.set(fid, arr)
    }
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, folderIdSet])

  const visibleFolders = useMemo(() => {
    if (folderFilter === '__none__') return []
    if (folderFilter) return folders.filter((f) => f.id === folderFilter)
    return folders
  }, [folders, folderFilter])

  const current = notes.find((n) => n.id === sel) ?? filtered[0]

  const createNote = (folderId?: string | null) => {
    const targetId = folderId !== undefined
      ? folderId
      : (folderFilter && folderFilter !== '__none__' ? folderFilter : folders[0]?.id ?? null)
    const folderObj = targetId ? folders.find((f) => f.id === targetId) : undefined
    const now = new Date().toISOString()
    const id = uid()
    add('notes', {
      id,
      title: 'Без названия',
      content: '',
      icon: folderObj?.icon ?? '📄',
      folder: folderObj?.name ?? '',
      folder_id: folderObj?.id ?? null,
      pinned: false,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    setSel(id)
    if (folderObj) setCollapsedFolders((prev) => ({ ...prev, [folderObj.id]: false }))
  }

  const duplicateNote = (note: Note) => {
    const now = new Date().toISOString()
    const id = uid()
    add('notes', {
      ...note,
      id,
      title: note.title + ' (копия)',
      pinned: false,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    setSel(id)
    toast('Заметка дублирована')
  }

  const requestDeleteFolder = (folder: NoteFolder) => {
    const count = notes.filter((n) => n.folder_id === folder.id).length
    if (count === 0) {
      del('note_folders', folder.id)
      if (folderFilter === folder.id) setFolderFilter('')
      toast(`Папка «${folder.name}» удалена`)
      return
    }
    setDeletingFolder(folder)
  }

  const moveFolderOrder = (folderId: string, dir: -1 | 1) => {
    const i = folders.findIndex((f) => f.id === folderId)
    const j = i + dir
    if (i < 0 || j < 0 || j >= folders.length) return
    const next = arrayMove(folders, i, j)
    next.forEach((f, idx) => {
      if (f.position !== idx + 1) patch('note_folders', f.id, { position: idx + 1 })
    })
  }

  const allCollapsed = folders.length > 0 && folders.every((f) => collapsedFolders[f.id])
  const toggleCollapseAll = () => {
    const next: Record<string, boolean> = {}
    folders.forEach((f) => { next[f.id] = !allCollapsed })
    setCollapsedFolders(next)
  }

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    const { active, over } = e
    if (!over) return
    const activeId = String(active.id)
    const overId = String(over.id)

    if (activeId.startsWith('folder:') && overId.startsWith('folder:')) {
      const fromId = activeId.slice(7)
      const toId = overId.slice(7)
      if (fromId === toId) return
      const from = folders.findIndex((f) => f.id === fromId)
      const to = folders.findIndex((f) => f.id === toId)
      if (from < 0 || to < 0) return
      const moved = arrayMove(folders, from, to)
      moved.forEach((f, idx) => {
        if (f.position !== idx + 1) patch('note_folders', f.id, { position: idx + 1 })
      })
      return
    }

    if (activeId.startsWith('note:')) {
      const noteId = activeId.slice(5)
      const note = notes.find((n) => n.id === noteId)
      if (!note) return
      if (overId === 'drop-pinned') {
        if (!note.pinned) {
          patch('notes', note.id, { pinned: true })
          toast('Заметка закреплена')
        }
        return
      }
      if (overId.startsWith('drop-folder:')) {
        const target = overId.slice(12)
        const nextFolderId = target === 'none' ? null : target
        const targetFolder = nextFolderId ? folders.find((f) => f.id === nextFolderId) : undefined
        if (note.folder_id !== nextFolderId || note.pinned) {
          patch('notes', note.id, {
            folder_id: nextFolderId,
            folder: targetFolder?.name ?? '',
            pinned: false,
            updated_at: new Date().toISOString(),
            updated_by: me?.id ?? null,
          })
          if (targetFolder) setCollapsedFolders((p) => ({ ...p, [targetFolder.id]: false }))
          toast(targetFolder ? `Перенесено в «${targetFolder.name}»` : 'Перенесено в «Без папки»')
        }
      }
    }
  }

  return (
    <>
      <div className="page-head">
        <h1>Заметки</h1>
        <button type="button" className="btn" onClick={() => setFolderModal({ folder: null })}>
          <FolderPlus size={15} />Папка
        </button>
        <button type="button" className="btn primary" onClick={() => createNote()}>
          <Plus size={15} />Заметка
        </button>
      </div>

      <div className="page-body">
        <div className="notes">
          {!listHidden && (
            <div className="notes-list-wrap">
              <div className="search" style={{ marginBottom: 8 }}>
                <Search size={14} />
                <input data-search className="input" style={{ width: '100%' }} placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>

              <div className="folder-chips">
                <button type="button" className={'filter-chip' + (!folderFilter ? ' on' : '')} onClick={() => setFolderFilter('')}>
                  Все
                </button>
                {folders.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={'filter-chip' + (folderFilter === f.id ? ' on' : '')}
                    onClick={() => setFolderFilter(folderFilter === f.id ? '' : f.id)}
                  >
                    <span className="dot" style={{ background: f.color, width: 6, height: 6 }} />
                    {f.name}
                  </button>
                ))}
                {uncategorizedAll.length > 0 && (
                  <button
                    type="button"
                    className={'filter-chip' + (folderFilter === '__none__' ? ' on' : '')}
                    onClick={() => setFolderFilter(folderFilter === '__none__' ? '' : '__none__')}
                  >
                    Без папки
                  </button>
                )}
                <button
                  type="button"
                  className="filter-chip folder-chip-add"
                  onClick={() => setFolderModal({ folder: null })}
                  title="Создать папку"
                  aria-label="Создать папку"
                >
                  <Plus size={11} />
                </button>
              </div>

              <DndContext
                sensors={sensors}
                collisionDetection={collisionDetection}
                onDragStart={(e: DragStartEvent) => setDragId(String(e.active.id))}
                onDragEnd={onDragEnd}
                onDragCancel={() => setDragId(null)}
              >
                <div className="notes-list">
                  {(pinnedNotes.length > 0 || isDraggingNote) && (
                    <DropSection id="drop-pinned" disabled={!isDraggingNote}>
                      {() => (
                        <>
                          <div className="folder-head static">
                            <Pin size={12} /><span>Закреплённые</span><span className="folder-cnt">{pinnedNotes.length}</span>
                          </div>
                          {pinnedNotes.map((n) => (
                            <DraggableNoteItem
                              key={n.id}
                              note={n}
                              active={current?.id === n.id}
                              showPin
                              onSelect={() => setSel(n.id)}
                              onContext={(x, y) => setCtx({ kind: 'note', noteId: n.id, x, y })}
                            />
                          ))}
                        </>
                      )}
                    </DropSection>
                  )}

                  <SortableContext items={visibleFolders.map((f) => 'folder:' + f.id)} strategy={verticalListSortingStrategy}>
                    {visibleFolders.map((f) => (
                      <SortableFolderGroup
                        key={f.id}
                        folder={f}
                        items={notesByFolder.get(f.id) ?? []}
                        isCollapsed={!!collapsedFolders[f.id]}
                        currentId={current?.id}
                        isDraggingNote={isDraggingNote}
                        onToggle={() => setCollapsedFolders((p) => ({ ...p, [f.id]: !p[f.id] }))}
                        onCreateNote={() => createNote(f.id)}
                        onSelectNote={setSel}
                        onFolderMenu={(x, y) => setCtx({ kind: 'folder', folderId: f.id, x, y })}
                        onNoteMenu={(noteId, x, y) => setCtx({ kind: 'note', noteId, x, y })}
                        onEditFolder={() => setFolderModal({ folder: f })}
                      />
                    ))}
                  </SortableContext>

                  {(uncategorizedVisible.length > 0 || folderFilter === '__none__' || isDraggingNote) && (
                    <DropSection id="drop-folder:none" disabled={!isDraggingNote}>
                      {() => {
                        const isCollapsed = !!collapsedFolders['__none__']
                        return (
                          <>
                            <div className="folder-head" onClick={() => setCollapsedFolders((p) => ({ ...p, __none__: !p.__none__ }))}>
                              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                              <span className="folder-icon">📄</span>
                              <span className="folder-name">Без папки</span>
                              <span className="folder-cnt">{uncategorizedVisible.length}</span>
                              <div className="folder-actions" onClick={(e) => e.stopPropagation()}>
                                <button type="button" className="icon-btn sm" onClick={() => createNote(null)} title="Новая заметка без папки">
                                  <Plus size={13} />
                                </button>
                              </div>
                            </div>
                            {!isCollapsed && uncategorizedVisible.map((n) => (
                              <DraggableNoteItem
                                key={n.id}
                                note={n}
                                active={current?.id === n.id}
                                onSelect={() => setSel(n.id)}
                                onContext={(x, y) => setCtx({ kind: 'note', noteId: n.id, x, y })}
                              />
                            ))}
                          </>
                        )
                      }}
                    </DropSection>
                  )}

                  {folders.length === 0 && filtered.length === 0 && (
                    <div className="muted" style={{ padding: 10, fontSize: 12 }}>
                      Создайте папку или первую заметку
                    </div>
                  )}
                </div>

                <DragOverlay>
                  {dragNote ? (
                    <div className="note-item drag-overlay glass">
                      <span>{dragNote.icon}</span>
                      <span className="nt">{dragNote.title}</span>
                    </div>
                  ) : dragFolder ? (
                    <div className="folder-head drag-overlay glass">
                      <span className="folder-icon">{dragFolder.icon}</span>
                      <span className="dot" style={{ background: dragFolder.color, width: 6, height: 6 }} />
                      <span className="folder-name">{dragFolder.name}</span>
                    </div>
                  ) : null}
                </DragOverlay>
              </DndContext>
            </div>
          )}

          {current ? (
            <Editor
              key={current.id}
              note={current}
              folders={folders}
              listHidden={listHidden}
              onToggleList={() => setListHidden((h) => !h)}
              onCreateFolderForNote={(noteId) => setFolderModal({ folder: null, assignNoteId: noteId })}
            />
          ) : (
            <div style={{ flex: 1 }}>
              <EmptyState>Создайте первую заметку или организуйте разделы в папках слева.</EmptyState>
            </div>
          )}
        </div>
      </div>

      {ctx && (
        <SidebarContextMenu
          ctx={ctx}
          folders={folders}
          allCollapsed={allCollapsed}
          onClose={() => setCtx(null)}
          onCreateNoteInFolder={(fid) => createNote(fid)}
          onEditFolder={(f) => setFolderModal({ folder: f })}
          onMoveFolder={moveFolderOrder}
          onToggleCollapseAll={toggleCollapseAll}
          onDeleteFolder={requestDeleteFolder}
          onNewFolderForNote={(noteId) => setFolderModal({ folder: null, assignNoteId: noteId })}
          onDuplicateNote={duplicateNote}
        />
      )}

      {folderModal && (
        <FolderModal
          folder={folderModal.folder}
          onClose={() => setFolderModal(null)}
          onCreated={(newFolderId) => {
            if (folderModal.assignNoteId) {
              const target = useStore.getState().note_folders.find((f) => f.id === newFolderId)
              patch('notes', folderModal.assignNoteId, {
                folder_id: newFolderId,
                folder: target?.name ?? '',
                updated_at: new Date().toISOString(),
                updated_by: me?.id ?? null,
              })
            }
          }}
          onRequestDelete={requestDeleteFolder}
        />
      )}

      {deletingFolder && (
        <DeleteFolderModal
          folder={deletingFolder}
          noteCount={notes.filter((n) => n.folder_id === deletingFolder.id).length}
          otherFolders={folders.filter((f) => f.id !== deletingFolder.id)}
          onClose={() => {
            if (folderFilter === deletingFolder.id) setFolderFilter('')
            setDeletingFolder(null)
          }}
        />
      )}
    </>
  )
}
