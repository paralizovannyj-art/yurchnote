import { useStore, byPos } from '../store'
import { uid } from './positions'
import type { Task } from '../data/types'

export function defaultMilestoneId(): string | null {
  const ms = [...useStore.getState().milestones].sort(byPos)
  return ms.find((m) => m.status === 'active')?.id ?? ms[0]?.id ?? null
}

export function createTask(title: string, columnId?: string, extra: Partial<Task> = {}) {
  const s = useStore.getState()
  const col = columnId ?? [...s.columns].sort(byPos)[0]?.id
  if (!col) { s.toast('Сначала добавьте колонку в настройках'); return null }
  if (!title.trim()) return null
  const inCol = s.tasks.filter((t) => t.column_id === col)
  const position = inCol.length ? Math.max(...inCol.map((t) => t.position)) + 1 : 1
  const now = new Date().toISOString()
  const milestone_id = extra.milestone_id !== undefined ? extra.milestone_id : defaultMilestoneId()
  const task: Task = {
    id: uid(), title: title.trim(), description: '', column_id: col,
    milestone_id, checkpoint_id: null, assignee_id: null,
    priority: 'medium', label_ids: [], related_ids: [], due_date: null, position,
    created_by: s.me?.id ?? null, created_at: now, updated_at: now, ...extra,
  }
  s.add('tasks', task)
  return task
}
