import type { Api, Profile, Snapshot, StageStatus, TableName } from './types'

const DB_KEY = 'planner-demo-db-v2'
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
    { id: 'l3', name: 'Код', color: '#0a84ff' },
    { id: 'l4', name: 'Звук', color: '#ff9f0a' },
    { id: 'l5', name: 'Баг', color: '#ff453a' },
  ]
  const milestones: Snapshot['milestones'] = [
    { id: 'm1', title: 'Предпродакшн', description: 'Концепт, референсы и базовый диздок', start_date: iso(-45), end_date: iso(-15), color: '#8b5cf6', position: 1, status: 'done' as StageStatus, created_at: now() },
    { id: 'm2', title: 'Прототип', description: 'Основная механика, управление и тестовый уровень', start_date: iso(-14), end_date: iso(25), color: '#0a84ff', position: 2, status: 'active' as StageStatus, created_at: now() },
    { id: 'm3', title: 'Продакшн', description: 'Контент, уровни, арт, враги и саундтрек', start_date: iso(26), end_date: iso(110), color: '#14b8a6', position: 3, status: 'upcoming' as StageStatus, created_at: now() },
    { id: 'm4', title: 'Полировка', description: 'Баланс, оптимизация, эффекты и фикс багов', start_date: iso(111), end_date: iso(150), color: '#ff9f0a', position: 4, status: 'upcoming' as StageStatus, created_at: now() },
    { id: 'm5', title: 'Релиз', description: 'Страница в магазине, трейлер и запуск', start_date: iso(151), end_date: iso(175), color: '#ec4899', position: 5, status: 'upcoming' as StageStatus, created_at: now() },
  ]
  const checkpoints: Snapshot['checkpoints'] = [
    { id: 'cp1', milestone_id: 'm1', title: 'Диздок ядра', target_date: iso(-20), done: true, position: 1, created_at: now() },
    { id: 'cp2', milestone_id: 'm2', title: 'Играбельный билд', target_date: iso(12), done: false, position: 1, created_at: now() },
    { id: 'cp3', milestone_id: 'm2', title: 'Внутренний плейтест', target_date: iso(22), done: false, position: 2, created_at: now() },
    { id: 'cp4', milestone_id: 'm3', title: 'Вертикальный срез', target_date: iso(65), done: false, position: 1, created_at: now() },
    { id: 'cp5', milestone_id: 'm5', title: 'Демо в Steam', target_date: iso(165), done: false, position: 1, created_at: now() },
  ]
  type T = [string, string, string, string, string | null, string | null, string, string[], string[], string | null]
  const tdata: T[] = [
    ['Выбрать игровой движок', '', 'c5', 'm1', 'cp1', 'u1', 'high', ['l3'], [], iso(-35)],
    ['Структура проекта в репозитории', '', 'c5', 'm1', 'cp1', 'u3', 'medium', ['l3'], [], iso(-20)],
    ['Управление персонажем', 'Бег, прыжок, рывок. Настроить ощущение от управления.', 'c3', 'm2', 'cp2', 'u1', 'high', ['l1', 'l3'], ['t4', 't6'], iso(5)],
    ['Скетчи главного героя', 'Три варианта силуэта.', 'c3', 'm2', 'cp2', 'u2', 'medium', ['l2'], ['t3'], iso(3)],
    ['Система здоровья', '', 'c2', 'm2', 'cp3', 'u3', 'medium', ['l3'], [], iso(10)],
    ['Персонаж проваливается сквозь пол', 'Воспроизводится на втором уровне.', 'c2', 'm2', 'cp2', 'u3', 'urgent', ['l5'], ['t3'], iso(-1)],
    ['Настроить камеру', '', 'c4', 'm2', 'cp3', 'u1', 'medium', ['l3'], [], iso(1)],
    ['Саундтрек главной темы', 'Референсы в заметках.', 'c1', 'm3', 'cp4', 'u2', 'low', ['l4'], [], null],
    ['Идея: механика времени', 'Замедление времени при прицеливании.', 'c1', 'm3', null, null, 'medium', ['l1'], [], null],
    ['Меню паузы и настройки звука', '', 'c2', 'm4', null, 'u1', 'low', ['l3'], [], null],
  ]
  const tasks = tdata.map(([title, description, column_id, milestone_id, checkpoint_id, assignee_id, priority, label_ids, related_ids, due_date], i) => ({
    id: `t${i + 1}`, title, description, column_id, milestone_id, checkpoint_id, assignee_id,
    priority: priority as 'low', label_ids, related_ids, due_date, position: i + 1,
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
  return { profiles: users, columns: cols, labels, milestones, checkpoints, tasks, subtasks, comments, notes }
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
        db.tasks = db.tasks.map((t) => (t.related_ids.includes(id) ? { ...t, related_ids: t.related_ids.filter((x) => x !== id) } : t))
      } else if (table === 'milestones') {
        const cpIds = new Set(db.checkpoints.filter((c) => c.milestone_id === id).map((c) => c.id))
        db.checkpoints = db.checkpoints.filter((c) => c.milestone_id !== id)
        db.tasks = db.tasks.map((t) => (t.milestone_id === id || (t.checkpoint_id && cpIds.has(t.checkpoint_id)) ? { ...t, milestone_id: t.milestone_id === id ? null : t.milestone_id, checkpoint_id: null } : t))
      } else if (table === 'checkpoints') {
        db.tasks = db.tasks.map((t) => (t.checkpoint_id === id ? { ...t, checkpoint_id: null } : t))
      }
      save(db)
    },
    subscribe() { return () => {} },
  }
}
