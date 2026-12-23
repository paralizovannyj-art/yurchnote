export type Priority = 'low' | 'medium' | 'high' | 'urgent'
export type StageStatus = 'upcoming' | 'active' | 'done'
export type NotificationType = 'assigned' | 'comment' | 'mention'

/** Удалённые записи лежат в общей корзине, пока их не сотрут окончательно */
export interface SoftDeleted { deleted_at?: string | null; deleted_by?: string | null }

export interface Profile { id: string; name: string; color: string; created_at: string }
export interface Column { id: string; title: string; position: number; is_done: boolean }
export interface Label { id: string; name: string; color: string }
export interface Milestone {
  id: string; title: string; description: string
  color: string; position: number; status: StageStatus; created_at: string
}
export interface Checkpoint {
  id: string; milestone_id: string; title: string
  done: boolean; position: number; created_at: string
}
export interface Task extends SoftDeleted {
  id: string; title: string; description: string
  column_id: string; milestone_id: string | null; checkpoint_id: string | null; assignee_id: string | null
  priority: Priority; label_ids: string[]; related_ids: string[]
  position: number; created_by: string | null; created_at: string; updated_at: string
}
export interface Subtask { id: string; task_id: string; title: string; done: boolean; position: number }
export interface Comment { id: string; task_id: string; author_id: string | null; body: string; created_at: string }
/** Комментарий к месту в заметке. Ответы держатся за первый комментарий и своего места не имеют */
export interface NoteComment {
  id: string; note_id: string; parent_id: string | null; author_id: string | null; body: string
  quote: string; prefix: string; suffix: string
  resolved_at: string | null; resolved_by: string | null; created_at: string
}
export interface NoteFolder extends SoftDeleted {
  id: string; name: string; icon: string; color: string; position: number; created_at: string
  /** Заметки, которые вынесли из папки при удалении: вернутся вместе с ней */
  moved_note_ids?: string[]
  /** Папка, куда их вынесли; null — остались без папки */
  moved_to?: string | null
}
export interface Note extends SoftDeleted {
  id: string; title: string; content: string; icon: string; folder_id: string | null; pinned: boolean
  position: number; cover_url?: string | null; cover_y?: number; updated_by: string | null; updated_at: string; created_at: string
}
export interface Notification {
  id: string; user_id: string; actor_id: string | null
  /** Заполнено одно из двух: задача или обсуждение в заметке */
  task_id: string | null; note_comment_id?: string | null
  type: NotificationType; body: string; read: boolean; created_at: string
}

export interface NoteVersion {
  id: string; note_id: string; title: string; content: string
  author_id: string | null; created_at: string; saved_at: string
}

export interface Tables {
  profiles: Profile
  columns: Column
  labels: Label
  milestones: Milestone
  checkpoints: Checkpoint
  tasks: Task
  subtasks: Subtask
  comments: Comment
  note_folders: NoteFolder
  notes: Note
  note_comments: NoteComment
  notifications: Notification
}
export type TableName = keyof Tables
export const TABLES: TableName[] = ['profiles', 'columns', 'labels', 'milestones', 'checkpoints', 'tasks', 'subtasks', 'comments', 'note_folders', 'notes', 'note_comments', 'notifications']

export type Snapshot = { [K in TableName]: Tables[K][] }

/** Таблицы, записи которых сначала попадают в корзину */
export const SOFT_TABLES = ['tasks', 'notes', 'note_folders'] as const
export type SoftTable = (typeof SOFT_TABLES)[number]

/** Операции, которые база выполняет целиком или не выполняет совсем */
export interface Operations {
  delete_column: { p_column: string; p_target: string }
  delete_milestone: { p_milestone: string; p_target: string }
  delete_folder: { p_folder: string; p_target: string | null; p_with_notes: boolean; p_at: string }
  restore_folder: { p_folder: string }
  purge_folder: { p_folder: string }
  purge_trash: Record<string, never>
}

/** Таблицы с длинным текстом, который могут править одновременно */
export type TextTable = 'notes' | 'tasks'
export const TEXT_FIELD = { notes: 'content', tasks: 'description' } as const

export interface ChangeEvent {
  table: TableName
  type: 'INSERT' | 'UPDATE' | 'DELETE'
  row: { id: string } & Record<string, unknown>
}

/** Где участник сейчас. Нигде не хранится, живёт, пока открыта вкладка */
export interface Presence { user_id: string; note_id: string | null; editing: boolean }
export interface PresenceLink { track(p: Presence): void; leave(): void }

/** Ошибка записи: по ней решаем, повторять отправку или нет */
export class SaveError extends Error {
  constructor(message: string, readonly reason: 'offline' | 'duplicate' | 'rejected') {
    super(message)
  }
}

export interface Api {
  mode: 'demo' | 'supabase'
  getSession(): Promise<Profile | null>
  signIn(email: string, password: string): Promise<Profile>
  signOut(): Promise<void>
  demoUsers(): Profile[]
  loadAll(): Promise<Snapshot>
  insert<K extends TableName>(table: K, row: Tables[K]): Promise<void>
  update<K extends TableName>(table: K, id: string, patch: Partial<Tables[K]>): Promise<void>
  /** Записывает текст, только если версия строки не изменилась. Возвращает новую версию или null, если строку уже изменили. */
  saveText<K extends TextTable>(table: K, id: string, patch: Partial<Tables[K]>, version: string): Promise<string | null>
  loadText(table: TextTable, id: string): Promise<{ text: string; version: string } | null>
  remove(table: TableName, id: string): Promise<void>
  run<K extends keyof Operations>(op: K, args: Operations[K]): Promise<void>
  /** Версии заметки, новые сверху */
  noteVersions(noteId: string): Promise<NoteVersion[]>
  addNoteVersion(version: Omit<NoteVersion, 'id' | 'saved_at'>): Promise<void>
  uploadMedia(file: File): Promise<string>
  /** Сообщает, кто какую заметку открыл */
  presence(onChange: (list: Presence[]) => void): PresenceLink
  subscribe(cb: (e: ChangeEvent) => void, onSignOut?: () => void, onConnected?: () => void): () => void
}
