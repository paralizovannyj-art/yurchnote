import { create } from 'zustand'
import { api } from './data'
import { TABLES, type ChangeEvent, type Profile, type Snapshot, type TableName, type Tables } from './data/types'

type Toast = { id: number; text: string }

interface State extends Snapshot {
  me: Profile | null
  ready: boolean
  loading: boolean
  toasts: Toast[]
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

  return {
    ...empty,
    me: null,
    ready: false,
    loading: true,
    toasts: [],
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
      api.insert(table, row).catch((err) => {
        apply({ table, type: 'DELETE', row: row as never })
        get().toast('Не удалось сохранить: ' + err.message)
      })
    },
    patch(table, id, patch) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      if (!prev) return
      apply({ table, type: 'UPDATE', row: { id, ...patch } as never })
      api.update(table, id, patch).catch((err) => {
        apply({ table, type: 'UPDATE', row: prev as never })
        get().toast('Не удалось сохранить: ' + err.message)
      })
    },
    del(table, id) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      const prevSubs = table === 'tasks' ? get().subtasks.filter((x) => x.task_id === id) : []
      const prevComments = table === 'tasks' ? get().comments.filter((x) => x.task_id === id) : []
      const prevCheckpoints = table === 'milestones' ? get().checkpoints.filter((c) => c.milestone_id === id) : []
      const prevCpTaskIds = table === 'checkpoints' ? get().tasks.filter((t) => t.checkpoint_id === id).map((t) => t.id) : []
      const prevMilestoneTaskIds = table === 'milestones' ? get().tasks.filter((t) => t.milestone_id === id).map((t) => t.id) : []
      apply({ table, type: 'DELETE', row: { id } })
      if (table === 'tasks') {
        set((s) => ({
          subtasks: s.subtasks.filter((x) => x.task_id !== id),
          comments: s.comments.filter((x) => x.task_id !== id),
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
      }
      api.remove(table, id).catch((err) => {
        if (prev) apply({ table, type: 'INSERT', row: prev as never })
        if (prevSubs.length || prevComments.length) {
          set((s) => ({ subtasks: [...s.subtasks, ...prevSubs], comments: [...s.comments, ...prevComments] }))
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
        get().toast('Не удалось удалить: ' + err.message)
      })
    },
  }
})

export const byPos = <T extends { position: number; id?: string }>(a: T, b: T) =>
  a.position - b.position || (a.id ?? '').localeCompare(b.id ?? '')
