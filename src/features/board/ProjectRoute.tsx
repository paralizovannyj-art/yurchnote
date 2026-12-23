import { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Check, ChevronDown, ChevronUp, Diamond, GripVertical, Pencil, Plus, X } from 'lucide-react'
import { usePick, byPos } from '../../store'
import { plural } from '../../lib/plural'
import { uid } from '../../lib/positions'
import { effectiveTaskStageId } from '../../lib/tasks'
import type { Checkpoint, Milestone, StageStatus } from '../../data/types'

const ROUTE_OPEN_KEY = 'yurchnote-route-open'

const STATUS_LABEL: Record<StageStatus, string> = {
  done: 'Завершён',
  active: 'Текущий',
  upcoming: 'Предстоит',
}

function CheckpointPill({
  cp,
  selected,
  taskCount,
  doneCount,
  isDraggingTask,
  onSelect,
  onToggleDone,
  onDelete,
}: {
  cp: Checkpoint
  selected: boolean
  taskCount: number
  doneCount: number
  isDraggingTask: boolean
  onSelect: () => void
  onToggleDone: () => void
  onDelete: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'drop-cp:' + cp.id, disabled: !isDraggingTask })
  return (
    <div
      ref={setNodeRef}
      className={'cp-chip' + (cp.done ? ' done' : '') + (selected ? ' sel' : '') + (isOver ? ' over' : '')}
      onClick={(e) => { e.stopPropagation(); onSelect() }}
      title={cp.title}
    >
      <button
        type="button"
        className="cp-check"
        onClick={(e) => { e.stopPropagation(); onToggleDone() }}
        title={cp.done ? 'Отметить незавершённой' : 'Отметить выполненной'}
      >
        {cp.done ? <Check size={10} /> : <Diamond size={9} />}
      </button>
      <span className="cp-title">{cp.title}</span>
      {taskCount > 0 && <span className="cp-count">{doneCount}/{taskCount}</span>}
      <button
        type="button"
        className="cp-del"
        onClick={(e) => { e.stopPropagation(); onDelete() }}
        title="Удалить контрольную точку"
      >
        <X size={10} />
      </button>
    </div>
  )
}

function CollapsedStagePill({
  stage,
  index,
  selected,
  totalTasks,
  doneTasks,
  isDraggingTask,
  onSelect,
}: {
  stage: Milestone
  index: number
  selected: boolean
  totalTasks: number
  doneTasks: number
  isDraggingTask: boolean
  onSelect: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'drop-stage-mini:' + stage.id, disabled: !isDraggingTask })
  const pillRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (selected && pillRef.current) {
      pillRef.current.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
  }, [selected])

  return (
    <button
      ref={(el) => {
        pillRef.current = el
        setNodeRef(el)
      }}
      type="button"
      className={'route-mini-pill' + (selected ? ' on' : '') + (isOver ? ' drop-over' : '')}
      style={{ ['--stage-color' as string]: stage.color }}
      onClick={onSelect}
      aria-pressed={selected}
      title={`${stage.title} · ${doneTasks}/${totalTasks}`}
    >
      <span className={'route-mini-orb ' + stage.status}>
        {stage.status === 'done' ? <Check size={9} /> : index + 1}
      </span>
      <span className="route-mini-title">{stage.title}</span>
      <span className="route-mini-count">{doneTasks}/{totalTasks}</span>
    </button>
  )
}

