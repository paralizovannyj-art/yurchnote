import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Mark, Node, mergeAttributes, type Editor } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, useEditorState, type NodeViewProps } from '@tiptap/react'
import { Check, ChevronRight, LayoutGrid, Loader2, Maximize2, Plus, Trash2, X } from 'lucide-react'
import { usePick } from '../../store'
import { prio, useOpenTask } from '../ui'
import { createTask } from '../../lib/tasks'
import { requestOpenNote } from '../../lib/notesNav'
import { isMoodboardContent } from '../../lib/moodboard'
import { uid } from '../../lib/positions'
import { openLightbox } from '../ImageLightbox'
import { GlassAudioPlayer, GlassVideoPlayer } from '../MediaPlayers'
import { TocList } from '../TocList'
import { isTextColor } from '../../lib/textColors'
import { scrollToHeading, type DocHeading } from '../../lib/headings'
import type { CalloutVariant } from './markdownCodec'

export function extractHeadings(editor: Editor): DocHeading[] {
  const out: DocHeading[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'heading') {
      // Ссылки на задачи и заметки — отдельные узлы, в textContent их нет
      const text = node
        .textBetween(0, node.content.size, '', (leaf) => (leaf.type.name === 'hardBreak' ? ' ' : String(leaf.attrs.title || (leaf.type.name === 'noteRef' ? 'Заметка' : ''))))
        .trim()
      if (text) out.push({ id: `h-${pos}`, level: Number(node.attrs.level ?? 1), text, pos })
    }
  })
  return out
}

export const TextColor = Mark.create({
  name: 'textColor',

  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-text-color'),
        renderHTML: ({ color }) => (isTextColor(color) ? { 'data-text-color': color, class: `tc tc-${color}` } : {}),
      },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-text-color]', getAttrs: (el) => (isTextColor(el.getAttribute('data-text-color')) ? null : false) }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

function DocTocView({ deleteNode, selected, editor }: NodeViewProps) {
  const headings = useEditorState({ editor, selector: ({ editor: ed }) => extractHeadings(ed) })
  return (
    <NodeViewWrapper className={'doc-toc' + (selected ? ' selected' : '')} contentEditable={false}>
      <TocList
        headings={headings}
        onPick={(i) => {
          const dom = editor.view.nodeDOM(headings[i].pos)
          if (dom instanceof HTMLElement) scrollToHeading(dom)
        }}
      />
      {editor.isEditable && (
        <button type="button" className="doc-toc-del" onClick={deleteNode} title="Удалить оглавление" aria-label="Удалить оглавление">
          <Trash2 size={12} />
        </button>
      )}
    </NodeViewWrapper>
  )
}

export const DocToc = Node.create({
  name: 'docToc',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-doc-toc]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-doc-toc': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocTocView)
  },
})

export const CALLOUT_META: Record<CalloutVariant, { emoji: string; label: string }> = {
  idea: { emoji: '💡', label: 'Идея' },
  warn: { emoji: '⚠️', label: 'Важно' },
  game: { emoji: '🎮', label: 'Геймплей' },
  info: { emoji: '🔧', label: 'Техчасть' },
}

const CALLOUT_ORDER: CalloutVariant[] = ['idea', 'warn', 'game', 'info']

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

