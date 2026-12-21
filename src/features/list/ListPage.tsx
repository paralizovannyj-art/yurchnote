import { useMemo, useState } from 'react'
import { Search, ArrowUp, ArrowDown, Plus } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { Avatar, LabelChip, PriorityBadge, EmptyState, useOpenTask, PRIORITIES } from '../../components/ui'
import { fmtShort, isOverdue } from '../../lib/dates'
import { createTask } from '../../lib/tasks'
import type { Task } from '../../data/types'

type SortKey = 'title' | 'status' | 'assignee' | 'priority' | 'milestone' | 'due'

export default function ListPage() {
  const { tasks, columns, profiles, labels, milestones } = useStore()
  const { open } = useOpenTask()
  const [q, setQ] = useState('')
  const [f, setF] = useState({ assignee: '', priority: '', label: '', milestone: '', status: '' })
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null)
  const [group, setGroup] = useState(false)

  const cols = useMemo(() => [...columns].sort(byPos), [columns])
  const colIdx = (id: string) => cols.findIndex((c) => c.id === id)
  const prioIdx = (p: string) => PRIORITIES.findIndex((x) => x.value === p)

  const rows = useMemo(() => {
    let r = tasks.filter((t) =>
      (!q || (t.title + ' ' + t.description).toLowerCase().includes(q.toLowerCase())) &&
      (!f.assignee || (f.assignee === 'none' ? !t.assignee_id : t.assignee_id === f.assignee)) &&
      (!f.priority || t.priority === f.priority) &&
      (!f.label || t.label_ids.includes(f.label)) &&
      (!f.milestone || t.milestone_id === f.milestone) &&
      (!f.status || t.column_id === f.status))
    const name = (id: string | null, arr: { id: string; name?: string; title?: string }[]) => { const x = arr.find((a) => a.id === id); return x?.name ?? x?.title ?? '' }
    const cmp: Record<SortKey, (a: Task, b: Task) => number> = {
      title: (a, b) => a.title.localeCompare(b.title, 'ru'),
      status: (a, b) => colIdx(a.column_id) - colIdx(b.column_id),
      assignee: (a, b) => name(a.assignee_id, profiles).localeCompare(name(b.assignee_id, profiles), 'ru'),
      priority: (a, b) => prioIdx(b.priority) - prioIdx(a.priority),
      milestone: (a, b) => name(a.milestone_id, milestones).localeCompare(name(b.milestone_id, milestones), 'ru'),
      due: (a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'),
    }
    r = [...r].sort(sort ? (a, b) => cmp[sort.key](a, b) * sort.dir : (a, b) => colIdx(a.column_id) - colIdx(b.column_id) || a.position - b.position)
    return r
  }, [tasks, q, f, sort, profiles, milestones, cols])

  const th = (key: SortKey, label: string) => (
    <th onClick={() => setSort(sort?.key === key ? (sort.dir === 1 ? { key, dir: -1 } : null) : { key, dir: 1 })}>
      {label}{sort?.key === key && (sort.dir === 1 ? <ArrowUp size={12} style={{ marginLeft: 4 }} /> : <ArrowDown size={12} style={{ marginLeft: 4 }} />)}
    </th>
  )

  const renderRow = (t: Task) => {
    const col = columns.find((c) => c.id === t.column_id)
    const user = profiles.find((p) => p.id === t.assignee_id)
    const ms = milestones.find((m) => m.id === t.milestone_id)
    return (
      <tr key={t.id} className="row" onClick={() => open(t.id)}>
        <td style={{ fontWeight: 500 }}>{t.title}</td>
        <td>{col?.title}</td>
        <td><div className="cell-flex"><Avatar user={user} size={20} />{user?.name ?? <span className="muted">—</span>}</div></td>
        <td><PriorityBadge value={t.priority} /></td>
        <td><div className="cell-flex" style={{ flexWrap: 'wrap', gap: 4 }}>{labels.filter((l) => t.label_ids.includes(l.id)).map((l) => <LabelChip key={l.id} label={l} />)}</div></td>
        <td>{ms ? <span className="meta-item"><span className="dot" style={{ background: ms.color }} />{ms.title}</span> : <span className="muted">—</span>}</td>
        <td className={!col?.is_done && isOverdue(t.due_date) ? '' : 'muted'} style={!col?.is_done && isOverdue(t.due_date) ? { color: 'var(--danger)' } : undefined}>{fmtShort(t.due_date) || '—'}</td>
      </tr>
    )
  }

  const sel = (key: keyof typeof f, placeholder: string, options: { value: string; label: string }[]) => (
    <select className="select inline" value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )

  return (
    <>
      <div className="page-head">
        <h1>Список</h1>
        <button className="btn primary" onClick={() => { const t = createTask('Новая задача'); if (t) open(t.id) }}><Plus size={15} />Задача</button>
      </div>
      <div className="toolbar">
        <div className="search"><Search size={14} /><input data-search className="input" placeholder="Поиск ( / )" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {sel('status', 'Все статусы', cols.map((c) => ({ value: c.id, label: c.title })))}
        {sel('assignee', 'Все исполнители', [{ value: 'none', label: 'Не назначен' }, ...profiles.map((p) => ({ value: p.id, label: p.name }))])}
        {sel('priority', 'Любой приоритет', PRIORITIES.map((p) => ({ value: p.value, label: p.label })))}
        {sel('label', 'Все метки', labels.map((l) => ({ value: l.id, label: l.name })))}
        {sel('milestone', 'Все этапы', milestones.map((m) => ({ value: m.id, label: m.title })))}
        <button className={'filter-chip' + (group ? ' on' : '')} onClick={() => setGroup(!group)}>Группировать по статусу</button>
      </div>
      <div className="page-body">
        {rows.length === 0 ? <EmptyState>Задач не найдено</EmptyState> : (
          <div className="glass table-wrap"><table className="table">
            <thead><tr>{th('title', 'Задача')}{th('status', 'Статус')}{th('assignee', 'Исполнитель')}{th('priority', 'Приоритет')}<th style={{ cursor: 'default' }}>Метки</th>{th('milestone', 'Этап')}{th('due', 'Срок')}</tr></thead>
            <tbody>
              {group
                ? cols.map((c) => {
                    const rs = rows.filter((t) => t.column_id === c.id)
                    if (!rs.length) return null
                    return [<tr key={'g' + c.id} className="group-row"><td colSpan={7}>{c.title} <span className="muted">{rs.length}</span></td></tr>, ...rs.map(renderRow)]
                  })
                : rows.map(renderRow)}
            </tbody>
          </table></div>
        )}
      </div>
    </>
  )
}
