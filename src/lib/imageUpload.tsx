import { useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react'
import { api } from '../data'
import { useStore } from '../store'

export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif'

function cleanAlt(file: File): string {
  const base = file.name ? file.name.replace(/\.[^.]+$/, '').replace(/[[\]()]/g, '').trim() : ''
  return base || 'скриншот'
}

export function useImageUpload(
  setValue: (updater: (prev: string) => string) => void,
  textareaRef?: RefObject<HTMLTextAreaElement | null>,
  onBeforeInsert?: () => void,
) {
  const [uploadingCount, setUploadingCount] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const uploadFiles = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (imgs.length === 0) return
    onBeforeInsert?.()

    for (const file of imgs) {
      const token = `#uploading-${crypto.randomUUID().slice(0, 8)}`
      const placeholder = `![Загрузка…](${token})`
      const el = textareaRef?.current

      setValue((prev) => {
        if (el && document.activeElement === el) {
          const start = el.selectionStart ?? prev.length
          const end = el.selectionEnd ?? prev.length
          const before = prev.slice(0, start)
          const after = prev.slice(end)
          const lead = before && !before.endsWith('\n') ? '\n' : ''
          const trail = after && !after.startsWith('\n') ? '\n' : ''
          return before + lead + placeholder + trail + after
        }
        const lead = prev && !prev.endsWith('\n') ? '\n' : ''
        return prev + lead + placeholder
      })

      setUploadingCount((c) => c + 1)
      try {
        const url = await api.uploadImage(file)
        const alt = cleanAlt(file)
        setValue((prev) => prev.replace(placeholder, `![${alt}](${url})`))
      } catch (err) {
        setValue((prev) => prev.replace(placeholder, '').replace(/\n{3,}/g, '\n\n'))
        useStore.getState().toast('Не удалось загрузить изображение: ' + (err as Error).message)
      } finally {
        setUploadingCount((c) => Math.max(0, c - 1))
      }
    }
  }

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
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
  }

  const onDragOver = (e: DragEvent<HTMLTextAreaElement>) => {
    if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
      e.preventDefault()
    }
  }

  const onDrop = (e: DragEvent<HTMLTextAreaElement>) => {
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
    if (files.length === 0) return
    e.preventDefault()
    void uploadFiles(files)
  }

  const openFilePicker = () => {
    inputRef.current?.click()
  }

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

  return {
    uploading: uploadingCount > 0,
    onPaste,
    onDrop,
    onDragOver,
    openFilePicker,
    fileInput,
  }
}
