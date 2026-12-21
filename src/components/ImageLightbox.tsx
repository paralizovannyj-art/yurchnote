import { useEffect, useState } from 'react'
import { ExternalLink, X, ZoomIn, ZoomOut } from 'lucide-react'
import { mediaKindFromSrc } from '../lib/media'
import { useEsc } from './ui'

interface LightboxPayload {
  src: string
  alt?: string
}

const EVENT_NAME = 'open-image-lightbox'

export function openLightbox(src: string, alt?: string) {
  window.dispatchEvent(new CustomEvent<LightboxPayload>(EVENT_NAME, { detail: { src, alt } }))
}

function LightboxInner({ item, onClose }: { item: LightboxPayload; onClose: () => void }) {
  const [zoomed, setZoomed] = useState(false)
  const isVideo = mediaKindFromSrc(item.src) === 'video'
  useEsc(onClose)

  return (
    <div
      className="overlay center lightbox-overlay"
      role="dialog"
      aria-label={item.alt || (isVideo ? 'Просмотр видео' : 'Просмотр изображения')}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="lightbox-bar glass">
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

      <div
        className={'lightbox-stage' + (!isVideo && zoomed ? ' zoomed' : '')}
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        {isVideo ? (
          <video
            src={item.src}
            className="lightbox-video"
            controls
            autoPlay
            loop
            playsInline
          />
        ) : (
          <img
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
  const [item, setItem] = useState<LightboxPayload | null>(null)

  useEffect(() => {
    const h = (e: Event) => setItem((e as CustomEvent<LightboxPayload>).detail)
    window.addEventListener(EVENT_NAME, h)
    return () => window.removeEventListener(EVENT_NAME, h)
  }, [])

  if (!item) return null
  return <LightboxInner item={item} onClose={() => setItem(null)} />
}
