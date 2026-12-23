export type Priority = 'low' | 'medium' | 'high' | 'urgent'
export type StageStatus = 'upcoming' | 'active' | 'done'
export type NotificationType = 'assigned' | 'comment'

export interface Profile { id: string; name: string; color: string; created_at: string }
export interface Column { id: string; title: string; position: number; is_done: boolean }
export interface Label { id: string; name: string; color: string }
export interface Milestone {
  id: string; title: string; description: string
  start_date: string | null; end_date: string | null
  color: string; position: number; status: StageStatus; created_at: string
}
export interface Checkpoint {
  id: string; milestone_id: string; title: string
  target_date: string | null; done: boolean; position: number; created_at: string
}
export interface Task {
  id: string; title: string; description: string
  column_id: string; milestone_id: string | null; checkpoint_id: string | null; assignee_id: string | null
  priority: Priority; label_ids: string[]; related_ids: string[]; due_date: string | null
  position: number; created_by: string | null; created_at: string; updated_at: string
}
export interface Subtask { id: string; task_id: string; title: string; done: boolean; position: number }
export interface Comment { id: string; task_id: string; author_id: string | null; body: string; created_at: string }
export interface NoteFolder {
  id: string; name: string; icon: string; color: string; position: number; created_at: string
}
export interface Note {
  id: string; title: string; content: string; icon: string; folder: string; folder_id: string | null; pinned: boolean
  position: number; cover_url?: string | null; cover_y?: number; updated_by: string | null; updated_at: string; created_at: string
}
export interface Notification {
  id: string; user_id: string; actor_id: string | null; task_id: string
  type: NotificationType; body: string; read: boolean; created_at: string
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
  notifications: Notification
}
export type TableName = keyof Tables
export const TABLES: TableName[] = ['profiles', 'columns', 'labels', 'milestones', 'checkpoints', 'tasks', 'subtasks', 'comments', 'note_folders', 'notes', 'notifications']

export type Snapshot = { [K in TableName]: Tables[K][] }

/** Таблицы с длинным текстом, который могут править одновременно */
export type TextTable = 'notes' | 'tasks'
export const TEXT_FIELD = { notes: 'content', tasks: 'description' } as const

export interface ChangeEvent {
  table: TableName
  type: 'INSERT' | 'UPDATE' | 'DELETE'
  row: { id: string } & Record<string, unknown>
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
  uploadMedia(file: File): Promise<string>
  subscribe(cb: (e: ChangeEvent) => void, onSignOut?: () => void, onConnected?: () => void): () => void
}
