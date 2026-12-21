import { useMemo, useState } from 'react'
import { DndContext, DragOverlay, PointerSensor, closestCorners, useSensor, useSensors, useDroppable, type DragEndEvent, type DragStartEvent } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { Plus } from 'lucide-react'
import { useStore, byPos } from '../../store'
import { posBetween } from '../../lib/positions'
import { createTask } from '../../lib/tasks'
import { useOpenTask, EmptyState } from '../../components/ui'
import TaskCard from './TaskCard'
import type { Column as Col, Task } from '../../data/types'

function Column({ col, tasks, onOpen }: { col: Col; tasks: Task[]; onOpen: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'col:' + col.id })
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const submit = () => {
    if (title.trim()) createTask(title, col.id)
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
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') { setAdding(false); setTitle('') } }}
          onBlur={() => { submit(); setAdding(false) }}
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
    () => tasks.filter((t) => (!assignee || t.assignee_id === assignee) && (!milestone || t.milestone_id === milestone)),
    [tasks, assignee, milestone],
  )
  const byCol = (id: string) => filtered.filter((t) => t.column_id === id).sort(byPos)
  const dragTask = tasks.find((t) => t.id === dragId)

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    const { active, over } = e
    if (!over) return
    const a = tasks.find((t) => t.id === active.id)
    if (!a) return
    const overId = String(over.id)
    let targetCol: string
    let list: Task[]
    let index: number
    if (overId.startsWith('col:')) {
      targetCol = overId.slice(4)
      list = byCol(targetCol).filter((t) => t.id !== a.id)
      index = list.length
    } else {
      const o = tasks.find((t) => t.id === overId)
      if (!o) return
      targetCol = o.column_id
      const full = byCol(targetCol)
      if (targetCol === a.column_id) {
        const from = full.findIndex((t) => t.id === a.id)
        const to = full.findIndex((t) => t.id === o.id)
        list = arrayMove(full, from, to)
        index = to
        const before = list[index - 1], after = list[index + 1]
        patch('tasks', a.id, { position: posBetween(before?.position, after?.position) })
        return
      }
      list = full
      index = full.findIndex((t) => t.id === o.id)
    }
    const before = list[index - 1], after = list[index]
    patch('tasks', a.id, { column_id: targetCol, position: posBetween(before?.position, after?.position) })
  }

  return (
    <>
      <div className="page-head">
        <h1>Доска</h1>
        <button className={'filter-chip' + (assignee === me?.id ? ' on' : '')} onClick={() => setAssignee(assignee === me?.id ? '' : me!.id)}>Только мои</button>
        <select className="select inline" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Все исполнители</option>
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
              {cols.map((c) => <Column key={c.id} col={c} tasks={byCol(c.id)} onOpen={open} />)}
            </div>
            <DragOverlay>{dragTask ? <TaskCard task={dragTask} onOpen={() => {}} overlay /> : null}</DragOverlay>
          </DndContext>
        )}
      </div>
    </>
  )
}
