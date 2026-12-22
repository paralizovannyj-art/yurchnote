import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, DragOverlay, PointerSensor, closestCenter, closestCorners, pointerWithin,
  useSensor, useSensors, useDroppable, type CollisionDetection, type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, verticalListSortingStrategy, arrayMove, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronLeft, ChevronRight, Diamond,
  Eye, EyeOff, GripVertical, Image, MoreHorizontal, Pencil, Plus, Search, Tag, Trash2, X,
} from 'lucide-react'
import { useStore, byPos } from '../../store'
import { posBetween, uid } from '../../lib/positions'
import {
  SELECT_STAGE_EVENT,
  createTask,
  effectiveTaskStageId,
  getStoredActiveStageId,
  resolveFallbackStageId,
  setStoredActiveStageId,
} from '../../lib/tasks'
import { GAMEDEV_TEMPLATES, findMatchingLabelId, type TemplateId } from '../../lib/templates'
import { Avatar, Modal, PRIORITIES, useEsc, useOpenTask } from '../../components/ui'
import LabelsModal from './LabelsModal'
import MilestoneModal from './MilestoneModal'
import ProjectRoute from './ProjectRoute'
import TaskCard from './TaskCard'
import type { Column as Col, Milestone, Priority, Task } from '../../data/types'

const COL_DOTS = ['#8e8e93', '#0a84ff', '#ff9f0a', '#af52de', '#30d158']
const COVERS_STORAGE_KEY = 'yurchnote-board-covers'

function extractDropStageId(id: string): string | null {
  if (id.startsWith('drop-stage:')) return id.slice(11)
  if (id.startsWith('drop-stage-tab:')) return id.slice(15)
  if (id.startsWith('drop-stage-mini:')) return id.slice(16)
  return null
}

function StageSwitcherTab({
  stage,
  active,
  totalTasks,
  isDraggingTask,
  onSelect,
}: {
  stage: Milestone
  active: boolean
  totalTasks: number
  isDraggingTask: boolean
  onSelect: () => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: 'drop-stage-tab:' + stage.id, disabled: !isDraggingTask })
  const btnRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (active && btnRef.current) {
      btnRef.current.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
  }, [active])

  return (
    <button
      ref={(el) => {
        btnRef.current = el
        setNodeRef(el)
      }}
      type="button"
      role="tab"
      aria-selected={active}
      className={'stage-tab' + (active ? ' on' : '') + (isOver ? ' drop-over' : '')}
      style={{ ['--stage-color' as string]: stage.color }}
      onClick={onSelect}
      title={stage.title}
    >
      <span className={'stage-tab-dot ' + stage.status} style={stage.status === 'done' ? undefined : { background: stage.color }}>
        {stage.status === 'done' && <Check size={9} />}
      </span>
      <span className="stage-tab-title">{stage.title}</span>
      <span className="stage-tab-count">{totalTasks}</span>
    </button>
  )
}

function ColumnMenu({
  col,
  x,
  y,
  canMoveLeft,
  canMoveRight,
  onClose,
  onAddTask,
  onRename,
  onToggleDone,
  onMove,
  onDelete,
}: {
  col: Col
  x: number
  y: number
  canMoveLeft: boolean
  canMoveRight: boolean
  onClose: () => void
  onAddTask: () => void
  onRename: () => void
  onToggleDone: () => void
  onMove: (dir: -1 | 1) => void
  onDelete: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })

  useEsc(onClose)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const pad = 12
    const left = Math.max(pad, Math.min(x, window.innerWidth - el.offsetWidth - pad))
    const top = Math.max(pad, Math.min(y, window.innerHeight - el.offsetHeight - pad))
    setPos({ left, top })
  }, [x, y])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onScroll = () => onClose()
    const onResize = () => onClose()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      className="ctx-menu glass"
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <button type="button" className="ctx-item" role="menuitem" onClick={() => { onAddTask(); onClose() }}>
        <Plus size={14} /><span>Добавить задачу</span>
      </button>
      <button type="button" className="ctx-item" role="menuitem" onClick={() => { onRename(); onClose() }}>
        <Pencil size={14} /><span>Переименовать</span>
      </button>
      <button type="button" className="ctx-item done-act" role="menuitem" onClick={() => { onToggleDone(); onClose() }}>
        <CheckCircle2 size={14} />
        <span style={{ flex: 1 }}>Завершающая</span>
        {col.is_done && <Check size={13} />}
      </button>
      <div className="ctx-sep" />
      <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveLeft} onClick={() => { onMove(-1); onClose() }}>
        <ArrowLeft size={14} /><span>Сдвинуть влево</span>
      </button>
      <button type="button" className="ctx-item" role="menuitem" disabled={!canMoveRight} onClick={() => { onMove(1); onClose() }}>
        <ArrowRight size={14} /><span>Сдвинуть вправо</span>
      </button>
      <div className="ctx-sep" />
      <button type="button" className="ctx-item danger" role="menuitem" onClick={() => { onDelete(); onClose() }}>
        <Trash2 size={14} /><span>Удалить колонку</span>
      </button>
    </div>
  )
}

