import { describe, expect, test } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { docToMarkdown, markdownToDoc } from '../src/components/editor/markdownCodec'
import { findMentions } from '../src/lib/mentions'
import { noteMarkdown } from '../src/lib/legacyMoodboard'
import { mergeText } from '../src/lib/merge'
import { plural } from '../src/lib/plural'
import { buildArchive } from '../src/lib/exportData'
import { createLocalApi } from '../src/data/localApi'
import { GAMEDEV_TEMPLATES } from '../src/lib/templates'
import { memoryStorage } from './memoryStorage'

const roundTrip = (md: string) => docToMarkdown(markdownToDoc(md))

describe('Markdown в редакторе', () => {
  test.each([
    '# Заголовок\n\nтекст **жирный** *курсив* ~~нет~~ `код`',
    '- a\n  - b\n    - c\n- d',
    '5. пять\n6. шесть',
    '- [ ] x\n- [x] y',
    '```js\na\n\nb\n```',
    '| a | b |\n| --- | --- |\n| 1 | 2 |',
    '> цитата\n> ещё',
    '***оба***',
    'snake_case_name',
    '[[Задача]] и [[note:id|Заметка]]',
    '{red|красный} текст',
    'Привет, @Анна Мария!',
  ])('не меняется: %j', (md) => expect(roundTrip(md)).toBe(md))

  test.each([
    [':::toggle Лор *мира*\nвнутри\n\n- [ ] x\n:::\n\nпосле', '**Лор \\*мира\\***\n\nвнутри\n\n- [ ] x\n\nпосле'],
    [':::toggle-closed A\n:::toggle Спойлер\n```\n:::\n```\n:::\nb\n:::\nc', '**A**\n\n```\n:::\n```\n\nb\n\nc'],
  ])('старый спойлер становится обычным текстом: %j', (md, want) => {
    expect(roundTrip(md)).toBe(want)
    expect(roundTrip(want)).toBe(want)
  })

  test('шаблоны после первого сохранения больше не меняются', () => {
    for (const t of GAMEDEV_TEMPLATES) {
      const once = roundTrip(t.noteBody)
      expect(roundTrip(once)).toBe(once)
    }
  })

  test.each([
    ['код с обратной кавычкой', [{ type: 'text', text: 'a `b', marks: [{ type: 'code' }] }, { type: 'text', text: ' и ещё' }]],
    ['«!» вплотную к ссылке', [{ type: 'text', text: 'Смотри!' }, { type: 'text', text: 'тут', marks: [{ type: 'link', attrs: { href: 'https://a.b/c' } }] }]],
  ])('текст не портится при сохранении: %s', (_, content) => {
    const back = markdownToDoc(docToMarkdown({ type: 'doc', content: [{ type: 'paragraph', content }] })).content!
    expect(back).toHaveLength(1)
    expect(back[0].content!.map((n) => n.text).join('')).toBe(content.map((n) => n.text).join(''))
  })

  test('формы слов для чисел', () => {
    expect([1, 2, 5, 11, 12, 21, 22, 25, 111].map((n) => plural(n, 'а', 'и', '-')).join('')).toBe('аи---аи--')
  })

  test('ссылка со скобками ведёт туда же', () => {
    const link = (md: string) => markdownToDoc(md).content![0].content![0].marks![0].attrs!.href as string
    const md = '[Doom](https://ru.wikipedia.org/wiki/Doom_(1993))'
    expect(link(md)).toBe('https://ru.wikipedia.org/wiki/Doom_(1993)')
    expect(decodeURI(link(roundTrip(md))).replace('%28', '(').replace('%29', ')')).toBe(link(md))
  })
})

