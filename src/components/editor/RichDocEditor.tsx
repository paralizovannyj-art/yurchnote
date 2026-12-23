import {
  useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import {
  CheckSquare, Code, Heading1, Heading2, Heading3,
  ImagePlus, Lightbulb, Link2, List, ListOrdered, Minus, Plus,
  Quote, Table2, TableOfContents, Type,
} from 'lucide-react'
import { api } from '../../data'
import { useStore } from '../../store'
import { Avatar, prio } from '../ui'
import { createTask } from '../../lib/tasks'
import { uid } from '../../lib/positions'
import { GAMEDEV_TEMPLATES } from '../../lib/templates'
import {
  ALL_MEDIA_ACCEPT, cleanMediaTitle, extractMediaFiles, resolveMediaFile,
} from '../../lib/media'
import {
  DocAudio, DocCallout, DocImage, DocTable, DocToc, DocVideo, NoteRefNode, TaskRefNode, TextColor,
  extractHeadings,
} from './extensions'
import { BlockHandle } from './BlockHandle'
import {
  commentAt, commentFrom, CommentMarks, commentOrder, currentAnchor, movedAnchors, selectionAnchor, setCommentMarks, type CommentMark,
} from './commentMarks'
import { EditorToolbar, type InsertItem } from './EditorToolbar'
import { KeepSelection } from './keepSelection'
import { SelectionToolbar } from './SelectionToolbar'
import { linkTask, planTask } from './taskFromSelection'
import { scrollToHeading, type DocHeading } from '../../lib/headings'
import { docToMarkdown, markdownToDoc } from './markdownCodec'
import type { Anchor } from '../../lib/commentAnchor'
import type { Priority } from '../../data/types'

export type { DocHeading }

export interface RichEditorHandle {
  focus(): void
  scrollToPos(pos: number): void
  /** Место в тексте под точкой экрана */
  posAt(x: number, y: number): number | null
  focusAt(pos: number): void
  /** Добавляет пустой раздел (заголовок) в конец документа и ставит в него курсор */
  appendSection(): void
  clear(): void
  openMediaPicker(accept?: string): void
  setMarkdown(md: string): void
  /** Подставляет текст, пришедший извне, не сбивая курсор */
  applyRemote(md: string): void
  /** Где комментарий стоит сейчас */
  commentAnchor(id: string): Anchor | null
  /** Комментарии, чью цитату изменила правка: их место нужно записать заново */
  movedComments(): { id: string; anchor: Anchor }[]
  scrollToComment(id: string, block: ScrollLogicalPosition): void
}

export interface EditorComments {
  items: CommentMark[]
  activeId: string | null
  onPick(id: string): void
  /** Комментарии, чей текст есть в заметке, по порядку */
  onOrder(ids: string[]): void
  onCreate(anchor: Anchor): void
}

type PopupState =
  | { kind: 'mention'; from: number; to: number; query: string; left: number; top: number }
  | { kind: 'slash'; from: number; to: number; query: string; left: number; top: number }
  | { kind: 'wiki'; from: number; to: number; query: string; left: number; top: number }

interface SlashCommand {
  id: string
  label: string
  hint: string
  keywords: string
  icon: React.ReactNode
  run: (editor: Editor) => void
}

type WikiOption =
  | { kind: 'note'; id: string; title: string; icon: string; folderName?: string }
  | { kind: 'task'; id: string; title: string; priority: Priority }
  | { kind: 'create-note'; title: string }
  | { kind: 'create-task'; title: string }

const WIKI_QUERY_MAX = 60

function detectTrigger(editor: Editor, allowSlash: boolean, allowMentions: boolean): PopupState | null {
  if (!editor.isEditable || !editor.state.selection.empty) return null
  const { $from } = editor.state.selection
  const parentText = $from.parent.textBetween(0, $from.parentOffset, '\uFFFC', '\uFFFC')
  const blockStart = $from.start()

  // Check [[ wiki link trigger (notes and tasks)
  const lastWiki = parentText.lastIndexOf('[[')
  if (lastWiki >= 0) {
    const query = parentText.slice(lastWiki + 2)
    // Забытые «[[» не должны держать меню открытым до конца абзаца
    if (query.length <= WIKI_QUERY_MAX && !/^\s/.test(query) && !query.includes(']]') && !query.includes('\uFFFC')) {
      const coords = editor.view.coordsAtPos($from.pos)
      return {
        kind: 'wiki',
        from: blockStart + lastWiki,
        to: $from.pos,
        query,
        left: Math.max(8, Math.min(coords.left, window.innerWidth - 300)),
        top: Math.max(8, Math.min(coords.bottom + 6, window.innerHeight - 320)),
      }
    }
  }

  if (allowMentions) {
    const m = parentText.match(/(?:^|[\s(])@([^\s@]*)$/)
    if (m) {
      const coords = editor.view.coordsAtPos($from.pos)
      return {
        kind: 'mention',
        from: $from.pos - m[1].length - 1,
        to: $from.pos,
        query: m[1],
        left: Math.max(8, Math.min(coords.left, window.innerWidth - 280)),
        top: Math.max(8, Math.min(coords.bottom + 6, window.innerHeight - 220)),
      }
    }
  }

  // Check / slash command trigger
  if (allowSlash) {
    const slashMatch = parentText.match(/(?:^|\s)\/([^\s/]*)$/)
    if (slashMatch) {
      const query = slashMatch[1]
      const slashIndex = parentText.length - query.length - 1
      const coords = editor.view.coordsAtPos($from.pos)
      return {
        kind: 'slash',
        from: blockStart + slashIndex,
        to: $from.pos,
        query,
        left: Math.max(8, Math.min(coords.left, window.innerWidth - 280)),
        top: Math.max(8, Math.min(coords.bottom + 6, window.innerHeight - 320)),
      }
    }
  }

  return null
}

/** Выделенный текст становится задачей на доске, а в тексте остаётся ссылка на неё */
function createTaskFromSelection(editor: Editor, sourceNote?: { id: string; title: string }) {
  const plan = planTask(editor.state)
  if (!plan) return
  const { tasks, toast } = useStore.getState()
  // Задача с таким названием уже есть: дубль не нужен, хватит ссылки
  const existing = tasks.find((t) => t.title.trim().toLowerCase() === plan.title.toLowerCase())
  let task = existing ?? null
  if (!task) {
    const back = sourceNote ? docToMarkdown({
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Из заметки ' },
        { type: 'noteRef', attrs: { noteId: sourceNote.id, title: sourceNote.title } },
      ] }],
    }).trim() : ''
    task = createTask(plan.title, undefined, { description: [plan.description, back].filter(Boolean).join('\n\n') })
    if (!task) return
  }
  editor.view.dispatch(linkTask(editor.state, plan, task))
  editor.view.focus()
  const column = useStore.getState().columns.find((c) => c.id === task.column_id)
  toast(existing
    ? `Задача «${task.title}» уже есть — добавлена ссылка`
    : `Задача создана${column ? ` в колонке «${column.title}»` : ''}`)
}

