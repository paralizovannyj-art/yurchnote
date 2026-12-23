import { create } from 'zustand'
import { api } from './data'
import { stripNoteSyntax } from './lib/textColors'
import { mediaKindFromSrc } from './lib/media'
import { mergeText } from './lib/merge'
import { uid } from './lib/positions'
import {
  TABLES,
  TEXT_FIELD,
  type ChangeEvent,
  type Comment,
  type Note,
  type NoteFolder,
  type Notification,
  type NotificationType,
  type Profile,
  type Snapshot,
  type Subtask,
  type TableName,
  type Tables,
  type Task,
  type TextTable,
} from './data/types'

export type Toast = {
  id: number
  text: string
  actionLabel?: string
  onAction?: () => void
}

export type ToastOptions = {
  actionLabel?: string
  onAction?: () => void
  duration?: number
}

export type TrashEntry =
  | {
      id: string
      kind: 'task'
      title: string
      deletedAt: string
      task: Task
      subtasks: Subtask[]
      comments: Comment[]
      linkedFromTaskIds: string[]
    }
  | {
      id: string
      kind: 'note'
      title: string
      icon: string
      deletedAt: string
      note: Note
    }
  | {
      id: string
      kind: 'folder'
      title: string
      icon: string
      deletedAt: string
      folder: NoteFolder
      reassignedNotes: { id: string; prevFolderId: string | null; prevFolderName: string }[]
      deletedNotes: Note[]
    }

const TRASH_KEY = 'yurchnote-trash-v1'
const trashKey = (userId: string) => `${TRASH_KEY}:${userId}`
const MAX_TRASH = 20

function loadTrash(userId: string): TrashEntry[] {
  try {
    // Раньше корзина была общей для всех: отдаём её первому вошедшему
    const legacy = localStorage.getItem(TRASH_KEY)
    if (legacy !== null) {
      if (localStorage.getItem(trashKey(userId)) === null) localStorage.setItem(trashKey(userId), legacy)
      localStorage.removeItem(TRASH_KEY)
    }
    const raw = localStorage.getItem(trashKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as TrashEntry[]).slice(0, MAX_TRASH) : []
  } catch {
    return []
  }
}

function saveTrash(userId: string | undefined, items: TrashEntry[]) {
  if (!userId) return
  try {
    localStorage.setItem(trashKey(userId), JSON.stringify(items.slice(0, MAX_TRASH)))
  } catch {
    // ignore storage quota errors
  }
}

interface State extends Snapshot {
  me: Profile | null
  ready: boolean
  loading: boolean
  loadError: string | null
  /** Тексты, которые не удалось записать: ключ «таблица:id» */
  unsaved: Record<string, true>
  toasts: Toast[]
  trash: TrashEntry[]
  completedTasks: Record<string, number>
  completedCols: Record<string, number>
  init(): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  toast(text: string, opts?: ToastOptions): void
  dismissToast(id: number): void
  add<K extends TableName>(table: K, row: Tables[K]): void
  patch<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>): void
  del(table: TableName, id: string): void
  deleteFolderMoveNotes(folderId: string, targetFolderId: string | null): void
  deleteFolderWithNotes(folderId: string): void
  deleteColumnMoveTasks(colId: string, targetColId: string): void
  deleteMilestoneMoveTasks(milestoneId: string, fallbackStageId: string): void
  restoreTrash(entryId: string): Promise<void>
  removeTrash(entryId: string): void
  clearTrash(): void
}

const empty = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Snapshot
let unsub: (() => void) | null = null
let tid = 0

function commentPreview(raw: string): string {
  const cleaned = stripNoteSyntax(raw)
    .replace(/!\[[^\]]*\]\(([^)]+)\)/g, (_m, url: string) => {
      const k = mediaKindFromSrc(url)
      return k === 'video' ? '[Видео]' : k === 'audio' ? '[Аудио]' : '[Изображение]'
    })
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > 140 ? cleaned.slice(0, 140).trimEnd() + '…' : cleaned
}

const isTextTable = (t: TableName): t is TextTable => t === 'notes' || t === 'tasks'
const RETRY_DELAY = 8000
const PENDING_TTL = 15000
const MAX_SAVE_ATTEMPTS = 8
const UNKNOWN_VERSION = '1970-01-01T00:00:00Z'
// Эти поля сервер возвращает в другом виде, сравнивать их бесполезно
const SERVER_FIELDS = new Set(['id', 'updated_at', 'created_at'])
// База, Realtime и браузер пишут одно и то же время по-разному
const normVersion = (v: string) => v.replace(' ', 'T').replace(/(\.\d*?)0+(?=\D|$)/, '$1').replace(/\.(?=\D|$)/, '').replace(/(Z|\+00(:?00)?)$/, '')

