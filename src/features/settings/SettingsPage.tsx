import { Check, RotateCcw, X } from 'lucide-react'
import { useStore } from '../../store'
import { Avatar, Swatches, PALETTE } from '../../components/ui'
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

export default function SettingsPage() {
  const { me, profiles, trash, patch, restoreTrash, removeTrash, clearTrash } = useStore()
  const [theme, toggle] = useTheme()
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
          </div>

          <div className="card-block">
            <h2>Оформление и атмосфера</h2>
            <div className="field">
              <label>Тема</label>
              <div className="seg" style={{ alignSelf: 'flex-start' }}>
                <button type="button" className={theme === 'dark' ? 'on' : ''} onClick={() => theme !== 'dark' && toggle()}>Тёмная</button>
                <button type="button" className={theme === 'light' ? 'on' : ''} onClick={() => theme !== 'light' && toggle()}>Светлая</button>
              </div>
            </div>

            <div className="field">
              <label>Атмосфера фона</label>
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
              <h2>Корзина {trash.length > 0 && <span className="muted" style={{ fontWeight: 500 }}>· {trash.length}</span>}</h2>
              {trash.length > 0 && (
                <button type="button" className="btn ghost sm" onClick={clearTrash}>Очистить</button>
              )}
            </div>
            {trash.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Удалённые задачи, заметки и папки появляются здесь, чтобы их можно было вернуть при случайном удалении.
              </p>
            ) : (
              <div className="trash-list">
                {trash.map((item) => {
                  const kindLabel =
                    item.kind === 'task'
                      ? 'Задача'
                      : item.kind === 'note'
                        ? 'Заметка'
                        : item.deletedNotes.length > 0
                          ? `Папка · ${item.deletedNotes.length} зам.`
                          : 'Папка'
                  const icon = item.kind === 'task' ? '📋' : item.icon
                  return (
                    <div key={item.id} className="trash-row">
                      <span className="trash-icon">{icon}</span>
                      <div className="trash-meta">
                        <span className="trash-title">{item.title}</span>
                        <span className="trash-sub">{kindLabel} · удалено {relTime(item.deletedAt)}</span>
                      </div>
                      <button type="button" className="btn sm" onClick={() => { void restoreTrash(item.id) }}>
                        <RotateCcw size={13} />Вернуть
                      </button>
                      <button type="button" className="icon-btn sm" onClick={() => removeTrash(item.id)} title="Убрать из корзины">
                        <X size={14} />
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
