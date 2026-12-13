import { StrictMode, Suspense, lazy, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LogOut } from 'lucide-react'
import { SessionProvider, useSession } from './session'
import { Empty, ErrorNotice, Loading, MissingPage } from '../shared/ui'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '../shared/styles.css'

import ThemeSwitch from './theme-switch'
import Auth from '../features/auth'
const Events = lazy(() => import('../features/events'))
const Detail = lazy(() => import('../features/detail'))
const Bookings = lazy(() => import('../features/bookings'))
const Admin = lazy(() => import('../features/admin'))
const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 }, mutations: { retry: false } } })

function Layout() {
  const { user, logout, restore, retryRestore } = useSession()
  const [loggingOut, setLoggingOut] = useState(false)
  const [logoutError, setLogoutError] = useState<unknown>(null)
  async function endSession() {
    setLoggingOut(true)
    setLogoutError(null)
    try {
      await logout()
    } catch (error) {
      setLogoutError(error)
    } finally {
      setLoggingOut(false)
    }
  }
  const location = useLocation()
  const accountPage = !user && /^\/(login|register|forgot-password)\/?$/i.test(location.pathname)
  useEffect(() => {
    window.scrollTo(0, 0)
    document.getElementById('main')?.focus()
  }, [location.pathname])
  return (
    <>
      <a href="#main" className="skip">
        Skip to content
      </a>
      {!accountPage && (
        <header className="mast">
          <div className="shell mast-content">
            <div className="mast-top">
              <Link to="/events" className="wordmark">
                <img src="/favicon.svg" className="brand-icon" width="34" height="34" alt="" />
                <span>House List</span>
              </Link>
              <div className="mast-utility">
                <ThemeSwitch />
                {user && (
                  <>
                    <span className="mast-sep" aria-hidden="true" />
                    <button className="mast-logout" disabled={loggingOut} onClick={() => void endSession()}>
                      <LogOut aria-hidden size={15} />
                      <span>{loggingOut ? 'Logging out…' : 'Log out'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
            {user && (
              <nav aria-label="Main navigation">
                <NavLink to="/events">Explore</NavLink>
                <NavLink to="/bookings">My bookings</NavLink>
                {user.actor.role === 'ADMIN' && <NavLink to="/admin/events">Manage events</NavLink>}
              </nav>
            )}
          </div>
        </header>
      )}
      <main id="main" tabIndex={-1} className={accountPage && restore.status === 'ready' ? 'account-main' : 'shell main'}>
        {logoutError != null && <ErrorNotice error={logoutError} />}
        {restore.status === 'checking' ? (
          <Loading />
        ) : restore.status === 'failed' ? (
          <section className="route-message">
            <ErrorNotice error={restore.error} />
            <button type="button" className="button primary" onClick={retryRestore}>
              Try again
            </button>
          </section>
        ) : (
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        )}
      </main>
    </>
  )
}

function Protect({ admin = false }: { admin?: boolean }) {
  const { user } = useSession()
  const location = useLocation()
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (admin && user.actor.role !== 'ADMIN')
    return (
      <section className="route-message">
        <h1>Access restricted</h1>
        <Empty title="Administrator access required">
          <p className="muted">This workspace is limited to event administrators.</p>
          <Link className="button primary" to="/events">
            Explore events
          </Link>
        </Empty>
      </section>
    )
  return <Outlet />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={cache}>
      <BrowserRouter>
        <SessionProvider>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<Navigate replace to="/events" />} />
              <Route path="/login" element={<Auth key="login" />} />
              <Route path="/forgot-password" element={<Auth key="recovery" recover />} />
              <Route path="/register" element={<Auth key="register" register />} />
              <Route element={<Protect />}>
                <Route path="/events" element={<Events />} />
                <Route path="/events/:id" element={<Detail />} />
                <Route path="/bookings" element={<Bookings />} />
                <Route element={<Protect admin />}>
                  <Route path="/admin/events/*" element={<Admin />} />
                </Route>
              </Route>
              <Route path="*" element={<MissingPage />} />
            </Route>
          </Routes>
        </SessionProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
)