/** Что известно о тексте в базе: последняя виденная версия и события, которые ещё не учтены */
type TextSync = {
  text: string
  version: string
  /** Отправленный текст без ответа: если он нашёлся в базе, это наша же запись */
  sent: string | null
  busy: boolean
  /** Версия, до прихода которой все события заведомо устаревшие */
  waitFor: string | null
  skipped: boolean
  seen: string[]
  queue: { text?: string; version: string }[]
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

export const useStore = create<State>((set, get) => {
  let session = 0
  let inFlight = 0
  let changeSeq = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  // Отправленные значения, эхо которых ещё не пришло: более старые события не должны их перетереть
  const pending = new Map<string, Map<string, { value: unknown; at: number }>>()

  // Тексты заметок и описаний сохраняются отдельно: со сверкой версии и слиянием чужих правок
  const texts = new Map<string, TextSync>()
  type TextRow = { id: string; updated_at: string } & Record<string, unknown>

  const newSync = (text: string, version: string): TextSync =>
    ({ text, version, sent: null, busy: false, waitFor: null, skipped: false, seen: [], queue: [] })

  const rememberText = (table: TextTable, row: TextRow) => {
    texts.set(table + ':' + row.id, newSync(String(row[TEXT_FIELD[table]] ?? ''), row.updated_at))
  }

  const currentText = (table: TextTable, id: string): string | undefined => {
    const row = (get()[table] as { id: string }[]).find((r) => r.id === id) as Record<string, unknown> | undefined
    return row && String(row[TEXT_FIELD[table]] ?? '')
  }

  const splitKey = (key: string) => key.split(':') as [TextTable, string]

  /** Вливает текст из базы в наш. При конфликте оставляет наш и предлагает взять чужой. */
  const mergeRemote = (key: string, st: TextSync, mine: string, remote: string): string => {
    if (remote === st.sent) return mine
    const merged = mergeText(st.text, mine, remote)
    if (merged !== null) return merged
    const [table, id] = splitKey(key)
    get().toast('Этот текст одновременно изменил другой участник. Ваш вариант сохранён', {
      actionLabel: 'Взять чужой',
      duration: 12000,
      onAction: () => get().patch(table, id, { [TEXT_FIELD[table]]: remote } as never),
    })
    return mine
  }

  const takeRemote = (key: string, st: TextSync, text: string, version: string) => {
    const [table, id] = splitKey(key)
    const mine = currentText(table, id)
    if (mine !== undefined) {
      const next = mergeRemote(key, st, mine, text)
      if (next !== mine) apply({ table, type: 'UPDATE', row: { id, [TEXT_FIELD[table]]: next } })
    }
    st.text = text
    st.version = version
    st.sent = null
  }

  /** Версия получена ответом на запрос: события до неё устарели, их пропускаем. */
  const syncEvents = (key: string, st: TextSync) => {
    const v = normVersion(st.version)
    const at = st.queue.map((e) => normVersion(e.version)).lastIndexOf(v)
    st.waitFor = null
    st.skipped = false
    if (at >= 0) st.queue.splice(0, at + 1)
    else if (!st.seen.includes(v) && api.mode === 'supabase') {
      st.queue = []
      st.waitFor = v
      setTimeout(() => {
        if (texts.get(key) !== st || st.waitFor !== v) return
        st.waitFor = null
        // Нужное событие не пришло, а другие пропущены: сверяемся с базой
        if (st.skipped) void pullText(key)
      }, PENDING_TTL)
    }
  }

  const pullText = async (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy) return
    const [table, id] = splitKey(key)
    st.busy = true
    try {
      const fresh = await track(api.loadText(table, id))
      if (fresh && texts.get(key) === st) {
        takeRemote(key, st, fresh.text, fresh.version)
        syncEvents(key, st)
      }
    } catch { /* при восстановлении связи данные перечитаются целиком */ } finally {
      st.busy = false
    }
    drainText(key)
  }

  const drainText = (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy || st.waitFor) return
    for (const e of st.queue.splice(0)) {
      if (normVersion(e.version) !== normVersion(st.version)) takeRemote(key, st, e.text ?? st.text, e.version)
    }
    const [table, id] = splitKey(key)
    const mine = currentText(table, id)
    if (mine !== undefined && mine !== st.text && !get().unsaved[key]) void saveText(key)
  }

  const onTextEvent = (key: string, text: unknown, version: string) => {
    const st = texts.get(key)
    if (!st) return
    const v = normVersion(version)
    st.seen = [...st.seen.slice(-29), v]
    if (st.waitFor) {
      if (st.waitFor === v) st.waitFor = null
      else st.skipped = true
      return
    }
    // Длинный неизменённый текст база в событие не включает
    st.queue.push({ text: typeof text === 'string' ? text : undefined, version })
    drainText(key)
  }

  /** Записывает текст из хранилища в базу. Если его успели изменить, объединяет правки и пробует снова. */
  const saveText = async (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy) return
    const [table, id] = splitKey(key)
    st.busy = true
    try {
      for (let attempt = 0; ; attempt++) {
        const mine = currentText(table, id)
        if (mine === undefined || mine === st.text) break
        if (attempt >= MAX_SAVE_ATTEMPTS) throw new Error('текст слишком часто меняется')
        st.sent = mine
        const patch = { [TEXT_FIELD[table]]: mine, ...(table === 'notes' ? { updated_by: get().me?.id ?? null } : {}) }
        const version = await track(api.saveText(table, id, patch as never, st.version))
        if (texts.get(key) !== st) return
        if (version) {
          st.text = mine
          st.version = version
          st.sent = null
        } else {
          const fresh = await track(api.loadText(table, id))
          if (texts.get(key) !== st) return
          if (!fresh) throw new Error('запись не найдена в базе')
          takeRemote(key, st, fresh.text, fresh.version)
        }
        syncEvents(key, st)
      }
      setUnsaved(key, false)
    } catch (err) {
      if (texts.get(key) !== st) return
      if (!get().unsaved[key]) get().toast('Не удалось сохранить текст, пробуем ещё раз: ' + (err as Error).message)
      setUnsaved(key, true)
      scheduleRetry()
    } finally {
      st.busy = false
    }
    drainText(key)
  }

  const track = <T,>(p: Promise<T>): Promise<T> => {
    inFlight++
    changeSeq++
    return p.finally(() => { inFlight--; changeSeq++ })
  }

  const db = {
    insert: <K extends TableName>(table: K, row: Tables[K]) => {
      if (isTextTable(table)) rememberText(table, row as unknown as TextRow)
      return track(api.insert(table, row))
    },
    remove: (table: TableName, id: string) => track(api.remove(table, id)),
    update: <K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>) => {
      if (api.mode !== 'supabase') return track(api.update(table, id, patch))
      const key = table + ':' + id
      const fields = pending.get(key) ?? new Map<string, { value: unknown; at: number }>()
      const at = Date.now()
      const sent = Object.entries(patch).filter(([f]) => !SERVER_FIELDS.has(f)).map(([f, value]) => [f, { value, at }] as const)
      sent.forEach(([f, entry]) => fields.set(f, entry))
      pending.set(key, fields)
      const forget = () => {
        sent.forEach(([f, entry]) => { if (fields.get(f) === entry) fields.delete(f) })
        if (fields.size === 0 && pending.get(key) === fields) pending.delete(key)
      }
      setTimeout(forget, PENDING_TTL)
      return track(api.update(table, id, patch)).catch((err) => { forget(); throw err })
    },
  }

  /** Повторяет вставку без ошибки, если строка уже есть в базе. */
  const insertOnce = async <K extends TableName>(table: K, row: Tables[K]) => {
    try {
      await db.insert(table, row)
    } catch (err) {
      if (!/duplicate key/i.test((err as Error).message)) throw err
    }
    if (!(get()[table] as { id: string }[]).some((r) => r.id === row.id)) {
      apply({ table, type: 'INSERT', row: row as never })
    }
  }

  const setUnsaved = (key: string, on: boolean) => {
    if (!!get().unsaved[key] === on) return
    set((s) => {
      const next = { ...s.unsaved }
      if (on) next[key] = true
      else delete next[key]
      return { unsaved: next }
    })
  }

  const scheduleRetry = () => {
    clearTimeout(retryTimer)
    retryTimer = setTimeout(() => { void retryUnsaved() }, RETRY_DELAY)
  }

  const retryUnsaved = async () => {
    clearTimeout(retryTimer)
    for (const key of Object.keys(get().unsaved)) {
      const [table, id] = splitKey(key)
      if (currentText(table, id) === undefined) setUnsaved(key, false)
      else await saveText(key)
    }
    if (Object.keys(get().unsaved).length > 0) scheduleRetry()
  }

  /** Перечитывает базу после подключения: события за время обрыва связи не приходят. */
  const resync = async (forSession: number, attempt = 0): Promise<void> => {
    const again = () => { if (attempt < 60) setTimeout(() => { void resync(forSession, attempt + 1) }, 1000) }
    if (forSession !== session) return
    if (inFlight > 0) { again(); return }
    const seq = changeSeq
    let snap: Snapshot
    try {
      snap = await api.loadAll()
    } catch {
      again()
      return
    }
    if (forSession !== session) return
    // Пока грузили, что-то изменилось: снимок мог устареть
    if (seq !== changeSeq) { again(); return }
    const mergeRows = <T extends TextRow>(table: TextTable, rows: T[]): T[] =>
      rows.map((r) => {
        const key = table + ':' + r.id
        const st = texts.get(key)
        const mine = currentText(table, r.id)
        const remote = String(r[TEXT_FIELD[table]] ?? '')
        const next = st && mine !== undefined ? mergeRemote(key, st, mine, remote) : remote
        rememberText(table, r)
        if (next === remote) return r
        setUnsaved(key, true)
        return { ...r, [TEXT_FIELD[table]]: next }
      })
    const notes = mergeRows('notes', snap.notes as unknown as TextRow[]) as unknown as Note[]
    const tasks = mergeRows('tasks', snap.tasks as unknown as TextRow[]) as unknown as Task[]
    set((s) => ({ ...snap, notes, tasks, me: snap.profiles.find((p) => p.id === s.me?.id) ?? s.me }))
    void retryUnsaved()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => { void retryUnsaved() })
    window.addEventListener('beforeunload', (e) => {
      if (Object.keys(get().unsaved).length > 0) e.preventDefault()
    })
  }

  /** Событие из базы: отбрасывает поля, поверх которых уже отправлено более новое значение. */
  const applyRemote = (e: ChangeEvent) => {
    changeSeq++
    const key = e.table + ':' + e.row.id
    if (e.type === 'DELETE') { texts.delete(key); apply(e); return }
    const row = { ...e.row }
    const fields = pending.get(key)
    fields?.forEach((entry, f) => {
      if (!(f in row)) return
      // Эхо вставки всегда старше последующих правок
      if (e.type === 'UPDATE' && same(row[f], entry.value)) fields.delete(f)
      else delete row[f]
    })
    if (fields?.size === 0) pending.delete(key)
    if (!isTextTable(e.table)) { apply({ ...e, row }); return }
    if (currentText(e.table, e.row.id) === undefined) {
      if (typeof row[TEXT_FIELD[e.table]] === 'string') rememberText(e.table, row as TextRow)
      apply({ ...e, row })
      return
    }
    delete row[TEXT_FIELD[e.table]]
    apply({ ...e, row })
    onTextEvent(key, e.row[TEXT_FIELD[e.table]], String(e.row.updated_at))
  }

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
    session++
    pending.clear()
    texts.clear()
    clearTimeout(retryTimer)
    set({ ...empty, me: null, ready: false, loading: false, loadError: null, trash: [], unsaved: {}, toasts: [] })
  }

  const start = async (me: Profile) => {
    set({ loading: true, loadError: null })
    try {
      const snap = await api.loadAll()
      texts.clear()
      snap.notes.forEach((n) => rememberText('notes', n as unknown as TextRow))
      snap.tasks.forEach((t) => rememberText('tasks', t as unknown as TextRow))
      set({ ...snap, me, trash: loadTrash(me.id), ready: true, loading: false })
      unsub?.()
      const current = ++session
      unsub = api.subscribe(applyRemote, resetSession, () => { void resync(current) })
    } catch (err) {
      set({ loading: false, loadError: (err as Error).message || 'Неизвестная ошибка' })
    }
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
    db.insert('notifications', row).catch(() => {})
  }

  const pushTrash = (entry: TrashEntry) => {
    set((s) => {
      const next = [entry, ...s.trash.filter((x) => x.id !== entry.id)].slice(0, MAX_TRASH)
      saveTrash(s.me?.id, next)
      return { trash: next }
    })
  }

  const dropTrash = (entryId: string) => {
    set((s) => {
      const next = s.trash.filter((x) => x.id !== entryId)
      saveTrash(s.me?.id, next)
      return { trash: next }
    })
  }

  return {
    ...empty,
    me: null,
    ready: false,
    loading: true,
    toasts: [],
    loadError: null,
    unsaved: {},
    trash: [],
    completedTasks: {},
    completedCols: {},
    async init() {
      set({ loading: true, loadError: null })
      try {
        const me = await api.getSession()
        if (me) await start(me)
        else set({ loading: false })
      } catch (err) {
        set({ loading: false, loadError: (err as Error).message || 'Неизвестная ошибка' })
      }
    },
    async signIn(email, password) {
      const me = await api.signIn(email, password)
      await start(me)
    },
    async signOut() {
      unsub?.(); unsub = null
      await api.signOut()
      resetSession()
    },
    toast(text, opts) {
      const id = ++tid
      const duration = opts?.duration ?? (opts?.onAction ? 7500 : 4000)
      set((s) => ({ toasts: [...s.toasts, { id, text, actionLabel: opts?.actionLabel, onAction: opts?.onAction }] }))
      setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), duration)
    },
    dismissToast(id) {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
    },
    add(table, row) {
      apply({ table, type: 'INSERT', row: row as never })
      db.insert(table, row)
        .then(() => {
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
        })
        .catch((err) => {
          apply({ table, type: 'DELETE', row: row as never })
          get().toast('Не удалось сохранить: ' + err.message)
        })
    },
    patch(table, id, patch) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      if (!prev) return
      const fullPatch =
        table === 'tasks' && !('updated_at' in patch)
          ? ({ ...patch, updated_at: new Date().toISOString() } as typeof patch)
          : patch
      const prevAssignee = table === 'tasks' ? (prev as Task).assignee_id : null
      const nextAssignee = table === 'tasks' && 'assignee_id' in fullPatch ? (fullPatch as Partial<Task>).assignee_id : null
      const shouldNotifyAssignee = Boolean(nextAssignee && nextAssignee !== prevAssignee)
      apply({ table, type: 'UPDATE', row: { id, ...fullPatch } as never })
      if (table === 'tasks' && 'column_id' in fullPatch) {
        const prevCol = get().columns.find((c) => c.id === (prev as Task).column_id)
        const nextCol = get().columns.find((c) => c.id === (fullPatch as Partial<Task>).column_id)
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
      let rest: Partial<Tables[typeof table]> = fullPatch
      if (isTextTable(table) && TEXT_FIELD[table] in fullPatch) {
        const old = prev as unknown as Record<string, unknown>
        const field = TEXT_FIELD[table]
        const { [field]: text, ...others } = fullPatch as Record<string, unknown>
        rest = others as typeof rest
        if (text !== old[field]) {
          const key = table + ':' + id
          if (!texts.has(key)) texts.set(key, newSync(String(old[field] ?? ''), UNKNOWN_VERSION))
          void saveText(key)
          // Автор и время записываются вместе с текстом
          const changed = Object.entries(others).filter(([f, v]) => f !== 'updated_at' && f !== 'updated_by' && !same(v, old[f]))
          if (changed.length === 0) return
          rest = Object.fromEntries(changed) as typeof rest
        }
      }
      db.update(table, id, rest)
        .then(() => {
          if (shouldNotifyAssignee && nextAssignee) {
            notify(nextAssignee, id, 'assigned')
          }
        })
        .catch((err) => {
          const cur = (get()[table] as { id: string }[]).find((r) => r.id === id) as Record<string, unknown> | undefined
          if (!cur) return
          // Откатываем только то, что не записалось и с тех пор не менялось
          const revert: Record<string, unknown> = {}
          for (const [f, value] of Object.entries(rest)) {
            if (same(cur[f], value)) revert[f] = (prev as Record<string, unknown>)[f]
          }
          apply({ table, type: 'UPDATE', row: { id, ...revert } })
          get().toast('Не удалось сохранить: ' + err.message)
        })
    },
    del(table, id) {
      const prev = (get()[table] as { id: string }[]).find((r) => r.id === id)
      const prevSubs = table === 'tasks' ? get().subtasks.filter((x) => x.task_id === id) : []
      const prevComments = table === 'tasks' ? get().comments.filter((x) => x.task_id === id) : []
      const prevNotifs = table === 'tasks' ? get().notifications.filter((n) => n.task_id === id) : []
      const prevLinkedFromIds = table === 'tasks' ? get().tasks.filter((t) => t.id !== id && t.related_ids?.includes(id)).map((t) => t.id) : []
      const prevCheckpoints = table === 'milestones' ? get().checkpoints.filter((c) => c.milestone_id === id) : []
      const prevCpTaskIds = table === 'checkpoints' ? get().tasks.filter((t) => t.checkpoint_id === id).map((t) => t.id) : []
      const prevMilestoneTaskIds = table === 'milestones' ? get().tasks.filter((t) => t.milestone_id === id).map((t) => t.id) : []
      const prevFolderNotes = table === 'note_folders' ? get().notes.filter((n) => n.folder_id === id) : []
      const prevFolderNoteIds = prevFolderNotes.map((n) => n.id)

      let trashEntry: TrashEntry | null = null
      const nowIso = new Date().toISOString()
      if (prev && table === 'tasks') {
        const t = prev as Task
        trashEntry = {
          id: uid(),
          kind: 'task',
          title: t.title || 'Без названия',
          deletedAt: nowIso,
          task: t,
          subtasks: prevSubs,
          comments: prevComments,
          linkedFromTaskIds: prevLinkedFromIds,
        }
      } else if (prev && table === 'notes') {
        const n = prev as Note
        trashEntry = {
          id: uid(),
          kind: 'note',
          title: n.title || 'Без названия',
          icon: n.icon || '📄',
          deletedAt: nowIso,
          note: n,
        }
      } else if (prev && table === 'note_folders') {
        const f = prev as NoteFolder
        trashEntry = {
          id: uid(),
          kind: 'folder',
          title: f.name,
          icon: f.icon || '📁',
          deletedAt: nowIso,
          folder: f,
          reassignedNotes: prevFolderNotes.map((n) => ({ id: n.id, prevFolderId: n.folder_id, prevFolderName: n.folder })),
          deletedNotes: [],
        }
      }

      if (trashEntry) {
        pushTrash(trashEntry)
        const entryId = trashEntry.id
        const label =
          trashEntry.kind === 'task'
            ? `Задача «${trashEntry.title}» удалена`
            : trashEntry.kind === 'note'
              ? `Заметка «${trashEntry.title}» удалена`
              : `Папка «${trashEntry.title}» удалена`
        get().toast(label, {
          actionLabel: 'Вернуть',
          onAction: () => { void get().restoreTrash(entryId) },
        })
      }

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
      db.remove(table, id).catch((err) => {
        if (trashEntry) dropTrash(trashEntry.id)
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
    deleteFolderMoveNotes(folderId, targetFolderId) {
      const s = get()
      const folder = s.note_folders.find((f) => f.id === folderId)
      if (!folder) return
      const destFolder = targetFolderId ? s.note_folders.find((f) => f.id === targetFolderId) : undefined
      const destId = destFolder?.id ?? null
      const destName = destFolder?.name ?? ''
      const folderNotes = s.notes.filter((n) => n.folder_id === folderId)
      const noteIdSet = new Set(folderNotes.map((n) => n.id))

      const entry: TrashEntry = {
        id: uid(),
        kind: 'folder',
        title: folder.name,
        icon: folder.icon || '📁',
        deletedAt: new Date().toISOString(),
        folder,
        reassignedNotes: folderNotes.map((n) => ({ id: n.id, prevFolderId: n.folder_id, prevFolderName: n.folder })),
        deletedNotes: [],
      }
      pushTrash(entry)

      set((st) => ({
        notes: st.notes.map((n) => (noteIdSet.has(n.id) ? { ...n, folder_id: destId, folder: destName } : n)),
        note_folders: st.note_folders.filter((f) => f.id !== folderId),
      }))
      get().toast(
        destFolder ? `Заметки перенесены в «${destName}», папка удалена` : `Папка «${folder.name}» удалена`,
        {
          actionLabel: 'Вернуть',
          onAction: () => { void get().restoreTrash(entry.id) },
        },
      )
      Promise.all(folderNotes.map((n) => db.update('notes', n.id, { folder_id: destId, folder: destName })))
        .then(() => db.remove('note_folders', folderId))
        .catch((err) => {
          dropTrash(entry.id)
          set((st) => ({
            note_folders: st.note_folders.some((f) => f.id === folder.id) ? st.note_folders : [...st.note_folders, folder],
            notes: st.notes.map((n) => (noteIdSet.has(n.id) ? { ...n, folder_id: folder.id, folder: folder.name } : n)),
          }))
          get().toast('Не удалось удалить папку: ' + err.message)
        })
    },
    deleteFolderWithNotes(folderId) {
      const s = get()
      const folder = s.note_folders.find((f) => f.id === folderId)
      if (!folder) return
      const folderNotes = s.notes.filter((n) => n.folder_id === folderId)

      const entry: TrashEntry = {
        id: uid(),
        kind: 'folder',
        title: folder.name,
        icon: folder.icon || '📁',
        deletedAt: new Date().toISOString(),
        folder,
        reassignedNotes: [],
        deletedNotes: folderNotes,
      }
      pushTrash(entry)

      const noteIdSet = new Set(folderNotes.map((n) => n.id))
      set((st) => ({
        notes: st.notes.filter((n) => !noteIdSet.has(n.id)),
        note_folders: st.note_folders.filter((f) => f.id !== folderId),
      }))

      get().toast(
        folderNotes.length > 0
          ? `Папка «${folder.name}» и заметки (${folderNotes.length}) удалены`
          : `Папка «${folder.name}» удалена`,
        {
          actionLabel: 'Вернуть',
          onAction: () => { void get().restoreTrash(entry.id) },
        },
      )

      Promise.all(folderNotes.map((n) => db.remove('notes', n.id)))
        .then(() => db.remove('note_folders', folderId))
        .catch((err) => {
          dropTrash(entry.id)
          set((st) => ({
            note_folders: st.note_folders.some((f) => f.id === folder.id) ? st.note_folders : [...st.note_folders, folder],
            notes: [
              ...st.notes,
              ...folderNotes.filter((n) => !st.notes.some((x) => x.id === n.id)),
            ],
          }))
          get().toast('Не удалось удалить папку: ' + err.message)
        })
    },
    deleteColumnMoveTasks(colId, targetColId) {
      const s = get()
      const col = s.columns.find((c) => c.id === colId)
      const destCol = s.columns.find((c) => c.id === targetColId)
      if (!col || !destCol || colId === targetColId) return
      const affected = s.tasks.filter((t) => t.column_id === colId)
      const affectedIds = new Set(affected.map((t) => t.id))
      const nowIso = new Date().toISOString()

      set((st) => ({
        tasks: st.tasks.map((t) => (affectedIds.has(t.id) ? { ...t, column_id: targetColId, updated_at: nowIso } : t)),
        columns: st.columns.filter((c) => c.id !== colId),
      }))
      get().toast(`Задачи перенесены в «${destCol.title}», колонка удалена`)

      Promise.all(affected.map((t) => db.update('tasks', t.id, { column_id: targetColId, updated_at: nowIso })))
        .then(() => db.remove('columns', colId))
        .catch((err) => {
          set((st) => ({
            columns: st.columns.some((c) => c.id === col.id) ? st.columns : [...st.columns, col],
            tasks: st.tasks.map((t) => (affectedIds.has(t.id) ? { ...t, column_id: colId } : t)),
          }))
          get().toast('Не удалось удалить колонку: ' + err.message)
        })
    },
    deleteMilestoneMoveTasks(milestoneId, fallbackStageId) {
      const s = get()
      const stage = s.milestones.find((m) => m.id === milestoneId)
      const fallback = s.milestones.find((m) => m.id === fallbackStageId)
      if (!stage || !fallback || milestoneId === fallbackStageId) return
      const affected = s.tasks.filter((t) => t.milestone_id === milestoneId)
      const prevTaskById = new Map(affected.map((t) => [t.id, t]))
      const removedCps = s.checkpoints.filter((c) => c.milestone_id === milestoneId)
      const nowIso = new Date().toISOString()

      set((st) => ({
        tasks: st.tasks.map((t) =>
          prevTaskById.has(t.id) ? { ...t, milestone_id: fallbackStageId, checkpoint_id: null, updated_at: nowIso } : t,
        ),
        checkpoints: st.checkpoints.filter((c) => c.milestone_id !== milestoneId),
        milestones: st.milestones.filter((m) => m.id !== milestoneId),
      }))

      Promise.all(
        affected.map((t) =>
          db.update('tasks', t.id, { milestone_id: fallbackStageId, checkpoint_id: null, updated_at: nowIso }),
        ),
      )
        .then(() => db.remove('milestones', milestoneId))
        .catch((err) => {
          set((st) => ({
            milestones: st.milestones.some((m) => m.id === stage.id) ? st.milestones : [...st.milestones, stage],
            checkpoints: [
              ...st.checkpoints,
              ...removedCps.filter((c) => !st.checkpoints.some((x) => x.id === c.id)),
            ],
            tasks: st.tasks.map((t) => {
              const prevT = prevTaskById.get(t.id)
              return prevT ? { ...t, milestone_id: prevT.milestone_id, checkpoint_id: prevT.checkpoint_id } : t
            }),
          }))
          get().toast('Не удалось удалить этап: ' + err.message)
        })
    },
    async restoreTrash(entryId) {
      const entry = get().trash.find((x) => x.id === entryId)
      if (!entry) return
      dropTrash(entryId)

      try {
        if (entry.kind === 'task') {
          const s = get()
          const sortedCols = [...s.columns].sort(byPos)
          const colId = s.columns.some((c) => c.id === entry.task.column_id)
            ? entry.task.column_id
            : sortedCols[0]?.id
          if (!colId) throw new Error('Нет доступных колонок для восстановления задачи')
          const sortedStages = [...s.milestones].sort(byPos)
          const milestoneId =
            entry.task.milestone_id && s.milestones.some((m) => m.id === entry.task.milestone_id)
              ? entry.task.milestone_id
              : (sortedStages.find((m) => m.status === 'active')?.id ?? sortedStages[0]?.id ?? null)
          const checkpointId =
            entry.task.checkpoint_id && s.checkpoints.some((c) => c.id === entry.task.checkpoint_id && c.milestone_id === milestoneId)
              ? entry.task.checkpoint_id
              : null
          const profileIds = new Set(s.profiles.map((p) => p.id))
          const existingTaskIds = new Set(s.tasks.map((t) => t.id))

          const safeTask: Task = {
            ...entry.task,
            column_id: colId,
            milestone_id: milestoneId,
            checkpoint_id: checkpointId,
            assignee_id: entry.task.assignee_id && profileIds.has(entry.task.assignee_id) ? entry.task.assignee_id : null,
            created_by: entry.task.created_by && profileIds.has(entry.task.created_by) ? entry.task.created_by : (s.me?.id ?? null),
            related_ids: (entry.task.related_ids ?? []).filter((rid) => existingTaskIds.has(rid)),
          }

          await insertOnce('tasks', safeTask)

          if (entry.subtasks.length > 0) {
            await Promise.all(entry.subtasks.map((sub) => insertOnce('subtasks', sub)))
          }
          if (entry.comments.length > 0) {
            const safeComments = entry.comments.map((c) => ({
              ...c,
              author_id: c.author_id && profileIds.has(c.author_id) ? c.author_id : null,
            }))
            await Promise.all(safeComments.map((c) => insertOnce('comments', c)))
          }
          for (const otherId of entry.linkedFromTaskIds) {
            const other = get().tasks.find((t) => t.id === otherId)
            if (other && !other.related_ids.includes(safeTask.id)) {
              get().patch('tasks', other.id, { related_ids: [...other.related_ids, safeTask.id] })
            }
          }
          get().toast(`Задача «${safeTask.title}» восстановлена`)
          return
        }

        if (entry.kind === 'note') {
          const s = get()
          const folder = entry.note.folder_id ? s.note_folders.find((f) => f.id === entry.note.folder_id) : undefined
          const profileIds = new Set(s.profiles.map((p) => p.id))
          const safeNote: Note = {
            ...entry.note,
            folder_id: folder ? folder.id : null,
            folder: folder ? folder.name : '',
            updated_by: entry.note.updated_by && profileIds.has(entry.note.updated_by) ? entry.note.updated_by : (s.me?.id ?? null),
          }
          await insertOnce('notes', safeNote)
          get().toast(`Заметка «${safeNote.title}» восстановлена`)
          return
        }

        if (entry.kind === 'folder') {
          const s = get()
          const profileIds = new Set(s.profiles.map((p) => p.id))
          if (!s.note_folders.some((f) => f.id === entry.folder.id)) {
            await insertOnce('note_folders', entry.folder)
          }
          if (entry.deletedNotes.length > 0) {
            const safeNotes = entry.deletedNotes.map((n) => ({
              ...n,
              folder_id: entry.folder.id,
              folder: entry.folder.name,
              updated_by: n.updated_by && profileIds.has(n.updated_by) ? n.updated_by : (s.me?.id ?? null),
            }))
            await Promise.all(safeNotes.map((n) => insertOnce('notes', n)))
          }
          if (entry.reassignedNotes.length > 0) {
            const liveNotes = get().notes
            entry.reassignedNotes.forEach((rn) => {
              if (liveNotes.some((n) => n.id === rn.id)) {
                get().patch('notes', rn.id, { folder_id: entry.folder.id, folder: entry.folder.name })
              }
            })
          }
          get().toast(`Папка «${entry.folder.name}» восстановлена`)
        }
      } catch (err) {
        pushTrash(entry)
        get().toast('Не удалось восстановить: ' + (err as Error).message)
      }
    },
    removeTrash(entryId) {
      dropTrash(entryId)
    },
    clearTrash() {
      set({ trash: [] })
      saveTrash(get().me?.id, [])
    },
  }
})

export const byPos = <T extends { position: number; id?: string }>(a: T, b: T) =>
  a.position - b.position || (a.id ?? '').localeCompare(b.id ?? '')
