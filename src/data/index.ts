import { createLocalApi } from './localApi'
import { createSupabaseApi } from './supabaseApi'
import type { Api } from './types'

const isDemoMode = import.meta.env.MODE === 'demo'
const url = isDemoMode ? undefined : (import.meta.env.VITE_SUPABASE_URL as string | undefined)
const key = isDemoMode ? undefined : ((import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined)

export const api: Api = url && key ? createSupabaseApi(url, key) : createLocalApi()
