import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { useSyncedText } from '../../lib/useSyncedText'
import {
  Check, ChevronLeft, History, Image as ImageIcon, Link2, ListTree, Maximize2, MessageSquare, Minimize2, MoreHorizontal, MoveVertical,
  PanelLeftClose, PanelLeftOpen, Pencil, Pin, PinOff, Trash2, Upload,
} from 'lucide-react'
import { api } from '../../data'
import { usePick, useStore } from '../../store'
import { uid } from '../../lib/positions'
import { PHONE, useMediaQuery } from '../../lib/useMediaQuery'
import type { Anchor } from '../../lib/commentAnchor'
import { ConfirmDialog, prio, useOpenTask } from '../../components/ui'
import { PopMenu } from '../../components/PopMenu'
import { EmojiPicker } from '../../components/EmojiPicker'
import { LazyRichDocEditor, type DocHeading, type RichEditorHandle } from '../../components/editor/LazyRichDocEditor'
import { relTime } from '../../lib/dates'
import { IMAGE_ACCEPT } from '../../lib/media'
import { copyNoteLink } from '../../lib/copyNoteLink'
import { NOTE_COVER_PRESETS, noteUrl, resolveNoteCover } from '../../lib/notesNav'
import { GAMEDEV_TEMPLATES, type GamedevTemplate } from '../../lib/templates'
import { noteMarkdown } from '../../lib/legacyMoodboard'
import { DRAFT_ID, NoteComments } from './NoteComments'
import { NoteHistory } from './NoteHistory'
import { NoteToc, useNarrowToc } from './NoteToc'
import { NoteViewers } from './NoteViewers'
import type { Note, NoteFolder, NoteVersion } from '../../data/types'

/** Название в том виде, в каком оно хранится */
const cleanTitle = (title: string) => title.trim() || 'Без названия'

