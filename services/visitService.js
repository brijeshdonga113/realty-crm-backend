import { dataStore, getCurrentDoctorId } from '@/lib/dataStore'
import { createVisitRecord } from '@/models/VisitRecord'
import { localDateStr } from '@/lib/preferences'
import { dashboardVisits, needsMoreVisits } from '@/lib/dashboard'
import { db } from '@/lib/firebase'
import { doc, writeBatch } from 'firebase/firestore'
import { createFollowUp } from '@/models/FollowUp'
import { followupService, syncFollowUpCalendar } from './followupService'

// Visits are stored as a subcollection: patients/{patientId}/visits
// This matches the Firestore structure: users/{doctorId}/patients/{patientId}/visits/{visitId}

function visitPath(patientId) {
  return `patients/${patientId}/visits`
}

// A visit and its reminder must succeed or fail together. A new linked
// reminder uses a stable id, while existing records retain their original id.
async function commitVisit(doctorId, action, visit, patch, linked) {
  if (!doctorId || doctorId !== getCurrentDoctorId()) throw new Error('Clinic changed. Please reload.')
  const batch = writeBatch(db)
  const ref = doc(db, 'users', doctorId, 'patients', visit.patientId, 'visits', visit.id)
  if (action === 'create') batch.set(ref, visit)
  else if (action === 'update') batch.update(ref, patch)
  else batch.delete(ref)

  let calendarAction
  let reminder = linked
  const dueDate = action === 'remove' || visit.status === 'draft' ? null : visit.followUpDate
  if (linked && !dueDate) {
    batch.delete(doc(db, 'users', doctorId, 'followups', linked.id))
    calendarAction = 'remove'
  } else if (linked && dueDate !== linked.dueDate) {
    const changes = { dueDate, updatedAt: visit.updatedAt }
    batch.update(doc(db, 'users', doctorId, 'followups', linked.id), changes)
    reminder = { ...linked, ...changes }
    calendarAction = 'update'
  } else if (!linked && dueDate && (action === 'create' || 'followUpDate' in patch)) {
    reminder = createFollowUp({
      id: `visit-${visit.id}`, visitId: visit.id, doctorId,
      patientId: visit.patientId, patientName: visit.patientName, dueDate,
      note: visit.chiefComplaint || '', phone: visit.patientPhone || '',
    })
    batch.set(doc(db, 'users', doctorId, 'followups', reminder.id), reminder)
    calendarAction = 'create'
  }
  await batch.commit()
  if (calendarAction) syncFollowUpCalendar(calendarAction, reminder)
  return visit
}

export const visitService = {
  // Start small, expanding only when the result could cut off today's
  // schedule or when drafts have displaced the five recent visits.
  subscribeDashboard(today, callback, onError) {
    let stop
    let active = true
    function listen(limit) {
      stop = dataStore.subscribeGroup('visits', (visits, meta) => {
        if (!active) return
        if (limit && needsMoreVisits(visits, today, limit)) {
          stop()
          listen(limit * 2)
          return
        }
        callback(visits, meta)
      }, {
        orderBy: 'visitDate', limit, trackCache: true,
        onError(error) {
          if (!active) return
          // Keep older installations live while the composite index builds.
          if (limit && error.code === 'failed-precondition') listen(null)
          else onError(error)
        },
      })
    }
    listen(20)
    return () => { active = false; stop() }
  },

  async getAll() {
    const visits = await dataStore.getAllGroup('visits')
    return visits.sort((a, b) => new Date(b.visitDate) - new Date(a.visitDate))
  },

  async getById(id, patientId = null) {
    if (patientId) return dataStore.getById(visitPath(patientId), id)
    return dataStore.getByIdGroup('visits', id)
  },

  async getForPatient(patientId) {
    const visits = await dataStore.getAll(visitPath(patientId))
    return visits.sort((a, b) => new Date(b.visitDate) - new Date(a.visitDate))
  },

  async getDraftsForPatient(patientId) {
    const all = await dataStore.getAll(visitPath(patientId))
    return all.filter(v => v.status === 'draft')
  },

  async saveDraft(data, existingId = null) {
    const record = { ...createVisitRecord(data), status: 'draft' }
    if (existingId) {
      return dataStore.update(visitPath(data.patientId), existingId, { ...record, id: existingId })
    }
    return dataStore.create(visitPath(data.patientId), record)
  },

  async create(data) {
    const doctorId = getCurrentDoctorId()
    const visit = createVisitRecord({ ...data, doctorId })
    return commitVisit(doctorId, 'create', visit)
  },

  async update(id, patch, patientId = null) {
    const doctorId = getCurrentDoctorId()
    const [existing, linked] = await Promise.all([
      this.getById(id, patientId),
      'followUpDate' in patch ? followupService.getByVisitId(id) : null,
    ])
    if (!existing) throw new Error('Visit no longer available.')
    const changes = { ...patch, updatedAt: new Date().toISOString() }
    return commitVisit(doctorId, 'update', { ...existing, ...changes }, changes, linked)
  },

  async remove(id, patientId = null) {
    const doctorId = getCurrentDoctorId()
    const [existing, linked] = await Promise.all([
      this.getById(id, patientId), followupService.getByVisitId(id),
    ])
    if (!existing) return false
    await commitVisit(doctorId, 'remove', existing, null, linked)
    return true
  },

  async getDashboardStats() {
    const today = localDateStr()
    const tomorrow = localDateStr(1)
    const completed = (await this.getAll()).filter(v => v.status !== 'draft')
    const { todayVisits, recent } = dashboardVisits(completed, today)
    return {
      todayCount: todayVisits.length,
      followupToday: completed.filter(v => v.followUpDate === today).length,
      followupTomorrow: completed.filter(v => v.followUpDate === tomorrow).length,
      recent,
    }
  },
}
