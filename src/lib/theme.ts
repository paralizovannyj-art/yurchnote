import { useEffect, useState } from 'react'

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
