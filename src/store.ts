import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { api } from './data'
import {
  SOFT_TABLES, TEXT_FIELD, type ChangeEvent, type NoteFolder, type Tables, type Task,
} from './data/types'
import { createEngine } from './sync/engine'
import { empty, emptyTrash, findRow, isSoftTable, isTextTable, same, SERVER_FIELDS, type Row, type State } from './sync/state'
import { newSync, UNKNOWN_VERSION } from './sync/textSync'

export type { Toast, ToastOptions, Trash } from './sync/state'

let tid = 0
let starting: Promise<void> | null = null

export const useStore = create<State>((set, get) => {
  const engine = createEngine(set, get)
  const {
    apply, db, texts, saveText, localRow, isQueued, isOffline, markDirty, enqueue, flushInserts, notify, runOperation,
    persist, start, stopListening, resetSession, resync, visitNote,
  } = engine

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
        { table: 'note_folders', type: 'UPDATE', row: { id: folderId, ...mark, moved_note_ids: withNotes ? [] : inside.map((n) => n.id), moved_to: withNotes ? null : target?.id ?? null } },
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
  queueMicrotask(() => { useStore.subscribe(engine.persistSoon) })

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
    presence: [],
    completedTasks: {},
    completedCols: {},
    visitNote,
    init() {
      // Второй запуск поверх первого сбил бы разбор очереди неотправленного
      starting ??= (async () => {
        set({ loading: true, loadError: null })
        try {
          const me = await api.getSession()
          if (me) await start(me)
          else set({ loading: false })
        } catch (err) {
          set({ loading: false, loadError: (err as Error).message || 'Неизвестная ошибка' })
        } finally {
          starting = null
        }
      })()
      return starting
    },
    async signIn(email, password) {
      const me = await api.signIn(email, password)
      await start(me)
    },
    async signOut() {
      persist()
      stopListening()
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
      enqueue(table, row.id)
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
        // Вместе с комментарием с экрана ушли ответы на него
        if (table === 'note_comments') resync()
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
            { table, type: 'UPDATE', row: { id, ...back, moved_note_ids: [], moved_to: null } },
            ...s.trash.notes
              .filter((n) => n.folder_id === id && n.deleted_at === folder.deleted_at)
              .map((n): ChangeEvent => ({ table: 'notes', type: 'UPDATE', row: { id: n.id, ...back } })),
            ...s.notes
              .filter((n) => folder.moved_note_ids?.includes(n.id) && (n.folder_id ?? null) === (folder.moved_to ?? null))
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
        resync()
      })
    },
    clearTrash() {
      const { trash } = get()
      void runOperation(
        'purge_trash',
        {},
        SOFT_TABLES.flatMap((table) => (trash[table] as unknown as Row[]).map((r): ChangeEvent => ({ table, type: 'DELETE', row: { id: r.id } }))),
        'Не удалось очистить корзину',
      ).then((ok) => { if (!ok) resync() })
    },
  }
})

/** Подписка только на нужные поля: компонент не перерисовывается из-за остальных. */
export function usePick<K extends keyof State>(...keys: K[]): Pick<State, K> {
  return useStore(useShallow((s) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Pick<State, K>))
}

export const byPos = <T extends { position: number; id?: string }>(a: T, b: T) =>
  a.position - b.position || (a.id ?? '').localeCompare(b.id ?? '')