describe('слияние правок', () => {
  test('независимые правки объединяются, конфликт виден', () => {
    expect(mergeText('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe('A\nb\nC')
    expect(mergeText('a\nb', 'a1\nb', 'a2\nb')).toBeNull()
    expect(mergeText('a', 'a', 'b')).toBe('b')
    expect(mergeText('a', 'b', 'a')).toBe('b')
  })

  test('случайные правки разных строк не теряются', () => {
    let seed = 1
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let k = 0; k < 3000; k++) {
      const n = 4 + rnd(8)
      const base = Array.from({ length: n }, (_, i) => 'L' + i)
      const split = 1 + rnd(n - 2)
      const mine = [...base]
      const theirs = [...base]
      mine[rnd(split)] = 'mine'
      theirs[split + rnd(n - split)] = 'theirs'
      const want = base.map((x, i) => (mine[i] !== x ? mine[i] : theirs[i])).join('\n')
      expect(mergeText(base.join('\n'), mine.join('\n'), theirs.join('\n'))).toBe(want)
    }
  })
})

test('упоминания: длинные имена, регистр, почта и код', () => {
  const people = [['1', 'Анна'], ['2', 'Анна Мария'], ['3', 'Боб_1']].map(([id, name]) => ({ id, name, color: '', created_at: '' }))
  expect(findMentions('@Анна Мария, глянь', people)).toEqual(['2'])
  expect(findMentions('(@анна) и @Боб\\_1', people)).toEqual(['1', '3'])
  expect(findMentions('x@Анна.ру, @Аннабель, `@Анна`', people)).toEqual([])
})

test('старый мудборд становится заметкой с картинками и подписями', () => {
  const board = (json: string) => '<!--yurchnote:moodboard-->\n' + json
  const md = noteMarkdown(board(JSON.stringify({ version: 1, columns: 3, fit: 'cover', items: [
    { id: '1', src: 'https://a.b/x_(1).png', caption: 'Лес *ночью* [1]', tag: 'Локации' },
    { id: '2', src: 'https://a.b/clip.mp4', caption: '', tag: '' },
  ] })))
  expect(md).toBe('![Лес *ночью* 1](https://a.b/x_%281%29.png)\n\nЛес \\*ночью\\* [1] (Локации)\n\n![](https://a.b/clip.mp4)')
  expect(markdownToDoc(md).content!.map((n) => n.type)).toEqual(['docImage', 'paragraph', 'docVideo'])
  expect(noteMarkdown(board('{"items":[]}'))).toBe('')
  expect(noteMarkdown(board('{"items":[{'))).toBe(board('{"items":[{'))
  expect(noteMarkdown('обычный текст')).toBe('обычный текст')
})

test('архив содержит все данные и отдельные файлы', async () => {
  globalThis.localStorage = memoryStorage()
  const snap = await createLocalApi().loadAll()
  snap.notes.push({ ...snap.notes[0], id: 'dup', title: snap.notes[0].title.toUpperCase() }, { ...snap.notes[0], id: 'bad', title: 'a/b: "c"?' })
  const media = 'https://x.supabase.co/storage/v1/object/public/media/u/'
  Object.assign(snap.notes[1], { content: `![a|w=300](${media}1.png) ![b](${media}lost.png) ![c](https://other.site/2.png)`, cover_url: media + '1.png' })
  const loaded: string[] = []
  const archive = await buildArchive(snap, { tasks: [{ ...snap.tasks[0], id: 'gone', deleted_at: 'x' }] }, undefined, async (url) => {
    loaded.push(url)
    if (url.includes('lost')) throw new Error('404')
    return new Uint8Array([1, 2, 3])
  })
  const files = unzipSync(new Uint8Array(await new Blob(archive.parts as BlobPart[]).arrayBuffer()))
  expect(loaded.sort()).toEqual([media + '1.png', media + 'lost.png'])
  expect(archive.failed).toBe(1)
  expect([...files['Файлы/1.png']]).toEqual([1, 2, 3])
  const withMedia = Object.entries(files).find(([k]) => k.startsWith('Заметки/') && k.includes(snap.notes[1].title))![1]
  expect(strFromU8(withMedia)).toContain(`![a|w=300](../../Файлы/1.png) ![b](${media}lost.png) ![c](https://other.site/2.png)`)
  const names = Object.keys(files)
  expect(names.filter((n) => n.startsWith('Заметки/'))).toHaveLength(snap.notes.length)
  expect(names.filter((n) => n.startsWith('Задачи/'))).toHaveLength(snap.tasks.length)
  expect(Object.entries(files).filter(([k, f]) => k.startsWith('Заметки/') && strFromU8(f).includes('> ощущение от управления\n\n**Мария**'))).toHaveLength(1)
  expect(names.join()).not.toMatch(/[<>:"\\|?*]/)
  const data = JSON.parse(strFromU8(files['data.json']))
  expect(data.tasks).toHaveLength(snap.tasks.length + 1)
  expect(strFromU8(files['Задачи/В процессе/Управление персонажем.md'])).toContain('- [x] Бег и прыжок')
})