function StageNode({
  stage,
  index,
  selected,
  selectedCpId,
  isDraggingTask,
  totalTasks,
  doneTasks,
  checkpoints,
  taskStatsByCp,
  onSelectStage,
  onSelectCp,
  onEdit,
  onCycleStatus,
}: {
  stage: Milestone
  index: number
  selected: boolean
  selectedCpId: string | null
  isDraggingTask: boolean
  totalTasks: number
  doneTasks: number
  checkpoints: Checkpoint[]
  taskStatsByCp: Map<string, { total: number; done: number }>
  onSelectStage: () => void
  onSelectCp: (cpId: string) => void
  onEdit: () => void
  onCycleStatus: () => void
}) {
  const { add, patch, del } = usePick('add', 'patch', 'del')
  const { attributes, listeners, setNodeRef: setSortRef, transform, transition, isDragging } = useSortable({ id: 'stage:' + stage.id })
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: 'drop-stage:' + stage.id, disabled: !isDraggingTask })
  const nodeRef = useRef<HTMLDivElement | null>(null)
  const [addingCp, setAddingCp] = useState(false)
  const [cpTitle, setCpTitle] = useState('')

  useEffect(() => {
    if (selected && nodeRef.current) {
      nodeRef.current.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
  }, [selected])

  const pct = totalTasks > 0 ? Math.round((doneTasks / totalTasks) * 100) : (stage.status === 'done' ? 100 : 0)

  const submitCp = () => {
    if (!cpTitle.trim()) return
    const pos = checkpoints.length ? Math.max(...checkpoints.map((c) => c.position)) + 1 : 1
    add('checkpoints', {
      id: uid(),
      milestone_id: stage.id,
      title: cpTitle.trim(),
      done: false,
      position: pos,
      created_at: new Date().toISOString(),
    })
    setCpTitle('')
    setAddingCp(false)
  }

  return (
    <div
      ref={(el) => {
        nodeRef.current = el
        setSortRef(el)
      }}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        ['--stage-color' as string]: stage.color,
      }}
      className={
        'stage-node ' + stage.status +
        (selected ? ' selected' : '') +
        (isDragging ? ' dragging' : '') +
        (isOver ? ' drop-over' : '')
      }
      onClick={onSelectStage}
    >
      <div ref={setDropRef} className="stage-drop-inner">
        <div className="stage-top">
          <button
            type="button"
            className={'stage-badge ' + stage.status}
            onClick={(e) => { e.stopPropagation(); onCycleStatus() }}
            title="Нажмите, чтобы переключить статус этапа"
          >
            <span className="stage-orb">
              {stage.status === 'done' ? <Check size={10} /> : index + 1}
            </span>
            <span>{STATUS_LABEL[stage.status]}</span>
          </button>
          <div className="stage-actions" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="icon-btn sm" onClick={onEdit} title="Редактировать этап"><Pencil size={13} /></button>
            <button type="button" className="icon-btn sm drag-handle" title="Переместить этап" {...attributes} {...listeners}><GripVertical size={13} /></button>
          </div>
        </div>

        <div className="stage-title">{stage.title}</div>
        {stage.description && <div className="stage-desc" title={stage.description}>{stage.description}</div>}

        <div className="stage-prog-wrap">
          <div className="stage-prog"><div style={{ width: pct + '%', background: stage.color }} /></div>
          <div className="stage-metrics">
            <span>{pct}%</span>
            <span className="muted">{doneTasks}/{totalTasks} {plural(totalTasks, 'задача', 'задачи', 'задач')}</span>
          </div>
        </div>

        <div className="stage-cps" onClick={(e) => e.stopPropagation()}>
          {checkpoints.map((cp) => {
            const st = taskStatsByCp.get(cp.id) ?? { total: 0, done: 0 }
            return (
              <CheckpointPill
                key={cp.id}
                cp={cp}
                selected={selectedCpId === cp.id}
                taskCount={st.total}
                doneCount={st.done}
                isDraggingTask={isDraggingTask}
                onSelect={() => onSelectCp(cp.id)}
                onToggleDone={() => patch('checkpoints', cp.id, { done: !cp.done })}
                onDelete={() => del('checkpoints', cp.id)}
              />
            )
          })}
          {addingCp ? (
            <div className="cp-form">
              <input
                className="input sm"
                autoFocus
                placeholder="Название точки"
                value={cpTitle}
                onChange={(e) => setCpTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitCp()
                  if (e.key === 'Escape') { setAddingCp(false); setCpTitle('') }
                }}
              />
              <button type="button" className="btn primary sm" onClick={submitCp} disabled={!cpTitle.trim()}>ОК</button>
              <button type="button" className="icon-btn sm" onClick={() => { setAddingCp(false); setCpTitle('') }}><X size={13} /></button>
            </div>
          ) : (
            <button type="button" className="cp-add" onClick={() => setAddingCp(true)}>
              <Plus size={11} />Точка
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default function ProjectRoute({
  activeStageId,
  selectedCpId,
  isDraggingTask,
  onSelectStage,
  onSelectCp,
  onAddStage,
  onEditStage,
}: {
  activeStageId: string | null
  selectedCpId: string | null
  isDraggingTask: boolean
  onSelectStage: (id: string) => void
  onSelectCp: (stageId: string, cpId: string | null) => void
  onAddStage: () => void
  onEditStage: (m: Milestone) => void
}) {
  const { milestones, checkpoints, tasks, columns, patch } = usePick('milestones', 'checkpoints', 'tasks', 'columns', 'patch')
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(ROUTE_OPEN_KEY) !== '1'
    } catch {
      return true
    }
  })
  const toggleCollapsed = () => {
    const next = !collapsed
    setCollapsed(next)
    try { localStorage.setItem(ROUTE_OPEN_KEY, next ? '0' : '1') } catch { /* ignore */ }
  }

  const stages = [...milestones].sort(byPos)
  const doneCols = new Set(columns.filter((c) => c.is_done).map((c) => c.id))
  const totalProjectTasks = tasks.length
  const doneProjectTasks = tasks.filter((t) => doneCols.has(t.column_id)).length
  const totalPct = totalProjectTasks > 0 ? Math.round((doneProjectTasks / totalProjectTasks) * 100) : 0

  const taskStatsByStage = new Map<string, { total: number; done: number }>()
  const taskStatsByCp = new Map<string, { total: number; done: number }>()
  for (const t of tasks) {
    const sid = effectiveTaskStageId(t, stages)
    if (sid) {
      const s = taskStatsByStage.get(sid) ?? { total: 0, done: 0 }
      s.total++
      if (doneCols.has(t.column_id)) s.done++
      taskStatsByStage.set(sid, s)
    }
    if (t.checkpoint_id) {
      const c = taskStatsByCp.get(t.checkpoint_id) ?? { total: 0, done: 0 }
      c.total++
      if (doneCols.has(t.column_id)) c.done++
      taskStatsByCp.set(t.checkpoint_id, c)
    }
  }

  const cycleStatus = (m: Milestone) => {
    const next: StageStatus = m.status === 'upcoming' ? 'active' : m.status === 'active' ? 'done' : 'upcoming'
    if (next === 'active') {
      milestones.filter((x) => x.id !== m.id && x.status === 'active').forEach((x) => patch('milestones', x.id, { status: 'upcoming' }))
    }
    patch('milestones', m.id, { status: next })
  }

  return (
    <section className={'route-panel' + (collapsed ? ' collapsed' : '') + (isDraggingTask ? ' drop-hint' : '')}>
      <div className="route-head">
        {!collapsed && (
          <div className="route-title-group">
            <span className="route-label">Маршрут проекта</span>
            {isDraggingTask && <span className="route-drop-tip">Перетащите на этап, чтобы перенести задачу</span>}
          </div>
        )}

        {collapsed && stages.length > 0 && (
          <div className="route-mini-stages" role="group" aria-label="Этапы проекта">
            {stages.map((m, i) => {
              const st = taskStatsByStage.get(m.id) ?? { total: 0, done: 0 }
              return (
                <CollapsedStagePill
                  key={m.id}
                  stage={m}
                  index={i}
                  selected={activeStageId === m.id}
                  totalTasks={st.total}
                  doneTasks={st.done}
                  isDraggingTask={isDraggingTask}
                  onSelect={() => onSelectStage(m.id)}
                />
              )
            })}
          </div>
        )}

        <div className="route-tools">
          <div className="route-overall" title={`Выполнено ${doneProjectTasks} из ${totalProjectTasks} задач`}>
            <div className="route-overall-bar"><div style={{ width: totalPct + '%' }} /></div>
            <span className="route-overall-pct">{totalPct}%</span>
          </div>
          {(!collapsed || stages.length === 0) && (
            <button type="button" className="btn sm" onClick={onAddStage}><Plus size={13} />Этап</button>
          )}
          <button
            type="button"
            className="icon-btn sm"
            onClick={toggleCollapsed}
            title={collapsed ? 'Показать этапы подробно' : 'Свернуть маршрут'}
            aria-label={collapsed ? 'Показать этапы подробно' : 'Свернуть маршрут'}
            aria-expanded={!collapsed}
          >
            {collapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="route-scroll">
          {stages.length === 0 ? (
            <div className="route-empty muted">
              Этапов маршрута пока нет. <button type="button" className="btn sm" onClick={onAddStage}>Создать первый этап</button>
            </div>
          ) : (
            <SortableContext items={stages.map((s) => 'stage:' + s.id)} strategy={horizontalListSortingStrategy}>
              <div className="route-track">
                {stages.map((m, i) => {
                  const st = taskStatsByStage.get(m.id) ?? { total: 0, done: 0 }
                  const cps = checkpoints.filter((c) => c.milestone_id === m.id).sort(byPos)
                  const nextStage = stages[i + 1]
                  const connClass = m.status === 'upcoming' || nextStage?.status === 'upcoming' ? 'upcoming' : ''
                  return (
                    <div key={m.id} className="route-slot">
                      <StageNode
                        stage={m}
                        index={i}
                        selected={activeStageId === m.id}
                        selectedCpId={selectedCpId}
                        isDraggingTask={isDraggingTask}
                        totalTasks={st.total}
                        doneTasks={st.done}
                        checkpoints={cps}
                        taskStatsByCp={taskStatsByCp}
                        onSelectStage={() => onSelectStage(m.id)}
                        onSelectCp={(cpId) => onSelectCp(m.id, selectedCpId === cpId ? null : cpId)}
                        onEdit={() => onEditStage(m)}
                        onCycleStatus={() => cycleStatus(m)}
                      />
                      {nextStage && (
                        <div className={'stage-connector ' + connClass} aria-hidden>
                          <span className="connector-line" />
                          <span className="connector-dot" />
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </SortableContext>
          )}
        </div>
      )}
    </section>
  )
}
