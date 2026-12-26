'use client'
import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthContext'

const initial = { items: [], loading: true, error: null, fromCache: false }

// The subscription function is stable. Never show the previous doctor's or
// previous day's rows while the new listener is starting up.
export function useLiveList(subscribe, filter) {
  const { doctor } = useAuth()
  const doctorId = doctor?.id
  const [state, setState] = useState(initial)

  useEffect(() => {
    if (!doctorId) return
    let active = true
    const key = { doctorId, filter, subscribe }
    const stop = subscribe(filter, (items, { fromCache = false } = {}) => {
      if (active) setState({ ...key, items, fromCache, loading: fromCache && !items.length, error: null })
    }, error => {
      if (active) setState({ ...key, items: [], fromCache: false, loading: false, error })
    })
    return () => { active = false; stop() }
  }, [doctorId, filter, subscribe])

  return doctorId && state.doctorId === doctorId && state.filter === filter && state.subscribe === subscribe
    ? state : initial
}