function DocTableView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const editable = editor.isEditable
  const wrapRef = useRef<HTMLDivElement>(null)
  const rawHeaders = Array.isArray(node.attrs.headers) ? (node.attrs.headers as string[]) : ['Параметр', 'Значение', 'Заметка']
  const headers = rawHeaders.length > 0 ? rawHeaders : ['Параметр', 'Значение']
  const colCount = headers.length
  const rawRows = Array.isArray(node.attrs.rows) ? (node.attrs.rows as string[][]) : [['', '', '']]
  const rows = rawRows.length > 0
    ? rawRows.map((r) => Array.from({ length: colCount }, (_, i) => String(r?.[i] ?? '')))
    : [Array.from({ length: colCount }, () => '')]

  const setHeader = (c: number, val: string) => {
    const next = [...headers]
    next[c] = val
    updateAttributes({ headers: next })
  }

  const setCell = (r: number, c: number, val: string) => {
    const next = rows.map((row, ri) => (ri === r ? row.map((cell, ci) => (ci === c ? val : cell)) : row))
    updateAttributes({ rows: next })
  }

  const addRow = (focusFirst = false) => {
    const next = [...rows, Array.from({ length: colCount }, () => '')]
    updateAttributes({ rows: next })
    if (focusFirst) {
      const targetRow = next.length - 1
      setTimeout(() => {
        wrapRef.current?.querySelector<HTMLInputElement>(`input[data-dt-cell="${targetRow}:0"]`)?.focus()
      }, 0)
    }
  }

  const removeRow = (r: number) => {
    if (rows.length <= 1) return
    updateAttributes({ rows: rows.filter((_, i) => i !== r) })
  }

  const addCol = () => {
    const nextHeaders = [...headers, `Столбец ${headers.length + 1}`]
    const nextRows = rows.map((row) => [...row, ''])
    updateAttributes({ headers: nextHeaders, rows: nextRows })
    const targetCol = nextHeaders.length - 1
    setTimeout(() => {
      wrapRef.current?.querySelector<HTMLInputElement>(`input[data-dt-cell="-1:${targetCol}"]`)?.focus()
    }, 0)
  }

  const removeCol = (c: number) => {
    if (headers.length <= 1) return
    updateAttributes({
      headers: headers.filter((_, i) => i !== c),
      rows: rows.map((row) => row.filter((_, i) => i !== c)),
    })
  }

  const focusCell = (r: number, c: number) => {
    wrapRef.current?.querySelector<HTMLInputElement>(`input[data-dt-cell="${r}:${c}"]`)?.focus()
  }

  const onCellKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>, r: number, c: number) => {
    e.stopPropagation()
    if (e.key === 'Tab') {
      e.preventDefault()
      if (e.shiftKey) {
        if (c > 0) focusCell(r, c - 1)
        else if (r > -1) focusCell(r - 1, colCount - 1)
      } else {
        if (c + 1 < colCount) focusCell(r, c + 1)
        else if (r + 1 < rows.length) focusCell(r + 1, 0)
        else addRow(true)
      }
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (r + 1 < rows.length) focusCell(r + 1, c)
      else {
        const targetRow = rows.length
        updateAttributes({ rows: [...rows, Array.from({ length: colCount }, () => '')] })
        setTimeout(() => focusCell(targetRow, c), 0)
      }
    } else if (e.key === 'ArrowDown' && r + 1 < rows.length) {
      e.preventDefault()
      focusCell(r + 1, c)
    } else if (e.key === 'ArrowUp' && r > -1) {
      e.preventDefault()
      focusCell(r - 1, c)
    }
  }

  return (
    <NodeViewWrapper
      className={'doc-table-card' + (selected ? ' selected' : '') + (!editable ? ' readonly' : '')}
      contentEditable={false}
    >
      <div
        ref={wrapRef}
        className="dt-inner"
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="dt-scroll">
          <table className="dt-table">
            <thead>
              <tr>
                {headers.map((h, ci) => (
                  <th key={ci}>
                    <div className="dt-th-wrap">
                      {editable ? (
                        <input
                          className="dt-input head"
                          data-dt-cell={`-1:${ci}`}
                          value={h}
                          placeholder={`Столбец ${ci + 1}`}
                          onChange={(e) => setHeader(ci, e.target.value)}
                          onKeyDown={(e) => onCellKeyDown(e, -1, ci)}
                        />
                      ) : (
                        <span className="dt-text head">{h || '—'}</span>
                      )}
                      {editable && headers.length > 1 && (
                        <button
                          type="button"
                          className="dt-del-btn"
                          onClick={() => removeCol(ci)}
                          title="Удалить столбец"
                          aria-label="Удалить столбец"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  </th>
                ))}
                {editable && <th className="dt-row-act-col" />}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri}>
                  {row.map((cell, ci) => (
                    <td key={ci}>
                      {editable ? (
                        <input
                          className="dt-input"
                          data-dt-cell={`${ri}:${ci}`}
                          value={cell}
                          placeholder="—"
                          onChange={(e) => setCell(ri, ci, e.target.value)}
                          onKeyDown={(e) => onCellKeyDown(e, ri, ci)}
                        />
                      ) : (
                        <span className="dt-text">{cell}</span>
                      )}
                    </td>
                  ))}
                  {editable && (
                    <td className="dt-row-act-col">
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="dt-del-btn row"
                          onClick={() => removeRow(ri)}
                          title="Удалить строку"
                          aria-label="Удалить строку"
                        >
                          <X size={11} />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {editable && (
          <div className="dt-bar">
            <button type="button" className="dt-bar-btn" onClick={() => addRow(true)}>
              <Plus size={12} />Строка
            </button>
            <button type="button" className="dt-bar-btn" onClick={addCol}>
              <Plus size={12} />Столбец
            </button>
            <span className="dt-bar-hint">Tab / Enter — переход по ячейкам</span>
            <button
              type="button"
              className="dt-bar-btn danger"
              onClick={deleteNode}
              title="Удалить таблицу"
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  )
}

export const DocTable = Node.create({
  name: 'docTable',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      headers: { default: ['Параметр', 'Значение', 'Заметка'] },
      rows: { default: [['', '', ''], ['', '', '']] },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-doc-table]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-doc-table': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocTableView, {
      stopEvent: ({ event }) => {
        const t = event.target as HTMLElement | null
        return !!t?.closest('input, button')
      },
    })
  },
})

