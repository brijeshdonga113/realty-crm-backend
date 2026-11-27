// Helpers for dashboard Tasks and reminder pop-ups.
//
// Both personal reminders and visit follow-ups live in the `followups`
// collection. A record with a visitId is a patient follow-up created from a
// visit; one without is a reminder the doctor/staff created themselves.

import { localDateStr } from '@/lib/preferences'

export const isPersonalReminder = (f) => !f?.visitId

// A reminder not tied to any patient (clinic, staff, anything). These belong
// only in Tasks — keep them out of patient follow-up lists and stats.
export const isGeneralReminder = (f) => !f?.visitId && !f?.patientId

// Follow-up WhatsApp messages show in Tasks this many days before the date.
export const MESSAGE_LEAD_DAYS = 2

// When a reminder should pop up: its snooze time if snoozed, otherwise its due
// date + time. Reminders without a time never pop up — they just sit in Tasks.
export function reminderAlertAt(f) {
  if (f?.snoozedUntil) {
    const d = new Date(f.snoozedUntil)
    return Number.isNaN(d.getTime()) ? null : d
  }
  if (!f?.dueDate || !f?.dueTime) return null
  const d = new Date(`${f.dueDate}T${f.dueTime}`)
  return Number.isNaN(d.getTime()) ? null : d
}

export function isSnoozed(f, now = new Date()) {
  const at = f?.snoozedUntil ? new Date(f.snoozedUntil) : null
  return !!at && at > now
}

// Patch for followupService.update(). minutes = 30 / 60, or 'tomorrow' to move
// the reminder to tomorrow at the same time (it then shows in tomorrow's Tasks).
export function snoozePatch(f, minutes) {
  if (minutes === 'tomorrow') {
    return { dueDate: localDateStr(1), snoozedUntil: null, alertedAt: null }
  }
  return { snoozedUntil: new Date(Date.now() + minutes * 60000).toISOString(), alertedAt: null }
}

export const SNOOZE_OPTIONS = [
  { value: 30,         label: '30 min' },
  { value: 60,         label: '1 hour' },
  { value: 'tomorrow', label: 'Tomorrow' },
]
