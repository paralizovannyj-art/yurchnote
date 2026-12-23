import { beforeEach, expect, test, vi } from 'vitest'
import { TABLES, TEXT_FIELD, type ChangeEvent, type TableName } from '../src/data/types'
import { viewersOf } from '../src/sync/presence'
import { memoryStorage } from './memoryStorage'

type Row = { id: string } & Record<string, any>

/** База в памяти, у которой можно оборвать связь */
const server = vi.hoisted(() => ({
  mode: 'ok' as 'ok' | 'offline' | 'lost' | 'reject',
  delay: 0,
  db: {} as Record<string, any[]>,
  ops: [] as string[],
  emit: null as ((e: any) => void) | null,
  present: null as ((list: any[]) => void) | null,
  tracked: [] as any[],
  reconnect: null as (() => void) | null,
  /** Класс из того же экземпляра модулей, что и у хранилища */
  SaveError: null as unknown as typeof import('../src/data/types').SaveError,
}))

vi.mock('../src/data', () => {
  const step = async () => {
    await new Promise((r) => setTimeout(r, server.delay))
    if (server.mode === 'offline') throw new server.SaveError('нет сети', 'offline')
    if (server.mode === 'reject') throw new server.SaveError('нельзя', 'rejected')
  }
  const find = (t: string, id: string) => server.db[t].find((r) => r.id === id)
  const stamp = () => new Date(Date.now()).toISOString()
  const api = {
    mode: 'supabase',
    getSession: async () => server.db.profiles[0],
    signOut: async () => {},
    async loadAll() { await step(); return structuredClone(server.db) },
    async insert(t: TableName, row: Row) {
      const sent = structuredClone(row)
      await step()
      if (find(t, row.id)) throw new server.SaveError('дубль', 'duplicate')
      if (sent.task_id && !find('tasks', sent.task_id)) throw new server.SaveError('нет задачи', 'rejected')
      server.db[t].push(sent)
      server.emit?.({ table: t, type: 'INSERT', row: structuredClone(sent) })
      if (server.mode === 'lost') throw new server.SaveError('ответ потерян', 'offline')
    },
    async update(t: TableName, id: string, patch: object) {
      const sent = structuredClone(patch)
      await step()
      const row = find(t, id)
      if (row) Object.assign(row, sent, t === 'tasks' ? { updated_at: stamp() } : {})
    },
    async saveText(t: 'tasks' | 'notes', id: string, patch: object, version: string) {
      const sent = structuredClone(patch)
      await step()
      const row = find(t, id)
      if (!row || row.updated_at !== version) return null
      return Object.assign(row, sent, { updated_at: stamp() + id }).updated_at
    },
    async loadText(t: 'tasks' | 'notes', id: string) {
      await step()
      const row = find(t, id)
      return row ? { text: row[TEXT_FIELD[t]], version: row.updated_at } : null
    },
    async remove(t: TableName, id: string) { await step(); server.db[t] = server.db[t].filter((r) => r.id !== id) },
    async run(op: string) { await step(); server.ops.push(op) },
    presence(cb: (list: any[]) => void) {
      server.present = cb
      return { track: (p: any) => { server.tracked.push(p) }, leave: () => { server.present = null } }
    },
    subscribe(cb: (e: ChangeEvent) => void, _out: unknown, connected: () => void) {
      server.emit = cb
      server.reconnect = connected
      return () => { server.emit = null }
    },
  }
  return { api }
})

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const RETRY = 9000
const saved = (t: TableName, id: string): Row | undefined => server.db[t].find((r) => r.id === id)

const task = (id: string, extra: object = {}): any => ({
  id, title: id, description: '', column_id: 'c1', milestone_id: null, checkpoint_id: null, assignee_id: null, priority: 'medium',
  label_ids: [], related_ids: [], position: 1, created_by: 'me', created_at: '2026-01-01', updated_at: '2026-01-01', ...extra,
})
const comment = (id: string, task_id: string, body = 'привет'): any => ({ id, task_id, author_id: 'me', body, created_at: '2026-01-01' })
const note = (id: string, extra: object = {}): any => ({
  id, title: id, content: 'один\nдва\nтри', icon: '', folder_id: null, pinned: false, position: 1, updated_by: null, updated_at: '2026-01-01', created_at: '2026-01-01', ...extra,
})

