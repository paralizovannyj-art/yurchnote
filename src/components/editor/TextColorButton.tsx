import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEditorState, type Editor } from '@tiptap/react'
import { Baseline, Check, RemoveFormatting } from 'lucide-react'
import { TEXT_COLORS, isTextColor } from '../../lib/textColors'
import { useEsc } from '../ui'

const WIDTH = 188

function ColorMenu({ editor, anchor, current, onClose }: {
  editor: Editor
  anchor: HTMLElement
  current: string | null
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEsc(onClose)

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.contains(t)) closeRef.current()
    }
    const onMove = () => closeRef.current()
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onMove, true)
    window.addEventListener('resize', onMove)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onMove, true)
      window.removeEventListener('resize', onMove)
    }
  }, [anchor])

  const rect = anchor.getBoundingClientRect()
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - WIDTH - 8))
  const top = Math.min(rect.bottom + 8, window.innerHeight - 140)

  const apply = (color: string | null) => {
    const chain = editor.chain().focus(undefined, { scrollIntoView: false })
    if (color) chain.setMark('textColor', { color }).run()
    else chain.unsetMark('textColor').run()
    onClose()
  }

  return createPortal(
    <div
      ref={ref}
      className="slash-menu color-menu"
      style={{ left, top, width: WIDTH }}
      role="menu"
      aria-label="Цвет текста"
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="color-grid">
        {TEXT_COLORS.map((c) => (
          <button
            key={c.id}
            type="button"
            role="menuitemradio"
            aria-checked={current === c.id}
            aria-label={c.label}
            title={c.label}
            className={'color-dot' + (current === c.id ? ' on' : '')}
            style={{ background: `var(--tc-${c.id})` }}
            onClick={() => apply(c.id)}
          >
            {current === c.id && <Check size={13} strokeWidth={3} />}
          </button>
        ))}
      </div>
      <button type="button" role="menuitem" className="slash-item color-reset" onClick={() => apply(null)}>
        <RemoveFormatting size={14} />
        Сбросить цвет
      </button>
    </div>,
    document.body,
  )
}

export function TextColorButton({ editor }: { editor: Editor }) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const current = useEditorState({
    editor,
    selector: ({ editor: ed }) => {
      const color = ed.getAttributes('textColor').color
      return isTextColor(color) ? color : null
    },
  })

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={'rt-btn' + (open ? ' on' : '')}
        style={current ? { color: `var(--tc-${current})` } : undefined}
        title="Цвет текста"
        aria-label="Цвет текста"
        aria-haspopup="menu"
        aria-expanded={open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Baseline size={14} />
      </button>
      {open && btnRef.current && (
        <ColorMenu editor={editor} anchor={btnRef.current} current={current} onClose={() => setOpen(false)} />
      )}
    </>
  )
}
