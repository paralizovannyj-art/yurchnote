import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DndContext, DragOverlay, PointerSensor, closestCenter,
  useSensor, useSensors, type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  GripVertical, ImagePlus, Link2, Loader2, Maximize2, Play, Plus, Tag, Trash2, X,
} from 'lucide-react'
import { api } from '../../data'
import { useStore } from '../../store'
import {
  IMAGE_ACCEPT, VIDEO_ACCEPT, cleanMediaTitle, extractMediaFiles, mediaKindFromSrc, resolveMediaFile,
} from '../../lib/media'
import { uid } from '../../lib/positions'
import {
  MOODBOARD_PRESET_TAGS,
  parseMoodboard,
  serializeMoodboard,
  type MoodboardColumns,
  type MoodboardData,
  type MoodboardFit,
  type MoodboardItem,
} from '../../lib/moodboard'
import { openLightbox, type LightboxSlide } from '../../components/ImageLightbox'

interface UploadingCard {
  tempId: string
  blobUrl: string
  caption: string
  tag: string
  isVideo: boolean
}

interface TagPopoverState {
  itemId: string
  left: number
  top: number
}

const BOARD_ACCEPT = `${IMAGE_ACCEPT},${VIDEO_ACCEPT}`

function MoodboardCard({
  item,
  fit,
  locked,
  sortable,
  overlay,
  onOpen,
  onUpdateCaption,
  onOpenTagMenu,
  onDelete,
}: {
  item: MoodboardItem
  fit: MoodboardFit
  locked: boolean
  sortable: boolean
  overlay?: boolean
  onOpen: () => void
  onUpdateCaption: (caption: string) => void
  onOpenTagMenu: (rect: DOMRect) => void
  onDelete: () => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: overlay || !sortable,
  })
  const [broken, setBroken] = useState(false)
  useEffect(() => { setBroken(false) }, [item.src])
  const isVideo = mediaKindFromSrc(item.src) === 'video'

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={'mb-card' + (isDragging ? ' dragging' : '') + (overlay ? ' overlay' : '')}
    >
      <div className={'mb-media fit-' + fit} onClick={() => !broken && onOpen()}>
        {broken ? (
          <div className="mb-broken">
            <ImagePlus size={20} />
            <span>Не удалось загрузить</span>
          </div>
        ) : isVideo ? (
          <>
            <video
              src={item.src}
              muted
              loop
              playsInline
              preload="metadata"
              onMouseEnter={(e) => { void e.currentTarget.play().catch(() => {}) }}
              onMouseLeave={(e) => { e.currentTarget.pause(); e.currentTarget.currentTime = 0 }}
              onError={() => setBroken(true)}
            />
            <span className="mb-video-pill"><Play size={10} />Видео</span>
          </>
        ) : (
          <img
            src={item.src}
            alt={item.caption || 'Референс'}
            loading="lazy"
            draggable={false}
            onError={() => setBroken(true)}
          />
        )}

        <div className="mb-overlay-top" onClick={(e) => e.stopPropagation()}>
          {!locked ? (
            <button
              type="button"
              className={'mb-tag-btn' + (item.tag ? ' has-tag' : '')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                onOpenTagMenu(e.currentTarget.getBoundingClientRect())
              }}
              title="Категория референса"
            >
              <Tag size={10} />
              <span>{item.tag || 'Тег'}</span>
            </button>
          ) : item.tag ? (
            <span className="mb-tag-btn has-tag">{item.tag}</span>
          ) : <span />}

          <div className="mb-overlay-actions">
            {!locked && sortable && (
              <button
                type="button"
                className="mb-act-btn drag"
                title="Перетащить референс"
                {...attributes}
                {...listeners}
              >
                <GripVertical size={13} />
              </button>
            )}
            <button
              type="button"
              className="mb-act-btn"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); onOpen() }}
              title="Открыть на весь экран"
            >
              <Maximize2 size={12} />
            </button>
            {!locked && (
              <button
                type="button"
                className="mb-act-btn danger"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); onDelete() }}
                title="Удалить референс"
              >
                <Trash2 size={12} />
              </button>
            )}
          </div>
        </div>
      </div>

      {!locked ? (
        <div className="mb-caption" onPointerDown={(e) => e.stopPropagation()}>
          <input
            className="mb-caption-input"
            placeholder="Добавить подпись…"
            value={item.caption}
            onChange={(e) => onUpdateCaption(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </div>
      ) : item.caption.trim() ? (
        <div className="mb-caption">
          <span className="mb-caption-text">{item.caption}</span>
        </div>
      ) : null}
    </div>
  )
}