function DeleteColumnModal({
  col,
  taskCount,
  otherCols,
  onClose,
}: {
  col: Col
  taskCount: number
  otherCols: Col[]
  onClose: () => void
}) {
  const { tasks, patch, del, toast } = useStore()
  const [targetId, setTargetId] = useState(otherCols[0]?.id ?? '')

  const confirm = () => {
    if (!targetId) return
    const dest = otherCols.find((c) => c.id === targetId)
    tasks
      .filter((t) => t.column_id === col.id)
      .forEach((t) => patch('tasks', t.id, { column_id: targetId }))
    del('columns', col.id)
    toast(dest ? `Задачи перенесены в «${dest.title}», колонка удалена` : `Колонка «${col.title}» удалена`)
    onClose()
  }

  return (
    <Modal title={`Удалить колонку «${col.title}»`} onClose={onClose}>
      <p className="muted">
        В этой колонке сейчас {taskCount} {taskCount === 1 ? 'задача' : taskCount < 5 ? 'задачи' : 'задач'} (по всем этапам). Выберите колонку, куда перенести их перед удалением:
      </p>
      <div className="field">
        <label>Перенести задачи в</label>
        <select className="select" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          {otherCols.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
      </div>
      <div className="row-actions">
        <button type="button" className="btn" onClick={onClose}>Отмена</button>
        <button type="button" className="btn primary" style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={confirm} disabled={!targetId}>
          Перенести и удалить
        </button>
      </div>
    </Modal>
  )
}

function AddColumnSlot({ nextPos }: { nextPos: number }) {
  const add = useStore((s) => s.add)
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [isDone, setIsDone] = useState(false)

  const submit = () => {
    const clean = title.trim()
    if (!clean) return
    add('columns', { id: uid(), title: clean, position: nextPos, is_done: isDone })
    setTitle('')
    setIsDone(false)
    setOpen(false)
  }

  if (!open) {
    return (
      <button type="button" className="add-col-btn" onClick={() => setOpen(true)} title="Добавить новую колонку на доску">
        <Plus size={15} />
        <span>Колонка</span>
      </button>
    )
  }

  return (
    <div className="add-col-card glass">
      <input
        className="input"
        autoFocus
        placeholder="Название колонки…"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') { setOpen(false); setTitle(''); setIsDone(false) }
        }}
      />
      <label className="add-col-done-lbl">
        <input type="checkbox" checked={isDone} onChange={(e) => setIsDone(e.target.checked)} />
        <span>Завершающая (Готово)</span>
      </label>
      <div className="row-actions">
        <button type="button" className="btn sm" onClick={() => { setOpen(false); setTitle(''); setIsDone(false) }}>Отмена</button>
        <button type="button" className="btn primary sm" onClick={submit} disabled={!title.trim()}>Создать</button>
      </div>
    </div>
  )
}

