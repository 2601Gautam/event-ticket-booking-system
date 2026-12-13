import {useEffect,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useApi} from '../app/session'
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

export function UploadedEventArt({id,preview=false,label=''}:{id:string;preview?:boolean;label?:string}){
  const call=useApi()
  const query=useQuery({
    queryKey:['event-image',id],
    queryFn:({signal})=>call<Blob>('/events/'+encodeURIComponent(id)+'/image',{signal,responseType:'blob'}),
    gcTime:0,
  })
  const [src,setSrc]=useState<string>()
  useEffect(()=>{
    if(!query.data){setSrc(undefined);return}
    const url=URL.createObjectURL(query.data)
    setSrc(url)
    return ()=>URL.revokeObjectURL(url)
  },[query.data])
  if(preview&&query.isPending) return <p className="muted" role="status">Loading event image…</p>
  return <EventArt key={src??id} url={src} preview={preview} label={label}/>
}
