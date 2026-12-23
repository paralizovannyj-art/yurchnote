import { useState } from 'react'
import { Check, Download, LogOut, RotateCcw, X } from 'lucide-react'
import { usePick, useStore } from '../../store'
import { Avatar, ConfirmDialog, Swatches, PALETTE } from '../../components/ui'
import type { Trash } from '../../store'
import type { SoftDeleted, SoftTable } from '../../data/types'
import { relTime } from '../../lib/dates'
import {
  ATMOSPHERES,
  DEFAULT_GLASS_TRANSPARENCY,
  MAX_GLASS_TRANSPARENCY,
  MIN_GLASS_TRANSPARENCY,
  useAtmosphere,
  useGlassTransparency,
  useTheme,
} from '../../lib/theme'

type TrashItem = { table: SoftTable; id: string; title: string; icon: string; kind: string; at: string; by: string | null }

function trashItems(trash: Trash): TrashItem[] {
  const folders = trash.note_folders.map((f) => {
    const inside = trash.notes.filter((n) => n.folder_id === f.id && n.deleted_at === f.deleted_at)
    return { folder: f, inside }
  })
  // Заметки, удалённые вместе с папкой, возвращаются вместе с ней
  const nested = new Set(folders.flatMap((f) => f.inside.map((n) => n.id)))
  const common = (r: SoftDeleted) => ({ at: r.deleted_at ?? '', by: r.deleted_by ?? null })
  return [
    ...trash.tasks.map((x) => ({ table: 'tasks' as const, id: x.id, title: x.title, icon: '📋', kind: 'Задача', ...common(x) })),
    ...trash.notes.filter((x) => !nested.has(x.id)).map((x) => ({ table: 'notes' as const, id: x.id, title: x.title, icon: x.icon, kind: 'Заметка', ...common(x) })),
    ...folders.map(({ folder: x, inside }) => ({
      table: 'note_folders' as const, id: x.id, title: x.name, icon: x.icon,
      kind: inside.length > 0 ? `Папка · ${inside.length} зам.` : 'Папка', ...common(x),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at))
}

export default function SettingsPage() {
  const { me, profiles, trash, patch, restoreTrash, removeTrash, clearTrash, signOut } = usePick('me', 'profiles', 'trash', 'patch', 'restoreTrash', 'removeTrash', 'clearTrash', 'signOut')
  const items = trashItems(trash)
  const [purging, setPurging] = useState<TrashItem | 'all' | null>(null)
  const [exporting, setExporting] = useState('')
  const toast = useStore((s) => s.toast)
  const [theme, toggle] = useTheme()

  const exportAll = async () => {
    setExporting('Собираем архив…')
    try {
      const { downloadArchive } = await import('../../lib/exportData')
      const failed = await downloadArchive((done, total) => {
        if (total > 0) setExporting(`Скачиваем файлы: ${done} из ${total}`)
      })
      if (failed > 0) toast(`Архив готов, но не скачались файлы: ${failed}. На них остались ссылки`, { duration: 12000 })
    } catch (err) {
      toast('Не удалось собрать архив: ' + (err as Error).message)
    }
    setExporting('')
  }
  const [atmosphere, setAtmosphere] = useAtmosphere()
  const [transparency, setTransparency] = useGlassTransparency()

  return (
    <>
      <div className="page-head"><h1>Настройки</h1></div>
      <div className="page-body">
        <div className="settings">
          <div className="card-block">
            <h2>Профиль</h2>
            <div className="field">
              <label>Имя</label>
              <input
                key={(me?.id ?? '') + ':' + (me?.name ?? '')}
                className="input"
                defaultValue={me?.name}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => { const v = e.target.value.trim(); if (v && me && v !== me.name) patch('profiles', me.id, { name: v }) }}
              />
            </div>
            <div className="field">
              <label>Цвет</label>
              <Swatches value={me?.color ?? PALETTE[0]} onChange={(c) => { if (me) patch('profiles', me.id, { color: c }) }} />
            </div>
            {profiles.length > 0 && (
              <div className="field">
                <label>Команда · {profiles.length}</label>
                <div className="team-pills">
                  {profiles.map((u) => (
                    <span key={u.id} className={'team-pill' + (u.id === me?.id ? ' me' : '')}>
                      <Avatar user={u} size={20} />
                      <span>{u.name}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => { void signOut() }}>
              <LogOut size={15} />Выйти
            </button>
          </div>

          <div className="card-block">
            <h2>Оформление</h2>
            <div className="field">
              <label>Тема</label>
              <div className="seg" style={{ alignSelf: 'flex-start' }}>
                <button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => theme !== 'dark' && toggle()}>Тёмная</button>
                <button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => theme !== 'light' && toggle()}>Светлая</button>
              </div>
            </div>

            <div className="field">
              <label>Фон</label>
              <div className="atmo-grid">
                {ATMOSPHERES.map((a) => {
                  const active = atmosphere === a.id
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className={'atmo-card' + (active ? ' on' : '')}
                      onClick={() => setAtmosphere(a.id)}
                      aria-pressed={active}
                    >
                      <span className="atmo-preview" style={{ background: a.preview }}>
                        {active && <span className="atmo-check"><Check size={12} /></span>}
                      </span>
                      <span className="atmo-name">{a.label}</span>
                      <span className="atmo-sub">{a.subtitle}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="field">
              <div className="glass-slider-head">
                <label htmlFor="glass-transparency-slider">Прозрачность стекла</label>
                <div className="glass-slider-meta">
                  <span className="glass-slider-val">{transparency}%</span>
                  {transparency !== DEFAULT_GLASS_TRANSPARENCY && (
                    <button
                      type="button"
                      className="glass-slider-reset"
                      onClick={() => setTransparency(DEFAULT_GLASS_TRANSPARENCY)}
                      title="Вернуть прозрачность по умолчанию"
                    >
                      <RotateCcw size={12} />Сбросить
                    </button>
                  )}
                </div>
              </div>
              <div className="glass-slider-wrap">
                <input
                  id="glass-transparency-slider"
                  type="range"
                  className="glass-slider"
                  min={MIN_GLASS_TRANSPARENCY}
                  max={MAX_GLASS_TRANSPARENCY}
                  step={1}
                  value={transparency}
                  onChange={(e) => setTransparency(Number(e.target.value))}
                />
                <div className="glass-slider-hints">
                  <span>Матовое</span>
                  <span>Воздушное</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card-block">
            <div className="trash-head">
              <h2>Корзина {items.length > 0 && <span className="muted" style={{ fontWeight: 500 }}>· {items.length}</span>}</h2>
              {items.length > 0 && (
                <button type="button" className="btn ghost sm" onClick={() => setPurging('all')}>Очистить</button>
              )}
            </div>
            {items.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Удалённые задачи, заметки и папки появляются здесь. Вернуть их может любой участник команды. Через 30 дней они удаляются навсегда.
              </p>
            ) : (
              <>
              <p className="muted" style={{ fontSize: 13 }}>Через 30 дней удалённое стирается навсегда.</p>
              <div className="trash-list">
                {items.map((item) => {
                  const who = profiles.find((p) => p.id === item.by)?.name
                  return (
                    <div key={item.id} className="trash-row">
                      <span className="trash-icon">{item.icon}</span>
                      <div className="trash-meta">
                        <span className="trash-title">{item.title || 'Без названия'}</span>
                        <span className="trash-sub">{item.kind} · удалено {relTime(item.at)}{who ? ` · ${who}` : ''}</span>
                      </div>
                      <button type="button" className="btn sm" onClick={() => restoreTrash(item.table, item.id)}>
                        <RotateCcw size={13} />Вернуть
                      </button>
                      <button type="button" className="icon-btn sm" onClick={() => setPurging(item)} title="Удалить навсегда" aria-label="Удалить навсегда">
                        <X size={14} />
                      </button>
                    </div>
                  )
                })}
              </div>
              </>
            )}
          </div>

          <div className="card-block">
            <h2>Экспорт</h2>
            <p className="muted" style={{ fontSize: 13 }}>
              Архив с заметками и задачами в Markdown, загруженными фото, видео и звуком и полной копией данных в data.json.
            </p>
            <button type="button" className="btn" style={{ alignSelf: 'flex-start' }} disabled={!!exporting} onClick={() => { void exportAll() }}>
              <Download size={15} />{exporting || 'Скачать всё'}
            </button>
          </div>
        </div>
      </div>
      {purging && (
        <ConfirmDialog
          text={purging === 'all'
            ? `Всё содержимое корзины (${items.length}) будет удалено навсегда у всей команды.`
            : `«${purging.title || 'Без названия'}» будет удалено навсегда у всей команды.`}
          confirmLabel="Удалить навсегда"
          onConfirm={() => { if (purging === 'all') clearTrash(); else removeTrash(purging.table, purging.id) }}
          onClose={() => setPurging(null)}
        />
      )}
    </>
  )
}
