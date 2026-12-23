import { useEditorState, type Editor } from '@tiptap/react'
import { Redo2, Undo2 } from 'lucide-react'

/** «Отменить» и «Повторить». Вместо disabled — aria-disabled: клик по неактивной кнопке не должен уводить курсор из текста. */
export function HistoryButtons({ editor }: { editor: Editor }) {
  const { canUndo, canRedo } = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({ canUndo: ed.can().undo(), canRedo: ed.can().redo() }),
  })

  return (
    <>
      <button
        type="button"
        className="rt-btn"
        aria-disabled={!canUndo}
        aria-label="Отменить"
        title="Отменить (Ctrl+Z)"
        onMouseDown={(e) => { e.preventDefault(); if (canUndo) editor.chain().focus().undo().run() }}
      >
        <Undo2 size={14} />
      </button>
      <button
        type="button"
        className="rt-btn"
        aria-disabled={!canRedo}
        aria-label="Повторить"
        title="Повторить (Ctrl+Y)"
        onMouseDown={(e) => { e.preventDefault(); if (canRedo) editor.chain().focus().redo().run() }}
      >
        <Redo2 size={14} />
      </button>
    </>
  )
}