/** Загружает хранилище заново, как после перезагрузки страницы */
async function openApp() {
  vi.resetModules()
  server.SaveError = (await import('../src/data/types')).SaveError
  const { useStore } = await import('../src/store')
  void useStore.getState().init()
  await wait(10)
  return () => useStore.getState()
}

let s: Awaited<ReturnType<typeof openApp>>

beforeEach(async () => {
  vi.useFakeTimers()
  globalThis.localStorage = memoryStorage()
  Object.assign(server, { mode: 'ok', delay: 0, ops: [], tracked: [], present: null, emit: null, db: Object.fromEntries(TABLES.map((t) => [t, []])) })
  server.db.profiles = [{ id: 'me', name: 'Аня' }, { id: 'bob', name: 'Боб' }]
  server.db.columns = [{ id: 'c1', position: 1 }, { id: 'c2', position: 2 }]
  server.db.tasks = [task('t0', { assignee_id: 'bob' })]
  server.db.notes = [note('n1', { folder_id: 'f1' }), note('n2')]
  server.db.note_folders = [{ id: 'f1', name: 'Папка', position: 1 }]
  s = await openApp()
})

test('без связи новые записи остаются на экране и уходят позже вместе с правками', async () => {
  server.mode = 'offline'
  s().add('tasks', task('t1'))
  s().add('comments', comment('k1', 't1'))
  s().patch('tasks', 't1', { column_id: 'c2', assignee_id: 'bob' })
  s().patch('tasks', 't1', { description: 'текст' })
  await wait(20)
  expect(s().comments).toHaveLength(1)
  expect(s().unsent['comments:k1']).toBe(true)
  server.mode = 'ok'
  server.reconnect?.()
  await wait(RETRY)
  expect(saved('tasks', 't1')).toMatchObject({ column_id: 'c2', description: 'текст' })
  expect(saved('comments', 'k1')).toBeTruthy()
  expect(server.db.notifications.map((n) => n.type).sort()).toEqual(['assigned', 'comment'])
  expect(s().unsent).toEqual({})
})

test('ответ потерялся: запись не дублируется, правки не пропадают', async () => {
  server.mode = 'lost'
  s().add('tasks', task('t2'))
  await wait(20)
  s().patch('tasks', 't2', { title: 'новое', description: 'позже' })
  server.mode = 'ok'
  await wait(RETRY)
  expect(server.db.tasks.filter((t) => t.id === 't2')).toHaveLength(1)
  expect(saved('tasks', 't2')).toMatchObject({ title: 'новое', description: 'позже' })
})

test('правка и удаление во время отправки', async () => {
  server.delay = 50
  s().add('tasks', task('t3'))
  s().add('subtasks', { id: 's1', task_id: 't3', title: '', done: false, position: 1 })
  await wait(10)
  s().patch('tasks', 't3', { title: 'другое' })
  s().del('subtasks', 's1')
  await wait(1000)
  expect(saved('tasks', 't3')!.title).toBe('другое')
  expect(saved('subtasks', 's1')).toBeUndefined()
})

test('отказ базы не блокирует очередь и предлагает скопировать текст', async () => {
  server.mode = 'reject'
  s().add('comments', comment('k2', 't0'))
  await wait(20)
  expect(s().comments).toHaveLength(0)
  expect(s().toasts.some((t) => t.actionLabel === 'Скопировать текст')).toBe(true)
  server.mode = 'ok'
  s().add('comments', comment('k3', 't0'))
  await wait(20)
  expect(saved('comments', 'k3')).toBeTruthy()
})

test('правка без связи не откатывается и не затирается чужими событиями', async () => {
  server.mode = 'offline'
  s().patch('tasks', 't0', { column_id: 'c2' })
  await wait(20)
  expect(s().tasks[0].column_id).toBe('c2')
  await wait(16000)
  server.emit?.({ table: 'tasks', type: 'UPDATE', row: { ...saved('tasks', 't0')!, title: 'чужое' } })
  expect(s().tasks[0]).toMatchObject({ column_id: 'c2', title: 'чужое' })
  server.mode = 'ok'
  server.reconnect?.()
  await wait(RETRY)
  expect(saved('tasks', 't0')!.column_id).toBe('c2')
  expect(s().tasks[0].column_id).toBe('c2')
  expect(s().unsent).toEqual({})
})

