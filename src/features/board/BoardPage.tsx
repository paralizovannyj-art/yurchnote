import { useMemo, useRef, useState } from 'react'
import { DndContext, DragOverlay, PointerSensor, closestCorners, useSensor, useSensors, useDroppable, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { Plus } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { posBetween } from '../../lib/positions'
import { createTask } from '../../lib/tasks'
import { useOpenTask, EmptyState } from '../../components/ui'
import TaskCard from './TaskCard'
import type { Column as Col, Task } from '../../data/types'

function Column({ col, tasks, onOpen, defaults }: { col: Col; tasks: Task[]; onOpen: (id: string) => void; defaults: Partial<Task> }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'col:' + col.id })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const cancelRef = useRef(false)
  const submit = () => {
    if (title.trim()) createTask(title, col.id, defaults)
    setTitle('')
  }
  return (
    <div className={'col' + (isOver ? ' over' : '')}>
      <div className="col-head">{col.title}<span className="col-count">{tasks.length}</span></div>
      <div className="col-body" ref={setNodeRef}>
        <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          {tasks.map((t) => <TaskCard key={t.id} task={t} onOpen={onOpen} />)}
        </SortableContext>
      </div>
      {adding ? (
        <input
          className="input add-input" autoFocus placeholder="Название задачи, Enter" value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') submit()
            if (e.key === 'Escape') { cancelRef.current = true; setTitle(''); setAdding(false) }
          }}
          onBlur={() => {
            if (cancelRef.current) { cancelRef.current = false; return }
            submit(); setAdding(false)
          }}
        />
      ) : (
        <button className="add-task" onClick={() => setAdding(true)}><Plus size={15} />Добавить задачу</button>
      )}
    </div>
  )
}

export default function BoardPage() {
  const { columns, tasks, profiles, milestones, me, patch } = useStore()
  const { open } = useOpenTask()
  const [assignee, setAssignee] = useState('')
  const [milestone, setMilestone] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  const cols = useMemo(() => [...columns].sort(byPos), [columns])
  const filtered = useMemo(
    () => tasks.filter((t) =>
      (!assignee || (assignee === 'none' ? !t.assignee_id : t.assignee_id === assignee)) &&
      (!milestone || t.milestone_id === milestone)),
    [tasks, assignee, milestone],
  )
  const byCol = (id: string) => filtered.filter((t) => t.column_id === id).sort(byPos)
  const allInCol = (id: string) => tasks.filter((t) => t.column_id === id).sort(byPos)
  const dragTask = tasks.find((t) => t.id === dragId)

  const newTaskDefaults = useMemo<Partial<Task>>(() => ({
    ...(assignee && assignee !== 'none' ? { assignee_id: assignee } : {}),
    ...(milestone ? { milestone_id: milestone } : {}),
  }), [assignee, milestone])

  const commitOrder = (taskId: string, targetCol: string, orderedIds: string[], index: number, currentColTasks: Task[]) => {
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

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    const { active, over } = e
    if (!over) return
    const a = tasks.find((t) => t.id === active.id)
    if (!a) return
    const overId = String(over.id)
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
    commitOrder(a.id, targetCol, orderedIds, index, full)
  }

  return (
    <>
      <div className="page-head">
        <h1>Доска</h1>
        <button className={'filter-chip' + (assignee === me?.id ? ' on' : '')} onClick={() => setAssignee(assignee === me?.id ? '' : me!.id)}>Только мои</button>
        <select className="select inline" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Все исполнители</option>
          <option value="none">Не назначен</option>
          {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select inline" value={milestone} onChange={(e) => setMilestone(e.target.value)}>
          <option value="">Все этапы</option>
          {milestones.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
        </select>
      </div>
      <div className="page-body">
        {cols.length === 0 ? <EmptyState>Нет колонок. Добавьте их в настройках.</EmptyState> : (
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={(e: DragStartEvent) => setDragId(String(e.active.id))} onDragEnd={onDragEnd} onDragCancel={() => setDragId(null)}>
            <div className="board">
              {cols.map((c) => <Column key={c.id} col={c} tasks={byCol(c.id)} onOpen={open} defaults={newTaskDefaults} />)}
            </div>
            <DragOverlay>{dragTask ? <TaskCard task={dragTask} onOpen={() => {}} overlay /> : null}</DragOverlay>
          </DndContext>
        )}
      </div>
    </>
  )
}