function Column({
  col,
  colIndex,
  tasks,
  hiddenDoneCount,
  hideDone,
  showCovers,
  renaming,
  addTrigger,
  onStartRename,
  onStopRename,
  onOpenMenu,
  onShowDone,
  onOpen,
  defaults,
  stageKey,
  isOverCol,
}: {
  col: Col
  colIndex: number
  tasks: Task[]
  hiddenDoneCount: number
  hideDone: boolean
  showCovers: boolean
  renaming: boolean
  addTrigger: number
  onStartRename: () => void
  onStopRename: () => void
  onOpenMenu: (x: number, y: number) => void
  onShowDone: () => void
  onOpen: (id: string) => void
  defaults: Partial<Task>
  stageKey: string
  isOverCol?: boolean
}) {
  const { attributes, listeners, setNodeRef: setSortRef, transform, transition, isDragging } = useSortable({ id: 'sort-col:' + col.id })
  const { setNodeRef: setDropRef, isOver } = useDroppable({ id: 'col:' + col.id })
  const donePulse = useStore((s) => col.is_done && !!s.completedCols[col.id])
  const labels = useStore((s) => s.labels)
  const patch = useStore((s) => s.patch)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [renameVal, setRenameVal] = useState(col.title)
  const [tplId, setTplId] = useState<TemplateId | null>(null)
  const cancelRef = useRef(false)
  const dotColor = col.is_done ? '#30d158' : COL_DOTS[colIndex % COL_DOTS.length]

  useEffect(() => {
    if (addTrigger > 0) setAdding(true)
  }, [addTrigger])

  useEffect(() => {
    if (renaming) setRenameVal(col.title)
  }, [renaming, col.title])

  const commitRename = () => {
    const clean = renameVal.trim()
    if (clean && clean !== col.title) patch('columns', col.id, { title: clean })
    onStopRename()
  }

  const submit = () => {
    if (title.trim()) {
      const tpl = tplId ? GAMEDEV_TEMPLATES.find((x) => x.id === tplId) : undefined
      const extra: Partial<Task> = { ...defaults }
      if (tpl) {
        extra.description = tpl.taskBody
        if (tpl.suggestedPriority && !extra.priority) extra.priority = tpl.suggestedPriority
        const matchedLabel = findMatchingLabelId(tpl, labels)
        if (matchedLabel) extra.label_ids = [matchedLabel]
      }
      createTask(title, col.id, extra)
    }
    setTitle('')
    setTplId(null)
  }

  return (
    <div
      ref={setSortRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={
        'col' +
        (col.is_done ? ' col-done' : '') +
        (donePulse ? ' done-pulse' : '') +
        (isOver || isOverCol ? ' over' : '') +
        (isDragging ? ' col-dragging' : '')
      }
    >
      <div
        className="col-head"
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onOpenMenu(e.clientX, e.clientY)
        }}
      >
        <button
          type="button"
          className="col-grip"
          title="Перетащить колонку"
          aria-label={`Перетащить колонку ${col.title}`}
          {...attributes}
          {...listeners}
        >
          <GripVertical size={12} />
        </button>
        <span className="dot" style={{ background: dotColor }} />
        {renaming ? (
          <input
            className="input col-rename-input"
            autoFocus
            value={renameVal}
            onChange={(e) => setRenameVal(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename()
              if (e.key === 'Escape') { setRenameVal(col.title); onStopRename() }
            }}
          />
        ) : (
          <span className="col-title" onDoubleClick={onStartRename} title="Двойной клик — переименовать">
            {col.title}
          </span>
        )}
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
        <button
          type="button"
          className="icon-btn sm col-menu-btn"
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            onOpenMenu(r.right, r.bottom + 4)
          }}
          title="Настройки колонки"
          aria-label={`Меню колонки ${col.title}`}
        >
          <MoreHorizontal size={14} />
        </button>
      </div>
      <div className="col-body" ref={setDropRef}>
        {hideDone && col.is_done ? (
          <div className="col-hidden-done">
            <span>{hiddenDoneCount > 0 ? `Скрыто готовых: ${hiddenDoneCount}` : 'Завершённых задач нет'}</span>
            {hiddenDoneCount > 0 && (
              <button type="button" className="btn sm" onClick={onShowDone}>Показать</button>
            )}
          </div>
        ) : (
          <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
            <div key={stageKey} className="col-stage-cards">
              {tasks.map((t) => (
                <TaskCard
                  key={t.id}
                  task={t}
                  onOpen={onOpen}
                  showCovers={showCovers}
                />
              ))}
            </div>
          </SortableContext>
        )}
      </div>
      {adding ? (
        <div className="add-task-box">
          <input
            className="input add-input"
            autoFocus
            placeholder="Название задачи, Enter"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit()
              if (e.key === 'Escape') { cancelRef.current = true; setTitle(''); setTplId(null); setAdding(false) }
            }}
            onBlur={() => {
              if (cancelRef.current) { cancelRef.current = false; return }
              submit()
              setAdding(false)
            }}
          />
          <div className="col-tpl-row" title="Необязательный шаблон описания">
            {GAMEDEV_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className={'col-tpl-chip' + (tplId === tpl.id ? ' on' : '')}
                onMouseDown={(e) => {
                  e.preventDefault()
                  setTplId((cur) => (cur === tpl.id ? null : tpl.id))
                }}
              >
                <span>{tpl.icon}</span>
                <span>{tpl.shortLabel}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <button type="button" className="add-task" onClick={() => setAdding(true)}>
          <Plus size={15} />Добавить задачу
        </button>
      )}
    </div>
  )
}

