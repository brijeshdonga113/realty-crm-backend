'use client'
import { useCallback, useMemo, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useFollowUps } from '@/hooks/useFollowUps'
import { useLocalDay } from './useLocalDay'
import { usePatients } from '@/hooks/usePatients'
import { localDateStr } from '@/lib/preferences'
import { buildWAUrl, buildFollowUpWhatsAppMessage } from '@/lib/whatsapp'
import { isPersonalReminder, snoozePatch, MESSAGE_LEAD_DAYS } from '@/lib/reminders'

function byDateTime(a, b) {
  return (a.dueDate || '').localeCompare(b.dueDate || '')
    || (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99')
}

// Everything the Tasks tab (dashboard) and Tasks page share:
// - messageTasks:   patient follow-ups in the next MESSAGE_LEAD_DAYS days that
//                   haven't been sent a WhatsApp reminder yet
// - dueReminders:   own reminders due today or overdue
// - upcomingReminders: own reminders scheduled after today
export function useTasks() {
  const { doctor } = useAuth()
  const { followups, loading, error, fromCache, add, update, markDone, remove } = useFollowUps({ pendingOnly: true })
  const { patients, loading: patientsLoading, error: patientsError, fromCache: patientsCached } = usePatients({ sorted: false })
  const [busyId, setBusyId] = useState(null)

  const today    = useLocalDay()
  const lastDay  = localDateStr(MESSAGE_LEAD_DAYS)

  const phoneByPatient = useMemo(() => {
    const m = {}
    patients.forEach(p => { m[p.id] = p.phone || '' })
    return m
  }, [patients])

  const messageTasks = useMemo(() => followups
    .filter(f => f.status === 'pending' && !isPersonalReminder(f) && !f.messageSentAt
      && f.dueDate >= today && f.dueDate <= lastDay)
    .sort(byDateTime), [followups, today, lastDay])

  const reminders = useMemo(() => followups
    .filter(f => f.status === 'pending' && isPersonalReminder(f) && f.dueDate)
    .sort(byDateTime), [followups])
  const dueReminders      = useMemo(() => reminders.filter(f => f.dueDate <= today), [reminders, today])
  const upcomingReminders = useMemo(() => reminders.filter(f => f.dueDate > today), [reminders, today])

  const run = useCallback(async (id, fn) => {
    setBusyId(id)
    try { return await fn() } catch (e) { console.error(e) } finally { setBusyId(null) }
  }, [])

  const markMessageSent = useCallback((f) =>
    run(f.id, () => update(f.id, { messageSentAt: new Date().toISOString() })), [run, update])

  const sendMessage = useCallback((f) => {
    const days = Math.round((new Date(f.dueDate + 'T00:00:00') - new Date(today + 'T00:00:00')) / 86400000)
    const key  = days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'followup'
    const phone = phoneByPatient[f.patientId] || f.phone || ''
    window.open(buildWAUrl(phone, buildFollowUpWhatsAppMessage(f, doctor, key)), '_blank')
    return markMessageSent(f)
  }, [doctor, phoneByPatient, today, markMessageSent])

  const snooze   = useCallback((f, minutes) => run(f.id, () => update(f.id, snoozePatch(f, minutes))), [run, update])
  const complete = useCallback((f) => run(f.id, () => markDone(f.id)), [run, markDone])
  const deleteReminder = useCallback((f) => run(f.id, () => remove(f.id)), [run, remove])

  // Create, or edit an existing reminder. Editing clears any snooze/alert state
  // so it pops up again at the new date and time.
  const saveReminder = useCallback(async (data, existing = null) => {
    if (existing) return update(existing.id, { ...data, snoozedUntil: null, alertedAt: null })
    return add(data)
  }, [add, update])

  return {
    today, followups, loading, error, fromCache, patients, patientsLoading, patientsError, patientsCached, busyId,
    messageTasks, dueReminders, upcomingReminders,
    count: messageTasks.length + dueReminders.length,
    sendMessage, markMessageSent, snooze, complete, deleteReminder, saveReminder,
  }
}
