import { api } from '../data'
import { mergeText } from '../lib/merge'
import { TEXT_FIELD, type ChangeEvent, type TextTable } from '../data/types'
import { findRow, PENDING_TTL, type GetState } from './state'

const MAX_SAVE_ATTEMPTS = 8
/** Версия, с которой ни одна запись в базе не совпадёт */
export const UNKNOWN_VERSION = '1970-01-01T00:00:00Z'
// База, Realtime и браузер пишут одно и то же время по-разному
const normVersion = (v: string) => v.replace(' ', 'T').replace(/(\.\d*?)0+(?=\D|$)/, '$1').replace(/\.(?=\D|$)/, '').replace(/(Z|\+00(:?00)?)$/, '')

/** Что известно о тексте в базе: последняя виденная версия и события, которые ещё не учтены */
export type TextSync = {
  text: string
  version: string
  /** Отправленный текст без ответа: если он нашёлся в базе, это наша же запись */
  sent: string | null
  busy: boolean
  /** Версия, до прихода которой все события заведомо устаревшие */
  waitFor: string | null
  skipped: boolean
  seen: string[]
  queue: { text?: string; version: string }[]
}
export type TextRow = { id: string; updated_at: string } & Record<string, unknown>

export const splitKey = (key: string) => key.split(':') as [TextTable, string]

export const newSync = (text: string, version: string): TextSync =>
  ({ text, version, sent: null, busy: false, waitFor: null, skipped: false, seen: [], queue: [] })

/** Тексты заметок и описаний сохраняются отдельно: со сверкой версии и слиянием чужих правок. */
export function createTextSync({ get, apply, track, setUnsaved, scheduleRetry }: {
  get: GetState
  apply: (e: ChangeEvent) => void
  track: <T>(p: Promise<T>) => Promise<T>
  setUnsaved: (key: string, on: boolean) => void
  scheduleRetry: () => void
}) {
  const texts = new Map<string, TextSync>()

  const rememberText = (table: TextTable, row: TextRow) => {
    texts.set(table + ':' + row.id, newSync(String(row[TEXT_FIELD[table]] ?? ''), row.updated_at))
  }

  const currentText = (table: TextTable, id: string): string | undefined => {
    const row = findRow(get(), table, id)
    return row && String(row[TEXT_FIELD[table]] ?? '')
  }

  /** Вливает текст из базы в наш. При конфликте оставляет наш и предлагает взять чужой. */
  const mergeRemote = (key: string, st: TextSync, mine: string, remote: string): string => {
    if (remote === st.sent) return mine
    const merged = mergeText(st.text, mine, remote)
    if (merged !== null) return merged
    const [table, id] = splitKey(key)
    get().toast('Этот текст одновременно изменил другой участник. Ваш вариант сохранён', {
      actionLabel: 'Взять чужой',
      duration: 12000,
      onAction: () => get().patch(table, id, { [TEXT_FIELD[table]]: remote } as never),
    })
    return mine
  }

  const takeRemote = (key: string, st: TextSync, text: string, version: string) => {
    const [table, id] = splitKey(key)
    const mine = currentText(table, id)
    if (mine !== undefined) {
      const next = mergeRemote(key, st, mine, text)
      if (next !== mine) apply({ table, type: 'UPDATE', row: { id, [TEXT_FIELD[table]]: next } })
    }
    st.text = text
    st.version = version
    st.sent = null
  }

  /** Версия получена ответом на запрос: события до неё устарели, их пропускаем. */
  const syncEvents = (key: string, st: TextSync) => {
    const v = normVersion(st.version)
    const at = st.queue.map((e) => normVersion(e.version)).lastIndexOf(v)
    st.waitFor = null
    st.skipped = false
    if (at >= 0) st.queue.splice(0, at + 1)
    else if (!st.seen.includes(v) && api.mode === 'supabase') {
      st.queue = []
      st.waitFor = v
      setTimeout(() => {
        if (texts.get(key) !== st || st.waitFor !== v) return
        st.waitFor = null
        // Нужное событие не пришло, а другие пропущены: сверяемся с базой
        if (st.skipped) void pullText(key)
      }, PENDING_TTL)
    }
  }

  const pullText = async (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy) return
    const [table, id] = splitKey(key)
    st.busy = true
    try {
      const fresh = await track(api.loadText(table, id))
      if (fresh && texts.get(key) === st) {
        takeRemote(key, st, fresh.text, fresh.version)
        syncEvents(key, st)
      }
    } catch { /* при восстановлении связи данные перечитаются целиком */ } finally {
      st.busy = false
    }
    drainText(key)
  }

  const drainText = (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy || st.waitFor) return
    for (const e of st.queue.splice(0)) {
      if (normVersion(e.version) !== normVersion(st.version)) takeRemote(key, st, e.text ?? st.text, e.version)
    }
    const [table, id] = splitKey(key)
    const mine = currentText(table, id)
    if (mine !== undefined && mine !== st.text && !get().unsaved[key]) void saveText(key)
  }

  const onTextEvent = (key: string, text: unknown, version: string) => {
    const st = texts.get(key)
    if (!st) return
    const v = normVersion(version)
    st.seen = [...st.seen.slice(-29), v]
    if (st.waitFor) {
      if (st.waitFor === v) st.waitFor = null
      else st.skipped = true
      return
    }
    // Длинный неизменённый текст база в событие не включает
    st.queue.push({ text: typeof text === 'string' ? text : undefined, version })
    drainText(key)
  }

  /** Записывает текст из хранилища в базу. Если его успели изменить, объединяет правки и пробует снова. */
  const saveText = async (key: string) => {
    const st = texts.get(key)
    if (!st || st.busy) return
    const [table, id] = splitKey(key)
    st.busy = true
    try {
      for (let attempt = 0; ; attempt++) {
        const mine = currentText(table, id)
        if (mine === undefined || mine === st.text) break
        if (attempt >= MAX_SAVE_ATTEMPTS) throw new Error('текст слишком часто меняется')
        st.sent = mine
        const patch = { [TEXT_FIELD[table]]: mine, ...(table === 'notes' ? { updated_by: get().me?.id ?? null } : {}) }
        const version = await track(api.saveText(table, id, patch as never, st.version))
        if (texts.get(key) !== st) return
        if (version) {
          st.text = mine
          st.version = version
          st.sent = null
        } else {
          const fresh = await track(api.loadText(table, id))
          if (texts.get(key) !== st) return
          if (!fresh) throw new Error('запись не найдена в базе')
          takeRemote(key, st, fresh.text, fresh.version)
        }
        syncEvents(key, st)
      }
      setUnsaved(key, false)
    } catch (err) {
      if (texts.get(key) !== st) return
      if (!get().unsaved[key]) get().toast('Не удалось сохранить текст, пробуем ещё раз: ' + (err as Error).message)
      setUnsaved(key, true)
      scheduleRetry()
    } finally {
      st.busy = false
    }
    drainText(key)
  }

  return { texts, rememberText, currentText, mergeRemote, onTextEvent, saveText }
}
