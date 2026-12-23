import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, MessageSquare, RotateCcw, Trash2, X } from 'lucide-react'
import { usePick } from '../../store'
import { Avatar, ConfirmDialog } from '../../components/ui'
import { MarkdownView } from '../../components/MarkdownView'
import { LazyRichDocEditor, type RichEditorHandle } from '../../components/editor/LazyRichDocEditor'
import { quoteText } from '../../lib/commentAnchor'
import { relTime } from '../../lib/dates'
import { loadDraft, saveDraft } from '../../lib/drafts'
import type { NoteComment } from '../../data/types'

/** Новый комментарий, который ещё не отправили */
export const DRAFT_ID = 'draft'

function Composer({ value, onChange, placeholder, submitLabel, autoFocus, onSubmit, onCancel }: {
  value: string
  onChange: (md: string) => void
  placeholder: string
  submitLabel: string
  autoFocus?: boolean
  onSubmit: (body: string) => void
  onCancel?: () => void
}) {
  const [uploading, setUploading] = useState(false)
  const editorRef = useRef<RichEditorHandle | null>(null)
  const submit = () => {
    const body = value.trim()
    if (!body || uploading) return
    onSubmit(body)
    onChange('')
    editorRef.current?.clear()
  }
  return (
    <div
      className="nc-composer"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !onCancel || e.defaultPrevented) return
        e.stopPropagation()
        onCancel()
      }}
    >
      <LazyRichDocEditor
        value={value}
        onChange={onChange}
        onUploadingChange={setUploading}
        onSubmitShortcut={submit}
        variant="comment"
        autoFocus={autoFocus}
        placeholder={placeholder}
        editorApiRef={editorRef}
      />
      {(onCancel || !!value.trim()) && (
        <div className="nc-composer-actions">
          {onCancel && <button type="button" className="btn ghost sm" onClick={onCancel}>Отмена</button>}
          <button type="button" className="btn primary sm" disabled={!value.trim() || uploading} onClick={submit} title="Отправить (Ctrl+Enter)">
            {uploading ? 'Загрузка…' : submitLabel}
          </button>
        </div>
      )}
    </div>
  )
}

function ReplyComposer({ threadId, onReply }: { threadId: string; onReply: (body: string) => void }) {
  const key = 'note-comment:' + threadId
  const [text, setText] = useState(() => loadDraft(key))
  useEffect(() => { saveDraft(key, text) }, [key, text])
  return <Composer value={text} onChange={setText} placeholder="Ответить…" submitLabel="Ответить" onSubmit={onReply} />
}

function Message({ comment, onDelete }: { comment: NoteComment; onDelete?: () => void }) {
  const { profiles, unsent } = usePick('profiles', 'unsent')
  const author = profiles.find((p) => p.id === comment.author_id)
  return (
    <div className="nc-message">
      <Avatar user={author} size={22} />
      <div className="nc-message-main">
        <div className="nc-message-head">
          <b>{author?.name ?? 'Удалённый пользователь'}</b>
          <span className="muted">{unsent['note_comments:' + comment.id] ? 'Не отправлено — повторяем…' : relTime(comment.created_at)}</span>
          {onDelete && (
            <button type="button" className="icon-btn sm nc-delete" title="Удалить" aria-label="Удалить комментарий" onClick={(e) => { e.stopPropagation(); onDelete() }}>
              <Trash2 size={12} />
            </button>
          )}
        </div>
        <div className="nc-body md"><MarkdownView mentions={profiles.map((p) => p.name)}>{comment.body}</MarkdownView></div>
      </div>
    </div>
  )
}

