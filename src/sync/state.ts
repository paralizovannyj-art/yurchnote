import {
  SOFT_TABLES, TABLES, type Presence, type Profile, type Snapshot, type SoftTable, type TableName, type Tables, type TextTable,
} from '../data/types'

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

export interface State extends Snapshot {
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
  /** Кто сейчас какую заметку открыл, включая свои вкладки */
  presence: Presence[]
  completedTasks: Record<string, number>
  completedCols: Record<string, number>
  init(): Promise<void>
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  /** Говорит остальным, какая заметка открыта; null — никакая */
  visitNote(noteId: string | null, editing: boolean): void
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

export const empty = Object.fromEntries(TABLES.map((t) => [t, []])) as unknown as Snapshot
export const emptyTrash: Trash = { tasks: [], notes: [], note_folders: [] }

export const isSoftTable = (t: TableName): t is SoftTable => (SOFT_TABLES as readonly string[]).includes(t)
export const isTextTable = (t: TableName): t is TextTable => t === 'notes' || t === 'tasks'
// Эти поля сервер возвращает в другом виде, сравнивать их бесполезно
export const SERVER_FIELDS = new Set(['id', 'updated_at', 'created_at'])
/** Сколько ждём эхо своей записи */
export const PENDING_TTL = 15000

export type Row = { id: string } & Record<string, unknown>
/** Строка с этим id, даже если она лежит в корзине */
export const findRow = (s: State, table: TableName, id: string): Row | undefined =>
  (s[table] as unknown as Row[]).find((r) => r.id === id) ??
  (isSoftTable(table) ? (s.trash[table] as unknown as Row[]).find((r) => r.id === id) : undefined)

/** Раскладывает снимок базы: удалённые записи уходят в корзину */
export function splitTrash(snap: Snapshot): Snapshot & { trash: Trash } {
  const out = { ...snap, trash: { ...emptyTrash } }
  for (const t of SOFT_TABLES) {
    const rows = snap[t] as unknown as Row[]
    out[t] = rows.filter((r) => !r.deleted_at) as never
    out.trash[t] = rows.filter((r) => r.deleted_at) as never
  }
  return out
}
export const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

export type SetState = (patch: Partial<State> | ((s: State) => Partial<State>)) => void
export type GetState = () => State
