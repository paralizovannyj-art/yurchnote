import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, DragOverlay, PointerSensor, closestCenter, closestCorners, pointerWithin,
  useSensor, useSensors, useDroppable, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { Eye, EyeOff, Plus, Search } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { posBetween } from '../../lib/positions'
import { createTask, defaultMilestoneId } from '../../lib/tasks'
import { Avatar, EmptyState, PRIORITIES, useOpenTask } from '../../components/ui'
import MilestoneModal from './MilestoneModal'
import ProjectRoute, { type RouteFilterMode } from './ProjectRoute'
import TaskCard from './TaskCard'
import type { Column as Col, Milestone, Priority, Task } from '../../data/types'

const COL_DOTS = ['#8e8e93', '#0a84ff', '#ff9f0a', '#af52de', '#30d158']

function Column({
  col,
  colIndex,
  tasks,
  hiddenDoneCount,
  hideDone,
  onShowDone,
  onOpen,
  defaults,
  highlightMatch,
  isOverCol,
}: {
  col: Col
  colIndex: number
  tasks: Task[]
  hiddenDoneCount: number
  hideDone: boolean
  onShowDone: () => void
  onOpen: (id: string) => void
  defaults: Partial<Task>
  highlightMatch: ((t: Task) => 'match' | 'dim' | null)
  isOverCol?: boolean
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'col:' + col.id })
  const donePulse = useStore((s) => col.is_done && !!s.completedCols[col.id])
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const cancelRef = useRef(false)
  const dotColor = col.is_done ? '#30d158' : COL_DOTS[colIndex % COL_DOTS.length]

  const submit = () => {
    if (title.trim()) createTask(title, col.id, defaults)
    setTitle('')
  }

  return (
    <div className={'col' + (col.is_done ? ' col-done' : '') + (donePulse ? ' done-pulse' : '') + (isOver || isOverCol ? ' over' : '')}>
      <div className="col-head">
        <span className="dot" style={{ background: dotColor }} />
        <span className="col-title">{col.title}</span>
        <span className="col-count">{hideDone && col.is_done ? hiddenDoneCount : tasks.length}</span>
        <button
          type="button"
          className="icon-btn sm col-plus"
          onClick={() => setAdding(true)}
          title={`Добавить задачу в «${col.title}»`}
          aria-label={`Добавить задачу в ${col.title}`}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="col-body" ref={setNodeRef}>
        {hideDone && col.is_done ? (
          <div className="col-hidden-done">
            <span>{hiddenDoneCount > 0 ? `Скрыто готовых: ${hiddenDoneCount}` : 'Завершённых задач нет'}</span>
            {hiddenDoneCount > 0 && (
              <button type="button" className="btn sm" onClick={onShowDone}>Показать</button>
            )}
          </div>
        ) : (
          <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            {tasks.map((t) => {
              const hl = highlightMatch(t)
              return (
                <TaskCard
                  key={t.id}
                  task={t}
                  onOpen={onOpen}
                  highlighted={hl === 'match'}
                  dimmed={hl === 'dim'}
                />
              )
            })}
          </SortableContext>
        )}
      </div>
      {adding ? (
        <input
          className="input add-input"
          autoFocus
          placeholder="Название задачи, Enter"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') { cancelRef.current = true; setTitle(''); setAdding(false) }
          }}
          onBlur={() => {
            if (cancelRef.current) { cancelRef.current = false; return }
            submit()
            setAdding(false)
          }}
        />
      ) : (
        <button type="button" className="add-task" onClick={() => setAdding(true)}>
          <Plus size={15} />Добавить задачу
        </button>
      )}
    </div>
  )
}

