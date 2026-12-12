import {useState} from 'react'
import {Ticket} from 'lucide-react'

export function imageLink(value: string) {
  if (!URL.canParse(value)) return false
  const url=new URL(value)
  return url.protocol==='https:' && !url.username && !url.password
}

export function EventArt({url,label='',preview=false,lazy=false}:{url?:string;label?:string;preview?:boolean;lazy?:boolean}){
  const [failed,setFailed]=useState(false)
  return <div className={preview?'event-art event-art-preview':'event-art'}>
    {url&&!failed
      ? <img src={url} alt={preview?'Event image preview':''} width="1280" height="720" decoding="async"
          loading={lazy?'lazy':'eager'} referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
      : <div className="event-art-placeholder" aria-hidden={!preview}><Ticket strokeWidth={1} size={36} aria-hidden/>{preview?'Image preview unavailable':label}</div>}
  </div>
}