function DocCalloutView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const editable = editor.isEditable
  const rawVariant = String(node.attrs.variant ?? 'idea') as CalloutVariant
  const variant: CalloutVariant = CALLOUT_META[rawVariant] ? rawVariant : 'idea'
  const meta = CALLOUT_META[variant]

  const cycleVariant = () => {
    if (!editable) return
    const idx = CALLOUT_ORDER.indexOf(variant)
    updateAttributes({ variant: CALLOUT_ORDER[(idx + 1) % CALLOUT_ORDER.length] })
  }

  return (
    <NodeViewWrapper className={`doc-callout tone-${variant}` + (selected ? ' selected' : '')}>
      <button
        type="button"
        className="doc-callout-icon"
        contentEditable={false}
        onClick={cycleVariant}
        disabled={!editable}
        title={editable ? `${meta.label} — нажмите, чтобы сменить тип врезки` : meta.label}
      >
        {meta.emoji}
      </button>

      <div className="doc-callout-body">
        <NodeViewContent className="doc-callout-content" />
      </div>

      {editable && (
        <div className="doc-callout-tools" contentEditable={false}>
          {CALLOUT_ORDER.map((v) => (
            <button
              key={v}
              type="button"
              className={'doc-callout-tone-btn' + (v === variant ? ' on' : '')}
              onMouseDown={(e) => { e.preventDefault(); updateAttributes({ variant: v }) }}
              title={CALLOUT_META[v].label}
            >
              {CALLOUT_META[v].emoji}
            </button>
          ))}
          <button
            type="button"
            className="doc-callout-tone-btn danger"
            onMouseDown={(e) => { e.preventDefault(); deleteNode() }}
            title="Удалить врезку"
          >
            <Trash2 size={11} />
          </button>
        </div>
      )}
    </NodeViewWrapper>
  )
}

export const DocCallout = Node.create({
  name: 'docCallout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      variant: { default: 'idea' },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-doc-callout]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-doc-callout': '' }, HTMLAttributes), 0]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocCalloutView)
  },
})

function DocToggleView({ node, updateAttributes, deleteNode, selected, editor }: NodeViewProps) {
  const editable = editor.isEditable
  const attrOpen = node.attrs.open !== false
  const summary = String(node.attrs.summary ?? '')
  const [localOpen, setLocalOpen] = useState(attrOpen)

  useEffect(() => {
    setLocalOpen(attrOpen)
  }, [attrOpen])

  const isOpen = editable ? attrOpen : localOpen

  const toggleOpen = () => {
    if (editable) updateAttributes({ open: !attrOpen })
    else setLocalOpen((v) => !v)
  }

  return (
    <NodeViewWrapper className={'doc-toggle' + (isOpen ? ' is-open' : '') + (selected ? ' selected' : '')}>
      <div
        className="doc-toggle-head"
        contentEditable={false}
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).tagName !== 'INPUT') e.stopPropagation()
        }}
      >
        <button
          type="button"
          className="doc-toggle-arrow"
          onClick={toggleOpen}
          title={isOpen ? 'Свернуть блок' : 'Развернуть блок'}
          aria-expanded={isOpen}
        >
          <ChevronRight size={15} />
        </button>

        {editable ? (
          <input
            className="doc-toggle-input"
            value={summary}
            placeholder="Заголовок спойлера…"
            onChange={(e) => updateAttributes({ summary: e.target.value })}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.key === 'Enter') {
                e.preventDefault()
                if (!attrOpen) updateAttributes({ open: true })
                ;(e.currentTarget as HTMLInputElement).blur()
              }
            }}
          />
        ) : (
          <button type="button" className="doc-toggle-title" onClick={toggleOpen}>
            {summary || 'Спойлер'}
          </button>
        )}

        {editable && (
          <button
            type="button"
            className="doc-toggle-del"
            onClick={deleteNode}
            title="Удалить спойлер"
          >
            <Trash2 size={12} />
          </button>
        )}
      </div>

      <div className="doc-toggle-body" style={isOpen ? undefined : { display: 'none' }}>
        <NodeViewContent className="doc-toggle-content" />
      </div>
    </NodeViewWrapper>
  )
}

