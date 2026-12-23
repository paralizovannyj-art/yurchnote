export const notePath = (noteId: string) => '/notes/' + encodeURIComponent(noteId)

/** Полный адрес заметки, который можно отправить коллеге */
export const noteUrl = (noteId: string) =>
  new URL(import.meta.env.BASE_URL.replace(/\/$/, '') + notePath(noteId), window.location.origin).href

export interface NoteNavState {
  /** Перешли по ссылке или из общего поиска: сбросить поиск в списке и раскрыть папку заметки */
  reveal?: boolean
  /** Открыли из списка: «Назад» на телефоне вернёт к нему */
  fromList?: boolean
}

export const REVEAL: { state: NoteNavState } = { state: { reveal: true } }

export interface NoteCoverPreset {
  id: string
  label: string
  gradient: string
}

export const NOTE_COVER_PRESETS: NoteCoverPreset[] = [
  {
    id: 'preset:cyber',
    label: 'Неон',
    gradient: 'radial-gradient(circle at 18% 30%, rgba(139,92,246,0.92), transparent 55%), radial-gradient(circle at 82% 72%, rgba(236,72,153,0.78), transparent 55%), linear-gradient(135deg, #1b1138 0%, #0f172a 55%, #1e1b4b 100%)',
  },
  {
    id: 'preset:forest',
    label: 'Лес',
    gradient: 'radial-gradient(circle at 22% 35%, rgba(20,184,166,0.85), transparent 55%), radial-gradient(circle at 80% 65%, rgba(34,197,94,0.68), transparent 55%), linear-gradient(135deg, #062825 0%, #0b241d 55%, #11342a 100%)',
  },
  {
    id: 'preset:ruins',
    label: 'Руины',
    gradient: 'radial-gradient(circle at 25% 28%, rgba(245,158,11,0.82), transparent 55%), radial-gradient(circle at 78% 72%, rgba(234,88,12,0.72), transparent 55%), linear-gradient(135deg, #2b180b 0%, #1c1917 55%, #341a10 100%)',
  },
  {
    id: 'preset:cosmos',
    label: 'Космос',
    gradient: 'radial-gradient(circle at 20% 25%, rgba(56,189,248,0.82), transparent 52%), radial-gradient(circle at 75% 65%, rgba(99,102,241,0.82), transparent 56%), linear-gradient(135deg, #071329 0%, #0c1438 55%, #131c4e 100%)',
  },
  {
    id: 'preset:boss',
    label: 'Босс',
    gradient: 'radial-gradient(circle at 24% 32%, rgba(239,68,68,0.86), transparent 54%), radial-gradient(circle at 78% 70%, rgba(168,85,247,0.72), transparent 55%), linear-gradient(135deg, #2a0a14 0%, #18091a 55%, #2d1022 100%)',
  },
  {
    id: 'preset:ice',
    label: 'Лёд',
    gradient: 'radial-gradient(circle at 20% 30%, rgba(125,211,252,0.86), transparent 54%), radial-gradient(circle at 82% 70%, rgba(45,212,191,0.72), transparent 54%), linear-gradient(135deg, #0c233a 0%, #0d2f45 55%, #10374c 100%)',
  },
]

export function resolveNoteCover(coverUrl?: string | null, coverY = 50): {
  kind: 'none' | 'preset' | 'image'
  value: string
  posY: number
} {
  const posY = Math.max(0, Math.min(100, Number.isFinite(coverY) ? coverY : 50))
  const raw = (coverUrl ?? '').trim()
  if (!raw) return { kind: 'none', value: '', posY }
  const preset = NOTE_COVER_PRESETS.find((p) => p.id === raw)
  if (preset) return { kind: 'preset', value: preset.gradient, posY }
  if (raw.startsWith('https://') || raw.startsWith('http://') || raw.startsWith('data:image/')) {
    return { kind: 'image', value: raw, posY }
  }
  return { kind: 'none', value: '', posY }
}
