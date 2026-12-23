import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  Check, CheckCircle2, ChevronRight, Copy, Eye, Flag, Layers, Pencil, RotateCcw, Trash2, UserCheck, UserMinus,
} from 'lucide-react'
import { usePick, useStore, byPos } from '../store'
import { Avatar, PRIORITIES, useEsc, useOpenTask } from './ui'
import { createTask, effectiveTaskStageId } from '../lib/tasks'
import type { Priority, Task } from '../data/types'

interface CtxPayload {
  taskId: string
  x: number
  y: number
}

const OPEN_EVENT = 'open-task-ctx'
const STATE_EVENT = 'task-ctx-state'
let activeCtxTaskId: string | null = null

function notifyActive(id: string | null) {
  activeCtxTaskId = id
  window.dispatchEvent(new CustomEvent<string | null>(STATE_EVENT, { detail: id }))
}

export function openTaskContextMenu(taskId: string, x: number, y: number) {
  window.dispatchEvent(new CustomEvent<CtxPayload>(OPEN_EVENT, { detail: { taskId, x, y } }))
}

export function useActiveContextTaskId(): string | null {
  const [id, setId] = useState<string | null>(activeCtxTaskId)
  useEffect(() => {
    const h = (e: Event) => setId((e as CustomEvent<string | null>).detail)
    window.addEventListener(STATE_EVENT, h)
    return () => window.removeEventListener(STATE_EVENT, h)
  }, [])
  return id
}

