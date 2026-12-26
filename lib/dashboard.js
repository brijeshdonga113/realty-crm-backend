import { isGeneralReminder } from './reminders.js'

export const RECENT_VISITS = 5

// visitDate represents the calendar day selected in Record Visit. Old records
// may be YYYY-MM-DD or the same date encoded as midnight UTC.
export function visitDay(visit) {
  return String(visit.visitDate || '').slice(0, 10)
}

export function needsMoreVisits(visits, today, limit) {
  if (visits.length < limit) return false
  const lastDay = visitDay(visits[visits.length - 1])
  if (lastDay >= today) return true
  // Same-day records are tied in Firestore. Fetch the complete day at
  // the cutoff so createdAt can decide which entries are most recent.
  const fifth = visits.filter(v => v.status !== 'draft' && visitDay(v))[RECENT_VISITS - 1]
  return !fifth || lastDay === visitDay(fifth)
}

export function dashboardVisits(visits, today) {
  const completed = visits.filter(v => v.status !== 'draft' && visitDay(v))
  completed.sort((a, b) => visitDay(b).localeCompare(visitDay(a))
    || (b.createdAt || b.visitDate).localeCompare(a.createdAt || a.visitDate))
  return {
    todayVisits: completed.filter(v => visitDay(v) === today),
    recent: completed.slice(0, RECENT_VISITS),
  }
}

export function dashboardFollowUps(followups, today, tomorrow, twoDays) {
  const pending = followups.filter(f => f.status === 'pending' && f.dueDate && !isGeneralReminder(f))
  return {
    overdue: pending.filter(f => f.dueDate < today).length,
    dueToday: pending.filter(f => f.dueDate === today).length,
    tomorrowFollowups: pending.filter(f => f.dueDate === tomorrow),
    twoDayFollowups: pending.filter(f => f.dueDate === twoDays),
    upcoming: pending.filter(f => f.dueDate > tomorrow).length,
  }
}
