import { useEffect } from 'react'
import { Route, Routes, Navigate, useLocation } from 'react-router-dom'
import { usePick } from './store'
import { Sidebar } from './components/Sidebar'
import { Toasts, useOpenTask, Backdrop } from './components/ui'
import { ImageLightbox } from './components/ImageLightbox'
import { TaskContextMenu } from './components/TaskContextMenu'
import { SpotlightModal, toggleSpotlight } from './components/SpotlightModal'
import LoginPage from './features/auth/LoginPage'
import BoardPage from './features/board/BoardPage'
import NotesPage from './features/notes/NotesPage'
import SettingsPage from './features/settings/SettingsPage'
import TaskDrawer from './features/task/TaskDrawer'
import { createTask } from './lib/tasks'

export default function App() {
  const { me, ready, loading, loadError, init, signOut } = usePick('me', 'ready', 'loading', 'loadError', 'init', 'signOut')
  const { open } = useOpenTask()
  const location = useLocation()

  useEffect(() => { init() }, [init])

  useEffect(() => {
    if (!me || !ready) return
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault()
        toggleSpotlight()
        return
      }
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('.overlay, .spotlight-overlay, .ctx-menu, .notif-popover')) return
      if (e.key.toLowerCase() === 'n' || e.code === 'KeyN') {
        e.preventDefault()
        const t = createTask('Новая задача')
        if (t) open(t.id, true)
      } else if (e.key === '/' || e.code === 'Slash') {
        const s = document.querySelector<HTMLInputElement>('[data-search]')
        if (s) { e.preventDefault(); s.focus() }
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [me, ready, open])

  return (
    <>
      <Backdrop />
      {loading ? (
        <div className="login muted">Загрузка…</div>
      ) : loadError ? (
        <div className="login">
          <div className="login-card" role="alert">
            <h1>Не удалось загрузить данные</h1>
            <p className="muted">Проверьте подключение к интернету и попробуйте ещё раз.</p>
            <div className="error">{loadError}</div>
            <div className="row-actions">
              <button type="button" className="btn" onClick={() => { void signOut() }}>Выйти</button>
              <button type="button" className="btn primary" onClick={() => { void init() }}>Повторить</button>
            </div>
          </div>
        </div>
      ) : !me || !ready ? (
        <>
          <LoginPage />
          <Toasts />
        </>
      ) : (
        <div className="app">
          <Sidebar />
          <main className="main">
            <div key={location.pathname.split('/')[1]} className="page-transition">
              <Routes>
                <Route path="/" element={<BoardPage />} />
                <Route path="/notes/:noteId?" element={<NotesPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </div>
          </main>
          <TaskDrawer />
          <TaskContextMenu />
          <ImageLightbox />
          <SpotlightModal />
          <Toasts />
        </div>
      )}
    </>
  )
}
