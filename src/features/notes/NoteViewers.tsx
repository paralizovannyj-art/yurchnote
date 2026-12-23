import { useMemo, useRef, useState } from 'react'
import { usePick } from '../../store'
import { Avatar } from '../../components/ui'
import { PopMenu } from '../../components/PopMenu'
import { viewersOf } from '../../sync/presence'

/** Кто ещё сейчас в заметке. Тех, кто её правит, видно по рамке */
export function NoteViewers({ noteId, limit }: { noteId: string; limit: number }) {
  const { presence, profiles, me } = usePick('presence', 'profiles', 'me')
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const people = useMemo(
    () => viewersOf(presence, noteId, me?.id).flatMap((v) => {
      const user = profiles.find((p) => p.id === v.user_id)
      return user ? [{ user, editing: v.editing }] : []
    }),
    [presence, noteId, me?.id, profiles],
  )
  if (people.length === 0) return null

  const status = (editing: boolean) => (editing ? 'правит' : 'читает')
  const shown = people.length > limit ? people.slice(0, limit - 1) : people
  const label = 'Сейчас в заметке: ' + people.map((p) => `${p.user.name} (${status(p.editing)})`).join(', ')
  return (
    <>
      <button ref={ref} type="button" className="note-viewers" title={label} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {shown.map(({ user, editing }) => (
          <span key={user.id} className={'nv-face' + (editing ? ' editing' : '')}><Avatar user={user} size={22} /></span>
        ))}
        {people.length > shown.length && <span className="nv-more">+{people.length - shown.length}</span>}
      </button>
      {open && ref.current && (
        <PopMenu anchor={ref.current} label="Сейчас в заметке" onClose={() => setOpen(false)}>
          <div className="note-menu-info">Сейчас в заметке</div>
          {people.map(({ user, editing }) => (
            <div key={user.id} className="nv-row">
              <Avatar user={user} size={22} />
              <span className="ctx-text">{user.name}</span>
              <span className="muted">{status(editing)}</span>
            </div>
          ))}
        </PopMenu>
      )}
    </>
  )
}
