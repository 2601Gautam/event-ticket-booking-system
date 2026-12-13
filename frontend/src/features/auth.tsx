import { minimumPasswordLength, newPasswordIssue, passwordChecks, tooShort } from '../../../src/auth/new-password'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, ArrowRight, Check, Eye, EyeOff, Info, LockKeyhole, Mail, Minus, Ticket } from 'lucide-react'
import { api } from '../shared/api'
import { safeReturn } from '../shared/format'
import { ErrorNotice, Field } from '../shared/ui'
import { useSession } from '../app/session'
import ThemeSwitch from '../app/theme-switch'
import './auth.css'

// Match the API's string length and UTF-8 byte limits without retaining passwords in state.
function emailIssue(input: HTMLInputElement) {
  const email = input.value.trim().toLowerCase()
  if (!email) return 'Enter your email address.'
  if (email.length > 254) return 'Use 254 characters or fewer.'
  if (input.validity.typeMismatch || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/u.test(email))
    return 'Use an email like name@example.com.'
  return ''
}

function passwordIssue(value: string, register: boolean, email: string) {
  if (!value) return 'Enter your password.'
  if (register) return newPasswordIssue(value, email)
  if (value.includes('\0')) return 'Remove the null character from your password.'
  const remaining = minimumPasswordLength - value.length
  if (remaining > 0) return `Add ${remaining} more character${remaining === 1 ? '' : 's'} to reach ${minimumPasswordLength}.`
  if (new TextEncoder().encode(value).length > 256)
    return 'Password is over the 256-byte limit. Shorten it or use fewer multibyte characters.'
  return ''
}

function PasswordChecklist({ checks }: { checks: ReturnType<typeof passwordChecks> }) {
  const rules = [
    { label: `At least ${minimumPasswordLength} characters`, met: checks.remaining === 0 },
    { label: 'One uppercase letter', met: checks.uppercase },
    { label: 'One special character (!, @, #)', met: checks.special },
  ]
  const metCount = rules.filter((r) => r.met).length
  return (
    <>
      <div className="password-meter" aria-hidden="true">
        {rules.map((rule, index) => (
          <span key={rule.label} className={index < metCount ? 'filled' : undefined} />
        ))}
      </div>
      <ul id="password-rules" className="password-rules" aria-label="Password requirements">
        {rules.map(({ label, met }) => {
          const Icon = met ? Check : Minus
          return (
            <li key={label} className={met ? 'met' : undefined}>
              <Icon size={15} strokeWidth={met ? 2.4 : 2} aria-hidden />
              <span className="sr-only">{met ? 'Met: ' : 'Needed: '}</span>
              {label}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function Feedback({ id, issue, hint, success }: { id: string; issue?: string; hint: string; success: string }) {
  const state = issue === undefined ? 'hint' : issue ? 'issue' : 'valid'
  return (
    <small id={id} className={'credential-feedback ' + state} aria-live="polite" aria-atomic="true">
      {state === 'valid' && <Check size={15} strokeWidth={2.2} aria-hidden />}
      {state === 'issue' && <AlertTriangle size={15} strokeWidth={2} aria-hidden />}
      <span>{issue === undefined ? hint : issue || success}</span>
    </small>
  )
}

export default function Auth({ register = false }: { register?: boolean }) {
  const { user, expired, signIn } = useSession()
  const location = useLocation()
  const navigate = useNavigate()
  const target = safeReturn(location.state?.from)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [show, setShow] = useState(false)
  const [emailError, setEmailError] = useState<string>()
  const [checks, setChecks] = useState(() => passwordChecks(''))
  const [passwordError, setPasswordError] = useState<string>()

  function validatePassword(input: HTMLInputElement) {
    const address = input.form!.elements.namedItem('email') as HTMLInputElement
    if (register) setChecks(passwordChecks(input.value))
    const issue = passwordIssue(input.value, register, address.value)
    input.setCustomValidity(issue)
    setPasswordError(issue)
    return !issue
  }

  function validateEmail(input: HTMLInputElement) {
    const issue = emailIssue(input)
    input.setCustomValidity(issue)
    setEmailError(issue)
    return !issue
  }

  function emailChanged(input: HTMLInputElement) {
    validateEmail(input)
    const secret = input.form!.elements.namedItem('password') as HTMLInputElement
    if (register && secret.value) validatePassword(secret)
  }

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
          <span className="brand-mark">
            <Ticket aria-hidden size={18} strokeWidth={2} />
          </span>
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
          <h1>{register ? 'Create an account' : 'Sign in'}</h1>
          <p className="intro">
            {register ? 'Book shows and keep track of your tickets.' : 'Explore events and manage your tickets.'}
          </p>
          {expired && !register && (
            <p role="status" className="notice">
              <Info size={17} aria-hidden />
              <span>Your session expired. Sign in to continue.</span>
            </p>
          )}
          {location.state?.registered && (
            <p role="status" className="notice success">
              <Check size={17} aria-hidden />
              <span>Account created. Sign in to continue.</span>
            </p>
          )}
          <form className="form" noValidate onSubmit={submit} onChange={() => setError(null)}>
            <div>
              <Field label="Email">
                <span className="account-input">
                  <Mail aria-hidden size={17} />
                  <input
                    placeholder="you@example.com"
                    name="email"
                    type="email"
                    required
                    autoComplete="email"
                    defaultValue={location.state?.email}
                    aria-describedby="email-help"
                    aria-invalid={!!emailError}
                    onChange={(event) => emailChanged(event.currentTarget)}
                    onBlur={(event) => validateEmail(event.currentTarget)}
                  />
                </span>
              </Field>
              <Feedback id="email-help" issue={emailError} hint="" success="Valid email format" />
            </div>
            <div>
              <div className="password-control">
                <Field label="Password">
                  <span className="account-input">
                    <LockKeyhole aria-hidden size={17} />
                    <input
                      placeholder={register ? 'Choose a password' : 'Enter your password'}
                      name="password"
                      type={show ? 'text' : 'password'}
                      required
                      minLength={minimumPasswordLength}
                      aria-describedby={register ? 'password-rules password-help' : 'password-help'}
                      aria-invalid={!!passwordError}
                      autoComplete={register ? 'new-password' : 'current-password'}
                      onChange={(event) => validatePassword(event.currentTarget)}
                      onBlur={(event) => validatePassword(event.currentTarget)}
                    />
                  </span>
                </Field>
                <button
                  type="button"
                  className="reveal"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  aria-pressed={show}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {register && <PasswordChecklist checks={checks} />}
              <Feedback
                id="password-help"
                issue={passwordError === tooShort ? undefined : passwordError}
                hint=""
                success="Password meets the requirements"
              />
            </div>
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
        </section>
      </div>
    </div>
  )
}
