'use client'
import { useState, useEffect, useCallback } from 'react'
import { patientService } from '@/services/patientService'
import { dataStore } from '@/lib/dataStore'
import { useAuth } from '@/context/AuthContext'
import { useLiveList } from './useLiveList'

function subscribe(sorted, callback, onError) {
  return dataStore.subscribe('patients', (items, meta) => {
    if (sorted) items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '') || (b.patientNumber || 0) - (a.patientNumber || 0))
    callback(items, meta)
  }, { onError, trackCache: true })
}

export function usePatients({ sorted = true } = {}) {
  const { doctor } = useAuth()
  const { items: patients, loading, error, fromCache } = useLiveList(subscribe, sorted)

  const add = useCallback(async (data) => {
    return patientService.create({ ...data, doctorId: doctor?.id })
  }, [doctor])

  const update = useCallback(async (id, patch) => {
    return patientService.update(id, patch)
  }, [])

  const remove = useCallback(async (id) => {
    return patientService.remove(id)
  }, [])

  return { patients, loading, error, fromCache, add, update, remove }
}

export function usePatient(id, { live = false } = {}) {
  const { doctor } = useAuth()
  const doctorId = doctor?.id
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!id || !doctorId) return
    let active = true
    const loaded = (patient, fromCache = false) => {
      if (active) setResult({ id, doctorId, patient, fromCache })
    }
    const failed = error => {
      if (active) setResult({ id, doctorId, error: error.message })
    }
    // Profiles can immediately use the patient cached during search. An edit
    // form takes one confirmed snapshot so refreshes never reset typed fields.
    if (live) {
      const stop = dataStore.subscribeById('patients', id, loaded, failed)
      return () => { active = false; stop() }
    }
    patientService.getById(id).then(loaded, failed)
    return () => { active = false }
  }, [id, doctorId, live])

  const update = useCallback(async patch => {
    const patient = await patientService.update(id, patch)
    setResult(current => current?.id === id && current.doctorId === doctorId ? { id, doctorId, patient } : current)
    return patient
  }, [id, doctorId])

  const current = result?.id === id && result?.doctorId === doctorId ? result : null
  return { patient: current?.patient ?? null, loading: !current, error: current?.error, fromCache: current?.fromCache, update }
}
