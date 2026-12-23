import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, DragOverlay, closestCenter, pointerWithin,
  useDroppable,
  type CollisionDetection, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useDragSensors } from '../../lib/dragSensors'
import { unescapeMarkdown } from '../../lib/markdownText'
import { stripNoteSyntax } from '../../lib/textColors'
import { useSyncedText } from '../../lib/useSyncedText'
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Copy,
  FolderPlus, GripVertical, Image as ImageIcon, LayoutGrid, Link2, ListTree, Lock, LockOpen, Maximize2, Minimize2, MoreHorizontal,
  MoveVertical, PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Plus, Search, Trash2, Upload,
} from 'lucide-react'
import { api } from '../../data'
import { useStore, byPos } from '../../store'
import { ConfirmDialog, EmptyState, prio, useEsc, useOpenTask } from '../../components/ui'
import { EmojiPicker } from '../../components/EmojiPicker'
import { LazyRichDocEditor, type DocHeading, type RichEditorHandle } from '../../components/editor/LazyRichDocEditor'
import { posBetween, uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import { IMAGE_ACCEPT } from '../../lib/media'
import { NOTE_COVER_PRESETS, OPEN_NOTE_EVENT, consumePendingNoteId, resolveNoteCover } from '../../lib/notesNav'
import { GAMEDEV_TEMPLATES, type GamedevTemplate } from '../../lib/templates'
import { createEmptyMoodboardContent, isMoodboardContent, moodboardSearchText } from '../../lib/moodboard'
import { DeleteFolderModal, FolderModal } from './FolderModal'
import MoodboardView from './MoodboardView'
import type { Note, NoteFolder } from '../../data/types'

const byNotePos = (a: Note, b: Note) =>
  (a.position ?? 0) - (b.position ?? 0) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

type SidebarCtx =
  | { kind: 'folder'; folderId: string; x: number; y: number }
  | { kind: 'note'; noteId: string; x: number; y: number }

function SortableNoteItem({
  note,
  active,
  showPin,
  canMoveUp,
  canMoveDown,
  onSelect,
  onMove,
  onContext,
}: {
  note: Note
  active: boolean
  showPin?: boolean
  canMoveUp?: boolean
  canMoveDown?: boolean
  onSelect: () => void
  onMove?: (dir: -1 | 1) => void
  onContext: (x: number, y: number) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: 'note:' + note.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={'note-item' + (active ? ' active' : '') + (isDragging ? ' dragging' : '')}
      onClick={onSelect}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
        if (isDragging && transform) return
        onContext(e.clientX, e.clientY)
      }}
      {...attributes}
      {...listeners}
    >
      <span className="note-grip" aria-hidden><GripVertical size={11} /></span>
      <span>{note.icon}</span>
      <span className="nt">{note.title}</span>
      {isMoodboardContent(note.content) && <span className="note-mb-badge" title="Мудборд"><LayoutGrid size={11} /></span>}
      {showPin && <Pin size={12} className="note-pin-ic" />}
      {(canMoveUp || canMoveDown) && onMove && (
        <div className="note-move-btns" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="icon-btn sm"
            disabled={!canMoveUp}
            onClick={() => onMove(-1)}
            title="Переместить выше"
            aria-label="Переместить заметку выше"
          >
            <ArrowUp size={12} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
            disabled={!canMoveDown}
            onClick={() => onMove(1)}
            title="Переместить ниже"
            aria-label="Переместить заметку ниже"
          >
            <ArrowDown size={12} />
          </button>
        </div>
      )}
    </div>
  )
}

