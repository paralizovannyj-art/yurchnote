import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { usePick } from '../../store'
import { Modal, PALETTE, Swatches } from '../../components/ui'
import { uid } from '../../lib/positions'

export default function LabelsModal({ onClose }: { onClose: () => void }) {
  const { labels, tasks, add, patch, del } = usePick('labels', 'tasks', 'add', 'patch', 'del')
  const [name, setName] = useState('')
  const [color, setColor] = useState(() => PALETTE[labels.length % PALETTE.length])
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const createLabel = () => {
    const clean = name.trim()
    if (!clean) return
    const id = uid()
    add('labels', { id, name: clean, color })
    setName('')
    setColor(PALETTE[(labels.length + 1) % PALETTE.length])
  }

  const removeLabel = (id: string) => {
    if (confirmId !== id) {
      setConfirmId(id)
      return
    }
    tasks
      .filter((t) => t.label_ids.includes(id))
      .forEach((t) => patch('tasks', t.id, { label_ids: t.label_ids.filter((x) => x !== id) }))
    del('labels', id)
    setConfirmId(null)
  }

  return (
    <Modal title="Метки проекта" onClose={onClose}>
      <div className="field">
        <label>Все метки {labels.length > 0 && `· ${labels.length}`}</label>
        {labels.length === 0 ? (
          <div className="muted" style={{ fontSize: 13 }}>Меток пока нет — добавьте первую ниже.</div>
        ) : (
          <div className="labels-mgr-list">
            {labels.map((l) => {
              const usage = tasks.filter((t) => t.label_ids.includes(l.id)).length
              const confirming = confirmId === l.id
              return (
                <div key={l.id} className="labels-mgr-row">
                  <div className="labels-mgr-top">
                    <span className="dot" style={{ background: l.color }} />
                    <input
                      key={l.id + ':' + l.name}
                      className="input"
                      defaultValue={l.name}
                      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                      onBlur={(e) => {
                        const v = e.target.value.trim()
                        if (v && v !== l.name) patch('labels', l.id, { name: v })
                      }}
                    />
                    {usage > 0 && <span className="labels-mgr-count" title="Задач с этой меткой">{usage}</span>}
                    {confirming ? (
                      <button
                        type="button"
                        className="btn danger sm"
                        onClick={() => removeLabel(l.id)}
                        onMouseLeave={() => setConfirmId(null)}
                      >
                        Удалить?
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn sm"
                        onClick={() => removeLabel(l.id)}
                        title="Удалить метку"
                        aria-label={`Удалить метку ${l.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                  <div className="labels-mgr-swatches">
                    <Swatches value={l.color} onChange={(c) => patch('labels', l.id, { color: c })} />
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      <div className="labels-mgr-add">
        <div className="edit-row">
          <input
            className="input"
            placeholder="Новая метка (Арт, Звук, UI…)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createLabel()}
          />
          <button type="button" className="btn primary sm" onClick={createLabel} disabled={!name.trim()}>
            <Plus size={14} />Добавить
          </button>
        </div>
        <Swatches value={color} onChange={setColor} />
      </div>

      <div className="row-actions">
        <button type="button" className="btn" onClick={onClose}>Готово</button>
      </div>
    </Modal>
  )
}
