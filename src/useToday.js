import { useState, useEffect } from 'react'
import { todayKey } from './helpers'

// Today's date key, kept fresh. Installed on a phone the app can stay open in the
// background for days, so "today" must be re-read when it comes back to the
// front and at midnight — not just once at launch.
export function useToday() {
  const [today, setToday] = useState(todayKey)
  useEffect(() => {
    const check = () => setToday(todayKey()) // no re-render when unchanged
    const events = ['focus', 'pageshow']
    document.addEventListener('visibilitychange', check)
    events.forEach(e => window.addEventListener(e, check))
    const timer = setInterval(check, 30000)
    return () => {
      document.removeEventListener('visibilitychange', check)
      events.forEach(e => window.removeEventListener(e, check))
      clearInterval(timer)
    }
  }, [])
  return today
}
