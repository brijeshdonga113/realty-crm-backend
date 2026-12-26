'use client'
import { useState, useEffect } from 'react'
import { localDateStr } from '@/lib/preferences'

// A dashboard can stay open overnight without receiving any data changes.
export function useLocalDay() {
  const [today, setToday] = useState(() => localDateStr())

  useEffect(() => {
    let timer
    function refresh() {
      clearTimeout(timer)
      setToday(localDateStr())
      const midnight = new Date()
      midnight.setHours(24, 0, 0, 0)
      timer = setTimeout(refresh, Math.max(1, midnight.getTime() - Date.now()))
    }
    refresh()
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  return today
}
