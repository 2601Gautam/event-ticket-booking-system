import { useState, type FormEvent } from 'react'
import { Link,useSearchParams } from 'react-router-dom'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ArrowUpRight, SlidersHorizontal } from 'lucide-react'
import { useApi } from '../app/session'
import type { EventRecord,Page } from '../shared/api'
import { date,money,searchQuery,type Filters } from '../shared/format'
import { EventArt,UploadedEventArt } from '../shared/event-art'
import { Empty,ErrorNotice,Field,Loading } from '../shared/ui'

const keys=['name','venue','category','from','to','minPrice','maxPrice'] as const

function EventDate({value}:{value:string}) {
  const day=new Date(value)
  return <time className="date-block" dateTime={value}>
    <span>{day.toLocaleDateString(undefined,{month:'short'})}</span>
    <strong>{day.toLocaleDateString(undefined,{day:'2-digit'})}</strong>
    <span>{day.toLocaleDateString(undefined,{weekday:'long'})}</span>
  </time>
}

function BookingLink({event}:{event:EventRecord}){
  return event.seats===0 || Date.parse(event.startsAt)<=Date.now()
    ? <button className="button" disabled>Book tickets</button>
    : <Link className="button" to={'/events/'+event.id}>Book tickets <ArrowUpRight size={16} aria-hidden/></Link>
}

export default function Events(){
  const [params,setParams]=useSearchParams()
  const [filterError,setFilterError]=useState<unknown>(null)
  const [expanded,setExpanded]=useState(keys.slice(2).some(key=>params.has(key)))
  const request=useApi()
  const raw=Object.fromEntries(keys.map(key=>[key,params.get(key)??''])) as Filters
  let filter=''
  let parseError:unknown
  try {filter=searchQuery(raw)} catch(error){parseError=error}
  const list=useInfiniteQuery({queryKey:['events',filter],initialPageParam:0,enabled:!parseError,
    queryFn:({pageParam,signal})=>request<Page<EventRecord>>('/events'+(filter?'/search':'')+'?limit=12&offset='+pageParam+(filter?'&'+filter:''),{signal}),
    getNextPageParam:p=>p.page.nextOffset??undefined})
  const entries=[...new Map(list.data?.pages.flatMap(p=>p.data).map(event=>[event.id,event]) ?? []).values()]
  const lead=!filter&&entries.length?entries[0]:undefined
  function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const form=new FormData(e.currentTarget)
    const next=Object.fromEntries(keys.map(key=>[key,String(form.get(key)??'').trim()]).filter(([,v])=>v))
    try {searchQuery(next);setFilterError(null);setParams(next)} catch(error){ setFilterError(error) }
  }
  return <>
    <h1>Upcoming events</h1>
    <form className="filters" onSubmit={submit} key={params.toString()} aria-label="Search events">
      <div className="search-row">
        <Field label="Event name"><input name="name" defaultValue={raw.name} placeholder="Search events"/></Field>
        <Field label="Venue"><input name="venue" defaultValue={raw.venue} placeholder="Any venue"/></Field>
        <button type="button" className="button" aria-expanded={expanded} aria-controls="extra-filters" onClick={()=>setExpanded(!expanded)}><SlidersHorizontal size={17} aria-hidden/> Filters</button>
        <button className="button primary">Search</button>
      </div>
      <div id="extra-filters" className="filter-extra" hidden={!expanded}>
        <Field label="Category"><input name="category" defaultValue={raw.category}/></Field>
        <Field label="From date"><input type="date" name="from" defaultValue={raw.from}/></Field>
        <Field label="To date"><input type="date" name="to" defaultValue={raw.to}/></Field>
        <Field label="Minimum price"><input inputMode="decimal" name="minPrice" defaultValue={raw.minPrice}/></Field>
        <Field label="Maximum price"><input inputMode="decimal" name="maxPrice" defaultValue={raw.maxPrice}/></Field>
      </div>
      {params.size>0&&<button className="quiet" type="button" onClick={()=>{setFilterError(null);setParams({})}}>Clear filters</button>}
      {(filterError!=null||parseError!=null)&&<ErrorNotice error={filterError??parseError}/>}
    </form>
    {!parseError&&list.isPending&&<Loading/>}
    {list.isError&&<><ErrorNotice error={list.error}/><button className="button" onClick={()=>void list.refetch()}>Try again</button></>}
    {lead&&<section className={lead.hasImageFile||lead.imageUrl?'lead':'lead lead-type'} aria-label="Next event">
      {lead.hasImageFile?<UploadedEventArt id={lead.id} label={lead.category}/>:lead.imageUrl?<EventArt key={lead.imageUrl} url={lead.imageUrl} label={lead.category}/>:<EventDate value={lead.startsAt}/>}
      <div><h2><Link to={'/events/'+lead.id}>{lead.name}</Link></h2><p className="lead-date">{date(lead.startsAt)}</p><p>{lead.venue} · {lead.category}</p>
      <p className="lead-price">{lead.seats?money(lead.price):'Sold out'}</p>
      <BookingLink event={lead}/></div>
    </section>}
    {list.isSuccess&&entries.length===0&&<Empty title={filter?'No matching events':'No upcoming events'}><p>{filter?'Try a different venue, date or price range.':'Scheduled events will appear here when they are added.'}</p></Empty>}
    {entries.length>(lead?1:0)&&<section aria-label="Event results">
      <h2>{filter?'Search results':'Event listings'}</h2>
      <ul className="ruled">{entries.filter(e=>e!==lead).map(event=><li className="event-row" key={event.id}>
        <time dateTime={event.startsAt}>{date(event.startsAt)}</time><div className="event-row-info">{event.hasImageFile?<UploadedEventArt id={event.id}/>:event.imageUrl&&<EventArt key={event.imageUrl} url={event.imageUrl} lazy/>}<div><Link className="row-title" to={'/events/'+event.id}>{event.name}</Link><div className="muted">{event.venue} · {event.category}</div></div></div>
        <div>{event.seats?money(event.price):'Sold out'} <BookingLink event={event}/></div>
      </li>)}</ul>
      {list.hasNextPage&&<button className="button" disabled={list.isFetchingNextPage} onClick={()=>void list.fetchNextPage()}>{list.isFetchingNextPage?'Loading…':'Load more'}</button>}
    </section>}
  </>
}
