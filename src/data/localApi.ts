import type { Api, Profile, Snapshot, TableName } from './types'

const DB_KEY = 'planner-demo-db'
const USER_KEY = 'planner-demo-user'

const iso = (offsetDays: number) => {
  const d = new Date(); d.setDate(d.getDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}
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
    { id: 'l3', name: 'Код', color: '#3b82f6' },
    { id: 'l4', name: 'Звук', color: '#f59e0b' },
    { id: 'l5', name: 'Баг', color: '#ef4444' },
  ]
  const milestones = [
    { id: 'm1', title: 'Прототип', description: 'Играбельный прототип основной механики', start_date: iso(-30), end_date: iso(20), color: '#8b5cf6', position: 1, created_at: now() },
    { id: 'm2', title: 'Вертикальный срез', description: 'Один полностью готовый уровень', start_date: iso(21), end_date: iso(90), color: '#3b82f6', position: 2, created_at: now() },
    { id: 'm3', title: 'Альфа', description: '', start_date: iso(91), end_date: iso(180), color: '#14b8a6', position: 3, created_at: now() },
  ]
  type T = [string, string, string, string | null, string | null, string, string[], string | null]
  const tdata: T[] = [
    ['Управление персонажем', 'Бег, прыжок, рывок. Настроить ощущение от управления.', 'c3', 'm1', 'u1', 'high', ['l1', 'l3'], iso(5)],
    ['Скетчи главного героя', 'Три варианта силуэта.', 'c3', 'm1', 'u2', 'medium', ['l2'], iso(3)],
    ['Система здоровья', '', 'c2', 'm1', 'u3', 'medium', ['l3'], iso(10)],
    ['Меню паузы', '', 'c2', 'm1', 'u1', 'low', ['l3'], null],
    ['Персонаж проваливается сквозь пол', 'Воспроизводится на втором уровне.', 'c2', 'm1', 'u3', 'urgent', ['l5'], iso(-1)],
    ['Саундтрек главной темы', 'Референсы в заметках.', 'c1', 'm2', 'u2', 'low', ['l4'], null],
    ['Идея: механика времени', 'Замедление времени при прицеливании.', 'c1', null, null, 'medium', ['l1'], null],
    ['Настроить камеру', '', 'c4', 'm1', 'u1', 'medium', ['l3'], iso(1)],
    ['Структура проекта в репозитории', '', 'c5', 'm1', 'u3', 'medium', ['l3'], iso(-10)],
    ['Выбрать игровой движок', '', 'c5', 'm1', 'u1', 'high', [], iso(-25)],
  ]
  const tasks = tdata.map(([title, description, column_id, milestone_id, assignee_id, priority, label_ids, due_date], i) => ({
    id: `t${i + 1}`, title, description, column_id, milestone_id, assignee_id,
    priority: priority as 'low', label_ids, due_date, position: i + 1,
    created_by: 'u1', created_at: now(), updated_at: now(),
  }))
  const subtasks = [
    { id: 's1', task_id: 't1', title: 'Бег и прыжок', done: true, position: 1 },
    { id: 's2', task_id: 't1', title: 'Рывок', done: false, position: 2 },
    { id: 's3', task_id: 't1', title: 'Койот-тайм', done: false, position: 3 },
  ]
  const comments = [
    { id: 'k1', task_id: 't1', author_id: 'u2', body: 'Прыжок пока слишком «плавающий», надо усилить гравитацию.', created_at: now() },
  ]
  const notes = [
    {
      id: 'n1', title: 'Дизайн-документ', icon: '🎮', pinned: true, updated_by: 'u1', updated_at: now(), created_at: now(),
      content: '# Идея игры\n\nДинамичный платформер с акцентом на **ощущение от управления**.\n\n## Столпы\n\n- Быстрое управление\n- Чистый визуальный стиль\n- Короткие уровни по 2–3 минуты\n',
    },
    {
      id: 'n2', title: 'Референсы', icon: '🔗', pinned: false, updated_by: 'u2', updated_at: now(), created_at: now(),
      content: '- Celeste\n- Super Meat Boy\n- Hollow Knight (атмосфера)\n',
    },
  ]
  return { profiles: users, columns: cols, labels, milestones, tasks, subtasks, comments, notes }
}

function load(): Snapshot {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) return JSON.parse(raw)
  } catch { /* ignore */ }
  const s = seed()
  localStorage.setItem(DB_KEY, JSON.stringify(s))
  return s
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
    async remove(table: TableName, id) {
      const db = load()
      ;(db as unknown as Record<string, { id: string }[]>)[table] = (db[table] as { id: string }[]).filter((r) => r.id !== id)
      if (table === 'tasks') {
        db.subtasks = db.subtasks.filter((s) => s.task_id !== id)
        db.comments = db.comments.filter((c) => c.task_id !== id)
      } else if (table === 'milestones') {
        db.tasks = db.tasks.map((t) => (t.milestone_id === id ? { ...t, milestone_id: null } : t))
      }
      save(db)
    },
    subscribe() { return () => {} },
  }
}
