import { useState, type FormEvent } from 'react'
import { useStore } from '../../store'
import { Modal, PALETTE, Swatches } from '../../components/ui'
import { uid } from '../../lib/positions'
import type { NoteFolder } from '../../data/types'

const EMOJI_PRESETS = ['📁', '🎮', '📜', '🎨', '⚙️', '🎵', '🗺️', '👾', '🧪', '💡']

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
  const { note_folders, add, patch } = useStore()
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
          <div className="emoji-row">
            <input
              className="input emoji-custom"
              value={icon}
              maxLength={4}
              onChange={(e) => setIcon(e.target.value)}
              title="Свой эмодзи"
              aria-label="Эмодзи папки"
            />
            <div className="emoji-presets">
              {EMOJI_PRESETS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className={'emoji-btn' + (icon === em ? ' on' : '')}
                  onClick={() => setIcon(em)}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>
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
  const { notes, patch, del, toast } = useStore()
  const [targetId, setTargetId] = useState<string>('')

  const moveAndDelete = () => {
    const dest = targetId || null
    const destName = otherFolders.find((f) => f.id === dest)?.name ?? ''
    notes
      .filter((n) => n.folder_id === folder.id)
      .forEach((n) => patch('notes', n.id, { folder_id: dest, folder: destName }))
    del('note_folders', folder.id)
    toast(dest ? `Заметки перенесены в «${destName}», папка удалена` : 'Заметки перенесены в «Без папки», папка удалена')
    onClose()
  }

  const deleteWithNotes = () => {
    notes
      .filter((n) => n.folder_id === folder.id)
      .forEach((n) => del('notes', n.id))
    del('note_folders', folder.id)
    toast(`Папка «${folder.name}» и её заметки удалены`)
    onClose()
  }

  return (
    <Modal title={`Удалить папку «${folder.name}»`} onClose={onClose}>
      <p className="muted">
        В этой папке сейчас {noteCount} {noteCount === 1 ? 'заметка' : noteCount < 5 ? 'заметки' : 'заметок'}. Что с ними сделать?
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
