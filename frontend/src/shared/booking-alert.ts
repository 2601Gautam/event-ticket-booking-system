import { useState } from 'react'
import type { Booking } from './api'

export function useBookingAlert() {
  const [permission, setPermission] = useState<Promise<boolean> | null>(null)
  const [unavailable, setUnavailable] = useState(false)
  const supported = window.isSecureContext && typeof Notification !== 'undefined'

  function optIn(enabled: boolean) {
    if (!enabled) {
      setPermission(null)
      setUnavailable(false)
      return
    }
    // Request access directly from the checkbox gesture, never on page load.
    const choice = requestAccess()
    setPermission(choice)
    void choice.then(allowed => setUnavailable(!allowed))
  }

  async function notify(booking: Booking) {
    if (!permission || booking.status !== 'confirmed' || !await permission) return
    try {
      new Notification('House List · Booking confirmed', {
        body: 'Your tickets are in My bookings.',
        icon: '/favicon.svg',
        tag: 'house-list-' + booking.id,
      })
    } catch {
      setUnavailable(true)
    }
  }

  return { supported, enabled: !!permission, unavailable: !!permission && unavailable, optIn, notify }
}

async function requestAccess() {
  try {
    return Notification.permission === 'granted' ||
      (Notification.permission === 'default' && await Notification.requestPermission() === 'granted')
  } catch {
    return false
  }
}
