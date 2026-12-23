import { createClient, isAuthRetryableFetchError, type RealtimeChannel } from '@supabase/supabase-js'
import { resolveMediaFile } from '../lib/media'
import { SaveError, TABLES, TEXT_FIELD, type Api, type NoteVersion, type Presence, type Profile, type Snapshot, type TableName } from './types'

const PAGE_SIZE = 1000

function saveError(error: { message: string; code?: string }, status: number): SaveError {
  // 0 — нет сети, 401 — истёк токен: такие ошибки проходят сами
  const temporary = status === 0 || status >= 500 || [401, 408, 429].includes(status)
  return new SaveError(error.message, error.code === '23505' ? 'duplicate' : temporary ? 'offline' : 'rejected')
}

export function createSupabaseApi(url: string, key: string): Api {
  const sb = createClient(url, key)
  let presenceClosed: Promise<unknown> = Promise.resolve()

  async function ensureProfile(user: { id: string; email?: string; user_metadata?: Record<string, unknown> }): Promise<Profile> {
    const { data, error: loadError } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (loadError) throw new Error('Не удалось загрузить профиль: ' + loadError.message)
    if (data) return data as Profile
    const fallback: Profile = {
      id: user.id,
      name: (typeof user.user_metadata?.name === 'string' && user.user_metadata.name) || user.email?.split('@')[0] || 'Участник',
      color: '#8b5cf6',
      created_at: new Date().toISOString(),
    }
    const { error } = await sb.from('profiles').insert(fallback as never)
    if (error) throw new Error('Не удалось создать профиль: ' + error.message)
    return fallback
  }

  function formatAuthError(err: { code?: string; message?: string } | null): string {
    if (!err) return 'Неверная почта или пароль'
    const code = err.code ?? ''
    const msg = (err.message ?? '').toLowerCase()
    if (code === 'invalid_credentials' || msg.includes('invalid login credentials')) return 'Неверная почта или пароль'
    if (code === 'email_not_confirmed' || msg.includes('email not confirmed')) return 'Почта не подтверждена (включите Auto Confirm User в Supabase)'
    if (code === 'email_provider_disabled' || msg.includes('email logins are disabled')) return 'Вход по почте отключён в настройках Supabase'
    if (code === 'over_request_rate_limit' || code === 'too_many_requests' || msg.includes('rate limit')) return 'Слишком много попыток входа. Подождите минуту'
    if (msg.includes('failed to fetch') || msg.includes('network')) return 'Нет соединения с сервером'
    return 'Ошибка входа: ' + (err.message || code || 'неизвестная ошибка')
  }

  // Supabase отдаёт не больше 1000 строк за запрос: большие таблицы читаем частями
  async function loadTable(table: TableName): Promise<unknown[]> {
    const first = await sb.from(table).select('*').limit(PAGE_SIZE)
    if (first.error) throw new Error(first.error.message)
    if (first.data.length < PAGE_SIZE) return first.data
    const rows: unknown[] = []
    for (;;) {
      const page = await sb.from(table).select('*').order('id').range(rows.length, rows.length + PAGE_SIZE - 1)
      if (page.error) throw new Error(page.error.message)
      rows.push(...page.data)
      if (page.data.length < PAGE_SIZE) return rows
    }
  }

  return {
    mode: 'supabase',
    async getSession() {
      const { data, error } = await sb.auth.getSession()
      // Без сети сессия остаётся в браузере: показываем ошибку с повтором, а не форму входа
      if (error && isAuthRetryableFetchError(error)) throw new Error('Нет соединения с сервером')
      const user = data.session?.user
      return user ? ensureProfile(user) : null
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password })
      if (error || !data.user) throw new Error(formatAuthError(error))
      return ensureProfile(data.user)
    },
    async signOut() {
      const { error } = await sb.auth.signOut()
      // Без сети обычный выход оставляет сессию в браузере
      if (error) await sb.auth.signOut({ scope: 'local' })
    },
    demoUsers: () => [],
    async loadAll() {
      const res = await Promise.all(TABLES.map(loadTable))
      const snap = Object.fromEntries(TABLES.map((t, i) => [t, res[i]]))
      return snap as unknown as Snapshot
    },
    async insert(table, row) {
      const { error, status } = await sb.from(table).insert(row as never)
      if (error) throw saveError(error, status)
    },
    async update(table, id, patch) {
      const { error, status } = await sb.from(table).update(patch as never).eq('id', id)
      if (error) throw saveError(error, status)
    },
    async saveText(table, id, patch, version) {
      const { data, error } = await sb.from(table)
        .update({ ...patch, updated_at: new Date().toISOString() } as never)
        .eq('id', id)
        .eq('updated_at', version)
        .select('updated_at')
      if (error) throw new Error(error.message)
      return (data as { updated_at: string }[])[0]?.updated_at ?? null
    },
    async loadText(table, id) {
      const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle()
      if (error) throw new Error(error.message)
      return data ? { text: data[TEXT_FIELD[table]], version: data.updated_at } : null
    },
    async remove(table, id) {
      const { error, status } = await sb.from(table).delete().eq('id', id)
      if (error) throw saveError(error, status)
    },
    async run(op, args) {
      const { error, status } = await sb.rpc(op, args as never)
      if (error) throw saveError(error, status)
    },
    async noteVersions(noteId) {
      const { data, error } = await sb.from('note_versions').select('*').eq('note_id', noteId).order('saved_at', { ascending: false }).limit(50)
      if (error) throw new Error(error.message)
      return data as NoteVersion[]
    },
    async addNoteVersion(version) {
      const { error, status } = await sb.from('note_versions').insert(version as never)
      if (error) throw saveError(error, status)
    },
    async uploadMedia(file) {
      const resolved = resolveMediaFile(file)
      if (!resolved) {
        throw new Error('Поддерживаются фото (PNG, JPG, GIF, WebP, AVIF), видео (MP4, WebM) и звук (MP3, WAV, OGG)')
      }
      const maxBytes = resolved.kind === 'image' ? 15 * 1024 * 1024 : 50 * 1024 * 1024
      if (file.size > maxBytes) {
        throw new Error(resolved.kind === 'image' ? 'Изображение больше 15 МБ' : 'Видео или аудио больше 50 МБ')
      }
      const { data: sessionData } = await sb.auth.getSession()
      const uid = sessionData.session?.user.id ?? 'shared'
      const path = `${uid}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${resolved.ext}`
      const { error } = await sb.storage.from('media').upload(path, file, {
        contentType: resolved.contentType,
        cacheControl: '31536000',
        upsert: false,
      })
      if (error) throw new Error(error.message)
      return sb.storage.from('media').getPublicUrl(path).data.publicUrl
    },
    presence(onChange) {
      let ch: RealtimeChannel | null = null
      let mine: Presence | null = null
      let joined = false
      let left = false
      // Пока прежний канал закрывается, библиотека отдала бы его же вместо нового
      void presenceClosed.then(() => sb.realtime.setAuth()).then(() => {
        if (left) return
        // Закрытый канал: без входа не видно, кто что читает
        const room = sb.channel('notes-presence', { config: { private: true } })
        ch = room
        room.on('presence', { event: 'sync' }, () => {
          if (!left) onChange(Object.values(room.presenceState<Presence & Record<string, unknown>>()).flat())
        })
        room.subscribe((status) => {
          joined = status === 'SUBSCRIBED'
          if (left) return
          if (!joined) onChange([])
          else if (mine) void room.track({ ...mine })
        })
      }).catch(() => {})
      return {
        track(p) {
          mine = p
          if (joined) void ch?.track({ ...p })
        },
        leave() {
          left = true
          if (ch) presenceClosed = sb.removeChannel(ch).catch(() => {})
        },
      }
    },
    subscribe(cb, onSignOut, onConnected) {
      const ch = sb.channel('planner')
      for (const table of TABLES) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
          const type = payload.eventType
          const row = (type === 'DELETE' ? payload.old : payload.new) as { id: string }
          if (row?.id) cb({ table: table as TableName, type, row })
        })
      }
      // Срабатывает и при первом подключении, и после каждого восстановления связи
      ch.subscribe((status) => { if (status === 'SUBSCRIBED') onConnected?.() })
      const { data: authSub } = sb.auth.onAuthStateChange((event, session) => {
        if (event === 'TOKEN_REFRESHED' && session?.access_token) {
          sb.realtime.setAuth(session.access_token)
        } else if (event === 'SIGNED_OUT') {
          onSignOut?.()
        }
      })
      return () => {
        authSub.subscription.unsubscribe()
        sb.removeChannel(ch)
      }
    },
  }
}
