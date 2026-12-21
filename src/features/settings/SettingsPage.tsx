import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { ConfirmDialog, Swatches, PALETTE } from '../../components/ui'
import { useTheme } from '../../lib/theme'
import { uid } from '../../lib/positions'
import type { Label } from '../../data/types'

export default function SettingsPage() {
  const { me, columns, labels, tasks, patch, add, del, toast } = useStore()
  const [theme, toggle] = useTheme()
  const [newCol, setNewCol] = useState('')
  const [newLabel, setNewLabel] = useState('')
  const [confirmLabel, setConfirmLabel] = useState<Label | null>(null)
  const cols = [...columns].sort(byPos)

  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= cols.length) return
    const next = [...cols]
    ;[next[i], next[j]] = [next[j], next[i]]
    next.forEach((c, idx) => {
      if (c.position !== idx + 1) patch('columns', c.id, { position: idx + 1 })
    })
  }
  const delCol = (id: string) => {
    if (columns.length <= 1) return toast('Должна остаться хотя бы одна колонка')
    if (tasks.some((t) => t.column_id === id)) return toast('Нельзя удалить колонку, в которой есть задачи. Сначала перенесите их.')
    del('columns', id)
  }

  return (
    <>
      <div className="page-head"><h1>Настройки</h1></div>
      <div className="page-body">
        <div className="settings">
          <div className="card-block">
            <h2>Профиль</h2>
            <div className="field"><label>Имя</label>
              <input key={(me?.id ?? '') + ':' + (me?.name ?? '')} className="input" defaultValue={me?.name} onBlur={(e) => { const v = e.target.value.trim(); if (v && me && v !== me.name) patch('profiles', me.id, { name: v }) }} /></div>
            <div className="field"><label>Цвет</label>
              <Swatches value={me?.color ?? PALETTE[0]} onChange={(c) => { if (me) patch('profiles', me.id, { color: c }) }} /></div>
          </div>

          <div className="card-block">
            <h2>Колонки доски</h2>
            {cols.map((c, i) => (
              <div key={c.id} className="edit-row">
                <input key={c.id + ':' + c.title} className="input" defaultValue={c.title} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.title && patch('columns', c.id, { title: e.target.value.trim() })} />
                <label className="muted" style={{ display: 'flex', gap: 5, whiteSpace: 'nowrap', alignItems: 'center' }} title="Задачи в этой колонке считаются выполненными">
                  <input type="checkbox" checked={c.is_done} onChange={() => patch('columns', c.id, { is_done: !c.is_done })} style={{ accentColor: 'var(--accent)' }} />Завершающая
                </label>
                <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Выше"><ArrowUp size={15} /></button>
                <button className="icon-btn" disabled={i === cols.length - 1} onClick={() => move(i, 1)} title="Ниже"><ArrowDown size={15} /></button>
                <button className="icon-btn" onClick={() => delCol(c.id)} title="Удалить колонку"><Trash2 size={15} /></button>
              </div>
            ))}
            <div className="edit-row">
              <input className="input" placeholder="Новая колонка" value={newCol} onChange={(e) => setNewCol(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('add-col')?.click()} />
              <button id="add-col" className="btn" onClick={() => { if (newCol.trim()) { add('columns', { id: uid(), title: newCol.trim(), position: cols.length ? cols[cols.length - 1].position + 1 : 1, is_done: false }); setNewCol('') } }}><Plus size={15} />Добавить</button>
            </div>
          </div>

          <div className="card-block">
            <h2>Метки</h2>
            {labels.map((l) => (
              <div key={l.id} className="edit-row">
                <input key={l.id + ':' + l.name} className="input" style={{ maxWidth: 200 }} defaultValue={l.name} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== l.name && patch('labels', l.id, { name: e.target.value.trim() })} />
                <Swatches value={l.color} onChange={(c) => patch('labels', l.id, { color: c })} />
                <button className="icon-btn" style={{ marginLeft: 'auto' }} onClick={() => setConfirmLabel(l)} title="Удалить метку"><Trash2 size={15} /></button>
              </div>
            ))}
            <div className="edit-row">
              <input className="input" placeholder="Новая метка" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('add-label')?.click()} />
              <button id="add-label" className="btn" onClick={() => { if (newLabel.trim()) { add('labels', { id: uid(), name: newLabel.trim(), color: PALETTE[labels.length % PALETTE.length] }); setNewLabel('') } }}><Plus size={15} />Добавить</button>
            </div>
          </div>

          <div className="card-block">
            <h2>Тема</h2>
            <div className="seg" style={{ alignSelf: 'flex-start' }}>
              <button className={theme === 'dark' ? 'on' : ''} onClick={() => theme !== 'dark' && toggle()}>Тёмная</button>
              <button className={theme === 'light' ? 'on' : ''} onClick={() => theme !== 'light' && toggle()}>Светлая</button>
            </div>
          </div>
        </div>
      </div>
      {confirmLabel && (
        <ConfirmDialog
          text={`Метка «${confirmLabel.name}» будет удалена и снята со всех задач.`}
          onConfirm={() => {
            tasks.filter((t) => t.label_ids.includes(confirmLabel.id)).forEach((t) => patch('tasks', t.id, { label_ids: t.label_ids.filter((x) => x !== confirmLabel.id) }))
            del('labels', confirmLabel.id)
          }}
          onClose={() => setConfirmLabel(null)}
        />
      )}
    </>
  )
}
