import type { Profile } from '../data/types'
import { unescapeMarkdown } from './markdownText'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Находит @Имя. Длинные имена проверяются первыми: «@Анна Мария» не превратится в «@Анна». */
export function mentionRe(names: string[]): RegExp | null {
  const list = [...new Set(names.map((n) => n.trim()).filter(Boolean))].sort((a, b) => b.length - a.length)
  if (list.length === 0) return null
  return new RegExp(`(?<![\\p{L}\\p{N}_@./])@(${list.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_])`, 'giu')
}

export function findMentions(md: string, profiles: Profile[]): string[] {
  const re = mentionRe(profiles.map((p) => p.name))
  if (!re) return []
  const text = unescapeMarkdown(md.replace(/```[\s\S]*?```|`[^`\n]*`/g, ' '))
  const names = new Set(Array.from(text.matchAll(re), (m) => m[1].toLowerCase()))
  return profiles.filter((p) => names.has(p.name.trim().toLowerCase())).map((p) => p.id)
}
