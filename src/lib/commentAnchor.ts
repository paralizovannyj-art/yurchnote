/** Место комментария: цитата и текст вокруг неё. Сама заметка о комментариях ничего не хранит. */
export interface Anchor { quote: string; prefix: string; suffix: string }
export interface Span { start: number; end: number }

const CONTEXT = 32
const MAX_QUOTE = 600
/** Длинная цитата узнаётся и без окружения, короткое слово могло встретиться случайно */
const LONG_QUOTE = 20
const ENOUGH_CONTEXT = 8

/** Картинки, ссылки на задачи и заметки внутри строки занимают в тексте один такой знак */
export const LEAF = '\uFFFC'
const isBlank = (s: string) => !s.split(LEAF).join('').trim()

function trimSpan(text: string, { start, end }: Span): Span | null {
  while (start < end && /\s/.test(text[start])) start++
  while (end > start && /\s/.test(text[end - 1])) end--
  return isBlank(text.slice(start, end)) ? null : { start, end }
}

export function makeAnchor(text: string, span: Span): Anchor | null {
  const s = trimSpan(text, { start: span.start, end: Math.min(span.end, span.start + MAX_QUOTE) })
  return s && {
    quote: text.slice(s.start, s.end),
    prefix: text.slice(Math.max(0, s.start - CONTEXT), s.start),
    suffix: text.slice(s.end, s.end + CONTEXT),
  }
}

function matchBefore(text: string, at: number, prefix: string): number {
  let n = 0
  while (n < prefix.length && text[at - 1 - n] === prefix[prefix.length - 1 - n]) n++
  return n
}
function matchAfter(text: string, at: number, suffix: string): number {
  let n = 0
  while (n < suffix.length && text[at + n] === suffix[n]) n++
  return n
}

export function findAnchor(text: string, a: Anchor): Span | null {
  if (!a.quote) return null
  let best: Span | null = null
  let score = -1
  for (let i = text.indexOf(a.quote); i >= 0; i = text.indexOf(a.quote, i + 1)) {
    const end = i + a.quote.length
    const cur = matchBefore(text, i, a.prefix) + matchAfter(text, end, a.suffix)
    if (cur > score) { best = { start: i, end }; score = cur }
  }
  if (best && (a.quote.length >= LONG_QUOTE || score >= Math.min(ENOUGH_CONTEXT, a.prefix.length + a.suffix.length))) return best

  // Саму цитату поправили: ищем то, что теперь стоит между соседними словами
  const before = a.prefix.slice(-CONTEXT / 2)
  const after = a.suffix.slice(0, CONTEXT / 2)
  if (before.trim().length < 6 || after.trim().length < 6) return null
  const at = text.indexOf(before)
  if (at < 0 || text.indexOf(before, at + 1) >= 0) return null
  const start = at + before.length
  const end = text.indexOf(after, start)
  if (end < 0 || end - start > a.quote.length * 2 + 40) return null
  return trimSpan(text, { start, end })
}

/** Цитата для показа: без служебных знаков и переносов */
export const quoteText = (quote: string) => quote.split(LEAF).join('…').replace(/\s+/g, ' ').trim()
