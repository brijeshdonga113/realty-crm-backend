import test from 'node:test'
import assert from 'node:assert/strict'
import { createPatient, getPatientAge } from '../models/Patient.js'
import {
  createPatientSearch, patientToForm, patientFormData, possibleDuplicates, registrationDay,
} from '../lib/patientForm.js'
import { dashboardVisits, dashboardFollowUps, needsMoreVisits } from '../lib/dashboard.js'

const today = '2026-12-31'
const tomorrow = '2027-01-01'
const twoDays = '2027-01-02'

test('a partial complaint, newlines and pending tags survive creation and editing', () => {
  const form = patientToForm({ firstName: 'Demo', lastName: 'Example' })
  form.chiefComplaints[0].location = 'First line\nSecond line'
  form.generals.thirst = 'Line 1\nLine 2'
  form.customGenerals = [{ label: '', value: 'Other\ndetails' }]
  form.prescriptionDetails = 'Example\nInstructions'
  const record = createPatient(patientFormData(form, { allergies: 'Example tag ' }))
  const edit = patientToForm(record)
  assert.equal(edit.chiefComplaints[0].location, form.chiefComplaints[0].location)
  assert.equal(edit.generals.thirst, form.generals.thirst)
  assert.equal(edit.customGenerals[0].value, form.customGenerals[0].value)
  assert.equal(edit.prescriptionDetails, form.prescriptionDetails)
  assert.deepEqual(edit.allergies, ['Example tag'])
  assert.deepEqual(patientFormData(edit, { allergies: 'example tag' }, record), {})
})

test('registration dates round-trip and edits leave unrelated fields untouched', () => {
  const record = createPatient({ createdAt: '2026-01-02T13:25:12.000Z', patientNumber: 2345 })
  assert.equal(registrationDay(record), '2026-01-02')
  const form = patientToForm(record)
  form.registrationDate = '2026-01-01'
  const patch = patientFormData(form, {}, record)
  assert.deepEqual(patch, { registrationDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' })
  assert.equal(patientToForm({ ...record, ...patch }).registrationDate, '2026-01-01')
  assert.equal(registrationDay({ createdAt: record.createdAt }), '2026-01-02')
})

test('zero is a valid manual age and DOB clears a stale manual age', () => {
  const form = patientToForm()
  assert.equal(getPatientAge(form), null)
  form.ageManual = '0'
  assert.equal(getPatientAge(createPatient(patientFormData(form, {}))), 0)
  form.dateOfBirth = '2025-06-07'
  assert.equal(patientFormData(form, {}).ageManual, null)
})

test('matching keeps the original list intact and handles incomplete records and formatted phones', () => {
  const person = { firstName: 'Sam', lastName: 'Example', patientNumber: 2740, phone: '+91 000-123', alternatePhone: '777 444' }
  const people = [person, { firstName: 'Sam', email: 'demo@example.invalid' }, {}]
  const search = createPatientSearch(people)
  for (const q of [' Sam  Example ', '#2740', '2740', '000123', '77744']) {
    assert.deepEqual(search(q), [person])
  }
  assert.deepEqual(search('Sam', 1), [person])
  assert.deepEqual(search('example.invalid'), [people[1]])
  assert.equal(search(''), people)
  assert.equal(people.length, 3)
  assert.deepEqual(possibleDuplicates(people, { phone: '91000123' }), [person])
  assert.deepEqual(possibleDuplicates(people, { firstName: ' SAM ', lastName: 'example' }), [person])
})

test('dashboard rolls over local date keys without counting general reminders or completed tasks', () => {
  const followups = [
    { patientId: 'p', status: 'pending', dueDate: '2026-12-30' },
    { patientId: 'p', status: 'pending', dueDate: today },
    { visitId: 'v', status: 'pending', dueDate: tomorrow },
    { patientId: 'p', status: 'pending', dueDate: twoDays },
    { patientId: 'p', status: 'done', dueDate: tomorrow },
    { status: 'pending', dueDate: tomorrow },
    { patientId: 'p', status: 'pending', dueDate: '' },
  ]
  assert.deepEqual(dashboardFollowUps(followups, today, tomorrow, twoDays), {
    overdue: 1, dueToday: 1, tomorrowFollowups: [followups[2]], twoDayFollowups: [followups[3]], upcoming: 1,
  })
  const nextDay = dashboardFollowUps(followups, tomorrow, twoDays, '2027-01-03')
  assert.equal(nextDay.overdue, 2)
  assert.equal(nextDay.dueToday, 1)
  assert.deepEqual(nextDay.tomorrowFollowups, [followups[3]])
})

test('the visit window expands for busy days, drafts and ties at the recent cutoff', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({
    id: String(i), visitDate: i % 2 ? today : today + 'T00:00:00.000Z',
    createdAt: new Date(1000 * i).toISOString(), status: i === 29 ? 'draft' : 'completed',
  }))
  assert.equal(needsMoreVisits(rows.slice(0, 20), today, 20), true)
  assert.equal(needsMoreVisits(rows, today, 40), false)
  assert.equal(needsMoreVisits(rows, tomorrow, 30), true)
  assert.equal(needsMoreVisits([...rows, { visitDate: '2026-12-01' }], today, 31), false)
  assert.equal(needsMoreVisits([{ status: 'draft', visitDate: today }], tomorrow, 1), true)
  const { todayVisits, recent } = dashboardVisits(rows, today)
  assert.equal(todayVisits.length, 29)
  assert.deepEqual(recent.map(v => v.id), ['28', '27', '26', '25', '24'])
  assert.equal(dashboardVisits(rows, tomorrow).todayVisits.length, 0)
  assert.equal(rows[0].id, '0')
})
