import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, X } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { Avatar, ConfirmDialog, Drawer, MarkdownView, PRIORITIES, useOpenTask } from '../../components/ui'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import type { Priority, Task } from '../../data/types'

function Inner({ task, onClose }: { task: Task; onClose: () => void }) {
  const { columns, profiles, labels, milestones, subtasks, comments, me, add, patch, del } = useStore()
  const [title, setTitle] = useState(task.title)
  const [desc, setDesc] = useState(task.description)
  const [preview, setPreview] = useState(!!task.description)
  const [newSub, setNewSub] = useState('')
  const [comment, setComment] = useState('')
  const [confirm, setConfirm] = useState(false)

  const titleRef = useRef<HTMLInputElement>(null)
  const descRef = useRef<HTMLTextAreaElement>(null)
  const deletedRef = useRef(false)
  const latestRef = useRef({ title, desc, taskTitle: task.title, taskDesc: task.description })
  latestRef.current = { title, desc, taskTitle: task.title, taskDesc: task.description }

  useEffect(() => {
    if (task.title === 'Новая задача' && titleRef.current) {
      titleRef.current.focus()
      titleRef.current.select()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (document.activeElement !== titleRef.current) setTitle(task.title)
  }, [task.title])

  useEffect(() => {
    if (document.activeElement !== descRef.current) setDesc(task.description)
  }, [task.description])

  useEffect(() => {
    if (desc === task.description) return
    const h = setTimeout(() => {
      if (!deletedRef.current && latestRef.current.desc !== latestRef.current.taskDesc) {
        patch('tasks', task.id, { description: latestRef.current.desc })
      }
    }, 500)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desc])

  useEffect(() => {
    return () => {
      if (deletedRef.current) return
      const cur = latestRef.current
      const updates: Partial<Task> = {}
      const trimmed = cur.title.trim()
      if (trimmed && trimmed !== cur.taskTitle) updates.title = trimmed
      if (cur.desc !== cur.taskDesc) updates.description = cur.desc
      if (Object.keys(updates).length > 0) patch('tasks', task.id, updates)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id])

  const set = (p: Partial<Task>) => patch('tasks', task.id, p)
  const commitTitle = () => { const t = title.trim(); if (t && t !== task.title) set({ title: t }); else setTitle(task.title) }

  const subs = subtasks.filter((s) => s.task_id === task.id).sort(byPos)
  const done = subs.filter((s) => s.done).length
  const cs = comments.filter((c) => c.task_id === task.id).sort((a, b) => a.created_at.localeCompare(b.created_at))

  const addSub = () => {
    if (!newSub.trim()) return
    add('subtasks', { id: uid(), task_id: task.id, title: newSub.trim(), done: false, position: subs.length ? subs[subs.length - 1].position + 1 : 1 })
    setNewSub('')
  }
  const addComment = () => {
    if (!comment.trim()) return
    add('comments', { id: uid(), task_id: task.id, author_id: me?.id ?? null, body: comment.trim(), created_at: new Date().toISOString() })
    setComment('')
  }
  const toggleLabel = (id: string) =>
    set({ label_ids: task.label_ids.includes(id) ? task.label_ids.filter((x) => x !== id) : [...task.label_ids, id] })

  return (
    <Drawer onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <input ref={titleRef} className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={commitTitle} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
        <button className="icon-btn" onClick={onClose} title="Закрыть"><X size={18} /></button>
      </div>

      <div>
        <div className="prop"><label>Статус</label>
          <select className="select" value={task.column_id} onChange={(e) => set({ column_id: e.target.value })}>
            {[...columns].sort(byPos).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select></div>
        <div className="prop"><label>Исполнитель</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Avatar user={profiles.find((p) => p.id === task.assignee_id)} />
            <select className="select" value={task.assignee_id ?? ''} onChange={(e) => set({ assignee_id: e.target.value || null })}>
              <option value="">Не назначен</option>
              {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div></div>
        <div className="prop"><label>Приоритет</label>
          <select className="select" value={task.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select></div>
        <div className="prop"><label>Этап</label>
          <select className="select" value={task.milestone_id ?? ''} onChange={(e) => set({ milestone_id: e.target.value || null })}>
            <option value="">Без этапа</option>
            {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select></div>
        <div className="prop"><label>Срок</label>
          <div style={{ display: 'flex', gap: 6 }}>
            <input type="date" className="input" value={task.due_date ?? ''} onChange={(e) => set({ due_date: e.target.value || null })} />
            {task.due_date && <button className="icon-btn" onClick={() => set({ due_date: null })} title="Убрать срок"><X size={15} /></button>}
          </div></div>
        <div className="prop" style={{ alignItems: 'start', paddingTop: 4 }}><label>Метки</label>
          <div className="label-picker">
            {labels.length === 0 && <span className="muted">Добавьте метки в настройках</span>}
            {labels.map((l) => (
              <span key={l.id} className={'chip' + (task.label_ids.includes(l.id) ? ' on' : '')} style={{ background: l.color + '26', color: l.color, borderColor: task.label_ids.includes(l.id) ? l.color : 'transparent' }} onClick={() => toggleLabel(l.id)}>{l.name}</span>
            ))}
          </div></div>
      </div>

      <div className="field">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label>Описание</label>
          <div className="seg"><button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>Правка</button><button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>Просмотр</button></div>
        </div>
        {preview
          ? <div className="md" onDoubleClick={() => setPreview(false)}>{desc.trim() ? <MarkdownView>{desc}</MarkdownView> : <span className="muted">Описания нет. Дважды кликните, чтобы добавить.</span>}</div>
          : <textarea ref={descRef} className="input" rows={6} placeholder="Поддерживается Markdown" value={desc} onChange={(e) => setDesc(e.target.value)} />}
      </div>

      <div className="field">
        <label>Подзадачи {subs.length > 0 && `· ${done}/${subs.length}`}</label>
        {subs.length > 0 && <div className="progress"><div style={{ width: (done / subs.length) * 100 + '%' }} /></div>}
        {subs.map((s) => (
          <div key={s.id} className={'sub' + (s.done ? ' done' : '')}>
            <input type="checkbox" checked={s.done} onChange={() => patch('subtasks', s.id, { done: !s.done })} />
            <input key={s.id + ':' + s.title} className="t" defaultValue={s.title} onBlur={(e) => e.target.value.trim() && e.target.value !== s.title && patch('subtasks', s.id, { title: e.target.value.trim() })} />
            <button className="icon-btn" onClick={() => del('subtasks', s.id)} title="Удалить подзадачу"><Trash2 size={14} /></button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="input" placeholder="Новая подзадача, Enter" value={newSub} onChange={(e) => setNewSub(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSub()} />
          <button className="icon-btn" onClick={addSub} title="Добавить подзадачу"><Plus size={16} /></button>
        </div>
      </div>

      <div className="field">
        <label>Комментарии {cs.length > 0 && `· ${cs.length}`}</label>
        {cs.map((c) => {
          const a = profiles.find((p) => p.id === c.author_id)
          return (
            <div key={c.id} className="comment">
              <Avatar user={a} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 12 }}><b>{a?.name ?? 'Удалённый пользователь'}</b> <span className="muted">{relTime(c.created_at)}</span></div>
                <div className="bubble">{c.body}</div>
              </div>
              {c.author_id === me?.id && <button className="icon-btn" onClick={() => del('comments', c.id)} title="Удалить"><Trash2 size={14} /></button>}
            </div>
          )
        })}
        <textarea className="input" rows={2} placeholder="Написать комментарий… (Ctrl+Enter — отправить)" value={comment} onChange={(e) => setComment(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && addComment()} />
        <div className="row-actions"><button className="btn primary sm" onClick={addComment} disabled={!comment.trim()}>Отправить</button></div>
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 12 }}>
        <button className="btn danger ghost" onClick={() => setConfirm(true)}><Trash2 size={15} />Удалить задачу</button>
      </div>
      {confirm && <ConfirmDialog text={`Задача «${task.title}» будет удалена вместе с подзадачами и комментариями.`} onConfirm={() => { deletedRef.current = true; del('tasks', task.id); onClose() }} onClose={() => setConfirm(false)} />}
    </Drawer>
  )
}

export default function TaskDrawer() {
  const { openId, close } = useOpenTask()
  const task = useStore((s) => s.tasks.find((t) => t.id === openId))
  if (!openId || !task) return null
  return <Inner key={task.id} task={task} onClose={close} />
}
