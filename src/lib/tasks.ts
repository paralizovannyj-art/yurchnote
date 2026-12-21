import { useStore, byPos } from '../store'
import { uid } from './positions'
import type { Milestone, Task } from '../data/types'

const ACTIVE_STAGE_KEY = 'yurchnote-active-stage'
export const SELECT_STAGE_EVENT = 'yurchnote-select-stage'
let currentActiveStageId: string | null = null

export function requestSwitchBoardStage(stageId: string): void {
  setStoredActiveStageId(stageId)
  window.dispatchEvent(new CustomEvent<string>(SELECT_STAGE_EVENT, { detail: stageId }))
}

export function getStoredActiveStageId(): string | null {
  if (currentActiveStageId) return currentActiveStageId
  try {
    return localStorage.getItem(ACTIVE_STAGE_KEY)
  } catch {
    return null
  }
}

export function setStoredActiveStageId(id: string | null): void {
  currentActiveStageId = id
  try {
    if (id) localStorage.setItem(ACTIVE_STAGE_KEY, id)
    else localStorage.removeItem(ACTIVE_STAGE_KEY)
  } catch {
    // ignore storage errors
  }
}

export function resolveFallbackStageId(milestones: Milestone[]): string | null {
  const ms = [...milestones].sort(byPos)
  return ms.find((m) => m.status === 'active')?.id ?? ms[0]?.id ?? null
}

export function effectiveTaskStageId(task: Pick<Task, 'milestone_id'>, milestones: Milestone[]): string | null {
  if (task.milestone_id && milestones.some((m) => m.id === task.milestone_id)) {
    return task.milestone_id
  }
  return resolveFallbackStageId(milestones)
}

export function defaultMilestoneId(): string | null {
  const ms = useStore.getState().milestones
  const stored = getStoredActiveStageId()
  if (stored && ms.some((m) => m.id === stored)) return stored
  return resolveFallbackStageId(ms)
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
