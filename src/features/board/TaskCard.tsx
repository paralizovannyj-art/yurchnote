import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CalendarDays, CheckSquare, MessageSquare } from 'lucide-react'
import { useStore } from '../../store'
import { Avatar, LabelChip, prio } from '../../components/ui'
import { fmtShort, isOverdue } from '../../lib/dates'
import type { Task } from '../../data/types'

export default function TaskCard({ task, onOpen, overlay }: { task: Task; onOpen: (id: string) => void; overlay?: boolean }) {
  const { profiles, labels, subtasks, comments, columns } = useStore()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: overlay })
  const subs = subtasks.filter((s) => s.task_id === task.id)
  const done = subs.filter((s) => s.done).length
  const nComments = comments.filter((c) => c.task_id === task.id).length
  const user = profiles.find((p) => p.id === task.assignee_id)
  const tl = labels.filter((l) => task.label_ids.includes(l.id))
  const finished = columns.find((c) => c.id === task.column_id)?.is_done
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={'card' + (isDragging ? ' dragging' : '') + (overlay ? ' overlay' : '')}
      onClick={() => onOpen(task.id)}
      {...attributes}
      {...listeners}
    >
      {tl.length > 0 && <div className="card-labels">{tl.map((l) => <LabelChip key={l.id} label={l} />)}</div>}
      <div className="card-title" style={finished ? { color: 'var(--muted)' } : undefined}>{task.title}</div>
      <div className="card-meta">
        <span className="dot" style={{ background: prio(task.priority).color }} title={prio(task.priority).label} />
        {task.due_date && (
          <span className={'meta-item' + (!finished && isOverdue(task.due_date) ? ' overdue' : '')}><CalendarDays size={13} />{fmtShort(task.due_date)}</span>
        )}
        {subs.length > 0 && <span className="meta-item"><CheckSquare size={13} />{done}/{subs.length}</span>}
        {nComments > 0 && <span className="meta-item"><MessageSquare size={13} />{nComments}</span>}
        <span style={{ marginLeft: 'auto' }}><Avatar user={user} size={20} /></span>
      </div>
    </div>
  )
}
