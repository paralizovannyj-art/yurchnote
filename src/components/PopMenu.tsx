import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useEsc } from './ui'

/** Меню, которое открывается под кнопкой и прижато к её краю */
export function PopMenu({ anchor, align = 'right', label, onClose, children }: {
  anchor: HTMLElement
  align?: 'left' | 'right'
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: 0, top: 0 })
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEsc(onClose)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const pad = 12
    const r = anchor.getBoundingClientRect()
    setPos({
      left: Math.max(pad, Math.min(align === 'left' ? r.left : r.right - el.offsetWidth, window.innerWidth - el.offsetWidth - pad)),
      top: Math.max(pad, Math.min(r.bottom + 6, window.innerHeight - el.offsetHeight - pad)),
    })
  }, [anchor, align])

  useEffect(() => {
    const close = () => closeRef.current()
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      // Нажатие на саму кнопку закрывает меню её же обработчиком
      if (!ref.current?.contains(target) && !anchor.contains(target)) close()
    }
    const onScroll = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [anchor])

  return createPortal(
    <div ref={ref} className="ctx-menu glass" role="menu" aria-label={label} style={pos} onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>,
    document.body,
  )
}
