import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { AtSign, Bell, CheckCheck, MessageSquare, Trash2, UserCheck, X } from 'lucide-react'
import { usePick, useStore } from '../store'
import { Avatar, useEsc } from './ui'
import { relTime } from '../lib/dates'
import { REVEAL, notePath } from '../lib/notesNav'
import { effectiveTaskStageId, requestSwitchBoardStage } from '../lib/tasks'

function Popover({
  anchor,
  onClose,
}: {
  anchor: HTMLButtonElement
  onClose: () => void
}) {
  const { me, notifications, profiles, tasks, milestones, notes, note_comments, patch, del, toast } = usePick('me', 'notifications', 'profiles', 'tasks', 'milestones', 'notes', 'note_comments', 'patch', 'del', 'toast')
  const navigate = useNavigate()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number; bottom?: number }>({ left: 12, top: 64 })

  useEsc(onClose)

  const updatePos = useCallback(() => {
    const r = anchor.getBoundingClientRect()
    const el = ref.current
    const width = el?.offsetWidth || 340
    const pad = 12

    if (window.innerWidth <= 768) {
      const left = Math.max(pad, Math.min((window.innerWidth - width) / 2, window.innerWidth - width - pad))
      setPos({ left, top: 0, bottom: window.innerHeight - r.top + 10 })
    } else {
      const left = Math.max(pad, Math.min(r.right + 12, window.innerWidth - width - pad))
      const top = Math.max(pad, Math.min(r.top - 6, window.innerHeight - 460))
      setPos({ left, top })
    }
  }, [anchor])

  useLayoutEffect(() => {
    updatePos()
  }, [updatePos])

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (ref.current?.contains(target) || anchor.contains(target)) return
      onClose()
    }
    const onResize = () => onClose()
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('resize', onResize)
    }
  }, [anchor, onClose])

  const myNotifs = useMemo(
    () =>
      notifications
        .filter((n) => n.user_id === me?.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [notifications, me?.id],
  )
  const unread = useMemo(() => myNotifs.filter((n) => !n.read), [myNotifs])

  const markAllRead = () => {
    unread.forEach((n) => patch('notifications', n.id, { read: true }))
  }

  const clearAll = () => {
    myNotifs.forEach((n) => del('notifications', n.id))
  }

  const style = pos.bottom !== undefined
    ? { left: pos.left, bottom: pos.bottom }
    : { left: pos.left, top: pos.top }

  return (
    <div ref={ref} className="notif-popover glass" role="dialog" aria-label="События" style={style}>
      <div className="notif-head">
        <div className="notif-title">
          <span>События</span>
          {unread.length > 0 && <span className="notif-pill">{unread.length}</span>}
        </div>
        <div className="notif-actions">
          {unread.length > 0 && (
            <button type="button" className="notif-act-btn" onClick={markAllRead} title="Отметить все прочитанными">
              <CheckCheck size={14} />
              <span>Прочитать все</span>
            </button>
          )}
          {myNotifs.length > 0 && (
            <button type="button" className="icon-btn sm" onClick={clearAll} title="Очистить события" aria-label="Очистить события">
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>

      {myNotifs.length === 0 ? (
        <div className="notif-empty">
          <Bell size={22} />
          <span>Пока тихо — новых событий нет</span>
        </div>
      ) : (
        <div className="notif-list">
          {myNotifs.slice(0, 40).map((n) => {
            const actor = profiles.find((p) => p.id === n.actor_id)
            const task = tasks.find((t) => t.id === n.task_id)
            const thread = n.note_comment_id ? note_comments.find((c) => c.id === n.note_comment_id) : undefined
            const note = thread && notes.find((x) => x.id === thread.note_id)
            const isComment = n.type === 'comment'
            const isMention = n.type === 'mention'
            const openFromNotif = () => {
              if (!n.read) patch('notifications', n.id, { read: true })
              if (n.note_comment_id) {
                if (note) navigate({ pathname: notePath(note.id), search: '?comment=' + encodeURIComponent(n.note_comment_id) }, REVEAL)
                else toast('Эта заметка была удалена')
                onClose()
                return
              }
              if (!task) {
                toast('Эта задача была удалена')
                onClose()
                return
              }
              const sid = effectiveTaskStageId(task, milestones)
              if (sid) requestSwitchBoardStage(sid)
              navigate({ pathname: '/', search: '?task=' + encodeURIComponent(task.id) })
              onClose()
            }
            return (
              <div
                key={n.id}
                role="button"
                tabIndex={0}
                className={'notif-item' + (!n.read ? ' unread' : '')}
                onClick={openFromNotif}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openFromNotif()
                  }
                }}
              >
                <div className="notif-av-wrap">
                  <Avatar user={actor} size={26} />
                  <span className={'notif-type-badge ' + n.type} aria-hidden>
                    {isMention ? <AtSign size={9} /> : isComment ? <MessageSquare size={9} /> : <UserCheck size={9} />}
                  </span>
                </div>
                <div className="notif-body">
                  <div className="notif-text">
                    <strong>{actor?.name ?? 'Кто-то'}</strong>{' '}
                    {isMention ? (n.note_comment_id ? 'упомянул(а) вас в заметке' : 'упомянул(а) вас в задаче') : isComment ? 'прокомментировал(а)' : 'назначил(а) вас на задачу'}{' '}
                    <span className="notif-task">«{n.note_comment_id ? note?.title ?? 'Заметка' : task?.title ?? 'Задача'}»</span>
                  </div>
                  {(isComment || isMention) && n.body && <div className="notif-snippet">{n.body}</div>}
                  <div className="notif-time">{relTime(n.created_at)}</div>
                </div>
                <div className="notif-side">
                  {!n.read && <span className="notif-dot" aria-label="Непрочитано" />}
                  <button
                    type="button"
                    className="notif-dismiss"
                    title="Убрать"
                    aria-label="Убрать событие"
                    onClick={(e) => {
                      e.stopPropagation()
                      del('notifications', n.id)
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

export function NotificationBell() {
  const me = useStore((s) => s.me)
  const notifications = useStore((s) => s.notifications)
  const [open, setOpen] = useState(false)
  const btnRef = useRef<HTMLButtonElement>(null)

  const unread = useMemo(
    () => notifications.filter((n) => n.user_id === me?.id && !n.read).length,
    [notifications, me?.id],
  )

  const label = unread > 0 ? `События (${unread})` : 'События'

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={'notif-btn' + (open ? ' active' : '')}
        onClick={() => setOpen((o) => !o)}
        title={label}
        aria-label={label}
        aria-expanded={open}
      >
        <Bell size={16} />
        {unread > 0 && <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && btnRef.current && createPortal(<Popover anchor={btnRef.current} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
