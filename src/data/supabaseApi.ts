import { createClient } from '@supabase/supabase-js'
import { TABLES, type Api, type Profile, type Snapshot, type TableName } from './types'

export function createSupabaseApi(url: string, key: string): Api {
  const sb = createClient(url, key)

  async function ensureProfile(user: { id: string; email?: string; user_metadata?: Record<string, unknown> }): Promise<Profile> {
    const { data } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle()
    if (data) return data as Profile
    const fallback: Profile = {
      id: user.id,
      name: (typeof user.user_metadata?.name === 'string' && user.user_metadata.name) || user.email?.split('@')[0] || 'Участник',
      color: '#8b5cf6',
      created_at: new Date().toISOString(),
    }
    const { error } = await sb.from('profiles').insert(fallback as never)
    if (error) throw new Error('Профиль не найден: ' + error.message)
    return fallback
  }

  return {
    mode: 'supabase',
    async getSession() {
      const { data } = await sb.auth.getSession()
      const user = data.session?.user
      return user ? ensureProfile(user) : null
    },
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password })
      if (error || !data.user) throw new Error('Неверная почта или пароль')
      return ensureProfile(data.user)
    },
    async signOut() {
      await sb.auth.signOut()
    },
    demoUsers: () => [],
    async loadAll() {
      const res = await Promise.all(TABLES.map((t) => sb.from(t).select('*')))
      const snap: Record<string, unknown[]> = {}
      res.forEach((r, i) => {
        if (r.error) throw new Error(r.error.message)
        snap[TABLES[i]] = r.data ?? []
      })
      return snap as unknown as Snapshot
    },
    async insert(table, row) {
      const { error } = await sb.from(table).insert(row as never)
      if (error) throw new Error(error.message)
    },
    async update(table, id, patch) {
      const { error } = await sb.from(table).update(patch as never).eq('id', id)
      if (error) throw new Error(error.message)
    },
    async remove(table, id) {
      const { error } = await sb.from(table).delete().eq('id', id)
      if (error) throw new Error(error.message)
    },
    subscribe(cb) {
      const ch = sb.channel('planner')
      for (const table of TABLES) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
          const type = payload.eventType
          const row = (type === 'DELETE' ? payload.old : payload.new) as { id: string }
          if (row?.id) cb({ table: table as TableName, type, row })
        })
      }
      ch.subscribe()
      return () => { sb.removeChannel(ch) }
    },
  }
}
