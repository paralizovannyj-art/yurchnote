import { useEffect, useRef, useState } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, arrayMove, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, ImagePlus, Link2, Plus, Trash2, X } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { Avatar, ConfirmDialog, Drawer, MarkdownView, PRIORITIES, prio, toggleMarkdownCheckbox, useOpenTask } from '../../components/ui'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import { useImageUpload } from '../../lib/imageUpload'
import type { Priority, Subtask, Task } from '../../data/types'

function SortableSubtask({
  sub,
  onToggle,
  onRename,
  onDelete,
}: {
  sub: Subtask
  onToggle: () => void
  onRename: (title: string) => void
  onDelete: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: sub.id })
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      className={'sub' + (sub.done ? ' done' : '')}
    >
      <button type="button" className="icon-btn sm sub-drag" title="Перетащить подзадачу" {...attributes} {...listeners}>
        <GripVertical size={13} />
      </button>
      <input type="checkbox" checked={sub.done} onChange={onToggle} />
      <input
        key={sub.id + ':' + sub.title}
        className="t"
        defaultValue={sub.title}
        onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== sub.title && onRename(e.target.value.trim())}
      />
      <button type="button" className="icon-btn" onClick={onDelete} title="Удалить подзадачу"><Trash2 size={14} /></button>
    </div>
  )
}

