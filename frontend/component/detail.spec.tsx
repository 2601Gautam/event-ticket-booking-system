import {expect,it,vi,afterEach} from 'vitest'
import {cleanup,render,screen,fireEvent} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter,Route,Routes} from 'react-router-dom'
import {useApi} from '../src/app/session'
import Detail from '../src/features/detail'
vi.mock('../src/app/session',()=>({useApi:vi.fn()}))
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
it.each([
  ['2040-01-01T18:00:00Z',0,'Sold out'],
  ['2000-01-01T18:00:00Z',10,'Event has started'],
])('prevents purchases for %s with %i seats',async(startsAt,seats,reason)=>{
  const call=vi.fn().mockResolvedValue({data:{id:'a',code:'A',name:'Small Hall',venue:'Theatre',category:'Concert',startsAt,seats,price:2400}})
  vi.mocked(useApi).mockReturnValue(call)
  render(<MemoryRouter initialEntries={['/events/a']}><QueryClientProvider client={new QueryClient()}><Routes><Route path="/events/:id" element={<Detail/>}/></Routes></QueryClientProvider></MemoryRouter>)
  await screen.findByText(reason)
  expect((screen.getByRole('button',{name:'Book tickets'}) as HTMLButtonElement).disabled).toBe(true)
  expect(call).toHaveBeenCalledTimes(1)
})

it.each(['granted','denied','unavailable','failed','off'])('handles booking alerts when %s',async mode=>{
  const sent=vi.fn()
  const permission=vi.fn().mockResolvedValue(mode==='denied'?'denied':'granted')
  vi.stubGlobal('isSecureContext',true)
  vi.stubGlobal('Notification',class {
    static requestPermission=permission
    static permission='default'
    constructor(title:string,options:NotificationOptions){
      if(mode==='unavailable') throw Error('Unsupported')
      sent(title,options)
    }
  })
  const call=vi.fn(async(path:string)=>{
    if(!path.endsWith('/book')) return {data:{id:'a',name:'Concert',venue:'Hall',category:'Live',startsAt:'2040-01-01T18:00:00Z',seats:10,price:2400}}
    if(mode==='failed') throw Error('Booking failed')
    return {data:{id:'receipt',status:'confirmed',tickets:1,totalPrice:2400}}
  })
  vi.mocked(useApi).mockReturnValue(call)
  render(<MemoryRouter initialEntries={['/events/a']}><QueryClientProvider client={new QueryClient()}><Routes><Route path="/events/:id" element={<Detail/>}/></Routes></QueryClientProvider></MemoryRouter>)
  const toggle=await screen.findByRole('checkbox',{name:/Notify me/})
  expect(permission).not.toHaveBeenCalled()
  if(mode!=='off') fireEvent.click(toggle)
  fireEvent.click(screen.getByRole('button',{name:'Book tickets'}))
  if(mode==='failed') await screen.findByText('Booking status unknown')
  else await screen.findByText('Booking confirmed')
  expect(sent).toHaveBeenCalledTimes(mode==='granted'?1:0)
  expect(call.mock.calls.filter(([path])=>path.endsWith('/book'))).toHaveLength(1)
})
