import { resolveMediaFile } from '../lib/media'
import { SaveError, TEXT_FIELD, type Api, type Note, type NoteVersion, type Operations, type Presence, type Profile, type Snapshot, type StageStatus, type TableName } from './types'

const DB_KEY = 'planner-demo-db-v6'
const USER_KEY = 'planner-demo-user'
const VERSIONS_KEY = 'planner-demo-note-versions'

const now = () => new Date().toISOString()

function seed(): Snapshot {
  const users = [
    { id: 'u1', name: 'Алексей', color: '#8b5cf6' },
    { id: 'u2', name: 'Мария', color: '#ec4899' },
    { id: 'u3', name: 'Дима', color: '#14b8a6' },
  ].map((u) => ({ ...u, created_at: now() }))
  const cols = [
    ['c1', 'Идеи', false], ['c2', 'К работе', false], ['c3', 'В процессе', false],
    ['c4', 'Проверка', false], ['c5', 'Готово', true],
  ].map(([id, title, is_done], i) => ({ id: id as string, title: title as string, position: i + 1, is_done: is_done as boolean }))
  const labels = [
    { id: 'l1', name: 'Геймплей', color: '#8b5cf6' },
    { id: 'l2', name: 'Арт', color: '#ec4899' },
    { id: 'l3', name: 'Код', color: '#0a84ff' },
    { id: 'l4', name: 'Звук', color: '#ff9f0a' },
    { id: 'l5', name: 'Баг', color: '#ff453a' },
  ]
  const milestones: Snapshot['milestones'] = [
    { id: 'm1', title: 'Предпродакшн', description: 'Концепт, референсы и базовый диздок', color: '#8b5cf6', position: 1, status: 'done' as StageStatus, created_at: now() },
    { id: 'm2', title: 'Прототип', description: 'Основная механика, управление и тестовый уровень', color: '#0a84ff', position: 2, status: 'active' as StageStatus, created_at: now() },
    { id: 'm3', title: 'Продакшн', description: 'Контент, уровни, арт, враги и саундтрек', color: '#14b8a6', position: 3, status: 'upcoming' as StageStatus, created_at: now() },
    { id: 'm4', title: 'Полировка', description: 'Баланс, оптимизация, эффекты и фикс багов', color: '#ff9f0a', position: 4, status: 'upcoming' as StageStatus, created_at: now() },
    { id: 'm5', title: 'Релиз', description: 'Страница в магазине, трейлер и запуск', color: '#ec4899', position: 5, status: 'upcoming' as StageStatus, created_at: now() },
  ]
  const checkpoints: Snapshot['checkpoints'] = [
    { id: 'cp1', milestone_id: 'm1', title: 'Диздок ядра', done: true, position: 1, created_at: now() },
    { id: 'cp2', milestone_id: 'm2', title: 'Играбельный билд', done: false, position: 1, created_at: now() },
    { id: 'cp3', milestone_id: 'm2', title: 'Внутренний плейтест', done: false, position: 2, created_at: now() },
    { id: 'cp4', milestone_id: 'm3', title: 'Вертикальный срез', done: false, position: 1, created_at: now() },
    { id: 'cp5', milestone_id: 'm5', title: 'Демо в Steam', done: false, position: 1, created_at: now() },
  ]
  type T = [string, string, string, string, string | null, string | null, string, string[], string[]]
  const tdata: T[] = [
    ['Выбрать игровой движок', '', 'c5', 'm1', 'cp1', 'u1', 'high', ['l3'], []],
    ['Структура проекта в репозитории', '', 'c5', 'm1', 'cp1', 'u3', 'medium', ['l3'], []],
    ['Управление персонажем', 'Бег, прыжок, рывок. Настроить ощущение от управления.', 'c3', 'm2', 'cp2', 'u1', 'high', ['l1', 'l3'], ['t4', 't6']],
    ['Скетчи главного героя', 'Три варианта силуэта.', 'c3', 'm2', 'cp2', 'u2', 'medium', ['l2'], ['t3']],
    ['Система здоровья', '', 'c2', 'm2', 'cp3', 'u3', 'medium', ['l3'], []],
    ['Персонаж проваливается сквозь пол', 'Воспроизводится на втором уровне.', 'c2', 'm2', 'cp2', 'u3', 'urgent', ['l5'], ['t3']],
    ['Настроить камеру', '', 'c4', 'm2', 'cp3', 'u1', 'medium', ['l3'], []],
    ['Саундтрек главной темы', 'Референсы в заметках.', 'c1', 'm3', 'cp4', 'u2', 'low', ['l4'], []],
    ['Идея: механика времени', 'Замедление времени при прицеливании.', 'c1', 'm3', null, null, 'medium', ['l1'], []],
    ['Меню паузы и настройки звука', '', 'c2', 'm4', null, 'u1', 'low', ['l3'], []],
  ]
  const tasks = tdata.map(([title, description, column_id, milestone_id, checkpoint_id, assignee_id, priority, label_ids, related_ids], i) => ({
    id: `t${i + 1}`, title, description, column_id, milestone_id, checkpoint_id, assignee_id,
    priority: priority as 'low', label_ids, related_ids, position: i + 1,
    created_by: 'u1', created_at: now(), updated_at: now(),
  }))
  const subtasks = [
    { id: 's1', task_id: 't3', title: 'Бег и прыжок', done: true, position: 1 },
    { id: 's2', task_id: 't3', title: 'Рывок', done: false, position: 2 },
    { id: 's3', task_id: 't3', title: 'Койот-тайм', done: false, position: 3 },
  ]
  const comments = [
    { id: 'k1', task_id: 't3', author_id: 'u2', body: 'Прыжок пока слишком «плавающий», надо усилить гравитацию.', created_at: now() },
  ]
  const note_folders: Snapshot['note_folders'] = [
    { id: 'nf1', name: 'Геймдизайн', icon: '🎮', color: '#8b5cf6', position: 1, created_at: now() },
    { id: 'nf2', name: 'Лор', icon: '📜', color: '#f59e0b', position: 2, created_at: now() },
    { id: 'nf3', name: 'Арт', icon: '🎨', color: '#ec4899', position: 3, created_at: now() },
    { id: 'nf4', name: 'Техчасть', icon: '⚙️', color: '#0a84ff', position: 4, created_at: now() },
  ]
  const notes = [
    {
      id: 'n1', title: 'Дизайн-документ ядра', icon: '🎮', folder_id: 'nf1', pinned: true, position: 1, updated_by: 'u1', updated_at: now(), created_at: now(),
      content: '# Идея игры\n\nДинамичный платформер с акцентом на **ощущение от управления**.\n\n## Чек-лист прототипа\n\n- [x] Выбрать базовую механику движения\n- [ ] Отполировать [[Управление персонажем]]\n- [ ] Сделать тестовый уровень с ловушками\n\n## Связанные задачи\n\nОсновной фокус сейчас на [[Управление персонажем]] и [[Настроить камеру]].\n',
    },
    {
      id: 'n2', title: 'Мир и персонажи', icon: '📜', folder_id: 'nf2', pinned: false, position: 1, updated_by: 'u2', updated_at: now(), created_at: now(),
      content: '# Главный герой\n\nСтранник, умеющий ненадолго замедлять время.\n\n- [ ] Утвердить силуэт — см. [[Скетчи главного героя]]\n- [ ] Прописать 3 ключевых локации\n',
    },
    {
      id: 'n3', title: 'Визуальные референсы', icon: '🎨', folder_id: 'nf3', pinned: false, position: 1, updated_by: 'u2', updated_at: now(), created_at: now(),
      content: '## Палитра и настроение\n\n- Celeste (читаемость силуэта)\n- Hollow Knight (глубина слоёв)\n- [[Скетчи главного героя]]\n',
    },
    {
      id: 'n4', title: 'Архитектура движка', icon: '⚙️', folder_id: 'nf4', pinned: false, position: 1, updated_by: 'u3', updated_at: now(), created_at: now(),
      content: '## Физика и коллизии\n\n- [x] Настроить репозиторий\n- [ ] Починить баг [[Персонаж проваливается сквозь пол]]\n',
    },
  ]
  const note_comments: Snapshot['note_comments'] = [
    {
      id: 'nk1', note_id: 'n1', parent_id: null, author_id: 'u2', body: 'Может, сразу напишем, на какую игру ориентируемся?',
      quote: 'ощущение от управления', prefix: 'Динамичный платформер с акцентом на ', suffix: '.',
      resolved_at: null, resolved_by: null, created_at: now(),
    },
  ]
  const notifications: Snapshot['notifications'] = [
    {
      id: 'nt1', user_id: 'u1', actor_id: 'u2', task_id: 't3', type: 'comment',
      body: 'Прыжок пока слишком «плавающий», надо усилить гравитацию.',
      read: false, created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
    },
    {
      id: 'nt2', user_id: 'u1', actor_id: 'u3', task_id: 't7', type: 'assigned',
      body: '', read: false, created_at: new Date(Date.now() - 47 * 60 * 1000).toISOString(),
    },
  ]
  return { profiles: users, columns: cols, labels, milestones, checkpoints, tasks, subtasks, comments, note_folders, notes, note_comments, notifications }
}

