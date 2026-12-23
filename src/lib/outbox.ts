import type { TableName, TextTable } from '../data/types'

/** Всё, что ещё не дошло до базы. Хранится в браузере, чтобы пережить закрытие вкладки. */
export interface Outbox {
  inserts: { table: TableName; row: { id: string } & Record<string, unknown> }[]
  /** Последние значения изменённых полей */
  fields: { table: TableName; id: string; patch: Record<string, unknown> }[]
  /** Тексты с версией, от которой их правили: нужны, чтобы слить чужие изменения */
  texts: { table: TextTable; id: string; text: string; base: string; version: string }[]
}

const PREFIX = 'yurchnote-outbox:'
const lockName = (tab: string) => 'yurchnote-tab:' + tab

let tab = ''
let release: (() => void) | null = null

/** Пока вкладка открыта, она держит блокировку, и другие вкладки её очередь не забирают. */
export function openOutbox(): void {
  closeOutbox()
  const own = crypto.randomUUID()
  tab = own
  if (typeof navigator === 'undefined' || !navigator.locks) return
  void navigator.locks.request(lockName(own), () => new Promise<void>((resolve) => {
    // Вкладку могли закрыть раньше, чем выдали блокировку
    if (tab === own) release = resolve
    else resolve()
  }))
}

export function closeOutbox(): void {
  release?.()
  release = null
  tab = ''
}

export function saveOutbox(userId: string, box: Outbox): void {
  if (!tab) return
  const key = PREFIX + userId + ':' + tab
  try {
    if (box.inserts.length + box.fields.length + box.texts.length === 0) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(box))
  } catch {
    // хранилище переполнено: очередь живёт, пока открыта вкладка
  }
}

async function isAbandoned(otherTab: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.locks) return true
  return navigator.locks.request(lockName(otherTab), { ifAvailable: true }, (lock) => lock !== null)
}

/** Очереди закрытых вкладок. Удалять их нужно через drop, когда содержимое уже перенесено в свою. */
export async function abandonedOutboxes(userId: string): Promise<{ box: Outbox; drop: () => void }[]> {
  const prefix = PREFIX + userId + ':'
  const found: { box: Outbox; drop: () => void }[] = []
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    for (const key of keys) {
      if (!key.startsWith(prefix) || key === prefix + tab) continue
      if (!(await isAbandoned(key.slice(prefix.length)))) continue
      const drop = () => localStorage.removeItem(key)
      try {
        const box = JSON.parse(localStorage.getItem(key) ?? '') as Outbox
        if (Array.isArray(box.inserts) && Array.isArray(box.fields) && Array.isArray(box.texts)) found.push({ box, drop })
      } catch {
        drop()
      }
    }
  } catch {
    // хранилище недоступно
  }
  return found
}
