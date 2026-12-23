import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Copy, FolderPlus, GripVertical, LayoutGrid,
  MoreHorizontal, Pencil, Pin, PinOff, Plus, Trash2,
} from 'lucide-react'
import { usePick } from '../../store'
import { useEsc } from '../../components/ui'
import { isMoodboardContent } from '../../lib/moodboard'
import type { Note, NoteFolder } from '../../data/types'

export type SidebarCtx =
  | { kind: 'folder'; folderId: string; x: number; y: number }
  | { kind: 'note'; noteId: string; x: number; y: number }

export function SortableNoteItem({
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

export function SortableFolderGroup({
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

export function DropSection({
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

export function SidebarContextMenu({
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
  const { notes, patch, del, me } = usePick('notes', 'patch', 'del', 'me')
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
    patch('notes', note.id, {
      folder_id: folderId,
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

