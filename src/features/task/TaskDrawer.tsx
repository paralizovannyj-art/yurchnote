import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { DndContext, closestCenter, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, arrayMove, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Check, CheckCircle2, Circle, Diamond, GripVertical, Link2, Paperclip, Pencil, Plus, Settings2, Trash2, X } from 'lucide-react'
import { usePick, useStore, byPos } from '../../store'
import { Avatar, ConfirmDialog, Drawer, LabelChip, MarkdownView, PALETTE, PRIORITIES, Swatches, prio, toggleMarkdownCheckbox, useOpenTask } from '../../components/ui'
import { LazyRichDocEditor, type RichEditorHandle } from '../../components/editor/LazyRichDocEditor'
import LabelsModal from '../board/LabelsModal'
import { uid } from '../../lib/positions'
import { relTime } from '../../lib/dates'
import { clearDraft, loadDraft, saveDraft } from '../../lib/drafts'
import { useDragSensors } from '../../lib/dragSensors'
import { useSyncedText } from '../../lib/useSyncedText'
import { effectiveTaskStageId, requestSwitchBoardStage } from '../../lib/tasks'
import { GAMEDEV_TEMPLATES, findMatchingLabelId, type GamedevTemplate } from '../../lib/templates'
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
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== sub.title && onRename(e.target.value.trim())}
      />
      <button type="button" className="icon-btn" onClick={onDelete} title="Удалить подзадачу"><Trash2 size={14} /></button>
    </div>
  )
}

