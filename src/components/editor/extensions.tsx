import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react'
import { Check, Loader2, Maximize2, Plus, Trash2 } from 'lucide-react'
import { useStore } from '../../store'
import { prio, useOpenTask } from '../ui'
import { createTask } from '../../lib/tasks'
import { openLightbox } from '../ImageLightbox'
import { GlassAudioPlayer, GlassVideoPlayer } from '../MediaPlayers'

function DocImageView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const { src, alt, width, uploading } = node.attrs as {
    src: string
    alt: string
    width: number | null
    uploading: boolean
  }
  const imgRef = useRef<HTMLImageElement>(null)
  const editable = editor.isEditable

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const img = imgRef.current
    if (!img) return
    const startX = e.clientX
    const startW = img.getBoundingClientRect().width
    const maxW = img.parentElement?.parentElement?.clientWidth ?? 720

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(Math.max(140, Math.min(maxW, startW + (ev.clientX - startX))))
      updateAttributes({ width: nextW })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <NodeViewWrapper
      className={'doc-img-block' + (selected ? ' selected' : '') + (uploading ? ' uploading' : '')}
      data-drag-handle
    >
      <div className="doc-img-frame" style={width ? { width: `${width}px`, maxWidth: '100%' } : undefined}>
        <img
          ref={imgRef}
          src={src}
          alt={alt || ''}
          draggable={false}
          onClick={() => {
            if (!editable && !uploading) openLightbox(src, alt)
          }}
          onDoubleClick={() => {
            if (!uploading) openLightbox(src, alt)
          }}
        />

        {uploading && (
          <span className="doc-img-uploading">
            <Loader2 size={12} className="spin" />
            Загрузка…
          </span>
        )}

        {editable && !uploading && (
          <>
            <div className="doc-img-tools" contentEditable={false}>
              <button
                type="button"
                className={'doc-img-btn' + (width && width <= 300 ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); updateAttributes({ width: 280 }) }}
                title="Маленький размер"
              >
                S
              </button>
              <button
                type="button"
                className={'doc-img-btn' + (width && width > 300 && width <= 520 ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); updateAttributes({ width: 480 }) }}
                title="Средний размер"
              >
                M
              </button>
              <button
                type="button"
                className={'doc-img-btn' + (!width ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); updateAttributes({ width: null }) }}
                title="По ширине текста"
              >
                100%
              </button>
              <span className="doc-img-sep" />
              <button
                type="button"
                className="doc-img-btn"
                onMouseDown={(e) => { e.preventDefault(); openLightbox(src, alt) }}
                title="Открыть на весь экран"
              >
                <Maximize2 size={12} />
              </button>
              <button
                type="button"
                className="doc-img-btn danger"
                onMouseDown={(e) => { e.preventDefault(); deleteNode() }}
                title="Удалить изображение"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div
              className="doc-img-resize"
              contentEditable={false}
              onPointerDown={startResize}
              title="Потяните, чтобы изменить размер"
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  )
}

export const DocImage = Node.create({
  name: 'docImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      width: { default: null },
      uploading: { default: false },
      uploadId: { default: null },
    }
  },

  parseHTML() {
    return [{ tag: 'img[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['img', mergeAttributes(HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocImageView)
  },
})

