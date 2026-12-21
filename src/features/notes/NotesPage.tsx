import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { Pin, PinOff, Plus, Search, Trash2 } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'
import { ru } from 'date-fns/locale'
import { useStore } from '../../store'
import { ConfirmDialog, EmptyState } from '../../components/ui'
import { uid } from '../../lib/positions'
import type { Note } from '../../data/types'

function Editor({ note }: { note: Note }) {
  const { patch, del, profiles, me } = useStore()
  const [title, setTitle] = useState(note.title)
  const [content, setContent] = useState(note.content)
  const [icon, setIcon] = useState(note.icon)
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const dirty = title !== note.title || content !== note.content || icon !== note.icon

  useEffect(() => {
    if (!dirty) return
    const h = setTimeout(() => patch('notes', note.id, { title: title.trim() || 'Без названия', content, icon: icon || '📄', updated_at: new Date().toISOString(), updated_by: me?.id ?? null }), 600)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, content, icon])

  const who = profiles.find((p) => p.id === note.updated_by)
  return (
    <div className="note-editor">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <input className="icon-input" value={icon} maxLength={4} onChange={(e) => setIcon(e.target.value)} />
        <input className="title-input" placeholder="Без названия" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="seg"><button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>Правка</button><button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>Просмотр</button></div>
        <button className="icon-btn" onClick={() => patch('notes', note.id, { pinned: !note.pinned })} title={note.pinned ? 'Открепить' : 'Закрепить'}>{note.pinned ? <PinOff size={16} /> : <Pin size={16} />}</button>
        <button className="icon-btn" onClick={() => setConfirm(true)} title="Удалить"><Trash2 size={16} /></button>
      </div>
      <div className="muted" style={{ fontSize: 12 }}>Изменено {who ? who.name + ', ' : ''}{formatDistanceToNow(new Date(note.updated_at), { addSuffix: true, locale: ru })}</div>
      {preview
        ? <div className="md">{content.trim() ? <ReactMarkdown>{content}</ReactMarkdown> : <span className="muted">Пусто</span>}</div>
        : <textarea placeholder="Пишите здесь. Поддерживается Markdown: # заголовки, - списки, **жирный**" value={content} onChange={(e) => setContent(e.target.value)} />}
      {confirm && <ConfirmDialog text={`Заметка «${note.title}» будет удалена.`} onConfirm={() => del('notes', note.id)} onClose={() => setConfirm(false)} />}
    </div>
  )
}

export default function NotesPage() {
  const { notes, add, me } = useStore()
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)

  const list = useMemo(
    () => notes.filter((n) => !q || (n.title + n.content).toLowerCase().includes(q.toLowerCase()))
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
