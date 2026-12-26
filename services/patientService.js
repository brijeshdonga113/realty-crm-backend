import { dataStore, getCurrentDoctorId } from '@/lib/dataStore'
import { db } from '@/lib/firebase'
import { collection, doc, getDocsFromServer, limit, orderBy, query, runTransaction, where } from 'firebase/firestore'
import { createPatient } from '@/models/Patient'

const COLLECTION   = 'patients'
const COUNTER_KEY  = 'patientCounter'
const COUNTER_START = 2001

// Allocate on commit, never from the preview shown when the form opened.
// Every allocation (including manual renumbering) writes the same counter so
// concurrent transactions retry with the current value.
async function saveWithNumber(id, data, creating) {
  const doctorId = getCurrentDoctorId()
  if (!doctorId) throw new Error('Not authenticated')
  const patients = collection(db, 'users', doctorId, COLLECTION)
  const patientRef = doc(patients, id)
  const counterRef = doc(db, 'users', doctorId, 'meta', COUNTER_KEY)
  return runTransaction(db, async tx => {
    // Older forms allowed number edits without advancing the counter.
    // A single indexed read repairs that gap on the next automatic allocation.
    const [counter, previous, highest] = await Promise.all([
      tx.get(counterRef),
      creating ? null : tx.get(patientRef),
      data.patientNumber == null
        ? getDocsFromServer(query(patients, orderBy('patientNumber', 'desc'), limit(1)))
        : null,
    ])
    if (!creating && !previous.exists()) throw new Error('Patient no longer available.')
    const current = Math.max(Number(counter.data()?.value ?? COUNTER_START - 1),
      Number(highest?.docs[0]?.data().patientNumber) || 0)
    const patientNumber = data.patientNumber == null ? current + 1 : Number(data.patientNumber)
    if (!Number.isSafeInteger(patientNumber) || patientNumber <= 0) throw new Error('Enter a valid patient number.')
    if (data.patientNumber != null) {
      const matches = await getDocsFromServer(query(patients, where('patientNumber', 'in', [patientNumber, String(patientNumber)])))
      if (matches.docs.some(d => d.id !== id)) throw new Error('Patient number is already in use.')
    }
    const saved = { ...data, doctorId, patientNumber, updatedAt: new Date().toISOString() }
    tx.set(counterRef, { value: Math.max(current, patientNumber) })
    if (creating) tx.set(patientRef, saved)
    else tx.update(patientRef, saved)
    return { ...previous?.data(), ...saved, id }
  })
}

export const patientService = {
  async getAll() {
    const patients = await dataStore.getAll(COLLECTION)
    return patients.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  async getById(id) {
    return dataStore.getById(COLLECTION, id)
  },

  async create(data) {
    const patient = createPatient(data)
    return saveWithNumber(patient.id, patient, true)
  },

  async update(id, patch) {
    if (patch.patientNumber != null) return saveWithNumber(id, patch, false)
    const updated = await dataStore.update(COLLECTION, id, patch)
    if (!updated) throw new Error('Patient no longer available.')
    return updated
  },

  async remove(id) {
    return dataStore.remove(COLLECTION, id)
  },

  async peekNextPatientNumber() {
    const current = (await dataStore.getMeta(COUNTER_KEY)) ?? (COUNTER_START - 1)
    return Number(current) + 1
  },

  async getStats() {
    const all = await dataStore.getAll(COLLECTION)
    const active = all.filter(p => p.status === 'active').length
    const thisMonth = all.filter(p => {
      const d = new Date(p.createdAt)
      const now = new Date()
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear()
    }).length
    return { total: all.length, active, thisMonth }
  },
}
