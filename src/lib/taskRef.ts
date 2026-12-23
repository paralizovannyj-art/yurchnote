/**
 * Ссылка на задачу в тексте: [[task:id|Название]].
 * Старая запись [[Название]] тоже читается: такую задачу ищем по названию.
 */
export interface TaskRef {
  taskId: string
  title: string
}

export function parseTaskRef(raw: string): TaskRef {
  const m = raw.trim().match(/^task:([\w-]+)\|(.*)$/i)
  return m ? { taskId: m[1], title: m[2].trim() } : { taskId: '', title: raw.trim() }
}

export function formatTaskRef({ taskId, title }: TaskRef): string {
  const clean = title.trim()
  if (taskId) return `[[task:${taskId}|${clean.replace(/\[/g, '(').replace(/\]/g, ')') || 'Задача'}]]`
  // Пробел отличает задачу «toc» от маркера оглавления
  if (clean.toLowerCase() === 'toc') return `[[${clean} ]]`
  return clean ? `[[${clean}]]` : ''
}

/** Сначала по номеру, чтобы переименование не рвало ссылку, потом по названию */
export function findTask<T extends { id: string; title: string }>(tasks: T[], ref: TaskRef): T | undefined {
  const lower = ref.title.trim().toLowerCase()
  return (ref.taskId ? tasks.find((t) => t.id === ref.taskId) : undefined)
    ?? (lower ? tasks.find((t) => t.title.trim().toLowerCase() === lower) : undefined)
}