export default function BoardPage() {
  const { columns, tasks, profiles, milestones, checkpoints, patch, toast } = useStore()
  const { open } = useOpenTask()

  const [q, setQ] = useState('')
  const [selectedStageId, setSelectedStageId] = useState<string | null>(null)
  const [selectedCpId, setSelectedCpId] = useState<string | null>(null)
  const [routeMode, setRouteMode] = useState<RouteFilterMode>('filter')
  const [assignee, setAssignee] = useState('')
  const [priority, setPriority] = useState<'' | Priority>('')
  const [hideDone, setHideDone] = useState(false)
  const [editingStage, setEditingStage] = useState<Milestone | 'new' | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overColId, setOverColId] = useState<string | null>(null)

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const cols = useMemo(() => [...columns].sort(byPos), [columns])
  const stages = useMemo(() => [...milestones].sort(byPos), [milestones])

  useEffect(() => {
    if (selectedStageId && !milestones.some((m) => m.id === selectedStageId)) {
      setSelectedStageId(null)
      setSelectedCpId(null)
    } else if (selectedCpId && !checkpoints.some((c) => c.id === selectedCpId)) {
      setSelectedCpId(null)
    }
  }, [milestones, checkpoints, selectedStageId, selectedCpId])

  const isDraggingStage = !!dragId && dragId.startsWith('stage:')
  const isDraggingTask = !!dragId && !isDraggingStage
  const dragTask = isDraggingTask ? tasks.find((t) => t.id === dragId) : undefined
  const dragStage = isDraggingStage ? milestones.find((m) => m.id === dragId.slice(6)) : undefined

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const activeId = String(args.active.id)
    if (activeId.startsWith('stage:')) {
      const stageContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('stage:'))
      return closestCenter({ ...args, droppableContainers: stageContainers })
    }
    const routeContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return id.startsWith('drop-cp:') || id.startsWith('drop-stage:')
    })
    const routeHits = pointerWithin({ ...args, droppableContainers: routeContainers })
    if (routeHits.length > 0) {
      const cpHit = routeHits.find((h) => String(h.id).startsWith('drop-cp:'))
      return cpHit ? [cpHit] : [routeHits[0]]
    }
    const boardContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return !id.startsWith('stage:') && !id.startsWith('drop-stage:') && !id.startsWith('drop-cp:')
    })
    return closestCorners({ ...args, droppableContainers: boardContainers })
  }, [])

  const matchesStageSelection = useCallback((t: Task) => {
    if (selectedCpId) return t.checkpoint_id === selectedCpId
    if (selectedStageId) return t.milestone_id === selectedStageId
    return true
  }, [selectedStageId, selectedCpId])

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return tasks.filter((t) =>
      (!query || (t.title + ' ' + t.description).toLowerCase().includes(query)) &&
      (!assignee || (assignee === 'none' ? !t.assignee_id : t.assignee_id === assignee)) &&
      (!priority || t.priority === priority) &&
      (routeMode === 'highlight' || matchesStageSelection(t)),
    )
  }, [tasks, q, assignee, priority, routeMode, matchesStageSelection])

  const byCol = (id: string) => filtered.filter((t) => t.column_id === id).sort(byPos)
  const allInCol = (id: string) => tasks.filter((t) => t.column_id === id).sort(byPos)

  const highlightMatch = useCallback((t: Task): 'match' | 'dim' | null => {
    if (routeMode !== 'highlight' || (!selectedStageId && !selectedCpId)) return null
    return matchesStageSelection(t) ? 'match' : 'dim'
  }, [routeMode, selectedStageId, selectedCpId, matchesStageSelection])

  const newTaskDefaults = useMemo<Partial<Task>>(() => ({
    milestone_id: selectedStageId ?? defaultMilestoneId(),
    ...(selectedCpId ? { checkpoint_id: selectedCpId } : {}),
    ...(assignee && assignee !== 'none' ? { assignee_id: assignee } : {}),
    ...(priority ? { priority } : {}),
  }), [selectedStageId, selectedCpId, assignee, priority])

  const commitTaskOrder = (taskId: string, targetCol: string, orderedIds: string[], index: number, currentColTasks: Task[]) => {
    const byId = new Map(currentColTasks.map((t) => [t.id, t]))
    const before = orderedIds[index - 1] ? byId.get(orderedIds[index - 1]) : undefined
    const after = orderedIds[index + 1] ? byId.get(orderedIds[index + 1]) : undefined
    if (before && after && Math.abs(after.position - before.position) < 1e-9) {
      orderedIds.forEach((id, i) => {
        const nextPos = i + 1
        if (id === taskId) patch('tasks', id, { column_id: targetCol, position: nextPos })
        else if (byId.get(id)?.position !== nextPos) patch('tasks', id, { position: nextPos })
      })
      return
    }
    patch('tasks', taskId, { column_id: targetCol, position: posBetween(before?.position, after?.position) })
  }

  const onDragOver = (e: DragOverEvent) => {
    if (!e.over || String(e.active.id).startsWith('stage:')) {
      setOverColId(null)
      return
    }
    const overId = String(e.over.id)
    if (overId.startsWith('col:')) {
      setOverColId(overId.slice(4))
    } else if (overId.startsWith('drop-stage:') || overId.startsWith('drop-cp:')) {
      setOverColId(null)
    } else {
      const t = tasks.find((x) => x.id === overId)
      setOverColId(t?.column_id ?? null)
    }
  }

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    setOverColId(null)
    const { active, over } = e
    if (!over) return
    const activeId = String(active.id)
    const overId = String(over.id)

    // Reordering stages on the Roadmap
    if (activeId.startsWith('stage:') && overId.startsWith('stage:')) {
      const fromId = activeId.slice(6)
      const toId = overId.slice(6)
      if (fromId === toId) return
      const from = stages.findIndex((s) => s.id === fromId)
      const to = stages.findIndex((s) => s.id === toId)
      if (from < 0 || to < 0) return
      const moved = arrayMove(stages, from, to)
      moved.forEach((s, i) => {
        if (s.position !== i + 1) patch('milestones', s.id, { position: i + 1 })
      })
      return
    }

    const a = tasks.find((t) => t.id === activeId)
    if (!a) return

    // Dropping a task onto a Checkpoint pill on the Roadmap
    if (overId.startsWith('drop-cp:')) {
      const cpId = overId.slice(8)
      const cp = checkpoints.find((c) => c.id === cpId)
      if (cp) {
        patch('tasks', a.id, { milestone_id: cp.milestone_id, checkpoint_id: cp.id })
        toast(`Задача привязана к точке «${cp.title}»`)
      }
      return
    }

    // Dropping a task onto a Stage node on the Roadmap
    if (overId.startsWith('drop-stage:')) {
      const stageId = overId.slice(11)
      const stage = milestones.find((m) => m.id === stageId)
      if (stage && a.milestone_id !== stage.id) {
        patch('tasks', a.id, { milestone_id: stage.id, checkpoint_id: null })
        toast(`Задача перенесена в этап «${stage.title}»`)
      }
      return
    }

    // Moving a task inside or between Kanban columns
    let targetCol: string
    let full: Task[]
    let orderedIds: string[]
    let index: number
    if (overId.startsWith('col:')) {
      targetCol = overId.slice(4)
      full = allInCol(targetCol)
      orderedIds = [...full.filter((t) => t.id !== a.id).map((t) => t.id), a.id]
      index = orderedIds.length - 1
    } else {
      const o = tasks.find((t) => t.id === overId)
      if (!o || o.id === a.id) return
      targetCol = o.column_id
      full = allInCol(targetCol)
      if (targetCol === a.column_id) {
        const from = full.findIndex((t) => t.id === a.id)
        const to = full.findIndex((t) => t.id === o.id)
        orderedIds = arrayMove(full.map((t) => t.id), from, to)
        index = to
      } else {
        const without = full.filter((t) => t.id !== a.id).map((t) => t.id)
        index = without.indexOf(o.id)
        if (index < 0) index = without.length
        orderedIds = [...without.slice(0, index), a.id, ...without.slice(index)]
      }
    }
    commitTaskOrder(a.id, targetCol, orderedIds, index, full)
    if (hideDone) {
      const prevCol = columns.find((c) => c.id === a.column_id)
      const nextCol = columns.find((c) => c.id === targetCol)
      if (prevCol && !prevCol.is_done && nextCol?.is_done) {
        toast('Задача отмечена готовой')
      }
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={(e: DragStartEvent) => setDragId(String(e.active.id))}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => { setDragId(null); setOverColId(null) }}
    >
      <div className="workspace">
        <ProjectRoute
          selectedStageId={selectedStageId}
          selectedCpId={selectedCpId}
          mode={routeMode}
          isDraggingTask={isDraggingTask}
          onSelectStage={(id) => { setSelectedStageId(id); setSelectedCpId(null) }}
          onSelectCp={(stageId, cpId) => { setSelectedStageId(stageId); setSelectedCpId(cpId) }}
          onModeChange={setRouteMode}
          onAddStage={() => setEditingStage('new')}
          onEditStage={(m) => setEditingStage(m)}
        />

        <div className="board-controls">
          <div className="search">
            <Search size={14} />
            <input data-search className="input" placeholder="Поиск задач ( / )" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>

          <select
            className="select inline"
            value={selectedStageId ?? ''}
            onChange={(e) => { setSelectedStageId(e.target.value || null); setSelectedCpId(null) }}
          >
            <option value="">Все этапы</option>
            {stages.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
          </select>

          <div className="avatar-filter" role="group" aria-label="Фильтр по исполнителю">
            <button type="button" className={'filter-chip' + (!assignee ? ' on' : '')} onClick={() => setAssignee('')}>Все</button>
            {profiles.map((p) => (
              <button
                key={p.id}
                type="button"
                className={'avatar-pill' + (assignee === p.id ? ' on' : '')}
                onClick={() => setAssignee(assignee === p.id ? '' : p.id)}
                title={p.name}
              >
                <Avatar user={p} size={20} />
                <span>{p.name}</span>
              </button>
            ))}
            <button type="button" className={'filter-chip' + (assignee === 'none' ? ' on' : '')} onClick={() => setAssignee(assignee === 'none' ? '' : 'none')}>Без исп.</button>
          </div>

          <select className="select inline" value={priority} onChange={(e) => setPriority(e.target.value as '' | Priority)}>
            <option value="">Любой приоритет</option>
            {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>

          <button
            type="button"
            className={'filter-chip' + (hideDone ? ' on' : '')}
            style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => setHideDone((h) => !h)}
          >
            {hideDone ? <Eye size={13} /> : <EyeOff size={13} />}
            {hideDone ? 'Показать готовые' : 'Скрыть готовые'}
          </button>
        </div>

        <div className="board-wrap">
          {cols.length === 0 ? (
            <EmptyState>Нет колонок. Добавьте их в настройках.</EmptyState>
          ) : (
            <div className="board">
              {cols.map((c, idx) => {
                const colTasks = byCol(c.id)
                return (
                  <Column
                    key={c.id}
                    col={c}
                    colIndex={idx}
                    tasks={hideDone && c.is_done ? [] : colTasks}
                    hiddenDoneCount={colTasks.length}
                    hideDone={hideDone}
                    onShowDone={() => setHideDone(false)}
                    onOpen={open}
                    defaults={newTaskDefaults}
                    highlightMatch={highlightMatch}
                    isOverCol={overColId === c.id}
                  />
                )
              })}
            </div>
          )}
        </div>
      </div>

      {createPortal(
        <DragOverlay>
          {dragTask ? <TaskCard task={dragTask} onOpen={() => {}} overlay /> : null}
          {dragStage ? (
            <div className="stage-node overlay" style={{ ['--stage-color' as string]: dragStage.color }}>
              <div className="stage-title">{dragStage.title}</div>
            </div>
          ) : null}
        </DragOverlay>,
        document.body,
      )}

      {editingStage && (
        <MilestoneModal
          milestone={editingStage === 'new' ? null : editingStage}
          onClose={() => setEditingStage(null)}
        />
      )}
    </DndContext>
  )
}
