import {useEffect,useState} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useApi} from '../app/session'
import type {ReactNode} from 'react'

export function imageLink(value: string) {
  if (!URL.canParse(value)) return false
  const url=new URL(value)
  return url.protocol==='https:' && !url.username && !url.password
}

export function EventArt({url,fallback,preview=false,lazy=false}:{url?:string;fallback?:ReactNode;preview?:boolean;lazy?:boolean}){
  const [failed,setFailed]=useState(false)
  return <div className={preview?'event-art event-art-preview':'event-art'}>
    {url&&!failed
      ? <img src={url} alt={preview?'Event image preview':''} width="1280" height="720" decoding="async"
          loading={lazy?'lazy':'eager'} referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
      : fallback ?? <div className="event-art-placeholder">Image preview unavailable</div>}
  </div>
}

export function UploadedEventArt({id,preview=false,fallback}:{id:string;preview?:boolean;fallback?:ReactNode}){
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
  return <EventArt key={src??id} url={src} preview={preview} fallback={fallback}/>
}

type PosterEvent = {name:string; startsAt:string; imageUrl?:string; hasImageFile?:boolean}

export function EventPoster({id,event,featured=false}:{id:string;event?:PosterEvent;featured?:boolean}) {
  const day=event && new Date(event.startsAt)
  const tone=Array.from(id).reduce((n,c)=>n+c.charCodeAt(0),0)%4
  const fallback=<div className={'poster-print tone-'+tone} aria-hidden="true">
    <span>{day?.toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'})}</span>
    <strong>{event?.name ?? 'Live event'}</strong>
  </div>
  return <div className={featured?'event-poster featured-poster':'event-poster'}>
    {event?.hasImageFile
      ? <UploadedEventArt id={id} fallback={fallback}/>
      : <EventArt key={event?.imageUrl} url={event?.imageUrl} fallback={fallback} lazy={!featured}/>}
  </div>
}
