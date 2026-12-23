import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { api } from './data'
import { stripNoteSyntax } from './lib/textColors'
import { mediaKindFromSrc } from './lib/media'
import { mergeText } from './lib/merge'
import { moveLegacyTrash } from './lib/legacyTrash'
import { findMentions } from './lib/mentions'
import { abandonedOutboxes, closeOutbox, openOutbox, saveOutbox, type Outbox } from './lib/outbox'
import { uid } from './lib/positions'
import {
  SaveError,
  SOFT_TABLES,
  TABLES,
  TEXT_FIELD,
  type ChangeEvent,
  type Comment,
  type Note,
  type NoteFolder,
  type Notification,
  type NotificationType,
  type Operations,
  type Profile,
  type Snapshot,
  type SoftTable,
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

export type Trash = { [K in SoftTable]: Tables[K][] }

interface State extends Snapshot {
  me: Profile | null
  ready: boolean
  loading: boolean
  loadError: string | null
  /** Тексты, которые не удалось записать: ключ «таблица:id» */
  unsaved: Record<string, true>
  /** Новые записи и правки, которые ещё не дошли до базы: ключ «таблица:id» */
  unsent: Record<string, true>
  toasts: Toast[]
  /** Общая корзина: удалённые записи, которых нет в основных списках */
  trash: Trash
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
  restoreTrash(table: SoftTable, id: string): void
  /** Стирает запись из корзины навсегда */
  removeTrash(table: SoftTable, id: string): void
  clearTrash(): void
}

const empty = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Snapshot
const emptyTrash: Trash = { tasks: [], notes: [], note_folders: [] }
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

const isSoftTable = (t: TableName): t is SoftTable => (SOFT_TABLES as readonly string[]).includes(t)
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
/** Новая запись в очереди на отправку */
type QueuedInsert = {
  table: TableName
  id: string
  /** Уже отправляли: запись могла дойти до базы, даже если ответа не было */
  attempted: boolean
  /** Строка точно есть в базе: осталось досохранить правки, сделанные за время отправки */
  stored: Record<string, unknown> | null
}
type Row = { id: string } & Record<string, unknown>
/** Строка с этим id, даже если она лежит в корзине */
const findRow = (s: State, table: TableName, id: string): Row | undefined =>
  (s[table] as unknown as Row[]).find((r) => r.id === id) ??
  (isSoftTable(table) ? (s.trash[table] as unknown as Row[]).find((r) => r.id === id) : undefined)

/** Раскладывает снимок базы: удалённые записи уходят в корзину */
function splitTrash(snap: Snapshot): Snapshot & { trash: Trash } {
  const out = { ...snap, trash: { ...emptyTrash } }
  for (const t of SOFT_TABLES) {
    const rows = snap[t] as unknown as Row[]
    out[t] = rows.filter((r) => !r.deleted_at) as never
    out.trash[t] = rows.filter((r) => r.deleted_at) as never
  }
  return out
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
    const row = findRow(get(), table, id)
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

  // Новые записи уходят по одной и по порядку: комментарий не должен обогнать свою задачу
  let inserts: QueuedInsert[] = []
  let flushing = false

  const localRow = (table: TableName, id: string) => findRow(get(), table, id)
  const isQueued = (table: TableName, id: string) => inserts.some((q) => q.table === table && q.id === id)

  const sendInsert = async (q: QueuedInsert, forSession: number): Promise<void> => {
    const { table, id } = q
    const field = isTextTable(table) ? TEXT_FIELD[table] : null
    if (!q.stored) {
      const row = localRow(table, id)
      if (!row) {
        // Удалили раньше, чем пришло подтверждение
        if (q.attempted) await track(api.remove(table, id))
        return
      }
      q.attempted = true
      try {
        await track(api.insert(table, row as never))
        if (forSession !== session) return
        if (isTextTable(table)) rememberText(table, row as TextRow)
        q.stored = row
      } catch (err) {
        if (!(err instanceof SaveError) || err.reason !== 'duplicate') throw err
        if (forSession !== session) return
        // Прошлая попытка дошла, но ответ потерялся: какая именно версия записалась, неизвестно
        if (isTextTable(table)) {
          const fresh = await track(api.loadText(table, id))
          if (forSession !== session) return
          if (fresh) texts.set(table + ':' + id, newSync(fresh.text, fresh.version))
        }
        q.stored = {}
      }
    }
    for (;;) {
      const row = localRow(table, id)
      if (!row) {
        await track(api.remove(table, id))
        return
      }
      const stored = q.stored
      const changed = Object.entries(row).filter(([f, v]) => !SERVER_FIELDS.has(f) && f !== field && !same(v, stored[f]))
      if (changed.length === 0) return
      await db.update(table, id, Object.fromEntries(changed) as never)
      if (forSession !== session) return
      q.stored = row
    }
  }

  // Правки, которые не ушли из-за связи: при повторе отправляется последнее значение поля
  const dirty = new Map<string, { table: TableName; id: string; fields: Set<string> }>()
  let stalled = false

  const publishUnsent = () => {
    const keys = [...(stalled ? inserts.map((q) => q.table + ':' + q.id) : []), ...dirty.keys()]
    const cur = get().unsent
    if (keys.length === Object.keys(cur).length && keys.every((k) => cur[k])) return
    set({ unsent: Object.fromEntries(keys.map((k) => [k, true as const])) })
  }
  const setStalled = (on: boolean) => { stalled = on; publishUnsent() }

  const markDirty = (table: TableName, id: string, fields: string[], err: Error) => {
    if (Object.keys(get().unsent).length === 0) get().toast('Не удалось отправить, пробуем ещё раз: ' + err.message)
    const entry = dirty.get(table + ':' + id) ?? { table, id, fields: new Set<string>() }
    fields.forEach((f) => entry.fields.add(f))
    dirty.set(table + ':' + id, entry)
    publishUnsent()
    scheduleRetry()
  }

  const flushDirty = async () => {
    const forSession = session
    for (const [key, entry] of [...dirty]) {
      const row = localRow(entry.table, entry.id)
      const patch = row && Object.fromEntries([...entry.fields].map((f) => [f, row[f]]))
      try {
        if (patch) await db.update(entry.table, entry.id, patch as never)
        if (forSession !== session) return
      } catch (err) {
        if (forSession !== session || isOffline(err)) return
        dirty.delete(key)
        publishUnsent()
        get().toast('Не удалось сохранить: ' + (err as Error).message)
        void resync(session)
        continue
      }
      // Пока отправляли, поле могли поменять ещё раз
      const now = localRow(entry.table, entry.id)
      for (const f of [...entry.fields]) if (!now || !patch || same(now[f], patch[f])) entry.fields.delete(f)
      if (entry.table === 'tasks' && typeof patch?.assignee_id === 'string') notify(patch.assignee_id, entry.id, 'assigned')
      if (entry.fields.size === 0) dirty.delete(key)
      publishUnsent()
    }
  }

  /** Ошибка пройдёт сама. В демо-режиме повторять незачем: там переполняется память браузера. */
  const isOffline = (err: unknown) =>
    err instanceof SaveError ? err.reason === 'offline' : api.mode === 'supabase'

  const flushInserts = async () => {
    if (flushing) return
    flushing = true
    const forSession = session
    try {
      while (inserts.length > 0) {
        const q = inserts[0]
        try {
          await sendInsert(q, forSession)
          if (forSession !== session) return
        } catch (err) {
          if (forSession !== session) return
          if (isOffline(err)) {
            if (Object.keys(get().unsent).length === 0) {
              get().toast('Не удалось отправить, пробуем ещё раз: ' + (err as Error).message)
            }
            setStalled(true)
            scheduleRetry()
            return
          }
          inserts.shift()
          rejectInsert(q, err as Error)
          continue
        }
        inserts.shift()
        const row = localRow(q.table, q.id)
        if (!row) continue
        if (isTextTable(q.table)) void saveText(q.table + ':' + q.id)
        notifyInserted(q.table, row)
      }
      setStalled(false)
    } finally {
      flushing = false
      if (forSession !== session && inserts.length > 0) void flushInserts()
    }
  }

  /** База отказалась принять запись: повторять бесполезно, убираем её с экрана. */
  const rejectInsert = (q: QueuedInsert, err: Error) => {
    const row = localRow(q.table, q.id)
    if (!row) return
    if (q.stored) {
      // Сама запись в базе есть, не прошла только последующая правка
      get().toast('Не удалось сохранить: ' + err.message)
      return
    }
    apply({ table: q.table, type: 'DELETE', row: { id: q.id } })
    const text = q.table === 'comments' ? String(row.body) : ''
    get().toast('Не удалось сохранить: ' + err.message, text ? {
      actionLabel: 'Скопировать текст',
      duration: 12000,
      onAction: () => { void navigator.clipboard.writeText(text) },
    } : undefined)
  }

  const notifyInserted = (table: TableName, row: unknown) => {
    if (table === 'tasks') {
      const t = row as Task
      if (t.assignee_id) notify(t.assignee_id, t.id, 'assigned')
    } else if (table === 'comments') {
      const c = row as Comment
      const task = get().tasks.find((t) => t.id === c.task_id)
      if (!task) return
      const mentioned = new Set(findMentions(c.body, get().profiles))
      const recipients = new Set([task.assignee_id, task.created_by].filter((x): x is string => !!x && !mentioned.has(x)))
      const preview = commentPreview(c.body)
      mentioned.forEach((recipientId) => notify(recipientId, task.id, 'mention', preview))
      recipients.forEach((recipientId) => notify(recipientId, task.id, 'comment', preview))
    }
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
    await flushInserts()
    await flushDirty()
    for (const key of Object.keys(get().unsaved)) {
      const [table, id] = splitKey(key)
      if (currentText(table, id) === undefined) setUnsaved(key, false)
      else await saveText(key)
    }
    if (stalled || dirty.size > 0 || Object.keys(get().unsaved).length > 0) scheduleRetry()
  }

  /** Перечитывает базу после подключения: события за время обрыва связи не приходят. */
  const resync = async (forSession: number, attempt = 0): Promise<void> => {
    const again = () => { if (attempt < 60) setTimeout(() => { void resync(forSession, attempt + 1) }, 1000) }
    if (forSession !== session) return
    if (inFlight > 0) { again(); return }
    const seq = changeSeq
    const queued = [...inserts]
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
    const next: Snapshot = { ...snap, notes, tasks }
    // Неотправленного в снимке нет: оставляем свои значения на экране
    for (const [key, { table, id, fields }] of dirty) {
      const mine = localRow(table, id)
      const rows = next[table] as unknown as Row[]
      if (!mine || !rows.some((r) => r.id === id)) { dirty.delete(key); continue }
      const own = Object.fromEntries([...fields].map((f) => [f, mine[f]]))
      next[table] = rows.map((r) => (r.id === id ? { ...r, ...own } : r)) as never
    }
    for (const q of queued) {
      const row = localRow(q.table, q.id)
      if (row) next[q.table] = [...(next[q.table] as { id: string }[]).filter((r) => r.id !== q.id), row] as never
    }
    set((s) => ({ ...splitTrash(next), me: snap.profiles.find((p) => p.id === s.me?.id) ?? s.me }))
    publishUnsent()
    void retryUnsaved()
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => { void retryUnsaved() })
    window.addEventListener('beforeunload', (e) => {
      if (inserts.length > 0 || dirty.size > 0 || Object.keys(get().unsaved).length > 0) e.preventDefault()
    })
    window.addEventListener('pagehide', () => persist())
  }

  /** Событие из базы: отбрасывает поля, поверх которых уже отправлено более новое значение. */
  const applyRemote = (e: ChangeEvent) => {
    changeSeq++
    const key = e.table + ':' + e.row.id
    if (e.type === 'DELETE') {
      texts.delete(key)
      if (dirty.delete(key)) publishUnsent()
      apply(e)
      return
    }
    // Эхо собственной вставки: на экране уже может быть более новая версия
    if (e.type === 'INSERT' && isQueued(e.table, e.row.id) && localRow(e.table, e.row.id)) return
    const row = { ...e.row }
    const fields = pending.get(key)
    fields?.forEach((entry, f) => {
      if (!(f in row)) return
      // Эхо вставки всегда старше последующих правок
      if (e.type === 'UPDATE' && same(row[f], entry.value)) fields.delete(f)
      else delete row[f]
    })
    if (fields?.size === 0) pending.delete(key)
    dirty.get(key)?.fields.forEach((f) => { delete row[f] })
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
        } else if (e.table === 'note_folders') {
          patchState.notes = s.notes.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n))
        }
      }
      return patchState
    })

  /** Записывает в браузер всё, что ещё не дошло до базы. */
  const persist = () => {
    clearTimeout(persistTimer)
    persistTimer = undefined
    const me = get().me
    if (!me || !get().ready || api.mode !== 'supabase') return
    const box: Outbox = { inserts: [], fields: [], texts: [] }
    for (const q of inserts) {
      const row = localRow(q.table, q.id)
      if (row) box.inserts.push({ table: q.table, row })
    }
    for (const { table, id, fields } of dirty.values()) {
      const row = localRow(table, id)
      if (row) box.fields.push({ table, id, patch: Object.fromEntries([...fields].map((f) => [f, row[f]])) })
    }
    for (const [key, st] of texts) {
      const [table, id] = splitKey(key)
      const text = currentText(table, id)
      if (text !== undefined && text !== st.text && !isQueued(table, id)) box.texts.push({ table, id, text, base: st.text, version: st.version })
    }
    saveOutbox(me.id, box)
  }
  let persistTimer: ReturnType<typeof setTimeout> | undefined
  const persistSoon = () => { persistTimer ??= setTimeout(persist, 300) }

  /** Забирает неотправленное из закрытых вкладок. */
  const adoptOutboxes = async (me: Profile) => {
    const forSession = session
    const boxes = await abandonedOutboxes(me.id)
    if (forSession !== session || boxes.length === 0) return
    for (const { box } of boxes) {
      for (const { table, row } of box.inserts) {
        // Запись дошла, просто ответ не успел вернуться
        if (localRow(table, row.id)) continue
        inserts.push({ table, id: row.id, attempted: true, stored: null })
        apply({ table, type: 'INSERT', row })
      }
      for (const { table, id, patch } of box.fields) {
        if (!localRow(table, id)) continue
        dirty.set(table + ':' + id, { table, id, fields: new Set([...(dirty.get(table + ':' + id)?.fields ?? []), ...Object.keys(patch)]) })
        apply({ table, type: 'UPDATE', row: { ...patch, id } })
      }
      for (const { table, id, text, base, version } of box.texts) {
        const now = currentText(table, id)
        if (now === undefined || now === text || isQueued(table, id)) continue
        const key = table + ':' + id
        texts.set(key, newSync(base, version))
        apply({ table, type: 'UPDATE', row: { id, [TEXT_FIELD[table]]: text } })
        setUnsaved(key, true)
      }
    }
    publishUnsent()
    persist()
    boxes.forEach((b) => b.drop())
    get().toast('Отправляем то, что не успело сохраниться в прошлый раз')
    void retryUnsaved()
  }

  const importLegacyTrash = async (me: Profile, snap: Snapshot) => {
    try {
      await moveLegacyTrash(me.id, snap, async ({ table, row }) => {
        await track(api.insert(table, row as never)).catch((err) => {
          if (!(err instanceof SaveError) || err.reason !== 'duplicate') throw err
        })
        if (isTextTable(table)) rememberText(table, row as TextRow)
        apply({ table, type: 'INSERT', row })
      })
    } catch {
      // Старая корзина остаётся в браузере до следующего входа
    }
  }

  const resetSession = () => {
    persist()
    closeOutbox()
    unsub?.(); unsub = null
    session++
    pending.clear()
    texts.clear()
    inserts = []
    dirty.clear()
    stalled = false
    clearTimeout(retryTimer)
    set({ ...empty, me: null, ready: false, loading: false, loadError: null, trash: emptyTrash, unsaved: {}, unsent: {}, toasts: [] })
  }

  const start = async (me: Profile) => {
    set({ loading: true, loadError: null })
    try {
      const snap = await api.loadAll()
      texts.clear()
      snap.notes.forEach((n) => rememberText('notes', n as unknown as TextRow))
      snap.tasks.forEach((t) => rememberText('tasks', t as unknown as TextRow))
      openOutbox()
      set({ ...splitTrash(snap), me, ready: true, loading: false })
      unsub?.()
      const current = ++session
      unsub = api.subscribe(applyRemote, resetSession, () => { void resync(current) })
      if (api.mode === 'supabase') void adoptOutboxes(me)
      void importLegacyTrash(me, snap)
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

  /** Меняет несколько строк на экране и выполняет операцию в базе. При ошибке возвращает всё как было. */
  const runOperation = <K extends keyof Operations>(
    op: K, args: Operations[K], changes: ChangeEvent[], failed: string,
  ) => {
    const before = changes.map((c) => ({ table: c.table, id: c.row.id, row: localRow(c.table, c.row.id), change: c }))
    const checkpoints = get().checkpoints
    changes.forEach(apply)
    return track(api.run(op, args)).then(() => true, (err: Error) => {
      for (const b of before) {
        if (!b.row) continue
        const now = localRow(b.table, b.id)
        // Возвращаем только изменённые поля: остальное могли поправить за это время
        const row = b.change.type === 'DELETE' || !now
          ? b.row
          : { id: b.id, ...Object.fromEntries(Object.keys(b.change.row).map((f) => [f, b.row![f] ?? null])) }
        apply({ table: b.table, type: 'UPDATE', row: row as Row })
      }
      if (op === 'delete_milestone') {
        set((s) => ({ checkpoints: [...s.checkpoints, ...checkpoints.filter((c) => !s.checkpoints.some((x) => x.id === c.id))] }))
      }
      get().toast(failed + ': ' + err.message)
      return false
    })
  }

  const removeFolder = (folderId: string, targetFolderId: string | null, withNotes: boolean) => {
    const s = get()
    const folder = s.note_folders.find((f) => f.id === folderId)
    if (!folder) return
    const target = targetFolderId ? s.note_folders.find((f) => f.id === targetFolderId) : undefined
    const inside = s.notes.filter((n) => n.folder_id === folderId)
    const at = new Date().toISOString()
    const mark = { deleted_at: at, deleted_by: s.me?.id ?? null }
    void runOperation(
      'delete_folder',
      { p_folder: folderId, p_target: target?.id ?? null, p_with_notes: withNotes, p_at: at },
      [
        ...inside.map((n): ChangeEvent => ({
          table: 'notes', type: 'UPDATE', row: { id: n.id, ...(withNotes ? mark : { folder_id: target?.id ?? null }) },
        })),
        { table: 'note_folders', type: 'UPDATE', row: { id: folderId, ...mark, moved_note_ids: withNotes ? [] : inside.map((n) => n.id) } },
      ],
      'Не удалось удалить папку',
    )
    get().toast(
      withNotes && inside.length > 0
        ? `Папка «${folder.name}» и заметки (${inside.length}) удалены`
        : target && inside.length > 0
          ? `Заметки перенесены в «${target.name}», папка удалена`
          : `Папка «${folder.name}» удалена`,
      { actionLabel: 'Вернуть', onAction: () => get().restoreTrash('note_folders', folderId) },
    )
  }

  // Подписка появится, когда create вернёт хранилище
  queueMicrotask(() => { useStore.subscribe(persistSoon) })

  return {
    ...empty,
    me: null,
    ready: false,
    loading: true,
    toasts: [],
    loadError: null,
    unsaved: {},
    unsent: {},
    trash: emptyTrash,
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
      persist()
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
      inserts.push({ table, id: row.id, attempted: false, stored: null })
      void flushInserts()
    },
    patch(table, id, patch) {
      const prev = findRow(get(), table, id) as unknown as Tables[typeof table] | undefined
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
      // Запись ещё отправляется: правка уйдёт вместе с ней
      if (isQueued(table, id)) return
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
          const cur = localRow(table, id)
          if (!cur) return
          if (isOffline(err)) {
            markDirty(table, id, Object.keys(rest).filter((f) => !SERVER_FIELDS.has(f)), err as Error)
            return
          }
          // Откатываем только то, что не записалось и с тех пор не менялось
          const revert: Record<string, unknown> = {}
          for (const [f, value] of Object.entries(rest)) {
            if (same(cur[f], value)) revert[f] = (prev as unknown as Record<string, unknown>)[f] ?? null
          }
          apply({ table, type: 'UPDATE', row: { id, ...revert } })
          get().toast('Не удалось сохранить: ' + err.message)
        })
    },
    del(table, id) {
      const s = get()
      const prev = localRow(table, id)
      if (!prev) return
      if (table === 'note_folders') { removeFolder(id, null, false); return }
      if (isSoftTable(table)) {
        get().patch(table, id, { deleted_at: new Date().toISOString(), deleted_by: s.me?.id ?? null } as never)
        const title = String(prev.title || 'Без названия')
        get().toast(table === 'tasks' ? `Задача «${title}» удалена` : `Заметка «${title}» удалена`, {
          actionLabel: 'Вернуть',
          onAction: () => get().restoreTrash(table, id),
        })
        return
      }
      const linkedTasks = table === 'checkpoints' ? new Set(s.tasks.filter((t) => t.checkpoint_id === id).map((t) => t.id)) : null
      apply({ table, type: 'DELETE', row: { id } })
      // Запись ещё отправляется: очередь сама уберёт её из базы, если она туда попала
      if (isQueued(table, id)) { void flushInserts(); return }
      db.remove(table, id).catch((err) => {
        apply({ table, type: 'INSERT', row: prev })
        if (linkedTasks?.size) {
          set((st) => ({ tasks: st.tasks.map((t) => (linkedTasks.has(t.id) ? { ...t, checkpoint_id: id } : t)) }))
        }
        get().toast('Не удалось удалить: ' + err.message)
      })
    },
    deleteFolderMoveNotes(folderId, targetFolderId) { removeFolder(folderId, targetFolderId, false) },
    deleteFolderWithNotes(folderId) { removeFolder(folderId, null, true) },
    deleteColumnMoveTasks(colId, targetColId) {
      const s = get()
      const col = s.columns.find((c) => c.id === colId)
      const destCol = s.columns.find((c) => c.id === targetColId)
      if (!col || !destCol || colId === targetColId) return
      const affected = [...s.tasks, ...s.trash.tasks].filter((t) => t.column_id === colId)
      void runOperation(
        'delete_column',
        { p_column: colId, p_target: targetColId },
        [
          ...affected.map((t): ChangeEvent => ({ table: 'tasks', type: 'UPDATE', row: { id: t.id, column_id: targetColId } })),
          { table: 'columns', type: 'DELETE', row: { id: colId } },
        ],
        'Не удалось удалить колонку',
      )
      get().toast(
        affected.some((t) => !t.deleted_at)
          ? `Задачи перенесены в «${destCol.title}», колонка удалена`
          : `Колонка «${col.title}» удалена`,
      )
    },
    deleteMilestoneMoveTasks(milestoneId, fallbackStageId) {
      const s = get()
      if (milestoneId === fallbackStageId || !s.milestones.some((m) => m.id === milestoneId) || !s.milestones.some((m) => m.id === fallbackStageId)) return
      const affected = [...s.tasks, ...s.trash.tasks].filter((t) => t.milestone_id === milestoneId)
      void runOperation(
        'delete_milestone',
        { p_milestone: milestoneId, p_target: fallbackStageId },
        [
          ...affected.map((t): ChangeEvent => ({
            table: 'tasks', type: 'UPDATE', row: { id: t.id, milestone_id: fallbackStageId, checkpoint_id: null },
          })),
          { table: 'milestones', type: 'DELETE', row: { id: milestoneId } },
        ],
        'Не удалось удалить этап',
      )
    },
    restoreTrash(table, id) {
      const s = get()
      const row = (s.trash[table] as unknown as Row[]).find((r) => r.id === id)
      if (!row) return
      const back = { deleted_at: null, deleted_by: null }
      if (table === 'note_folders') {
        const folder = row as unknown as NoteFolder
        void runOperation(
          'restore_folder',
          { p_folder: id },
          [
            { table, type: 'UPDATE', row: { id, ...back, moved_note_ids: [] } },
            ...s.trash.notes
              .filter((n) => n.folder_id === id && n.deleted_at === folder.deleted_at)
              .map((n): ChangeEvent => ({ table: 'notes', type: 'UPDATE', row: { id: n.id, ...back } })),
            ...s.notes
              .filter((n) => folder.moved_note_ids?.includes(n.id))
              .map((n): ChangeEvent => ({ table: 'notes', type: 'UPDATE', row: { id: n.id, folder_id: id } })),
          ],
          'Не удалось восстановить',
        ).then((ok) => { if (ok) get().toast(`Папка «${folder.name}» восстановлена`) })
        return
      }
      const lostFolder = table === 'notes' && !s.note_folders.some((f) => f.id === row.folder_id)
      get().patch(table, id, { ...back, ...(lostFolder ? { folder_id: null } : {}) } as never)
      get().toast(table === 'tasks' ? `Задача «${row.title}» восстановлена` : `Заметка «${row.title}» восстановлена`)
    },
    removeTrash(table, id) {
      const s = get()
      const row = (s.trash[table] as unknown as Row[]).find((r) => r.id === id)
      if (!row) return
      if (table === 'note_folders') {
        void runOperation(
          'purge_folder',
          { p_folder: id },
          [
            ...s.trash.notes
              .filter((n) => n.folder_id === id && n.deleted_at === row.deleted_at)
              .map((n): ChangeEvent => ({ table: 'notes', type: 'DELETE', row: { id: n.id } })),
            { table, type: 'DELETE', row: { id } },
          ],
          'Не удалось удалить',
        )
        return
      }
      apply({ table, type: 'DELETE', row: { id } })
      if (isQueued(table, id)) { void flushInserts(); return }
      db.remove(table, id).catch((err) => {
        apply({ table, type: 'INSERT', row })
        get().toast('Не удалось удалить: ' + err.message)
        // Подзадачи и комментарии вернутся вместе с задачей
        void resync(session)
      })
    },
    clearTrash() {
      const { trash } = get()
      void runOperation(
        'purge_trash',
        {},
        SOFT_TABLES.flatMap((table) => (trash[table] as unknown as Row[]).map((r): ChangeEvent => ({ table, type: 'DELETE', row: { id: r.id } }))),
        'Не удалось очистить корзину',
      ).then((ok) => { if (!ok) void resync(session) })
    },
  }
})

/** Подписка только на нужные поля: компонент не перерисовывается из-за остальных. */
export function usePick<K extends keyof State>(...keys: K[]): Pick<State, K> {
  return useStore(useShallow((s) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Pick<State, K>))
}

export const byPos = <T extends { position: number; id?: string }>(a: T, b: T) =>
  a.position - b.position || (a.id ?? '').localeCompare(b.id ?? '')