test('отклонённая правка возвращает прежнее значение', async () => {
  server.mode = 'reject'
  s().patch('tasks', 't0', { priority: 'urgent' })
  await wait(20)
  expect(s().tasks[0].priority).toBe('medium')
})

test('неотправленное переживает закрытие вкладки и сливается с чужими правками', async () => {
  server.mode = 'offline'
  s().add('comments', comment('k4', 't0'))
  s().patch('tasks', 't0', { priority: 'high' })
  s().patch('notes', 'n2', { content: 'один\nдва\nТРИ' })
  await wait(1000)
  server.mode = 'ok'
  Object.assign(saved('notes', 'n2')!, { content: 'ОДИН\nдва\nтри', updated_at: '2026-02-02' })
  server.emit = null
  vi.clearAllTimers()
  // Браузер сам снимает блокировку закрытой вкладки
  ;(await import('../src/lib/outbox')).closeOutbox()

  s = await openApp()
  await wait(RETRY)
  expect(saved('comments', 'k4')).toBeTruthy()
  expect(saved('tasks', 't0')!.priority).toBe('high')
  expect(saved('notes', 'n2')!.content).toBe('ОДИН\nдва\nТРИ')
  expect(s().notes.find((n) => n.id === 'n2')!.content).toBe('ОДИН\nдва\nТРИ')
  await wait(1000)
  expect(localStorage.length).toBe(0)
})

test('одновременные запуски загружают данные один раз', async () => {
  const { api } = await import('../src/data')
  const load = vi.spyOn(api, 'loadAll')
  void s().init()
  void s().init()
  await wait(1000)
  expect(load).toHaveBeenCalledTimes(1)
  expect(s().ready).toBe(true)
})

test('выход из аккаунта не стирает неотправленное', async () => {
  server.mode = 'offline'
  s().add('comments', comment('k5', 't0'))
  await wait(20)
  await s().signOut()
  expect(s().comments).toHaveLength(0)
  server.mode = 'ok'
  void s().init()
  await wait(RETRY)
  expect(saved('comments', 'k5')).toBeTruthy()
})

test('удалённая задача уходит в общую корзину и возвращается', async () => {
  s().del('tasks', 't0')
  await wait(20)
  expect(s().tasks).toHaveLength(0)
  expect(s().trash.tasks).toHaveLength(1)
  expect(saved('tasks', 't0')).toMatchObject({ deleted_by: 'me' })
  // Коллега вернул её у себя
  server.emit?.({ table: 'tasks', type: 'UPDATE', row: { ...saved('tasks', 't0')!, deleted_at: null } })
  await wait(16000)
  server.emit?.({ table: 'tasks', type: 'UPDATE', row: { ...saved('tasks', 't0')!, deleted_at: null } })
  expect(s().tasks).toHaveLength(1)
  expect(s().trash.tasks).toHaveLength(0)
})

test('папка с заметками: корзина, возврат и откат при ошибке', async () => {
  s().deleteFolderWithNotes('f1')
  expect(s().notes.map((n) => n.id)).toEqual(['n2'])
  await wait(20)
  s().restoreTrash('note_folders', 'f1')
  await wait(20)
  expect(s().notes).toHaveLength(2)
  expect(server.ops).toEqual(['delete_folder', 'restore_folder'])

  server.mode = 'reject'
  s().deleteFolderMoveNotes('f1', null)
  await wait(20)
  expect(s().note_folders).toHaveLength(1)
  expect(s().notes.find((n) => n.id === 'n1')!.folder_id).toBe('f1')
})

test('восстановленная папка не забирает переложенные заметки', async () => {
  s().deleteFolderMoveNotes('f1', null)
  await wait(20)
  s().patch('notes', 'n1', { folder_id: 'другая' })
  await wait(20)
  s().restoreTrash('note_folders', 'f1')
  await wait(20)
  expect(s().notes.find((n) => n.id === 'n1')!.folder_id).toBe('другая')
})

