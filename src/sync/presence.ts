import type { Api, Presence, PresenceLink } from '../data/types'

/** Вкладку свернули ненадолго — человек всё ещё в заметке */
const AWAY_AFTER = 30_000
/** Переход между заметками и включение правки отправляем одним сообщением */
const SETTLE = 150

export interface Viewer { user_id: string; editing: boolean }

/** Остальные участники в заметке. Несколько вкладок одного человека — это один человек */
export function viewersOf(list: Presence[], noteId: string, meId: string | undefined): Viewer[] {
  const found = new Map<string, boolean>()
  for (const p of list) {
    if (p.note_id !== noteId || p.user_id === meId) continue
    found.set(p.user_id, !!found.get(p.user_id) || p.editing)
  }
  return [...found].map(([user_id, editing]) => ({ user_id, editing })).sort((a, b) => a.user_id.localeCompare(b.user_id))
}

/** Сообщает остальным, какую заметку открыл участник, и получает то же от них. */
export function createPresence(connect: Api['presence'], onChange: (list: Presence[]) => void) {
  let link: PresenceLink | null = null
  let userId = ''
  let place: { note_id: string | null; editing: boolean } = { note_id: null, editing: false }
  let away = false
  let sent = ''
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let awayTimer: ReturnType<typeof setTimeout> | undefined

  const send = () => {
    if (!link) return
    const next: Presence = { user_id: userId, ...(away ? { note_id: null, editing: false } : place) }
    const key = JSON.stringify(next)
    if (key === sent) return
    sent = key
    link.track(next)
  }
  const sendSoon = () => {
    clearTimeout(settleTimer)
    settleTimer = setTimeout(send, SETTLE)
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      clearTimeout(awayTimer)
      if (document.hidden) awayTimer = setTimeout(() => { away = true; send() }, AWAY_AFTER)
      else { away = false; send() }
    })
  }

  return {
    start(id: string) {
      link?.leave()
      userId = id
      sent = ''
      link = connect(onChange)
      sendSoon()
    },
    stop() {
      clearTimeout(settleTimer)
      link?.leave()
      link = null
      onChange([])
    },
    visit(noteId: string | null, editing: boolean) {
      place = { note_id: noteId, editing }
      sendSoon()
    },
  }
}
