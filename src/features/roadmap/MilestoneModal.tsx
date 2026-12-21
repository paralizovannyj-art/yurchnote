import { useState } from 'react'
import { useStore } from '../../store'
import { ConfirmDialog, Modal, Swatches, PALETTE } from '../../components/ui'
import { uid } from '../../lib/positions'
import type { Milestone } from '../../data/types'

export default function MilestoneModal({ milestone, onClose }: { milestone: Milestone | null; onClose: () => void }) {
  const { milestones, add, patch, del } = useStore()
  const [title, setTitle] = useState(milestone?.title ?? '')
  const [description, setDescription] = useState(milestone?.description ?? '')
  const [start, setStart] = useState(milestone?.start_date ?? '')
  const [end, setEnd] = useState(milestone?.end_date ?? '')
  const [color, setColor] = useState(milestone?.color ?? PALETTE[milestones.length % PALETTE.length])
  const [confirm, setConfirm] = useState(false)
  const half = (!!start) !== (!!end)
  const bad = !!start && !!end && end < start

  const save = () => {
    if (!title.trim() || bad || half) return
    const data = { title: title.trim(), description, start_date: start || null, end_date: end || null, color }
    if (milestone) patch('milestones', milestone.id, data)
    else add('milestones', { id: uid(), ...data, position: milestones.length ? Math.max(...milestones.map((m) => m.position)) + 1 : 1, created_at: new Date().toISOString() })
    onClose()
  }

  return (
    <Modal title={milestone ? 'Этап' : 'Новый этап'} onClose={onClose}>
      <div className="field"><label>Название</label><input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} /></div>
      <div className="field"><label>Описание</label><textarea className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <div className="field"><label>Начало</label><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div className="field"><label>Конец</label><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></div>
      </div>
      {bad && <div className="error">Конец не может быть раньше начала</div>}
      {half && <div className="error">Укажите обе даты или оставьте обе пустыми</div>}
      <div className="field"><label>Цвет</label><Swatches value={color} onChange={setColor} /></div>
      <div className="row-actions">
        {milestone && <button className="btn danger" style={{ marginRight: 'auto' }} onClick={() => setConfirm(true)}>Удалить</button>}
        <button className="btn" onClick={onClose}>Отмена</button>
        <button className="btn primary" onClick={save} disabled={!title.trim() || bad || half}>Сохранить</button>
      </div>
      {confirm && milestone && <ConfirmDialog text="Этап будет удалён, задачи останутся без этапа." onConfirm={() => { del('milestones', milestone.id); onClose() }} onClose={() => setConfirm(false)} />}
    </Modal>
  )
}