test('удаление колонки при ошибке полностью откатывается', async () => {
  server.mode = 'offline'
  s().deleteColumnMoveTasks('c1', 'c2')
  expect(s().tasks[0].column_id).toBe('c2')
  await wait(20)
  expect(s().tasks[0].column_id).toBe('c1')
  expect(s().columns).toHaveLength(2)
})

test('упомянутый получает одно уведомление', async () => {
  s().add('comments', comment('k6', 't0', '@Боб, посмотри'))
  await wait(20)
  expect(server.db.notifications.map((n) => [n.user_id, n.type])).toEqual([['bob', 'mention']])
})

test('старая корзина из браузера переезжает в общую', async () => {
  localStorage.setItem('yurchnote-trash-v1:me', JSON.stringify([
    { kind: 'task', deletedAt: '2026-01-05', task: task('old', { due_date: null, column_id: 'нет такой' }), subtasks: [], comments: [comment('ok', 'old')] },
    { kind: 'folder', deletedAt: '2026-01-06', folder: { id: 'f9', name: 'x', position: 1 }, reassignedNotes: [], deletedNotes: [note('n9', { folder: 'x' })] },
  ]))
  s = await openApp()
  await wait(50)
  expect(saved('tasks', 'old')).toMatchObject({ deleted_at: '2026-01-05', column_id: 'c1' })
  expect(saved('tasks', 'old')).not.toHaveProperty('due_date')
  expect(saved('notes', 'n9')).toMatchObject({ folder_id: 'f9', deleted_at: '2026-01-06' })
  expect(s().trash.tasks.map((t) => t.id)).toEqual(['old'])
  expect(localStorage.getItem('yurchnote-trash-v1:me')).toBeNull()
})

test('комментарий к заметке: уведомления участникам, удаление вместе с ответами', async () => {
  const nc = (id: string, parent_id: string | null, author_id: string, body = 'текст'): any => ({
    id, note_id: 'n1', parent_id, author_id, body, quote: 'два', prefix: '', suffix: '', resolved_at: null, resolved_by: null, created_at: '2026-01-01',
  })
  server.db.profiles.push({ id: 'cat', name: 'Катя' })
  server.db.note_comments = [nc('r1', null, 'bob')]
  s = await openApp()
  s().add('note_comments', nc('a1', 'r1', 'me', 'готово, @Катя'))
  await wait(20)
  expect(server.db.notifications.map((n) => [n.user_id, n.type, n.task_id, n.note_comment_id]).sort())
    .toEqual([['bob', 'comment', null, 'r1'], ['cat', 'mention', null, 'r1']])

  // Новое обсуждение видит последний редактор заметки
  server.db.notifications = []
  s().patch('notes', 'n2', { updated_by: 'bob' })
  s().add('note_comments', { ...nc('r2', null, 'me'), note_id: 'n2' })
  await wait(20)
  expect(server.db.notifications.map((n) => [n.user_id, n.note_comment_id])).toEqual([['bob', 'r2']])

  server.emit?.({ table: 'note_comments', type: 'DELETE', row: { id: 'r1' } })
  expect(s().note_comments.map((c) => c.id)).toEqual(['r2'])
  server.emit?.({ table: 'notes', type: 'DELETE', row: { id: 'n2' } })
  expect(s().note_comments).toEqual([])
})

test('присутствие: видно остальных в той же заметке, быстрые переходы уходят одним сообщением', async () => {
  await wait(200)
  server.tracked = []
  s().visitNote('n1', false)
  s().visitNote(null, false)
  s().visitNote('n2', true)
  await wait(200)
  expect(server.tracked).toEqual([{ user_id: 'me', note_id: 'n2', editing: true }])

  server.present?.([
    { user_id: 'me', note_id: 'n2', editing: true },
    { user_id: 'bob', note_id: 'n2', editing: false },
    { user_id: 'bob', note_id: 'n2', editing: true },
    { user_id: 'cat', note_id: 'n1', editing: false },
  ])
  expect(viewersOf(s().presence, 'n2', 'me')).toEqual([{ user_id: 'bob', editing: true }])

  await s().signOut()
  expect(server.present).toBeNull()
  expect(s().presence).toEqual([])
})
