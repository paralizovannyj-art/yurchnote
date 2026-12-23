import { useState, type FormEvent } from 'react'
import { usePick } from '../../store'
import { Modal, PALETTE, Swatches } from '../../components/ui'
import { EmojiPicker } from '../../components/EmojiPicker'
import { plural } from '../../lib/plural'
import { uid } from '../../lib/positions'
import type { NoteFolder } from '../../data/types'

export function FolderModal({
  folder,
  onClose,
  onCreated,
  onRequestDelete,
}: {
  folder: NoteFolder | null
  onClose: () => void
  onCreated?: (folderId: string) => void
  onRequestDelete?: (folder: NoteFolder) => void
}) {
  const { note_folders, add, patch } = usePick('note_folders', 'add', 'patch')
  const [name, setName] = useState(folder?.name ?? '')
  const [icon, setIcon] = useState(folder?.icon ?? '📁')
  const [color, setColor] = useState(folder?.color ?? PALETTE[0])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const cleanName = name.trim()
    if (!cleanName) return
    const cleanIcon = icon.trim() || '📁'
    if (folder) {
      patch('note_folders', folder.id, { name: cleanName, icon: cleanIcon, color })
      onClose()
      return
    }
    const maxPos = note_folders.length ? Math.max(...note_folders.map((f) => f.position)) : 0
    const id = uid()
    add('note_folders', {
      id,
      name: cleanName,
      icon: cleanIcon,
      color,
      position: maxPos + 1,
      created_at: new Date().toISOString(),
    })
    onCreated?.(id)
    onClose()
  }

  return (
    <Modal title={folder ? 'Редактировать папку' : 'Новая папка'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="field">
          <label>Иконка</label>
          <EmojiPicker value={icon} onChange={setIcon} onCustomChange={setIcon} />
        </div>

        <div className="field">
          <label>Название</label>
          <input
            className="input"
            autoFocus
            placeholder="Например: Боссы, Сюжет, Механики…"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className="field">
          <label>Цвет акцента</label>
          <Swatches value={color} onChange={setColor} />
        </div>

        <div className="row-actions" style={{ marginTop: 4 }}>
          {folder && onRequestDelete && (
            <button
              type="button"
              className="btn ghost danger"
              style={{ marginRight: 'auto' }}
              onClick={() => { onClose(); onRequestDelete(folder) }}
            >
              Удалить
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>Отмена</button>
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {folder ? 'Сохранить' : 'Создать'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

export function DeleteFolderModal({
  folder,
  noteCount,
  otherFolders,
  onClose,
}: {
  folder: NoteFolder
  noteCount: number
  otherFolders: NoteFolder[]
  onClose: () => void
}) {
  const { deleteFolderMoveNotes, deleteFolderWithNotes } = usePick('deleteFolderMoveNotes', 'deleteFolderWithNotes')
  const [targetId, setTargetId] = useState<string>('')

  const moveAndDelete = () => {
    deleteFolderMoveNotes(folder.id, targetId || null)
    onClose()
  }

  const deleteWithNotes = () => {
    deleteFolderWithNotes(folder.id)
    onClose()
  }

  return (
    <Modal title={`Удалить папку «${folder.name}»`} onClose={onClose}>
      <p className="muted">
        В этой папке сейчас {noteCount} {plural(noteCount, 'заметка', 'заметки', 'заметок')}. Что с ними сделать?
      </p>
      <div className="field">
        <label>Перенести заметки в</label>
        <select className="select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          <option value="">📄 Без папки</option>
          {otherFolders.map((f) => (
            <option key={f.id} value={f.id}>{f.icon} {f.name}</option>
          ))}
        </select>
      </div>
      <div className="row-actions" style={{ flexWrap: 'wrap' }}>
        <button type="button" className="btn ghost danger" style={{ marginRight: 'auto' }} onClick={deleteWithNotes}>
          Удалить с заметками
        </button>
        <button type="button" className="btn" onClick={onClose}>Отмена</button>
        <button type="button" className="btn primary" onClick={moveAndDelete}>
          Перенести и удалить
        </button>
      </div>
    </Modal>
  )
}
