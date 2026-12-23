import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import {
  Check, CornerDownLeft, FilePlus2, Flag, LayoutGrid, Moon, Plus, Search, Sun, X,
} from 'lucide-react'
import { byPos, usePick } from '../store'
import { Avatar, EscGuard, prio } from './ui'
import { createTask, effectiveTaskStageId, requestSwitchBoardStage } from '../lib/tasks'
import { requestOpenNote } from '../lib/notesNav'
import { createEmptyMoodboardContent, isMoodboardContent, moodboardSearchText } from '../lib/moodboard'
import { uid } from '../lib/positions'
import { useTheme } from '../lib/theme'
import { unescapeMarkdown } from '../lib/markdownText'
import { stripNoteSyntax } from '../lib/textColors'

export const OPEN_SPOTLIGHT_EVENT = 'yurchnote-open-spotlight'

export function openSpotlight() {
  window.dispatchEvent(new CustomEvent(OPEN_SPOTLIGHT_EVENT, { detail: { toggle: false } }))
}

export function toggleSpotlight() {
  window.dispatchEvent(new CustomEvent(OPEN_SPOTLIGHT_EVENT, { detail: { toggle: true } }))
}

function stripMarkdown(md: string): string {
  return unescapeMarkdown(stripNoteSyntax(md)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[\[note:[^|\]]+\|([^\]]+)\]\]/gi, '$1')
    .replace(/\[\[note:([^\]]+)\]\]/gi, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/^\s*:::toggle(?:-closed)?\s*/gim, '')
    .replace(/^\s*:::\s*$/gm, '')
    .replace(/^>\s*\[!\w+\]\s*/gim, '')
    .replace(/(?<!\\)[`#>*_~|]+/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function buildSnippet(text: string, query: string): string {
  if (!text) return ''
  if (!query) return text.length > 92 ? text.slice(0, 92).trimEnd() + '…' : text
  const lower = text.toLowerCase()
  const idx = lower.indexOf(query)
  if (idx < 0) return text.length > 92 ? text.slice(0, 92).trimEnd() + '…' : text
  const start = Math.max(0, idx - 32)
  const end = Math.min(text.length, idx + query.length + 58)
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '')
}

type SpotlightSection = 'notes' | 'tasks' | 'actions'

interface SpotlightItem {
  id: string
  section: SpotlightSection
  title: string
  subtitle?: string
  badge?: string
  badgeColor?: string
  icon: React.ReactNode
  trailing?: React.ReactNode
  run: () => void
}

export function SpotlightModal() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const navigate = useNavigate()
  const [theme, toggleTheme] = useTheme()
  const { notes, note_folders, tasks, subtasks, columns, milestones, labels, profiles, add, me } = usePick('notes', 'note_folders', 'tasks', 'subtasks', 'columns', 'milestones', 'labels', 'profiles', 'add', 'me')

  useEffect(() => {
    const onOpen = (e: Event) => {
      const toggle = (e as CustomEvent<{ toggle?: boolean }>).detail?.toggle
      setOpen((prev) => (toggle ? !prev : true))
    }
    window.addEventListener(OPEN_SPOTLIGHT_EVENT, onOpen)
    return () => window.removeEventListener(OPEN_SPOTLIGHT_EVENT, onOpen)
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIdx(0)
    // Сразу, без ожидания кадра: иначе первые буквы после Ctrl+K теряются
    inputRef.current?.focus()
  }, [open])

  const close = () => setOpen(false)

  const items = useMemo<SpotlightItem[]>(() => {
    if (!open) return []
    const q = query.trim().toLowerCase()
    const sortedMilestones = [...milestones].sort(byPos)
    const folderById = new Map(note_folders.map((f) => [f.id, f]))
    const colById = new Map(columns.map((c) => [c.id, c]))
    const stageById = new Map(sortedMilestones.map((m) => [m.id, m]))
    const labelById = new Map(labels.map((l) => [l.id, l]))
    const profileById = new Map(profiles.map((p) => [p.id, p]))
    const subtasksByTask = new Map<string, string[]>()
    for (const s of subtasks) {
      const arr = subtasksByTask.get(s.task_id) ?? []
      arr.push(s.title)
      subtasksByTask.set(s.task_id, arr)
    }

    const createNewNote = (kind: 'doc' | 'moodboard') => {
      const now = new Date().toISOString()
      const id = uid()
      const maxPos = notes.reduce((acc, n) => Math.max(acc, n.position ?? 0), 0)
      const isMb = kind === 'moodboard'
      add('notes', {
        id,
        title: isMb ? 'Новый мудборд' : 'Без названия',
        content: isMb ? createEmptyMoodboardContent() : '',
        icon: isMb ? '🖼️' : '📄',
        folder_id: null,
        pinned: false,
        position: maxPos + 1,
        cover_url: null,
        cover_y: 50,
        updated_by: me?.id ?? null,
        updated_at: now,
        created_at: now,
      })
      requestOpenNote(id)
      navigate({ pathname: '/notes', search: '' })
      close()
    }

    const out: SpotlightItem[] = []

    // 1. Notes & Moodboards
    const matchedNotes = notes
      .map((n) => {
        const isMb = isMoodboardContent(n.content)
        const folder = n.folder_id ? folderById.get(n.folder_id) : undefined
        const bodyText = isMb ? moodboardSearchText(n.content) : stripMarkdown(n.content)
        const titleHit = !q || n.title.toLowerCase().includes(q)
        const folderHit = !!q && (folder?.name ?? '').toLowerCase().includes(q)
        const bodyHit = !!q && bodyText.toLowerCase().includes(q)
        if (!titleHit && !folderHit && !bodyHit) return null
        const score = !q ? (n.pinned ? 2 : 1) : titleHit ? 3 : folderHit ? 2 : 1
        return { n, isMb, folder, bodyText, bodyHit, score }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score || b.n.updated_at.localeCompare(a.n.updated_at))
      .slice(0, q ? 8 : 5)

    for (const { n, isMb, folder, bodyText, bodyHit } of matchedNotes) {
      out.push({
        id: 'note:' + n.id,
        section: 'notes',
        title: n.title,
        subtitle: bodyHit ? buildSnippet(bodyText, q) : (folder?.name ?? (isMb ? 'Мудборд' : 'Без папки')),
        badge: isMb ? 'Мудборд' : folder?.name,
        badgeColor: folder?.color,
        icon: <span className="spotlight-emoji">{n.icon || (isMb ? '🖼️' : '📄')}</span>,
        trailing: isMb ? <LayoutGrid size={13} className="muted" /> : undefined,
        run: () => {
          requestOpenNote(n.id)
          navigate({ pathname: '/notes', search: '' })
          close()
        },
      })
    }

    // 2. Tasks across ALL stages
    const matchedTasks = tasks
      .map((t) => {
        const stageId = effectiveTaskStageId(t, sortedMilestones)
        const stage = stageId ? stageById.get(stageId) : undefined
        const col = colById.get(t.column_id)
        const plainDesc = stripMarkdown(t.description)
        const subs = subtasksByTask.get(t.id) ?? []
        const taskLabels = t.label_ids.map((id) => labelById.get(id)?.name ?? '').join(' ')
        const titleHit = !q || t.title.toLowerCase().includes(q)
        const descHit = !!q && plainDesc.toLowerCase().includes(q)
        const subHit = !!q && subs.some((s) => s.toLowerCase().includes(q))
        const metaHit = !!q && (`${stage?.title ?? ''} ${col?.title ?? ''} ${taskLabels}`).toLowerCase().includes(q)
        if (!titleHit && !descHit && !subHit && !metaHit) return null
        const score = !q ? (col?.is_done ? 0 : 1) : titleHit ? 3 : (descHit || subHit) ? 2 : 1
        return { t, stageId, stage, col, plainDesc, descHit, score }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.score - a.score || b.t.updated_at.localeCompare(a.t.updated_at))
      .slice(0, q ? 8 : 5)

    for (const { t, stageId, stage, col, plainDesc, descHit } of matchedTasks) {
      const isDone = !!col?.is_done
      const p = prio(t.priority)
      const assignee = t.assignee_id ? profileById.get(t.assignee_id) : null
      out.push({
        id: 'task:' + t.id,
        section: 'tasks',
        title: t.title,
        subtitle: descHit ? buildSnippet(plainDesc, q) : (col?.title ?? ''),
        badge: stage?.title,
        badgeColor: stage?.color,
        icon: isDone
          ? <span className="task-ref-check"><Check size={10} /></span>
          : <span className="dot" style={{ background: p.color, width: 8, height: 8 }} />,
        trailing: assignee ? <Avatar user={assignee} size={18} /> : undefined,
        run: () => {
          if (stageId) requestSwitchBoardStage(stageId)
          navigate({ pathname: '/', search: '?task=' + encodeURIComponent(t.id) })
          close()
        },
      })
    }

    // 3. Quick actions
    const actions: Array<{ id: string; title: string; subtitle: string; keywords: string; icon: React.ReactNode; run: () => void }> = [
      {
        id: 'act:new-task',
        title: q ? `Создать задачу «${query.trim()}»` : 'Новая задача',
        subtitle: 'Добавить на доску и открыть',
        keywords: 'новая задача создать task new',
        icon: <Plus size={14} />,
        run: () => {
          const t = createTask(query.trim() || 'Новая задача')
          if (t) {
            const sid = effectiveTaskStageId(t, sortedMilestones)
            if (sid) requestSwitchBoardStage(sid)
            navigate({ pathname: '/', search: '?task=' + encodeURIComponent(t.id) + '&edit=1' })
          }
          close()
        },
      },
      {
        id: 'act:new-note',
        title: 'Новая заметка',
        subtitle: 'Создать страницу диздока',
        keywords: 'новая заметка диздок создать note doc',
        icon: <FilePlus2 size={14} />,
        run: () => createNewNote('doc'),
      },
      {
        id: 'act:new-moodboard',
        title: 'Новый мудборд',
        subtitle: 'Создать галерею референсов',
        keywords: 'новый мудборд референсы галерея moodboard',
        icon: <LayoutGrid size={14} />,
        run: () => createNewNote('moodboard'),
      },
      ...sortedMilestones.map((m) => ({
        id: 'act:stage:' + m.id,
        title: `Этап: ${m.title}`,
        subtitle: 'Открыть задачи этапа на доске',
        keywords: `этап дорожная карта stage roadmap ${m.title.toLowerCase()}`,
        icon: <Flag size={14} style={{ color: m.color }} />,
        run: () => {
          requestSwitchBoardStage(m.id)
          navigate({ pathname: '/', search: '' })
          close()
        },
      })),
      {
        id: 'act:theme',
        title: theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему',
        subtitle: 'Переключить оформление интерфейса',
        keywords: 'тема светлая темная dark light theme',
        icon: theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />,
        run: () => {
          toggleTheme()
          close()
        },
      },
    ]

    for (const a of actions) {
      if (!q || a.id === 'act:new-task' || a.title.toLowerCase().includes(q) || a.keywords.includes(q)) {
        out.push({
          id: a.id,
          section: 'actions',
          title: a.title,
          subtitle: a.subtitle,
          icon: a.icon,
          run: a.run,
        })
      }
    }

    return out
  }, [open, query, notes, note_folders, tasks, subtasks, columns, milestones, labels, profiles, add, me, navigate, theme, toggleTheme])

  useEffect(() => {
    setActiveIdx(0)
  }, [query])

  useEffect(() => {
    if (activeIdx >= items.length && items.length > 0) setActiveIdx(items.length - 1)
  }, [items.length, activeIdx])

  useEffect(() => {
    if (!open) return
    const activeEl = listRef.current?.querySelector<HTMLElement>('.spotlight-item.active')
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [activeIdx, open])

  if (!open) return null

  const firstNotesIdx = items.findIndex((i) => i.section === 'notes')
  const firstTasksIdx = items.findIndex((i) => i.section === 'tasks')
  const firstActionsIdx = items.findIndex((i) => i.section === 'actions')

  return createPortal(
    <div className="spotlight-overlay" onMouseDown={close}>
      <EscGuard onClose={close} />
      <div
        className="spotlight-modal glass"
        role="dialog"
        aria-modal="true"
        aria-label="Поиск Spotlight"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            if (items.length > 0) setActiveIdx((i) => (i + 1) % items.length)
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            if (items.length > 0) setActiveIdx((i) => (i - 1 + items.length) % items.length)
          } else if (e.key === 'Enter' && e.target === inputRef.current) {
            e.preventDefault()
            const chosen = items[activeIdx]
            if (chosen) chosen.run()
          }
        }}
      >
        <div className="spotlight-input-row">
          <Search size={17} className="spotlight-search-ic" />
          <input
            ref={inputRef}
            className="spotlight-input"
            placeholder="Поиск заметок, текста диздока, мудбордов и задач…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" className="icon-btn sm" onClick={() => setQuery('')} title="Очистить">
              <X size={14} />
            </button>
          )}
          <kbd className="spotlight-kbd">Esc</kbd>
        </div>

        <div ref={listRef} className="spotlight-list">
          {items.length === 0 ? (
            <div className="spotlight-empty">Ничего не найдено по запросу «{query}»</div>
          ) : (
            items.map((item, idx) => (
              <div key={item.id}>
                {idx === firstNotesIdx && <div className="spotlight-group">Заметки и мудборды</div>}
                {idx === firstTasksIdx && <div className="spotlight-group">Задачи</div>}
                {idx === firstActionsIdx && <div className="spotlight-group">Быстрые действия</div>}
                <button
                  type="button"
                  className={'spotlight-item' + (idx === activeIdx ? ' active' : '')}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={item.run}
                >
                  <span className="spotlight-ic">{item.icon}</span>
                  <span className="spotlight-meta">
                    <span className="spotlight-title">{item.title}</span>
                    {item.subtitle && <span className="spotlight-sub">{item.subtitle}</span>}
                  </span>
                  {item.badge && (
                    <span
                      className="spotlight-badge"
                      style={item.badgeColor ? { borderColor: item.badgeColor + '55' } : undefined}
                    >
                      {item.badgeColor && <span className="dot" style={{ background: item.badgeColor, width: 6, height: 6 }} />}
                      {item.badge}
                    </span>
                  )}
                  {item.trailing}
                  {idx === activeIdx && <CornerDownLeft size={13} className="spotlight-enter-ic" />}
                </button>
              </div>
            ))
          )}
        </div>

        <div className="spotlight-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> выбор</span>
          <span><kbd>Enter</kbd> открыть</span>
          <span><kbd>Ctrl</kbd>+<kbd>K</kbd> поиск из любого места</span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
