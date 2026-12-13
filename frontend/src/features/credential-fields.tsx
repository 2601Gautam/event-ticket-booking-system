import { minimumPasswordLength, newPasswordIssue, passwordChecks, tooShort } from '../../../src/auth/new-password'
import { useState } from 'react'
import { Check, Eye, EyeOff, LockKeyhole, Mail, Minus } from 'lucide-react'
import { Field } from '../shared/ui'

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
      <span>{issue === undefined ? hint : issue || success}</span>
    </small>
  )
}

export function useCredentialFields(register: boolean, initialEmail = '', label = 'Password') {
  const [email, setEmail] = useState<string>(initialEmail)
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
    setEmail(input.value)
    validateEmail(input)
    const secret = input.form!.elements.namedItem('password') as HTMLInputElement
    if (register && secret?.value) validatePassword(secret)
  }

  const emailField = (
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
            value={email}
            aria-describedby="email-help"
            aria-invalid={!!emailError}
            onChange={(event) => emailChanged(event.currentTarget)}
            onBlur={(event) => validateEmail(event.currentTarget)}
          />
        </span>
      </Field>
      <Feedback id="email-help" issue={emailError} hint="" success="Valid email format" />
    </div>
  )
  const passwordField = (
    <div>
      <div className="password-control">
        <Field label={label}>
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
  )
  return { email, emailField, passwordField, validateEmail, validatePassword }
}
