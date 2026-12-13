import { useState, type FormEvent } from 'react'
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { api } from '../shared/api'
import { safeReturn } from '../shared/format'
import { ErrorNotice, Field } from '../shared/ui'
import { useSession } from '../app/session'

export default function Auth({register=false}:{register?:boolean}) {
  const {user,expired,signIn}=useSession()
  const location=useLocation()
  const navigate=useNavigate()
  const target=safeReturn(location.state?.from)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState<unknown>(null)
  const [show,setShow]=useState(false)
  if(user) return <Navigate to={target} replace/>
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if(pending) return
    const fields=new FormData(event.currentTarget)
    const email=String(fields.get('email')), password=String(fields.get('password'))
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
      <form className="form" onSubmit={submit}>
        <Field label="Email"><input name="email" type="email" required autoComplete="email" defaultValue={location.state?.email}/></Field>
        <div className="password-control"><Field label="Password"><input name="password" type={show?'text':'password'} required minLength={register?12:undefined} aria-describedby={register?'password-help':undefined} autoComplete={register?'new-password':'current-password'}/></Field>
        <button type="button" className="reveal" aria-label={show?'Hide password':'Show password'} aria-pressed={show} onClick={()=>setShow(!show)}>{show?<EyeOff size={19}/>:<Eye size={19}/>}</button></div>
        {register&&<small id="password-help">Use at least 12 characters.</small>}

        {error!=null&&<ErrorNotice error={error}/>}
        <button className="button primary" disabled={pending}>{pending?'Please wait…':register?'Create account':'Sign in'}<ArrowRight size={17} aria-hidden/></button>
      </form>
      <p><Link to={register?'/login':'/register'} state={{from:target}}>{register?'Already registered? Sign in':'New to House List? Create an account'}</Link></p>
    </section>
  </div>
}
