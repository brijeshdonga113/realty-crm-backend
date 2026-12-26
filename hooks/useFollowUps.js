'use client'
import { useCallback, useMemo } from 'react'
import { followupService } from '@/services/followupService'
import { useAuth } from '@/context/AuthContext'
import { useLiveList } from './useLiveList'

function subscribe(filter, callback, onError) {
  return followupService.subscribe(callback, { ...filter, onError })
}

export function useFollowUps({ pendingOnly = false, patientId } = {}) {
  const { doctor } = useAuth()
  const filter = useMemo(() => ({ pendingOnly, patientId }), [pendingOnly, patientId])
  const { items: followups, loading, error, fromCache } = useLiveList(subscribe, filter)

  const add = useCallback(data => followupService.create({ ...data, doctorId: doctor?.id }), [doctor?.id])
  // The listener includes local writes and rollbacks. Applying the result again
  // could replace a newer snapshot or reinsert an item that left the query.
  const markDone = useCallback(id => followupService.markDone(id), [])
  const update = useCallback((id, patch) => followupService.update(id, patch), [])
  const remove = useCallback(id => followupService.remove(id), [])

  return { followups, loading, error, fromCache, add, markDone, update, remove }
}
