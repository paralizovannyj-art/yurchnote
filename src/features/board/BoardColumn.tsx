import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, GripVertical, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../../store'
import { uid } from '../../lib/positions'
import { createTask } from '../../lib/tasks'
import { GAMEDEV_TEMPLATES, findMatchingLabelId, type TemplateId } from '../../lib/templates'
import { Modal, useEsc } from '../../components/ui'
import TaskCard from './TaskCard'
import type { Column as Col, Task } from '../../data/types'

const COL_DOTS = ['#8e8e93', '#0a84ff', '#ff9f0a', '#af52de', '#30d158']

export function ColumnMenu({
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

export function DeleteColumnModal({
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
  const deleteColumnMoveTasks = useStore((s) => s.deleteColumnMoveTasks)
  const [targetId, setTargetId] = useState(otherCols[0]?.id ?? '')

  const confirm = () => {
    if (!targetId) return
    deleteColumnMoveTasks(col.id, targetId)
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

export function AddColumnSlot({ nextPos }: { nextPos: number }) {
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

export function Column({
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
  showStage,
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
  showStage?: boolean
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
                  showStage={showStage}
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

