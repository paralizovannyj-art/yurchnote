import { describe, expect, it } from 'vitest'
import { getSchema, Node } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state'
import {
  commentAt, commentMarksKey, commentMarksPlugin, commentOrder, currentAnchor, movedAnchors, selectionAnchor, setCommentMarks,
  type CommentMark,
} from '../src/components/editor/commentMarks'
import { markdownToDoc } from '../src/components/editor/markdownCodec'
import { findAnchor, makeAnchor } from '../src/lib/commentAnchor'

const TaskRef = Node.create({ name: 'taskRef', group: 'inline', inline: true, atom: true, addAttributes: () => ({ taskId: { default: '' }, title: { default: '' } }), renderHTML: () => ['span'] })
const schema = getSchema([StarterKit, TaskRef])
const parse = (md: string) => schema.nodeFromJSON(markdownToDoc(md))
const open = (md: string) => EditorState.create({ doc: parse(md), plugins: [commentMarksPlugin()] })

/** Позиция слова в документе */
function at(s: EditorState, word: string): number {
  let pos = -1
  s.doc.descendants((n, p) => { if (pos < 0 && n.isText && n.text!.includes(word)) pos = p + n.text!.indexOf(word) })
  return pos
}
const anchorOf = (s: EditorState, word: string) =>
  selectionAnchor(s.apply(s.tr.setSelection(TextSelection.create(s.doc, at(s, word), at(s, word) + word.length))))!
const mark = (id: string, s: EditorState, word: string): CommentMark => ({ id, resolved: false, ...anchorOf(s, word) })
const withMarks = (s: EditorState, ...items: CommentMark[]) => s.apply(setCommentMarks(s, items, null))
const edit = (s: EditorState, f: (tr: Transaction) => Transaction) => s.apply(f(s.tr))
const marked = (s: EditorState, id: string) => {
  const r = commentMarksKey.getState(s)!.ranges.get(id)
  return r ? s.doc.textBetween(r.from, r.to, '\n') : null
}
/** Чужая правка приходит заменой всего текста */
const remote = (s: EditorState, md: string) => edit(s, (tr) => tr.replaceWith(0, s.doc.content.size, parse(md).content).setMeta('preventUpdate', true))

const TEXT = 'Первый абзац про прыжок героя.\n\nВторой абзац про прыжок и рывок врага.'

describe('место комментария', () => {
  it('одинаковые слова различает по тексту вокруг', () => {
    const text = 'красный шар, синий шар, белый шар'
    const start = text.indexOf('шар', 15)
    const a = makeAnchor(text, { start, end: start + 3 })!
    expect(findAnchor('Вначале вставили шар. ' + text, a)).toEqual({ start: start + 22, end: start + 25 })
  })
  it('короткое слово в другом месте не считается тем же', () => {
    const a = makeAnchor('сначала герой делает рывок вперёд по полю', { start: 21, end: 26 })!
    expect(findAnchor('совсем другой текст, где рывок упомянут', a)).toBeNull()
  })
  it('без текста комментарий не создать', () => {
    expect(makeAnchor('а   б', { start: 1, end: 4 })).toBeNull()
    expect(makeAnchor('\uFFFC', { start: 0, end: 1 })).toBeNull()
  })
})

describe('комментарии в редакторе', () => {
  it('подсвечивают своё место, в том числе через несколько абзацев и ссылку на задачу', () => {
    const s = open('- пункт [[task:t1|Задача]] после\n- второй пункт')
    const from = at(s, 'пункт'), to = at(s, 'второй') + 6
    const anchor = selectionAnchor(s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to))))!
    const next = withMarks(s, { id: 'a', resolved: false, ...anchor })
    expect(commentMarksKey.getState(next)!.ranges.get('a')).toEqual({ from, to })
  })
  it('едут вместе с текстом, цитата не переписывается зря', () => {
    let s = open(TEXT)
    s = withMarks(s, mark('a', s, 'рывок'))
    s = edit(s, (tr) => tr.insertText('Вставка в начало. ', 1))
    expect(marked(s, 'a')).toBe('рывок')
    expect(movedAnchors(s)).toEqual([])
  })
  it('правка внутри цитаты даёт новую цитату, по которой её находят другие', () => {
    let s = open(TEXT)
    const old = mark('a', s, 'прыжок и рывок')
    s = withMarks(s, old)
    s = edit(s, (tr) => tr.insertText('двойной ', at(s, 'рывок')))
    expect(marked(s, 'a')).toBe('прыжок и двойной рывок')
    const [moved] = movedAnchors(s)
    expect(moved.anchor.quote).toBe('прыжок и двойной рывок')
    const other = open('Первый абзац про прыжок героя.\n\nВторой абзац про прыжок и двойной рывок врага.')
    expect(marked(withMarks(other, { id: 'a', resolved: false, ...moved.anchor }), 'a')).toBe('прыжок и двойной рывок')
    // Новая цитата ещё не дошла: выручают соседние слова
    expect(marked(withMarks(other, old), 'a')).toBe('прыжок и двойной рывок')
  })
  it('удалённый текст убирает подсветку, возвращённый — возвращает', () => {
    let s = open(TEXT)
    s = withMarks(s, mark('a', s, 'рывок врага'))
    const from = at(s, 'рывок врага')
    s = edit(s, (tr) => tr.delete(from, from + 11))
    expect(marked(s, 'a')).toBeNull()
    expect(movedAnchors(s)).toEqual([])
    s = edit(s, (tr) => tr.insertText('рывок врага', from))
    expect(marked(s, 'a')).toBe('рывок врага')
  })
  it('чужая правка не сбивает место', () => {
    let s = open(TEXT)
    s = withMarks(s, mark('a', s, 'рывок'))
    s = remote(s, '# Новый заголовок\n\n' + TEXT)
    expect(marked(s, 'a')).toBe('рывок')
    s = remote(s, 'Текст стёрли целиком')
    expect(marked(s, 'a')).toBeNull()
  })
  it('порядок идёт по тексту, под курсором находится самый короткий', () => {
    let s = open(TEXT)
    s = withMarks(s, mark('late', s, 'рывок'), mark('wide', s, 'прыжок и рывок врага'), mark('first', s, 'Первый'))
    expect(commentOrder(s)).toEqual(['first', 'wide', 'late'])
    expect(commentAt(s, at(s, 'рывок') + 2)).toBe('late')
    expect(currentAnchor(s, 'late')!.quote).toBe('рывок')
  })
})
