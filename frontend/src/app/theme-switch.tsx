import { useLayoutEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

const key = 'house-list.theme'

function applyTheme(theme: 'dark' | 'light') {
  document.documentElement.dataset.theme = theme
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', theme === 'dark' ? '#0b0d10' : '#f5f6f7')
}

export default function ThemeSwitch() {
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem(key) === 'light'
    } catch {
      return false
    }
  })

  useLayoutEffect(() => {
    applyTheme(light ? 'light' : 'dark')
  }, [light])

  function toggle() {
    const next = !light
    setLight(next)
    try {
      localStorage.setItem(key, next ? 'light' : 'dark')
    } catch {
      /* The switch still works when browser storage is blocked. */
    }
  }

  const label = light ? 'Switch to dark mode' : 'Switch to light mode'
  const Icon = light ? Moon : Sun
  return (
    <button type="button" className="theme-switch" aria-label={label} title={label} onClick={toggle}>
      <Icon size={18} strokeWidth={1.9} aria-hidden />
    </button>
  )
}
