import { useId } from 'react'

export function Logo({ size = 26 }: { size?: number }) {
  const uid = useId().replace(/:/g, '')
  const bg = `lg-bg-${uid}`
  const sheen = `lg-sheen-${uid}`
  const glow = `lg-glow-${uid}`
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <defs>
        <linearGradient id={bg} x1="12" y1="4" x2="88" y2="96" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#9b7bff" />
          <stop offset="0.55" stopColor="#4f8bff" />
          <stop offset="1" stopColor="#2ec4f1" />
        </linearGradient>
        <linearGradient id={sheen} x1="50" y1="0" x2="50" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <radialGradient id={glow} cx="76" cy="80" r="40" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f472b6" stopOpacity="0.75" />
          <stop offset="1" stopColor="#f472b6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100" height="100" rx="26" fill={`url(#${bg})`} />
      <rect width="100" height="100" rx="26" fill={`url(#${glow})`} />
      <path d="M0 26a26 26 0 0 1 26-26h48a26 26 0 0 1 26 26v8C70 46 30 46 0 34z" fill={`url(#${sheen})`} />
      <rect x="1" y="1" width="98" height="98" rx="25" fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.6" />
      <path d="M30 27 50 54 70 27M50 54v22" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="74" cy="74" r="6" fill="#fff" fillOpacity="0.95" />
    </svg>
  )
}
