/**
 * Приводит введённый адрес к виду, который умеет хранить заметка (http, https, mailto, tel).
 * null — это не адрес.
 */
export function normalizeHref(input: string): string | null {
  const raw = input.trim()
  if (!raw || /\s/.test(raw)) return null
  const known = raw.match(/^(https?:\/\/|mailto:|tel:)(.+)$/i)
  if (known) return isValid(known[1].toLowerCase() + known[2])
  if (/^[^\s@/:]+@[^\s@/:]+\.[^\s@/:]+$/.test(raw)) return 'mailto:' + raw
  // «site.ru:8080» — это порт, а «javascript:…» — чужая схема
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(raw)) return null
  if (!/^(localhost|[^\s/:?#]+\.[^\s/:?#.]+)(?=[/:?#]|$)/i.test(raw)) return null
  return isValid('https://' + raw)
}

function isValid(url: string): string | null {
  try {
    new URL(url)
    return url
  } catch {
    return null
  }
}