function load(): Snapshot {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Snapshot
      if (!Array.isArray(parsed.notifications)) parsed.notifications = []
      if (!Array.isArray(parsed.note_folders)) parsed.note_folders = []
      if (!Array.isArray(parsed.note_comments)) parsed.note_comments = []
      parsed.notes = (parsed.notes ?? []).map((n, idx) => ({
        ...n,
        position: typeof n.position === 'number' ? n.position : idx + 1,
        cover_url: n.cover_url ?? null,
        cover_y: typeof n.cover_y === 'number' ? n.cover_y : 50,
      }))
      return parsed
    }
  } catch { /* ignore */ }
  const s = seed()
  localStorage.setItem(DB_KEY, JSON.stringify(s))
  return s
}
const loadVersions = (): NoteVersion[] => {
  try { return JSON.parse(localStorage.getItem(VERSIONS_KEY) ?? '[]') as NoteVersion[] } catch { return [] }
}
const addVersion = (v: Omit<NoteVersion, 'id' | 'saved_at'>) => {
  const all = [{ ...v, id: crypto.randomUUID(), saved_at: now() }, ...loadVersions()]
  localStorage.setItem(VERSIONS_KEY, JSON.stringify(all.slice(0, 100)))
}
/** Повторяет триггер save_note_version из базы */
const keepVersion = (old: Note, content: string, author: string | null) => {
  if (!old.content.trim() || old.content === content) return
  const recent = loadVersions().some((v) => v.note_id === old.id && Date.now() - Date.parse(v.saved_at) < 600_000)
  if (recent && old.updated_by === author && content.length * 2 >= old.content.length) return
  addVersion({ note_id: old.id, title: old.title, content: old.content, author_id: old.updated_by, created_at: old.updated_at })
}