export function NoteEditor({
  note,
  folders,
  listHidden,
  onToggleList,
  onBack,
  onCreateFolderForNote,
  onSelectNote,
}: {
  note: Note
  folders: NoteFolder[]
  listHidden: boolean
  onToggleList: () => void
  /** Есть только на телефоне: там список и заметка — отдельные экраны */
  onBack?: () => void
  onCreateFolderForNote: (noteId: string) => void
  onSelectNote: (noteId: string) => void
}) {
  const { add, patch, del, profiles, notes, note_comments, notifications, tasks, columns, me, toast, visitNote } = usePick('add', 'patch', 'del', 'profiles', 'notes', 'note_comments', 'notifications', 'tasks', 'columns', 'me', 'toast', 'visitNote')
  const { open: openTask } = useOpenTask()
  const [title, setTitle] = useState(note.title)
  const stored = useMemo(() => noteMarkdown(note.content), [note.content])
  const [content, setContent] = useState(stored)
  const [icon, setIcon] = useState(note.icon)
  const [coverUrl, setCoverUrl] = useState<string | null>(note.cover_url ?? null)
  const [coverY, setCoverY] = useState<number>(typeof note.cover_y === 'number' ? note.cover_y : 50)
  const [uploading, setUploading] = useState(false)
  const [coverUploading, setCoverUploading] = useState(false)
  // Заметка открывается для чтения. Пустую читать незачем, её сразу пишут
  const [locked, setLocked] = useState(() => !!stored.trim())
  const [wide, setWide] = useState(() => localStorage.getItem('notes-wide') === '1')
  // null — панель открывается сама, как только в заметке есть разделы
  const [tocOpen, setTocOpen] = useState<boolean | null>(null)
  const narrowToc = useNarrowToc()
  const canvasRef = useRef<HTMLDivElement>(null)
  const [headings, setHeadings] = useState<DocHeading[]>([])
  const phone = useMediaQuery(PHONE)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const [commentOrder, setCommentOrder] = useState<string[] | null>(null)
  const [draft, setDraft] = useState<{ anchor: Anchor; text: string } | null>(null)
  const showToc = !commentsOpen && (tocOpen ?? (!narrowToc && headings.length > 0))
  const [menuOpen, setMenuOpen] = useState(false)
  const menuBtnRef = useRef<HTMLButtonElement>(null)
  const [iconPicker, setIconPicker] = useState(false)
  const [iconPos, setIconPos] = useState({ left: 24, top: 96 })
  const [coverPicker, setCoverPicker] = useState(false)
  const [coverPickerPos, setCoverPickerPos] = useState({ left: 24, top: 96 })
  const [coverTab, setCoverTab] = useState<'presets' | 'upload' | 'url'>('presets')
  const [coverLinkInput, setCoverLinkInput] = useState('')
  const [repositioning, setRepositioning] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [history, setHistory] = useState(false)

  const iconBtnRef = useRef<HTMLButtonElement>(null)
  const coverFileRef = useRef<HTMLInputElement>(null)
  const coverBannerRef = useRef<HTMLDivElement>(null)
  const titleRef = useRef<HTMLTextAreaElement>(null)

  // Длинное название переносится на новые строки, а не обрезается
  useLayoutEffect(() => {
    const el = titleRef.current
    if (!el) return
    const fit = () => {
      el.style.height = '0'
      el.style.height = el.scrollHeight + 'px'
    }
    fit()
    let width = el.clientWidth
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return
      width = el.clientWidth
      fit()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [title, locked])
  const editorApiRef = useRef<RichEditorHandle | null>(null)
  const deletedRef = useRef(false)
  const latestRef = useRef({
    title,
    content,
    icon,
    coverUrl,
    coverY,
    noteTitle: note.title,
    noteContent: stored,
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
    noteContent: stored,
    noteIcon: note.icon,
    noteCoverUrl: note.cover_url ?? null,
    noteCoverY: typeof note.cover_y === 'number' ? note.cover_y : 50,
    meId: me?.id ?? null,
  }

  // Пока в поле печатают, его не трогаем. Если курсор просто стоит, чужое название надо принять, иначе своё старое его затрёт
  const seenTitleRef = useRef(note.title)
  useEffect(() => {
    const untouched = latestRef.current.title === seenTitleRef.current
    seenTitleRef.current = note.title
    if (untouched || document.activeElement !== titleRef.current) setTitle(note.title)
  }, [note.title])
  const markContentSaved = useSyncedText({
    stored, local: content, setLocal: setContent, busy: uploading, editorApiRef,
  })
  const unsaved = useStore((s) => !!s.unsaved['notes:' + note.id] || !!s.unsent['notes:' + note.id])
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
    cleanTitle(title) !== note.title ||
    content !== stored ||
    icon !== note.icon ||
    (coverUrl ?? null) !== (note.cover_url ?? null) ||
    coverY !== (typeof note.cover_y === 'number' ? note.cover_y : 50)

  const flush = () => {
    if (deletedRef.current || !useStore.getState().notes.some((n) => n.id === note.id)) return
    const cur = latestRef.current
    const nextTitle = cleanTitle(cur.title)
    const cleanIcon = cur.icon || '📄'
    if (
      nextTitle !== cur.noteTitle ||
      cur.content !== cur.noteContent ||
      cleanIcon !== cur.noteIcon ||
      cur.coverUrl !== cur.noteCoverUrl ||
      cur.coverY !== cur.noteCoverY
    ) {
      markContentSaved(cur.content)
      patch('notes', note.id, {
        title: nextTitle,
        content: cur.content,
        icon: cleanIcon,
        cover_url: cur.coverUrl,
        cover_y: cur.coverY,
        updated_at: new Date().toISOString(),
        updated_by: cur.meId,
      })
      // Цитату под комментарием поправили: остальные должны найти её по новому тексту
      if (cur.content !== cur.noteContent) {
        for (const { id, anchor } of editorApiRef.current?.movedComments() ?? []) {
          if (id !== DRAFT_ID) patch('note_comments', id, anchor)
        }
      }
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
      window.removeEventListener('pointercancel', onUp)
      patch('notes', note.id, {
        cover_y: lastVal,
        updated_at: new Date().toISOString(),
        updated_by: me?.id ?? null,
      })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  const restoreVersion = async (v: NoteVersion) => {
    try {
      // Текущий текст тоже остаётся в истории
      const current = latestRef.current.content
      if (current.trim()) {
        await api.addNoteVersion({
          note_id: note.id, title: cleanTitle(latestRef.current.title), content: current,
          author_id: me?.id ?? null, created_at: new Date().toISOString(),
        })
      }
      const text = noteMarkdown(v.content)
      setContent(text)
      editorApiRef.current?.setMarkdown(text)
      toast('Версия возвращена. Предыдущий текст сохранён в истории')
    } catch (err) {
      toast('Не удалось вернуть версию: ' + (err as Error).message)
    }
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

  const threads = useMemo(() => note_comments.filter((c) => c.note_id === note.id && !c.parent_id), [note_comments, note.id])
  const replies = useMemo(() => note_comments.filter((c) => c.note_id === note.id && c.parent_id), [note_comments, note.id])
  const openThreads = threads.filter((t) => !t.resolved_at).length
  const draftAnchor = draft?.anchor
  const marks = useMemo(() => [
    ...threads.map(({ id, quote, prefix, suffix, resolved_at }) => ({ id, quote, prefix, suffix, resolved: !!resolved_at })),
    ...(draftAnchor ? [{ id: DRAFT_ID, ...draftAnchor, resolved: false }] : []),
  ], [threads, draftAnchor])

  // На телефоне панель закрывает низ экрана, поэтому нужное место поднимаем к верху
  const showInText = (id: string) => editorApiRef.current?.scrollToComment(id, phone ? 'start' : 'center')
  const pickComment = (id: string) => {
    setActiveComment(id || null)
    if (id) setCommentsOpen(true)
  }
  const closeComments = () => {
    setCommentsOpen(false)
    setActiveComment(null)
  }
  const addComment = (parentId: string | null, body: string, anchor: Anchor = { quote: '', prefix: '', suffix: '' }) => {
    const id = uid()
    add('note_comments', {
      id, note_id: note.id, parent_id: parentId, author_id: me?.id ?? null, body, ...anchor,
      resolved_at: null, resolved_by: null, created_at: new Date().toISOString(),
    })
    return id
  }

  // Пришли по уведомлению: /notes/<id>?comment=<обсуждение>
  const location = useLocation()
  const navigate = useNavigate()
  const linkedRef = useRef<string | null>(null)
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const id = params.get('comment')
    if (!id) return
    linkedRef.current = id
    setCommentsOpen(true)
    setActiveComment(id)
    // Адрес своё отработал: иначе любая смена параметров, например открытие задачи, снова раскроет панель
    params.delete('comment')
    navigate({ pathname: location.pathname, search: params.toString() }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key, location.search])
  useEffect(() => {
    const id = linkedRef.current
    if (!id || !commentOrder?.includes(id)) return
    linkedRef.current = null
    showInText(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [commentOrder, activeComment, location.key])

  useEffect(() => {
    if (!me || !commentsOpen) return
    const here = new Set(threads.map((t) => t.id))
    notifications
      .filter((n) => n.user_id === me.id && !n.read && n.note_comment_id && here.has(n.note_comment_id))
      .forEach((n) => patch('notifications', n.id, { read: true }))
  }, [me, commentsOpen, notifications, threads, patch])

  useEffect(() => {
    visitNote(note.id, !locked)
    return () => visitNote(null, false)
  }, [visitNote, note.id, locked])

  const cover = resolveNoteCover(coverUrl, coverY)

  // Где поставить курсор, когда включится правка: место в тексте или название
  const cursorRef = useRef<number | 'title' | null>(null)
  useEffect(() => {
    if (locked) return
    const at = cursorRef.current
    cursorRef.current = null
    if (at === 'title') titleRef.current?.focus()
    else if (at !== null) editorApiRef.current?.focusAt(at)
  }, [locked])

  useEffect(() => {
    if (!locked) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (document.querySelector('.overlay, .lightbox-overlay, .spotlight-overlay, .notif-popover, .ctx-menu')) return
      if (e.key.toLowerCase() === 'e' || e.code === 'KeyE') {
        e.preventDefault()
        setLocked(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked])

  const editFromDoubleClick = (e: React.MouseEvent) => {
    if (!locked) return
    const el = e.target as HTMLElement
    if (el.closest('a, button, input, label, img, video, audio, .doc-img-block, .doc-audio-block, .note-ref, .task-ref')) return
    if (el.closest('.gdd-title')) cursorRef.current = 'title'
    else if (el.closest('.ProseMirror')) cursorRef.current = editorApiRef.current?.posAt(e.clientX, e.clientY) ?? null
    else return
    setLocked(false)
  }

  const finishEditing = () => {
    setLocked(true)
    setIconPicker(false)
    setCoverPicker(false)
    setRepositioning(false)
  }

  const toggleWide = () => {
    setWide((w) => {
      const next = !w
      localStorage.setItem('notes-wide', next ? '1' : '0')
      return next
    })
  }

  const who = profiles.find((p) => p.id === note.updated_by)
  const folder = folders.find((f) => f.id === note.folder_id)
  const edited = `${who ? who.name + ', ' : ''}${relTime(note.updated_at)}`

  return (
    <div className="note-editor gdd-shell">
      <div className="gdd-topbar">
        <div className="gdd-topbar-left">
          {onBack ? (
            <button type="button" className="note-back" onClick={onBack}>
              <ChevronLeft size={17} />Заметки
            </button>
          ) : (
            <button
              type="button"
              className="icon-btn sm"
              onClick={onToggleList}
              title={listHidden ? 'Показать список' : 'Скрыть список'}
              aria-label={listHidden ? 'Показать список' : 'Скрыть список'}
            >
              {listHidden ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
            </button>
          )}

          {locked ? (
            <span className="note-crumb">{folder ? folder.name : 'Без папки'}</span>
          ) : (
            <select
              className="note-folder-sel"
              value={folder?.id ?? ''}
              onChange={(e) => {
                if (e.target.value === '__new__') { onCreateFolderForNote(note.id); return }
                const nextId = e.target.value || null
                patch('notes', note.id, {
                  folder_id: nextId,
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
          )}
          {!onBack && (
            <>
              <span className="note-crumb-sep" aria-hidden>/</span>
              <span className="note-crumb current">{title || 'Без названия'}</span>
            </>
          )}
        </div>

        <div className="gdd-topbar-right">
          <span className="gdd-status muted" role="status" title={`Изменено: ${edited}`}>
            {uploading || coverUploading
              ? 'Загрузка файлов…'
              : unsaved
              ? 'Не сохранено — повторяем попытку…'
              : dirty
              ? 'Сохранение…'
              : locked || onBack ? '' : 'Сохранено'}
          </span>
          <NoteViewers noteId={note.id} limit={phone ? 2 : 4} />
          {locked ? (
            <button type="button" className="btn sm" onClick={() => setLocked(false)} title="Редактировать (E или двойной клик по тексту)">
              <Pencil size={13} />Редактировать
            </button>
          ) : (
            <button type="button" className="btn sm" onClick={finishEditing} title="Вернуться к чтению. Правки сохраняются сами">
              <Check size={13} />Готово
            </button>
          )}
          <button
            type="button"
            className={'icon-btn sm nc-toggle' + (commentsOpen ? ' active-tool' : '')}
            onClick={() => (commentsOpen ? closeComments() : setCommentsOpen(true))}
            title={commentsOpen ? 'Скрыть комментарии' : 'Комментарии'}
            aria-label={openThreads ? `Комментарии: ${openThreads}` : 'Комментарии'}
            aria-pressed={commentsOpen}
          >
            <MessageSquare size={15} />
            {openThreads > 0 && <span className="nc-count">{openThreads}</span>}
          </button>
          <button
            type="button"
            className={'icon-btn sm' + (showToc ? ' active-tool' : '')}
            onClick={() => { closeComments(); setTocOpen(!showToc) }}
            title={showToc ? 'Скрыть оглавление' : 'Показать оглавление'}
          >
            <ListTree size={15} />
          </button>
          <button
            ref={menuBtnRef}
            type="button"
            className="icon-btn sm"
            onClick={() => setMenuOpen((v) => !v)}
            title="Другие действия"
            aria-label="Другие действия"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal size={15} />
          </button>
          {menuOpen && menuBtnRef.current && (
            <PopMenu anchor={menuBtnRef.current} label="Действия с заметкой" onClose={() => setMenuOpen(false)}>
              <button type="button" className="ctx-item" role="menuitem" onClick={() => { setMenuOpen(false); patch('notes', note.id, { pinned: !note.pinned }) }}>
                {note.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                <span>{note.pinned ? 'Открепить' : 'Закрепить'}</span>
              </button>
              <button type="button" className="ctx-item" role="menuitem" onClick={() => { setMenuOpen(false); void copyNoteLink(noteUrl(note.id)) }}>
                <Link2 size={14} /><span>Скопировать ссылку</span>
              </button>
              <button type="button" className="ctx-item" role="menuitem" onClick={() => { setMenuOpen(false); flush(); setHistory(true) }}>
                <History size={14} /><span>История версий</span>
              </button>
              {!onBack && (
                <button type="button" className="ctx-item" role="menuitemcheckbox" aria-checked={wide} onClick={() => { setMenuOpen(false); toggleWide() }}>
                  {wide ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                  <span className="ctx-text">На всю ширину</span>
                  {wide && <Check size={13} />}
                </button>
              )}
              <div className="ctx-sep" />
              <button type="button" className="ctx-item danger" role="menuitem" onClick={() => { setMenuOpen(false); setConfirm(true) }}>
                <Trash2 size={14} /><span>Удалить заметку</span>
              </button>
              <div className="ctx-sep" />
              <div className="note-menu-info">Изменено: {edited}</div>
            </PopMenu>
          )}
        </div>
      </div>

      <div className="gdd-body-wrap">
        <div ref={canvasRef} className={'gdd-canvas' + (cover.kind !== 'none' ? ' has-cover' : '')}>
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

          <div className={'gdd-page' + (wide ? ' wide' : listHidden ? ' roomy' : '') + (cover.kind !== 'none' ? ' with-cover' : '')} onDoubleClick={editFromDoubleClick}>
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
                  <textarea
                    ref={titleRef}
                    rows={1}
                    className="gdd-title"
                    placeholder="Без названия"
                    value={title}
                    onChange={(e) => setTitle(e.target.value.replace(/\s*\n\s*/g, ' '))}
                    onBlur={() => setTitle(cleanTitle(title))}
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
              </div>
            )}

            <LazyRichDocEditor
              value={content}
              onChange={setContent}
              onUploadingChange={setUploading}
              onHeadingsChange={setHeadings}
              onSectionAdded={() => { if (!narrowToc) setTocOpen(true) }}
              editable={!locked}
              variant="document"
              sourceNote={{ id: note.id, title: title.trim() || 'Без названия' }}
              comments={{
                items: marks,
                activeId: activeComment,
                onPick: pickComment,
                onOrder: setCommentOrder,
                onCreate: (anchor) => {
                  setDraft((d) => ({ anchor, text: d?.text ?? '' }))
                  pickComment(DRAFT_ID)
                },
              }}
              placeholder="Начните писать диздок… Введите «/» для таблиц и врезок, «[[» для ссылок на заметки и задачи, или вставьте медиа (Ctrl+V)"
              editorApiRef={editorApiRef}
            />

            {(backlinks.notes.length > 0 || backlinks.tasks.length > 0) && (
              <div className="gdd-backlinks">
                <div className="gdd-backlinks-head">
                  <Link2 size={13} />
                  <span>Упоминается в ({backlinks.notes.length + backlinks.tasks.length})</span>
                </div>
                <div className="gdd-backlinks-list">
                  {backlinks.notes.map((bn) => {
                    return (
                      <button
                        key={bn.id}
                        type="button"
                        className="note-ref"
                        onClick={() => onSelectNote(bn.id)}
                      >
                        <span className="note-ref-ic">{bn.icon || '📄'}</span>
                        <span>{bn.title}</span>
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

        {commentsOpen && (
          <NoteComments
            threads={threads}
            replies={replies}
            order={commentOrder}
            activeId={activeComment}
            overlay={narrowToc}
            sheet={phone}
            draft={draft && { quote: draft.anchor.quote, text: draft.text }}
            onDraftText={(text) => setDraft((d) => d && { ...d, text })}
            onSubmitDraft={(body) => {
              if (!draft) return
              // Пока писали, текст вокруг могли поправить
              const id = addComment(null, body, editorApiRef.current?.commentAnchor(DRAFT_ID) ?? draft.anchor)
              setDraft(null)
              setActiveComment(id)
            }}
            onCancelDraft={() => { setDraft(null); setActiveComment(null) }}
            onPick={(id) => {
              pickComment(id)
              if (id) showInText(id)
            }}
            onReply={(threadId, body) => { addComment(threadId, body) }}
            onClose={closeComments}
          />
        )}

        {showToc && (
          <NoteToc
            headings={headings}
            canvasRef={canvasRef}
            overlay={narrowToc}
            locked={locked}
            onPick={(pos) => {
              editorApiRef.current?.scrollToPos(pos)
              if (narrowToc) setTocOpen(false)
            }}
            onAdd={() => {
              editorApiRef.current?.appendSection()
              if (narrowToc) setTocOpen(false)
            }}
            onClose={() => setTocOpen(false)}
          />
        )}
      </div>

      {history && <NoteHistory noteId={note.id} onRestore={(v) => { void restoreVersion(v) }} onClose={() => setHistory(false)} />}

      {confirm && (
        <ConfirmDialog
          text={`Заметка «${note.title}» переместится в корзину.`}
          onConfirm={() => { flush(); deletedRef.current = true; del('notes', note.id) }}
          onClose={() => setConfirm(false)}
        />
      )}
    </div>
  )
}

