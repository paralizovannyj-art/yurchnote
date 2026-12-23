import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
// Порядок важен: более поздние файлы переопределяют ранние
import './styles/glass.css'
import './styles/board.css'
import './styles/notes.css'
import './styles/media.css'
import './styles/overlays.css'
import './styles/motion.css'
import './styles/task.css'
import './styles/editor.css'
import './styles/players.css'
import './styles/templates-trash.css'
import './styles/editor-menus.css'
import './styles/settings.css'
import './styles/doc-blocks.css'
import './styles/note-cover.css'
import './styles/spotlight.css'
import './styles/notes-extras.css'
import './styles/history.css'
import App from './App'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
