import { NavLink } from 'react-router-dom'
import { Kanban, NotebookText, Search, Settings } from 'lucide-react'
import { useStore } from '../store'
import { api } from '../data'
import { Avatar } from './ui'
import { NotificationBell } from './NotificationBell'
import { Logo } from './Logo'
import { openSpotlight } from './SpotlightModal'

const links = [
  { to: '/', label: 'Доска', icon: Kanban, end: true },
  { to: '/notes', label: 'Заметки', icon: NotebookText },
]

export function Sidebar() {
  const me = useStore((s) => s.me)
  const waiting = useStore((s) => new Set([...Object.keys(s.unsent), ...Object.keys(s.unsaved)]).size)
  return (
    <nav className="sidebar">
      <div className="brand">
        <span className="brand-logo"><Logo size={26} /></span>
        <span className="brand-title">YurchNote</span>
        <NotificationBell />
      </div>
      <button type="button" className="sidebar-search-btn" onClick={openSpotlight} title="Быстрый поиск (Ctrl+K)" aria-label="Быстрый поиск">
        <Search size={15} />
        <span>Поиск</span>
        <kbd>Ctrl K</kbd>
      </button>
      {links.map(({ to, label, icon: Icon, end }) => (
        <NavLink key={to} to={to} end={end} title={label} aria-label={label} className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
          <Icon size={17} /><span>{label}</span>
        </NavLink>
      ))}
      <div className="spacer" />
      {waiting > 0 && <div className="unsent-pill" role="status">Не отправлено: {waiting}</div>}
      {api.mode === 'demo' && <div className="demo-pill">Демо-режим</div>}
      <NavLink to="/settings" title="Настройки" aria-label="Настройки" className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}><Settings size={17} /><span>Настройки</span></NavLink>
      <div className="side-user"><Avatar user={me} size={22} /><span className="side-user-name">{me?.name}</span></div>
    </nav>
  )
}
