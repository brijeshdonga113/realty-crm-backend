'use client'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import { useFollowUps } from '@/hooks/useFollowUps'
import { formatTime } from '@/lib/booking'
import { isPersonalReminder, reminderAlertAt, snoozePatch, SNOOZE_OPTIONS } from '@/lib/reminders'

// Reminders older than this don't pop up (e.g. after a weekend away) — they
// stay in the dashboard Tasks tab as overdue instead of flooding the screen.
const MAX_LATE_MS = 12 * 60 * 60 * 1000
const TICK_MS     = 20 * 1000

function alertKey(f, at) { return `${f.id}@${at.getTime()}` }

// Pops up a reminder when its time (or snooze time) arrives, on any page.
// Each alert shows once: Close stamps `alertedAt` on the record, and
// Snooze/Tomorrow reschedule it so it pops up again later.
export function ReminderAlerts() {
  const { doctor } = useAuth()
  const router = useRouter()
  const { followups, update, markDone } = useFollowUps({ pendingOnly: true })
  const [now, setNow]   = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [perm, setPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'))
  // Also remembered locally, so a failed write (offline, view-only) can't loop.
  const handled   = useRef(new Set())
  const notified  = useRef(new Set())

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS)
    const onVis = () => setNow(Date.now())
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
  }, [])

  const due = useMemo(() => followups
    .filter(f => f.status === 'pending' && isPersonalReminder(f))
    .map(f => ({ f, at: reminderAlertAt(f) }))
    .filter(({ f, at }) => {
      if (!at) return false
      const t = at.getTime()
      if (t > now || now - t > MAX_LATE_MS) return false
      if (f.alertedAt && new Date(f.alertedAt).getTime() >= t) return false
      return !handled.current.has(alertKey(f, at))
    })
    .sort((a, b) => a.at - b.at),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [followups, now, busy])

  const current = due[0]

  // Background tab: also raise a system notification if the user allowed it
  useEffect(() => {
    if (!current || perm !== 'granted' || !document.hidden) return
    const key = alertKey(current.f, current.at)
    if (notified.current.has(key)) return
    notified.current.add(key)
    try {
      const n = new Notification('Reminder', {
        body: [current.f.note || 'Reminder', current.f.patientName].filter(Boolean).join(' — '),
        tag:  key,
      })
      n.onclick = () => { window.focus(); n.close() }
    } catch {}
  }, [current, perm])

  if (!doctor || !current) return null
  const { f, at } = current
  const key = alertKey(f, at)

  const act = async (fn) => {
    handled.current.add(key)
    setBusy(true)
    try { await fn() } catch (e) { console.error('Reminder update failed:', e) } finally { setBusy(false) }
  }
  const canEdit = !doctor?.viewOnly
  const close   = () => act(() => canEdit ? update(f.id, { alertedAt: new Date().toISOString() }) : null)
  const snooze  = (m) => act(() => update(f.id, snoozePatch(f, m)))
  const done    = () => act(() => markDone(f.id))
  const enableNotifications = async () => {
    try { setPerm(await Notification.requestPermission()) } catch {}
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-4 bg-black/30" role="dialog" aria-modal="true" aria-labelledby="reminder-alert-title">
      <div className="w-full max-w-sm bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-orange-200 dark:border-orange-800 overflow-hidden">
        <div className="px-5 pt-5 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-full bg-orange-100 dark:bg-orange-900/40 flex items-center justify-center flex-shrink-0 text-lg">⏰</div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-orange-600 dark:text-orange-400">
                Reminder · {f.snoozedUntil ? at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : formatTime(f.dueTime)}
              </p>
              <h2 id="reminder-alert-title" className="mt-0.5 text-base font-semibold text-gray-900 dark:text-white break-words">
                {f.note || 'Reminder'}
              </h2>
              {f.patientName && (
                <button
                  onClick={() => { if (f.patientId) { close(); router.push(`/patients/${f.patientId}`) } }}
                  className="mt-0.5 text-sm text-primary-600 dark:text-primary-400 hover:underline text-left">
                  {f.patientName}
                </button>
              )}
            </div>
          </div>
          {due.length > 1 && (
            <p className="mt-3 text-xs text-gray-400 dark:text-gray-500">+{due.length - 1} more reminder{due.length > 2 ? 's' : ''} due</p>
          )}
        </div>

        <div className="px-5 pb-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-1.5">Remind me in</p>
          <div className="grid grid-cols-3 gap-2">
            {SNOOZE_OPTIONS.map(o => (
              <button key={o.value} onClick={() => snooze(o.value)} disabled={busy || !canEdit}
                className="text-sm font-medium py-2 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 disabled:opacity-50 transition-colors">
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 bg-gray-50 dark:bg-gray-900/40 flex items-center justify-between gap-2">
          <button onClick={close} disabled={busy}
            className="text-sm font-medium text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 px-2 py-2 disabled:opacity-50">
            Close
          </button>
          <button onClick={done} disabled={busy || !canEdit}
            className="text-sm font-semibold px-4 py-2 rounded-lg bg-primary-600 hover:bg-primary-700 text-white disabled:opacity-50 transition-colors">
            ✓ Done
          </button>
        </div>

        {perm === 'default' && (
          <button onClick={enableNotifications}
            className="w-full text-xs text-primary-600 dark:text-primary-400 hover:underline py-2 border-t border-gray-100 dark:border-gray-700">
            Also alert me when this tab is in the background
          </button>
        )}
      </div>
    </div>
  )
}
