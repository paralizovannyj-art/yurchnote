import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react'
import { Loader2, Plus, X } from 'lucide-react'
import { api } from '../data'
import { useStore } from '../store'
import { openLightbox } from '../components/ImageLightbox'

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif'

export interface MediaItem {
  id: string
  alt: string
  url: string
  uploading?: boolean
}

const MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^\s)]+|data:image\/[a-zA-Z0-9.+-]+;base64,[a-zA-Z0-9+/=]+)\)/g

function cleanAlt(file: File): string {
  const base = file.name ? file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim() : ''
  return base || 'скриншот'
}

export function splitMarkdownImages(md: string): { text: string; images: MediaItem[] } {
  const images: MediaItem[] = []
  let idx = 0
  const stripped = md.replace(MD_IMAGE_RE, (_m, alt: string, url: string) => {
    images.push({ id: `img-${idx++}-${url.slice(-12)}`, alt: alt || 'скриншот', url })
    return ''
  })
  if (images.length === 0) return { text: md, images: [] }
  const text = stripped.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '')
  return { text, images }
}

export function joinMarkdownImages(text: string, images: MediaItem[]): string {
  const ready = images.filter((i) => !i.uploading && i.url)
  if (ready.length === 0) return text
  const block = ready.map((i) => `![${i.alt || 'скриншот'}](${i.url})`).join('\n\n')
  if (!text.trim()) return block
  return `${text.trimEnd()}\n\n${block}`
}

export function MediaGallery({
  items,
  onRemove,
  onAdd,
  compact,
}: {
  items: MediaItem[]
  onRemove: (id: string) => void
  onAdd?: () => void
  compact?: boolean
}) {
  if (items.length === 0) return null
  return (
    <div className={'media-gallery' + (compact ? ' compact' : '')}>
      {items.map((img) => (
        <div key={img.id} className={'media-card' + (img.uploading ? ' uploading' : '')}>
          <img
            src={img.url}
            alt={img.alt}
            onClick={() => {
              if (!img.uploading) openLightbox(img.url, img.alt)
            }}
          />
          {img.uploading && (
            <span className="media-uploading">
              <Loader2 size={12} className="spin" />
              Загрузка…
            </span>
          )}
          <button
            type="button"
            className="media-remove"
            onClick={(e) => {
              e.stopPropagation()
              onRemove(img.id)
            }}
            title="Убрать фото"
            aria-label="Убрать фото"
          >
            <X size={13} />
          </button>
        </div>
      ))}
      {onAdd && (
        <button
          type="button"
          className="media-add-tile"
          onClick={onAdd}
          title="Прикрепить ещё фото или GIF"
          aria-label="Прикрепить ещё фото"
        >
          <Plus size={16} />
          {!compact && <span>Ещё</span>}
        </button>
      )}
    </div>
  )
}

export function useMediaEditor(
  externalMarkdown: string,
  textareaRef?: RefObject<HTMLTextAreaElement | null>,
  onBeforeInsert?: () => void,
) {
  const initial = useMemo(() => splitMarkdownImages(externalMarkdown), []) // eslint-disable-line react-hooks/exhaustive-deps
  const [text, setText] = useState<string>(initial.text)
  const [images, setImages] = useState<MediaItem[]>(initial.images)
  const inputRef = useRef<HTMLInputElement>(null)
  const blobUrlsRef = useRef<Set<string>>(new Set())

  const uploading = images.some((i) => i.uploading)
  const serialized = useMemo(() => joinMarkdownImages(text, images), [text, images])

  useEffect(() => {
    if (uploading) return
    if (document.activeElement === textareaRef?.current) return
    if (externalMarkdown !== serialized) {
      const parsed = splitMarkdownImages(externalMarkdown)
      setText(parsed.text)
      setImages(parsed.images)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalMarkdown])

  useEffect(() => {
    const blobs = blobUrlsRef.current
    return () => {
      blobs.forEach((u) => URL.revokeObjectURL(u))
      blobs.clear()
    }
  }, [])

  const uploadFiles = useCallback(async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (imgs.length === 0) return
    onBeforeInsert?.()

    for (const file of imgs) {
      const id = crypto.randomUUID()
      const blobUrl = URL.createObjectURL(file)
      blobUrlsRef.current.add(blobUrl)
      const alt = cleanAlt(file)
      setImages((prev) => [...prev, { id, alt, url: blobUrl, uploading: true }])

      try {
        const remoteUrl = await api.uploadImage(file)
        setImages((prev) =>
          prev.map((item) => (item.id === id ? { ...item, url: remoteUrl, uploading: false } : item)),
        )
      } catch (err) {
        setImages((prev) => prev.filter((item) => item.id !== id))
        useStore.getState().toast('Не удалось загрузить изображение: ' + (err as Error).message)
      } finally {
        setTimeout(() => {
          URL.revokeObjectURL(blobUrl)
          blobUrlsRef.current.delete(blobUrl)
        }, 1500)
      }
    }
  }, [onBeforeInsert])

  const removeImage = useCallback((id: string) => {
    setImages((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const reset = useCallback(() => {
    setText('')
    setImages([])
  }, [])

  const replaceFromMarkdown = useCallback((md: string) => {
    const parsed = splitMarkdownImages(md)
    setText(parsed.text)
    setImages(parsed.images)
  }, [])

  const onPaste = useCallback((e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items ?? [])
    const files: File[] = []
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile()
        if (f) files.push(f)
      }
    }
    if (files.length === 0) return
    e.preventDefault()
    void uploadFiles(files)
  }, [uploadFiles])

  const onDragOver = useCallback((e: DragEvent<HTMLElement>) => {
    if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
      e.preventDefault()
    }
  }, [])

  const onDrop = useCallback((e: DragEvent<HTMLElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    e.preventDefault()
    void uploadFiles(files)
  }, [uploadFiles])

  const openFilePicker = useCallback(() => {
    inputRef.current?.click()
  }, [])

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={IMAGE_ACCEPT}
      multiple
      style={{ display: 'none' }}
      onChange={(e) => {
        const files = Array.from(e.target.files ?? [])
        e.target.value = ''
        if (files.length > 0) void uploadFiles(files)
      }}
    />
  )

  const renderGallery = (compact = false) => (
    <MediaGallery items={images} onRemove={removeImage} onAdd={openFilePicker} compact={compact} />
  )

  return {
    text,
    setText,
    images,
    serialized,
    uploading,
    removeImage,
    reset,
    replaceFromMarkdown,
    onPaste,
    onDrop,
    onDragOver,
    openFilePicker,
    fileInput,
    renderGallery,
  }
}
