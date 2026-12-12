import { useState, type FormEvent } from 'react'
import { Link,Navigate,useLocation,useNavigate } from 'react-router-dom'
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
  return <section className="account" key={register?'register':'login'}>
    <h1>{register?'Create an account':'Sign in'}</h1>
    <p className="intro">{register?'Create your account to book events.':'Explore upcoming events and manage your bookings.'}</p>
    {expired&&!register&&<p role="status" className="notice">Your session expired. Sign in to continue.</p>}
    {location.state?.registered&&<p role="status" className="notice success">Account created. Sign in to continue.</p>}
    <form className="form" onSubmit={submit}>
      <Field label="Email"><input name="email" type="email" required autoComplete="email" defaultValue={location.state?.email}/></Field>
      <Field label="Password"><input name="password" type={show?'text':'password'} required minLength={register?12:undefined} aria-describedby={register?'password-help':undefined} autoComplete={register?'new-password':'current-password'}/></Field>
      {register&&<small id="password-help">Use at least 12 characters.</small>}
      <button type="button" className="quiet reveal" onClick={()=>setShow(!show)}>{show?'Hide':'Show'} password</button>
      {error!=null&&<ErrorNotice error={error}/>}
      <button className="button primary" disabled={pending}>{pending?'Please wait…':register?'Create account':'Sign in'}</button>
    </form>
    <p><Link to={register?'/login':'/register'} state={{from:target}}>{register?'Already registered? Sign in':'New to House List? Create an account'}</Link></p>
  </section>
}