function SortableFolderGroup({
  folder,
  items,
  isCollapsed,
  currentId,
  isDraggingNote,
  canReorderNotes,
  onToggle,
  onCreateNote,
  onSelectNote,
  onMoveNote,
  onFolderMenu,
  onNoteMenu,
  onEditFolder,
}: {
  folder: NoteFolder
  items: Note[]
  isCollapsed: boolean
  currentId?: string
  isDraggingNote: boolean
  canReorderNotes: boolean
  onToggle: () => void
  onCreateNote: () => void
  onSelectNote: (id: string) => void
  onMoveNote: (noteId: string, dir: -1 | 1) => void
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
            <SortableContext items={items.map((n) => 'note:' + n.id)} strategy={verticalListSortingStrategy}>
              {items.map((n, idx) => (
                <SortableNoteItem
                  key={n.id}
                  note={n}
                  active={currentId === n.id}
                  canMoveUp={canReorderNotes && idx > 0}
                  canMoveDown={canReorderNotes && idx < items.length - 1}
                  onSelect={() => onSelectNote(n.id)}
                  onMove={(dir) => onMoveNote(n.id, dir)}
                  onContext={(x, y) => onNoteMenu(n.id, x, y)}
                />
              ))}
            </SortableContext>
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
  onCreateMoodboardInFolder,
  onEditFolder,
  onMoveFolder,
  onMoveNote,
  canMoveNote,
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
  onCreateMoodboardInFolder: (folderId: string) => void
  onEditFolder: (folder: NoteFolder) => void
  onMoveFolder: (folderId: string, dir: -1 | 1) => void
  onMoveNote: (noteId: string, dir: -1 | 1) => void
  canMoveNote: (noteId: string, dir: -1 | 1) => boolean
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
        <button type="button" className="ctx-item" role="menuitem" onClick={() => { onCreateMoodboardInFolder(folder.id); onClose() }}>
          <LayoutGrid size={14} /><span>Новый мудборд в папке</span>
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
      <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveNote(note.id, -1)} onClick={() => { onMoveNote(note.id, -1); onClose() }}>
        <ArrowUp size={14} /><span>Переместить выше</span>
      </button>
      <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveNote(note.id, 1)} onClick={() => { onMoveNote(note.id, 1); onClose() }}>
        <ArrowDown size={14} /><span>Переместить ниже</span>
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
  onSelectNote,
}: {
  note: Note
  folders: NoteFolder[]
  listHidden: boolean
  onToggleList: () => void
  onCreateFolderForNote: (noteId: string) => void
  onSelectNote: (noteId: string) => void
}) {
  const { patch, del, profiles, notes, tasks, columns, me, toast } = useStore()
  const { open: openTask } = useOpenTask()
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const [icon, setIcon] = useState(note.icon)
  const [coverUrl, setCoverUrl] = useState<string | null>(note.cover_url ?? null)
  const [coverY, setCoverY] = useState<number>(typeof note.cover_y === 'number' ? note.cover_y : 50)
  const [uploading, setUploading] = useState(false)
  const [coverUploading, setCoverUploading] = useState(false)
  const [locked, setLocked] = useState(false)
  const [wide, setWide] = useState(() => localStorage.getItem('notes-wide') === '1')
  const [showToc, setShowToc] = useState(true)
  const [headings, setHeadings] = useState<DocHeading[]>([])
  const [iconPicker, setIconPicker] = useState(false)
  const [iconPos, setIconPos] = useState({ left: 24, top: 96 })
  const [coverPicker, setCoverPicker] = useState(false)
  const [coverPickerPos, setCoverPickerPos] = useState({ left: 24, top: 96 })
  const [coverTab, setCoverTab] = useState<'presets' | 'upload' | 'url'>('presets')
  const [coverLinkInput, setCoverLinkInput] = useState('')
  const [repositioning, setRepositioning] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const iconBtnRef = useRef<HTMLButtonElement>(null)
  const coverFileRef = useRef<HTMLInputElement>(null)
  const coverBannerRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const editorApiRef = useRef<RichEditorHandle | null>(null)
  const deletedRef = useRef(false)
  const latestRef = useRef({
    title,
    content,
    icon,
    coverUrl,
    coverY,
    noteTitle: note.title,
    noteContent: note.content,
    noteIcon: note.icon,
    noteCoverUrl: note.cover_url ?? null,
    noteCoverY: typeof note.cover_y === 'number' ? note.cover_y : 50,
    meId: me?.id ?? null,
  })
  latestRef.current = {
    title,
    content,
    icon,
    coverUrl,
    coverY,
    noteTitle: note.title,
    noteContent: note.content,
    noteIcon: note.icon,
    noteCoverUrl: note.cover_url ?? null,
    noteCoverY: typeof note.cover_y === 'number' ? note.cover_y : 50,
    meId: me?.id ?? null,
  }

  useEffect(() => { if (document.activeElement !== titleRef.current) setTitle(note.title) }, [note.title])
  const markContentSaved = useSyncedText({
    stored: note.content, local: content, setLocal: setContent, busy: uploading, editorApiRef,
  })
  const unsaved = useStore((s) => !!s.unsaved['notes:' + note.id])
  useEffect(() => { setIcon(note.icon) }, [note.icon])
  useEffect(() => { setCoverUrl(note.cover_url ?? null) }, [note.cover_url])
  useEffect(() => { setCoverY(typeof note.cover_y === 'number' ? note.cover_y : 50) }, [note.cover_y])

  useEffect(() => {
    if (!iconPicker) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.gdd-icon-wrap') && !target.closest('.gdd-icon-popover')) setIconPicker(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setIconPicker(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [iconPicker])

  useEffect(() => {
    if (!coverPicker) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (!target.closest('.gdd-cover-popover') && !target.closest('.gdd-cover-trigger')) setCoverPicker(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setCoverPicker(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [coverPicker])

  const dirty =
    title !== note.title ||
    content !== note.content ||
    icon !== note.icon ||
    (coverUrl ?? null) !== (note.cover_url ?? null) ||
    coverY !== (typeof note.cover_y === 'number' ? note.cover_y : 50)

  const flush = () => {
    if (deletedRef.current || !useStore.getState().notes.some((n) => n.id === note.id)) return
    const cur = latestRef.current
    const cleanTitle = cur.title.trim() || 'Без названия'
    const cleanIcon = cur.icon || '📄'
    if (
      cleanTitle !== cur.noteTitle ||
      cur.content !== cur.noteContent ||
      cleanIcon !== cur.noteIcon ||
      cur.coverUrl !== cur.noteCoverUrl ||
      cur.coverY !== cur.noteCoverY
    ) {
      markContentSaved(cur.content)
      patch('notes', note.id, {
        title: cleanTitle,
        content: cur.content,
        icon: cleanIcon,
        cover_url: cur.coverUrl,
        cover_y: cur.coverY,
        updated_at: new Date().toISOString(),
        updated_by: cur.meId,
      })
    }
  }

  useEffect(() => {
    if (!dirty || uploading || coverUploading) return
    const h = setTimeout(flush, 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, uploading, coverUploading, icon, coverUrl, coverY])

  useEffect(() => {
    window.addEventListener('beforeunload', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id])

  const openCoverPickerFrom = (el: HTMLElement | null) => {
    if (el) {
      const r = el.getBoundingClientRect()
      setCoverPickerPos({
        left: Math.max(12, Math.min(r.left, window.innerWidth - 332)),
        top: Math.max(12, Math.min(r.bottom + 8, window.innerHeight - 310)),
      })
    }
    setCoverLinkInput(coverUrl && !coverUrl.startsWith('preset:') ? coverUrl : '')
    setCoverPicker(true)
  }

  const applyCover = (nextUrl: string | null, nextY = 50) => {
    const cleanY = Math.round(Math.max(0, Math.min(100, nextY)))
    setCoverUrl(nextUrl)
    setCoverY(cleanY)
    setRepositioning(false)
    patch('notes', note.id, {
      cover_url: nextUrl,
      cover_y: cleanY,
      updated_at: new Date().toISOString(),
      updated_by: me?.id ?? null,
    })
  }

  const uploadCoverFile = async (file: File) => {
    setCoverUploading(true)
    try {
      const url = await api.uploadMedia(file)
      applyCover(url, 50)
      setCoverPicker(false)
    } catch (err) {
      toast('Не удалось загрузить обложку: ' + (err as Error).message)
    } finally {
      setCoverUploading(false)
    }
  }

  const startCoverReposition = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!repositioning || locked) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const banner = coverBannerRef.current
    const h = banner?.getBoundingClientRect().height || 200
    const startY = e.clientY
    const startVal = coverY
    let lastVal = startVal

    const onMove = (ev: PointerEvent) => {
      const deltaPct = ((ev.clientY - startY) / h) * 100
      lastVal = Math.round(Math.max(0, Math.min(100, startVal - deltaPct)))
      setCoverY(lastVal)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      patch('notes', note.id, {
        cover_y: lastVal,
        updated_at: new Date().toISOString(),
        updated_by: me?.id ?? null,
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const backlinks = useMemo(() => {
    const idToken = `[[note:${note.id}|`.toLowerCase()
    const idExact = `[[note:${note.id}]]`.toLowerCase()
    const cleanTitle = note.title.trim().toLowerCase()
    const titleToken = cleanTitle ? `[[note:${cleanTitle}]]` : ''

    const matchesText = (text: string) => {
      if (!text) return false
      const lower = text.toLowerCase()
      if (lower.includes(idToken) || lower.includes(idExact)) return true
      if (titleToken && lower.includes(titleToken)) return true
      return false
    }

    const fromNotes = notes.filter((n) => n.id !== note.id && matchesText(n.content))
    const fromTasks = tasks.filter((t) => matchesText(t.description))
    return { notes: fromNotes, tasks: fromTasks }
  }, [notes, tasks, note.id, note.title])

  const cover = resolveNoteCover(coverUrl, coverY)

  const toggleWide = () => {
    setWide((w) => {
      const next = !w
      localStorage.setItem('notes-wide', next ? '1' : '0')
      return next
    })
  }

  const who = profiles.find((p) => p.id === note.updated_by)
  const validFolderId = folders.some((f) => f.id === note.folder_id) ? note.folder_id! : ''
  const isMoodboard = isMoodboardContent(content)

  return (
    <div className="note-editor gdd-shell">
      <div className="gdd-topbar">
        <div className="gdd-topbar-left">
          <button
            type="button"
            className="icon-btn sm"
            onClick={onToggleList}
            title={listHidden ? 'Показать папки и заметки' : 'Скрыть боковую панель'}
          >
            {listHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>

          <select
            className="select inline note-folder-sel"
            value={validFolderId}
            disabled={locked}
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
            title="Папка документа"
          >
            <option value="">📄 Без папки</option>
            {folders.map((f) => <option key={f.id} value={f.id}>{f.icon} {f.name}</option>)}
            <option value="__new__">+ Новая папка…</option>
          </select>

          <span className="gdd-status muted">
            {uploading || coverUploading
              ? 'Загрузка файлов…'
              : unsaved
              ? 'Не сохранено — повторяем попытку…'
              : dirty
              ? 'Сохранение…'
              : `Сохранено · ${who ? who.name + ', ' : ''}${relTime(note.updated_at)}`}
          </span>
        </div>

        <div className="gdd-topbar-right">
          {!isMoodboard && headings.length >= 2 && (
            <button
              type="button"
              className={'icon-btn sm' + (showToc ? ' active-tool' : '')}
              onClick={() => setShowToc((v) => !v)}
              title={showToc ? 'Скрыть оглавление' : 'Показать оглавление'}
            >
              <ListTree size={15} />
            </button>
          )}
          <button
            type="button"
            className={'icon-btn sm' + (wide ? ' active-tool' : '')}
            onClick={toggleWide}
            title={wide ? 'Узкая страница (как в Notion)' : 'На всю ширину'}
          >
            {wide ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button
            type="button"
            className={'icon-btn sm' + (locked ? ' active-tool' : '')}
            onClick={() => setLocked((v) => !v)}
            title={locked ? 'Разблокировать редактирование' : 'Режим только для чтения'}
          >
            {locked ? <Lock size={15} /> : <LockOpen size={15} />}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => patch('notes', note.id, { pinned: !note.pinned })}
            title={note.pinned ? 'Открепить' : 'Закрепить'}
          >
            {note.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => setConfirm(true)}
            title="Удалить заметку"
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div className="gdd-body-wrap">
        <div className={'gdd-canvas' + (cover.kind !== 'none' ? ' has-cover' : '')}>
          {cover.kind !== 'none' && (
            <div
              ref={coverBannerRef}
              className={'gdd-cover-banner' + (repositioning ? ' repositioning' : '')}
              onPointerDown={startCoverReposition}
            >
              {cover.kind === 'preset' ? (
                <div className="gdd-cover-bg" style={{ background: cover.value }} />
              ) : (
                <img
                  className="gdd-cover-img"
                  src={cover.value}
                  alt=""
                  draggable={false}
                  style={{ objectPosition: `50% ${cover.posY}%` }}
                />
              )}
              <div className="gdd-cover-fade" />

              {!locked && (
                <div className="gdd-cover-actions">
                  {repositioning ? (
                    <>
                      <span className="gdd-cover-hint">Потяните обложку вверх или вниз</span>
                      <button type="button" className="gdd-cover-btn primary" onClick={() => setRepositioning(false)}>
                        Готово
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="gdd-cover-btn gdd-cover-trigger"
                        onClick={(e) => openCoverPickerFrom(e.currentTarget)}
                      >
                        <ImageIcon size={13} />Сменить
                      </button>
                      {cover.kind === 'image' && (
                        <button
                          type="button"
                          className="gdd-cover-btn"
                          onClick={() => setRepositioning(true)}
                          title="Настроить вертикальную позицию"
                        >
                          <MoveVertical size={13} />Позиция
                        </button>
                      )}
                      <button
                        type="button"
                        className="gdd-cover-btn danger"
                        onClick={() => applyCover(null, 50)}
                        title="Убрать обложку"
                      >
                        <Trash2 size={13} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className={'gdd-page' + (isMoodboard ? ' moodboard' : '') + (wide ? ' wide' : listHidden ? ' roomy' : '') + (cover.kind !== 'none' ? ' with-cover' : '')}>
            <div className={'gdd-hero-wrap' + (coverPicker ? ' picker-open' : '')}>
              {cover.kind === 'none' && !locked && (
                <div className="gdd-hero-hover-bar">
                  <button
                    type="button"
                    className="gdd-add-cover-btn gdd-cover-trigger"
                    onClick={(e) => openCoverPickerFrom(e.currentTarget)}
                  >
                    <ImageIcon size={13} />+ Обложка
                  </button>
                </div>
              )}

              <div className="gdd-hero">
                <div className="gdd-icon-wrap">
                  <button
                    ref={iconBtnRef}
                    type="button"
                    className="gdd-icon-btn"
                    disabled={locked}
                    onClick={() => {
                      if (!iconPicker && iconBtnRef.current) {
                        const r = iconBtnRef.current.getBoundingClientRect()
                        setIconPos({
                          left: Math.max(12, Math.min(r.left, window.innerWidth - 324)),
                          top: Math.max(12, Math.min(r.bottom + 8, window.innerHeight - 340)),
                        })
                      }
                      setIconPicker((v) => !v)
                    }}
                    title="Сменить иконку документа"
                  >
                    {icon || '📄'}
                  </button>
                  {iconPicker && !locked && createPortal(
                    <div className="gdd-icon-popover glass" style={{ left: iconPos.left, top: iconPos.top }}>
                      <EmojiPicker
                        value={icon}
                        onChange={(em) => { setIcon(em); setIconPicker(false) }}
                        onCustomChange={setIcon}
                      />
                    </div>,
                    document.body,
                  )}
                </div>

                {locked ? (
                  <h1 className="gdd-title">{title || 'Без названия'}</h1>
                ) : (
                  <input
                    ref={titleRef}
                    className="gdd-title"
                    placeholder="Без названия"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        editorApiRef.current?.focus()
                      }
                    }}
                  />
                )}
              </div>
            </div>

            {isMoodboard ? (
              <MoodboardView
                content={content}
                onChange={setContent}
                onUploadingChange={setUploading}
                locked={locked}
              />
            ) : (
              <>
                {!locked && !content.trim() && (
                  <div className="template-bar">
                    <span className="template-bar-label">Шаблон:</span>
                    {GAMEDEV_TEMPLATES.map((tpl: GamedevTemplate) => (
                      <button
                        key={tpl.id}
                        type="button"
                        className="template-chip"
                        onClick={() => {
                          setContent(tpl.noteBody)
                          editorApiRef.current?.setMarkdown(tpl.noteBody)
                          setIcon(tpl.icon)
                          if (!title.trim() || title.trim() === 'Без названия') {
                            setTitle(tpl.defaultNoteTitle)
                            setTimeout(() => {
                              const input = titleRef.current
                              if (input) {
                                input.focus()
                                input.setSelectionRange(tpl.defaultNoteTitle.length, tpl.defaultNoteTitle.length)
                              }
                            }, 0)
                          }
                        }}
                      >
                        <span>{tpl.icon}</span>
                        <span>{tpl.label}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      className="template-chip"
                      onClick={() => {
                        setContent(createEmptyMoodboardContent())
                        setIcon('🖼️')
                        if (!title.trim() || title.trim() === 'Без названия') {
                          setTitle('Новый мудборд')
                          setTimeout(() => { titleRef.current?.focus(); titleRef.current?.select() }, 0)
                        }
                      }}
                    >
                      <span>🖼️</span>
                      <span>Мудборд</span>
                    </button>
                  </div>
                )}

                <LazyRichDocEditor
                  value={content}
                  onChange={setContent}
                  onUploadingChange={setUploading}
                  onHeadingsChange={setHeadings}
                  editable={!locked}
                  variant="document"
                  placeholder="Начните писать диздок… Введите «/» для таблиц, спойлеров и врезок, «[[» для ссылок на заметки и задачи, или вставьте медиа (Ctrl+V)"
                  editorApiRef={editorApiRef}
                />
              </>
            )}

            {(backlinks.notes.length > 0 || backlinks.tasks.length > 0) && (
              <div className="gdd-backlinks">
                <div className="gdd-backlinks-head">
                  <Link2 size={13} />
                  <span>Упоминается в ({backlinks.notes.length + backlinks.tasks.length})</span>
                </div>
                <div className="gdd-backlinks-list">
                  {backlinks.notes.map((bn) => {
                    const isMb = isMoodboardContent(bn.content)
                    return (
                      <button
                        key={bn.id}
                        type="button"
                        className={'note-ref' + (isMb ? ' moodboard' : '')}
                        onClick={() => onSelectNote(bn.id)}
                      >
                        <span className="note-ref-ic">{bn.icon || (isMb ? '🖼️' : '📄')}</span>
                        <span>{bn.title}</span>
                        {isMb && <LayoutGrid size={11} className="note-ref-mb" />}
                      </button>
                    )
                  })}
                  {backlinks.tasks.map((bt) => {
                    const isDone = !!columns.find((c) => c.id === bt.column_id)?.is_done
                    const p = prio(bt.priority)
                    return (
                      <button
                        key={bt.id}
                        type="button"
                        className={'task-ref' + (isDone ? ' done' : '')}
                        onClick={() => openTask(bt.id)}
                      >
                        {isDone
                          ? <span className="task-ref-check"><Check size={10} /></span>
                          : <span className="dot" style={{ background: p.color }} />}
                        <span>{bt.title}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        <input
          ref={coverFileRef}
          type="file"
          accept={IMAGE_ACCEPT}
          style={{ display: 'none' }}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void uploadCoverFile(file)
          }}
        />

        {coverPicker && !locked && createPortal(
          <div className="gdd-cover-popover glass" style={{ left: coverPickerPos.left, top: coverPickerPos.top }}>
            <div className="cover-tabs">
              <button type="button" className={'cover-tab' + (coverTab === 'presets' ? ' on' : '')} onClick={() => setCoverTab('presets')}>
                Градиенты
              </button>
              <button type="button" className={'cover-tab' + (coverTab === 'upload' ? ' on' : '')} onClick={() => setCoverTab('upload')}>
                Загрузить
              </button>
              <button type="button" className={'cover-tab' + (coverTab === 'url' ? ' on' : '')} onClick={() => setCoverTab('url')}>
                Ссылка
              </button>
            </div>

            {coverTab === 'presets' && (
              <div className="cover-presets-grid">
                {NOTE_COVER_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={'cover-preset-btn' + (coverUrl === p.id ? ' on' : '')}
                    style={{ background: p.gradient }}
                    onClick={() => { applyCover(p.id, 50); setCoverPicker(false) }}
                  >
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            )}

            {coverTab === 'upload' && (
              <div className="cover-upload-box">
                <button
                  type="button"
                  className="btn primary"
                  disabled={coverUploading}
                  onClick={() => coverFileRef.current?.click()}
                >
                  <Upload size={14} />
                  {coverUploading ? 'Загрузка…' : 'Выбрать изображение'}
                </button>
                <span className="muted" style={{ fontSize: 11.5, textAlign: 'center' }}>
                  Концепт-арт локации, персонажа или скрин билда (PNG, JPG, WebP)
                </span>
              </div>
            )}

            {coverTab === 'url' && (
              <form
                className="cover-url-form"
                onSubmit={(e) => {
                  e.preventDefault()
                  const trimmed = coverLinkInput.trim()
                  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
                    toast('Введите ссылку, начинающуюся с https://')
                    return
                  }
                  applyCover(trimmed, 50)
                  setCoverPicker(false)
                }}
              >
                <input
                  className="input"
                  placeholder="https://…/art.jpg"
                  value={coverLinkInput}
                  onChange={(e) => setCoverLinkInput(e.target.value)}
                  autoFocus
                />
                <button type="submit" className="btn primary">Применить</button>
              </form>
            )}

            {cover.kind !== 'none' && (
              <button
                type="button"
                className="cover-remove-link"
                onClick={() => { applyCover(null, 50); setCoverPicker(false) }}
              >
                <Trash2 size={12} />Убрать обложку
              </button>
            )}
          </div>,
          document.body,
        )}

        {!isMoodboard && showToc && headings.length >= 2 && (
          <aside className="gdd-toc" aria-label="Оглавление">
            <div className="gdd-toc-title">Оглавление</div>
            {headings.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`gdd-toc-item lvl-${h.level}`}
                onClick={() => editorApiRef.current?.scrollToPos(h.pos)}
              >
                {h.text}
              </button>
            ))}
          </aside>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          text={`Заметка «${note.title}» будет удалена.`}
          onConfirm={() => { flush(); deletedRef.current = true; del('notes', note.id) }}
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
  const [listHidden, setListHidden] = useState(() => localStorage.getItem('notes-list-hidden') === '1')
  const [sel, setSel] = useState<string | null>(() => consumePendingNoteId())
  const [folderModal, setFolderModal] = useState<{ folder: NoteFolder | null; assignNoteId?: string } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<NoteFolder | null>(null)
  const [ctx, setCtx] = useState<SidebarCtx | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const sensors = useDragSensors()
  const folders = useMemo(() => [...note_folders].sort(byPos), [note_folders])
  const folderIdSet = useMemo(() => new Set(folders.map((f) => f.id)), [folders])

  useEffect(() => {
    const onOpenNote = (e: Event) => {
      const noteId = (e as CustomEvent<{ noteId: string }>).detail?.noteId
      if (!noteId) return
      consumePendingNoteId()
      setSel(noteId)
      setQ('')
      setFolderFilter('')
      const target = useStore.getState().notes.find((n) => n.id === noteId)
      if (target?.folder_id) {
        setCollapsedFolders((prev) => ({ ...prev, [target.folder_id!]: false }))
      }
    }
    window.addEventListener(OPEN_NOTE_EVENT, onOpenNote)
    return () => window.removeEventListener(OPEN_NOTE_EVENT, onOpenNote)
  }, [])

  useEffect(() => {
    if (folderFilter && folderFilter !== '__none__' && !folderIdSet.has(folderFilter)) {
      setFolderFilter('')
    }
  }, [folderFilter, folderIdSet])

  const isDraggingNote = !!dragId && dragId.startsWith('note:')
  const dragNote = isDraggingNote ? notes.find((n) => n.id === dragId.slice(5)) : undefined
  const dragFolder = dragId?.startsWith('folder:') ? folders.find((f) => f.id === dragId.slice(7)) : undefined

  const collisionDetection: CollisionDetection = (args) => {
    const activeId = String(args.active.id)
    if (activeId.startsWith('folder:')) {
      const folderContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('folder:'))
      return closestCenter({ ...args, droppableContainers: folderContainers })
    }
    const noteContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('note:'))
    const noteHits = pointerWithin({ ...args, droppableContainers: noteContainers })
    if (noteHits.length > 0) return noteHits
    const dropContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return id.startsWith('drop-folder:') || id === 'drop-pinned'
    })
    const folderHits = pointerWithin({ ...args, droppableContainers: dropContainers })
    if (folderHits.length > 0) return folderHits
    return closestCenter({ ...args, droppableContainers: [...noteContainers, ...dropContainers] })
  }

  const effectiveFolderId = (n: Note) => (n.folder_id && folderIdSet.has(n.folder_id) ? n.folder_id : null)

  const getGroupNotes = (pinned: boolean, folderId: string | null) =>
    notes
      .filter((n) => (pinned ? n.pinned : !n.pinned && effectiveFolderId(n) === folderId))
      .sort(byNotePos)

  const commitNoteOrder = (
    noteId: string,
    targetPinned: boolean,
    targetFolderId: string | null,
    orderedIds: string[],
    index: number,
    groupNotes: Note[],
  ) => {
    const targetFolder = targetFolderId ? folders.find((f) => f.id === targetFolderId) : undefined
    const byId = new Map(groupNotes.map((n) => [n.id, n]))
    const before = orderedIds[index - 1] ? byId.get(orderedIds[index - 1]) : undefined
    const after = orderedIds[index + 1] ? byId.get(orderedIds[index + 1]) : undefined
    const basePatch: Partial<Note> = {
      pinned: targetPinned,
      ...(targetPinned ? {} : { folder_id: targetFolderId, folder: targetFolder?.name ?? '' }),
    }
    if (before && after && Math.abs((after.position ?? 0) - (before.position ?? 0)) < 1e-9) {
      orderedIds.forEach((id, i) => {
        const nextPos = i + 1
        if (id === noteId) patch('notes', id, { ...basePatch, position: nextPos })
        else if (byId.get(id)?.position !== nextPos) patch('notes', id, { position: nextPos })
      })
      return
    }
    patch('notes', noteId, { ...basePatch, position: posBetween(before?.position, after?.position) })
  }

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return notes
      .filter((n) => {
        const fid = effectiveFolderId(n)
        const folderObj = fid ? folders.find((f) => f.id === fid) : undefined
        const matchesFilter =
          !folderFilter ||
          (folderFilter === '__none__' ? fid === null : fid === folderFilter)
        const searchableBody = isMoodboardContent(n.content) ? moodboardSearchText(n.content) : unescapeMarkdown(stripNoteSyntax(n.content))
        const matchesQuery =
          !query ||
          (n.title + ' ' + searchableBody + ' ' + (folderObj?.name ?? '')).toLowerCase().includes(query)
        return matchesFilter && matchesQuery
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || byNotePos(a, b))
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

  const createNote = (folderId?: string | null, kind: 'doc' | 'moodboard' = 'doc') => {
    const targetId = folderId !== undefined
      ? folderId
      : (folderFilter && folderFilter !== '__none__' ? folderFilter : folders[0]?.id ?? null)
    const folderObj = targetId ? folders.find((f) => f.id === targetId) : undefined
    const group = getGroupNotes(false, folderObj?.id ?? null)
    const nextPos = group.length ? Math.max(...group.map((n) => n.position ?? 0)) + 1 : 1
    const now = new Date().toISOString()
    const id = uid()
    const isMb = kind === 'moodboard'
    add('notes', {
      id,
      title: isMb ? 'Новый мудборд' : 'Без названия',
      content: isMb ? createEmptyMoodboardContent() : '',
      icon: isMb ? '🖼️' : (folderObj?.icon ?? '📄'),
      folder: folderObj?.name ?? '',
      folder_id: folderObj?.id ?? null,
      pinned: false,
      position: nextPos,
      cover_url: null,
      cover_y: 50,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    setSel(id)
    if (folderObj) setCollapsedFolders((prev) => ({ ...prev, [folderObj.id]: false }))
  }

  const duplicateNote = (note: Note) => {
    const group = getGroupNotes(false, effectiveFolderId(note))
    const idx = group.findIndex((n) => n.id === note.id)
    const nextNote = idx >= 0 ? group[idx + 1] : undefined
    const position = idx >= 0
      ? posBetween(note.position, nextNote?.position)
      : (group.length ? Math.max(...group.map((n) => n.position ?? 0)) + 1 : 1)
    const now = new Date().toISOString()
    const id = uid()
    add('notes', {
      ...note,
      id,
      title: note.title + ' (копия)',
      pinned: false,
      position,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    setSel(id)
    toast('Заметка дублирована')
  }

  const canMoveNote = (noteId: string, dir: -1 | 1) => {
    const note = notes.find((n) => n.id === noteId)
    if (!note) return false
    const group = getGroupNotes(note.pinned, effectiveFolderId(note))
    const idx = group.findIndex((n) => n.id === noteId)
    const target = idx + dir
    return idx >= 0 && target >= 0 && target < group.length
  }

  const moveNoteOrder = (noteId: string, dir: -1 | 1) => {
    const note = notes.find((n) => n.id === noteId)
    if (!note) return
    const fid = effectiveFolderId(note)
    const group = getGroupNotes(note.pinned, fid)
    const from = group.findIndex((n) => n.id === noteId)
    const to = from + dir
    if (from < 0 || to < 0 || to >= group.length) return
    const reordered = arrayMove(group, from, to)
    reordered.forEach((n, idx) => {
      if (n.position !== idx + 1) patch('notes', n.id, { position: idx + 1 })
    })
  }

  const requestDeleteFolder = (folder: NoteFolder) => {
    const count = notes.filter((n) => n.folder_id === folder.id).length
    if (count === 0) {
      del('note_folders', folder.id)
      if (folderFilter === folder.id) setFolderFilter('')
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

  const toggleList = () => {
    const next = !listHidden
    localStorage.setItem('notes-list-hidden', next ? '1' : '0')
    setListHidden(next)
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

      if (overId.startsWith('note:')) {
        const overNoteId = overId.slice(5)
        if (overNoteId === noteId) return
        const overNote = notes.find((n) => n.id === overNoteId)
        if (!overNote) return
        const targetPinned = overNote.pinned
        const targetFolderId = targetPinned ? effectiveFolderId(note) : effectiveFolderId(overNote)
        const group = getGroupNotes(targetPinned, targetFolderId)
        const sameGroup = note.pinned === targetPinned && (targetPinned || effectiveFolderId(note) === targetFolderId)

        if (sameGroup) {
          const from = group.findIndex((n) => n.id === note.id)
          const to = group.findIndex((n) => n.id === overNote.id)
          if (from < 0 || to < 0 || from === to) return
          const orderedIds = arrayMove(group.map((n) => n.id), from, to)
          commitNoteOrder(note.id, targetPinned, targetFolderId, orderedIds, to, group)
        } else {
          const without = group.filter((n) => n.id !== note.id).map((n) => n.id)
          let index = without.indexOf(overNote.id)
          if (index < 0) index = without.length
          const orderedIds = [...without.slice(0, index), note.id, ...without.slice(index)]
          commitNoteOrder(note.id, targetPinned, targetFolderId, orderedIds, index, group)
          const targetFolder = targetFolderId ? folders.find((f) => f.id === targetFolderId) : undefined
          if (!targetPinned && targetFolder) setCollapsedFolders((p) => ({ ...p, [targetFolder.id]: false }))
          toast(targetPinned ? 'Заметка закреплена' : targetFolder ? `Перенесено в «${targetFolder.name}»` : 'Перенесено в «Без папки»')
        }
        return
      }

      if (overId === 'drop-pinned') {
        if (!note.pinned) {
          const group = getGroupNotes(true, null)
          const nextPos = group.length ? Math.max(...group.map((n) => n.position ?? 0)) + 1 : 1
          patch('notes', note.id, { pinned: true, position: nextPos })
          toast('Заметка закреплена')
        }
        return
      }
      if (overId.startsWith('drop-folder:')) {
        const target = overId.slice(12)
        const nextFolderId = target === 'none' ? null : target
        const targetFolder = nextFolderId ? folders.find((f) => f.id === nextFolderId) : undefined
        if (effectiveFolderId(note) !== nextFolderId || note.pinned) {
          const group = getGroupNotes(false, nextFolderId)
          const nextPos = group.length ? Math.max(...group.map((n) => n.position ?? 0)) + 1 : 1
          patch('notes', note.id, {
            folder_id: nextFolderId,
            folder: targetFolder?.name ?? '',
            pinned: false,
            position: nextPos,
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
        <button type="button" className="btn" onClick={() => createNote(undefined, 'moodboard')}>
          <LayoutGrid size={15} />Мудборд
        </button>
        <button type="button" className="btn primary" onClick={() => createNote()}>
          <Plus size={15} />Заметка
        </button>
      </div>

      <div className="page-body">
        <div className="notes">
          {listHidden && (
            <button
              type="button"
              className="notes-list-tab"
              onClick={toggleList}
              title="Показать папки и заметки"
              aria-label="Показать папки и заметки"
            >
              <PanelLeftOpen size={15} />
              <span>Показать папки и заметки</span>
            </button>
          )}
          <div className={'notes-list-wrap' + (listHidden ? ' is-hidden' : '')} aria-hidden={listHidden}>
              <div className="notes-list-head">
                <div className="search">
                  <Search size={14} />
                  <input data-search={listHidden ? undefined : true} className="input" style={{ width: '100%' }} placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={toggleList}
                  title="Свернуть папки и заметки"
                  aria-label="Свернуть папки и заметки"
                >
                  <PanelLeftClose size={16} />
                </button>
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
                          <SortableContext items={pinnedNotes.map((n) => 'note:' + n.id)} strategy={verticalListSortingStrategy}>
                            {pinnedNotes.map((n, idx) => (
                              <SortableNoteItem
                                key={n.id}
                                note={n}
                                active={current?.id === n.id}
                                showPin
                                canMoveUp={!q.trim() && idx > 0}
                                canMoveDown={!q.trim() && idx < pinnedNotes.length - 1}
                                onSelect={() => setSel(n.id)}
                                onMove={(dir) => moveNoteOrder(n.id, dir)}
                                onContext={(x, y) => setCtx({ kind: 'note', noteId: n.id, x, y })}
                              />
                            ))}
                          </SortableContext>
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
                        canReorderNotes={!q.trim()}
                        onToggle={() => setCollapsedFolders((p) => ({ ...p, [f.id]: !p[f.id] }))}
                        onCreateNote={() => createNote(f.id)}
                        onSelectNote={setSel}
                        onMoveNote={moveNoteOrder}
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
                            {!isCollapsed && (
                              <SortableContext items={uncategorizedVisible.map((n) => 'note:' + n.id)} strategy={verticalListSortingStrategy}>
                                {uncategorizedVisible.map((n, idx) => (
                                  <SortableNoteItem
                                    key={n.id}
                                    note={n}
                                    active={current?.id === n.id}
                                    canMoveUp={!q.trim() && idx > 0}
                                    canMoveDown={!q.trim() && idx < uncategorizedVisible.length - 1}
                                    onSelect={() => setSel(n.id)}
                                    onMove={(dir) => moveNoteOrder(n.id, dir)}
                                    onContext={(x, y) => setCtx({ kind: 'note', noteId: n.id, x, y })}
                                  />
                                ))}
                              </SortableContext>
                            )}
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

                {createPortal(
                  <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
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
                  </DragOverlay>,
                  document.body,
                )}
              </DndContext>
          </div>

          {current ? (
            <Editor
              key={current.id}
              note={current}
              folders={folders}
              listHidden={listHidden}
              onToggleList={toggleList}
              onCreateFolderForNote={(noteId) => setFolderModal({ folder: null, assignNoteId: noteId })}
              onSelectNote={(noteId) => {
                setSel(noteId)
                setQ('')
                setFolderFilter('')
              }}
            />
          ) : (
            <div style={{ flex: 1 }}>
              <EmptyState>Создайте первую заметку или организуйте разделы в папках слева.</EmptyState>
            </div>
          )}
        </div>
      </div>

      {ctx && createPortal(
        <SidebarContextMenu
          ctx={ctx}
          folders={folders}
          allCollapsed={allCollapsed}
          onClose={() => setCtx(null)}
          onCreateNoteInFolder={(fid) => createNote(fid, 'doc')}
          onCreateMoodboardInFolder={(fid) => createNote(fid, 'moodboard')}
          onEditFolder={(f) => setFolderModal({ folder: f })}
          onMoveFolder={moveFolderOrder}
          onMoveNote={moveNoteOrder}
          canMoveNote={canMoveNote}
          onToggleCollapseAll={toggleCollapseAll}
          onDeleteFolder={requestDeleteFolder}
          onNewFolderForNote={(noteId) => setFolderModal({ folder: null, assignNoteId: noteId })}
          onDuplicateNote={duplicateNote}
        />,
        document.body,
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
