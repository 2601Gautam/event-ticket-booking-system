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

it('confirms the booking without browser notification controls or a permission prompt',async()=>{
  const requestPermission=vi.fn()
  vi.stubGlobal('isSecureContext',true)
  vi.stubGlobal('Notification',{permission:'default',requestPermission})
  const call=vi.fn(async(path:string)=>{
    if(path.endsWith('/book')) return {data:{id:'receipt',status:'confirmed',tickets:1,totalPrice:2400}}
    return {data:{id:'a',name:'Concert',venue:'Hall',category:'Live',startsAt:'2040-01-01T18:00:00Z',seats:10,price:2400}}
  })
  vi.mocked(useApi).mockReturnValue(call)
  render(<MemoryRouter initialEntries={['/events/a']}><QueryClientProvider client={new QueryClient()}><Routes><Route path="/events/:id" element={<Detail/>}/></Routes></QueryClientProvider></MemoryRouter>)
  const submit=await screen.findByRole('button',{name:'Book tickets'})
  expect(screen.queryByRole('checkbox')).toBeNull()
  fireEvent.click(submit)
  await screen.findByText('Booking confirmed')
  expect(requestPermission).not.toHaveBeenCalled()
  expect(call.mock.calls.filter(([path])=>path.endsWith('/book'))).toHaveLength(1)
})
