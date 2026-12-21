import { useEffect, useMemo, useRef, useState } from 'react'
import { Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import { useStore } from '../../store'
import { ConfirmDialog, EmptyState, MarkdownView } from '../../components/ui'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import type { Note } from '../../data/types'

function Editor({ note }: { note: Note }) {
  const { patch, del, profiles, me } = useStore()
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const [icon, setIcon] = useState(note.icon)
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const iconRef = useRef<HTMLInputElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const deletedRef = useRef(false)
  const latestRef = useRef({ title, content, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null })
  latestRef.current = { title, content, icon, noteTitle: note.title, noteContent: note.content, noteIcon: note.icon, meId: me?.id ?? null }

  useEffect(() => { if (document.activeElement !== titleRef.current) setTitle(note.title) }, [note.title])
  useEffect(() => { if (document.activeElement !== contentRef.current) setContent(note.content) }, [note.content])
  useEffect(() => { if (document.activeElement !== iconRef.current) setIcon(note.icon) }, [note.icon])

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

  const who = profiles.find((p) => p.id === note.updated_by)
  return (
    <div className="note-editor">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <input ref={iconRef} className="icon-input" value={icon} maxLength={4} onChange={(e) => setIcon(e.target.value)} />
        <input ref={titleRef} className="title-input" placeholder="Без названия" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="seg"><button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>Правка</button><button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>Просмотр</button></div>
        <button className="icon-btn" onClick={() => patch('notes', note.id, { pinned: !note.pinned })} title={note.pinned ? 'Открепить' : 'Закрепить'}>{note.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
        <button className="icon-btn" onClick={() => setConfirm(true)} title="Удалить"><Trash2 size={16} /></button>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>Изменено {who ? who.name + ', ' : ''}{relTime(note.updated_at)}</div>
      {preview
        ? <div className="md">{content.trim() ? <MarkdownView>{content}</MarkdownView> : <span className="muted">Пусто</span>}</div>
        : <textarea ref={contentRef} placeholder="Пишите здесь. Поддерживается Markdown: # заголовки, - списки, **жирный**" value={content} onChange={(e) => setContent(e.target.value)} />}
      {confirm && <ConfirmDialog text={`Заметка «${note.title}» будет удалена.`} onConfirm={() => { deletedRef.current = true; del('notes', note.id) }} onClose={() => setConfirm(false)} />}
    </div>
  )
}

export default function NotesPage() {
  const { notes, add, me } = useStore()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)

  const list = useMemo(
    () => notes.filter((n) => !q || (n.title + ' ' + n.content).toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updated_at.localeCompare(a.updated_at)),
    [notes, q],
  )
  const current = notes.find((n) => n.id === sel) ?? list[0]

  const create = () => {
    const now = new Date().toISOString()
    const id = uid()
    add('notes', { id, title: 'Без названия', content: '', icon: '📄', pinned: false, updated_by: me?.id ?? null, updated_at: now, created_at: now })
    setSel(id)
  }

  return (
    <>
      <div className="page-head"><h1>Заметки</h1><button className="btn primary" onClick={create}><Plus size={15} />Заметка</button></div>
      <div className="page-body">
        <div className="notes">
          <div className="notes-list">
            <div className="search" style={{ marginBottom: 6 }}><Search size={14} /><input data-search className="input" style={{ width: '100%' }} placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {list.map((n) => (
              <div key={n.id} className={'note-item' + (current?.id === n.id ? ' active' : '')} onClick={() => setSel(n.id)}>
                <span>{n.icon}</span><span className="nt">{n.title}</span>{n.pinned && <Pin size={12} />}
              </div>
            ))}
            {list.length === 0 && <div className="muted" style={{ padding: 8 }}>Ничего нет</div>}
          </div>
          {current ? <Editor key={current.id} note={current} /> : <div style={{ flex: 1 }}><EmptyState>Создайте первую заметку: диздок, идеи, референсы.</EmptyState></div>}
        </div>
      </div>
    </>
  )
}
