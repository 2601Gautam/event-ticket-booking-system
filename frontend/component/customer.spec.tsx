import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest'
import {cleanup,render,screen,fireEvent,waitFor,within} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter} from 'react-router-dom'
import {useApi,useSession} from '../src/app/session'
import {ApiError} from '../src/shared/api'
import Auth from '../src/features/auth'
import Events from '../src/features/events'
import Bookings from '../src/features/bookings'

vi.mock('../src/app/session',()=>({useApi:vi.fn(),useSession:vi.fn()}))
const call=vi.fn()
function show(view:React.ReactNode){
  return render(<MemoryRouter><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>{view}</QueryClientProvider></MemoryRouter>)
}
beforeEach(()=>{
  vi.resetAllMocks()
  vi.mocked(useApi).mockReturnValue(call)
  vi.mocked(useSession).mockReturnValue({user:null,expired:false,restore:{status:'ready'},retryRestore:vi.fn(),signIn:vi.fn(),logout:vi.fn(),expire:vi.fn()})
  HTMLDialogElement.prototype.showModal=function(){this.open=true}
  HTMLDialogElement.prototype.close=function(){this.open=false}
})
afterEach(()=>{cleanup();localStorage.clear();document.documentElement.dataset.theme='dark'})
describe('account form',()=>{
  it.each([false,true])('provides a clear link to switch forms and a theme switch (%s)',register=>{
    show(<Auth register={register}/>)
    const link=screen.getByRole('link',{name:register?'Sign in':'Create an account'})
    expect(link.getAttribute('href')).toBe(register?'/login':'/register')
    expect(screen.getByRole('heading',{level:1}).textContent).toContain(register?'Create an account':'Sign in')
    fireEvent.click(screen.getByRole('button',{name:'Switch to light mode'}))
    expect(document.documentElement.dataset.theme).toBe('light')
  })
  it('rejects invalid email and short passwords, and allows password inspection',()=>{
    show(<Auth register/>)
    const email=screen.getByLabelText('Email') as HTMLInputElement
    fireEvent.change(email,{target:{value:'invalid'}})
    expect(email.validity.typeMismatch).toBe(true)
    const password=screen.getByLabelText('Password') as HTMLInputElement
    expect(password.minLength).toBe(8)
    fireEvent.click(screen.getByRole('button',{name:'Show password'}))
    expect(password.type).toBe('text')
    expect(screen.getByRole('button',{name:'Hide password'}).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button',{name:'Hide password'}))
    expect(password.type).toBe('password')
  })
  for (const register of [false,true]) {
    it('checks both fields live and blocks invalid '+(register?'registration':'login'),()=>{
      show(<Auth register={register}/>)
      const email=screen.getByLabelText('Email') as HTMLInputElement
      const password=screen.getByLabelText('Password') as HTMLInputElement
      const submit=screen.getByRole('button',{name:register?'Create account':'Sign in'})
      fireEvent.click(submit)
      expect(document.activeElement).toBe(email)
      expect(screen.getByText('Enter your email address.')).toBeTruthy()
      fireEvent.change(email,{target:{value:'reader@example'}})
      expect(screen.getByText(/name@example.com/)).toBeTruthy()
      expect(email.getAttribute('aria-invalid')).toBe('true')
      fireEvent.change(email,{target:{value:'a'.repeat(246)+'@test.com'}})
      expect(screen.getByText(/254 characters/)).toBeTruthy()
      fireEvent.change(email,{target:{value:'a'.repeat(245)+'@test.com'}})
      expect(screen.getByText('Valid email format')).toBeTruthy()
      fireEvent.change(password,{target:{value:'hello'}})
      if(register) {
        expect(screen.queryByText(/more characters|Outer spaces/)).toBeNull()
        expect(password.checkValidity()).toBe(false)
      } else expect(screen.getByText(/3 more characters/)).toBeTruthy()
      fireEvent.click(submit)
      expect(document.activeElement).toBe(password)
      expect(useSession().signIn).not.toHaveBeenCalled()
      fireEvent.change(password,{target:{value:'\u00e9'.repeat(129)}})
      expect(screen.getByText(/over the 256-byte limit/)).toBeTruthy()
      expect(password.checkValidity()).toBe(false)
      fireEvent.change(password,{target:{value:'\u00e9'.repeat(122)+'mossTide123!'}})
      expect(password.checkValidity()).toBe(true)
      fireEvent.change(password,{target:{value:'12 characters\0'}})
      expect(screen.getByText(/null character/)).toBeTruthy()
      fireEvent.change(password,{target:{value:register?'River!67':'twelve chars'}})
      expect(password.getAttribute('aria-invalid')).toBe('false')
      expect(screen.getByText('Password meets the requirements')).toBeTruthy()
      expect(password.form?.checkValidity()).toBe(true)
    })
  }
  it('checks each signup rule independently while typing and deleting',()=>{
    show(<Auth register/>)
    const password=screen.getByLabelText('Password') as HTMLInputElement
    const list=screen.getByRole('list',{name:'Password requirements'})
    const states=()=>within(list).getAllByRole('listitem').map(item=>item.textContent?.startsWith('Met:'))
    expect(states()).toEqual([false,false,false])
    fireEvent.change(password,{target:{value:'riverbed'}})
    expect(states()).toEqual([true,false,false])
    fireEvent.change(password,{target:{value:'Riverbed'}})
    expect(states()).toEqual([true,true,false])
    fireEvent.change(password,{target:{value:'Riverbed!'}})
    expect(states()).toEqual([true,true,true])
    fireEvent.change(password,{target:{value:'River!'}})
    expect(states()).toEqual([false,true,true])
  })
  it('flags predictable passwords live and rechecks when the address changes',()=>{
    show(<Auth register/>)
    const password=screen.getByLabelText('Password') as HTMLInputElement
    fireEvent.change(password,{target:{value:'Password123456!'}})
    expect(screen.getByText(/too predictable/)).toBeTruthy()
    expect(password.checkValidity()).toBe(false)
    fireEvent.change(password,{target:{value:'Wildwood@example.test'}})
    expect(password.checkValidity()).toBe(true)
    fireEvent.change(screen.getByLabelText('Email'),{target:{value:'WildWood@example.test'}})
    expect(screen.getByText(/based on your email/)).toBeTruthy()
    expect(password.checkValidity()).toBe(false)
  })
  it('keeps the form usable after a rejected login',async()=>{
    const session=useSession()
    vi.mocked(session.signIn).mockRejectedValue(new Error('Invalid credentials'))
    show(<Auth/>)
    fireEvent.change(screen.getByLabelText('Email'),{target:{value:'a@example.test'}})
    fireEvent.change(screen.getByLabelText('Password'),{target:{value:'fictional password'}})
    fireEvent.click(screen.getByRole('button',{name:'Sign in'}))
    expect((await screen.findByRole('alert')).textContent).toContain('Invalid credentials')
    expect((screen.getByRole('button',{name:'Sign in'}) as HTMLButtonElement).disabled).toBe(false)
  })
})
describe('discovery',()=>{
  it('announces loading, offers retry after a network failure, then shows the empty collection',async()=>{
    let reject!:(reason:Error)=>void
    call.mockImplementationOnce(()=>new Promise((_,r)=>{reject=r})).mockResolvedValue({data:[],page:{nextOffset:null}})
    show(<Events/>)
    expect(screen.getByRole('status').textContent).toMatch(/Loading/)
    reject(new Error('Connection interrupted'))
    expect((await screen.findByRole('alert')).textContent).toContain('Connection interrupted')
    fireEvent.click(screen.getByRole('button',{name:'Try again'}))
    await screen.findByRole('heading',{name:'No upcoming events'})
    expect(call).toHaveBeenCalledTimes(2)
  })
  it('offers a single reset in empty search results',async()=>{
    call.mockResolvedValue({data:[],page:{nextOffset:null}})
    show(<Events/>)
    await screen.findByText('No upcoming events')
    fireEvent.change(screen.getByLabelText('Event name'),{target:{value:'absent'}})
    fireEvent.click(screen.getByRole('button',{name:'Search'}))
    await screen.findByText('No matching events')
    expect(screen.getAllByRole('button',{name:'Clear filters'})).toHaveLength(1)
  })
  it('rejects a reversed price range before sending a search request',async()=>{
    call.mockResolvedValue({data:[],page:{nextOffset:null}})
    show(<Events/>)
    await screen.findByText('No upcoming events')
    fireEvent.click(screen.getByRole('button',{name:'Filters'}))
    fireEvent.change(screen.getByLabelText('Minimum price'),{target:{value:'25'}})
    fireEvent.change(screen.getByLabelText('Maximum price'),{target:{value:'12'}})
    fireEvent.click(screen.getByRole('button',{name:'Search'}))
    expect(screen.getByRole('alert').textContent).toContain('Maximum price')
    expect(call).toHaveBeenCalledTimes(1)
  })
})
it('dismisses a stale confirmation and reports a cancellation already completed in another session',async()=>{
  const booking={id:'booking',eventId:'event',bookedAt:'2026-01-01T00:00:00Z',tickets:1,totalPrice:1000,event:{name:'Jazz',archived:false,startsAt:'2040-01-01T00:00:00Z'}}
  const page=(status:string)=>({data:[{...booking,status}],page:{nextOffset:null}})
  call.mockResolvedValueOnce(page('confirmed')).mockRejectedValueOnce(new ApiError(409,'BOOKING_CANCELLED','Booking already cancelled')).mockResolvedValue(page('cancelled'))
  show(<Bookings/>)
  fireEvent.click(await screen.findByRole('button',{name:'Cancel booking'}))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button',{name:'Cancel booking'}))
  await screen.findByText('cancelled',{exact:true})
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('status').textContent).toContain('already cancelled')
  expect(screen.queryByRole('button',{name:'Cancel booking'})).toBeNull()
})
it.each(['events','bookings'])('uses the correct poster sizes in %s',async page=>{
  const events=['Acoustic night','Dance','Talk'].map((name,i)=>({
    id:String(i),name,category:'Live',venue:'Studio',startsAt:'2040-01-01T12:00:00Z',
    seats:10,price:500,imageUrl:i===1?'https://example.test/art.jpg':undefined,
  }))
  const bookings=events.map(event=>({event,eventId:event.id,id:event.id,tickets:1,totalPrice:500,status:'cancelled',bookedAt:event.startsAt}))
  call.mockResolvedValue({data:page==='events'?events:bookings,page:{nextOffset:null}})
  const {container}=show(page==='events'?<Events/>:<Bookings/>)
  await screen.findByRole(page==='events'?'link':'heading',{name:'Acoustic night'})
  const posters=container.querySelectorAll('.event-poster')
  expect(posters.length).toBe(3)
  expect(posters[0].classList.contains('featured-poster')).toBe(page==='events')
  expect(container.querySelectorAll('.featured-poster').length).toBe(page==='events'?1:0)
  expect(posters[1].classList.contains('featured-poster')).toBe(false)
  const image=posters[1].querySelector('img')!
  expect(image.src).toBe(events[1].imageUrl)
  fireEvent.error(image)
  expect(posters[1].textContent).toContain('Dance')
})