function DocVideoView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const { src, alt, width, uploading } = node.attrs as {
    src: string
    alt: string
    width: number | null
    uploading: boolean
  }
  const frameRef = useRef<HTMLDivElement>(null)
  const editable = editor.isEditable

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const frame = frameRef.current
    if (!frame) return
    const startX = e.clientX
    const startW = frame.getBoundingClientRect().width
    const maxW = frame.parentElement?.clientWidth ?? 720

    const onMove = (ev: PointerEvent) => {
      const nextW = Math.round(Math.max(240, Math.min(maxW, startW + (ev.clientX - startX))))
      updateAttributes({ width: nextW })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  return (
    <NodeViewWrapper className={'doc-img-block doc-video-block' + (selected ? ' selected' : '') + (uploading ? ' uploading' : '')}>
      <div
        ref={frameRef}
        className="doc-img-frame doc-video-frame"
        style={width ? { width: `${width}px`, maxWidth: '100%' } : undefined}
      >
        <GlassVideoPlayer src={src} title={alt} uploading={uploading} />

        {editable && !uploading && (
          <>
            <div className="doc-img-tools" contentEditable={false} data-drag-handle>
              <button
                type="button"
                className={'doc-img-btn' + (width && width <= 340 ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); updateAttributes({ width: 320 }) }}
                title="Маленький размер"
              >
                S
              </button>
              <button
                type="button"
                className={'doc-img-btn' + (width && width > 340 && width <= 560 ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); updateAttributes({ width: 520 }) }}
                title="Средний размер"
              >
                M
              </button>
              <button
                type="button"
                className={'doc-img-btn' + (!width ? ' on' : '')}
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); updateAttributes({ width: null }) }}
                title="По ширине текста"
              >
                100%
              </button>
              <span className="doc-img-sep" />
              <button
                type="button"
                className="doc-img-btn danger"
                onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); deleteNode() }}
                title="Удалить видео"
              >
                <Trash2 size={12} />
              </button>
            </div>
            <div
              className="doc-img-resize"
              contentEditable={false}
              onPointerDown={startResize}
              title="Потяните, чтобы изменить размер"
            />
          </>
        )}
      </div>
    </NodeViewWrapper>
  )
}

export const DocVideo = Node.create({
  name: 'docVideo',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      width: { default: null },
      uploading: { default: false },
      uploadId: { default: null },
    }
  },

  parseHTML() {
    return [{ tag: 'video[data-doc-video]' }, { tag: 'video[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['video', mergeAttributes({ 'data-doc-video': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocVideoView)
  },
})

function DocAudioView({ node, deleteNode, selected, editor }: NodeViewProps) {
  const { src, alt, uploading } = node.attrs as {
    src: string
    alt: string
    uploading: boolean
  }
  const editable = editor.isEditable

  return (
    <NodeViewWrapper className={'doc-audio-block' + (selected ? ' selected' : '') + (uploading ? ' uploading' : '')}>
      <GlassAudioPlayer
        src={src}
        title={alt}
        uploading={uploading}
        onDelete={editable && !uploading ? deleteNode : undefined}
      />
    </NodeViewWrapper>
  )
}

export const DocAudio = Node.create({
  name: 'docAudio',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      alt: { default: '' },
      uploading: { default: false },
      uploadId: { default: null },
    }
  },

  parseHTML() {
    return [{ tag: 'audio[data-doc-audio]' }, { tag: 'audio[src]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['audio', mergeAttributes({ 'data-doc-audio': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocAudioView)
  },
})

function TaskRefView({ node }: NodeViewProps) {
  const title = String(node.attrs.title ?? '')
  const { tasks, columns, milestones } = useStore()
  const { open } = useOpenTask()

  const found = tasks.find((t) => t.title.toLowerCase() === title.toLowerCase())
  if (found) {
    const isDone = !!columns.find((c) => c.id === found.column_id)?.is_done
    const stage = milestones.find((m) => m.id === found.milestone_id)
    const p = prio(found.priority)
    return (
      <NodeViewWrapper as="span" className="doc-taskref-wrap">
        <button
          type="button"
          className={'task-ref' + (isDone ? ' done' : '')}
          contentEditable={false}
          title={stage ? `${found.title} · Этап: ${stage.title}` : found.title}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(found.id) }}
        >
          {isDone
            ? <span className="task-ref-check"><Check size={10} /></span>
            : <span className="dot" style={{ background: p.color }} />}
          <span>{found.title}</span>
        </button>
      </NodeViewWrapper>
    )
  }

  return (
    <NodeViewWrapper as="span" className="doc-taskref-wrap">
      <button
        type="button"
        className="task-ref missing"
        contentEditable={false}
        title={`Задача «${title}» ещё не создана — нажмите, чтобы создать`}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const t = createTask(title)
          if (t) open(t.id, true)
        }}
      >
        <Plus size={11} />
        <span>{title}</span>
      </button>
    </NodeViewWrapper>
  )
}

export const TaskRefNode = Node.create({
  name: 'taskRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      title: { default: '' },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-task-ref]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-task-ref': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(TaskRefView)
  },
})
