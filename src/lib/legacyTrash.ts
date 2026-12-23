import type { Comment, Note, NoteFolder, Snapshot, Subtask, TableName, Task } from '../data/types'

/** Раньше корзина хранилась в браузере. Её записи переносятся в общую корзину. */
type LegacyEntry = { deletedAt: string } & (
  | { kind: 'task'; task: Task; subtasks: Subtask[]; comments: Comment[] }
  | { kind: 'note'; note: Note }
  | { kind: 'folder'; folder: NoteFolder; reassignedNotes: { id: string }[]; deletedNotes: Note[] }
)
type Row = { table: TableName; row: { id: string } & Record<string, unknown> }

const KEY = 'yurchnote-trash-v1'

function omit(row: object, keys: string[]) {
  return Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k))) as { id: string } & Record<string, unknown>
}

function toRows(e: LegacyEntry, snap: Snapshot): Row[] {
  const has = (table: TableName, id: string | null | undefined) => !!id && (snap[table] as { id: string }[]).some((r) => r.id === id)
  const person = (id: string | null) => (has('profiles', id) ? id : null)
  const mark = { deleted_at: e.deletedAt, deleted_by: null }
  const note = (n: Note, folderId: string | null): Row =>
    ({ table: 'notes', row: { ...omit(n, ['folder']), ...mark, folder_id: folderId, updated_by: person(n.updated_by) } as Row['row'] })

  if (e.kind === 'task') {
    const t = e.task
    const column = has('columns', t.column_id) ? t.column_id : snap.columns[0]?.id
    if (!column) return []
    return [
      {
        table: 'tasks',
        row: {
          ...omit(t, ['due_date']), ...mark, column_id: column,
          milestone_id: has('milestones', t.milestone_id) ? t.milestone_id : null,
          checkpoint_id: has('checkpoints', t.checkpoint_id) ? t.checkpoint_id : null,
          assignee_id: person(t.assignee_id), created_by: person(t.created_by),
        } as Row['row'],
      },
      ...e.subtasks.map((row) => ({ table: 'subtasks', row }) as unknown as Row),
      ...e.comments.map((c) => ({ table: 'comments', row: { ...c, author_id: person(c.author_id) } }) as unknown as Row),
    ]
  }
  if (e.kind === 'note') return [note(e.note, has('note_folders', e.note.folder_id) ? e.note.folder_id : null)]
  return [
    {
      table: 'note_folders',
      row: {
        ...e.folder, ...mark, moved_note_ids: e.reassignedNotes.map((n) => n.id),
        moved_to: snap.notes.find((n) => n.id === e.reassignedNotes[0]?.id)?.folder_id ?? null,
      } as unknown as Row['row'],
    },
    ...e.deletedNotes.map((n) => note(n, e.folder.id)),
  ]
}

/** Вызывает insert для каждой записи старой корзины и забывает её, только если всё записалось. */
export async function moveLegacyTrash(userId: string, snap: Snapshot, insert: (r: Row) => Promise<void>): Promise<void> {
  for (const key of [KEY, `${KEY}:${userId}`]) {
    let entries: LegacyEntry[]
    try {
      const parsed = JSON.parse(localStorage.getItem(key) ?? '[]') as unknown
      entries = Array.isArray(parsed) ? (parsed as LegacyEntry[]) : []
    } catch {
      continue
    }
    while (entries.length > 0) {
      const live = new Set(TABLES_WITH_TRASH.flatMap((t) => (snap[t] as { id: string }[]).map((r) => r.id)))
      for (const r of toRows(entries[0], snap)) if (!live.has(r.row.id)) await insert(r)
      entries = entries.slice(1)
      if (entries.length > 0) localStorage.setItem(key, JSON.stringify(entries))
    }
    localStorage.removeItem(key)
  }
}

const TABLES_WITH_TRASH = ['tasks', 'notes', 'note_folders', 'subtasks', 'comments'] as const