export default function MoodboardView({
  content,
  onChange,
  onUploadingChange,
  locked = false,
}: {
  content: string
  onChange: (nextContent: string) => void
  onUploadingChange?: (uploading: boolean) => void
  locked?: boolean
}) {
  const toast = useStore((s) => s.toast)
  const [board, setBoard] = useState<MoodboardData>(() => parseMoodboard(content))
  const [uploadingCards, setUploadingCards] = useState<UploadingCard[]>([])
  const [activeTag, setActiveTag] = useState<string>('')
  const [dragOver, setDragOver] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [urlOpen, setUrlOpen] = useState(false)
  const [urlValue, setUrlValue] = useState('')
  const [urlCaption, setUrlCaption] = useState('')
  const [tagPopover, setTagPopover] = useState<TagPopoverState | null>(null)
  const [customTag, setCustomTag] = useState('')

  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const lastEmittedRef = useRef(content)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onUploadingRef = useRef(onUploadingChange)
  onUploadingRef.current = onUploadingChange

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))

  useEffect(() => {
    if (content !== lastEmittedRef.current) {
      lastEmittedRef.current = content
      setBoard(parseMoodboard(content))
    }
  }, [content])

  useEffect(() => {
    onUploadingRef.current?.(uploadingCards.length > 0)
  }, [uploadingCards.length])

  useEffect(() => {
    if (!tagPopover) return
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('.mb-tag-popover')) {
        setTagPopover(null)
        setCustomTag('')
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setTagPopover(null)
        setCustomTag('')
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [tagPopover])

  const updateBoard = useCallback((updater: (prev: MoodboardData) => MoodboardData) => {
    setBoard((prev) => {
      const next = updater(prev)
      const serialized = serializeMoodboard(next)
      lastEmittedRef.current = serialized
      onChangeRef.current(serialized)
      return next
    })
  }, [])

  const uploadBatch = useCallback(async (files: File[]) => {
    if (locked) return
    const visualFiles = files
      .map((file) => ({ file, resolved: resolveMediaFile(file) }))
      .filter((x): x is { file: File; resolved: NonNullable<ReturnType<typeof resolveMediaFile>> } =>
        x.resolved !== null && (x.resolved.kind === 'image' || x.resolved.kind === 'video'),
      )
    if (visualFiles.length === 0) return

    const inheritedTag = activeTag
    const pending: UploadingCard[] = visualFiles.map(({ file, resolved }) => ({
      tempId: crypto.randomUUID(),
      blobUrl: URL.createObjectURL(file),
      caption: cleanMediaTitle(file, resolved.kind),
      tag: inheritedTag,
      isVideo: resolved.kind === 'video',
    }))

    setUploadingCards((prev) => [...prev, ...pending])

    await Promise.all(
      visualFiles.map(async ({ file }, idx) => {
        const stub = pending[idx]
        try {
          const remoteUrl = await api.uploadMedia(file)
          const item: MoodboardItem = {
            id: uid(),
            src: remoteUrl,
            caption: stub.caption,
            tag: stub.tag,
            created_at: new Date().toISOString(),
          }
          updateBoard((prev) => ({ ...prev, items: [...prev.items, item] }))
        } catch (err) {
          toast('Не удалось загрузить референс: ' + (err as Error).message)
        } finally {
          setUploadingCards((prev) => prev.filter((c) => c.tempId !== stub.tempId))
          setTimeout(() => URL.revokeObjectURL(stub.blobUrl), 2500)
        }
      }),
    )
  }, [locked, activeTag, updateBoard, toast])

  useEffect(() => {
    if (locked) return
    const onPaste = (e: ClipboardEvent) => {
      if (document.querySelector('.overlay')) return
      const files = extractMediaFiles(e.clipboardData)
      if (files.length === 0) return
      e.preventDefault()
      void uploadBatch(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [locked, uploadBatch])

  const usedTags = useMemo(() => {
    const counts = new Map<string, number>()
    for (const it of board.items) {
      if (it.tag.trim()) counts.set(it.tag.trim(), (counts.get(it.tag.trim()) ?? 0) + 1)
    }
    return Array.from(counts.entries())
  }, [board.items])

  useEffect(() => {
    if (activeTag && !board.items.some((it) => it.tag.trim() === activeTag)) {
      setActiveTag('')
    }
  }, [activeTag, board.items])

  const visibleItems = useMemo(
    () => (activeTag ? board.items.filter((it) => it.tag.trim() === activeTag) : board.items),
    [board.items, activeTag],
  )

  const gallerySlides = useMemo<LightboxSlide[]>(
    () => visibleItems.map((it) => ({ src: it.src, alt: it.caption || it.tag || 'Референс' })),
    [visibleItems],
  )

  const canSort = !locked && !activeTag
  const dragItem = dragId ? board.items.find((it) => it.id === dragId) : undefined

  const onDragEnd = (e: DragEndEvent) => {
    setDragId(null)
    const { active, over } = e
    if (!over || active.id === over.id) return
    updateBoard((prev) => {
      const from = prev.items.findIndex((it) => it.id === active.id)
      const to = prev.items.findIndex((it) => it.id === over.id)
      if (from < 0 || to < 0) return prev
      return { ...prev, items: arrayMove(prev.items, from, to) }
    })
  }

  const addByUrl = () => {
    const src = urlValue.trim()
    if (!/^https?:\/\//i.test(src)) {
      toast('Введите прямую ссылку, начинающуюся с https://')
      return
    }
    const item: MoodboardItem = {
      id: uid(),
      src,
      caption: urlCaption.trim(),
      tag: activeTag,
      created_at: new Date().toISOString(),
    }
    updateBoard((prev) => ({ ...prev, items: [...prev.items, item] }))
    setUrlValue('')
    setUrlCaption('')
    setUrlOpen(false)
  }

  const setItemTag = (itemId: string, tag: string) => {
    const clean = tag.trim()
    updateBoard((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === itemId ? { ...it, tag: clean } : it)),
    }))
    setTagPopover(null)
    setCustomTag('')
  }

  const allTagOptions = useMemo(() => {
    const set = new Set<string>(MOODBOARD_PRESET_TAGS)
    usedTags.forEach(([t]) => set.add(t))
    return Array.from(set)
  }, [usedTags])

  const popoverItem = tagPopover ? board.items.find((it) => it.id === tagPopover.itemId) : undefined

  return (
    <div
      className={'moodboard-wrap' + (dragOver ? ' drag-over' : '')}
      onDragEnter={(e) => {
        if (locked || !e.dataTransfer?.types?.includes('Files')) return
        dragDepthRef.current += 1
        setDragOver(true)
      }}
      onDragOver={(e) => {
        if (locked || !e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
      }}
      onDragLeave={(e) => {
        if (locked || !e.dataTransfer?.types?.includes('Files')) return
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
        if (dragDepthRef.current === 0) setDragOver(false)
      }}
      onDrop={(e) => {
        if (locked) return
        dragDepthRef.current = 0
        setDragOver(false)
        const files = extractMediaFiles(e.dataTransfer)
        if (files.length === 0) return
        e.preventDefault()
        void uploadBatch(files)
      }}
    >
      <div className="moodboard-toolbar">
        <div className="mb-filter-row">
          <button
            type="button"
            className={'filter-chip' + (!activeTag ? ' on' : '')}
            onClick={() => setActiveTag('')}
          >
            Все · {board.items.length}
          </button>
          {usedTags.map(([tag, count]) => (
            <button
              key={tag}
              type="button"
              className={'filter-chip' + (activeTag === tag ? ' on' : '')}
              onClick={() => setActiveTag(activeTag === tag ? '' : tag)}
            >
              {tag} · {count}
            </button>
          ))}
        </div>

        <div className="mb-tools-right">
          <div className="seg sm" title="Количество колонок">
            {([2, 3, 4] as MoodboardColumns[]).map((cols) => (
              <button
                key={cols}
                type="button"
                className={board.columns === cols ? 'on' : ''}
                onClick={() => updateBoard((p) => ({ ...p, columns: cols }))}
              >
                {cols}×
              </button>
            ))}
          </div>

          <div className="seg sm" title="Отображение изображений">
            <button
              type="button"
              className={board.fit === 'cover' ? 'on' : ''}
              onClick={() => updateBoard((p) => ({ ...p, fit: 'cover' }))}
            >
              Плитка
            </button>
            <button
              type="button"
              className={board.fit === 'contain' ? 'on' : ''}
              onClick={() => updateBoard((p) => ({ ...p, fit: 'contain' }))}
            >
              Целиком
            </button>
          </div>

          {!locked && (
            <>
              <button
                type="button"
                className={'btn sm' + (urlOpen ? ' primary' : '')}
                onClick={() => setUrlOpen((v) => !v)}
                title="Добавить референс по ссылке"
              >
                <Link2 size={13} />Ссылка
              </button>
              <button
                type="button"
                className="btn primary sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <ImagePlus size={13} />Референсы
              </button>
            </>
          )}
        </div>
      </div>

      {!locked && urlOpen && (
        <div className="mb-url-bar">
          <input
            className="input"
            autoFocus
            placeholder="https://… (прямая ссылка на арт, скриншот или .mp4)"
            value={urlValue}
            onChange={(e) => setUrlValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addByUrl()
              if (e.key === 'Escape') setUrlOpen(false)
            }}
          />
          <input
            className="input mb-url-cap"
            placeholder="Подпись (необязательно)"
            value={urlCaption}
            onChange={(e) => setUrlCaption(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addByUrl()}
          />
          <button type="button" className="btn primary sm" onClick={addByUrl} disabled={!urlValue.trim()}>
            <Plus size={13} />Добавить
          </button>
          <button type="button" className="icon-btn sm" onClick={() => setUrlOpen(false)} title="Отмена">
            <X size={14} />
          </button>
        </div>
      )}

      {board.items.length === 0 && uploadingCards.length === 0 ? (
        <div
          className="moodboard-empty"
          onClick={() => !locked && fileInputRef.current?.click()}
          role={locked ? undefined : 'button'}
          tabIndex={locked ? undefined : 0}
          onKeyDown={(e) => { if (!locked && (e.key === 'Enter' || e.key === ' ')) fileInputRef.current?.click() }}
        >
          <span className="mb-empty-ic"><ImagePlus size={26} /></span>
          <div className="mb-empty-title">Соберите мудборд проекта</div>
          <div className="mb-empty-sub">
            {locked
              ? 'На этом мудборде пока нет референсов.'
              : 'Перетащите сюда пачку референсов локаций, персонажей и UI, нажмите Ctrl + V или выберите файлы.'}
          </div>
          {!locked && (
            <button
              type="button"
              className="btn primary"
              onClick={(e) => { e.stopPropagation(); fileInputRef.current?.click() }}
            >
              <ImagePlus size={15} />Выбрать изображения
            </button>
          )}
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragStart={(e: DragStartEvent) => setDragId(String(e.active.id))}
          onDragEnd={onDragEnd}
          onDragCancel={() => setDragId(null)}
        >
          <SortableContext items={visibleItems.map((it) => it.id)} strategy={rectSortingStrategy}>
            <div className={`moodboard-grid cols-${board.columns}`}>
              {visibleItems.map((item, idx) => (
                <MoodboardCard
                  key={item.id}
                  item={item}
                  fit={board.fit}
                  locked={locked}
                  sortable={canSort}
                  onOpen={() => openLightbox(item.src, item.caption || item.tag || 'Референс', gallerySlides, idx)}
                  onUpdateCaption={(caption) =>
                    updateBoard((prev) => ({
                      ...prev,
                      items: prev.items.map((x) => (x.id === item.id ? { ...x, caption } : x)),
                    }))
                  }
                  onOpenTagMenu={(rect) => {
                    setTagPopover({
                      itemId: item.id,
                      left: Math.min(rect.left, window.innerWidth - 220),
                      top: Math.min(rect.bottom + 6, window.innerHeight - 260),
                    })
                    setCustomTag('')
                  }}
                  onDelete={() =>
                    updateBoard((prev) => ({
                      ...prev,
                      items: prev.items.filter((x) => x.id !== item.id),
                    }))
                  }
                />
              ))}

              {uploadingCards.map((u) => (
                <div key={u.tempId} className="mb-card uploading">
                  <div className={'mb-media fit-' + board.fit}>
                    {u.isVideo ? (
                      <video src={u.blobUrl} muted playsInline />
                    ) : (
                      <img src={u.blobUrl} alt={u.caption} draggable={false} />
                    )}
                    <span className="doc-img-uploading">
                      <Loader2 size={12} className="spin" />
                      Загрузка…
                    </span>
                  </div>
                  <div className="mb-caption">
                    <span className="mb-caption-text muted">{u.caption}</span>
                  </div>
                </div>
              ))}
            </div>
          </SortableContext>

          {createPortal(
            <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' }}>
              {dragItem ? (
                <MoodboardCard
                  item={dragItem}
                  fit={board.fit}
                  locked
                  sortable={false}
                  overlay
                  onOpen={() => {}}
                  onUpdateCaption={() => {}}
                  onOpenTagMenu={() => {}}
                  onDelete={() => {}}
                />
              ) : null}
            </DragOverlay>,
            document.body,
          )}
        </DndContext>
      )}

      {tagPopover && popoverItem && createPortal(
        <div
          className="mb-tag-popover glass"
          style={{ left: tagPopover.left, top: tagPopover.top }}
        >
          <div className="mb-tag-pop-head">Категория</div>
          <div className="mb-tag-pop-list">
            {allTagOptions.map((t) => (
              <button
                key={t}
                type="button"
                className={'mb-tag-opt' + (popoverItem.tag === t ? ' on' : '')}
                onClick={() => setItemTag(popoverItem.id, popoverItem.tag === t ? '' : t)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="mb-tag-pop-custom">
            <input
              className="input"
              placeholder="Своя категория, Enter"
              value={customTag}
              onChange={(e) => setCustomTag(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && customTag.trim()) setItemTag(popoverItem.id, customTag.trim())
              }}
            />
          </div>
          {popoverItem.tag && (
            <button
              type="button"
              className="btn ghost sm"
              style={{ width: '100%', justifyContent: 'center' }}
              onClick={() => setItemTag(popoverItem.id, '')}
            >
              Снять категорию
            </button>
          )}
        </div>,
        document.body,
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={BOARD_ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0) void uploadBatch(files)
        }}
      />
    </div>
  )
}
