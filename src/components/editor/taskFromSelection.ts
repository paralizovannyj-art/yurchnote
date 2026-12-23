import type { EditorState, Transaction } from '@tiptap/pm/state'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { docToMarkdown } from './markdownCodec'

/** Длиннее этого — уже не название, а описание */
const TITLE_MAX = 100

export interface TaskPlan {
  title: string
  /** Пусто, когда весь выделенный текст ушёл в название */
  description: string
  from: number
  to: number
  /** true — текст заменяется ссылкой, false — остаётся, а ссылка встаёт после него */
  replace: boolean
}

/** Ссылка хранится как [[task:id|Название]], поэтому скобки и «note:» в начале её сломали бы */
export function taskTitle(text: string): string {
  const clean = text
    .replace(/\[/g, '(').replace(/\]/g, ')').replace(/\\/g, '/')
    .replace(/\s+/g, ' ').trim()
    .replace(/^note:\s*/i, '')
  if (clean.length <= TITLE_MAX) return clean
  const cut = clean.slice(0, TITLE_MAX - 1)
  const space = cut.lastIndexOf(' ')
  return cut.slice(0, space > TITLE_MAX / 2 ? space : undefined).replace(/[\s.,;:—-]+$/, '') + '…'
}

export function planTask(state: EditorState): TaskPlan | null {
  const { doc, selection } = state
  const { from, $from, $to } = selection
  // Выделение, протянутое до начала следующей строки, саму эту строку не захватывает
  const to = $to.parent.inlineContent && $to.parentOffset > 0 ? $to.pos : Selection.near(doc.resolve(Math.max(from, $to.pos - 1)), -1).to
  if (to <= from) return null

  const oneBlock = $from.parent.inlineContent && $from.sameParent(doc.resolve(to))
  if (oneBlock) {
    let plain = true
    doc.nodesBetween(from, to, (node) => {
      // Ссылки и упоминания внутри выделения не теряем
      if (node.isInline && (!node.isText || node.marks.some((m) => m.type.name === 'link'))) plain = false
    })
    const text = doc.textBetween(from, to)
    const title = taskTitle(text)
    if (plain && title && text.trim().length <= TITLE_MAX) {
      return {
        title,
        description: '',
        from: from + (text.length - text.trimStart().length),
        to: to - (text.length - text.trimEnd().length),
        replace: true,
      }
    }
  }

  const lines = doc
    .textBetween(from, to, '\n', (leaf) => (leaf.type.name === 'hardBreak' ? '\n' : String(leaf.attrs.title ?? '')))
    .split('\n')
  const title = lines.map(taskTitle).find(Boolean)
  if (!title) return null
  return { title, description: docToMarkdown(doc.cut(from, to).toJSON()).trim(), from, to, replace: false }
}

export function linkTask(state: EditorState, plan: TaskPlan, task: { id: string; title: string }): Transaction {
  const { schema, tr } = state
  const ref = schema.nodes.taskRef.create({ taskId: task.id, title: task.title })
  if (plan.replace) {
    tr.replaceWith(plan.from, plan.to, ref)
    return tr.setSelection(TextSelection.create(tr.doc, plan.from + ref.nodeSize)).scrollIntoView()
  }
  const inText = state.doc.resolve(plan.to).parent.inlineContent
  tr.insert(plan.to, inText ? [schema.text(' '), ref] : schema.nodes.paragraph.create(null, ref))
  return tr.setSelection(TextSelection.create(tr.doc, plan.to + 1 + ref.nodeSize)).scrollIntoView()
}
