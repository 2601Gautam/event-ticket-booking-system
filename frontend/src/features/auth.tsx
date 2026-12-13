import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { api } from '../shared/api'
import { safeReturn } from '../shared/format'
import { ErrorNotice } from '../shared/ui'
import { useSession } from '../app/session'
import ThemeSwitch from '../app/theme-switch'
import { useCredentialFields } from './credential-fields'
import PasswordRecovery from './password-recovery'
import './auth.css'

export default function Auth({ register = false, recover = false }: { register?: boolean; recover?: boolean }) {
  const { user, expired, signIn } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const target = safeReturn(location.state?.from)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const { email, emailField, passwordField, validateEmail, validatePassword } = useCredentialFields(register, location.state?.email)

  if (user) return <Navigate to={target} replace />
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const fields = event.currentTarget.elements
    const address = fields.namedItem('email') as HTMLInputElement
    const secret = fields.namedItem('password') as HTMLInputElement
    const validEmail = validateEmail(address)
    const validPassword = validatePassword(secret)
    if (!validEmail || !validPassword) {
      const firstInvalid = validEmail ? secret : address
      firstInvalid.focus()
      return
    }
    const email = address.value.trim().toLowerCase(),
      password = secret.value
    setPending(true)
    setError(null)
    try {
      if (register) {
        await api('/auth/register', { method: 'POST', body: { email, password } })
        navigate('/login', { replace: true, state: { from: target, email, registered: true } })
      } else await signIn(email, password)
    } catch (failure) {
      setError(failure)
    } finally {
      setPending(false)
    }
  }
  return (
    <div className="account-layout">
      <div className="house-photo">
        <img
          src="/images/stage-1122.webp"
          srcSet="/images/stage-640.webp 640w, /images/stage-1122.webp 1122w"
          sizes="(max-width: 800px) 100vw, 50vw"
          alt=""
          width="1122"
          height="1402"
          fetchPriority="high"
        />
        <div className="wordmark">
          <img src="/favicon.svg" className="brand-icon" width="34" height="34" alt="" />
          <span>House List</span>
        </div>
        <div className="poster-caption" aria-hidden="true">
          <div className="poster-caption-row">
            <strong>Live rooms, curated nights, instant seat confirmation.</strong>
            <div className="sound-bars" aria-hidden="true">
              {[12, 24, 38, 18, 44, 28, 14, 34, 20, 10].map((height, i) => (
                <i key={i} style={{ height, animationDelay: i * 65 + 'ms' }} />
              ))}
            </div>
          </div>
          <span>House List Box Office · Real-time seat allocation</span>
        </div>
      </div>
      <div className="account-stage">
        <div className="account-topbar">
          <ThemeSwitch />
        </div>
        <section className="account">
          {recover ? <PasswordRecovery /> : (
            <>
              <h1>{register ? 'Create an account' : 'Sign in'}</h1>
              <p className="intro">
                {register ? 'Book shows and keep track of your tickets.' : 'Explore events and manage your tickets.'}
              </p>
              {expired && !register && !location.state?.reset && (
                <p role="status" className="notice">
                  <span>Your session expired. Sign in to continue.</span>
                </p>
              )}
              {location.state?.reset && (
                <p role="status" className="notice success">Password updated. Sign in with your new password.</p>
              )}
              {location.state?.registered && (
                <p role="status" className="notice success">
                  <span>Account created. Sign in to continue.</span>
                </p>
              )}
              <form className="form" noValidate onSubmit={submit} onChange={() => setError(null)}>
                {emailField}
                {passwordField}
                {!register && (
                  <Link className="forgot-link" to="/forgot-password" state={{ email, from: target }}>
                    Forgot password?
                  </Link>
                )}
                {error != null && <ErrorNotice error={error} />}
                <button className="button primary" disabled={pending}>
                  <span>{pending ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</span>
                  <ArrowRight size={17} aria-hidden />
                </button>
              </form>
              <p className="account-switch">
                {register ? 'Already have an account?' : 'New to House List?'}{' '}
                <Link to={register ? '/login' : '/register'} state={{ from: target }}>
                  {register ? 'Sign in' : 'Create an account'}
                </Link>
              </p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
