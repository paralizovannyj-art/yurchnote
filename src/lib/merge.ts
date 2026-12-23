type Hunk = { start: number; end: number; lines: string[] }

const MAX_LCS_CELLS = 4_000_000

/**
 * Объединяет две независимые правки одного текста построчно.
 * Возвращает null, если обе стороны изменили одно и то же место.
 */
export function mergeText(base: string, local: string, remote: string): string | null {
  if (local === remote || remote === base) return local
  if (local === base) return remote
  const b = base.split('\n')
  const l = changes(b, local.split('\n'))
  const r = changes(b, remote.split('\n'))
  const out: string[] = []
  let pos = 0
  let i = 0
  let j = 0
  while (i < l.length || j < r.length) {
    const x = l[i]
    const y = r[j]
    let next: Hunk
    if (x && y && x.start === y.start) {
      // Одинаковая правка с обеих сторон — не конфликт
      if (x.end !== y.end || x.lines.join('\n') !== y.lines.join('\n')) return null
      next = x
      i++
      j++
    } else if (!y || (x && x.start < y.start)) {
      if (y && x.end > y.start) return null
      next = x
      i++
    } else {
      if (x && y.end > x.start) return null
      next = y
      j++
    }
    out.push(...b.slice(pos, next.start), ...next.lines)
    pos = next.end
  }
  out.push(...b.slice(pos))
  return out.join('\n')
}

/** Список изменённых участков base → next. */
function changes(base: string[], next: string[]): Hunk[] {
  let head = 0
  while (head < base.length && head < next.length && base[head] === next[head]) head++
  let endBase = base.length
  let endNext = next.length
  while (endBase > head && endNext > head && base[endBase - 1] === next[endNext - 1]) {
    endBase--
    endNext--
  }
  const n = endBase - head
  const m = endNext - head
  if (n === 0 && m === 0) return []
  if (n === 0 || m === 0 || n * m > MAX_LCS_CELLS) return [{ start: head, end: endBase, lines: next.slice(head, endNext) }]

  // Наибольшая общая подпоследовательность строк: lcs[i][j] для хвостов
  const w = m + 1
  const lcs = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] =
        base[head + i] === next[head + j]
          ? lcs[(i + 1) * w + j + 1] + 1
          : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1])
    }
  }
  const hunks: Hunk[] = []
  let open: Hunk | null = null
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && base[head + i] === next[head + j]) {
      open = null
      i++
      j++
      continue
    }
    if (!open) {
      open = { start: head + i, end: head + i, lines: [] }
      hunks.push(open)
    }
    if (j >= m || (i < n && lcs[(i + 1) * w + j] >= lcs[i * w + j + 1])) {
      i++
      open.end = head + i
    } else {
      open.lines.push(next[head + j])
      j++
    }
  }
  return hunks
}
