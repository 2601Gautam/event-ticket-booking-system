import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { api } from '../shared/api'
import { safeReturn } from '../shared/format'
import { ErrorNotice, Field } from '../shared/ui'
import { useCredentialFields } from './credential-fields'

export default function PasswordRecovery() {
  const location = useLocation()
  const navigate = useNavigate()
  const from = safeReturn(location.state?.from)
  const { email, emailField, validateEmail } = useCredentialFields(false, location.state?.email)
  const [address, setAddress] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [sentAt, setSentAt] = useState(0)
  const [remaining, setRemaining] = useState(0)
  const [codeError, setCodeError] = useState(false)
  const otp = useRef<HTMLInputElement>(null)
  const { passwordField, validatePassword } = useCredentialFields(true, '', 'New password')

  useEffect(() => {
    if (!address) return
    otp.current?.focus()
    const until = sentAt + 60_000
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [address, sentAt])

  async function sendCode(to: string) {
    if (pending) return
    setPending(true)
    setError(null)
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email: to } })
      setSentAt(Date.now())
      setRemaining(60)
      setAddress(to)
      setCodeError(false)
      if (otp.current) {
        otp.current.value = ''
        otp.current.focus()
      }
    } catch (failure) {
      setError(failure)
    } finally {
      setPending(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const fields = event.currentTarget.elements
    if (!address) {
      const input = fields.namedItem('email') as HTMLInputElement
      if (!validateEmail(input)) return input.focus()
      return sendCode(input.value.trim().toLowerCase())
    }
    const code = otp.current!.value.trim()
    if (!/^\d{6}$/.test(code)) {
      setCodeError(true)
      return otp.current?.focus()
    }
    const password = fields.namedItem('password') as HTMLInputElement
    if (!validatePassword(password)) return password.focus()
    setError(null)
    setPending(true)
    try {
      await api('/auth/reset-password', { method: 'POST', body: { email: address, code, password: password.value } })
      navigate('/login', { replace: true, state: { from, email: address, reset: true } })
    } catch (failure) {
      setError(failure)
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <h1>{address ? 'Reset your password' : 'Forgot password?'}</h1>
      <p className="intro" role="status">
        {address
          ? <>If <strong>{address}</strong> is eligible, look for a six-digit code. It expires in 10 minutes.</>
          : 'Enter your account email to request a six-digit reset code.'}
      </p>
      <form className="form" noValidate onSubmit={submit} onChange={() => setError(null)}>
        {address ? (
          <>
            <input type="hidden" name="email" value={address} autoComplete="username" />
            <Field label="Six-digit code">
              <input className="reset-code" name="code" ref={otp} type="text" inputMode="numeric"
                autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}" aria-invalid={codeError}
                aria-describedby={codeError ? 'code-help' : undefined} onChange={() => setCodeError(false)} />
            </Field>
            {codeError && <small id="code-help" role="alert">Enter all six digits from the email.</small>}
            <div className="code-tools">
              <button type="button" disabled={pending || remaining > 0} onClick={() => void sendCode(address)}>
                {remaining ? 'Resend in ' + remaining + 's' : 'Resend code'}
              </button>
              <button type="button" disabled={pending} onClick={() => { setAddress(''); setError(null) }}>
                Change email
              </button>
            </div>
            {passwordField}
          </>
        ) : emailField}
        {error != null && <ErrorNotice error={error} />}
        <button className="button primary" disabled={pending}>
          {pending ? 'Please wait…' : address ? 'Reset password' : 'Send code'}
          <ArrowRight size={17} aria-hidden />
        </button>
      </form>
      <p className="account-switch"><Link to="/login" state={{ from, email }}>Back to sign in</Link></p>
    </>
  )
}
