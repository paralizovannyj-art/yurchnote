// Экранирование спецсимволов Markdown: текст, набранный пользователем, не должен превращаться в разметку.

const PUNCT = '[!-/:-@\\[-`{-~]'
const ESCAPED_RE = new RegExp(`\\\\(${PUNCT})`, 'g')
const PUNCT_CHAR_RE = new RegExp(PUNCT)
const CODE_OR_ESCAPED_RE = new RegExp(`(\`[^\`\\n]+\`)|\\\\(${PUNCT})`, 'g')
const WORD_RE = /[\p{L}\p{N}]/u
// Ссылки [текст](url), картинки и [[вики-ссылки]], введённые вручную, остаются рабочими
const RAW_TOKEN_RE = /(!?\[[^\]\n]*\]\((?:\([^\s()]*\)|[^\s)])+\)|\[\[[^\]\n]+\]\])/g

const PUA_BASE = 0xe000
const PUA_RE = /[\ue021-\ue07e]/g

export function unescapeMarkdown(md: string): string {
  return md.replace(ESCAPED_RE, '$1')
}

/** Прячет экранированные символы, чтобы разбор разметки их не заметил. Код в `…` не трогает. */
export function protectEscapes(md: string): string {
  return md.replace(CODE_OR_ESCAPED_RE, (m, code: string | undefined, ch: string | undefined) =>
    code !== undefined ? m : String.fromCharCode(PUA_BASE + ch!.charCodeAt(0)),
  )
}

export function restoreEscapes(text: string): string {
  return text.replace(PUA_RE, (c) => String.fromCharCode(c.charCodeAt(0) - PUA_BASE))
}

/** Возвращает исходную запись с обратной чертой: для кода, адресов и названий ссылок. */
export function restoreRaw(text: string): string {
  return text.replace(PUA_RE, (c) => '\\' + String.fromCharCode(c.charCodeAt(0) - PUA_BASE))
}

// Список имён совпадает с TEXT_COLORS в textColors.ts
const COLOR_OPEN_RE = /\{(?=(?:gray|red|orange|yellow|green|cyan|blue|purple)\|)/g

export function escapeInlineText(text: string): string {
  return text
    .split(RAW_TOKEN_RE)
    .map((part, i) => {
      if (i % 2 === 1) return part
      return part.replace(/[\\*`~_]/g, (c, off: number, str: string) => {
        const prev = str[off - 1] ?? ''
        const next = str[off + 1] ?? ''
        if (c === '\\') return !next || PUNCT_CHAR_RE.test(next) ? '\\\\' : c
        if (c === '~') return prev === '~' || next === '~' || !prev || !next ? '\\~' : c
        if (c === '_') return WORD_RE.test(prev) && WORD_RE.test(next) ? c : '\\_'
        return '\\' + c
      }).replace(COLOR_OPEN_RE, '\\{')
    })
    .join('')
}

/** Экранирует начало строки, если оно похоже на заголовок, список, цитату, разделитель или старый спойлер. */
export function escapeLineStarts(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+](?=\s|$)|-{2,}\s*$|=+\s*$|:::)/, '$1\\$2')
        .replace(/^(\s*\d+)([.)])(?=\s|$)/, '$1\\$2')
        .replace(/^(\s*)(?=\|?[\s:|-]*-{2,}[\s:|-]*$)(?=.*\|)/, '$1\\'),
    )
    .join('\n')
}

/** Следит за границами блоков кода: возвращает открытый забор или null. */
export function nextFence(open: string | null, line: string): string | null {
  const m = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
  if (!m) return open
  if (!open) return m[1][0] === '`' && m[2].includes('`') ? null : m[1]
  return m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim() ? null : open
}