export default function BoardPage() {
  const { columns, tasks, profiles, labels, milestones, checkpoints, patch, del, toast } = useStore()
  const { open } = useOpenTask()

  const [q, setQ] = useState('')
  const [stageId, setStageId] = useState<string | null>(() => getStoredActiveStageId())
  const [stageDir, setStageDir] = useState<1 | -1>(1)
  const [selectedCpId, setSelectedCpId] = useState<string | null>(null)
  const [assignee, setAssignee] = useState('')
  const [priority, setPriority] = useState<'' | Priority>('')
  const [labelFilter, setLabelFilter] = useState('')
  const [labelsModalOpen, setLabelsModalOpen] = useState(false)
  const [colMenu, setColMenu] = useState<{ colId: string; x: number; y: number } | null>(null)
  const [renamingColId, setRenamingColId] = useState<string | null>(null)
  const [addTriggers, setAddTriggers] = useState<Record<string, number>>({})
  const [deletingCol, setDeletingCol] = useState<Col | null>(null)
  const [hideDone, setHideDone] = useState(false)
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

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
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
  const activeStage = activeStageIndex >= 0 ? stages[activeStageIndex] : null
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
      del('columns', col.id)
      toast(`Колонка «${col.title}» удалена`)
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
      if (document.querySelector('.overlay, .ctx-menu, .notif-popover')) return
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

  const taskCountByStage = useMemo(() => {
    const map = new Map<string, number>()
    for (const t of tasks) {
      const sid = effectiveTaskStageId(t, stages)
      if (sid) map.set(sid, (map.get(sid) ?? 0) + 1)
    }
    return map
  }, [tasks, stages])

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
      if (query && !(t.title + ' ' + t.description).toLowerCase().includes(query)) return false
      if (assignee && (assignee === 'none' ? !!t.assignee_id : t.assignee_id !== assignee)) return false
      if (priority && t.priority !== priority) return false
      if (labelFilter && !t.label_ids.includes(labelFilter)) return false
      return true
    })
  }, [tasks, stages, activeStageId, selectedCpId, q, assignee, priority, labelFilter])

  const byCol = (id: string) => filtered.filter((t) => t.column_id === id).sort(byPos)
  const allInCol = (id: string) => tasks.filter((t) => t.column_id === id).sort(byPos)

  const newTaskDefaults = useMemo<Partial<Task>>(() => ({
    milestone_id: activeStageId,
    ...(selectedCpId ? { checkpoint_id: selectedCpId } : {}),
    ...(assignee && assignee !== 'none' ? { assignee_id: assignee } : {}),
    ...(priority ? { priority } : {}),
    ...(labelFilter ? { label_ids: [labelFilter] } : {}),
  }), [activeStageId, selectedCpId, assignee, priority, labelFilter])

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
          {stages.length > 0 && (
            <div className="stage-switcher" role="region" aria-label="Переключение этапов">
              {stages.length > 1 && (
                <button
                  type="button"
                  className="stage-switcher-nav"
                  disabled={activeStageIndex <= 0}
                  onClick={() => activeStageIndex > 0 && selectStage(stages[activeStageIndex - 1].id)}
                  title="Предыдущий этап (Alt+←)"
                  aria-label="Предыдущий этап"
                >
                  <ChevronLeft size={14} />
                </button>
              )}

              <div className="stage-switcher-track" role="tablist" aria-label="Этапы">
                {stages.map((m) => (
                  <StageSwitcherTab
                    key={m.id}
                    stage={m}
                    active={m.id === activeStageId}
                    totalTasks={taskCountByStage.get(m.id) ?? 0}
                    isDraggingTask={isDraggingTask}
                    onSelect={() => selectStage(m.id)}
                  />
                ))}
              </div>

              {stages.length > 1 && (
                <button
                  type="button"
                  className="stage-switcher-nav"
                  disabled={activeStageIndex < 0 || activeStageIndex >= stages.length - 1}
                  onClick={() => activeStageIndex >= 0 && activeStageIndex < stages.length - 1 && selectStage(stages[activeStageIndex + 1].id)}
                  title="Следующий этап (Alt+→)"
                  aria-label="Следующий этап"
                >
                  <ChevronRight size={14} />
                </button>
              )}

              <button
                type="button"
                className="stage-switcher-add"
                onClick={() => setEditingStage('new')}
                title="Новый этап"
                aria-label="Добавить этап"
              >
                <Plus size={13} />
              </button>
            </div>
          )}

          {selectedCp && (
            <button
              type="button"
              className="filter-chip on"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={() => setSelectedCpId(null)}
              title="Показать все задачи этапа"
            >
              <Diamond size={11} />
              <span>{selectedCp.title}</span>
              <X size={12} />
            </button>
          )}

          <div className="search">
            <Search size={14} />
            <input
              data-search
              className="input"
              placeholder={activeStage ? `Поиск в «${activeStage.title}» ( / )` : 'Поиск задач ( / )'}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>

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

          <div className="board-right-toggles">
            <button
              type="button"
              className={'filter-chip' + (activeFilterLabel ? ' on' : '')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={() => setLabelsModalOpen(true)}
              title="Управление метками и фильтр по метке"
            >
              {activeFilterLabel ? (
                <span className="dot" style={{ background: activeFilterLabel.color }} />
              ) : (
                <Tag size={13} />
              )}
              <span>{activeFilterLabel ? activeFilterLabel.name : 'Метки'}</span>
              {activeFilterLabel ? (
                <span
                  role="button"
                  tabIndex={0}
                  className="chip-clear-x"
                  title="Сбросить фильтр по метке"
                  onClick={(e) => { e.stopPropagation(); setLabelFilter('') }}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); setLabelFilter('') } }}
                >
                  <X size={12} />
                </span>
              ) : labels.length > 0 ? (
                <span className="muted" style={{ fontSize: 11 }}>{labels.length}</span>
              ) : null}
            </button>
            <button
              type="button"
              className={'filter-chip' + (showCovers ? ' on' : '')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={toggleCovers}
              title={showCovers ? 'Скрыть мини-обложки на карточках' : 'Показывать мини-обложки на карточках'}
            >
              <Image size={13} />
              <span>Обложки</span>
            </button>
            <button
              type="button"
              className={'filter-chip' + (hideDone ? ' on' : '')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              onClick={() => setHideDone((h) => !h)}
            >
              {hideDone ? <Eye size={13} /> : <EyeOff size={13} />}
              {hideDone ? 'Показать готовые' : 'Скрыть готовые'}
            </button>
          </div>
        </div>

        <div className="board-wrap">
          <SortableContext items={cols.map((c) => 'sort-col:' + c.id)} strategy={horizontalListSortingStrategy}>
            <div className="board" style={{ ['--stage-dir' as string]: stageDir }}>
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
                    showCovers={showCovers}
                    renaming={renamingColId === c.id}
                    addTrigger={addTriggers[c.id] ?? 0}
                    onStartRename={() => setRenamingColId(c.id)}
                    onStopRename={() => setRenamingColId((cur) => (cur === c.id ? null : cur))}
                    onOpenMenu={(x, y) => setColMenu({ colId: c.id, x, y })}
                    onShowDone={() => setHideDone(false)}
                    onOpen={open}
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
        <LabelsModal
          activeFilterId={labelFilter}
          onSelectFilter={setLabelFilter}
          onClose={() => setLabelsModalOpen(false)}
        />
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
