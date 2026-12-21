import { useState } from 'react'
import { ArrowDown, ArrowUp, Check, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { Avatar, ConfirmDialog, Swatches, PALETTE } from '../../components/ui'
import { relTime } from '../../lib/dates'
import {
  ATMOSPHERES,
  DEFAULT_GLASS_TRANSPARENCY,
  MAX_GLASS_TRANSPARENCY,
  MIN_GLASS_TRANSPARENCY,
  useAtmosphere,
  useGlassTransparency,
  useTheme,
} from '../../lib/theme'
import { uid } from '../../lib/positions'
import type { Label } from '../../data/types'

export default function SettingsPage() {
  const { me, profiles, columns, labels, tasks, trash, patch, add, del, toast, restoreTrash, removeTrash, clearTrash } = useStore()
  const [theme, toggle] = useTheme()
  const [atmosphere, setAtmosphere] = useAtmosphere()
  const [transparency, setTransparency] = useGlassTransparency()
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
            <div className="field">
              <label>Имя</label>
              <input
                key={(me?.id ?? '') + ':' + (me?.name ?? '')}
                className="input"
                defaultValue={me?.name}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && me && v !== me.name) patch('profiles', me.id, { name: v }) }}
              />
            </div>
            <div className="field">
              <label>Цвет</label>
              <Swatches value={me?.color ?? PALETTE[0]} onChange={(c) => { if (me) patch('profiles', me.id, { color: c }) }} />
            </div>
            {profiles.length > 0 && (
              <div className="field">
                <label>Команда · {profiles.length}</label>
                <div className="team-pills">
                  {profiles.map((u) => (
                    <span key={u.id} className={'team-pill' + (u.id === me?.id ? ' me' : '')}>
                      <Avatar user={u} size={20} />
                      <span>{u.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="card-block">
            <h2>Оформление и атмосфера</h2>
            <div className="field">
              <label>Тема</label>
              <div className="seg" style={{ alignSelf: 'flex-start' }}>
                <button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => theme !== 'dark' && toggle()}>Тёмная</button>
                <button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => theme !== 'light' && toggle()}>Светлая</button>
              </div>
            </div>

            <div className="field">
              <label>Атмосфера фона</label>
              <div className="atmo-grid">
                {ATMOSPHERES.map((a) => {
                  const active = atmosphere === a.id
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={'atmo-card' + (active ? ' on' : '')}
                      onClick={() => setAtmosphere(a.id)}
                      aria-pressed={active}
                    >
                      <span className="atmo-preview" style={{ background: a.preview }}>
                        {active && <span className="atmo-check"><Check size={12} /></span>}
                      </span>
                      <span className="atmo-name">{a.label}</span>
                      <span className="atmo-sub">{a.subtitle}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="field">
              <div className="glass-slider-head">
                <label htmlFor="glass-transparency-slider">Прозрачность стекла</label>
                <div className="glass-slider-meta">
                  <span className="glass-slider-val">{transparency}%</span>
                  {transparency !== DEFAULT_GLASS_TRANSPARENCY && (
                    <button
                      type="button"
                      className="glass-slider-reset"
                      onClick={() => setTransparency(DEFAULT_GLASS_TRANSPARENCY)}
                      title="Вернуть прозрачность по умолчанию"
                    >
                      <RotateCcw size={12} />Сбросить
                    </button>
                  )}
                </div>
              </div>
              <div className="glass-slider-wrap">
                <input
                  id="glass-transparency-slider"
                  type="range"
                  className="glass-slider"
                  min={MIN_GLASS_TRANSPARENCY}
                  max={MAX_GLASS_TRANSPARENCY}
                  step={1}
                  value={transparency}
                  onChange={(e) => setTransparency(Number(e.target.value))}
                />
                <div className="glass-slider-hints">
                  <span>Матовое</span>
                  <span>Воздушное</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card-block">
            <h2>Колонки доски</h2>
            {cols.map((c, i) => (
              <div key={c.id} className="edit-row">
                <input
                  key={c.id + ':' + c.title}
                  className="input"
                  defaultValue={c.title}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.title && patch('columns', c.id, { title: e.target.value.trim() })}
                />
                <label className="muted" style={{ display: 'flex', gap: 5, whiteSpace: 'nowrap', alignItems: 'center' }} title="Задачи в этой колонке считаются выполненными">
                  <input type="checkbox" checked={c.is_done} onChange={() => patch('columns', c.id, { is_done: !c.is_done })} style={{ accentColor: 'var(--accent)' }} />Завершающая
                </label>
                <button type="button" className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} title="Выше"><ArrowUp size={15} /></button>
                <button type="button" className="icon-btn" disabled={i === cols.length - 1} onClick={() => move(i, 1)} title="Ниже"><ArrowDown size={15} /></button>
                <button type="button" className="icon-btn" onClick={() => delCol(c.id)} title="Удалить колонку"><Trash2 size={15} /></button>
              </div>
            ))}
            <div className="edit-row">
              <input className="input" placeholder="Новая колонка" value={newCol} onChange={(e) => setNewCol(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('add-col')?.click()} />
              <button type="button" id="add-col" className="btn" onClick={() => { if (newCol.trim()) { add('columns', { id: uid(), title: newCol.trim(), position: cols.length ? cols[cols.length - 1].position + 1 : 1, is_done: false }); setNewCol('') } }}><Plus size={15} />Добавить</button>
            </div>
          </div>

          <div className="card-block">
            <h2>Метки</h2>
            {labels.map((l) => (
              <div key={l.id} className="edit-row">
                <input
                  key={l.id + ':' + l.name}
                  className="input"
                  style={{ maxWidth: 200 }}
                  defaultValue={l.name}
                  onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== l.name && patch('labels', l.id, { name: e.target.value.trim() })}
                />
                <Swatches value={l.color} onChange={(c) => patch('labels', l.id, { color: c })} />
                <button type="button" className="icon-btn" style={{ marginLeft: 'auto' }} onClick={() => setConfirmLabel(l)} title="Удалить метку"><Trash2 size={15} /></button>
              </div>
            ))}
            <div className="edit-row">
              <input className="input" placeholder="Новая метка" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && document.getElementById('add-label')?.click()} />
              <button type="button" id="add-label" className="btn" onClick={() => { if (newLabel.trim()) { add('labels', { id: uid(), name: newLabel.trim(), color: PALETTE[labels.length % PALETTE.length] }); setNewLabel('') } }}><Plus size={15} />Добавить</button>
            </div>
          </div>

          <div className="card-block">
            <div className="trash-head">
              <h2>Корзина {trash.length > 0 && <span className="muted" style={{ fontWeight: 500 }}>· {trash.length}</span>}</h2>
              {trash.length > 0 && (
                <button type="button" className="btn ghost sm" onClick={clearTrash}>Очистить</button>
              )}
            </div>
            {trash.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Удалённые задачи, заметки и папки появляются здесь, чтобы их можно было вернуть при случайном удалении.
              </p>
            ) : (
              <div className="trash-list">
                {trash.map((item) => {
                  const kindLabel =
                    item.kind === 'task'
                      ? 'Задача'
                      : item.kind === 'note'
                        ? 'Заметка'
                        : item.deletedNotes.length > 0
                          ? `Папка · ${item.deletedNotes.length} зам.`
                          : 'Папка'
                  const icon = item.kind === 'task' ? '📋' : item.icon
                  return (
                    <div key={item.id} className="trash-row">
                      <span className="trash-icon">{icon}</span>
                      <div className="trash-meta">
                        <span className="trash-title">{item.title}</span>
                        <span className="trash-sub">{kindLabel} · удалено {relTime(item.deletedAt)}</span>
                      </div>
                      <button type="button" className="btn sm" onClick={() => { void restoreTrash(item.id) }}>
                        <RotateCcw size={13} />Вернуть
                      </button>
                      <button type="button" className="icon-btn sm" onClick={() => removeTrash(item.id)} title="Убрать из корзины">
                        <X size={14} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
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
