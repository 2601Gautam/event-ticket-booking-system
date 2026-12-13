import {afterEach,expect,it} from 'vitest'
import {cleanup,fireEvent,render,screen} from '@testing-library/react'
import ThemeSwitch from '../src/app/theme-switch'

afterEach(()=>{cleanup(); localStorage.clear()})

it('defaults to dark, persists light and dark across remounts without resetting on unmount',()=>{
  const root=document.documentElement
  const first=render(<ThemeSwitch/>)
  expect(root.dataset.theme).toBe('dark')
  fireEvent.click(screen.getByRole('button',{name:'Switch to light mode'}))
  expect(root.dataset.theme).toBe('light')
  first.unmount()
  expect(root.dataset.theme).toBe('light')
  render(<ThemeSwitch/>)
  expect(root.dataset.theme).toBe('light')
  fireEvent.click(screen.getByRole('button',{name:'Switch to dark mode'}))
  expect(root.dataset.theme).toBe('dark')
})
