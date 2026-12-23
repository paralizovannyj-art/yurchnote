import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Node } from '@tiptap/core'
import { AllSelection, EditorState, TextSelection } from '@tiptap/pm/state'
import { canMoveBlock, deleteBlock, duplicateBlock, moveBlock } from '../src/components/editor/blockActions'
import { docToMarkdown, markdownToDoc } from '../src/components/editor/markdownCodec'
import { linkTask, planTask, taskTitle } from '../src/components/editor/taskFromSelection'
import { findTask, parseTaskRef } from '../src/lib/taskRef'
import { normalizeHref } from '../src/lib/links'

const TaskRef = Node.create({ name: 'taskRef', group: 'inline', inline: true, atom: true, addAttributes: () => ({ taskId: { default: '' }, title: { default: '' } }), renderHTML: () => ['span'] })
const schema = getSchema([StarterKit, TaskRef])
const stateOf = (md: string) => EditorState.create({ doc: schema.nodeFromJSON(markdownToDoc(md)) })
const text = (s: EditorState) => docToMarkdown(s.doc.toJSON()).trim()
const second = (s: EditorState) => s.doc.child(0).nodeSize

describe('адрес ссылки', () => {
  it('дополняет и сохраняет обычные адреса', () => {
    expect(normalizeHref(' site.ru/path?a=1 ')).toBe('https://site.ru/path?a=1')
    expect(normalizeHref('HTTPS://site.ru')).toBe('https://site.ru')
    expect(normalizeHref('site.ru:8080/a')).toBe('https://site.ru:8080/a')
    expect(normalizeHref('localhost:5173')).toBe('https://localhost:5173')
    expect(normalizeHref('team@site.ru')).toBe('mailto:team@site.ru')
    expect(normalizeHref('сайт.рф')).toBe('https://сайт.рф')
  })
  it('не принимает опасное и случайный текст', () => {
    for (const bad of ['', 'javascript:alert(1)', 'data:text/html,x', 'просто текст', 'слово', 'https://']) {
      expect(normalizeHref(bad)).toBeNull()
    }
  })
})

describe('действия с блоком', () => {
  it('переносит блок вверх и вниз', () => {
    const s = stateOf('один\n\nдва\n\nтри')
    expect(text(s.apply(moveBlock(s, second(s), -1)!))).toBe(text(stateOf('два\n\nодин\n\nтри')))
    expect(text(s.apply(moveBlock(s, second(s), 1)!))).toBe(text(stateOf('один\n\nтри\n\nдва')))
    expect(canMoveBlock(s, 0, -1)).toBe(false)
  })
  it('дублирует и удаляет', () => {
    const s = stateOf('один\n\nдва')
    expect(text(s.apply(duplicateBlock(s, 0)!))).toBe(text(stateOf('один\n\nодин\n\nдва')))
    expect(text(s.apply(deleteBlock(s, 0)!))).toBe('два')
  })
  it('переносит пункт внутри списка', () => {
    const s = stateOf('- а\n- б')
    expect(text(s.apply(moveBlock(s, 1, 1)!))).toBe(text(stateOf('- б\n- а')))
  })
  it('после удаления единственного блока остаётся пустая заметка', () => {
    const s = stateOf('один')
    const next = s.apply(deleteBlock(s, 0)!)
    next.doc.check()
    expect(text(next)).toBe('')
  })
})

describe('задача из выделенного текста', () => {
  const select = (md: string, from: number, to: number) => {
    const s = stateOf(md)
    return s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)))
  }
  const run = (s: EditorState) => {
    const plan = planTask(s)!
    return { plan, out: text(s.apply(linkTask(s, plan, { id: 't-1', title: plan.title }))) }
  }

  it('короткую фразу заменяет ссылкой и не съедает пробелы', () => {
    const { plan, out } = run(select('надо сделать прыжок сегодня', 5, 21))
    expect(plan.title).toBe('сделать прыжок')
    expect(out).toBe('надо [[task:t-1|сделать прыжок]] сегодня')
  })
  it('несколько абзацев оставляет на месте и кладёт в описание', () => {
    const { plan, out } = run(select('первый\n\nвторой', 1, 15))
    expect(plan).toMatchObject({ title: 'первый', replace: false })
    expect(plan.description).toBe(text(stateOf('первый\n\nвторой')))
    expect(out).toBe(text(stateOf('первый\n\nвторой [[task:t-1|первый]]')))
  })
  it('не захватывает следующий абзац, если выделение кончается в его начале', () => {
    expect(run(select('первый\n\nвторой', 1, 9)).out).toBe(text(stateOf('[[task:t-1|первый]]\n\nвторой')))
  })
  it('сохраняет ссылки внутри выделения', () => {
    const { plan, out } = run(select('см [[Камера]] тут', 1, 10))
    expect(plan.replace).toBe(false)
    expect(plan.title).toBe('см Камера тут')
    expect(out).toContain('[[Камера]]')
  })
  it('работает, когда выделено всё', () => {
    const s = stateOf('один\n\nдва')
    expect(run(s.apply(s.tr.setSelection(new AllSelection(s.doc)))).out).toBe(text(stateOf('один\n\nдва [[task:t-1|один]]')))
  })
  it('название годится для ссылки и не бывает слишком длинным', () => {
    expect(taskTitle(' [баг]  note: \n прыжок ')).toBe('(баг) note: прыжок')
    expect(taskTitle('note: прыжок')).toBe('прыжок')
    expect(taskTitle('слово '.repeat(60)).length).toBeLessThanOrEqual(100)
  })
})

describe('ссылка на задачу', () => {
  it('сохраняет номер и читает старую запись', () => {
    for (const md of ['см [[task:a1-b2|Камера]] тут', 'см [[Камера]] тут', '- [ ] [[task:a1|Прыжок]]']) {
      expect(docToMarkdown(markdownToDoc(md)).trim()).toBe(md)
    }
    expect(parseTaskRef('task:a1-b2|Камера | тест')).toEqual({ taskId: 'a1-b2', title: 'Камера | тест' })
    expect(parseTaskRef('task: сделать')).toEqual({ taskId: '', title: 'task: сделать' })
  })
  it('находит переименованную задачу, а без номера ищет по названию', () => {
    const tasks = [{ id: 'a1', title: 'Новое имя' }, { id: 'a2', title: 'Камера' }]
    expect(findTask(tasks, { taskId: 'a1', title: 'Камера' })?.id).toBe('a1')
    expect(findTask(tasks, { taskId: '', title: 'камера ' })?.id).toBe('a2')
    expect(findTask(tasks, { taskId: 'нет', title: 'Камера' })?.id).toBe('a2')
    expect(findTask(tasks, { taskId: '', title: '' })).toBeUndefined()
  })
})