function MenuInner({ task, x, y, onClose }: { task: Task; x: number; y: number; onClose: () => void }) {
  const { me, profiles, columns, milestones, tasks, patch, del, toast } = usePick('me', 'profiles', 'columns', 'milestones', 'tasks', 'patch', 'del', 'toast')
  const { open } = useOpenTask()
  const menuRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y, flipLeft: false })
  const [sub, setSub] = useState<'status' | 'stage' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEsc(onClose)

  useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const width = el.offsetWidth
    const height = el.offsetHeight
    const pad = 12
    const left = Math.max(pad, Math.min(x, window.innerWidth - width - pad))
    const top = Math.max(pad, Math.min(y, window.innerHeight - height - pad))
    const flipLeft = left + width + 196 > window.innerWidth - pad
    setPos({ left, top, flipLeft })
  }, [x, y])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose()
    }
    const onScroll = () => onClose()
    const onResize = () => onClose()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [onClose])

  const cols = [...columns].sort(byPos)
  const stages = [...milestones].sort(byPos)
  const currentStageId = effectiveTaskStageId(task, stages)
  const doneCol = cols.find((c) => c.is_done)
  const activeCol = cols.find((c) => !c.is_done && c.title.toLowerCase().includes('работ')) ?? cols.find((c) => !c.is_done)
  const isDone = !!cols.find((c) => c.id === task.column_id)?.is_done
  const isMine = !!me && task.assignee_id === me.id

  const moveToCol = (colId: string, label?: string) => {
    if (task.column_id === colId) { onClose(); return }
    const inTarget = tasks.filter((t) => t.column_id === colId)
    const position = inTarget.length ? Math.max(...inTarget.map((t) => t.position)) + 1 : 1
    patch('tasks', task.id, { column_id: colId, position })
    if (label) toast(label)
    onClose()
  }

  const toggleAssignMe = () => {
    if (!me) return
    patch('tasks', task.id, { assignee_id: isMine ? null : me.id })
    onClose()
  }

  const setPriority = (p: Priority) => {
    patch('tasks', task.id, { priority: p })
    onClose()
  }

  const setAssignee = (id: string | null) => {
    patch('tasks', task.id, { assignee_id: id })
    onClose()
  }

  const setStage = (stageId: string) => {
    if (currentStageId !== stageId) {
      const st = stages.find((s) => s.id === stageId)
      patch('tasks', task.id, { milestone_id: stageId, checkpoint_id: null })
      if (st) toast(`Задача перенесена в этап «${st.title}»`)
    }
    onClose()
  }

  const duplicate = () => {
    createTask(task.title + ' (копия)', task.column_id, {
      description: task.description,
      milestone_id: task.milestone_id,
      checkpoint_id: task.checkpoint_id,
      assignee_id: task.assignee_id,
      priority: task.priority,
      label_ids: [...task.label_ids],
    })
    toast('Задача дублирована')
    onClose()
  }

  const handleDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    del('tasks', task.id)
    onClose()
  }

  return (
    <div
      ref={menuRef}
      className="ctx-menu glass"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {me && (
        <button type="button" className="ctx-item" role="menuitem" onClick={toggleAssignMe}>
          {isMine ? <UserMinus size={14} /> : <UserCheck size={14} />}
          <span>{isMine ? 'Снять с себя' : 'Взять на себя'}</span>
          <span style={{ marginLeft: 'auto' }}><Avatar user={me} size={16} /></span>
        </button>
      )}

      {!isDone && doneCol && (
        <button type="button" className="ctx-item done-act" role="menuitem" onClick={() => moveToCol(doneCol.id, `Перенесено в «${doneCol.title}»`)}>
          <CheckCircle2 size={14} />
          <span>В «{doneCol.title}»</span>
        </button>
      )}
      {isDone && activeCol && (
        <button type="button" className="ctx-item" role="menuitem" onClick={() => moveToCol(activeCol.id, `Возвращено в «${activeCol.title}»`)}>
          <RotateCcw size={14} />
          <span>Вернуть в «{activeCol.title}»</span>
        </button>
      )}

      <div className="ctx-sep" />

      <div className="ctx-section">
        <span className="ctx-label">Приоритет</span>
        <div className="ctx-inline-row">
          {PRIORITIES.map((p) => (
            <button
              key={p.value}
              type="button"
              className={'ctx-prio-btn' + (task.priority === p.value ? ' on' : '')}
              onClick={() => setPriority(p.value)}
              title={p.label}
              aria-label={`Приоритет: ${p.label}`}
            >
              <span className="dot" style={{ background: p.color }} />
              <span>{p.label.slice(0, 4)}</span>
            </button>
          ))}
        </div>
      </div>

      {profiles.length > 0 && (
        <div className="ctx-section">
          <span className="ctx-label">Исполнитель</span>
          <div className="ctx-inline-row">
            {profiles.map((u) => (
              <button
                key={u.id}
                type="button"
                className={'ctx-av-btn' + (task.assignee_id === u.id ? ' on' : '')}
                onClick={() => setAssignee(u.id)}
                title={u.name}
                aria-label={`Назначить: ${u.name}`}
              >
                <Avatar user={u} size={22} />
              </button>
            ))}
            <button
              type="button"
              className={'ctx-av-btn' + (!task.assignee_id ? ' on' : '')}
              onClick={() => setAssignee(null)}
              title="Не назначен"
              aria-label="Снять исполнителя"
            >
              <Avatar user={null} size={22} />
            </button>
          </div>
        </div>
      )}

      <div className="ctx-sep" />

      <div
        className="ctx-sub-wrap"
        onMouseEnter={() => setSub('status')}
        onMouseLeave={() => setSub((s) => (s === 'status' ? null : s))}
      >
        <button type="button" className="ctx-item" onClick={() => setSub((s) => (s === 'status' ? null : 'status'))}>
          <Flag size={14} />
          <span>Статус</span>
          <ChevronRight size={13} style={{ marginLeft: 'auto', opacity: 0.65 }} />
        </button>
        {sub === 'status' && (
          <div className={'ctx-sub glass' + (pos.flipLeft ? ' sub-left' : '')} role="menu">
            {cols.map((c) => (
              <button key={c.id} type="button" className="ctx-item" role="menuitem" onClick={() => moveToCol(c.id)}>
                <span style={{ flex: 1, textAlign: 'left' }}>{c.title}</span>
                {task.column_id === c.id && <Check size={13} />}
              </button>
            ))}
          </div>
        )}
      </div>

      {stages.length > 0 && (
        <div
          className="ctx-sub-wrap"
          onMouseEnter={() => setSub('stage')}
          onMouseLeave={() => setSub((s) => (s === 'stage' ? null : s))}
        >
          <button type="button" className="ctx-item" onClick={() => setSub((s) => (s === 'stage' ? null : 'stage'))}>
            <Layers size={14} />
            <span>Этап</span>
            <ChevronRight size={13} style={{ marginLeft: 'auto', opacity: 0.65 }} />
          </button>
          {sub === 'stage' && (
            <div className={'ctx-sub glass' + (pos.flipLeft ? ' sub-left' : '')} role="menu">
              {stages.map((st) => (
                <button key={st.id} type="button" className="ctx-item" role="menuitem" onClick={() => setStage(st.id)}>
                  <span className="dot" style={{ background: st.color }} />
                  <span style={{ flex: 1, textAlign: 'left' }}>{st.title}</span>
                  {currentStageId === st.id && <Check size={13} />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <button type="button" className="ctx-item" role="menuitem" onClick={duplicate}>
        <Copy size={14} />
        <span>Дублировать</span>
      </button>

      <button type="button" className="ctx-item" role="menuitem" onClick={() => { open(task.id, false); onClose() }}>
        <Eye size={14} />
        <span>Открыть задачу</span>
      </button>

      <button type="button" className="ctx-item" role="menuitem" onClick={() => { open(task.id, true); onClose() }}>
        <Pencil size={14} />
        <span>Редактировать…</span>
      </button>

      <div className="ctx-sep" />

      <button
        type="button"
        className={'ctx-item danger' + (confirmDelete ? ' confirming' : '')}
        role="menuitem"
        onClick={handleDelete}
      >
        <Trash2 size={14} />
        <span>{confirmDelete ? 'Точно удалить? Нажмите ещё раз' : 'Удалить задачу'}</span>
      </button>
    </div>
  )
}

export function TaskContextMenu() {
  const [payload, setPayload] = useState<CtxPayload | null>(null)
  const task = useStore((s) => (payload ? s.tasks.find((t) => t.id === payload.taskId) : undefined))

  const close = () => {
    setPayload(null)
    notifyActive(null)
  }

  useEffect(() => {
    const h = (e: Event) => {
      const detail = (e as CustomEvent<CtxPayload>).detail
      setPayload(detail)
      notifyActive(detail.taskId)
    }
    window.addEventListener(OPEN_EVENT, h)
    return () => window.removeEventListener(OPEN_EVENT, h)
  }, [])

  // Задачу удалили при открытом меню: без сброса оно всплыло бы снова после восстановления
  const missing = !!payload && !task
  useEffect(() => {
    if (missing) close()
  }, [missing])

  if (!payload || !task) return null
  return createPortal(
    <MenuInner key={`${task.id}-${payload.x}-${payload.y}`} task={task} x={payload.x} y={payload.y} onClose={close} />,
    document.body,
  )
}
