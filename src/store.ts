import { create } from 'zustand'
import { api } from './data'
import { mediaKindFromSrc } from './lib/media'
import { uid } from './lib/positions'
import { TABLES, type ChangeEvent, type Comment, type Notification, type NotificationType, type Profile, type Snapshot, type TableName, type Tables, type Task } from './data/types'

type Toast = { id: number; text: string }

interface State extends Snapshot {
  me: Profile | null
  ready: boolean
  loading: boolean
  toasts: Toast[]
  completedTasks: Record<string, number>
  completedCols: Record<string, number>
  init(): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  toast(text: string): void
  add<K extends TableName>(table: K, row: Tables[K]): void
  patch<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>): void
  del(table: TableName, id: string): void
}

const empty = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Snapshot
let unsub: (() => void) | null = null
let tid = 0

function commentPreview(raw: string): string {
  const cleaned = raw
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, (_m, url: string) => {
      const k = mediaKindFromSrc(url)
      return k === 'video' ? '[Видео]' : k === 'audio' ? '[Аудио]' : '[Изображение]'
    })
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > 140 ? cleaned.slice(0, 140).trimEnd() + '…' : cleaned
}

export const useStore = create<State>((set, get) => {
  const apply = (e: ChangeEvent) =>
    set((s) => {
      const arr = s[e.table] as { id: string }[]
      let next: unknown[]
      if (e.type === 'DELETE') next = arr.filter((r) => r.id !== e.row.id)
      else if (arr.some((r) => r.id === e.row.id)) next = arr.map((r) => (r.id === e.row.id ? { ...r, ...e.row } : r))
      else next = [...arr, e.row]
      const patchState: Partial<State> = { [e.table]: next } as Partial<State>
      if (e.table === 'profiles' && s.me?.id === e.row.id && e.type !== 'DELETE') {
        patchState.me = { ...s.me, ...(e.row as Partial<Profile>) }
      }
      if (e.type === 'DELETE') {
        const id = e.row.id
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
        } else if (e.table === 'note_folders') {
          patchState.notes = s.notes.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n))
        }
      }
      return patchState
    })

  const resetSession = () => {
    unsub?.(); unsub = null
    set({ ...empty, me: null, ready: false, loading: false })
  }

  const start = async (me: Profile) => {
    set({ loading: true })
    const snap = await api.loadAll()
    set({ ...snap, me, ready: true, loading: false })
    unsub?.()
    unsub = api.subscribe(apply, resetSession)
  }

  const notify = (userId: string, taskId: string, type: NotificationType, body = '') => {
    const me = get().me
    if (!me || userId === me.id) return
    const row: Notification = {
      id: uid(),
      user_id: userId,
      actor_id: me.id,
      task_id: taskId,
      type,
      body,
      read: false,
      created_at: new Date().toISOString(),
    }
    api.insert('notifications', row).catch(() => {})
  }

  return {
    ...empty,
    me: null,
    ready: false,
    loading: true,
    toasts: [],
    completedTasks: {},
    completedCols: {},
    async init() {
      try {
        const me = await api.getSession()
        if (me) await start(me)
        else set({ loading: false })
      } catch {
        set({ loading: false })
      }
    },
    async signIn(email, password) {
      const me = await api.signIn(email, password)
      await start(me)
    },
    async signOut() {
      unsub?.(); unsub = null
      await api.signOut()
      set({ ...empty, me: null, ready: false })
    },
    toast(text) {
      const id = ++tid
      set((s) => ({ toasts: [...s.toasts, { id, text }] }))
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), 4000)
    },
    add(table, row) {
      apply({ table, type: 'INSERT', row: row as never })
      if (table === 'tasks') {
        const t = row as Task
        if (t.assignee_id) notify(t.assignee_id, t.id, 'assigned')
      } else if (table === 'comments') {
        const c = row as Comment
        const task = get().tasks.find((t) => t.id === c.task_id)
        if (task) {
          const recipients = new Set<string>()
          if (task.assignee_id) recipients.add(task.assignee_id)
          if (task.created_by) recipients.add(task.created_by)
          const preview = commentPreview(c.body)
          recipients.forEach((recipientId) => notify(recipientId, task.id, 'comment', preview))
        }
      }
      api.insert(table, row).catch((err) => {
        apply({ table, type: 'DELETE', row: row as never })
        get().toast('Не удалось сохранить: ' + err.message)
      })
    },
    patch(table, id, patch) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      if (!prev) return
      const prevAssignee = table === 'tasks' ? (prev as Task).assignee_id : null
      apply({ table, type: 'UPDATE', row: { id, ...patch } as never })
      if (table === 'tasks' && 'assignee_id' in patch) {
        const nextAssignee = (patch as Partial<Task>).assignee_id
        if (nextAssignee && nextAssignee !== prevAssignee) {
          notify(nextAssignee, id, 'assigned')
        }
      }
      if (table === 'tasks' && 'column_id' in patch) {
        const prevCol = get().columns.find((c) => c.id === (prev as Task).column_id)
        const nextCol = get().columns.find((c) => c.id === (patch as Partial<Task>).column_id)
        if (prevCol && !prevCol.is_done && nextCol?.is_done) {
          const ts = Date.now()
          const doneColId = nextCol.id
          set((s) => ({
            completedTasks: { ...s.completedTasks, [id]: ts },
            completedCols: { ...s.completedCols, [doneColId]: ts },
          }))
          setTimeout(() => {
            set((s) => {
              const nextTasks = { ...s.completedTasks }
              const nextCols = { ...s.completedCols }
              if (nextTasks[id] === ts) delete nextTasks[id]
              if (nextCols[doneColId] === ts) delete nextCols[doneColId]
              return { completedTasks: nextTasks, completedCols: nextCols }
            })
          }, 1150)
        }
      }
      api.update(table, id, patch).catch((err) => {
        apply({ table, type: 'UPDATE', row: prev as never })
        get().toast('Не удалось сохранить: ' + err.message)
      })
    },
    del(table, id) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      const prevSubs = table === 'tasks' ? get().subtasks.filter((x) => x.task_id === id) : []
      const prevComments = table === 'tasks' ? get().comments.filter((x) => x.task_id === id) : []
      const prevNotifs = table === 'tasks' ? get().notifications.filter((n) => n.task_id === id) : []
      const prevCheckpoints = table === 'milestones' ? get().checkpoints.filter((c) => c.milestone_id === id) : []
      const prevCpTaskIds = table === 'checkpoints' ? get().tasks.filter((t) => t.checkpoint_id === id).map((t) => t.id) : []
      const prevMilestoneTaskIds = table === 'milestones' ? get().tasks.filter((t) => t.milestone_id === id).map((t) => t.id) : []
      const prevFolderNoteIds = table === 'note_folders' ? get().notes.filter((n) => n.folder_id === id).map((n) => n.id) : []
      apply({ table, type: 'DELETE', row: { id } })
      if (table === 'tasks') {
        set((s) => ({
          subtasks: s.subtasks.filter((x) => x.task_id !== id),
          comments: s.comments.filter((x) => x.task_id !== id),
          notifications: s.notifications.filter((n) => n.task_id !== id),
          tasks: s.tasks.map((t) => (t.related_ids?.includes(id) ? { ...t, related_ids: t.related_ids.filter((x) => x !== id) } : t)),
        }))
      } else if (table === 'milestones') {
        set((s) => ({
          checkpoints: s.checkpoints.filter((c) => c.milestone_id !== id),
          tasks: s.tasks.map((t) => (t.milestone_id === id ? { ...t, milestone_id: null, checkpoint_id: null } : t)),
        }))
      } else if (table === 'checkpoints' && prevCpTaskIds.length) {
        set((s) => ({
          tasks: s.tasks.map((t) => (t.checkpoint_id === id ? { ...t, checkpoint_id: null } : t)),
        }))
      } else if (table === 'note_folders' && prevFolderNoteIds.length) {
        set((s) => ({
          notes: s.notes.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n)),
        }))
      }
      api.remove(table, id).catch((err) => {
        if (prev) apply({ table, type: 'INSERT', row: prev as never })
        if (prevSubs.length || prevComments.length || prevNotifs.length) {
          set((s) => ({
            subtasks: [...s.subtasks, ...prevSubs],
            comments: [...s.comments, ...prevComments],
            notifications: [...s.notifications, ...prevNotifs],
          }))
        }
        if (prevCheckpoints.length) {
          set((s) => ({ checkpoints: [...s.checkpoints, ...prevCheckpoints] }))
        }
        if (prevMilestoneTaskIds.length) {
          const ids = new Set(prevMilestoneTaskIds)
          set((s) => ({ tasks: s.tasks.map((t) => (ids.has(t.id) ? { ...t, milestone_id: id } : t)) }))
        }
        if (prevCpTaskIds.length) {
          const ids = new Set(prevCpTaskIds)
          set((s) => ({ tasks: s.tasks.map((t) => (ids.has(t.id) ? { ...t, checkpoint_id: id } : t)) }))
        }
        if (prevFolderNoteIds.length) {
          const ids = new Set(prevFolderNoteIds)
          set((s) => ({ notes: s.notes.map((n) => (ids.has(n.id) ? { ...n, folder_id: id } : n)) }))
        }
        get().toast('Не удалось удалить: ' + err.message)
      })
    },
  }
})

export const byPos = <T extends { position: number; id?: string }>(a: T, b: T) =>
  a.position - b.position || (a.id ?? '').localeCompare(b.id ?? '')
