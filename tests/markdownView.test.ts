import { expect, test, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StaticRouter } from 'react-router-dom'
import { memoryStorage } from './memoryStorage'

vi.stubGlobal('localStorage', memoryStorage())
const { MarkdownView } = await import('../src/components/MarkdownView')

const render = (md: string) =>
  renderToStaticMarkup(createElement(StaticRouter, { location: '/' }, createElement(MarkdownView, { children: md })))

test('ссылка на телефон открывается, опасная схема — нет', () => {
  expect(render('[звонок](tel:+79990001122)')).toContain('href="tel:+79990001122"')
  expect(render('[x](javascript:alert(1))')).not.toContain('javascript:')
})

test('оглавление показывает названия упомянутых заметок и задач', () => {
  const html = render('[[toc]]\n\n## План [[note:n9|Лор мира]]\n\n## [[task:t9|Прыжок]]')
  const items = [...html.matchAll(/doc-toc-item[^>]*>([^<]*)</g)].map((m) => m[1])
  expect(items).toEqual(['План Лор мира', 'Прыжок'])
})
