import {useLayoutEffect, useState} from 'react'
import {Moon, Sun} from 'lucide-react'

const key = 'house-list.theme'

function applyTheme(theme:'dark'|'light') {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#161514':'#faf9f6')
}

export default function ThemeSwitch() {
  const [light,setLight] = useState(()=>{
    try { return localStorage.getItem(key)==='light' }
    catch { return false }
  })
  useLayoutEffect(()=>{
    applyTheme(light?'light':'dark')
    return ()=>applyTheme('dark')
  },[light])

  function toggle() {
    setLight(!light)
    try { localStorage.setItem(key,light?'dark':'light') }
    catch { /* The switch still works when browser storage is blocked. */ }
  }
  const label = light?'Switch to dark mode':'Switch to light mode'
  const Icon = light?Moon:Sun
  return <button type="button" className="theme-switch" aria-label={label} title={label} onClick={toggle}>
    <Icon size={20} aria-hidden/>
  </button>
}
