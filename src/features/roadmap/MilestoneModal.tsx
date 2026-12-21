import { useState } from 'react'
import { Check, Diamond, Plus, Trash2 } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { ConfirmDialog, Modal, Swatches, PALETTE } from '../../components/ui'
import { uid } from '../../lib/positions'
import type { Milestone, StageStatus } from '../../data/types'

const STATUSES: { value: StageStatus; label: string }[] = [
  { value: 'upcoming', label: 'Предстоит' },
  { value: 'active', label: 'Текущий' },
  { value: 'done', label: 'Завершён' },
]

export default function MilestoneModal({ milestone, onClose }: { milestone: Milestone | null; onClose: () => void }) {
  const { milestones, checkpoints, tasks, add, patch, del, toast } = useStore()
  const [title, setTitle] = useState(milestone?.title ?? '')
  const [description, setDescription] = useState(milestone?.description ?? '')
  const [start, setStart] = useState(milestone?.start_date ?? '')
  const [end, setEnd] = useState(milestone?.end_date ?? '')
  const [color, setColor] = useState(milestone?.color ?? PALETTE[milestones.length % PALETTE.length])
  const [status, setStatus] = useState<StageStatus>(milestone?.status ?? 'upcoming')
  const [newCpTitle, setNewCpTitle] = useState('')
  const [newCpDate, setNewCpDate] = useState('')
  const [confirm, setConfirm] = useState(false)

  const half = (!!start) !== (!!end)
  const bad = !!start && !!end && end < start
  const stageCps = milestone ? checkpoints.filter((c) => c.milestone_id === milestone.id).sort(byPos) : []

  const save = () => {
    if (!title.trim() || bad || half) return
    if (status === 'active') {
      milestones.filter((m) => m.id !== milestone?.id && m.status === 'active').forEach((m) => patch('milestones', m.id, { status: 'upcoming' }))
    }
    const data = { title: title.trim(), description, start_date: start || null, end_date: end || null, color, status }
    if (milestone) patch('milestones', milestone.id, data)
    else add('milestones', { id: uid(), ...data, position: milestones.length ? Math.max(...milestones.map((m) => m.position)) + 1 : 1, created_at: new Date().toISOString() })
    onClose()
  }

  const addCheckpoint = () => {
    if (!milestone || !newCpTitle.trim()) return
    add('checkpoints', {
      id: uid(),
      milestone_id: milestone.id,
      title: newCpTitle.trim(),
      target_date: newCpDate || null,
      done: false,
      position: stageCps.length ? Math.max(...stageCps.map((c) => c.position)) + 1 : 1,
      created_at: new Date().toISOString(),
    })
    setNewCpTitle('')
    setNewCpDate('')
  }

  const fallbackStage = milestone ? [...milestones].sort(byPos).find((m) => m.id !== milestone.id) : null
  const affectedCount = milestone ? tasks.filter((t) => t.milestone_id === milestone.id).length : 0

  const handleDeleteClick = () => {
    if (milestones.length <= 1) {
      toast('Должен остаться хотя бы один этап маршрута')
      return
    }
    setConfirm(true)
  }

  const confirmDelete = () => {
    if (!milestone || !fallbackStage) return
    tasks
      .filter((t) => t.milestone_id === milestone.id)
      .forEach((t) => patch('tasks', t.id, { milestone_id: fallbackStage.id, checkpoint_id: null }))
    del('milestones', milestone.id)
    onClose()
  }

  return (
    <Modal title={milestone ? 'Редактировать этап' : 'Новый этап маршрута'} onClose={onClose}>
      <div className="field"><label>Название</label><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></div>
      <div className="field"><label>Описание</label><textarea className="input" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <div className="field">
        <label>Статус этапа</label>
        <div className="seg">
          {STATUSES.map((s) => (
            <button key={s.value} type="button" className={status === s.value ? 'on' : ''} onClick={() => setStatus(s.value)}>{s.label}</button>
          ))}
        </div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="field"><label>Начало</label><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label>Конец</label><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      </div>
      {bad && <div className="error">Конец не может быть раньше начала</div>}
      {half && <div className="error">Укажите обе даты или оставьте обе пустыми</div>}
      <div className="field"><label>Цвет</label><Swatches value={color} onChange={setColor} /></div>

      {milestone && (
        <div className="field">
          <label>Контрольные точки {stageCps.length > 0 && `· ${stageCps.length}`}</label>
          {stageCps.map((cp) => (
            <div key={cp.id} className="edit-row">
              <button type="button" className="icon-btn sm" onClick={() => patch('checkpoints', cp.id, { done: !cp.done })} title="Переключить выполнение">
                {cp.done ? <Check size={14} style={{ color: 'var(--accent)' }} /> : <Diamond size={12} />}
              </button>
              <input
                key={cp.id + ':' + cp.title}
                className="input"
                defaultValue={cp.title}
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== cp.title && patch('checkpoints', cp.id, { title: e.target.value.trim() })}
              />
              <input
                type="date"
                className="input"
                style={{ maxWidth: 140 }}
                value={cp.target_date ?? ''}
                onChange={(e) => patch('checkpoints', cp.id, { target_date: e.target.value || null })}
              />
              <button type="button" className="icon-btn sm" onClick={() => del('checkpoints', cp.id)} title="Удалить"><Trash2 size={14} /></button>
            </div>
          ))}
          <div className="edit-row">
            <input className="input" placeholder="Новая контрольная точка" value={newCpTitle} onChange={(e) => setNewCpTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCheckpoint()} />
            <input type="date" className="input" style={{ maxWidth: 140 }} value={newCpDate} onChange={(e) => setNewCpDate(e.target.value)} />
            <button type="button" className="icon-btn" onClick={addCheckpoint} disabled={!newCpTitle.trim()} title="Добавить точку"><Plus size={16} /></button>
          </div>
        </div>
      )}

      <div className="row-actions">
        {milestone && <button type="button" className="btn danger" style={{ marginRight: 'auto' }} onClick={handleDeleteClick}>Удалить</button>}
        <button type="button" className="btn" onClick={onClose}>Отмена</button>
        <button type="button" className="btn primary" onClick={save} disabled={!title.trim() || bad || half}>Сохранить</button>
      </div>
      {confirm && milestone && fallbackStage && (
        <ConfirmDialog
          text={affectedCount > 0
            ? `Этап «${milestone.title}» будет удалён, а его задачи (${affectedCount}) перейдут в этап «${fallbackStage.title}».`
            : `Этап «${milestone.title}» будет удалён.`}
          onConfirm={confirmDelete}
          onClose={() => setConfirm(false)}
        />
      )}
    </Modal>
  )
}
