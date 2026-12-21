import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  Bold, CheckSquare, ChevronDown, ChevronRight, Folder, Heading2, ImagePlus, Link2,
  PanelLeftClose, PanelLeftOpen, Pin, PinOff, Plus, Search, Trash2,
} from 'lucide-react'
import { useStore } from '../../store'
import { ConfirmDialog, EmptyState, MarkdownView, prio, toggleMarkdownCheckbox } from '../../components/ui'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import { createTask } from '../../lib/tasks'
import { useImageUpload } from '../../lib/imageUpload'
import type { Note } from '../../data/types'

type ViewMode = 'edit' | 'split' | 'preview'

const DEFAULT_FOLDERS: { name: string; icon: string }[] = [
  { name: 'Геймдизайн', icon: '🎮' },
  { name: 'Лор', icon: '📜' },
  { name: 'Арт', icon: '🎨' },
  { name: 'Техчасть', icon: '⚙️' },
  { name: 'Звук', icon: '🎵' },
  { name: 'Общее', icon: '📄' },
]
const folderIcon = (name: string) => DEFAULT_FOLDERS.find((f) => f.name === name)?.icon ?? '📁'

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

function Editor({
  note,
  allFolders,
  listHidden,
  onToggleList,
}: {
  note: Note
  allFolders: string[]
  listHidden: boolean
  onToggleList: () => void
}) {
  const { patch, del, profiles, tasks, me } = useStore()
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const [icon, setIcon] = useState(note.icon)
  const [mode, setMode] = useState<ViewMode>(getInitialMode)
  const [customFolder, setCustomFolder] = useState(false)
  const [customFolderName, setCustomFolderName] = useState('')
  const [wiki, setWiki] = useState<{ start: number; end: number; query: string } | null>(null)
  const [wikiIdx, setWikiIdx] = useState(0)
  const [confirm, setConfirm] = useState(false)

  const iconRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const imgUpload = useImageUpload(setContent, contentRef)
  const deletedRef = useRef(false)
  const latestRef = useRef({ title, content, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null })
  latestRef.current = { title, content, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null }

  useEffect(() => { if (document.activeElement !== titleRef.current) setTitle(note.title) }, [note.title])
  useEffect(() => { if (document.activeElement !== contentRef.current) setContent(note.content) }, [note.content])
  useEffect(() => { if (document.activeElement !== iconRef.current) setIcon(note.icon) }, [note.icon])

  const changeMode = (m: ViewMode) => {
    setMode(m)
    localStorage.setItem('notes-view-mode', m)
  }

  const dirty = title !== note.title || content !== note.content || icon !== note.icon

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
    if (!dirty) return
    const h = setTimeout(flush, 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, icon])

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
    const before = content.slice(0, wiki.start)
    const after = content.slice(wiki.end)
    const suffix = after.startsWith(']]') ? after.slice(2) : after
    const inserted = `[[${taskTitle}]]`
    const next = before + inserted + suffix
    const nextCursor = before.length + inserted.length
    setContent(next)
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
      setContent((c) => c + beforeText + afterText)
      return
    }
    const start = el.selectionStart
    const end = el.selectionEnd
    const selected = content.slice(start, end)
    const next = content.slice(0, start) + beforeText + selected + afterText + content.slice(end)
    const caret = start + beforeText.length + selected.length
    setContent(next)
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

    // Smart checklist continuation on Enter
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const el = e.currentTarget
      const pos = el.selectionStart
      if (pos !== el.selectionEnd) return
      const lineStart = content.lastIndexOf('\n', pos - 1) + 1
      const currentLine = content.slice(lineStart, pos)
      const emptyCb = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s*$/)
      if (emptyCb) {
        e.preventDefault()
        const next = content.slice(0, lineStart) + content.slice(pos)
        setContent(next)
        requestAnimationFrame(() => el.setSelectionRange(lineStart, lineStart))
        return
      }
      const cbLine = currentLine.match(/^(\s*[-*+]\s+)\[[ xX]\]\s+.+/)
      if (cbLine) {
        e.preventDefault()
        const ins = `\n${cbLine[1]}[ ] `
        const next = content.slice(0, pos) + ins + content.slice(pos)
        const nextPos = pos + ins.length
        setContent(next)
        requestAnimationFrame(() => el.setSelectionRange(nextPos, nextPos))
      }
    }
  }

  const handleToggleCheckbox = (lineIndex: number) => {
    const next = toggleMarkdownCheckbox(content, lineIndex)
    if (next === content) return
    setContent(next)
    patch('notes', note.id, {
      content: next,
      updated_at: new Date().toISOString(),
      updated_by: me?.id ?? null,
    })
  }

  const applyCustomFolder = () => {
    const name = customFolderName.trim()
    if (name) patch('notes', note.id, { folder: name, updated_at: new Date().toISOString(), updated_by: me?.id ?? null })
    setCustomFolder(false)
    setCustomFolderName('')
  }

  const who = profiles.find((p) => p.id === note.updated_by)
  const noteFolder = note.folder || 'Общее'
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

        {customFolder ? (
          <div className="edit-row" style={{ gap: 4 }}>
            <input
              className="input"
              style={{ width: 130, padding: '4px 8px', fontSize: 12 }}
              autoFocus
              placeholder="Название папки"
              value={customFolderName}
              onChange={(e) => setCustomFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') applyCustomFolder()
                if (e.key === 'Escape') { setCustomFolder(false); setCustomFolderName('') }
              }}
              onBlur={applyCustomFolder}
            />
          </div>
        ) : (
          <select
            className="select inline note-folder-sel"
            value={noteFolder}
            onChange={(e) => {
              if (e.target.value === '__custom__') { setCustomFolder(true); return }
              patch('notes', note.id, { folder: e.target.value, updated_at: new Date().toISOString(), updated_by: me?.id ?? null })
            }}
            title="Категория заметки"
          >
            {allFolders.map((f) => <option key={f} value={f}>{folderIcon(f)} {f}</option>)}
            <option value="__custom__">+ Своя папка…</option>
          </select>
        )}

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
            <button type="button" className="tool-btn" onClick={imgUpload.openFilePicker} disabled={imgUpload.uploading} title="Прикрепить картинку или GIF (также Ctrl+V)">
              <ImagePlus size={13} />{imgUpload.uploading ? 'Загрузка…' : 'Картинка'}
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
          <textarea
            ref={contentRef}
            className="note-textarea"
            placeholder={'Пишите диздок здесь.\n\n• Ctrl+V или перетащите картинку / GIF\n• - [ ] Чек-лист (Enter продолжает список)\n• [[Название задачи]] — быстрая ссылка на задачу'}
            value={content}
            onChange={(e) => {
              setContent(e.target.value)
              updateWiki(e.target.value, e.target.selectionStart)
            }}
            onClick={(e) => updateWiki(e.currentTarget.value, e.currentTarget.selectionStart)}
            onKeyDown={onEditorKeyDown}
            onPaste={imgUpload.onPaste}
            onDragOver={imgUpload.onDragOver}
            onDrop={imgUpload.onDrop}
          />
        )}
        {showPreview && (
          <div className="md note-preview">
            {content.trim()
              ? <MarkdownView onToggleCheckbox={handleToggleCheckbox}>{content}</MarkdownView>
              : <span className="muted">Здесь появится предпросмотр заметки…</span>}
          </div>
        )}
      </div>

      {imgUpload.fileInput}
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
  const { notes, add, me } = useStore()
  const [q, setQ] = useState('')
  const [folderFilter, setFolderFilter] = useState('')
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({})
  const [listHidden, setListHidden] = useState(false)
  const [sel, setSel] = useState<string | null>(null)

  const allFolders = useMemo(() => {
    const set = new Set(DEFAULT_FOLDERS.map((f) => f.name))
    notes.forEach((n) => set.add(n.folder || 'Общее'))
    return [...set]
  }, [notes])

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return notes
      .filter((n) =>
        (!folderFilter || (n.folder || 'Общее') === folderFilter) &&
        (!query || (n.title + ' ' + n.content + ' ' + (n.folder || '')).toLowerCase().includes(query)),
      )
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at))
  }, [notes, q, folderFilter])

  const pinnedNotes = useMemo(() => filtered.filter((n) => n.pinned), [filtered])

  const groupedFolders = useMemo(() => {
    const map = new Map<string, Note[]>()
    for (const n of filtered) {
      if (n.pinned) continue
      const f = n.folder || 'Общее'
      const arr = map.get(f) ?? []
      arr.push(n)
      map.set(f, arr)
    }
    const order = folderFilter ? [folderFilter] : allFolders.filter((f) => map.has(f) || DEFAULT_FOLDERS.slice(0, 4).some((d) => d.name === f))
    return order.map((name) => ({ name, items: map.get(name) ?? [] }))
  }, [filtered, allFolders, folderFilter])

  const current = notes.find((n) => n.id === sel) ?? filtered[0]

  const createInFolder = (folder = folderFilter || 'Геймдизайн') => {
    const now = new Date().toISOString()
    const id = uid()
    add('notes', {
      id,
      title: 'Без названия',
      content: '',
      icon: folderIcon(folder),
      folder,
      pinned: false,
      updated_by: me?.id ?? null,
      updated_at: now,
      created_at: now,
    })
    setSel(id)
    setCollapsedFolders((prev) => ({ ...prev, [folder]: false }))
  }

  return (
    <>
      <div className="page-head">
        <h1>Заметки</h1>
        <button type="button" className="btn primary" onClick={() => createInFolder()}>
          <Plus size={15} />Заметка
        </button>
      </div>
      <div className="page-body">
        <div className="notes">
          {!listHidden && (
            <div className="notes-list">
              <div className="search" style={{ marginBottom: 6 }}>
                <Search size={14} />
                <input data-search className="input" style={{ width: '100%' }} placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>

              <div className="folder-chips">
                <button type="button" className={'filter-chip' + (!folderFilter ? ' on' : '')} onClick={() => setFolderFilter('')}>Все</button>
                {allFolders.filter((f) => notes.some((n) => (n.folder || 'Общее') === f) || DEFAULT_FOLDERS.slice(0, 4).some((d) => d.name === f)).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={'filter-chip' + (folderFilter === f ? ' on' : '')}
                    onClick={() => setFolderFilter(folderFilter === f ? '' : f)}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {pinnedNotes.length > 0 && (
                <div className="folder-group">
                  <div className="folder-head static">
                    <Pin size={12} /><span>Закреплённые</span><span className="muted">{pinnedNotes.length}</span>
                  </div>
                  {pinnedNotes.map((n) => (
                    <div key={n.id} className={'note-item' + (current?.id === n.id ? ' active' : '')} onClick={() => setSel(n.id)}>
                      <span>{n.icon}</span><span className="nt">{n.title}</span><Pin size={12} />
                    </div>
                  ))}
                </div>
              )}

              {groupedFolders.map(({ name, items }) => {
                const isCollapsed = !!collapsedFolders[name]
                return (
                  <div key={name} className="folder-group">
                    <div className="folder-head" onClick={() => setCollapsedFolders((p) => ({ ...p, [name]: !p[name] }))}>
                      {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                      <Folder size={13} />
                      <span className="folder-name">{name}</span>
                      <span className="muted">{items.length}</span>
                      <button
                        type="button"
                        className="icon-btn sm folder-add"
                        onClick={(e) => { e.stopPropagation(); createInFolder(name) }}
                        title={`Новая заметка в «${name}»`}
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    {!isCollapsed && items.map((n) => (
                      <div key={n.id} className={'note-item' + (current?.id === n.id ? ' active' : '')} onClick={() => setSel(n.id)}>
                        <span>{n.icon}</span><span className="nt">{n.title}</span>
                      </div>
                    ))}
                  </div>
                )
              })}

              {filtered.length === 0 && <div className="muted" style={{ padding: 8 }}>Заметок не найдено</div>}
            </div>
          )}

          {current ? (
            <Editor
              key={current.id}
              note={current}
              allFolders={allFolders}
              listHidden={listHidden}
              onToggleList={() => setListHidden((h) => !h)}
            />
          ) : (
            <div style={{ flex: 1 }}>
              <EmptyState>Создайте первую заметку: диздок, лор, арт-референсы или техдокументацию.</EmptyState>
            </div>
          )}
        </div>
      </div>
    </>
  )
}
