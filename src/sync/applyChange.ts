import type { ChangeEvent, Profile, Task } from '../data/types'
import { findRow, isSoftTable, type State } from './state'

/** Одно изменение строки: что поменяется в хранилище вместе со связанными записями. */
export function applyChange(s: State, e: ChangeEvent): Partial<State> {
  const { table } = e
  const id = e.row.id
  let next = s[table] as { id: string }[]
  let trash = s.trash
  const upsert = (rows: { id: string }[], row: { id: string }) =>
    rows.some((r) => r.id === id) ? rows.map((r) => (r.id === id ? row : r)) : [...rows, row]
  const without = (rows: { id: string }[]) => (rows.some((r) => r.id === id) ? rows.filter((r) => r.id !== id) : rows)
  const row = e.type === 'DELETE' ? null : { ...findRow(s, table, id), ...e.row }
  if (isSoftTable(table)) {
    const old = trash[table] as { id: string }[]
    const bin = row?.deleted_at ? upsert(old, row) : without(old)
    if (bin !== old) trash = { ...trash, [table]: bin }
    next = row && !row.deleted_at ? upsert(next, row) : without(next)
  } else {
    next = row ? upsert(next, row) : without(next)
  }
  const patchState: Partial<State> = { [table]: next, trash } as Partial<State>
  if (e.table === 'profiles' && s.me?.id === e.row.id && e.type !== 'DELETE') {
    patchState.me = { ...s.me, ...(e.row as Partial<Profile>) }
  }
  if (e.type === 'DELETE') {
    if (e.table === 'tasks') {
      patchState.subtasks = s.subtasks.filter((x) => x.task_id !== id)
      patchState.comments = s.comments.filter((x) => x.task_id !== id)
      patchState.notifications = s.notifications.filter((n) => n.task_id !== id)
      patchState.tasks = (next as Task[]).map((t) =>
        t.related_ids?.includes(id) ? { ...t, related_ids: t.related_ids.filter((x) => x !== id) } : t,
      )
    } else if (e.table === 'milestones') {
      const removedCpIds = new Set(s.checkpoints.filter((c) => c.milestone_id === id).map((c) => c.id))
      patchState.checkpoints = s.checkpoints.filter((c) => c.milestone_id !== id)
      patchState.tasks = s.tasks.map((t) =>
        t.milestone_id === id || (t.checkpoint_id && removedCpIds.has(t.checkpoint_id))
          ? { ...t, milestone_id: t.milestone_id === id ? null : t.milestone_id, checkpoint_id: null }
          : t,
      )
    } else if (e.table === 'checkpoints') {
      patchState.tasks = s.tasks.map((t) => (t.checkpoint_id === id ? { ...t, checkpoint_id: null } : t))
    } else if (e.table === 'notes' || e.table === 'note_comments') {
      const kept = (patchState.note_comments ?? s.note_comments).filter((c) => c.note_id !== id && c.parent_id !== id)
      const gone = new Set(s.note_comments.map((c) => c.id))
      kept.forEach((c) => gone.delete(c.id))
      patchState.note_comments = kept
      patchState.notifications = s.notifications.filter((n) => !n.note_comment_id || !gone.has(n.note_comment_id))
    } else if (e.table === 'note_folders') {
      patchState.notes = s.notes.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n))
    }
  }
  return patchState
}
