import { memo, useMemo, useState, type PointerEvent } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { CheckCircle2, CheckSquare, Diamond, Film, Image, Maximize2, MessageSquare, Play, Volume2 } from 'lucide-react'
import { usePick, useStore } from '../../store'
import { extractTaskMediaSummary } from '../../lib/media'
import { Avatar, LabelChip, prio } from '../../components/ui'
import { openLightbox } from '../../components/ImageLightbox'
import { openTaskContextMenu, useActiveContextTaskId } from '../../components/TaskContextMenu'
import type { Task } from '../../data/types'

export default memo(function TaskCard({
  task,
  onOpen,
  overlay,
  showCovers = true,
  showStage = false,
}: {
  task: Task
  onOpen: (id: string) => void
  overlay?: boolean
  showCovers?: boolean
  showStage?: boolean
}) {
  const { profiles, labels, columns, milestones, checkpoints } = usePick('profiles', 'labels', 'columns', 'milestones', 'checkpoints')
  // Подписываемся на числа, а не на списки: чужие подзадачи и комментарии карточку не касаются
  const subCount = useStore((s) => s.subtasks.reduce((n, x) => n + (x.task_id === task.id ? 1 : 0), 0))
  const doneSubs = useStore((s) => s.subtasks.reduce((n, x) => n + (x.task_id === task.id && x.done ? 1 : 0), 0))
  const commentCount = useStore((s) => s.comments.reduce((n, c) => n + (c.task_id === task.id ? 1 : 0), 0))
  const justDone = useStore((s) => !overlay && !!s.completedTasks[task.id])
  const activeCtxId = useActiveContextTaskId()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: overlay })
  const [failedSrc, setFailedSrc] = useState<string | null>(null)

  const media = useMemo(() => extractTaskMediaSummary(task.description), [task.description])
  const activeCover = showCovers && media.cover && failedSrc !== media.cover.src ? media.cover : null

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
  const p = prio(task.priority)

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={
        'card' +
        (isDragging ? ' dragging' : '') +
        (overlay ? ' overlay' : '') +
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
        if (isDragging && transform) return
        openTaskContextMenu(task.id, e.clientX, e.clientY)
      }}
    >
      {justDone && <CheckCircle2 size={14} className="done-burst-icon" aria-hidden />}

      {activeCover && (
        <div className={'card-cover' + (finished ? ' done' : '')}>
          {activeCover.kind === 'image' ? (
            <img
              src={activeCover.src}
              alt={activeCover.alt || task.title}
              className="card-cover-media"
              loading="lazy"
              draggable={false}
              onError={() => setFailedSrc(activeCover.src)}
            />
          ) : (
            <video
              src={activeCover.src}
              className="card-cover-media"
              preload="metadata"
              muted
              playsInline
              onError={() => setFailedSrc(activeCover.src)}
            />
          )}
          {!overlay && (
            <button
              type="button"
              className="card-cover-zoom"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                openLightbox(activeCover.src, activeCover.alt || task.title)
              }}
              title="Открыть крупно"
              aria-label="Открыть превью крупно"
            >
              <Maximize2 size={12} />
            </button>
          )}
          {(activeCover.kind === 'video' || media.imageCount > 1) && (
            <div className="card-cover-badges">
              {activeCover.kind === 'video' && (
                <span className="card-cover-pill">
                  <Play size={9} />Видео
                </span>
              )}
              {media.imageCount > 1 && (
                <span className="card-cover-pill">+{media.imageCount - 1}</span>
              )}
            </div>
          )}
        </div>
      )}

      {(tl.length > 0 || cp || (showStage && stage)) && (
        <div className="card-top">
          <div className="card-labels">
            {tl[0] && <LabelChip label={tl[0]} />}
            {tl.length > 1 && <span className="chip-more">+{tl.length - 1}</span>}
          </div>
          {!cp && showStage && stage && (
            <span className="card-stage" title={stage.title}>
              <span className="dot" style={{ background: stage.color }} />
              <span>{stage.title}</span>
            </span>
          )}
          {cp && (
            <span className="card-stage" title={stage ? `${stage.title} · ${cp.title}` : cp.title}>
              <Diamond size={9} style={{ color: stage?.color ?? 'var(--accent)', flex: 'none' }} />
              <span>{cp.title}</span>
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
        {subCount > 0 && (
          <span className="meta-item" title={`Подзадачи: ${doneSubs} из ${subCount}`}>
            <CheckSquare size={12} />
            <span>{doneSubs}/{subCount}</span>
          </span>
        )}
        {commentCount > 0 && (
          <span className="meta-item" title={`Комментарии: ${commentCount}`}>
            <MessageSquare size={12} />
            <span>{commentCount}</span>
          </span>
        )}
        {!showCovers && media.imageCount > 0 && (
          <span className="meta-item" title={`Изображения: ${media.imageCount}`}>
            <Image size={12} />
            <span>{media.imageCount}</span>
          </span>
        )}
        {media.videoCount > 0 && activeCover?.kind !== 'video' && (
          <span className="meta-item" title={`Видео: ${media.videoCount}`}>
            <Film size={12} />
            <span>{media.videoCount}</span>
          </span>
        )}
        {media.audioCount > 0 && (
          <span className="meta-item" title={`Аудио: ${media.audioCount}`}>
            <Volume2 size={12} />
            <span>{media.audioCount}</span>
          </span>
        )}
        <span style={{ marginLeft: 'auto' }}><Avatar user={user} size={20} /></span>
      </div>
    </div>
  )
})
