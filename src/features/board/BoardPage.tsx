import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, DragOverlay, closestCenter, closestCorners, pointerWithin, type CollisionDetection,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, arrayMove } from '@dnd-kit/sortable'
import { useDragSensors } from '../../lib/dragSensors'
import { unescapeMarkdown } from '../../lib/markdownText'
import { stripNoteSyntax } from '../../lib/textColors'
import {
  Check, Diamond, Image, Search, Settings2, SlidersHorizontal, X,
} from 'lucide-react'
import { usePick, byPos } from '../../store'
import { posBetween } from '../../lib/positions'
import {
  SELECT_STAGE_EVENT, effectiveTaskStageId, getStoredActiveStageId, resolveFallbackStageId,
  setStoredActiveStageId,
} from '../../lib/tasks'
import { Avatar, useOpenTask } from '../../components/ui'
import { PopMenu } from '../../components/PopMenu'
import LabelsModal from './LabelsModal'
import MilestoneModal from './MilestoneModal'
import ProjectRoute from './ProjectRoute'
import TaskCard from './TaskCard'
import type { Column as Col, Milestone, Task } from '../../data/types'
import { AddColumnSlot, Column, ColumnMenu, DeleteColumnModal } from './BoardColumn'

const COVERS_STORAGE_KEY = 'yurchnote-board-covers'

function extractDropStageId(id: string): string | null {
  if (id.startsWith('drop-stage:')) return id.slice(11)
  if (id.startsWith('drop-stage-mini:')) return id.slice(16)
  return null
}

