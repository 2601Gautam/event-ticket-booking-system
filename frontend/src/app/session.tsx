import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Actor } from '../shared/api'

type User = {actor:Actor;token:string;expiresAt:number}
type Session = {user:User|null;expired:boolean;signIn:(email:string,password:string)=>Promise<void>;logout:()=>void;expire:()=>void}
const Context=createContext<Session|null>(null)

export function SessionProvider({children}:{children:ReactNode}) {
  const [user,setUser]=useState<User|null>(null)
  const [expired,setExpired]=useState(false)
  const cache=useQueryClient()
  const clear=useCallback((timeout:boolean)=>{
    setUser(null)
    setExpired(timeout)
    cache.clear()
  },[cache])
  const expire=useCallback(()=>clear(true),[clear])
  useEffect(()=>{
    if (!user) return
    const timer=window.setTimeout(expire,Math.max(0,user.expiresAt-Date.now()))
    return ()=>window.clearTimeout(timer)
  },[user,expire])
  async function signIn(email:string,password:string) {
    const {data}=await api<{data:{accessToken:string;expiresIn:number}}>('/auth/login',{method:'POST',body:{email,password}})
    const {data:actor}=await api<{data:Actor}>('/auth/me',{token:data.accessToken})
    cache.clear()
    setExpired(false)
    setUser({actor,token:data.accessToken,expiresAt:Date.now()+data.expiresIn*1000})
  }
  return <Context.Provider value={{user,expired,signIn,logout:()=>clear(false),expire}}>{children}</Context.Provider>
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
