import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  DndContext, DragOverlay, closestCenter, pointerWithin, type CollisionDetection, type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useDragSensors } from '../../lib/dragSensors'
import { unescapeMarkdown } from '../../lib/markdownText'
import { stripNoteSyntax } from '../../lib/textColors'
import {
  ChevronDown, ChevronRight, FolderPlus, PanelLeftOpen, Pin, Plus, Search,
} from 'lucide-react'
import { usePick, byPos } from '../../store'
import { EmptyState } from '../../components/ui'
import { posBetween, uid } from '../../lib/positions'
import { notePath, type NoteNavState } from '../../lib/notesNav'
import { PHONE, useMediaQuery } from '../../lib/useMediaQuery'
import { noteMarkdown } from '../../lib/legacyMoodboard'
import { DeleteFolderModal, FolderModal } from './FolderModal'
import type { Note, NoteFolder } from '../../data/types'
import { NoteEditor } from './NoteEditor'
import { DropSection, SidebarContextMenu, SortableFolderGroup, SortableNoteItem, type SidebarCtx } from './NotesSidebar'

const byNotePos = (a: Note, b: Note) =>
  (a.position ?? 0) - (b.position ?? 0) || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)

const COLLAPSED_KEY = 'notes-collapsed-folders'

function storedCollapsed(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

/** Последняя открытая заметка: к ней возвращаемся с доски */
let lastNoteId: string | null = null

export default function NotesPage() {
  const { noteId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { notes, note_folders, add, patch, del, me, toast } = usePick('notes', 'note_folders', 'add', 'patch', 'del', 'me', 'toast')
  const [q, setQ] = useState('')
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>(storedCollapsed)
  const [listHidden, setListHidden] = useState(() => localStorage.getItem('notes-list-hidden') === '1')
  // На телефоне виден либо список, либо открытая заметка
  const phone = useMediaQuery(PHONE)
  const noteOpen = !!noteId
  const listScroll = useRef(0)
  const openNote = (id: string) => {
    if (!noteOpen) listScroll.current = window.scrollY
    if (id === noteId) return
    const state: NoteNavState = { fromList: !noteOpen }
    navigate(notePath(id), { state })
  }
  const [folderModal, setFolderModal] = useState<{ folder: NoteFolder | null; assignNoteId?: string } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<NoteFolder | null>(null)
  const [ctx, setCtx] = useState<SidebarCtx | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const sensors = useDragSensors()
  const folders = useMemo(() => [...note_folders].sort(byPos), [note_folders])
  const folderIdSet = useMemo(() => new Set(folders.map((f) => f.id)), [folders])

  const navState = location.state as NoteNavState | null
  const closeNote = () => {
    if (navState?.fromList) navigate(-1)
    else navigate('/notes', { replace: true })
  }

  // Пришли по ссылке, из поиска или по прямому адресу: заметка должна быть видна в списке
  const mountedRef = useRef(false)
  useEffect(() => {
    const direct = !mountedRef.current
    mountedRef.current = true
    if (!noteId || (!direct && !navState?.reveal)) return
    setQ('')
    const target = notes.find((n) => n.id === noteId)
    if (target?.folder_id && !target.pinned) {
      setCollapsedFolders((prev) => ({ ...prev, [target.folder_id!]: false }))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  useEffect(() => {
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsedFolders)) } catch { /* ignore */ }
  }, [collapsedFolders])

  // Открытую заметку удалили: уходим с её адреса. Если её не было с самого начала, об этом скажет страница
  const opened = noteId ? notes.find((n) => n.id === noteId) : undefined
  const seenRef = useRef<string | null>(null)
  useEffect(() => {
    if (opened) {
      seenRef.current = opened.id
      lastNoteId = opened.id
    } else if (noteId && seenRef.current === noteId) {
      navigate('/notes', { replace: true })
    }
  }, [noteId, opened, navigate])

  useLayoutEffect(() => {
    if (phone) window.scrollTo(0, noteOpen ? 0 : listScroll.current)
  }, [phone, noteOpen, noteId])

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
    const byId = new Map(groupNotes.map((n) => [n.id, n]))
    const before = orderedIds[index - 1] ? byId.get(orderedIds[index - 1]) : undefined
    const after = orderedIds[index + 1] ? byId.get(orderedIds[index + 1]) : undefined
    const basePatch: Partial<Note> = {
      pinned: targetPinned,
      ...(targetPinned ? {} : { folder_id: targetFolderId }),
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
        const searchableBody = unescapeMarkdown(stripNoteSyntax(noteMarkdown(n.content)))
        return !query ||
          (n.title + ' ' + searchableBody + ' ' + (folderObj?.name ?? '')).toLowerCase().includes(query)
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || byNotePos(a, b))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notes, q, folders, folderIdSet])

  const pinnedNotes = useMemo(() => filtered.filter((n) => n.pinned), [filtered])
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

  const current = noteId ? opened : (notes.find((n) => n.id === lastNoteId) ?? filtered[0])

  // На компьютере заметка видна всегда, поэтому и адрес сразу её
  const defaultId = !phone && !noteId ? current?.id : undefined
  useEffect(() => {
    if (defaultId) navigate({ pathname: notePath(defaultId), search: location.search }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultId])

  const createNote = (folderId?: string | null) => {
    const targetId = folderId !== undefined
      ? folderId
      : (current ? effectiveFolderId(current) : folders[0]?.id ?? null)
    const folderObj = targetId ? folders.find((f) => f.id === targetId) : undefined
    const group = getGroupNotes(false, folderObj?.id ?? null)
    const nextPos = group.length ? Math.max(...group.map((n) => n.position ?? 0)) + 1 : 1
    const now = new Date().toISOString()
    const id = uid()
    add('notes', {
      id,
      title: 'Без названия',
      content: '',
      icon: folderObj?.icon ?? '📄',
      folder_id: folderObj?.id ?? null,
      pinned: false,
      position: nextPos,
      cover_url: null,
      cover_y: 50,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    openNote(id)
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
    openNote(id)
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

  const showNote = !phone || noteOpen
  const hidden = phone ? noteOpen : listHidden

  return (
    <>
      <div className="page-body notes-body">
        <div className="notes">
          <div className={'notes-list-wrap' + (hidden ? ' is-hidden' : '')} aria-hidden={hidden}>
              <div className="notes-list-head">
                <div className="search">
                  <Search size={14} />
                  <input data-search={hidden ? undefined : true} className="input" style={{ width: '100%' }} placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <button type="button" className="icon-btn" onClick={() => setFolderModal({ folder: null })} title="Новая папка" aria-label="Новая папка">
                  <FolderPlus size={16} />
                </button>
                <button type="button" className="icon-btn" onClick={() => createNote()} title="Новая заметка" aria-label="Новая заметка">
                  <Plus size={17} />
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
                            <Pin size={12} /><span>Закреплённые</span>
                          </div>
                          <SortableContext items={pinnedNotes.map((n) => 'note:' + n.id)} strategy={verticalListSortingStrategy}>
                            {pinnedNotes.map((n) => (
                              <SortableNoteItem
                                key={n.id}
                                note={n}
                                active={current?.id === n.id}
                                showPin
                                onSelect={() => openNote(n.id)}
                                onContext={(x, y) => setCtx({ kind: 'note', noteId: n.id, x, y })}
                              />
                            ))}
                          </SortableContext>
                        </>
                      )}
                    </DropSection>
                  )}

                  <SortableContext items={folders.map((f) => 'folder:' + f.id)} strategy={verticalListSortingStrategy}>
                    {folders.map((f) => (
                      <SortableFolderGroup
                        key={f.id}
                        folder={f}
                        items={notesByFolder.get(f.id) ?? []}
                        isCollapsed={!!collapsedFolders[f.id]}
                        currentId={current?.id}
                        isDraggingNote={isDraggingNote}
                        onToggle={() => setCollapsedFolders((p) => ({ ...p, [f.id]: !p[f.id] }))}
                        onCreateNote={() => createNote(f.id)}
                        onSelectNote={openNote}
                        onFolderMenu={(x, y) => setCtx({ kind: 'folder', folderId: f.id, x, y })}
                        onNoteMenu={(noteId, x, y) => setCtx({ kind: 'note', noteId, x, y })}
                        onEditFolder={() => setFolderModal({ folder: f })}
                      />
                    ))}
                  </SortableContext>

                  {(uncategorizedVisible.length > 0 || isDraggingNote) && (
                    <DropSection id="drop-folder:none" disabled={!isDraggingNote}>
                      {() => {
                        const isCollapsed = !!collapsedFolders['__none__']
                        return (
                          <>
                            <div className="folder-head" onClick={() => setCollapsedFolders((p) => ({ ...p, __none__: !p.__none__ }))}>
                              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                              <span className="folder-icon">📄</span>
                              <span className="folder-name">Без папки</span>
                              {uncategorizedVisible.length > 0 && <span className="folder-cnt">{uncategorizedVisible.length}</span>}
                              <div className="folder-actions" onClick={(e) => e.stopPropagation()}>
                                <button type="button" className="icon-btn sm" onClick={() => createNote(null)} title="Новая заметка без папки">
                                  <Plus size={13} />
                                </button>
                              </div>
                            </div>
                            {!isCollapsed && (
                              <SortableContext items={uncategorizedVisible.map((n) => 'note:' + n.id)} strategy={verticalListSortingStrategy}>
                                {uncategorizedVisible.map((n) => (
                                  <SortableNoteItem
                                    key={n.id}
                                    note={n}
                                    active={current?.id === n.id}
                                    onSelect={() => openNote(n.id)}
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

                  {filtered.length === 0 && (q.trim() || folders.length === 0) && (
                    <div className="muted" style={{ padding: 10, fontSize: 12 }}>
                      {q.trim() ? 'Ничего не найдено' : 'Создайте папку или первую заметку'}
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
                        <span className="folder-name">{dragFolder.name}</span>
                      </div>
                    ) : null}
                  </DragOverlay>,
                  document.body,
                )}
              </DndContext>
          </div>

          {showNote && (current ? (
            <NoteEditor
              key={current.id}
              note={current}
              folders={folders}
              listHidden={listHidden}
              onToggleList={toggleList}
              onBack={phone ? closeNote : undefined}
              onCreateFolderForNote={(noteId) => setFolderModal({ folder: null, assignNoteId: noteId })}
              onSelectNote={(noteId) => {
                openNote(noteId)
                setQ('')
              }}
            />
          ) : noteId ? (
            <div style={{ flex: 1 }}>
              <EmptyState>Заметка не найдена. Возможно, её удалили.</EmptyState>
              <div className="row-actions" style={{ justifyContent: 'center' }}>
                <button type="button" className="btn" onClick={() => navigate('/notes', { replace: true })}>К заметкам</button>
              </div>
            </div>
          ) : (
            <div style={{ flex: 1 }}>
              <EmptyState>{q.trim() ? 'Ничего не найдено.' : 'Заметок пока нет.'}</EmptyState>
              <div className="row-actions" style={{ justifyContent: 'center' }}>
                {listHidden && (
                  <button type="button" className="btn" onClick={toggleList}><PanelLeftOpen size={15} />Показать список</button>
                )}
                {!q.trim() && (
                  <button type="button" className="btn primary" onClick={() => createNote()}><Plus size={15} />Создать заметку</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {ctx && createPortal(
        <SidebarContextMenu
          ctx={ctx}
          folders={folders}
          allCollapsed={allCollapsed}
          onClose={() => setCtx(null)}
          onCreateNoteInFolder={(fid) => createNote(fid)}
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
              patch('notes', folderModal.assignNoteId, {
                folder_id: newFolderId,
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
          onClose={() => setDeletingFolder(null)}
        />
      )}
    </>
  )
}