export function NoteComments({ threads, replies, order, activeId, overlay, sheet, draft, onDraftText, onSubmitDraft, onCancelDraft, onPick, onReply, onClose }: {
  /** Первые комментарии обсуждений */
  threads: NoteComment[]
  replies: NoteComment[]
  /** Порядок в тексте; null — редактор ещё загружается */
  order: string[] | null
  activeId: string | null
  overlay: boolean
  /** Телефон: панель снизу, чтобы текст над ней было видно */
  sheet: boolean
  draft: { quote: string; text: string } | null
  onDraftText: (text: string) => void
  onSubmitDraft: (body: string) => void
  onCancelDraft: () => void
  onPick: (id: string) => void
  onReply: (threadId: string, body: string) => void
  onClose: () => void
}) {
  const { patch, del, me } = usePick('patch', 'del', 'me')
  const [showResolved, setShowResolved] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const active = threads.find((t) => t.id === activeId)
  const resolvedCount = threads.filter((t) => t.resolved_at).length
  const withResolved = resolvedCount > 0 && (showResolved || !!active?.resolved_at)
  const place = (id: string) => {
    const i = order?.indexOf(id) ?? -1
    return i < 0 ? Infinity : i
  }
  const visible = threads
    .filter((t) => !!t.resolved_at === withResolved)
    .sort((a, b) => (place(a.id) === place(b.id) ? a.created_at.localeCompare(b.created_at) : place(a.id) - place(b.id)))

  useEffect(() => {
    if (activeId) listRef.current?.querySelector(`[data-thread="${CSS.escape(activeId)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [activeId, withResolved])

  const panel = (
    <aside className={'note-comments' + (sheet ? ' sheet' : overlay ? ' floating' : '')} aria-label="Комментарии">
      <div className="gdd-toc-head">
        <div className="gdd-toc-title">{withResolved ? 'Решённые' : 'Комментарии'}</div>
        <button type="button" className="icon-btn sm" onClick={onClose} title="Скрыть комментарии" aria-label="Скрыть комментарии">
          <X size={13} />
        </button>
      </div>
      <div className="nc-list" ref={listRef}>
        {draft && (
          <div className="nc-thread active" data-thread={DRAFT_ID}>
            <div className="nc-quote">{quoteText(draft.quote)}</div>
            <Composer
              value={draft.text}
              onChange={onDraftText}
              autoFocus
              placeholder="Комментарий, @имя позовёт коллегу"
              submitLabel="Отправить"
              onSubmit={onSubmitDraft}
              onCancel={onCancelDraft}
            />
          </div>
        )}
        {visible.map((t) => {
          const answers = replies.filter((r) => r.parent_id === t.id).sort((a, b) => a.created_at.localeCompare(b.created_at))
          const lost = order !== null && !order.includes(t.id)
          const on = t.id === activeId
          return (
            <div key={t.id} className={'nc-thread' + (on ? ' active' : '')} data-thread={t.id} onClick={() => { if (!on) onPick(t.id) }}>
              <div className="nc-thread-head">
                <button type="button" className={'nc-quote' + (lost ? ' lost' : '')} title={lost ? undefined : 'Показать в тексте'} onClick={(e) => { e.stopPropagation(); onPick(t.id) }}>
                  {quoteText(t.quote)}
                </button>
                {t.resolved_at ? (
                  <button type="button" className="icon-btn sm" title="Открыть снова" aria-label="Открыть снова" onClick={(e) => {
                    e.stopPropagation()
                    patch('note_comments', t.id, { resolved_at: null, resolved_by: null })
                  }}><RotateCcw size={14} /></button>
                ) : (
                  <button type="button" className="icon-btn sm" title="Решено" aria-label="Отметить решённым" onClick={(e) => {
                    e.stopPropagation()
                    if (on) onPick('')
                    patch('note_comments', t.id, { resolved_at: new Date().toISOString(), resolved_by: me?.id ?? null })
                  }}><Check size={15} /></button>
                )}
              </div>
              {lost && <div className="nc-lost">Этого текста в заметке больше нет</div>}
              <Message comment={t} onDelete={t.author_id === me?.id ? () => (answers.length ? setConfirm(t.id) : del('note_comments', t.id)) : undefined} />
              {answers.map((r) => <Message key={r.id} comment={r} onDelete={r.author_id === me?.id ? () => del('note_comments', r.id) : undefined} />)}
              {on && !t.resolved_at && <ReplyComposer threadId={t.id} onReply={(body) => onReply(t.id, body)} />}
            </div>
          )
        })}
        {!draft && visible.length === 0 && (
          <div className="nc-empty">
            <MessageSquare size={18} />
            <span>Выделите текст и нажмите «Комментировать»</span>
          </div>
        )}
      </div>
      {resolvedCount > 0 && (
        <button type="button" className="gdd-toc-add" onClick={() => { onPick(''); setShowResolved(!withResolved) }}>
          {withResolved ? 'К открытым' : `Решённые · ${resolvedCount}`}
        </button>
      )}
      {confirm && (
        <ConfirmDialog
          text="Комментарий удалится вместе с ответами. Вернуть его будет нельзя."
          onConfirm={() => del('note_comments', confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </aside>
  )
  return sheet ? createPortal(panel, document.body) : panel
}