function Inner({ task, onClose, onOpenOther }: { task: Task; onClose: () => void; onOpenOther: (id: string) => void }) {
  const { columns, profiles, labels, milestones, checkpoints, tasks, subtasks, comments, notifications, me, add, patch, del } = useStore()
  const [title, setTitle] = useState(task.title)
  const [desc, setDesc] = useState(task.description)
  const [preview, setPreview] = useState(!!task.description)
  const [newSub, setNewSub] = useState('')
  const [comment, setComment] = useState('')
  const [linking, setLinking] = useState(false)
  const [linkQuery, setLinkQuery] = useState('')
  const [confirm, setConfirm] = useState(false)

  const subSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const titleRef = useRef<HTMLInputElement>(null)
  const descRef = useRef<HTMLTextAreaElement>(null)
  const commentRef = useRef<HTMLTextAreaElement>(null)
  const descUpload = useImageUpload(setDesc, descRef, () => setPreview(false))
  const commentUpload = useImageUpload(setComment, commentRef)
  const deletedRef = useRef(false)
  const latestRef = useRef({ title, desc, taskTitle: task.title, taskDesc: task.description })
  latestRef.current = { title, desc, taskTitle: task.title, taskDesc: task.description }

  useEffect(() => {
    if (!me) return
    notifications
      .filter((n) => n.user_id === me.id && n.task_id === task.id && !n.read)
      .forEach((n) => patch('notifications', n.id, { read: true }))
  }, [me, notifications, task.id, patch])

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

  const stages = [...milestones].sort(byPos)
  const stageCheckpoints = checkpoints.filter((c) => c.milestone_id === task.milestone_id).sort(byPos)
  const subs = subtasks.filter((s) => s.task_id === task.id).sort(byPos)
  const done = subs.filter((s) => s.done).length
  const cs = comments.filter((c) => c.task_id === task.id).sort((a, b) => a.created_at.localeCompare(b.created_at))

  const relatedIds = task.related_ids ?? []
  const relatedTasks = tasks.filter((t) => relatedIds.includes(t.id))
  const linkCandidates = tasks.filter(
    (t) => t.id !== task.id && !relatedIds.includes(t.id) &&
      (!linkQuery.trim() || t.title.toLowerCase().includes(linkQuery.trim().toLowerCase())),
  )

  const linkTask = (other: Task) => {
    set({ related_ids: [...relatedIds, other.id] })
    const otherRels = other.related_ids ?? []
    if (!otherRels.includes(task.id)) patch('tasks', other.id, { related_ids: [...otherRels, task.id] })
    setLinking(false)
    setLinkQuery('')
  }

  const unlinkTask = (other: Task) => {
    set({ related_ids: relatedIds.filter((id) => id !== other.id) })
    const otherRels = other.related_ids ?? []
    if (otherRels.includes(task.id)) patch('tasks', other.id, { related_ids: otherRels.filter((id) => id !== task.id) })
  }

  const addSub = () => {
    if (!newSub.trim()) return
    add('subtasks', { id: uid(), task_id: task.id, title: newSub.trim(), done: false, position: subs.length ? subs[subs.length - 1].position + 1 : 1 })
    setNewSub('')
  }

  const onSubDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const from = subs.findIndex((s) => s.id === active.id)
    const to = subs.findIndex((s) => s.id === over.id)
    if (from < 0 || to < 0) return
    const reordered = arrayMove(subs, from, to)
    reordered.forEach((s, i) => {
      if (s.position !== i + 1) patch('subtasks', s.id, { position: i + 1 })
    })
  }

  const addComment = () => {
    if (!comment.trim()) return
    add('comments', { id: uid(), task_id: task.id, author_id: me?.id ?? null, body: comment.trim(), created_at: new Date().toISOString() })
    setComment('')
  }

  const toggleLabel = (id: string) =>
    set({ label_ids: task.label_ids.includes(id) ? task.label_ids.filter((x) => x !== id) : [...task.label_ids, id] })

  const doneCols = new Set(columns.filter((c) => c.is_done).map((c) => c.id))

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
        <div className="prop"><label>Этап</label>
          <select
            className="select"
            value={task.milestone_id ?? ''}
            onChange={(e) => set({ milestone_id: e.target.value || null, checkpoint_id: null })}
          >
            {stages.length === 0 && <option value="">Нет этапов</option>}
            {stages.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select></div>
        <div className="prop"><label>Точка</label>
          <select
            className="select"
            value={task.checkpoint_id ?? ''}
            onChange={(e) => set({ checkpoint_id: e.target.value || null })}
            disabled={stageCheckpoints.length === 0}
          >
            <option value="">{stageCheckpoints.length === 0 ? 'В этапе нет контрольных точек' : 'Не привязана'}</option>
            {stageCheckpoints.map((cp) => <option key={cp.id} value={cp.id}>◆ {cp.title}</option>)}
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
        <div className="prop" style={{ alignItems: 'start', paddingTop: 4 }}><label>Теги</label>
          <div className="label-picker">
            {labels.length === 0 && <span className="muted">Добавьте метки в настройках</span>}
            {labels.map((l) => (
              <span key={l.id} className={'chip' + (task.label_ids.includes(l.id) ? ' on' : '')} style={{ background: l.color + '26', color: l.color, borderColor: task.label_ids.includes(l.id) ? l.color : 'transparent' }} onClick={() => toggleLabel(l.id)}>{l.name}</span>
            ))}
          </div></div>
      </div>

      <div className="field">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <label>Описание</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button type="button" className="tool-btn" onClick={descUpload.openFilePicker} disabled={descUpload.uploading} title="Прикрепить скрин или GIF (Ctrl+V)">
              <ImagePlus size={12} />{descUpload.uploading ? 'Загрузка…' : 'Скрин'}
            </button>
            <div className="seg"><button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>Правка</button><button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>Просмотр</button></div>
          </div>
        </div>
        {preview
          ? <div className="md" onDoubleClick={() => setPreview(false)}>{desc.trim() ? <MarkdownView onToggleCheckbox={(line) => { const next = toggleMarkdownCheckbox(desc, line); setDesc(next); patch('tasks', task.id, { description: next }) }}>{desc}</MarkdownView> : <span className="muted">Описания нет. Дважды кликните, чтобы добавить.</span>}</div>
          : <textarea ref={descRef} className="input" rows={5} placeholder="Поддерживается Markdown и вставка скринов по Ctrl+V" value={desc} onChange={(e) => setDesc(e.target.value)} onPaste={descUpload.onPaste} onDragOver={descUpload.onDragOver} onDrop={descUpload.onDrop} />}
        {descUpload.fileInput}
      </div>

      <div className="field">
        <label>Подзадачи {subs.length > 0 && `· ${done}/${subs.length}`}</label>
        {subs.length > 0 && <div className="progress"><div style={{ width: (done / subs.length) * 100 + '%' }} /></div>}
        <DndContext sensors={subSensors} collisionDetection={closestCenter} onDragEnd={onSubDragEnd}>
          <SortableContext items={subs.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            {subs.map((s) => (
              <SortableSubtask
                key={s.id}
                sub={s}
                onToggle={() => patch('subtasks', s.id, { done: !s.done })}
                onRename={(t) => patch('subtasks', s.id, { title: t })}
                onDelete={() => del('subtasks', s.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
        <div style={{ display: 'flex', gap: 6 }}>
          <input className="input" placeholder="Новая подзадача, Enter" value={newSub} onChange={(e) => setNewSub(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addSub()} />
          <button className="icon-btn" onClick={addSub} title="Добавить подзадачу"><Plus size={16} /></button>
        </div>
      </div>

      <div className="field">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label>Связанные задачи {relatedTasks.length > 0 && `· ${relatedTasks.length}`}</label>
          <button type="button" className="btn sm" onClick={() => setLinking((v) => !v)}><Link2 size={12} />Связать</button>
        </div>
        {relatedTasks.map((rt) => {
          const st = milestones.find((m) => m.id === rt.milestone_id)
          const isDone = doneCols.has(rt.column_id)
          return (
            <div key={rt.id} className="rel-task">
              <span className="dot" style={{ background: prio(rt.priority).color }} />
              <button
                type="button"
                className="rel-title"
                style={isDone ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}
                onClick={() => onOpenOther(rt.id)}
              >
                {rt.title}
              </button>
              {st && <span className="rel-stage"><span className="dot" style={{ background: st.color }} />{st.title}</span>}
              <button type="button" className="icon-btn sm" onClick={() => unlinkTask(rt)} title="Убрать связь"><X size={13} /></button>
            </div>
          )
        })}
        {linking && (
          <div className="rel-picker">
            <input
              className="input"
              autoFocus
              placeholder="Поиск задачи для связи…"
              value={linkQuery}
              onChange={(e) => setLinkQuery(e.target.value)}
            />
            <div className="rel-list">
              {linkCandidates.length === 0 ? (
                <div className="muted" style={{ padding: 6, fontSize: 12 }}>Подходящих задач нет</div>
              ) : (
                linkCandidates.slice(0, 6).map((c) => (
                  <button key={c.id} type="button" className="rel-opt" onClick={() => linkTask(c)}>
                    <span className="dot" style={{ background: prio(c.priority).color }} />
                    <span>{c.title}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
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
                <div className="bubble md"><MarkdownView>{c.body}</MarkdownView></div>
              </div>
              {c.author_id === me?.id && <button className="icon-btn" onClick={() => del('comments', c.id)} title="Удалить"><Trash2 size={14} /></button>}
            </div>
          )
        })}
        <textarea
          ref={commentRef}
          className="input"
          rows={2}
          placeholder="Комментарий… (Ctrl+V — вставить скрин, Ctrl+Enter — отправить)"
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !commentUpload.uploading && addComment()}
          onPaste={commentUpload.onPaste}
          onDragOver={commentUpload.onDragOver}
          onDrop={commentUpload.onDrop}
        />
        <div className="row-actions" style={{ alignItems: 'center' }}>
          <button type="button" className="tool-btn" style={{ marginRight: 'auto' }} onClick={commentUpload.openFilePicker} disabled={commentUpload.uploading} title="Прикрепить скрин или GIF">
            <ImagePlus size={13} />{commentUpload.uploading ? 'Загрузка…' : 'Скрин / GIF'}
          </button>
          <button className="btn primary sm" onClick={addComment} disabled={!comment.trim() || commentUpload.uploading}>
            {commentUpload.uploading ? 'Загрузка…' : 'Отправить'}
          </button>
        </div>
        {commentUpload.fileInput}
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 12 }}>
        <button className="btn danger ghost" onClick={() => setConfirm(true)}><Trash2 size={15} />Удалить задачу</button>
      </div>
      {confirm && <ConfirmDialog text={`Задача «${task.title}» будет удалена вместе с подзадачами и комментариями.`} onConfirm={() => { deletedRef.current = true; del('tasks', task.id); onClose() }} onClose={() => setConfirm(false)} />}
    </Drawer>
  )
}

export default function TaskDrawer() {
  const { openId, open, close } = useOpenTask()
  const task = useStore((s) => s.tasks.find((t) => t.id === openId))
  if (!openId || !task) return null
  return <Inner key={task.id} task={task} onClose={close} onOpenOther={open} />
}
