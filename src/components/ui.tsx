import { createPortal } from 'react-dom'
import { useEffect, useRef, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { RotateCcw } from 'lucide-react'
export { MarkdownView, toggleMarkdownCheckbox } from './MarkdownView'
import { useStore } from '../store'
import type { Label, Priority, Profile } from '../data/types'

export const PALETTE = ['#8b5cf6', '#3b82f6', '#14b8a6', '#22c55e', '#f59e0b', '#ef4444', '#ec4899', '#64748b']

export const PRIORITIES: { value: Priority; label: string; color: string }[] = [
  { value: 'low', label: 'Низкий', color: 'var(--p-low)' },
  { value: 'medium', label: 'Средний', color: 'var(--p-medium)' },
  { value: 'high', label: 'Высокий', color: 'var(--p-high)' },
  { value: 'urgent', label: 'Срочно', color: 'var(--p-urgent)' },
]
export const prio = (p: Priority) => PRIORITIES.find((x) => x.value === p)!

export function Avatar({ user, size = 22 }: { user?: Profile | null; size?: number }) {
  if (!user) {
    return (
      <span className="avatar" style={{ width: size, height: size, border: '1px dashed var(--muted)', background: 'transparent' }} title="Не назначен" />
    )
  }
  return (
    <span className="avatar" title={user.name} style={{ width: size, height: size, background: user.color, fontSize: size * 0.45 }}>
      {user.name.slice(0, 1).toUpperCase()}
    </span>
  )
}

export function LabelChip({ label }: { label: Label }) {
  return (
    <span className="chip" style={{ background: label.color + '26', color: label.color }}>{label.name}</span>
  )
}

export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden>
      <span className="blob b1" /><span className="blob b2" /><span className="blob b3" />
    </div>
  )
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>
}

const escStack: (() => void)[] = []
let escBound = false
function handleGlobalEsc(e: KeyboardEvent) {
  if (e.key === 'Escape' && escStack.length > 0) {
    e.stopPropagation()
    escStack[escStack.length - 1]()
  }
}

export function useEsc(onClose: () => void) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    const fn = () => ref.current()
    escStack.push(fn)
    if (!escBound) {
      window.addEventListener('keydown', handleGlobalEsc)
      escBound = true
    }
    return () => {
      const i = escStack.lastIndexOf(fn)
      if (i >= 0) escStack.splice(i, 1)
    }
  }, [])
}

export function EscGuard({ onClose }: { onClose: () => void }) {
  useEsc(onClose)
  return null
}

export function Modal({ title, onClose, wide, children }: { title: string; onClose: () => void; wide?: boolean; children: ReactNode }) {
  useEsc(onClose)
  // В body: иначе окно остаётся внутри стеклянной панели, из которой его открыли
  return createPortal(
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function Drawer({ onClose, onEsc, children }: { onClose: () => void; onEsc?: () => void; children: ReactNode }) {
  useEsc(onEsc ?? onClose)
  return (
    <div className="overlay right" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="drawer">{children}</div>
    </div>
  )
}

export function ConfirmDialog({ text, confirmLabel = 'Удалить', onConfirm, onClose }: { text: string; confirmLabel?: string; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal title="Подтвердите действие" onClose={onClose}>
      <p className="muted">{text}</p>
      <div className="row-actions">
        <button className="btn" onClick={onClose}>Отмена</button>
        <button className="btn primary" style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }} onClick={() => { onConfirm(); onClose() }}>{confirmLabel}</button>
      </div>
    </Modal>
  )
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts)
  const dismissToast = useStore((s) => s.dismissToast)
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          <span>{t.text}</span>
          {t.actionLabel && t.onAction && (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                dismissToast(t.id)
                t.onAction?.()
              }}
            >
              <RotateCcw size={13} />
              <span>{t.actionLabel}</span>
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

export function Swatches({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="swatches">
      {PALETTE.map((c) => (
        <button key={c} type="button" className={'swatch' + (c === value ? ' on' : '')} style={{ background: c }} onClick={() => onChange(c)} aria-label={c} />
      ))}
    </div>
  )
}

export function useOpenTask() {
  const [params, setParams] = useSearchParams()
  return {
    openId: params.get('task'),
    initialEdit: params.get('edit') === '1',
    open: (id: string, edit = false) => setParams((p) => {
      p.set('task', id)
      if (edit) p.set('edit', '1')
      else p.delete('edit')
      return p
    }),
    setEditParam: (edit: boolean) => setParams((p) => {
      if (edit) p.set('edit', '1')
      else p.delete('edit')
      return p
    }),
    // Обработчики событий передают сюда событие, поэтому сравнение с true
    close: (replace?: unknown) => setParams((p) => {
      p.delete('task')
      p.delete('edit')
      return p
    }, { replace: replace === true }),
  }
}
