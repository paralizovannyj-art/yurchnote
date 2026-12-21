import { useMemo, useState } from 'react'
import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format, startOfMonth } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Pencil, Plus } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { Avatar, EmptyState, useOpenTask, prio } from '../../components/ui'
import { toDate, fmtShort } from '../../lib/dates'
import MilestoneModal from './MilestoneModal'
import type { Milestone } from '../../data/types'

const PPD = 4 // pixels per day

export default function RoadmapPage() {
  const { milestones, tasks, columns, profiles } = useStore()
  const { open } = useOpenTask()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [editing, setEditing] = useState<Milestone | 'new' | null>(null)

  const dated = useMemo(() => milestones.filter((m) => toDate(m.start_date) && toDate(m.end_date)).sort(byPos), [milestones])
  const undated = milestones.filter((m) => !(toDate(m.start_date) && toDate(m.end_date))).sort(byPos)

  const today = new Date()
  const { start, days, months } = useMemo(() => {
    const starts = [...dated.map((m) => toDate(m.start_date)!), today]
    const ends = [...dated.map((m) => toDate(m.end_date)!), today]
    const s = startOfMonth(addDays(new Date(Math.min(...starts.map(Number))), -7))
    const e = endOfMonth(addDays(new Date(Math.max(...ends.map(Number))), 30))
    const ms: { date: Date; left: number; width: number }[] = []
    for (let d = s; d <= e; d = addMonths(d, 1)) {
      const next = addMonths(d, 1)
      ms.push({ date: d, left: differenceInCalendarDays(d, s) * PPD, width: differenceInCalendarDays(next, d) * PPD })
    }
    return { start: s, days: differenceInCalendarDays(e, s) + 1, months: ms }
  }, [dated])

  const doneCols = new Set(columns.filter((c) => c.is_done).map((c) => c.id))
  const stats = (id: string) => {
    const ts = tasks.filter((t) => t.milestone_id === id)
    return { ts, pct: ts.length ? ts.filter((t) => doneCols.has(t.column_id)).length / ts.length : 0 }
  }
  const x = (d: Date) => differenceInCalendarDays(d, start) * PPD

  return (
    <>
      <div className="page-head">
        <h1>Дорожная карта</h1>
        <button className="btn primary" onClick={() => setEditing('new')}><Plus size={15} />Этап</button>
      </div>
      <div className="page-body">
        {milestones.length === 0 && <EmptyState>Этапов пока нет. Создайте первый, например «Прототип».</EmptyState>}
        {dated.length > 0 && (
          <div className="rm">
            <div className="rm-inner" style={{ width: days * PPD }}>
              <div className="rm-head" style={{ width: days * PPD }}>
                {months.map((m) => <div key={m.left} className="rm-month" style={{ width: m.width }}>{format(m.date, 'LLLL yyyy', { locale: ru })}</div>)}
              </div>
              {months.map((m) => <div key={'g' + m.left} className="rm-grid" style={{ left: m.left }} />)}
              <div className="rm-today" style={{ left: x(today) }} />
              {dated.map((m) => {
                const s = toDate(m.start_date)!, e = toDate(m.end_date)!
                const { ts, pct } = stats(m.id)
                const left = x(s), width = Math.max((differenceInCalendarDays(e, s) + 1) * PPD, 60)
                return (
                  <div key={m.id}>
                    <div className="rm-row">
                      <div className="rm-bar" style={{ left, width, background: m.color }} onClick={() => setExpanded(expanded === m.id ? null : m.id)} title={`${fmtShort(m.start_date)} — ${fmtShort(m.end_date)}`}>
                        <div className="prog" style={{ width: pct * 100 + '%' }} />
                        <span>{m.title}</span>
                        <span style={{ opacity: 0.8, fontWeight: 400 }}>{Math.round(pct * 100)}%</span>
                      </div>
                    </div>
                    {expanded === m.id && (
                      <div className="rm-tasks" style={{ width: 'min(100%, 720px)' }}>
                        <div className="edit-row" style={{ padding: '8px 0' }}>
                          <span className="muted" style={{ flex: 1 }}>{m.description || `${fmtShort(m.start_date)} — ${fmtShort(m.end_date)}`}</span>
                          <button className="btn sm" onClick={() => setEditing(m)}><Pencil size={13} />Изменить</button>
                        </div>
                        {ts.length === 0 && <div className="muted">Нет задач в этом этапе</div>}
                        {ts.map((t) => (
                          <div key={t.id} className="rm-task" onClick={() => open(t.id)}>
                            <span className="dot" style={{ background: prio(t.priority).color }} />
                            <span style={{ flex: 1, textDecoration: doneCols.has(t.column_id) ? 'line-through' : undefined }}>{t.title}</span>
                            <Avatar user={profiles.find((p) => p.id === t.assignee_id)} size={18} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
              <div style={{ height: 24 }} />
            </div>
          </div>
        )}
        {undated.length > 0 && (
          <>
            <div className="section-title">Без дат</div>
            {undated.map((m) => (
              <div key={m.id} className="nodate" onClick={() => setEditing(m)}>
                <span className="dot" style={{ background: m.color }} />
                <span style={{ flex: 1, fontWeight: 500 }}>{m.title}</span>
                <span className="muted">{stats(m.id).ts.length} задач</span>
              </div>
            ))}
          </>
        )}
      </div>
      {editing && <MilestoneModal milestone={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  )
}
