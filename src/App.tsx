import { useEffect } from 'react'
import { Route, Routes, Navigate } from 'react-router-dom'
import { useStore } from './store'
import { Sidebar } from './components/Sidebar'
import { Toasts, useOpenTask, Backdrop } from './components/ui'
import { ImageLightbox } from './components/ImageLightbox'
import { TaskContextMenu } from './components/TaskContextMenu'
import LoginPage from './features/auth/LoginPage'
import BoardPage from './features/board/BoardPage'
import ListPage from './features/list/ListPage'
import NotesPage from './features/notes/NotesPage'
import SettingsPage from './features/settings/SettingsPage'
import TaskDrawer from './features/task/TaskDrawer'
import { createTask } from './lib/tasks'

export default function App() {
  const { me, ready, loading, init } = useStore()
  const { open } = useOpenTask()

  useEffect(() => { init() }, [init])

  useEffect(() => {
    if (!me) return
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (document.querySelector('.overlay, .ctx-menu')) return
      if (e.key.toLowerCase() === 'n' || e.code === 'KeyN') {
        e.preventDefault()
        const t = createTask('Новая задача')
        if (t) open(t.id)
      } else if (e.key === '/' || e.code === 'Slash') {
        const s = document.querySelector<HTMLInputElement>('[data-search]')
        if (s) { e.preventDefault(); s.focus() }
      }
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [me, open])

  if (loading) return <><Backdrop /><div className="login muted">Загрузка…</div></>
  if (!me || !ready) return <><Backdrop /><LoginPage /><Toasts /></>

  return (
    <div className="app">
      <Backdrop />
      <Sidebar />
      <main className="main">
        <Routes>
          <Route path="/" element={<BoardPage />} />
          <Route path="/list" element={<ListPage />} />
          <Route path="/notes" element={<NotesPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <TaskDrawer />
      <TaskContextMenu />
      <ImageLightbox />
      <Toasts />
    </div>
  )
}
