'use client'
import { useState, useEffect, useCallback } from 'react'
import { appointmentService } from '@/services/appointmentService'
import { dataStore } from '@/lib/dataStore'
import { useAuth } from '@/context/AuthContext'
import { useLiveList } from './useLiveList'

function subscribe(date, callback, onError) {
  if (date === '') { callback([]); return () => {} }
  const options = { onError, trackCache: true }
  if (date) return dataStore.subscribeWhere('appointments', 'date', '==', date, callback, options)
  return dataStore.subscribe('appointments', (items, meta) => {
    callback(items.sort((a, b) => {
      const da = new Date(`${a.date}T${a.time || '00:00'}`)
      const db = new Date(`${b.date}T${b.time || '00:00'}`)
      return db - da
    }), meta)
  }, options)
}

export function useAppointments(date) {
  const { doctor } = useAuth()
  const { items: appointments, loading, error, fromCache } = useLiveList(subscribe, date)

  const add = useCallback(async (data) => {
    return appointmentService.create({ ...data, doctorId: doctor?.id })
  }, [doctor])

  const update = useCallback(async (id, patch) => {
    return appointmentService.update(id, patch)
  }, [])

  const remove = useCallback(async (id) => {
    return appointmentService.remove(id)
  }, [])

  return { appointments, loading, error, fromCache, add, update, remove }
}

export function usePatientAppointments(patientId) {
  const { doctor } = useAuth()
  const [appointments, setAppointments] = useState([])
  const [loading, setLoading]           = useState(true)

  useEffect(() => {
    if (!doctor?.id || !patientId) return
    setLoading(true)
    // Use real-time subscription so status changes (e.g. completed) reflect immediately
    const unsub = dataStore.subscribeWhere('appointments', 'patientId', '==', patientId, (data) => {
      const sorted = data.sort((a, b) => {
        const da = new Date(`${a.date}T${a.time || '00:00'}`)
        const db = new Date(`${b.date}T${b.time || '00:00'}`)
        return db - da
      })
      setAppointments(sorted)
      setLoading(false)
    })
    return () => unsub()
  }, [patientId, doctor?.id])

  return { appointments, loading }
}
