'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'
import { usePreferences } from '@/hooks/usePreferences'
import { formatTime } from '@/lib/booking'
import { localDateStr } from '@/lib/preferences'
import { isSnoozed, SNOOZE_OPTIONS } from '@/lib/reminders'
import { AddReminderModal } from '@/components/AddReminderModal'

const AVATAR = {
  red:    'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300',
  orange: 'bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300',
  green:  'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300',
  gray:   'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300',
}
const BTN = 'text-xs font-semibold px-2 py-1 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50'
const BTN_GRAY = `${BTN} text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600`
const BTN_DONE = `${BTN} text-teal-600 dark:text-teal-400 bg-teal-50 dark:bg-teal-900/20 hover:bg-teal-100 dark:hover:bg-teal-900/40`

// One task line; actions wrap under the text on narrow screens.
function TaskRow({ color = 'orange', icon, title, sub, onTitleClick, children }) {
  return (
    <div className="px-4 sm:px-6 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2">
      <div className="flex items-center gap-3 flex-1 min-w-[12rem]">
        <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 ${AVATAR[color] || AVATAR.orange}`}>
          <span className="text-sm">{icon}</span>
        </div>
        <div className="min-w-0">
          {onTitleClick
            ? <button onClick={onTitleClick} className="text-sm font-semibold text-gray-900 dark:text-white truncate hover:text-primary-600 dark:hover:text-primary-400 text-left block max-w-full">{title}</button>
            : <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{title}</p>}
          {sub && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{sub}</p>}
        </div>
      </div>
      <div className="flex items-center gap-1.5 flex-wrap ml-12 sm:ml-0">{children}</div>
    </div>
  )
}

function SectionLabel({ children }) {
  return <p className="px-4 sm:px-6 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">{children}</p>
}

// tasks: the object returned by useTasks() (passed in so the caller can also
// use its count). full = Tasks page: also shows upcoming reminders, edit, delete.
export function TasksPanel({ tasks, full = false }) {
  const router = useRouter()
  const { doctor } = useAuth()
  const { formatDate } = usePreferences()
  const [editing, setEditing] = useState(null)   // reminder being edited, or {} for new
  const canEdit = !doctor?.viewOnly
  const today    = localDateStr()
  const tomorrow = localDateStr(1)
  const now = new Date()

  const { messageTasks, dueReminders, upcomingReminders, busyId } = tasks
  const dayLabel = (d) => d === today ? 'today' : d === tomorrow ? 'tomorrow' : formatDate(d)

  const reminderRow = (f, upcoming = false) => {
    const overdue = f.dueDate < today
    const snoozed = isSnoozed(f, now)
    const when = snoozed
      ? `Snoozed until ${new Date(f.snoozedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      : overdue
        ? `Overdue · ${formatDate(f.dueDate)}${f.dueTime ? ` ${formatTime(f.dueTime)}` : ''}`
        : `${dayLabel(f.dueDate).replace(/^./, c => c.toUpperCase())}${f.dueTime ? ` at ${formatTime(f.dueTime)}` : ''}`
    const busy = busyId === f.id
    return (
      <TaskRow key={`rem-${f.id}`} color={upcoming ? 'gray' : overdue ? 'red' : 'orange'} icon="⏰"
        title={f.note || 'Reminder'}
        sub={[f.patientName, when].filter(Boolean).join(' · ')}
        onTitleClick={f.patientId ? () => router.push(`/patients/${f.patientId}`) : undefined}>
        {!upcoming && SNOOZE_OPTIONS.map(o => (
          <button key={o.value} onClick={() => tasks.snooze(f, o.value)} disabled={!canEdit || busy}
            title={`Remind me ${o.value === 'tomorrow' ? 'tomorrow' : `in ${o.label}`}`} className={BTN_GRAY}>
            {o.label}
          </button>
        ))}
        {full && (
          <button onClick={() => setEditing(f)} disabled={!canEdit || busy} className={BTN_GRAY}>Edit</button>
        )}
        {full && (
          <button onClick={() => { if (confirm('Delete this reminder?')) tasks.deleteReminder(f) }} disabled={!canEdit || busy}
            className={`${BTN} text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40`}>
            Delete
          </button>
        )}
        <button onClick={() => tasks.complete(f)} disabled={!canEdit || busy} className={BTN_DONE}>✓ Done</button>
      </TaskRow>
    )
  }

  const empty = messageTasks.length === 0 && dueReminders.length === 0 && (!full || upcomingReminders.length === 0)

  return (
    <div>
      {full && (
        <div className="px-4 sm:px-6 py-3 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between gap-3">
          <p className="text-xs text-gray-500 dark:text-gray-400">
            WhatsApp reminders appear 2 days before each follow-up. Your own reminders pop up at their set time.
          </p>
          {canEdit && (
            <button onClick={() => setEditing({})}
              className="flex-shrink-0 text-sm font-semibold px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white transition-colors">
              + Add Reminder
            </button>
          )}
        </div>
      )}

      {empty ? (
        <div className="px-6 py-10 text-center">
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">All caught up</p>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Follow-up messages to send and your reminders show here.</p>
          {!full && canEdit && (
            <button onClick={() => setEditing({})} className="mt-3 text-sm text-orange-600 dark:text-orange-400 hover:underline font-medium">Add Reminder</button>
          )}
        </div>
      ) : (
        <div className="divide-y divide-gray-50 dark:divide-gray-700 pb-1">
          {messageTasks.length > 0 && <SectionLabel>Send WhatsApp follow-up reminder</SectionLabel>}
          {messageTasks.map(f => (
            <TaskRow key={`msg-${f.id}`} color="green" icon="💬"
              title={f.patientName || 'Patient'}
              sub={`Follow-up ${dayLabel(f.dueDate)}${f.dueTime ? ` at ${formatTime(f.dueTime)}` : ''}${f.note ? ` · ${f.note}` : ''}`}
              onTitleClick={f.patientId ? () => router.push(`/patients/${f.patientId}`) : undefined}>
              <button onClick={() => tasks.sendMessage(f)} disabled={!canEdit || busyId === f.id}
                className={`${BTN} text-white bg-green-600 hover:bg-green-700`}>
                WhatsApp
              </button>
              <button onClick={() => tasks.markMessageSent(f)} disabled={!canEdit || busyId === f.id}
                title="Already messaged — remove from Tasks" className={BTN_DONE}>
                ✓ Sent
              </button>
            </TaskRow>
          ))}

          {dueReminders.length > 0 && <SectionLabel>My reminders · today</SectionLabel>}
          {dueReminders.map(f => reminderRow(f))}

          {full && upcomingReminders.length > 0 && <SectionLabel>Upcoming reminders</SectionLabel>}
          {full && upcomingReminders.map(f => reminderRow(f, true))}
        </div>
      )}

      <AddReminderModal
        open={!!editing}
        reminder={editing?.id ? editing : null}
        onClose={() => setEditing(null)}
        patients={tasks.patients}
        viewOnly={!canEdit}
        onSave={(data) => tasks.saveReminder(data, editing?.id ? editing : null)}
      />
    </div>
  )
}
