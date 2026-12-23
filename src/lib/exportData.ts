import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { useStore, byPos } from '../store'
import { SOFT_TABLES, TABLES, type Note, type NoteComment, type Snapshot, type Task } from '../data/types'
import { quoteText } from './commentAnchor'
import { noteMarkdown } from './legacyMoodboard'

const PRIORITY = { low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочно' } as const

/** Имя файла без символов, запрещённых в Windows */
function fileName(raw: string, fallback: string): string {
  const clean = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  if (!clean) return fallback
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? clean + '_' : clean
}

function taskBody(t: Task, s: Snapshot): string {
  const name = (id: string | null) => s.profiles.find((p) => p.id === id)?.name
  const props = [
    ['Этап', s.milestones.find((m) => m.id === t.milestone_id)?.title],
    ['Точка', s.checkpoints.find((c) => c.id === t.checkpoint_id)?.title],
    ['Исполнитель', name(t.assignee_id)],
    ['Приоритет', PRIORITY[t.priority]],
    ['Метки', s.labels.filter((l) => t.label_ids.includes(l.id)).map((l) => l.name).join(', ')],
    ['Связано', s.tasks.filter((x) => t.related_ids.includes(x.id)).map((x) => x.title).join(', ')],
  ].filter((p) => p[1]).map(([k, v]) => `- ${k}: ${v}`)
  const subs = s.subtasks.filter((x) => x.task_id === t.id).sort(byPos).map((x) => `- [${x.done ? 'x' : ' '}] ${x.title}`)
  const comments = s.comments
    .filter((c) => c.task_id === t.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((c) => `**${name(c.author_id) ?? 'Удалённый пользователь'}**, ${c.created_at.slice(0, 16).replace('T', ' ')}\n\n${c.body}`)
  return [
    `# ${t.title}`,
    props.join('\n'),
    t.description,
    subs.length ? '## Подзадачи\n\n' + subs.join('\n') : '',
    comments.length ? '## Комментарии\n\n' + comments.join('\n\n---\n\n') : '',
  ].filter((x) => x.trim()).join('\n\n') + '\n'
}

function noteBody(n: Note, s: Snapshot): string {
  const byTime = (a: NoteComment, b: NoteComment) => a.created_at.localeCompare(b.created_at)
  const line = (c: NoteComment) =>
    `**${s.profiles.find((p) => p.id === c.author_id)?.name ?? 'Удалённый пользователь'}**, ${c.created_at.slice(0, 16).replace('T', ' ')}\n\n${c.body}`
  const all = s.note_comments.filter((c) => c.note_id === n.id).sort(byTime)
  const threads = all.filter((c) => !c.parent_id).map((root) => [
    `> ${quoteText(root.quote)}`,
    ...[root, ...all.filter((c) => c.parent_id === root.id)].map(line),
    root.resolved_at ? 'Решено' : '',
  ].filter(Boolean).join('\n\n'))
  return `# ${n.title}\n\n${noteMarkdown(n.content)}\n` + (threads.length ? '\n## Комментарии\n\n' + threads.join('\n\n---\n\n') + '\n' : '')
}

// Файлы, загруженные в наше хранилище. Чужие ссылки остаются ссылками.
const MEDIA_URL = /https?:\/\/[^\s"'()<>\\]+\/storage\/v1\/object\/public\/media\/[^\s"'()<>\\]+/g
const PARALLEL = 6

async function loadFile(url: string): Promise<Uint8Array> {
  const res = await fetch(url)
  if (!res.ok) throw new Error('HTTP ' + res.status)
  return new Uint8Array(await res.arrayBuffer())
}

export interface Archive {
  /** Части zip-файла по порядку */
  parts: Uint8Array[]
  /** Сколько файлов не удалось скачать: в архиве на них остались ссылки */
  failed: number
}

/** Собирает архив: data.json со всеми записями (и корзиной), заметки и задачи в Markdown и загруженные файлы. */
export async function buildArchive(
  s: Snapshot,
  trash: Partial<Snapshot> = {},
  onProgress: (done: number, total: number) => void = () => {},
  load: (url: string) => Promise<Uint8Array> = loadFile,
): Promise<Archive> {
  const parts: Uint8Array[] = []
  const zip = new Zip((err, chunk) => {
    if (err) throw err
    parts.push(chunk)
  })
  const addText = (path: string, text: string) => {
    const file = new ZipDeflate(path)
    zip.add(file)
    file.push(strToU8(text), true)
  }

  const data = Object.fromEntries(TABLES.map((t) => [t, [...s[t], ...(trash[t] ?? [])]]))
  const json = JSON.stringify({ exported_at: new Date().toISOString(), ...data }, null, 2)
  const urls = [...new Set(json.match(MEDIA_URL))]
  const local = new Map<string, string>()
  let done = 0
  onProgress(0, urls.length)
  const queue = [...urls]
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    for (let url = queue.shift(); url; url = queue.shift()) {
      try {
        const bytes = await load(url)
        const path = 'Файлы/' + fileName(url.split(/[?#]/)[0].split('/').pop() ?? '', 'файл')
        // Фото и видео уже сжаты
        const file = new ZipPassThrough(path)
        zip.add(file)
        file.push(bytes, true)
        local.set(url, path)
      } catch {
        // Останется ссылка
      }
      onProgress(++done, urls.length)
    }
  }))

  const used = new Set<string>()
  const put = (dir: string, title: string, body: string) => {
    const base = fileName(title, 'Без названия')
    let path = `${dir}/${base}.md`
    // Windows не различает регистр в именах
    for (let i = 2; used.has(path.toLowerCase()); i++) path = `${dir}/${base} (${i}).md`
    used.add(path.toLowerCase())
    addText(path, body.replace(MEDIA_URL, (url) => (local.has(url) ? '../../' + local.get(url) : url)))
  }
  for (const n of [...s.notes].sort(byPos)) {
    const folder = s.note_folders.find((f) => f.id === n.folder_id)
    put('Заметки/' + fileName(folder?.name ?? '', 'Без папки'), n.title, noteBody(n, s))
  }
  for (const t of [...s.tasks].sort(byPos)) {
    const column = s.columns.find((c) => c.id === t.column_id)
    put('Задачи/' + fileName(column?.title ?? '', 'Без колонки'), t.title, taskBody(t, s))
  }
  addText('data.json', json)
  zip.end()
  return { parts, failed: urls.length - local.size }
}

/** Скачивает архив и возвращает, сколько файлов в него не попало. */
export async function downloadArchive(onProgress: (done: number, total: number) => void): Promise<number> {
  const s = useStore.getState()
  const trash = Object.fromEntries(SOFT_TABLES.map((t) => [t, s.trash[t]])) as Partial<Snapshot>
  const { parts, failed } = await buildArchive(s, trash, onProgress)
  const url = URL.createObjectURL(new Blob(parts as BlobPart[], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `yurchnote-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return failed
}
