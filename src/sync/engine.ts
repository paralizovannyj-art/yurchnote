import { api } from '../data'
import { stripNoteSyntax } from '../lib/textColors'
import { mediaKindFromSrc } from '../lib/media'
import { moveLegacyTrash } from '../lib/legacyTrash'
import { findMentions } from '../lib/mentions'
import { abandonedOutboxes, closeOutbox, openOutbox, saveOutbox, type Outbox } from '../lib/outbox'
import { uid } from '../lib/positions'
import {
  SaveError, TEXT_FIELD,
  type ChangeEvent, type Comment, type Note, type NoteComment, type Notification, type NotificationType, type Operations, type Profile,
  type Snapshot, type TableName, type Tables, type Task, type TextTable,
} from '../data/types'
import { applyChange } from './applyChange'
import { createPresence } from './presence'
import {
  empty, emptyTrash, findRow, isTextTable, PENDING_TTL, same, SERVER_FIELDS, splitTrash,
  type GetState, type Row, type SetState,
} from './state'
import { createTextSync, newSync, splitKey, type TextRow } from './textSync'

const RETRY_DELAY = 8000

/** Новая запись в очереди на отправку */
type QueuedInsert = {
  table: TableName
  id: string
  /** Уже отправляли: запись могла дойти до базы, даже если ответа не было */
  attempted: boolean
  /** Строка точно есть в базе: осталось досохранить правки, сделанные за время отправки */
  stored: Record<string, unknown> | null
}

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

/** Обмен с базой: очередь новых записей, повтор неотправленного, чужие изменения и начало и конец сеанса. */
export function createEngine(set: SetState, get: GetState) {
  let unsub: (() => void) | null = null
  let session = 0
  let inFlight = 0
  let changeSeq = 0
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  // Отправленные значения, эхо которых ещё не пришло: более старые события не должны их перетереть
  const pending = new Map<string, Map<string, { value: unknown; at: number }>>()

  const apply = (e: ChangeEvent) => set((s) => applyChange(s, e))

  const { texts, rememberText, currentText, mergeRemote, onTextEvent, saveText } = createTextSync({
    get,
    apply,
    track: (p) => track(p),
    setUnsaved: (key, on) => setUnsaved(key, on),
    scheduleRetry: () => scheduleRetry(),
  })

  const presence = createPresence((cb) => api.presence(cb), (list) => set({ presence: list }))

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
    const text = q.table === 'comments' || q.table === 'note_comments' ? String(row.body) : ''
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
    } else if (table === 'note_comments') {
      const c = row as NoteComment
      const rootId = c.parent_id ?? c.id
      const mentioned = new Set(findMentions(c.body, get().profiles))
      // Ответ видят участники обсуждения, новый комментарий — тот, кто последним правил заметку
      const involved = c.parent_id
        ? get().note_comments.filter((x) => x.id === rootId || x.parent_id === rootId).map((x) => x.author_id)
        : [get().notes.find((n) => n.id === c.note_id)?.updated_by]
      const recipients = new Set(involved.filter((x): x is string => !!x && !mentioned.has(x)))
      const preview = commentPreview(c.body)
      mentioned.forEach((recipientId) => notify(recipientId, null, 'mention', preview, rootId))
      recipients.forEach((recipientId) => notify(recipientId, null, 'comment', preview, rootId))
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
    stopListening()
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
      presence.start(me.id)
      if (api.mode === 'supabase') void adoptOutboxes(me)
      void importLegacyTrash(me, snap)
    } catch (err) {
      set({ loading: false, loadError: (err as Error).message || 'Неизвестная ошибка' })
    }
  }

  const notify = (userId: string, taskId: string | null, type: NotificationType, body = '', noteCommentId?: string) => {
    const me = get().me
    if (!me || userId === me.id) return
    const row: Notification = {
      id: uid(),
      user_id: userId,
      actor_id: me.id,
      task_id: taskId,
      ...(noteCommentId ? { note_comment_id: noteCommentId } : {}),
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

  const stopListening = () => { unsub?.(); unsub = null; presence.stop() }
  const enqueue = (table: TableName, id: string) => {
    inserts.push({ table, id, attempted: false, stored: null })
    void flushInserts()
  }

  return {
    apply, db, texts, saveText, localRow, isQueued, isOffline, markDirty, enqueue, flushInserts, notify, runOperation,
    persist, persistSoon, start, stopListening, resetSession, visitNote: presence.visit,
    resync: () => { void resync(session) },
  }
}
