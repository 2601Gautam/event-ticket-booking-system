import { minimumPasswordLength, newPasswordIssue, passwordChecks } from '../../../src/auth/new-password'
import { useState, type FormEvent } from 'react'
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff, Circle, CircleCheck, CircleAlert } from 'lucide-react'
import { api } from '../shared/api'
import { safeReturn } from '../shared/format'
import { ErrorNotice, Field } from '../shared/ui'
import { useSession } from '../app/session'

// Match the API's string length and UTF-8 byte limits without retaining passwords in state.
function emailIssue(input:HTMLInputElement) {
  const email=input.value.trim().toLowerCase()
  if(!email) return 'Enter your email address.'
  if(email.length>254) return 'Use 254 characters or fewer.'
  if(input.validity.typeMismatch || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/u.test(email))
    return 'Use an email like name@example.com.'
  return ''
}

function passwordIssue(value:string,register:boolean,email:string) {
  if(!value) return 'Enter your password.'
  if(register) return newPasswordIssue(value,email)
  if(value.includes('\0')) return 'Remove the null character from your password.'
  const remaining=minimumPasswordLength-value.length
  if(remaining>0) return `Add ${remaining} more character${remaining===1?'':'s'} to reach ${minimumPasswordLength}.`
  if(new TextEncoder().encode(value).length>256)
    return 'Password is over the 256-byte limit. Shorten it or use fewer multibyte characters.'
  return ''
}

function PasswordChecklist({checks}:{checks:ReturnType<typeof passwordChecks>}) {
  const rules = [
    {label:`At least ${minimumPasswordLength} characters`, met:checks.remaining===0},
    {label:'One uppercase letter', met:checks.uppercase},
    {label:'One special character (!, @, #)', met:checks.special},
  ]
  return <ul id="password-rules" className="password-rules" aria-label="Password requirements">
    {rules.map(({label,met})=>{
      const Icon=met?CircleCheck:Circle
      return <li key={label} className={met?'met':undefined}>
        <Icon size={16} aria-hidden/>
        <span className="sr-only">{met?'Met: ':'Needed: '}</span>{label}
      </li>
    })}
  </ul>
}

function Feedback({id,issue,hint,success}:{id:string;issue?:string;hint:string;success:string}) {
  const state=issue===undefined?'hint':issue?'issue':'valid'
  return <small id={id} className={'credential-feedback '+state} aria-live="polite" aria-atomic="true">
    {state==='valid'&&<CircleCheck size={15} aria-hidden/>}
    {state==='issue'&&<CircleAlert size={15} aria-hidden/>}
    <span>{issue===undefined?hint:issue||success}</span>
  </small>
}

export default function Auth({register=false}:{register?:boolean}) {
  const {user,expired,signIn}=useSession()
  const location=useLocation()
  const navigate=useNavigate()
  const target=safeReturn(location.state?.from)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState<unknown>(null)
  const [show,setShow]=useState(false)
  const [emailError,setEmailError]=useState<string>()
  const [checks,setChecks]=useState(()=>passwordChecks(''))
  const [passwordError,setPasswordError]=useState<string>()

  function validatePassword(input:HTMLInputElement) {
    const address=input.form!.elements.namedItem('email') as HTMLInputElement
    if(register) setChecks(passwordChecks(input.value))
    const issue=passwordIssue(input.value,register,address.value)
    input.setCustomValidity(issue)
    setPasswordError(issue)
    return !issue
  }

  function validateEmail(input:HTMLInputElement) {
    const issue=emailIssue(input)
    input.setCustomValidity(issue)
    setEmailError(issue)
    return !issue
  }

  function emailChanged(input:HTMLInputElement) {
    validateEmail(input)
    const secret=input.form!.elements.namedItem('password') as HTMLInputElement
    if(register && secret.value) validatePassword(secret)
  }

  if(user) return <Navigate to={target} replace/>
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(pending) return
    const fields=event.currentTarget.elements
    const address=fields.namedItem('email') as HTMLInputElement
    const secret=fields.namedItem('password') as HTMLInputElement
    const validEmail=validateEmail(address)
    const validPassword=validatePassword(secret)
    if(!validEmail || !validPassword) {
      const firstInvalid=validEmail?secret:address
      firstInvalid.focus()
      return
    }
    const email=address.value.trim().toLowerCase(), password=secret.value
    setPending(true)
    setError(null)
    try {
      if(register) {
        await api('/auth/register',{method:'POST',body:{email,password}})
        navigate('/login',{replace:true,state:{from:target,email,registered:true}})
      } else await signIn(email,password)
    } catch(failure) {setError(failure)}
    finally {setPending(false)}
  }
  return <div className="account-layout">
    <div className="house-photo">
      <img src="/images/venue-640.webp" srcSet="/images/venue-640.webp 640w, /images/venue-1280.webp 1280w"
        sizes="(max-width: 700px) 100vw, 48vw" alt="" width="1280" height="720"/>
    </div>
    <section className="account">
      <h1>{register?'Create an account':'Sign in'}</h1>
      <p className="intro">{register?'Create your account to book events.':'Explore upcoming events and manage your bookings.'}</p>
      {expired&&!register&&<p role="status" className="notice">Your session expired. Sign in to continue.</p>}
      {location.state?.registered&&<p role="status" className="notice success">Account created. Sign in to continue.</p>}
      <form className="form" noValidate onSubmit={submit} onChange={()=>setError(null)}>
        <div>
          <Field label="Email">
            <input name="email" type="email" required autoComplete="email" defaultValue={location.state?.email}
              aria-describedby="email-help" aria-invalid={!!emailError}
              onChange={event=>emailChanged(event.currentTarget)} onBlur={event=>validateEmail(event.currentTarget)}/>
          </Field>
          <Feedback id="email-help" issue={emailError} hint="Use an address like name@example.com." success="Valid email format"/>
        </div>
        <div>
          <div className="password-control">
            <Field label="Password">
              <input name="password" type={show?'text':'password'} required minLength={minimumPasswordLength}
                aria-describedby={register?'password-rules password-help':'password-help'} aria-invalid={!!passwordError}
                autoComplete={register?'new-password':'current-password'}
                onChange={event=>validatePassword(event.currentTarget)} onBlur={event=>validatePassword(event.currentTarget)}/>
            </Field>
            <button type="button" className="reveal" aria-label={show?'Hide password':'Show password'}
              aria-pressed={show} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button>
          </div>
          {register&&<PasswordChecklist checks={checks}/>}
          <Feedback id="password-help" issue={passwordError} hint={register?'Avoid common phrases and your email address.':`At least ${minimumPasswordLength} characters, up to 256 bytes.`}
            success="Password meets the requirements"/>
        </div>
        {error!=null&&<ErrorNotice error={error}/>}
        <button className="button primary" disabled={pending}>{pending?'Please wait…':register?'Create account':'Sign in'}<ArrowRight size={17} aria-hidden/></button>
      </form>
      <p><Link to={register?'/login':'/register'} state={{from:target}}>{register?'Already registered? Sign in':'New to House List? Create an account'}</Link></p>
    </section>
  </div>
}