/** Пустая строка под блоком и сразу меню «/», чтобы выбрать, что в ней будет */
function insertBelow(editor: Editor, pos: number) {
  const { doc } = editor.state
  const node = doc.nodeAt(pos)
  if (!node) return
  const at = pos + node.nodeSize
  const isItem = node.type.name === 'listItem' || node.type.name === 'taskItem'
  const row = isItem ? { type: node.type.name, content: [{ type: 'paragraph' }] } : { type: 'paragraph' }
  const chain = editor.chain().focus().insertContentAt(at, row).setTextSelection(at + (isItem ? 2 : 1))
  if (!isItem) chain.insertContent('/')
  chain.scrollIntoView().run()
}

/** Если выделен целый блок (таблица, картинка), переводит курсор под него, чтобы вставка его не заменила. */
function leaveSelectedBlock(editor: Editor) {
  const sel = editor.state.selection
  if (!(sel instanceof NodeSelection) || !sel.node.isBlock) return
  const pos = sel.to
  const next = editor.state.doc.nodeAt(pos)
  if (next?.type.name === 'paragraph' && next.content.size === 0) {
    editor.commands.setTextSelection(pos + 1)
    return
  }
  editor.chain().insertContentAt(pos, { type: 'paragraph' }).setTextSelection(pos + 1).run()
}

/** Документ, который начинается с картинки или таблицы, открывается с выделенным первым блоком. Ставит курсор в текст. */
function dropBlockSelection(editor: Editor) {
  const { state, view } = editor
  if (!(state.selection instanceof NodeSelection) || view.hasFocus()) return
  let at = -1
  state.doc.descendants((node, pos) => {
    if (at < 0 && node.isTextblock) at = pos + 1
    return at < 0
  })
  if (at >= 0) view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)))
}

/**
 * Ячейки таблицы — отдельные поля ввода, курсор редактора при этом остаётся на старом месте.
 * Переводит его к блоку с этим полем, чтобы кнопки панели не изменили чужую строку.
 */
function followInputFocus(editor: Editor) {
  const { view, state } = editor
  const field = document.activeElement
  if (!(field instanceof HTMLInputElement) || !view.dom.contains(field)) return
  const block = field.closest('.react-renderer')
  let at = -1
  state.doc.descendants((_node, pos) => {
    if (at < 0 && view.nodeDOM(pos) === block) at = pos
    return at < 0
  })
  if (at < 0) return
  const atom = state.doc.nodeAt(at)?.isAtom
  view.dispatch(state.tr.setSelection(atom ? NodeSelection.create(state.doc, at) : TextSelection.near(state.doc.resolve(at + 1))))
}

/** Меняет в документе только отличающийся участок: курсор и история отмены сохраняются. */
function replaceChangedPart(editor: Editor, md: string) {
  const { state } = editor
  const next = state.schema.nodeFromJSON(markdownToDoc(md))
  const start = state.doc.content.findDiffStart(next.content)
  const end = state.doc.content.findDiffEnd(next.content)
  if (start === null || !end) return
  let { a, b } = end
  const overlap = start - Math.min(a, b)
  if (overlap > 0) { a += overlap; b += overlap }
  editor.view.dispatch(
    state.tr.replace(start, a, next.slice(start, b)).setMeta('addToHistory', false).setMeta('preventUpdate', true),
  )
}

/** Уровень нового раздела: первый — H1, под ним H2, дальше как у предыдущего. */
function nextSectionLevel(editor: Editor, before: number): 1 | 2 | 3 {
  let prev = 0
  let count = 0
  editor.state.doc.nodesBetween(0, Math.min(before, editor.state.doc.content.size), (node, pos) => {
    if (node.type.name === 'heading' && pos < before) {
      prev = Number(node.attrs.level ?? 1)
      count++
    }
  })
  if (count === 0) return 1
  return count === 1 && prev === 1 ? 2 : (prev as 1 | 2 | 3)
}

