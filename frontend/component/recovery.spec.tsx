import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import Auth from '../src/features/auth'
import { api } from '../src/shared/api'

vi.mock('../src/shared/api', () => ({ api: vi.fn(), message: (error: Error) => error.message }))
vi.mock('../src/app/session', () => ({ useSession: () => ({ user: null }) }))

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

function openRecovery() {
  render(<MemoryRouter initialEntries={['/login']}>
    <Routes>
      <Route path="/login" element={<Auth key="login" />} />
      <Route path="/forgot-password" element={<Auth key="recovery" recover />} />
    </Routes>
  </MemoryRouter>)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'Reader@Example.test' } })
  fireEvent.click(screen.getByRole('link', { name: 'Forgot password?' }))
}

it('requests an email code, checks the new password, then returns to sign-in without credentials in the URL', async () => {
  vi.mocked(api).mockResolvedValue(undefined)
  openRecovery()
  expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('Reader@Example.test')
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  const otp = await screen.findByLabelText('Six-digit code')
  expect(otp.getAttribute('autocomplete')).toBe('one-time-code')
  expect(api).toHaveBeenCalledWith('/auth/forgot-password', { method: 'POST', body: { email: 'reader@example.test' } })
  expect((screen.getByRole('button', { name: /Resend/ }) as HTMLButtonElement).disabled).toBe(true)
  const password = screen.getByLabelText('New password')
  fireEvent.change(password, { target: { value: 'short' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  expect(document.activeElement).toBe(otp)
  fireEvent.change(otp, { target: { value: '001234' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  expect(document.activeElement).toBe(password)
  expect(api).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('list', { name: 'Password requirements' })).toBeTruthy()
  fireEvent.change(password, { target: { value: 'Concert! Sunset' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  await screen.findByText(/Password updated/)
  expect(api).toHaveBeenLastCalledWith('/auth/reset-password', {
    method: 'POST', body: { email: 'reader@example.test', code: '001234', password: 'Concert! Sunset' },
  })
  expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('')
})

it('allows recovery after a failed request or rejected code, including changing the destination', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Invalid or expired code'))
  openRecovery()
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  await screen.findByText('Offline')
  fireEvent.click(screen.getByRole('button', { name: 'Send code' }))
  fireEvent.change(await screen.findByLabelText('Six-digit code'), { target: { value: '999999' } })
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: 'Concert! Sunset' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }))
  await screen.findByText('Invalid or expired code')
  fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
  await waitFor(() => expect(screen.getByLabelText('Email')).toBeTruthy())
  expect(screen.queryByLabelText('Six-digit code')).toBeNull()
})
