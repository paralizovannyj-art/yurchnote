import { useEffect, useRef, useState, type RefObject } from 'react'
import { Plus, X } from 'lucide-react'
import type { DocHeading } from '../../lib/headings'

const NARROW = '(max-width: 1100px)'

export function useNarrowToc() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches)
  useEffect(() => {
    const mq = window.matchMedia(NARROW)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}

/** Номер раздела, который сейчас читают: последний заголовок, ушедший под верх полотна. */
function currentIndex(canvas: HTMLElement): number {
  const bar = canvas.querySelector('.rich-toolbar')
  const edge = Math.max(0, canvas.getBoundingClientRect().top, bar?.getBoundingClientRect().bottom ?? 0) + 32
  let found = 0
  Array.from(canvas.querySelectorAll<HTMLElement>('.rich-prosemirror :is(h1, h2, h3)'))
    .filter((h) => h.textContent?.trim())
    .forEach((h, i) => {
      if (h.offsetParent && h.getBoundingClientRect().top <= edge) found = i
    })
  return found
}

export function NoteToc({ headings, canvasRef, overlay, locked, onPick, onAdd, onClose }: {
  headings: DocHeading[]
  canvasRef: RefObject<HTMLDivElement | null>
  overlay: boolean
  locked: boolean
  onPick: (pos: number) => void
  onAdd: () => void
  onClose: () => void
}) {
  const [active, setActive] = useState(0)
  const holdUntil = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let frame = 0
    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (Date.now() >= holdUntil.current) setActive(currentIndex(canvas))
      })
    }
    update()
    canvas.addEventListener('scroll', update, { passive: true })
    window.addEventListener('scroll', update, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      canvas.removeEventListener('scroll', update)
      window.removeEventListener('scroll', update)
    }
  }, [canvasRef, headings])

  useEffect(() => {
    const list = listRef.current
    const item = list?.children[active] as HTMLElement | undefined
    if (!list || !item) return
    if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop
    else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight
    }
  }, [active])

  return (
    <aside className={'gdd-toc' + (overlay ? ' overlay' : '')} aria-label="Оглавление">
      <div className="gdd-toc-head">
        <div className="gdd-toc-title">Оглавление</div>
        <button type="button" className="icon-btn sm" onClick={onClose} title="Скрыть оглавление" aria-label="Скрыть оглавление">
          <X size={13} />
        </button>
      </div>
      <div className="gdd-toc-list" ref={listRef}>
        {headings.map((h, i) => (
          <button
            key={i}
            type="button"
            className={`gdd-toc-item lvl-${h.level}` + (i === active ? ' on' : '')}
            aria-current={i === active ? 'location' : undefined}
            title={h.text}
            onClick={() => {
              // Пока идёт плавная прокрутка, подсвечен выбранный раздел, а не промежуточные
              holdUntil.current = Date.now() + 900
              setActive(i)
              onPick(h.pos)
            }}
          >
            {h.text}
          </button>
        ))}
        {headings.length === 0 && <div className="gdd-toc-empty">Разделов пока нет</div>}
      </div>
      {!locked && (
        <button type="button" className="gdd-toc-add" onClick={() => { holdUntil.current = 0; onAdd() }} title="Новый раздел в конце заметки">
          <Plus size={13} />Раздел
        </button>
      )}
    </aside>
  )
}
