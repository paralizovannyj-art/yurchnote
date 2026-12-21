import { useState } from 'react'
import { useStore } from '../../store'
import { api } from '../../data'
import { Avatar } from '../../components/ui'
import { Logo } from '../../components/Logo'

export default function LoginPage() {
  const signIn = useStore((s) => s.signIn)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const demo = api.mode === 'demo'

  const submit = async (e?: React.FormEvent, who = email) => {
    e?.preventDefault()
    setBusy(true); setError('')
    try { await signIn(who, password) } catch (err) { setError((err as Error).message) }
    setBusy(false)
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={(e) => submit(e)}>
        <div className="brand" style={{ padding: 0, fontSize: 18 }}><span className="brand-logo"><Logo size={34} /></span>YurchNote</div>
        {demo ? (
          <>
            <h1>Кто вы?</h1>
            <p className="muted">Демо-режим: данные хранятся в этом браузере. Подключите Supabase, чтобы работать командой.</p>
            {api.demoUsers().map((u) => (
              <button key={u.id} type="button" className="btn" style={{ justifyContent: 'flex-start', padding: '10px 12px' }} onClick={() => submit(undefined, u.id)}>
                <Avatar user={u} size={24} />{u.name}
              </button>
            ))}
          </>
        ) : (
          <>
            <h1>Вход</h1>
            <input className="input" type="email" placeholder="Почта" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            <input className="input" type="password" placeholder="Пароль" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            {error && <div className="error">{error}</div>}
            <button className="btn primary" style={{ justifyContent: 'center' }} disabled={busy}>Войти</button>
          </>
        )}
        {demo && error && <div className="error">{error}</div>}
      </form>
    </div>
  )
}
