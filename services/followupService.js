import { dataStore } from '@/lib/dataStore'
import { dashboardFollowUps } from '@/lib/dashboard'
import { localDateStr } from '@/lib/preferences'
import { createFollowUp } from '@/models/FollowUp'
import {
  isGoogleCalendarEnabled,
  isGoogleCalendarConnected,
  createFollowUpEvent,
  updateFollowUpEvent,
  deleteCalendarEvent,
} from '@/lib/googleCalendar'

async function gcalSync(fn) {
  if (typeof window === 'undefined' || !isGoogleCalendarEnabled) return
  if (!isGoogleCalendarConnected()) return
  try { await fn() } catch (e) { console.warn('GCal follow-up sync failed:', e.message) }
}

const COLLECTION = 'followups'

// Called after either a standalone write or a visit + follow-up batch commits.
export function syncFollowUpCalendar(action, record) {
  if (!record) return
  gcalSync(async () => {
    if (action === 'create') {
      const googleEventId = await createFollowUpEvent(record)
      if (googleEventId) await dataStore.update(COLLECTION, record.id, { googleEventId })
    } else if (record.googleEventId) {
      if (action === 'remove') await deleteCalendarEvent(record.googleEventId)
      else await updateFollowUpEvent(record.googleEventId, record)
    }
  })
}

export const followupService = {
  async getAll() {
    const items = await dataStore.getAll(COLLECTION)
    return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  },

  subscribe(callback, { pendingOnly = false, patientId, onError } = {}) {
    const sorted = (items, meta) => callback(items.sort((a, b) =>
      (a.dueDate || '').localeCompare(b.dueDate || '') || (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99')
    ), meta)
    const options = { onError, trackCache: true }
    if (patientId) return dataStore.subscribeWhere(COLLECTION, 'patientId', '==', patientId, sorted, options)
    return pendingOnly
      ? dataStore.subscribeWhere(COLLECTION, 'status', '==', 'pending', sorted, options)
      : dataStore.subscribe(COLLECTION, sorted, options)
  },

  async create(data) {
    const followup = createFollowUp(data)
    const saved = await dataStore.create(COLLECTION, followup)

    syncFollowUpCalendar('create', saved)
    return saved
  },

  async getByVisitId(visitId) {
    const matches = await dataStore.getWhere(COLLECTION, 'visitId', '==', visitId)
    return matches[0] ?? null
  },

  async update(id, patch) {
    const updated = await dataStore.update(COLLECTION, id, patch)
    syncFollowUpCalendar('update', updated)
    return updated
  },

  async markDone(id) {
    const updated = await dataStore.update(COLLECTION, id, { status: 'done' })
    syncFollowUpCalendar('remove', updated)
    return updated
  },

  async remove(id) {
    const existing = await dataStore.getById(COLLECTION, id)
    const removed = await dataStore.remove(COLLECTION, id)
    if (removed) syncFollowUpCalendar('remove', existing)
    return removed
  },

  async getStats() {
    const pending = await dataStore.getWhere(COLLECTION, 'status', '==', 'pending')
    const { dueToday, overdue, tomorrowFollowups, twoDayFollowups, upcoming } =
      dashboardFollowUps(pending, localDateStr(), localDateStr(1), localDateStr(2))
    return {
      todayCount: dueToday, overdueCount: overdue, upcomingCount: upcoming,
      tomorrowCount: tomorrowFollowups.length, twoDaysCount: twoDayFollowups.length,
      total: dueToday + overdue + tomorrowFollowups.length + upcoming,
    }
  },
}
