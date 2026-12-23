import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react'
import { mediaKindFromSrc } from '../lib/media'
import { useEsc } from './ui'

export interface LightboxSlide {
  src: string
  alt?: string
}

interface LightboxPayload {
  slides: LightboxSlide[]
  index: number
}

const EVENT_NAME = 'open-image-lightbox'

export function openLightbox(src: string, alt?: string, gallery?: LightboxSlide[], startIndex?: number) {
  const slides = gallery && gallery.length > 0 ? gallery : [{ src, alt }]
  const index = startIndex !== undefined && startIndex >= 0 && startIndex < slides.length ? startIndex : 0
  window.dispatchEvent(new CustomEvent<LightboxPayload>(EVENT_NAME, { detail: { slides, index } }))
}

interface Zoom {
  scale: number
  x: number
  y: number
}

/** Запас за краем экрана, чтобы верх фото можно было вытянуть из-под панели */
const PAN_MARGIN = 72

function clampPan(offset: number, center: number, size: number, viewport: number) {
  if (size <= viewport) return 0
  const limit = (size - viewport) / 2 + PAN_MARGIN
  const shift = center - viewport / 2
  return Math.min(limit - shift, Math.max(-limit - shift, offset))
}

function clampZoom(img: HTMLImageElement, { scale, x, y }: Zoom): Zoom {
  const { offsetLeft: left, offsetTop: top, offsetWidth: w, offsetHeight: h } = img
  return {
    scale,
    x: clampPan(x, left + w / 2, w * scale, window.innerWidth),
    y: clampPan(y, top + h / 2, h * scale, window.innerHeight),
  }
}

function LightboxInner({ payload, onClose }: { payload: LightboxPayload; onClose: () => void }) {
  const [index, setIndex] = useState(payload.index)
  const [zoom, setZoom] = useState<Zoom | null>(null)
  const [dragging, setDragging] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const dragRef = useRef<{ startX: number; startY: number; from: Zoom } | null>(null)
  const movedRef = useRef(false)
  const zoomed = zoom !== null
  useEsc(onClose)

  const total = payload.slides.length
  const item = payload.slides[Math.min(index, total - 1)] ?? payload.slides[0]
  const isVideo = mediaKindFromSrc(item.src) === 'video'

  const step = useCallback((dir: -1 | 1) => {
    if (total <= 1) return
    setZoom(null)
    setIndex((i) => (i + dir + total) % total)
  }, [total])

  /** Приближает к точке под курсором, без точки — к центру */
  const toggleZoom = (point?: { x: number; y: number }) => {
    const img = imgRef.current
    if (zoom || !img) { setZoom(null); return }
    // Размеры из вёрстки: на них не влияет незаконченная анимация
    const scale = Math.min(5, Math.max(2, img.naturalWidth / img.offsetWidth || 0))
    const dx = point ? point.x - (img.offsetLeft + img.offsetWidth / 2) : 0
    const dy = point ? point.y - (img.offsetTop + img.offsetHeight / 2) : 0
    setZoom(clampZoom(img, { scale, x: dx * (1 - scale), y: dy * (1 - scale) }))
  }

  const onPointerDown = (e: PointerEvent<HTMLImageElement>) => {
    movedRef.current = false
    if (!zoom || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { startX: e.clientX, startY: e.clientY, from: zoom }
  }
  const onPointerMove = (e: PointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = e.clientX - drag.startX
    const dy = e.clientY - drag.startY
    if (!movedRef.current && Math.hypot(dx, dy) < 5) return
    movedRef.current = true
    setDragging(true)
    setZoom(clampZoom(e.currentTarget, { ...drag.from, x: drag.from.x + dx, y: drag.from.y + dy }))
  }
  const endDrag = () => {
    dragRef.current = null
    setDragging(false)
  }

  useEffect(() => {
    if (total <= 1) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [total, step])

  return (
    <div
      className="overlay center lightbox-overlay"
      role="dialog"
      aria-label={item.alt || (isVideo ? 'Просмотр видео' : 'Просмотр изображения')}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="lightbox-bar glass">
        {total > 1 && <span className="lightbox-counter">{index + 1} / {total}</span>}
        <span className="lightbox-caption">{item.alt || (isVideo ? 'Видеоклип' : 'Изображение')}</span>
        {!isVideo && (
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => toggleZoom()}
            title={zoomed ? 'По размеру окна' : 'Приблизить'}
          >
            {zoomed ? <ZoomOut size={16} /> : <ZoomIn size={16} />}
          </button>
        )}
        {!item.src.startsWith('data:') && (
          <a
            className="icon-btn sm"
            href={item.src}
            target="_blank"
            rel="noopener noreferrer"
            title="Открыть оригинал"
          >
            <ExternalLink size={15} />
          </a>
        )}
        <button type="button" className="icon-btn sm" onClick={onClose} title="Закрыть (Esc)">
          <X size={16} />
        </button>
      </div>

      {total > 1 && (
        <>
          <button
            type="button"
            className="lightbox-nav prev glass"
            onClick={(e) => { e.stopPropagation(); step(-1) }}
            title="Предыдущий (←)"
            aria-label="Предыдущий"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            className="lightbox-nav next glass"
            onClick={(e) => { e.stopPropagation(); step(1) }}
            title="Следующий (→)"
            aria-label="Следующий"
          >
            <ChevronRight size={22} />
          </button>
        </>
      )}

      <div
        className="lightbox-stage"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        {isVideo ? (
          <video
            key={item.src}
            src={item.src}
            className="lightbox-video"
            controls
            autoPlay
            loop
            playsInline
          />
        ) : (
          <img
            key={item.src}
            src={item.src}
            alt={item.alt || ''}
            ref={imgRef}
            draggable={false}
            className={'lightbox-img' + (zoomed ? ' zoomed' : '') + (dragging ? ' dragging' : '')}
            style={zoom ? { transform: `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})` } : undefined}
            onClick={(e) => { if (!movedRef.current) toggleZoom({ x: e.clientX, y: e.clientY }) }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onWheel={(e) => {
              if (zoom) setZoom(clampZoom(e.currentTarget, { ...zoom, x: zoom.x - e.deltaX, y: zoom.y - e.deltaY }))
            }}
          />
        )}
      </div>
    </div>
  )
}

export function ImageLightbox() {
  const [payload, setPayload] = useState<LightboxPayload | null>(null)

  useEffect(() => {
    const h = (e: Event) => setPayload((e as CustomEvent<LightboxPayload>).detail)
    window.addEventListener(EVENT_NAME, h)
    return () => window.removeEventListener(EVENT_NAME, h)
  }, [])

  if (!payload || payload.slides.length === 0) return null
  return (
    <LightboxInner
      key={`${payload.index}-${payload.slides[payload.index]?.src ?? ''}`}
      payload={payload}
      onClose={() => setPayload(null)}
    />
  )
}