/** Делает текущую строку разделом оглавления, повторный вызов возвращает обычный текст. */
function toggleSection(editor: Editor): boolean {
  if (editor.isActive('heading')) {
    editor.chain().focus().setParagraph().run()
    return false
  }
  leaveSelectedBlock(editor)
  const { $from } = editor.state.selection
  editor.chain().focus().setHeading({ level: nextSectionLevel(editor, $from.start() - 1) }).run()
  return true
}

function appendSection(editor: Editor) {
  const { doc } = editor.state
  const end = doc.content.size
  const level = nextSectionLevel(editor, end)
  const last = doc.lastChild
  let pos = end
  if (last?.type.name === 'paragraph' && last.content.size === 0) {
    pos = end - last.nodeSize
    editor.chain().setTextSelection(end - 1).setHeading({ level }).focus(null, { scrollIntoView: false }).run()
  } else {
    editor.chain().insertContentAt(end, { type: 'heading', attrs: { level } }).setTextSelection(end + 1).focus(null, { scrollIntoView: false }).run()
  }
  // Прокрутка редактора не знает о нижнем меню на телефоне и оставляла строку под ним
  const dom = editor.view.nodeDOM(pos)
  if (dom instanceof HTMLElement) scrollToHeading(dom)
}

export function RichDocEditor({
  value,
  onChange,
  onUploadingChange,
  onHeadingsChange,
  onSubmitShortcut,
  editable = true,
  placeholder = 'Начните писать… Введите «/» для блоков или Ctrl+V / перетащите фото, видео и звук',
  variant = 'document',
  onSectionAdded,
  sourceNote,
  comments,
  autoFocus,
  editorApiRef,
}: {
  value: string
  onChange?: (md: string) => void
  onUploadingChange?: (uploading: boolean) => void
  onHeadingsChange?: (headings: DocHeading[]) => void
  onSectionAdded?: () => void
  onSubmitShortcut?: () => void
  editable?: boolean
  placeholder?: string
  variant?: 'document' | 'field' | 'comment'
  /** Заметка, которую правят: задача из её текста получит ссылку обратно */
  sourceNote?: { id: string; title: string }
  comments?: EditorComments
  autoFocus?: boolean
  editorApiRef?: MutableRefObject<RichEditorHandle | null>
}) {
  const tasks = useStore((s) => s.tasks)
  const notes = useStore((s) => s.notes)
  const noteFolders = useStore((s) => s.note_folders)
  const profiles = useStore((s) => s.profiles)
  const wrapRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [fileAccept, setFileAccept] = useState(ALL_MEDIA_ACCEPT)
  const [dragOver, setDragOver] = useState(false)
  const dragDepthRef = useRef(0)
  const lastEmittedRef = useRef<string>(value)
  const uploadingCountRef = useRef(0)
  const popupRef = useRef<PopupState | null>(null)
  const [popup, setPopup] = useState<PopupState | null>(null)
  const [menuIdx, setMenuIdx] = useState(0)
  const menuIdxRef = useRef(0)
  menuIdxRef.current = menuIdx
  popupRef.current = popup

  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onUploadingRef = useRef(onUploadingChange)
  onUploadingRef.current = onUploadingChange
  const onHeadingsRef = useRef(onHeadingsChange)
  onHeadingsRef.current = onHeadingsChange
  const onSectionRef = useRef(onSectionAdded)
  onSectionRef.current = onSectionAdded
  const onSubmitRef = useRef(onSubmitShortcut)
  onSubmitRef.current = onSubmitShortcut

  const commentsRef = useRef(comments)
  commentsRef.current = comments

  const allowSlash = variant !== 'comment'
  const showToolbar = editable && variant !== 'comment'

  const triggerMediaPicker = useCallback((accept = ALL_MEDIA_ACCEPT) => {
    setFileAccept(accept)
    setTimeout(() => {
      if (fileInputRef.current) {
        fileInputRef.current.accept = accept
        fileInputRef.current.click()
      }
    }, 0)
  }, [])

  const uploadInlineFiles = useCallback(async (ed: Editor, files: File[], insertPos?: number) => {
    const supported = files
      .map((file) => ({ file, resolved: resolveMediaFile(file) }))
      .filter((x): x is { file: File; resolved: NonNullable<ReturnType<typeof resolveMediaFile>> } => x.resolved !== null)
    if (supported.length === 0) return

    const items = supported.map(({ file, resolved }) => {
      const uploadId = crypto.randomUUID()
      const blobUrl = URL.createObjectURL(file)
      const alt = cleanMediaTitle(file, resolved.kind)
      const nodeType = resolved.kind === 'video' ? 'docVideo' : resolved.kind === 'audio' ? 'docAudio' : 'docImage'

      const nodeSpec =
        nodeType === 'docAudio'
          ? { type: 'docAudio', attrs: { src: blobUrl, alt, uploading: true, uploadId } }
          : { type: nodeType, attrs: { src: blobUrl, alt, width: null, uploading: true, uploadId } }

      return { file, uploadId, blobUrl, nodeSpec }
    })

    // Все сразу: порядок сохраняется, а место вставки не успевает устареть за время загрузки
    const specs = items.map((x) => x.nodeSpec)
    if (insertPos !== undefined) {
      ed.chain().focus().insertContentAt(insertPos, specs).run()
    } else {
      leaveSelectedBlock(ed)
      ed.chain().focus().insertContent(specs).run()
    }
    uploadingCountRef.current += items.length
    onUploadingRef.current?.(true)

    for (const { file, uploadId, blobUrl } of items) {
      try {
        const remoteUrl = await api.uploadMedia(file)
        if (!ed.isDestroyed) {
          let foundPos: number | null = null
          ed.state.doc.descendants((n, pos) => {
            if (
              (n.type.name === 'docImage' || n.type.name === 'docVideo' || n.type.name === 'docAudio') &&
              n.attrs.uploadId === uploadId
            ) {
              foundPos = pos
              return false
            }
            return true
          })
          if (foundPos !== null) {
            const tr = ed.state.tr
              .setNodeMarkup(foundPos, undefined, {
                ...ed.state.doc.nodeAt(foundPos)?.attrs,
                src: remoteUrl,
                uploading: false,
                uploadId: null,
              })
              .setMeta('addToHistory', false)
            ed.view.dispatch(tr)
            const md = docToMarkdown(ed.getJSON())
            lastEmittedRef.current = md
            onChangeRef.current?.(md)
          }
        }
      } catch (err) {
        if (!ed.isDestroyed) {
          let foundPos: number | null = null
          ed.state.doc.descendants((n, pos) => {
            if (
              (n.type.name === 'docImage' || n.type.name === 'docVideo' || n.type.name === 'docAudio') &&
              n.attrs.uploadId === uploadId
            ) {
              foundPos = pos
              return false
            }
            return true
          })
          if (foundPos !== null) {
            const node = ed.state.doc.nodeAt(foundPos)
            if (node) {
              const tr = ed.state.tr.delete(foundPos, foundPos + node.nodeSize).setMeta('addToHistory', false)
              ed.view.dispatch(tr)
            }
          }
        }
        useStore.getState().toast('Не удалось загрузить файл: ' + (err as Error).message)
      } finally {
        uploadingCountRef.current = Math.max(0, uploadingCountRef.current - 1)
        onUploadingRef.current?.(uploadingCountRef.current > 0)
        setTimeout(() => URL.revokeObjectURL(blobUrl), 3000)
      }
    }
  }, [])

  const insertTable = useCallback((ed: Editor) => {
    leaveSelectedBlock(ed)
    ed.chain().focus().insertContent({
      type: 'docTable',
      attrs: {
        headers: ['Параметр', 'Значение', 'Заметка'],
        rows: [['', '', ''], ['', '', '']],
      },
    }).run()
  }, [])

  const insertCallout = useCallback((ed: Editor, calloutVariant: 'idea' | 'warn' | 'game' | 'info' = 'idea') => {
    leaveSelectedBlock(ed)
    ed.chain().focus().insertContent({
      type: 'docCallout',
      attrs: { variant: calloutVariant },
      content: [{ type: 'paragraph' }],
    }).run()
  }, [])

  const insertToc = useCallback((ed: Editor) => {
    leaveSelectedBlock(ed)
    ed.chain().focus().insertContent({ type: 'docToc' }).run()
    // Иначе блок остаётся выделенным и следующий символ его заменит
    leaveSelectedBlock(ed)
  }, [])

  // В заметке раздел сразу виден в панели справа; у задачи панели нет, там вставляется блок в текст
  const addSection = useCallback((ed: Editor) => {
    if (toggleSection(ed)) onSectionRef.current?.()
  }, [])

  const slashCommands = useMemo<SlashCommand[]>(() => [
    { id: 'p', label: 'Текст', hint: 'Обычный абзац', keywords: 'текст абзац text p', icon: <Type size={14} />, run: (ed) => ed.chain().focus().setParagraph().run() },
    { id: 'h1', label: 'Заголовок 1', hint: 'Крупный раздел', keywords: 'заголовок h1 1 title', icon: <Heading1 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
    { id: 'h2', label: 'Заголовок 2', hint: 'Подраздел', keywords: 'заголовок h2 2', icon: <Heading2 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
    { id: 'h3', label: 'Заголовок 3', hint: 'Мелкий заголовок', keywords: 'заголовок h3 3', icon: <Heading3 size={14} />, run: (ed) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
    { id: 'table', label: 'Таблица баланса', hint: 'Стеклянная таблица с + строка / + столбец', keywords: 'таблица баланс статы урон хп table grid', icon: <Table2 size={14} />, run: insertTable },
    ...(variant === 'document'
      ? [{ id: 'section', label: 'Раздел оглавления', hint: 'Строка появится в панели справа', keywords: 'раздел оглавление глава содержание section', icon: <TableOfContents size={14} />, run: addSection }]
      : []),
    { id: 'toc', label: 'Оглавление в тексте', hint: 'Блок со списком разделов', keywords: 'оглавление содержание toc contents', icon: <TableOfContents size={14} />, run: insertToc },
    { id: 'callout-idea', label: 'Врезка: Идея', hint: 'Стеклянная плашка 💡 Идея', keywords: 'врезка идея callout idea', icon: <span style={{ fontSize: 13, lineHeight: 1 }}>💡</span>, run: (ed) => insertCallout(ed, 'idea') },
    { id: 'callout-warn', label: 'Врезка: Важно', hint: 'Стеклянная плашка ⚠️ Важно', keywords: 'врезка важно предупреждение callout warn', icon: <span style={{ fontSize: 13, lineHeight: 1 }}>⚠️</span>, run: (ed) => insertCallout(ed, 'warn') },
    { id: 'callout-game', label: 'Врезка: Геймплей', hint: 'Стеклянная плашка 🎮 Геймплей', keywords: 'врезка геймплей механика callout game', icon: <span style={{ fontSize: 13, lineHeight: 1 }}>🎮</span>, run: (ed) => insertCallout(ed, 'game') },
    { id: 'callout-info', label: 'Врезка: Техчасть', hint: 'Стеклянная плашка 🔧 Техчасть', keywords: 'врезка техчасть инфо callout info tech', icon: <span style={{ fontSize: 13, lineHeight: 1 }}>🔧</span>, run: (ed) => insertCallout(ed, 'info') },
    { id: 'task', label: 'Чек-лист', hint: 'Список с галочками', keywords: 'чек лист задачи todo check', icon: <CheckSquare size={14} />, run: (ed) => ed.chain().focus().toggleTaskList().run() },
    { id: 'ul', label: 'Маркированный список', hint: 'Пункты с точками', keywords: 'список буллит list ul', icon: <List size={14} />, run: (ed) => ed.chain().focus().toggleBulletList().run() },
    { id: 'ol', label: 'Нумерованный список', hint: '1. 2. 3.', keywords: 'нумерованный список 1 ol', icon: <ListOrdered size={14} />, run: (ed) => ed.chain().focus().toggleOrderedList().run() },
    { id: 'quote', label: 'Цитата', hint: 'Выделить мысль', keywords: 'цитата quote', icon: <Quote size={14} />, run: (ed) => ed.chain().focus().toggleBlockquote().run() },
    { id: 'code', label: 'Блок кода', hint: 'Фрагмент кода или формула', keywords: 'код code', icon: <Code size={14} />, run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
    { id: 'media', label: 'Фото, видео или звук', hint: 'Также Ctrl+V или перетащить файл', keywords: 'фото картинка скрин изображение gif img видео клип mp4 webm геймплей video clip звук аудио музыка sfx mp3 wav ogg audio sound', icon: <ImagePlus size={14} />, run: () => triggerMediaPicker() },
    {
      id: 'wiki',
      label: 'Ссылка на заметку / задачу',
      hint: 'Упомянуть заметку или задачу ([[)',
      keywords: 'задача заметка ссылка вики task note wiki',
      icon: <Link2 size={14} />,
      run: (ed) => { leaveSelectedBlock(ed); ed.chain().focus().insertContent('[[').run() },
    },
    { id: 'hr', label: 'Разделитель', hint: 'Горизонтальная линия', keywords: 'линия разделитель hr', icon: <Minus size={14} />, run: (ed) => ed.chain().focus().setHorizontalRule().run() },
    ...GAMEDEV_TEMPLATES.map((tpl) => ({
      id: 'tpl-' + tpl.id,
      label: `Шаблон: ${tpl.label}`,
      hint: 'Вставить готовую структуру',
      keywords: `шаблон template ${tpl.label.toLowerCase()} ${tpl.labelKeywords.join(' ')}`,
      icon: <span style={{ fontSize: 13, lineHeight: 1 }}>{tpl.icon}</span>,
      run: (ed: Editor) => {
        const md = variant === 'document' ? tpl.noteBody : tpl.taskBody
        const doc = markdownToDoc(md)
        if (doc.content) ed.chain().focus().insertContent(doc.content).run()
      },
    })),
  ], [addSection, insertCallout, insertTable, insertToc, triggerMediaPicker, variant])

  const insertItems = useMemo<InsertItem[]>(() => {
    const byId = new Map<string, InsertItem>(slashCommands.map((c) => [c.id, c]))
    byId.set('callout', { ...byId.get('callout-idea')!, label: 'Врезка', icon: <Lightbulb size={14} /> })
    byId.set('wiki', { ...byId.get('wiki')!, label: 'Заметка или задача' })
    return ['media', 'table', 'callout', 'wiki', 'ol', 'hr', 'section', 'toc'].flatMap((id) => byId.get(id) ?? [])
  }, [slashCommands])

  const filteredSlash = useMemo(() => {
    if (popup?.kind !== 'slash') return []
    const q = popup.query.trim().toLowerCase()
    if (!q) return slashCommands
    return slashCommands.filter((c) => c.label.toLowerCase().includes(q) || c.keywords.includes(q))
  }, [popup, slashCommands])

  const filteredWiki = useMemo<WikiOption[]>(() => {
    if (popup?.kind !== 'wiki') return []
    const q = popup.query.trim().toLowerCase()
    const folderById = new Map(noteFolders.map((f) => [f.id, f.name]))

    const noteOpts: WikiOption[] = notes
      .filter((n) => !q || n.title.toLowerCase().includes(q) || (n.folder_id && (folderById.get(n.folder_id) ?? '').toLowerCase().includes(q)))
      .slice(0, 5)
      .map((n) => ({
        kind: 'note',
        id: n.id,
        title: n.title,
        icon: n.icon || '📄',
        folderName: n.folder_id ? folderById.get(n.folder_id) : undefined,
      }))

    const taskOpts: WikiOption[] = tasks
      .filter((t) => !q || t.title.toLowerCase().includes(q))
      .slice(0, 5)
      .map((t) => ({
        kind: 'task',
        id: t.id,
        title: t.title,
        priority: t.priority,
      }))

    const out: WikiOption[] = [...noteOpts, ...taskOpts]
    const rawQ = popup.query.trim()
    if (rawQ) {
      const hasNote = notes.some((n) => n.title.trim().toLowerCase() === q)
      const hasTask = tasks.some((t) => t.title.trim().toLowerCase() === q)
      if (!hasNote) out.push({ kind: 'create-note', title: rawQ })
      if (!hasTask) out.push({ kind: 'create-task', title: rawQ })
    }
    return out
  }, [popup, notes, noteFolders, tasks])

  const filteredPeople = useMemo(() => {
    if (popup?.kind !== 'mention') return []
    const q = popup.query.toLowerCase()
    return profiles.filter((p) => p.name.toLowerCase().includes(q)).slice(0, 8)
  }, [popup, profiles])
  const filteredPeopleRef = useRef(filteredPeople)
  filteredPeopleRef.current = filteredPeople
  const applyMention = (ed: Editor, name: string) => {
    const cur = popupRef.current
    if (cur) ed.chain().focus().deleteRange({ from: cur.from, to: cur.to }).insertContent({ type: 'text', text: `@${name} ` }).run()
    setPopup(null)
  }
  const applyMentionRef = useRef(applyMention)
  applyMentionRef.current = applyMention

  const filteredSlashRef = useRef(filteredSlash)
  filteredSlashRef.current = filteredSlash
  const filteredWikiRef = useRef(filteredWiki)
  filteredWikiRef.current = filteredWiki

  const applySlashRef = useRef<(ed: Editor, cmd: SlashCommand) => void>(() => {})
  const applyWikiRef = useRef<(ed: Editor, opt: WikiOption) => void>(() => {})

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        // В режиме чтения ссылки открывает сам браузер, при правке клик только ставит курсор
        link: { openOnClick: false, autolink: true },
        underline: false,
        dropcursor: { color: 'var(--accent)', width: 2 },
      }),
      KeepSelection,
      CommentMarks,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: ({ node }) => (node.type.name === 'heading' ? 'Название раздела' : placeholder) }),
      DocImage,
      DocVideo,
      DocAudio,
      DocTable,
      DocCallout,
      DocToc,
      NoteRefNode,
      TaskRefNode,
      TextColor,
    ],
    content: markdownToDoc(value),
    editable,
    editorProps: {
      attributes: {
        class: `rich-prosemirror variant-${variant}`,
      },
      handleClick(view, pos, event) {
        const target = event.target as HTMLElement
        if (!target.closest?.('.comment-mark') || target.closest('a, button, input')) return false
        // Выделяют текст, а не открывают обсуждение
        if (!window.getSelection()?.isCollapsed) return false
        const id = commentAt(view.state, pos)
        if (id) commentsRef.current?.onPick(id)
        return false
      },
      handlePaste(view, event) {
        if (!view.editable) return false
        const files = extractMediaFiles(event.clipboardData)
        if (files.length === 0) return false
        event.preventDefault()
        if (editorRef.current) void uploadInlineFiles(editorRef.current, files)
        return true
      },
      handleDrop(view, event, _slice, moved) {
        if (moved || !view.editable) return false
        const files = extractMediaFiles(event.dataTransfer)
        if (files.length === 0) return false
        event.preventDefault()
        dragDepthRef.current = 0
        setDragOver(false)
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
        if (editorRef.current) void uploadInlineFiles(editorRef.current, files, coords?.pos)
        return true
      },
      handleKeyDown(_view, event) {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && onSubmitRef.current) {
          event.preventDefault()
          onSubmitRef.current()
          return true
        }
        const curPopup = popupRef.current
        if (!curPopup || !editorRef.current) return false

        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          setPopup(null)
          return true
        }

        if (curPopup.kind === 'slash') {
          const list = filteredSlashRef.current
          if (list.length === 0) return false
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setMenuIdx((i) => (i + 1) % list.length)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setMenuIdx((i) => (i - 1 + list.length) % list.length)
            return true
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            const chosen = list[Math.min(menuIdxRef.current, list.length - 1)]
            if (chosen) applySlashRef.current(editorRef.current, chosen)
            return true
          }
        }

        if (curPopup.kind === 'mention') {
          const list = filteredPeopleRef.current
          if (list.length === 0) return false
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            setMenuIdx((i) => (i + step + list.length) % list.length)
            return true
          }
          if (event.key === 'Enter' || event.key === 'Tab') {
            event.preventDefault()
            applyMentionRef.current(editorRef.current, list[Math.min(menuIdxRef.current, list.length - 1)].name)
            return true
          }
        }

        if (curPopup.kind === 'wiki') {
          const list = filteredWikiRef.current
          if (list.length === 0) return false
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            setMenuIdx((i) => (i + 1) % list.length)
            return true
          }
          if (event.key === 'ArrowUp') {
            event.preventDefault()
            setMenuIdx((i) => (i - 1 + list.length) % list.length)
            return true
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            const chosen = list[Math.min(menuIdxRef.current, list.length - 1)]
            if (chosen) applyWikiRef.current(editorRef.current, chosen)
            return true
          }
        }

        return false
      },
    },
    onUpdate({ editor: ed, transaction }) {
      // setEditable тоже шлёт update: без этой проверки заметка сохранялась от одного открытия
      if (!transaction.docChanged) return
      const md = docToMarkdown(ed.getJSON())
      lastEmittedRef.current = md
      onChangeRef.current?.(md)
      onHeadingsRef.current?.(extractHeadings(ed))
      const trig = detectTrigger(ed, allowSlash, variant === 'comment')
      setPopup(trig)
      if (trig) setMenuIdx(0)
    },
    onSelectionUpdate({ editor: ed }) {
      const trig = detectTrigger(ed, allowSlash, variant === 'comment')
      setPopup(trig)
      if (trig) setMenuIdx(0)
    },
  })

  const editorRef = useRef<Editor | null>(null)
  editorRef.current = editor

  // Не в onCreate: он может сработать раньше, чем смонтируется страница
  useEffect(() => {
    if (editor) onHeadingsRef.current?.(extractHeadings(editor))
  }, [editor])

  const commentItems = comments?.items
  const activeComment = comments?.activeId ?? null
  useEffect(() => {
    if (editor && commentItems) editor.view.dispatch(setCommentMarks(editor.state, commentItems, activeComment))
  }, [editor, commentItems, activeComment])

  const hasComments = !!comments
  useEffect(() => {
    if (!editor || !hasComments) return
    let last: string | null = null
    const report = () => {
      const ids = commentOrder(editor.state)
      if (ids.join() === last) return
      last = ids.join()
      commentsRef.current?.onOrder(ids)
    }
    report()
    editor.on('transaction', report)
    return () => { editor.off('transaction', report) }
  }, [editor, hasComments])

  useEffect(() => {
    if (editor && autoFocus) editor.commands.focus('end')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  applySlashRef.current = (ed, cmd) => {
    const cur = popupRef.current
    if (cur) ed.chain().focus().deleteRange({ from: cur.from, to: cur.to }).run()
    setPopup(null)
    cmd.run(ed)
  }

  applyWikiRef.current = (ed, opt) => {
    const cur = popupRef.current
    if (!cur) return
    if (opt.kind === 'note') {
      ed.chain()
        .focus()
        .deleteRange({ from: cur.from, to: cur.to })
        .insertContent([
          { type: 'noteRef', attrs: { noteId: opt.id, title: opt.title } },
          { type: 'text', text: ' ' },
        ])
        .run()
    } else if (opt.kind === 'create-note') {
      const st = useStore.getState()
      const id = uid()
      const now = new Date().toISOString()
      const maxPos = st.notes.reduce((acc, n) => Math.max(acc, n.position ?? 0), 0)
      st.add('notes', {
        id,
        title: opt.title,
        content: '',
        icon: '📄',
        folder_id: null,
        pinned: false,
        position: maxPos + 1,
        cover_url: null,
        cover_y: 50,
        updated_by: st.me?.id ?? null,
        updated_at: now,
        created_at: now,
      })
      ed.chain()
        .focus()
        .deleteRange({ from: cur.from, to: cur.to })
        .insertContent([
          { type: 'noteRef', attrs: { noteId: id, title: opt.title } },
          { type: 'text', text: ' ' },
        ])
        .run()
    } else if (opt.kind === 'task') {
      ed.chain()
        .focus()
        .deleteRange({ from: cur.from, to: cur.to })
        .insertContent([
          { type: 'taskRef', attrs: { taskId: opt.id, title: opt.title } },
          { type: 'text', text: ' ' },
        ])
        .run()
    } else if (opt.kind === 'create-task') {
      const t = createTask(opt.title)
      const finalTitle = t ? t.title : opt.title
      ed.chain()
        .focus()
        .deleteRange({ from: cur.from, to: cur.to })
        .insertContent([
          { type: 'taskRef', attrs: { taskId: t?.id ?? '', title: finalTitle } },
          { type: 'text', text: ' ' },
        ])
        .run()
    }
    setPopup(null)
  }

  useEffect(() => {
    if (!editor) return
    editor.setEditable(editable)
    dropBlockSelection(editor)
    if (!editable) setPopup(null)
  }, [editor, editable])

  useEffect(() => {
    if (!editor || uploadingCountRef.current > 0 || editor.isFocused) return
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value
      editor.commands.setContent(markdownToDoc(value), { emitUpdate: false })
      onHeadingsRef.current?.(extractHeadings(editor))
    }
  }, [editor, value])

  useEffect(() => {
    if (!editorApiRef) return
    editorApiRef.current = editor
      ? {
          focus: () => editor.commands.focus(),
          appendSection: () => appendSection(editor),
          scrollToPos: (pos: number) => {
            try {
              const dom = editor.view.nodeDOM(pos)
              if (dom instanceof HTMLElement) scrollToHeading(dom)
            } catch { /* ignore */ }
          },
          posAt: (x: number, y: number) => editor.view.posAtCoords({ left: x, top: y })?.pos ?? null,
          focusAt: (pos: number) => {
            const { state, view } = editor
            const at = Math.min(pos, state.doc.content.size)
            view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at))))
            view.focus()
          },
          clear: () => {
            lastEmittedRef.current = ''
            editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] }, { emitUpdate: false })
          },
          openMediaPicker: (accept?: string) => triggerMediaPicker(accept ?? ALL_MEDIA_ACCEPT),
          commentAnchor: (id: string) => currentAnchor(editor.state, id),
          movedComments: () => movedAnchors(editor.state),
          scrollToComment: (id: string, block: ScrollLogicalPosition) => {
            const from = commentFrom(editor.state, id)
            if (from === null) return
            const at = editor.view.domAtPos(from, 1).node
            const el = at instanceof HTMLElement ? at : at.parentElement
            el?.scrollIntoView({ block, behavior: 'smooth' })
          },
          applyRemote: (md: string) => {
            lastEmittedRef.current = md
            try {
              replaceChangedPart(editor, md)
            } catch {
              editor.commands.setContent(markdownToDoc(md), { emitUpdate: false })
            }
            onHeadingsRef.current?.(extractHeadings(editor))
          },
          setMarkdown: (md: string) => {
            lastEmittedRef.current = md
            editor.commands.setContent(markdownToDoc(md), { emitUpdate: false })
            onHeadingsRef.current?.(extractHeadings(editor))
            editor.commands.focus('end')
          },
        }
      : null
  }, [editor, editorApiRef, triggerMediaPicker])

  useEffect(() => {
    if (!popup) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest('.slash-menu')) return
      setPopup(null)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [popup])

  if (!editor) return null

  const firstTaskIdx = filteredWiki.findIndex((o) => o.kind === 'task')
  const firstNoteIdx = filteredWiki.findIndex((o) => o.kind === 'note')
  const firstCreateIdx = filteredWiki.findIndex((o) => o.kind === 'create-note' || o.kind === 'create-task')

  return (
    <div
      ref={wrapRef}
      className={`rich-editor variant-${variant}` + (!editable ? ' readonly' : '') + (dragOver ? ' drag-over' : '')}
      onDragEnter={(e) => {
        if (!editable || !e.dataTransfer?.types?.includes('Files')) return
        dragDepthRef.current += 1
        setDragOver(true)
      }}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer?.types?.includes('Files')) return
        e.preventDefault()
      }}
      onDragLeave={(e) => {
        if (!editable || !e.dataTransfer?.types?.includes('Files')) return
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
        if (dragDepthRef.current === 0) setDragOver(false)
      }}
      onDrop={(e) => {
        if (!editable) return
        dragDepthRef.current = 0
        setDragOver(false)
        if (e.defaultPrevented) return
        const files = extractMediaFiles(e.dataTransfer)
        if (files.length === 0) return
        e.preventDefault()
        void uploadInlineFiles(editor, files)
      }}
    >
      {showToolbar && (
        <EditorToolbar editor={editor} insertItems={insertItems} onPointerIntoToolbar={() => followInputFocus(editor)} />
      )}

      <EditorContent editor={editor} />
      {(showToolbar || comments) && (
        <SelectionToolbar
          editor={editor}
          wrapRef={wrapRef}
          blocked={!!popup}
          onCreateTask={() => createTaskFromSelection(editor, sourceNote)}
          onComment={comments && (() => {
            const anchor = selectionAnchor(editor.state)
            if (anchor) comments.onCreate(anchor)
          })}
        />
      )}
      {editable && variant === 'document' && (
        <BlockHandle editor={editor} wrapRef={wrapRef} onInsertBelow={(pos) => insertBelow(editor, pos)} />
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept={fileAccept}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? [])
          e.target.value = ''
          if (files.length > 0 && editor) void uploadInlineFiles(editor, files)
        }}
      />

      {popup?.kind === 'slash' && filteredSlash.length > 0 && createPortal(
        <div className="slash-menu glass" style={{ left: popup.left, top: popup.top }}>
          <div className="slash-head">Блоки</div>
          {filteredSlash.map((cmd, idx) => (
            <button
              key={cmd.id}
              type="button"
              className={'slash-item' + (idx === menuIdx ? ' on' : '')}
              onMouseDown={(e) => {
                e.preventDefault()
                applySlashRef.current(editor, cmd)
              }}
            >
              <span className="slash-ic">{cmd.icon}</span>
              <span className="slash-meta">
                <span className="slash-label">{cmd.label}</span>
                <span className="slash-hint">{cmd.hint}</span>
              </span>
            </button>
          ))}
        </div>,
        document.body,
      )}

      {popup?.kind === 'mention' && filteredPeople.length > 0 && createPortal(
        <div className="slash-menu glass" style={{ left: popup.left, top: popup.top }}>
          <div className="slash-head">Участники</div>
          {filteredPeople.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              className={'slash-item' + (idx === menuIdx ? ' on' : '')}
              onMouseDown={(e) => { e.preventDefault(); applyMention(editor, p.name) }}
            >
              <Avatar user={p} size={20} />
              <span className="slash-label">{p.name}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}

      {popup?.kind === 'wiki' && createPortal(
        <div className="slash-menu glass" style={{ left: popup.left, top: popup.top }}>
          {filteredWiki.map((opt, idx) => (
            <div key={opt.kind + ':' + ('id' in opt ? opt.id : opt.title)}>
              {idx === firstNoteIdx && <div className="slash-head">Заметки</div>}
              {idx === firstTaskIdx && <div className="slash-head">Задачи с доски</div>}
              {idx === firstCreateIdx && <div className="slash-head">Создать</div>}
              <button
                type="button"
                className={'slash-item' + (idx === menuIdx ? ' on' : '') + (opt.kind.startsWith('create-') ? ' create' : '')}
                onMouseDown={(e) => {
                  e.preventDefault()
                  applyWikiRef.current(editor, opt)
                }}
              >
                {opt.kind === 'note' ? (
                  <>
                    <span className="slash-ic" style={{ fontSize: 13 }}>{opt.icon}</span>
                    <span className="slash-meta">
                      <span className="slash-label">{opt.title}</span>
                      {opt.folderName && <span className="slash-hint">{opt.folderName}</span>}
                    </span>
                  </>
                ) : opt.kind === 'task' ? (
                  <>
                    <span className="dot" style={{ background: prio(opt.priority).color }} />
                    <span className="slash-label">{opt.title}</span>
                  </>
                ) : opt.kind === 'create-note' ? (
                  <>
                    <Plus size={14} />
                    <span className="slash-label">Создать заметку «{opt.title}»</span>
                  </>
                ) : (
                  <>
                    <Plus size={14} />
                    <span className="slash-label">Создать задачу «{opt.title}»</span>
                  </>
                )}
              </button>
            </div>
          ))}
          {filteredWiki.length === 0 && (
            <div className="muted" style={{ padding: '6px 10px', fontSize: 12 }}>Начните вводить название заметки или задачи…</div>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}