/** Повторяет функции базы из supabase/migrations */
const operations: { [K in keyof Operations]: (db: Snapshot, args: Operations[K]) => void } = {
  delete_column(db, { p_column, p_target }) {
    db.tasks = db.tasks.map((t) => (t.column_id === p_column ? { ...t, column_id: p_target } : t))
    db.columns = db.columns.filter((c) => c.id !== p_column)
  },
  delete_milestone(db, { p_milestone, p_target }) {
    db.tasks = db.tasks.map((t) => (t.milestone_id === p_milestone ? { ...t, milestone_id: p_target, checkpoint_id: null } : t))
    db.milestones = db.milestones.filter((m) => m.id !== p_milestone)
    db.checkpoints = db.checkpoints.filter((c) => c.milestone_id !== p_milestone)
  },
  delete_folder(db, { p_folder, p_target, p_with_notes, p_at }) {
    const by = localStorage.getItem(USER_KEY)
    const inside = db.notes.filter((n) => n.folder_id === p_folder && !n.deleted_at).map((n) => n.id)
    db.notes = db.notes.map((n) =>
      !inside.includes(n.id) ? n : p_with_notes ? { ...n, deleted_at: p_at, deleted_by: by } : { ...n, folder_id: p_target })
    db.note_folders = db.note_folders.map((f) =>
      f.id === p_folder ? { ...f, deleted_at: p_at, deleted_by: by, moved_note_ids: p_with_notes ? [] : inside, moved_to: p_with_notes ? null : p_target } : f)
  },
  restore_folder(db, { p_folder }) {
    const f = db.note_folders.find((x) => x.id === p_folder)
    if (!f?.deleted_at) return
    db.notes = db.notes.map((n) =>
      n.folder_id === f.id && n.deleted_at === f.deleted_at ? { ...n, deleted_at: null, deleted_by: null }
        : f.moved_note_ids?.includes(n.id) && (n.folder_id ?? null) === (f.moved_to ?? null) ? { ...n, folder_id: f.id } : n)
    db.note_folders = db.note_folders.map((x) => (x.id === f.id ? { ...x, deleted_at: null, deleted_by: null, moved_note_ids: [], moved_to: null } : x))
  },
  purge_folder(db, { p_folder }) {
    const f = db.note_folders.find((x) => x.id === p_folder)
    if (!f?.deleted_at) return
    db.notes = db.notes.filter((n) => !(n.folder_id === f.id && n.deleted_at === f.deleted_at))
      .map((n) => (n.folder_id === f.id ? { ...n, folder_id: null } : n))
    db.note_folders = db.note_folders.filter((x) => x.id !== f.id)
  },
  purge_trash(db) {
    const gone = new Set(db.tasks.filter((t) => t.deleted_at).map((t) => t.id))
    db.subtasks = db.subtasks.filter((x) => !gone.has(x.task_id))
    db.comments = db.comments.filter((x) => !gone.has(x.task_id))
    db.notifications = db.notifications.filter((x) => !x.task_id || !gone.has(x.task_id))
    db.tasks = db.tasks.filter((t) => !t.deleted_at)
    db.notes = db.notes.filter((n) => !n.deleted_at)
    db.note_folders = db.note_folders.filter((f) => !f.deleted_at)
  },
}

