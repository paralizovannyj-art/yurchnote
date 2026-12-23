import { strToU8, zipSync, type Zippable } from 'fflate'
import { useStore, byPos } from '../store'
import { SOFT_TABLES, TABLES, type Snapshot, type Task } from '../data/types'
import { isMoodboardContent, parseMoodboard } from './moodboard'

const PRIORITY = { low: 'Низкий', medium: 'Средний', high: 'Высокий', urgent: 'Срочно' } as const

/** Имя файла без символов, запрещённых в Windows */
function fileName(raw: string, fallback: string): string {
  const clean = raw.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/[. ]+$/, '')
  if (!clean) return fallback
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? clean + '_' : clean
}

function noteBody(content: string): string {
  if (!isMoodboardContent(content)) return content
  return parseMoodboard(content).items
    .map((it) => `![${it.caption}](${it.src})` + (it.tag ? `\n\n_${it.tag}_` : ''))
    .join('\n\n')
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

/** Собирает архив: data.json со всеми записями (и корзиной), заметки и задачи отдельными файлами Markdown. */
export function buildArchive(s: Snapshot, trash: Partial<Snapshot> = {}): Uint8Array {
  const files: Zippable = {}
  const put = (dir: string, title: string, body: string) => {
    const base = fileName(title, 'Без названия')
    let path = `${dir}/${base}.md`
    // Windows не различает регистр в именах
    const taken = new Set(Object.keys(files).map((k) => k.toLowerCase()))
    for (let i = 2; taken.has(path.toLowerCase()); i++) path = `${dir}/${base} (${i}).md`
    files[path] = strToU8(body)
  }
  for (const n of [...s.notes].sort(byPos)) {
    const folder = s.note_folders.find((f) => f.id === n.folder_id)
    put('Заметки/' + fileName(folder?.name ?? '', 'Без папки'), n.title, `# ${n.title}\n\n${noteBody(n.content)}\n`)
  }
  for (const t of [...s.tasks].sort(byPos)) {
    const column = s.columns.find((c) => c.id === t.column_id)
    put('Задачи/' + fileName(column?.title ?? '', 'Без колонки'), t.title, taskBody(t, s))
  }
  const data = Object.fromEntries(TABLES.map((t) => [t, [...s[t], ...(trash[t] ?? [])]]))
  files['data.json'] = strToU8(JSON.stringify({ exported_at: new Date().toISOString(), ...data }, null, 2))
  return zipSync(files)
}

export function downloadArchive(): void {
  const s = useStore.getState()
  const trash = Object.fromEntries(SOFT_TABLES.map((t) => [t, s.trash[t]])) as Partial<Snapshot>
  const url = URL.createObjectURL(new Blob([buildArchive(s, trash) as BlobPart], { type: 'application/zip' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `yurchnote-${new Date().toISOString().slice(0, 10)}.zip`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
