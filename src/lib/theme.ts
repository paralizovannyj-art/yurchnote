import { useEffect, useState } from 'react'

export type AtmosphereId = 'nebula' | 'ocean' | 'sunset' | 'mono'

export interface AtmosphereOption {
  id: AtmosphereId
  label: string
  subtitle: string
  preview: string
}

export const ATMOSPHERES: AtmosphereOption[] = [
  {
    id: 'mono',
    label: 'Спокойный',
    subtitle: 'Почти однотонный',
    preview: 'linear-gradient(135deg, #2a2a30, #18181c)',
  },
  {
    id: 'nebula',
    label: 'Туманность',
    subtitle: 'Фиолет и неон',
    preview: 'radial-gradient(circle at 20% 25%, #7c5cff, transparent 62%), radial-gradient(circle at 82% 78%, #38bdf8, transparent 62%), radial-gradient(circle at 58% 48%, #f472b6, transparent 66%), #0b0b12',
  },
  {
    id: 'ocean',
    label: 'Океан',
    subtitle: 'Глубокий бирюзовый',
    preview: 'radial-gradient(circle at 20% 25%, #0ea5e9, transparent 62%), radial-gradient(circle at 82% 78%, #14b8a6, transparent 62%), radial-gradient(circle at 58% 48%, #3b82f6, transparent 66%), #060d15',
  },
  {
    id: 'sunset',
    label: 'Тёплый закат',
    subtitle: 'Янтарь и коралл',
    preview: 'radial-gradient(circle at 20% 25%, #f97316, transparent 62%), radial-gradient(circle at 82% 78%, #f43f5e, transparent 62%), radial-gradient(circle at 58% 48%, #a855f7, transparent 66%), #12090d',
  },
]

export const DEFAULT_GLASS_TRANSPARENCY = 55
export const MIN_GLASS_TRANSPARENCY = 15
export const MAX_GLASS_TRANSPARENCY = 88

function isAtmosphere(v: string | null): v is AtmosphereId {
  return v === 'nebula' || v === 'ocean' || v === 'sunset' || v === 'mono'
}

const ATMOSPHERE_KEY = 'background'

// Раньше в 'atmosphere' записывалась и «Туманность» по умолчанию, поэтому она не считается выбором.
// То же правило повторено в index.html
function storedAtmosphere(): AtmosphereId {
  const chosen = localStorage.getItem(ATMOSPHERE_KEY)
  if (isAtmosphere(chosen)) return chosen
  const old = localStorage.getItem('atmosphere')
  return isAtmosphere(old) && old !== 'nebula' ? old : 'mono'
}

function clampTransparency(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_GLASS_TRANSPARENCY
  return Math.max(MIN_GLASS_TRANSPARENCY, Math.min(MAX_GLASS_TRANSPARENCY, Math.round(v)))
}

export function useTheme(): ['dark' | 'light', () => void] {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => (localStorage.getItem('theme') === 'light' ? 'light' : 'dark'))
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('theme', theme)
  }, [theme])
  useEffect(() => {
    const h = (e: Event) => setTheme((e as CustomEvent).detail)
    window.addEventListener('theme-change', h)
    return () => window.removeEventListener('theme-change', h)
  }, [])
  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    window.dispatchEvent(new CustomEvent('theme-change', { detail: next }))
  }
  return [theme, toggle]
}

export function useAtmosphere(): [AtmosphereId, (next: AtmosphereId) => void] {
  const [atmo, setAtmoState] = useState<AtmosphereId>(storedAtmosphere)

  useEffect(() => {
    document.documentElement.dataset.atmosphere = atmo
  }, [atmo])

  useEffect(() => {
    const h = (e: Event) => {
      const next = (e as CustomEvent<AtmosphereId>).detail
      if (isAtmosphere(next)) setAtmoState(next)
    }
    window.addEventListener('atmosphere-change', h)
    return () => window.removeEventListener('atmosphere-change', h)
  }, [])

  const setAtmo = (next: AtmosphereId) => {
    setAtmoState(next)
    localStorage.setItem(ATMOSPHERE_KEY, next)
    window.dispatchEvent(new CustomEvent('atmosphere-change', { detail: next }))
  }

  return [atmo, setAtmo]
}

export function useGlassTransparency(): [number, (next: number) => void] {
  const [transparency, setTransparencyState] = useState<number>(() => {
    const raw = localStorage.getItem('glass-transparency')
    if (raw === null) return DEFAULT_GLASS_TRANSPARENCY
    return clampTransparency(Number(raw))
  })

  useEffect(() => {
    const alpha = ((100 - transparency) / 100).toFixed(2)
    document.documentElement.style.setProperty('--g-alpha', alpha)
    localStorage.setItem('glass-transparency', String(transparency))
  }, [transparency])

  useEffect(() => {
    const h = (e: Event) => setTransparencyState(clampTransparency((e as CustomEvent<number>).detail))
    window.addEventListener('glass-transparency-change', h)
    return () => window.removeEventListener('glass-transparency-change', h)
  }, [])

  const setTransparency = (next: number) => {
    const clamped = clampTransparency(next)
    setTransparencyState(clamped)
    window.dispatchEvent(new CustomEvent('glass-transparency-change', { detail: clamped }))
  }

  return [transparency, setTransparency]
}
