import { useCallback, useEffect, useRef, type MutableRefObject } from 'react'
import { useStore } from '../store'
import { mergeText } from './merge'
import type { RichEditorHandle } from '../components/editor/LazyRichDocEditor'

const WARN_INTERVAL = 15000

/**
 * Согласует черновик в редакторе с текстом, пришедшим из хранилища.
 * Чужие правки в других местах вливаются в черновик, а при конфликте черновик остаётся на экране.
 * Возвращает функцию, которой нужно сообщить о собственном сохранении до записи в хранилище.
 */
export function useSyncedText({
  stored,
  local,
  setLocal,
  busy = false,
  editorApiRef,
}: {
  stored: string
  local: string
  setLocal: (v: string) => void
  busy?: boolean
  editorApiRef: MutableRefObject<RichEditorHandle | null>
}): (saved: string) => void {
  const baseRef = useRef(stored)
  const localRef = useRef(local)
  // Повторный рендер со старым черновиком не должен отменить только что принятую правку
  const renderedRef = useRef(local)
  if (renderedRef.current !== local) {
    renderedRef.current = local
    localRef.current = local
  }
  const warnedAt = useRef(0)

  useEffect(() => {
    // Во время загрузки файла редактор не трогаем: вольём чужие правки, когда она закончится
    if (busy) return
    const base = baseRef.current
    const draft = localRef.current
    baseRef.current = stored
    if (stored === base || stored === draft) return

    const take = (text: string) => {
      localRef.current = text
      editorApiRef.current?.applyRemote(text)
      setLocal(text)
    }
    const merged = mergeText(base, draft, stored)
    if (merged !== null) {
      take(merged)
      return
    }
    if (Date.now() - warnedAt.current < WARN_INTERVAL) return
    warnedAt.current = Date.now()
    useStore.getState().toast('Этот текст одновременно изменил другой участник. Ваш вариант сохранён', {
      actionLabel: 'Взять чужой',
      duration: 12000,
      onAction: () => take(stored),
    })
  }, [stored, busy, setLocal, editorApiRef])

  return useCallback((saved: string) => { baseRef.current = saved }, [])
}
