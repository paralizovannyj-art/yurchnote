import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { api } from '../../data'
import { useStore } from '../../store'
import { Avatar, MarkdownView, Modal } from '../../components/ui'
import { relTime } from '../../lib/dates'
import { isMoodboardContent, parseMoodboard } from '../../lib/moodboard'
import type { NoteVersion } from '../../data/types'

export function NoteHistory({ noteId, onRestore, onClose }: {
  noteId: string
  onRestore: (version: NoteVersion) => void
  onClose: () => void
}) {
  const profiles = useStore((s) => s.profiles)
  const [versions, setVersions] = useState<NoteVersion[] | null>(null)
  const [error, setError] = useState('')
  const [selId, setSelId] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    api.noteVersions(noteId).then(
      (list) => { if (alive) setVersions(list) },
      (err: Error) => { if (alive) setError(err.message) },
    )
    return () => { alive = false }
  }, [noteId])

  const sel = versions?.find((v) => v.id === selId) ?? versions?.[0]

  return (
    <Modal title="История заметки" onClose={onClose} wide>
      {error ? (
        <div className="error">Не удалось загрузить историю: {error}</div>
      ) : !versions ? (
        <p className="muted">Загрузка…</p>
      ) : !sel ? (
        <p className="muted">Прежних версий пока нет. Они появляются сами, когда текст заметки меняют.</p>
      ) : (
        <div className="history">
          <div className="history-list">
            {versions.map((v) => {
              const author = profiles.find((p) => p.id === v.author_id)
              return (
                <button key={v.id} type="button" className={'history-item' + (v.id === sel.id ? ' on' : '')} aria-pressed={v.id === sel.id} onClick={() => setSelId(v.id)}>
                  <Avatar user={author} size={20} />
                  <span>
                    <b>{author?.name ?? 'Неизвестно'}</b>
                    <span className="muted" title={new Date(v.created_at).toLocaleString('ru')}>{relTime(v.created_at)}</span>
                  </span>
                </button>
              )
            })}
          </div>
          <div className="history-preview md">
            {isMoodboardContent(sel.content)
              ? <p className="muted">Мудборд, картинок: {parseMoodboard(sel.content).items.length}</p>
              : <MarkdownView>{sel.content}</MarkdownView>}
          </div>
        </div>
      )}
      <div className="row-actions">
        <button type="button" className="btn" onClick={onClose}>Закрыть</button>
        {sel && (
          <button type="button" className="btn primary" onClick={() => { onRestore(sel); onClose() }}>
            <RotateCcw size={14} />Вернуть эту версию
          </button>
        )}
      </div>
    </Modal>
  )
}
