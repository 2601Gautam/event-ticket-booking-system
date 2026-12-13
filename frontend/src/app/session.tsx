import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Actor } from '../shared/api'

type User = {actor:Actor;token:string;expiresAt:number}
type Restore = {status:'checking'|'ready'} | {status:'failed';error:unknown}
type Session = {
  user:User|null
  expired:boolean
  restore:Restore
  retryRestore:()=>void
  signIn:(email:string,password:string)=>Promise<void>
  logout:()=>Promise<void>
  expire:()=>void
}
type RestoredSession = {actor:Actor;accessToken:string;expiresIn:number}
const Context=createContext<Session|null>(null)

export function SessionProvider({children}:{children:ReactNode}) {
  const [user,setUser]=useState<User|null>(null)
  const [expired,setExpired]=useState(false)
  const [restore,setRestore]=useState<Restore>({status:'checking'})
  const [restoreAttempt,setRestoreAttempt]=useState(0)
  const cache=useQueryClient()
  const clear=useCallback((timeout:boolean)=>{
    setUser(null)
    setExpired(timeout)
    cache.clear()
  },[cache])
  const expire=useCallback(()=>clear(true),[clear])
  useEffect(()=>{
    const abort = new AbortController()
    void api<{data:RestoredSession}>('/auth/session',{
      method:'POST',body:{},credentials:'include',signal:abort.signal,
    }).then(({data})=>{
      if(abort.signal.aborted) return
      setUser({actor:data.actor,token:data.accessToken,expiresAt:Date.now()+data.expiresIn*1000})
      setRestore({status:'ready'})
    }).catch(error=>{
      if(abort.signal.aborted) return
      if(error instanceof ApiError&&error.status===401) setRestore({status:'ready'})
      else setRestore({status:'failed',error})
    })
    return ()=>abort.abort()
  },[restoreAttempt])

  function retryRestore() {
    setRestore({status:'checking'})
    setRestoreAttempt(attempt=>attempt+1)
  }
  useEffect(()=>{
    if (!user) return
    const timer=window.setTimeout(expire,Math.max(0,user.expiresAt-Date.now()))
    return ()=>window.clearTimeout(timer)
  },[user,expire])
  async function signIn(email:string,password:string) {
    const {data}=await api<{data:{accessToken:string;expiresIn:number}}>('/auth/login',{method:'POST',credentials:'include',body:{email,password,persistSession:true}})
    const {data:actor}=await api<{data:Actor}>('/auth/me',{token:data.accessToken})
    cache.clear()
    setExpired(false)
    setUser({actor,token:data.accessToken,expiresAt:Date.now()+data.expiresIn*1000})
  }
  async function logout() {
    await api<void>('/auth/logout',{method:'POST',body:{},credentials:'include'})
    clear(false)
  }
  return <Context.Provider value={{user,expired,restore,retryRestore,signIn,logout,expire}}>{children}</Context.Provider>
}

export function useSession() {
  const session=useContext(Context)
  if(!session) throw new Error('Session provider is missing')
  return session
}

export function useApi() {
  const {user,expire}=useSession()
  return async <T,>(path:string,options:Parameters<typeof api>[1]={})=>{
    try {return await api<T>(path,{...options,token:user?.token})}
    catch(error){
      if(error instanceof ApiError&&error.status===401) expire()
      throw error
    }
  }
}