export const DocToggle = Node.create({
  name: 'docToggle',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      summary: { default: 'Спойлер' },
      open: { default: true },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-doc-toggle]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes({ 'data-doc-toggle': '' }, HTMLAttributes), 0]
  },

  addNodeView() {
    return ReactNodeViewRenderer(DocToggleView, {
      stopEvent: ({ event }) => {
        const t = event.target as HTMLElement | null
        return !!t?.closest('.doc-toggle-head')
      },
    })
  },
})

function NoteRefView({ node, updateAttributes, editor }: NodeViewProps) {
  const noteId = String(node.attrs.noteId ?? '').trim()
  const title = String(node.attrs.title ?? '').trim()
  const { notes, note_folders, add, me } = usePick('notes', 'note_folders', 'add', 'me')
  const { close } = useOpenTask()
  const navigate = useNavigate()

  const found =
    (noteId ? notes.find((n) => n.id === noteId) : undefined) ??
    (title ? notes.find((n) => n.title.trim().toLowerCase() === title.toLowerCase()) : undefined)

  if (found) {
    const isMb = isMoodboardContent(found.content)
    const folder = found.folder_id ? note_folders.find((f) => f.id === found.folder_id) : undefined
    return (
      <NodeViewWrapper as="span" className="doc-taskref-wrap">
        <button
          type="button"
          className={'note-ref' + (isMb ? ' moodboard' : '')}
          contentEditable={false}
          title={folder ? `${found.title} · Папка: ${folder.name}` : found.title}
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            requestOpenNote(found.id)
            close()
            navigate('/notes')
          }}
        >
          <span className="note-ref-ic">{found.icon || (isMb ? '🖼️' : '📄')}</span>
          <span>{found.title}</span>
          {isMb && <LayoutGrid size={11} className="note-ref-mb" />}
        </button>
      </NodeViewWrapper>
    )
  }

  const label = title || 'Заметка'
  return (
    <NodeViewWrapper as="span" className="doc-taskref-wrap">
      <button
        type="button"
        className="note-ref missing"
        contentEditable={false}
        title={`Заметка «${label}» не найдена — нажмите, чтобы создать`}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          const now = new Date().toISOString()
          const id = uid()
          const maxPos = notes.reduce((acc, n) => Math.max(acc, n.position ?? 0), 0)
          add('notes', {
            id,
            title: label,
            content: '',
            icon: '📄',
            folder_id: null,
            pinned: false,
            position: maxPos + 1,
            cover_url: null,
            cover_y: 50,
            updated_by: me?.id ?? null,
            updated_at: now,
            created_at: now,
          })
          if (editor.isEditable) updateAttributes({ noteId: id, title: label })
          requestOpenNote(id)
          close()
          navigate('/notes')
        }}
      >
        <Plus size={11} />
        <span>{label}</span>
      </button>
    </NodeViewWrapper>
  )
}

export const NoteRefNode = Node.create({
  name: 'noteRef',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      noteId: { default: '' },
      title: { default: '' },
    }
  },

  parseHTML() {
    return [{ tag: 'span[data-note-ref]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ 'data-note-ref': '' }, HTMLAttributes)]
  },

  addNodeView() {
    return ReactNodeViewRenderer(NoteRefView)
  },
})

function TaskRefView({ node }: NodeViewProps) {
  const title = String(node.attrs.title ?? '')
  const { tasks, columns, milestones } = usePick('tasks', 'columns', 'milestones')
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
