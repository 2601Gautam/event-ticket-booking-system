import {afterEach,expect,it,vi} from 'vitest'
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {SessionProvider,useSession,useApi} from '../src/app/session'

afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.useRealTimers()})
function Harness(){
  const {user,expired,restore,signIn,logout}=useSession()
  const api=useApi()
  return <><p role="status">{user?.actor.role??(restore.status==='checking'?'checking':expired?'expired':'guest')}</p>
    <button onClick={()=>void signIn('buyer@example.test','synthetic')}>Login</button>
    <button onClick={()=>void logout()}>Logout</button>
    <button onClick={()=>void api('/events').catch(()=>{})}>Read</button></>
}
function mount(){
  const client=new QueryClient()
  render(<QueryClientProvider client={client}><SessionProvider><Harness/></SessionProvider></QueryClientProvider>)
  return client
}
function server(){
  const fetch=vi.fn()
  const ok=(data:unknown)=>new Response(JSON.stringify({data}))
  fetch.mockResolvedValueOnce(new Response(JSON.stringify({error:{code:'UNAUTHENTICATED'}}),{status:401}))
    .mockResolvedValueOnce(ok({accessToken:'test-token',expiresIn:60}))
    .mockResolvedValueOnce(ok({id:'u1',email:'buyer@example.test',role:'USER'}))
    .mockResolvedValueOnce(new Response(null,{status:204}))
  vi.stubGlobal('fetch',fetch)
  return fetch
}
it('resolves role from the identity endpoint, uses bearer auth, and clears private state on logout',async()=>{
  const fetch=server()
  const client=mount()
  await screen.findByText('guest')
  fireEvent.click(screen.getByText('Login'))
  await screen.findByText('USER')
  expect(fetch.mock.calls[1][1]).toMatchObject({credentials:'include'})
  expect(fetch.mock.calls[2][0]).toBe('/api/auth/me')
  expect(fetch.mock.calls[2][1]).toMatchObject({credentials:'omit',headers:{Authorization:'Bearer test-token'}})
  client.setQueryData(['bookings'],['private-fixture'])
  fireEvent.click(screen.getByText('Logout'))
  await waitFor(()=>expect(screen.getByRole('status').textContent).toBe('guest'))
  expect(fetch.mock.calls[3][0]).toBe('/api/auth/logout')
  expect(client.getQueryData(['bookings'])).toBeUndefined()
  expect(localStorage.length+sessionStorage.length).toBe(0)
})
it('expires at the advertised lifetime without a second API request',async()=>{
  vi.useFakeTimers()
  const fetch=server()
  const client=mount()
  await act(async()=>{})
  await act(async()=>{fireEvent.click(screen.getByText('Login'))})
  client.setQueryData(['events'],[1])
  act(()=>vi.advanceTimersByTime(59999))
  expect(screen.getByRole('status').textContent).toBe('USER')
  act(()=>vi.advanceTimersByTime(1))
  expect(screen.getByRole('status').textContent).toBe('expired')
  expect(client.getQueryData(['events'])).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(3)
})