export default function BoardPage() {
  const { columns, tasks, profiles, labels, milestones, checkpoints, patch, deleteColumnMoveTasks, toast } = usePick('columns', 'tasks', 'profiles', 'labels', 'milestones', 'checkpoints', 'patch', 'deleteColumnMoveTasks', 'toast')
  const { open } = useOpenTask()
  // useOpenTask отдаёт новую функцию на каждый рендер, а карточкам нужна постоянная
  const openRef = useRef(open)
  openRef.current = open
  const openTask = useCallback((id: string) => openRef.current(id), [])

  const [q, setQ] = useState('')
  const [stageId, setStageId] = useState<string | null>(() => getStoredActiveStageId())
  const [stageDir, setStageDir] = useState<1 | -1>(1)
  const [selectedCpId, setSelectedCpId] = useState<string | null>(null)
  const [assignee, setAssignee] = useState('')
  const [labelFilter, setLabelFilter] = useState('')
  const [labelsModalOpen, setLabelsModalOpen] = useState(false)
  const [filterOpen, setFilterOpen] = useState(false)
  const filterBtnRef = useRef<HTMLButtonElement>(null)
  const [colMenu, setColMenu] = useState<{ colId: string; x: number; y: number } | null>(null)
  const [renamingColId, setRenamingColId] = useState<string | null>(null)
  const [addTriggers, setAddTriggers] = useState<Record<string, number>>({})
  const [deletingCol, setDeletingCol] = useState<Col | null>(null)
  const [showCovers, setShowCovers] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COVERS_STORAGE_KEY) !== '0'
    } catch {
      return true
    }
  })
  const toggleCovers = () => {
    setShowCovers((prev) => {
      const next = !prev
      try { localStorage.setItem(COVERS_STORAGE_KEY, next ? '1' : '0') } catch { /* ignore */ }
      return next
    })
  }
  const [editingStage, setEditingStage] = useState<Milestone | 'new' | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const [overColId, setOverColId] = useState<string | null>(null)

  const sensors = useDragSensors()
  const cols = useMemo(() => [...columns].sort(byPos), [columns])
  const stages = useMemo(() => [...milestones].sort(byPos), [milestones])

  const activeStageId = useMemo(() => {
    if (stageId && stages.some((m) => m.id === stageId)) return stageId
    return resolveFallbackStageId(stages)
  }, [stageId, stages])

  const activeStageIndex = useMemo(
    () => stages.findIndex((m) => m.id === activeStageId),
    [stages, activeStageId],
  )
  const selectedCp = useMemo(
    () => (selectedCpId ? checkpoints.find((c) => c.id === selectedCpId && c.milestone_id === activeStageId) ?? null : null),
    [checkpoints, selectedCpId, activeStageId],
  )

  useEffect(() => {
    setStoredActiveStageId(activeStageId)
  }, [activeStageId])

  useEffect(() => {
    if (selectedCpId && !checkpoints.some((c) => c.id === selectedCpId && c.milestone_id === activeStageId)) {
      setSelectedCpId(null)
    }
  }, [checkpoints, selectedCpId, activeStageId])

  useEffect(() => {
    if (labelFilter && !labels.some((l) => l.id === labelFilter)) {
      setLabelFilter('')
    }
  }, [labelFilter, labels])

  const activeFilterLabel = useMemo(
    () => (labelFilter ? labels.find((l) => l.id === labelFilter) ?? null : null),
    [labelFilter, labels],
  )

  const moveColOrder = (colId: string, dir: -1 | 1) => {
    const from = cols.findIndex((c) => c.id === colId)
    const to = from + dir
    if (from < 0 || to < 0 || to >= cols.length) return
    const next = arrayMove(cols, from, to)
    next.forEach((c, idx) => {
      if (c.position !== idx + 1) patch('columns', c.id, { position: idx + 1 })
    })
  }

  const requestDeleteCol = (col: Col) => {
    if (cols.length <= 1) {
      toast('Должна остаться хотя бы одна колонка')
      return
    }
    const count = tasks.filter((t) => t.column_id === col.id).length
    if (count === 0) {
      // Задачи этой колонки могут лежать в корзине: их тоже нужно куда-то перенести
      deleteColumnMoveTasks(col.id, cols.find((c) => c.id !== col.id)!.id)
      return
    }
    setDeletingCol(col)
  }

  const selectStage = useCallback((nextId: string) => {
    if (nextId === activeStageId) {
      setSelectedCpId(null)
      return
    }
    const nextIdx = stages.findIndex((m) => m.id === nextId)
    if (nextIdx >= 0 && activeStageIndex >= 0) {
      setStageDir(nextIdx >= activeStageIndex ? 1 : -1)
    } else {
      setStageDir(1)
    }
    setStageId(nextId)
    setSelectedCpId(null)
  }, [activeStageId, activeStageIndex, stages])

  useEffect(() => {
    const onSelectEvent = (e: Event) => {
      const nextId = (e as CustomEvent<string>).detail
      if (nextId && stages.some((m) => m.id === nextId)) {
        selectStage(nextId)
      }
    }
    window.addEventListener(SELECT_STAGE_EVENT, onSelectEvent)
    return () => window.removeEventListener(SELECT_STAGE_EVENT, onSelectEvent)
  }, [stages, selectStage])

  useEffect(() => {
    if (stages.length < 2) return
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      const el = e.target as HTMLElement | null
      if (el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable)) return
      if (document.querySelector('.overlay, .spotlight-overlay, .ctx-menu, .notif-popover')) return
      if (e.key === 'ArrowLeft' && activeStageIndex > 0) {
        e.preventDefault()
        selectStage(stages[activeStageIndex - 1].id)
      } else if (e.key === 'ArrowRight' && activeStageIndex >= 0 && activeStageIndex < stages.length - 1) {
        e.preventDefault()
        selectStage(stages[activeStageIndex + 1].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [stages, activeStageIndex, selectStage])

  const isDraggingStage = !!dragId && dragId.startsWith('stage:')
  const isDraggingCol = !!dragId && dragId.startsWith('sort-col:')
  const isDraggingTask = !!dragId && !isDraggingStage && !isDraggingCol
  const dragTask = isDraggingTask ? tasks.find((t) => t.id === dragId) : undefined
  const dragStage = isDraggingStage ? milestones.find((m) => m.id === dragId.slice(6)) : undefined
  const dragCol = isDraggingCol ? columns.find((c) => c.id === dragId.slice(9)) : undefined

  const collisionDetection = useCallback<CollisionDetection>((args) => {
    const activeId = String(args.active.id)
    if (activeId.startsWith('stage:')) {
      const stageContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('stage:'))
      return closestCenter({ ...args, droppableContainers: stageContainers })
    }
    if (activeId.startsWith('sort-col:')) {
      const colContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('sort-col:'))
      return closestCenter({ ...args, droppableContainers: colContainers })
    }
    const routeContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return id.startsWith('drop-cp:') || extractDropStageId(id) !== null
    })
    const routeHits = pointerWithin({ ...args, droppableContainers: routeContainers })
    if (routeHits.length > 0) {
      const cpHit = routeHits.find((h) => String(h.id).startsWith('drop-cp:'))
      return cpHit ? [cpHit] : [routeHits[0]]
    }
    const boardContainers = args.droppableContainers.filter((c) => {
      const id = String(c.id)
      return !id.startsWith('stage:') && !id.startsWith('sort-col:') && !id.startsWith('drop-cp:') && extractDropStageId(id) === null
    })
    return closestCorners({ ...args, droppableContainers: boardContainers })
  }, [])

  const filtered = useMemo(() => {
    const query = q.trim().toLowerCase()
    return tasks.filter((t) => {
      if (activeStageId && effectiveTaskStageId(t, stages) !== activeStageId) return false
      if (selectedCpId && t.checkpoint_id !== selectedCpId) return false
      if (query && !(t.title + ' ' + unescapeMarkdown(stripNoteSyntax(t.description))).toLowerCase().includes(query)) return false
      if (assignee && t.assignee_id !== assignee) return false
      if (labelFilter && !t.label_ids.includes(labelFilter)) return false
      return true
    })
  }, [tasks, stages, activeStageId, selectedCpId, q, assignee, labelFilter])

  const byCol = (id: string) => filtered.filter((t) => t.column_id === id).sort(byPos)
  const allInCol = (id: string) => tasks.filter((t) => t.column_id === id).sort(byPos)

  const newTaskDefaults = useMemo<Partial<Task>>(() => ({
    milestone_id: activeStageId,
    ...(selectedCpId ? { checkpoint_id: selectedCpId } : {}),
    ...(assignee ? { assignee_id: assignee } : {}),
    ...(labelFilter ? { label_ids: [labelFilter] } : {}),
  }), [activeStageId, selectedCpId, assignee, labelFilter])

  const commitTaskOrder = (
    taskId: string,
    targetCol: string,
    orderedIds: string[],
    index: number,
    currentColTasks: Task[],
    extraPatch?: Partial<Task>,
  ) => {
    const byId = new Map(currentColTasks.map((t) => [t.id, t]))
    const before = orderedIds[index - 1] ? byId.get(orderedIds[index - 1]) : undefined
    const after = orderedIds[index + 1] ? byId.get(orderedIds[index + 1]) : undefined
    if (before && after && Math.abs(after.position - before.position) < 1e-9) {
      orderedIds.forEach((id, i) => {
        const nextPos = i + 1
        if (id === taskId) patch('tasks', id, { column_id: targetCol, position: nextPos, ...extraPatch })
        else if (byId.get(id)?.position !== nextPos) patch('tasks', id, { position: nextPos })
      })
      return
    }
    patch('tasks', taskId, { column_id: targetCol, position: posBetween(before?.position, after?.position), ...extraPatch })
  }

  const onDragOver = (e: DragOverEvent) => {
    const activeId = String(e.active.id)
    if (!e.over || activeId.startsWith('stage:') || activeId.startsWith('sort-col:')) {
      setOverColId(null)
      return
    }
    const overId = String(e.over.id)
    if (overId.startsWith('col:')) {
      setOverColId(overId.slice(4))
    } else if (overId.startsWith('drop-cp:') || extractDropStageId(overId) !== null) {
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

    // Reordering columns on the Board
    if (activeId.startsWith('sort-col:') && overId.startsWith('sort-col:')) {
      const fromId = activeId.slice(9)
      const toId = overId.slice(9)
      if (fromId === toId) return
      const from = cols.findIndex((c) => c.id === fromId)
      const to = cols.findIndex((c) => c.id === toId)
      if (from < 0 || to < 0) return
      const moved = arrayMove(cols, from, to)
      moved.forEach((c, i) => {
        if (c.position !== i + 1) patch('columns', c.id, { position: i + 1 })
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

    // Dropping a task onto a Stage node or Stage switcher tab
    const dropStageId = extractDropStageId(overId)
    if (dropStageId) {
      const stage = milestones.find((m) => m.id === dropStageId)
      if (stage && effectiveTaskStageId(a, stages) !== stage.id) {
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
    const extraPatch = !a.milestone_id && activeStageId ? { milestone_id: activeStageId } : undefined
    commitTaskOrder(a.id, targetCol, orderedIds, index, full, extraPatch)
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
          activeStageId={activeStageId}
          selectedCpId={selectedCpId}
          isDraggingTask={isDraggingTask}
          onSelectStage={selectStage}
          onSelectCp={(nextStageId, cpId) => {
            if (nextStageId !== activeStageId) selectStage(nextStageId)
            setSelectedCpId(cpId)
          }}
          onAddStage={() => setEditingStage('new')}
          onEditStage={(m) => setEditingStage(m)}
        />

        <div className="board-controls">
          <div className="search">
            <Search size={14} />
            <input
              data-search
              className="input"
              placeholder={activeStageId ? 'Поиск в этапе ( / )' : 'Поиск задач ( / )'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

          <div className="avatar-filter" role="group" aria-label="Фильтр по исполнителю">
            {profiles.map((p) => {
              const on = assignee === p.id
              const label = on ? `${p.name}: показать задачи всех` : `Только задачи: ${p.name}`
              return (
                <button
                  key={p.id}
                  type="button"
                  className={'avatar-pill' + (on ? ' on' : '') + (assignee && !on ? ' off' : '')}
                  onClick={() => setAssignee(on ? '' : p.id)}
                  title={label}
                  aria-label={label}
                  aria-pressed={on}
                >
                  <Avatar user={p} size={24} />
                </button>
              )
            })}
          </div>

          {selectedCp && (
            <button type="button" className="filter-chip active-filter" onClick={() => setSelectedCpId(null)} title="Показать все задачи этапа">
              <Diamond size={11} />
              <span>{selectedCp.title}</span>
              <X size={12} />
            </button>
          )}
          {activeFilterLabel && (
            <button type="button" className="filter-chip active-filter" onClick={() => setLabelFilter('')} title="Сбросить фильтр по метке">
              <span className="dot" style={{ background: activeFilterLabel.color }} />
              <span>{activeFilterLabel.name}</span>
              <X size={12} />
            </button>
          )}

          <button
            ref={filterBtnRef}
            type="button"
            className="btn sm board-filter-btn"
            onClick={() => setFilterOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={filterOpen}
            aria-label="Фильтр"
          >
            <SlidersHorizontal size={13} /><span>Фильтр</span>
          </button>
          {filterOpen && filterBtnRef.current && (
            <PopMenu anchor={filterBtnRef.current} label="Фильтр доски" onClose={() => setFilterOpen(false)}>
              {labels.length > 0 && (
                <div className="filter-labels">
                  <span className="ctx-label">Метка</span>
                  {labels.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className="ctx-item"
                      role="menuitemradio"
                      aria-checked={labelFilter === l.id}
                      onClick={() => { setLabelFilter(labelFilter === l.id ? '' : l.id); setFilterOpen(false) }}
                    >
                      <span className="dot" style={{ background: l.color }} />
                      <span className="ctx-text">{l.name}</span>
                      {labelFilter === l.id && <Check size={13} />}
                    </button>
                  ))}
                </div>
              )}
              <button type="button" className="ctx-item" role="menuitem" onClick={() => { setFilterOpen(false); setLabelsModalOpen(true) }}>
                <Settings2 size={14} /><span>Настроить метки…</span>
              </button>
              <div className="ctx-sep" />
              <button type="button" className="ctx-item" role="menuitemcheckbox" aria-checked={showCovers} onClick={toggleCovers}>
                <Image size={14} /><span className="ctx-text">Обложки на карточках</span>
                {showCovers && <Check size={13} />}
              </button>
            </PopMenu>
          )}
        </div>

        <div className="board-wrap">
          <SortableContext items={cols.map((c) => 'sort-col:' + c.id)} strategy={horizontalListSortingStrategy}>
            <div className="board" style={{ ['--stage-dir' as string]: stageDir }}>
              {cols.map((c, idx) => {
                return (
                  <Column
                    key={c.id}
                    col={c}
                    colIndex={idx}
                    tasks={byCol(c.id)}
                    showCovers={showCovers}
                    renaming={renamingColId === c.id}
                    addTrigger={addTriggers[c.id] ?? 0}
                    onStartRename={() => setRenamingColId(c.id)}
                    onStopRename={() => setRenamingColId((cur) => (cur === c.id ? null : cur))}
                    onOpenMenu={(x, y) => setColMenu({ colId: c.id, x, y })}
                    onOpen={openTask}
                    defaults={newTaskDefaults}
                    stageKey={activeStageId ?? 'empty'}
                    isOverCol={overColId === c.id}
                  />
                )
              })}
              <AddColumnSlot nextPos={cols.length ? cols[cols.length - 1].position + 1 : 1} />
            </div>
          </SortableContext>
        </div>
      </div>

      {createPortal(
        <DragOverlay>
          {dragTask ? <TaskCard task={dragTask} onOpen={() => {}} showCovers={showCovers} overlay /> : null}
          {dragStage ? (
            <div className="stage-node overlay" style={{ ['--stage-color' as string]: dragStage.color }}>
              <div className="stage-title">{dragStage.title}</div>
            </div>
          ) : null}
          {dragCol ? (
            <div className="col-drag-overlay glass">
              <span className="dot" style={{ background: dragCol.is_done ? '#30d158' : 'var(--accent)' }} />
              <span>{dragCol.title}</span>
            </div>
          ) : null}
        </DragOverlay>,
        document.body,
      )}

      {colMenu && (() => {
        const idx = cols.findIndex((c) => c.id === colMenu.colId)
        const targetCol = idx >= 0 ? cols[idx] : undefined
        if (!targetCol) return null
        return createPortal(
          <ColumnMenu
            col={targetCol}
            x={colMenu.x}
            y={colMenu.y}
            canMoveLeft={idx > 0}
            canMoveRight={idx < cols.length - 1}
            onClose={() => setColMenu(null)}
            onAddTask={() => setAddTriggers((p) => ({ ...p, [targetCol.id]: (p[targetCol.id] ?? 0) + 1 }))}
            onRename={() => setRenamingColId(targetCol.id)}
            onToggleDone={() => patch('columns', targetCol.id, { is_done: !targetCol.is_done })}
            onMove={(dir) => moveColOrder(targetCol.id, dir)}
            onDelete={() => requestDeleteCol(targetCol)}
          />,
          document.body,
        )
      })()}

      {deletingCol && (
        <DeleteColumnModal
          col={deletingCol}
          taskCount={tasks.filter((t) => t.column_id === deletingCol.id).length}
          otherCols={cols.filter((c) => c.id !== deletingCol.id)}
          onClose={() => setDeletingCol(null)}
        />
      )}

      {labelsModalOpen && (
        <LabelsModal onClose={() => setLabelsModalOpen(false)} />
      )}

      {editingStage && (
        <MilestoneModal
          milestone={editingStage === 'new' ? null : editingStage}
          onClose={() => setEditingStage(null)}
          onCreated={(newId) => selectStage(newId)}
        />
      )}
    </DndContext>
  )
}
