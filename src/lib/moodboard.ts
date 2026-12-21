export const MOODBOARD_PREFIX = '<!--yurchnote:moodboard-->'

export type MoodboardColumns = 2 | 3 | 4
export type MoodboardFit = 'cover' | 'contain'

export interface MoodboardItem {
  id: string
  src: string
  caption: string
  tag: string
  created_at: string
}

export interface MoodboardData {
  version: 1
  columns: MoodboardColumns
  fit: MoodboardFit
  items: MoodboardItem[]
}

export const MOODBOARD_PRESET_TAGS = ['Локации', 'Персонажи', 'UI', 'Атмосфера', 'Геймплей'] as const

const DEFAULT_DATA: MoodboardData = {
  version: 1,
  columns: 3,
  fit: 'cover',
  items: [],
}

export function isMoodboardContent(content: string): boolean {
  return content.trimStart().startsWith(MOODBOARD_PREFIX)
}

export function serializeMoodboard(data: MoodboardData): string {
  return `${MOODBOARD_PREFIX}\n${JSON.stringify(data)}`
}

export function createEmptyMoodboardContent(): string {
  return serializeMoodboard(DEFAULT_DATA)
}

export function parseMoodboard(content: string): MoodboardData {
  const trimmed = content.trimStart()
  if (!trimmed.startsWith(MOODBOARD_PREFIX)) return { ...DEFAULT_DATA, items: [] }
  const jsonStr = trimmed.slice(MOODBOARD_PREFIX.length).trim()
  if (!jsonStr) return { ...DEFAULT_DATA, items: [] }
  try {
    const raw = JSON.parse(jsonStr) as Partial<MoodboardData>
    const columns: MoodboardColumns = raw.columns === 2 || raw.columns === 3 || raw.columns === 4 ? raw.columns : 3
    const fit: MoodboardFit = raw.fit === 'contain' ? 'contain' : 'cover'
    const items: MoodboardItem[] = Array.isArray(raw.items)
      ? raw.items
          .filter((x): x is MoodboardItem => !!x && typeof x.id === 'string' && typeof x.src === 'string' && x.src.length > 0)
          .map((x) => ({
            id: x.id,
            src: x.src,
            caption: typeof x.caption === 'string' ? x.caption : '',
            tag: typeof x.tag === 'string' ? x.tag : '',
            created_at: typeof x.created_at === 'string' ? x.created_at : new Date().toISOString(),
          }))
      : []
    return { version: 1, columns, fit, items }
  } catch {
    return { ...DEFAULT_DATA, items: [] }
  }
}

export function moodboardSearchText(content: string): string {
  const data = parseMoodboard(content)
  return data.items.map((it) => `${it.caption} ${it.tag}`).join(' ')
}