function Inner({
  task,
  editing,
  onSetEditing,
  onClose,
  onOpenOther,
}: {
  task: Task
  editing: boolean
  onSetEditing: (v: boolean) => void
  onClose: () => void
  onOpenOther: (id: string) => void
}) {
  const { columns, profiles, labels, milestones, checkpoints, tasks, subtasks, comments, notifications, me, add, patch, del } = usePick('columns', 'profiles', 'labels', 'milestones', 'checkpoints', 'tasks', 'subtasks', 'comments', 'notifications', 'me', 'add', 'patch', 'del')
  const location = useLocation()
  const navigate = useNavigate()
  const unsent = useStore((s) => s.unsent)
  const [title, setTitle] = useState(task.title)
  const [desc, setDesc] = useState(task.description)
  const [descUploading, setDescUploading] = useState(false)
  const draftKey = `${me?.id ?? ''}:${task.id}`
  const [comment, setComment] = useState(() => loadDraft(draftKey))
  const [commentUploading, setCommentUploading] = useState(false)
  const [newSub, setNewSub] = useState('')
  const [linking, setLinking] = useState(false)
  const [linkQuery, setLinkQuery] = useState('')
  const [addingLabel, setAddingLabel] = useState(false)
  const [newLabelName, setNewLabelName] = useState('')
  const [newLabelColor, setNewLabelColor] = useState(() => PALETTE[0])
  const [managingLabels, setManagingLabels] = useState(false)
  const [confirm, setConfirm] = useState(false)

  const subSensors = useDragSensors()
  const titleRef = useRef<HTMLInputElement>(null)
  const descEditorRef = useRef<RichEditorHandle | null>(null)
  const commentEditorRef = useRef<RichEditorHandle | null>(null)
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
    if (editing && task.title === 'Новая задача' && titleRef.current) {
      titleRef.current.focus()
      titleRef.current.select()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing])

  useEffect(() => {
    if (document.activeElement !== titleRef.current) setTitle(task.title)
  }, [task.title])

  const markDescSaved = useSyncedText({
    stored: task.description, local: desc, setLocal: setDesc, busy: descUploading, editorApiRef: descEditorRef,
  })

  useEffect(() => { saveDraft(draftKey, comment) }, [draftKey, comment])

  const flushEdits = useCallback(() => {
    if (deletedRef.current) return
    const cur = latestRef.current
    const updates: Partial<Task> = {}
    const trimmed = cur.title.trim()
    if (trimmed && trimmed !== cur.taskTitle) updates.title = trimmed
    if (cur.desc !== cur.taskDesc) {
      updates.description = cur.desc
      markDescSaved(cur.desc)
    }
    if (Object.keys(updates).length > 0) patch('tasks', task.id, updates)
  }, [patch, task.id, markDescSaved])

  useEffect(() => {
    if (!editing || descUploading || desc === task.description) return
    const h = setTimeout(() => {
      if (!deletedRef.current && latestRef.current.desc !== latestRef.current.taskDesc) {
        markDescSaved(latestRef.current.desc)
        patch('tasks', task.id, { description: latestRef.current.desc })
      }
    }, 500)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desc, descUploading, editing])

  useEffect(() => {
    window.addEventListener('beforeunload', flushEdits)
    return () => {
      window.removeEventListener('beforeunload', flushEdits)
      flushEdits()
    }
  }, [flushEdits])

  useEffect(() => {
    if (editing) return
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('.lightbox-overlay, .spotlight-overlay, .notif-popover, .ctx-menu')) return
      if (e.key.toLowerCase() === 'e' || e.code === 'KeyE') {
        e.preventDefault()
        onSetEditing(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, onSetEditing])

  const finishEditing = useCallback(() => {
    flushEdits()
    setLinking(false)
    setLinkQuery('')
    onSetEditing(false)
  }, [flushEdits, onSetEditing])

  const set = (p: Partial<Task>) => patch('tasks', task.id, p)
  const commitTitle = () => { const t = title.trim(); if (t && t !== task.title) set({ title: t }); else setTitle(task.title) }

  const stages = [...milestones].sort(byPos)
  const effectiveStageId = effectiveTaskStageId(task, milestones)
  const stageCheckpoints = checkpoints.filter((c) => c.milestone_id === effectiveStageId).sort(byPos)
  const subs = subtasks.filter((s) => s.task_id === task.id).sort(byPos)
  const done = subs.filter((s) => s.done).length
  const cs = comments.filter((c) => c.task_id === task.id).sort((a, b) => a.created_at.localeCompare(b.created_at))

  const col = columns.find((c) => c.id === task.column_id)
  const stage = milestones.find((m) => m.id === effectiveStageId)
  const cp = checkpoints.find((c) => c.id === task.checkpoint_id)
  const assignee = profiles.find((p) => p.id === task.assignee_id)
  const creator = profiles.find((p) => p.id === task.created_by)
  const names = profiles.map((x) => x.name)
  const taskLabels = labels.filter((l) => task.label_ids.includes(l.id))
  const p = prio(task.priority)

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
    const body = comment.trim()
    if (!body || commentUploading) return
    add('comments', { id: uid(), task_id: task.id, author_id: me?.id ?? null, body, created_at: new Date().toISOString() })
    setComment('')
    commentEditorRef.current?.clear()
  }

  const toggleLabel = (id: string) =>
    set({ label_ids: task.label_ids.includes(id) ? task.label_ids.filter((x) => x !== id) : [...task.label_ids, id] })

  const createInlineLabel = () => {
    const clean = newLabelName.trim()
    if (!clean) return
    const id = uid()
    add('labels', { id, name: clean, color: newLabelColor })
    if (!task.label_ids.includes(id)) set({ label_ids: [...task.label_ids, id] })
    setNewLabelName('')
    setAddingLabel(false)
  }

  const applyTaskTemplate = (tpl: GamedevTemplate) => {
    setDesc(tpl.taskBody)
    markDescSaved(tpl.taskBody)
    descEditorRef.current?.setMarkdown(tpl.taskBody)
    const updates: Partial<Task> = { description: tpl.taskBody }
    if (task.label_ids.length === 0) {
      const matched = findMatchingLabelId(tpl, labels)
      if (matched) updates.label_ids = [matched]
    }
    if (tpl.suggestedPriority && task.priority === 'medium' && !task.description.trim()) {
      updates.priority = tpl.suggestedPriority
    }
    set(updates)
  }

  const doneCols = new Set(columns.filter((c) => c.is_done).map((c) => c.id))

  return (
    <Drawer onClose={onClose} onEsc={editing ? finishEditing : undefined}>
      {!editing ? (
        <div key="view" className="task-mode-body">
          <div className="task-view-top">
            <div className="task-view-pills">
              {col && (
                <span className={'task-status-pill' + (col.is_done ? ' done' : '')}>
                  {col.is_done ? <Check size={12} /> : <span className="dot" style={{ background: 'var(--accent)' }} />}
                  {col.title}
                </span>
              )}
              {stage && (
                <button
                  type="button"
                  className="task-stage-pill clickable"
                  title="Открыть этот этап на доске"
                  onClick={() => {
                    requestSwitchBoardStage(stage.id)
                    onClose()
                    if (location.pathname !== '/') navigate('/')
                  }}
                >
                  <span className="dot" style={{ background: stage.color }} />
                  <span>{stage.title}</span>
                  {cp && (
                    <>
                      <span className="muted">·</span>
                      <Diamond size={10} />
                      <span>{cp.title}</span>
                    </>
                  )}
                </button>
              )}
            </div>
            <div className="task-view-actions">
              <button type="button" className="btn sm" onClick={() => onSetEditing(true)} title="Редактировать задачу (E)">
                <Pencil size={13} />Редактировать
              </button>
              <button type="button" className="icon-btn" onClick={onClose} title="Закрыть"><X size={18} /></button>
            </div>
          </div>

          <h1 className={'task-view-title' + (col?.is_done ? ' done' : '')}>{task.title}</h1>

          <div className="task-view-meta">
            <div className="task-meta-cell">
              <span className="task-meta-label">Исполнитель</span>
              <div className="task-meta-val">
                <Avatar user={assignee} size={22} />
                <span className={assignee ? undefined : 'muted'}>{assignee?.name ?? 'Не назначен'}</span>
              </div>
            </div>
            <div className="task-meta-cell">
              <span className="task-meta-label">Приоритет</span>
              <div className="task-meta-val">
                <span className="dot" style={{ background: p.color }} />
                <span>{p.label}</span>
              </div>
            </div>
          </div>

          {taskLabels.length > 0 && (
            <div className="task-view-tags">
              {taskLabels.map((l) => <LabelChip key={l.id} label={l} />)}
            </div>
          )}

          <div className="task-view-stamp">
            Создано {creator ? `${creator.name}, ` : ''}{relTime(task.created_at)}
            {task.updated_at && task.updated_at !== task.created_at && ` · обновлено ${relTime(task.updated_at)}`}
          </div>

          <div className="field">
            <label>Описание</label>
            {task.description.trim() ? (
              <div className="task-view-desc md">
                <MarkdownView
                  onToggleCheckbox={(lineIdx) =>
                    set({ description: toggleMarkdownCheckbox(task.description, lineIdx) })
                  }
                >
                  {task.description}
                </MarkdownView>
              </div>
            ) : (
              <div className="task-view-empty">Описание не добавлено</div>
            )}
          </div>

          {subs.length > 0 && (
            <div className="field">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label>Подзадачи</label>
                <span className="muted" style={{ fontSize: 12 }}>{done}/{subs.length} · {Math.round((done / subs.length) * 100)}%</span>
              </div>
              <div className="progress"><div style={{ width: (done / subs.length) * 100 + '%' }} /></div>
              <div className="sub-view-list">
                {subs.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={'sub-view' + (s.done ? ' done' : '')}
                    onClick={() => patch('subtasks', s.id, { done: !s.done })}
                    title={s.done ? 'Отметить невыполненной' : 'Отметить выполненной'}
                  >
                    {s.done
                      ? <CheckCircle2 size={15} className="sub-view-icon done" />
                      : <Circle size={15} className="sub-view-icon" />}
                    <span>{s.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {relatedTasks.length > 0 && (
            <div className="field">
              <label>Связанные задачи · {relatedTasks.length}</label>
              {relatedTasks.map((rt) => {
                const st = milestones.find((m) => m.id === rt.milestone_id)
                const isDone = doneCols.has(rt.column_id)
                return (
                  <button
                    key={rt.id}
                    type="button"
                    className="rel-task rel-task-btn"
                    onClick={() => onOpenOther(rt.id)}
                  >
                    <span className="dot" style={{ background: prio(rt.priority).color }} />
                    <span className="rel-title" style={isDone ? { textDecoration: 'line-through', color: 'var(--muted)' } : undefined}>
                      {rt.title}
                    </span>
                    {st && <span className="rel-stage"><span className="dot" style={{ background: st.color }} />{st.title}</span>}
                  </button>
                )
              })}
            </div>
          )}

          <div className="field">
            <label>Комментарии {cs.length > 0 && `· ${cs.length}`}</label>
            {cs.map((c) => {
              const a = profiles.find((pr) => pr.id === c.author_id)
              return (
                <div key={c.id} className="comment">
                  <Avatar user={a} />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12 }}><b>{a?.name ?? 'Удалённый пользователь'}</b> <span className="muted">{unsent['comments:' + c.id] ? 'Не отправлено — повторяем попытку…' : relTime(c.created_at)}</span></div>
                    <div className="bubble md"><MarkdownView mentions={names}>{c.body}</MarkdownView></div>
                  </div>
                  {c.author_id === me?.id && <button type="button" className="icon-btn" onClick={() => del('comments', c.id)} title="Удалить"><Trash2 size={14} /></button>}
                </div>
              )
            })}
            <LazyRichDocEditor
              value={comment}
              onChange={setComment}
              onUploadingChange={setCommentUploading}
              onSubmitShortcut={addComment}
              variant="comment"
              placeholder="Написать комментарий… «@» — позвать участника. Вставляйте фото, видео и звук (Ctrl+V или перетаскиванием), Ctrl+Enter — отправить"
              editorApiRef={commentEditorRef}
            />
            <div className="row-actions" style={{ alignItems: 'center' }}>
              <button
                type="button"
                className="btn ghost sm"
                style={{ marginRight: 'auto' }}
                onClick={() => commentEditorRef.current?.openMediaPicker()}
                disabled={commentUploading}
                title="Вставить фото, видео (.mp4, .webm) или звук (.mp3, .wav, .ogg)"
              >
                <Paperclip size={13} />Медиа
              </button>
              <button type="button" className="btn primary sm" onClick={addComment} disabled={!comment.trim() || commentUploading}>
                {commentUploading ? 'Загрузка…' : 'Отправить'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div key="edit" className="task-mode-body">
          <div className="task-view-top">
            <span className="task-edit-badge">
              <Pencil size={12} />Редактирование
            </span>
            <div className="task-view-actions">
              <button type="button" className="btn primary sm" onClick={finishEditing} disabled={descUploading}>
                <Check size={14} />{descUploading ? 'Загрузка…' : 'Готово'}
              </button>
              <button type="button" className="icon-btn" onClick={onClose} title="Закрыть"><X size={18} /></button>
            </div>
          </div>

          <input
            ref={titleRef}
            className="title-input"
            placeholder="Название задачи"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />

          <div>
            <div className="prop"><label>Статус</label>
              <select className="select" value={task.column_id} onChange={(e) => set({ column_id: e.target.value })}>
                {[...columns].sort(byPos).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select></div>
            <div className="prop"><label>Этап</label>
              <select
                className="select"
                value={effectiveStageId ?? ''}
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
                {stageCheckpoints.map((c) => <option key={c.id} value={c.id}>◆ {c.title}</option>)}
              </select></div>
            <div className="prop"><label>Исполнитель</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <Avatar user={assignee} />
                <select className="select" value={task.assignee_id ?? ''} onChange={(e) => set({ assignee_id: e.target.value || null })}>
                  <option value="">Не назначен</option>
                  {profiles.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                </select></div></div>
            <div className="prop"><label>Приоритет</label>
              <select className="select" value={task.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
                {PRIORITIES.map((pr) => <option key={pr.value} value={pr.value}>{pr.label}</option>)}
              </select></div>
            <div className="prop" style={{ alignItems: 'start', paddingTop: 4 }}><label>Теги</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="label-picker">
                  {labels.map((l) => (
                    <span key={l.id} className={'chip' + (task.label_ids.includes(l.id) ? ' on' : '')} style={{ background: l.color + '26', color: l.color, borderColor: task.label_ids.includes(l.id) ? l.color : 'transparent' }} onClick={() => toggleLabel(l.id)}>{l.name}</span>
                  ))}
                  <button
                    type="button"
                    className="chip add-label-chip"
                    onClick={() => {
                      setNewLabelColor(PALETTE[labels.length % PALETTE.length])
                      setAddingLabel((v) => !v)
                    }}
                    title="Создать новую метку"
                  >
                    <Plus size={11} />{labels.length === 0 ? 'Создать метку' : 'Метка'}
                  </button>
                  {labels.length > 0 && (
                    <button
                      type="button"
                      className="icon-btn sm"
                      onClick={() => setManagingLabels(true)}
                      title="Управление метками"
                      aria-label="Управление метками"
                    >
                      <Settings2 size={13} />
                    </button>
                  )}
                </div>
                {addingLabel && (
                  <div className="inline-label-creator">
                    <div className="edit-row">
                      <input
                        className="input"
                        autoFocus
                        placeholder="Название метки, Enter"
                        value={newLabelName}
                        onChange={(e) => setNewLabelName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') createInlineLabel()
                          if (e.key === 'Escape') { e.stopPropagation(); setAddingLabel(false); setNewLabelName('') }
                        }}
                      />
                      <button type="button" className="btn primary sm" onClick={createInlineLabel} disabled={!newLabelName.trim()}>Создать</button>
                      <button type="button" className="icon-btn sm" onClick={() => { setAddingLabel(false); setNewLabelName('') }} title="Отмена"><X size={13} /></button>
                    </div>
                    <Swatches value={newLabelColor} onChange={setNewLabelColor} />
                  </div>
                )}
              </div></div>
          </div>

          <div className="field">
            <label>Описание</label>
            {!desc.trim() && (
              <div className="template-bar">
                <span className="template-bar-label">Шаблон:</span>
                {GAMEDEV_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    className="template-chip"
                    onClick={() => applyTaskTemplate(tpl)}
                  >
                    <span>{tpl.icon}</span>
                    <span>{tpl.label}</span>
                  </button>
                ))}
              </div>
            )}
            <LazyRichDocEditor
              value={desc}
              onChange={setDesc}
              onUploadingChange={setDescUploading}
              variant="field"
              placeholder="Опишите задачу… Введите «/» для блоков или вставьте фото, видео (.mp4, .webm) и звук (.mp3, .wav, .ogg)"
              editorApiRef={descEditorRef}
            />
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
              <button type="button" className="icon-btn" onClick={addSub} title="Добавить подзадачу"><Plus size={16} /></button>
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

          <div className="row-actions" style={{ marginTop: 'auto', paddingTop: 12, alignItems: 'center' }}>
            <button type="button" className="btn danger ghost" style={{ marginRight: 'auto' }} onClick={() => setConfirm(true)}>
              <Trash2 size={15} />Удалить задачу
            </button>
            <button type="button" className="btn primary" onClick={finishEditing} disabled={descUploading}>
              <Check size={15} />{descUploading ? 'Загрузка…' : 'Готово'}
            </button>
          </div>
        </div>
      )}

      {managingLabels && (
        <LabelsModal onClose={() => setManagingLabels(false)} />
      )}

      {confirm && (
        <ConfirmDialog
          text={`Задача «${task.title}» переместится в корзину вместе с подзадачами и комментариями.`}
          onConfirm={() => { flushEdits(); deletedRef.current = true; clearDraft(draftKey); del('tasks', task.id); onClose() }}
          onClose={() => setConfirm(false)}
        />
      )}
    </Drawer>
  )
}

export default function TaskDrawer() {
  const { openId, initialEdit, open, setEditParam, close } = useOpenTask()
  const ready = useStore((s) => s.ready)
  const task = useStore((s) => s.tasks.find((t) => t.id === openId))

  useEffect(() => {
    // Без новой записи в истории: иначе «Назад» возвращает к удалённой задаче
    if (ready && openId && !task) close(true)
  }, [ready, openId, task, close])

  if (!openId || !task) return null
  return (
    <Inner
      key={task.id}
      task={task}
      editing={initialEdit}
      onSetEditing={setEditParam}
      onClose={close}
      onOpenOther={(id) => open(id, false)}
    />
  )
}
