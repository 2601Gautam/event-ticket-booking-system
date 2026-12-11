import { StrictMode, Suspense, lazy, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LogOut, Ticket } from 'lucide-react'
import { SessionProvider, useSession } from './session'
import { Empty, Loading } from '../shared/ui'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/instrument-serif/latin-400.css'
import '../shared/styles.css'

const Auth=lazy(()=>import('../features/auth'))
const Events=lazy(()=>import('../features/events'))
const Detail=lazy(()=>import('../features/detail'))
const Bookings=lazy(()=>import('../features/bookings'))
const Admin=lazy(()=>import('../features/admin'))
const cache=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:15000},mutations:{retry:false}}})

function Layout() {
  const {user,logout}=useSession()
  const location=useLocation()
  useEffect(()=>{
    window.scrollTo(0,0)
    document.getElementById('main')?.focus()
  },[location.pathname])
  return <>
    <a href="#main" className="skip">Skip to content</a>
    <header className="mast"><div className="shell mast-content">
      <Link to="/events" className="wordmark"><Ticket aria-hidden size={23}/> House List</Link>
      {user&&<nav aria-label="Main navigation">
        <NavLink to="/events">Explore</NavLink><NavLink to="/bookings">My bookings</NavLink>
        {user.actor.role==='ADMIN'&&<NavLink to="/admin/events">Manage events</NavLink>}
        <button className="quiet" onClick={logout}><LogOut aria-hidden size={16}/> Log out</button>
      </nav>}
    </div></header>
    <main id="main" tabIndex={-1} className="shell main"><Suspense fallback={<Loading/>}><Outlet/></Suspense></main>
  </>
}

function Protect({admin=false}:{admin?:boolean}) {
  const {user}=useSession()
  const location=useLocation()
  if (!user) return <Navigate to="/login" replace state={{from:location.pathname+location.search}}/>
  if(admin&&user.actor.role!=='ADMIN') return <><h1>Access restricted</h1><Empty title="Administrator access required"><Link to="/events">Explore events</Link></Empty></>
  return <Outlet/>
}

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={cache}><BrowserRouter>
  <SessionProvider><Routes><Route element={<Layout/>}>
    <Route index element={<Navigate replace to="/events"/>}/>
    <Route path="/login" element={<Auth key="login"/>}/><Route path="/register" element={<Auth key="register" register/>}/>
    <Route element={<Protect/>}>
      <Route path="/events" element={<Events/>}/><Route path="/events/:id" element={<Detail/>}/>
      <Route path="/bookings" element={<Bookings/>}/>
      <Route element={<Protect admin/>}><Route path="/admin/events/*" element={<Admin/>}/></Route>
    </Route>
    <Route path="*" element={<><h1>Page not found</h1><Link to="/events">Explore events</Link></>}/>
  </Route></Routes></SessionProvider>
</BrowserRouter></QueryClientProvider></StrictMode>)
