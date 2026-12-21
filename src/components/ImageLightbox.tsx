import { useCallback, useEffect, useState } from 'react'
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

function LightboxInner({ payload, onClose }: { payload: LightboxPayload; onClose: () => void }) {
  const [index, setIndex] = useState(payload.index)
  const [zoomed, setZoomed] = useState(false)
  useEsc(onClose)

  const total = payload.slides.length
  const item = payload.slides[Math.min(index, total - 1)] ?? payload.slides[0]
  const isVideo = mediaKindFromSrc(item.src) === 'video'

  const step = useCallback((dir: -1 | 1) => {
    if (total <= 1) return
    setZoomed(false)
    setIndex((i) => (i + dir + total) % total)
  }, [total])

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
            onClick={() => setZoomed((z) => !z)}
            title={zoomed ? 'По размеру окна' : 'Оригинальный масштаб'}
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
        className={'lightbox-stage' + (!isVideo && zoomed ? ' zoomed' : '')}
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
            className={'lightbox-img' + (zoomed ? ' zoomed' : '')}
            onClick={() => setZoomed((z) => !z)}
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
