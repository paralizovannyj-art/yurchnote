import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export const keepSelectionKey = new PluginKey<boolean>('keepSelection')

/** Пока вводят адрес ссылки, курсор стоит в другом поле и браузер гасит выделение. Рисуем его сами. */
export const KeepSelection = Extension.create({
  name: 'keepSelection',
  addProseMirrorPlugins() {
    return [
      new Plugin<boolean>({
        key: keepSelectionKey,
        state: {
          init: () => false,
          apply: (tr, on) => (tr.getMeta(keepSelectionKey) as boolean | undefined) ?? on,
        },
        props: {
          decorations(state) {
            const { from, to, empty } = state.selection
            if (empty || !keepSelectionKey.getState(state)) return null
            return DecorationSet.create(state.doc, [Decoration.inline(from, to, { class: 'kept-selection' })])
          },
        },
      }),
    ]
  },
})
