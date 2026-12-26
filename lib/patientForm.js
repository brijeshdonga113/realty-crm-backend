import { localDateStr } from './preferences.js'
import { createPatient } from '../models/Patient.js'

export const EMPTY_COMPLAINT = { complaint: '', location: '', sensation: '', modality: '', concomitant: '' }

export function hasComplaint(row) {
  return Object.keys(EMPTY_COMPLAINT).some(key => row?.[key]?.trim())
}

export function registrationDay(patient) {
  return patient.registrationDate || patient.createdAt?.slice(0, 10) || ''
}

export function patientToForm(patient = {}) {
  const defaults = createPatient()
  // Only include editable fields. Keep unknown keys in nested maps from old records.
  const { id, doctorId, createdAt, updatedAt, customFields, consentSignedAt, ...fields } = defaults
  const form = Object.fromEntries(Object.keys(fields).map(key => [key, patient[key] ?? fields[key]]))
  return {
    ...form,
    patientNumber: String(patient.patientNumber ?? ''),
    registrationDate: registrationDay(patient) || localDateStr(),
    ageManual: patient.dateOfBirth ? '' : String(patient.ageManual ?? ''),
    generals: { ...defaults.generals, ...patient.generals },
    emergencyContact: { ...defaults.emergencyContact, ...patient.emergencyContact },
    chiefComplaints: patient.chiefComplaints?.length ? patient.chiefComplaints : [{ ...EMPTY_COMPLAINT }],
  }
}

export function withTag(items, input) {
  const value = input.trim()
  return !value || items.some(item => item.toLowerCase() === value.toLowerCase()) ? items : [...items, value]
}

export function patientFormData(form, pendingTags, original) {
  const data = {
    ...form,
    firstName: form.firstName.trim(),
    lastName: form.lastName.trim(),
    phone: form.phone.trim(),
    email: form.email.trim(),
    ageManual: !form.dateOfBirth && form.ageManual !== '' ? Number(form.ageManual) : null,
    patientNumber: form.patientNumber ? Number(form.patientNumber) : original?.patientNumber ?? null,
    chiefComplaints: form.chiefComplaints.filter(hasComplaint),
    customGenerals: form.customGenerals.filter(g => g.label?.trim() || g.value?.trim()),
  }
  for (const [key, input] of Object.entries(pendingTags)) data[key] = withTag(data[key], input)
  if (!original || form.consentFormSigned !== !!original.consentFormSigned) {
    data.consentSignedAt = form.consentFormSigned ? new Date().toISOString() : null
  }
  // Reports and older clients use createdAt for the day of registration.
  if (form.registrationDate !== original?.createdAt?.slice(0, 10)) {
    data.createdAt = new Date(form.registrationDate).toISOString()
  }
  if (!original) return data
  return Object.fromEntries(Object.entries(data).filter(([key, value]) =>
    JSON.stringify(original[key]) !== JSON.stringify(value)
  ))
}

const nameOf = p => [p.firstName, p.lastName].join(' ').trim().replace(/\s+/g, ' ').toLowerCase()
const digits = value => String(value ?? '').replace(/\D/g, '')

export function possibleDuplicates(patients, form) {
  const name = nameOf(form)
  const phone = digits(form.phone)
  return patients.filter(p => (name && nameOf(p) === name) || (phone && digits(p.phone) === phone))
}

// Normalize once per snapshot. Keystrokes only compare the indexed fields.
// Global search can finish as soon as it has enough rows for the popup.
export function createPatientSearch(patients) {
  const index = patients.map(p => ({
    patient: p,
    text: [nameOf(p), p.email, p.nationalId].join('\n').toLowerCase(),
    phone: digits(p.phone),
    alternate: digits(p.alternatePhone),
    number: String(p.patientNumber ?? ''),
  }))
  return (query, limit = Infinity) => {
    const q = query.trim().replace(/\s+/g, ' ').toLowerCase()
    if (!q) return patients
    const phone = /^[+\d().\s-]+$/.test(q) && digits(q)
    const number = /^#?\d+$/.test(q) && q.replace(/^#/, '')
    const results = []
    for (const row of index) {
      if (row.text.includes(q) || (number && row.number.includes(number)) ||
          (phone && (row.phone.includes(phone) || row.alternate.includes(phone)))) {
        results.push(row.patient)
        if (results.length === limit) break
      }
    }
    return results
  }
}
