import type { PointerEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CheckCircle2, CheckSquare, Diamond, MessageSquare } from 'lucide-react'
import { useStore } from '../../store'
import { Avatar, LabelChip, prio } from '../../components/ui'
import { openTaskContextMenu, useActiveContextTaskId } from '../../components/TaskContextMenu'
import type { Task } from '../../data/types'

export default function TaskCard({
  task,
  onOpen,
  overlay,
  highlighted,
  dimmed,
}: {
  task: Task
  onOpen: (id: string) => void
  overlay?: boolean
  highlighted?: boolean
  dimmed?: boolean
}) {
  const { profiles, labels, columns, milestones, checkpoints, subtasks, comments } = useStore()
  const justDone = useStore((s) => !overlay && !!s.completedTasks[task.id])
  const activeCtxId = useActiveContextTaskId()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: overlay })

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (overlay) return
    const rect = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`)
  }

  const user = profiles.find((p) => p.id === task.assignee_id)
  const tl = labels.filter((l) => task.label_ids.includes(l.id))
  const finished = columns.find((c) => c.id === task.column_id)?.is_done
  const stage = milestones.find((m) => m.id === task.milestone_id)
  const cp = checkpoints.find((c) => c.id === task.checkpoint_id)
  const subs = subtasks.filter((s) => s.task_id === task.id)
  const doneSubs = subs.filter((s) => s.done).length
  const commentCount = comments.filter((c) => c.task_id === task.id).length
  const p = prio(task.priority)

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ...(highlighted && stage ? { borderColor: stage.color, boxShadow: `0 0 0 1px ${stage.color}55, 0 8px 24px ${stage.color}22` } : {}),
      }}
      className={
        'card' +
        (isDragging ? ' dragging' : '') +
        (overlay ? ' overlay' : '') +
        (highlighted ? ' highlighted' : '') +
        (dimmed ? ' dimmed' : '') +
        (justDone ? ' just-done' : '') +
        (!overlay && activeCtxId === task.id ? ' ctx-active' : '')
      }
      onClick={() => onOpen(task.id)}
      {...attributes}
      {...listeners}
      onPointerMove={handlePointerMove}
      onContextMenu={(e) => {
        if (overlay) return
        e.preventDefault()
        e.stopPropagation()
        openTaskContextMenu(task.id, e.clientX, e.clientY)
      }}
    >
      {justDone && <CheckCircle2 size={14} className="done-burst-icon" aria-hidden />}
      {(tl.length > 0 || stage) && (
        <div className="card-top">
          <div className="card-labels">
            {tl[0] && <LabelChip label={tl[0]} />}
            {tl.length > 1 && <span className="chip-more">+{tl.length - 1}</span>}
          </div>
          {stage && (
            <span className="card-stage" title={cp ? `${stage.title} · ${cp.title}` : stage.title}>
              <span className="dot" style={{ background: stage.color }} />
              {cp ? <><Diamond size={9} />{cp.title}</> : stage.title}
            </span>
          )}
        </div>
      )}

      <div className="card-title" style={finished ? { color: 'var(--muted)' } : undefined}>{task.title}</div>

      <div className="card-meta">
        <span className="meta-item" title={`Приоритет: ${p.label}`}>
          <span className="dot" style={{ background: p.color }} />
          <span>{p.label}</span>
        </span>
        {subs.length > 0 && (
          <span className="meta-item" title={`Подзадачи: ${doneSubs} из ${subs.length}`}>
            <CheckSquare size={12} />
            <span>{doneSubs}/{subs.length}</span>
          </span>
        )}
        {commentCount > 0 && (
          <span className="meta-item" title={`Комментарии: ${commentCount}`}>
            <MessageSquare size={12} />
            <span>{commentCount}</span>
          </span>
        )}
        <span style={{ marginLeft: 'auto' }}><Avatar user={user} size={20} /></span>
      </div>
    </div>
  )
}