/** Повторяет on delete cascade: вместе с заметкой уходят её комментарии, ответы и события */
const dropOrphans = (db: Snapshot) => {
  const notes = new Set(db.notes.map((n) => n.id))
  const roots = new Set(db.note_comments.filter((c) => !c.parent_id && notes.has(c.note_id)).map((c) => c.id))
  db.note_comments = db.note_comments.filter((c) => roots.has(c.parent_id ?? c.id))
  db.notifications = db.notifications.filter((n) => !n.note_comment_id || roots.has(n.note_comment_id))
}

const save = (s: Snapshot) => localStorage.setItem(DB_KEY, JSON.stringify(s))

export function createLocalApi(): Api {
  return {
    mode: 'demo',
    async getSession() {
      const id = localStorage.getItem(USER_KEY)
      return load().profiles.find((p) => p.id === id) ?? null
    },
    async signIn(email) {
      const db = load()
      const p = db.profiles.find((u) => u.id === email || u.name.toLowerCase() === email.toLowerCase())
      if (!p) throw new Error('Пользователь не найден')
      localStorage.setItem(USER_KEY, p.id)
      return p
    },
    async signOut() { localStorage.removeItem(USER_KEY) },
    demoUsers: () => load().profiles as Profile[],
    async loadAll() { return load() },
    async insert(table, row) {
      const db = load()
      if ((db[table] as { id: string }[]).some((r) => r.id === row.id)) throw new SaveError('duplicate key value', 'duplicate')
      ;(db[table] as unknown[]).push(row)
      save(db)
    },
    async update(table, id, patch) {
      const db = load()
      const arr = db[table] as { id: string }[]
      const i = arr.findIndex((r) => r.id === id)
      if (i >= 0) arr[i] = { ...arr[i], ...patch }
      save(db)
    },
    async saveText(table, id, patch, version) {
      const db = load()
      const arr = db[table] as { id: string; updated_at: string }[]
      const i = arr.findIndex((r) => r.id === id && r.updated_at === version)
      if (i < 0) return null
      const updated_at = new Date().toISOString()
      const next = patch as Partial<Note>
      if (table === 'notes' && next.content !== undefined) keepVersion(arr[i] as Note, next.content, next.updated_by ?? null)
      arr[i] = { ...arr[i], ...patch, updated_at }
      save(db)
      return updated_at
    },
    async loadText(table, id) {
      const row = (load()[table] as { id: string; updated_at: string }[]).find((r) => r.id === id)
      return row ? { text: String((row as unknown as Record<string, unknown>)[TEXT_FIELD[table]]), version: row.updated_at } : null
    },
    async remove(table: TableName, id) {
      const db = load()
      ;(db as unknown as Record<string, { id: string }[]>)[table] = (db[table] as { id: string }[]).filter((r) => r.id !== id)
      if (table === 'tasks') {
        db.subtasks = db.subtasks.filter((s) => s.task_id !== id)
        db.comments = db.comments.filter((c) => c.task_id !== id)
        db.notifications = (db.notifications ?? []).filter((n) => n.task_id !== id)
        db.tasks = db.tasks.map((t) => (t.related_ids.includes(id) ? { ...t, related_ids: t.related_ids.filter((x) => x !== id) } : t))
      } else if (table === 'milestones') {
        const cpIds = new Set(db.checkpoints.filter((c) => c.milestone_id === id).map((c) => c.id))
        db.checkpoints = db.checkpoints.filter((c) => c.milestone_id !== id)
        db.tasks = db.tasks.map((t) => (t.milestone_id === id || (t.checkpoint_id && cpIds.has(t.checkpoint_id)) ? { ...t, milestone_id: t.milestone_id === id ? null : t.milestone_id, checkpoint_id: null } : t))
      } else if (table === 'checkpoints') {
        db.tasks = db.tasks.map((t) => (t.checkpoint_id === id ? { ...t, checkpoint_id: null } : t))
      } else if (table === 'note_folders') {
        db.notes = db.notes.map((n) => (n.folder_id === id ? { ...n, folder_id: null } : n))
      }
      dropOrphans(db)
      save(db)
    },
    async run(op, args) {
      const db = load()
      operations[op](db, args)
      dropOrphans(db)
      save(db)
    },
    async noteVersions(noteId) { return loadVersions().filter((v) => v.note_id === noteId) },
    async addNoteVersion(version) { addVersion(version) },
    async uploadMedia(file) {
      const resolved = resolveMediaFile(file)
      if (!resolved) {
        throw new Error('Поддерживаются фото (PNG, JPG, GIF, WebP, AVIF), видео (MP4, WebM) и звук (MP3, WAV, OGG)')
      }
      const maxDemoBytes = resolved.kind === 'image' ? 10 * 1024 * 1024 : 4 * 1024 * 1024
      if (file.size > maxDemoBytes) {
        throw new Error(resolved.kind === 'image' ? 'Файл больше 10 МБ' : 'В демо-режиме лимит видео и аудио — 4 МБ')
      }
      const readDataUrl = () => new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(new Error('Не удалось прочитать файл'))
        reader.readAsDataURL(file)
      })
      if (resolved.kind !== 'image' || resolved.contentType === 'image/gif') return readDataUrl()
      const dataUrl = await readDataUrl()
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const i = new Image()
          i.onload = () => resolve(i)
          i.onerror = () => reject(new Error('invalid image'))
          i.src = dataUrl
        })
        if (img.width <= 1280) return dataUrl
        const scale = 1280 / img.width
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        if (!ctx) return dataUrl
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/webp', 0.86)
      } catch {
        return dataUrl
      }
    },
    /** Между вкладками одного браузера: можно войти в них разными участниками */
    presence(onChange) {
      const bus = new BroadcastChannel('planner-demo-presence')
      const own = crypto.randomUUID()
      const others = new Map<string, Presence>()
      let mine: Presence | null = null
      const say = (p: Presence | null, hello = false) => bus.postMessage({ from: own, p, hello })
      bus.onmessage = ({ data }: MessageEvent<{ from: string; p: Presence | null; hello: boolean }>) => {
        if (data.p) others.set(data.from, data.p)
        else others.delete(data.from)
        if (data.hello && mine) say(mine)
        onChange([...others.values()])
      }
      const bye = () => say(null)
      window.addEventListener('pagehide', bye)
      say(null, true)
      return {
        track(p) { mine = p; say(p) },
        leave() { window.removeEventListener('pagehide', bye); bye(); bus.close() },
      }
    },
    subscribe() { return () => {} },
  }
}
