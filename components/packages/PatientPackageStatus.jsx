'use client'
import Link from 'next/link'
import { usePreferences } from '@/hooks/usePreferences'
import { usePatientPackagesFor } from '@/hooks/usePackages'
import { buildPackageReminders, summarizePackage } from '@/models/Package'
import { PackageProgress } from '@/components/packages/PackageDetailModal'

const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Payment state of one package, for the front desk:
//   tone 'paid'    — nothing left to collect
//   tone 'overdue' — an installment's due date has passed (collect now)
//   tone 'due'     — money left, next installment not due yet
export function packagePaymentState(pkg) {
  const summary = summarizePackage(pkg)
  if (summary.remaining <= 0.009) return { tone: 'paid', summary, next: null, overdueAmount: 0 }
  const items = buildPackageReminders([pkg])
  const today = todayStr()
  const overdue = items.filter(i => i.dueDate && i.dueDate <= today)
  const overdueAmount = Math.round(overdue.reduce((s, i) => s + i.dueAmount, 0) * 100) / 100
  return {
    tone: overdue.length ? 'overdue' : 'due',
    summary,
    next: overdue[0] ?? items[0] ?? null,
    overdueAmount,
  }
}

// Packages that matter right now: not cancelled. Completed ones are kept so
// "fully paid" still tells staff the patient is on a package.
export function relevantPackages(packages) {
  return (packages ?? []).filter(p => p.status !== 'cancelled')
}

const TONE = {
  paid:    { box: 'border-green-200 dark:border-green-800 bg-green-50/60 dark:bg-green-900/10',   text: 'text-green-700 dark:text-green-400',   badge: 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 border-green-200 dark:border-green-800' },
  due:     { box: 'border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-900/10',   text: 'text-amber-700 dark:text-amber-400',   badge: 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800' },
  overdue: { box: 'border-red-200 dark:border-red-800 bg-red-50/60 dark:bg-red-900/10',           text: 'text-red-700 dark:text-red-400',       badge: 'bg-red-100 dark:bg-red-900/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800' },
}

// Small pill for the patient header: "📦 Package · Paid" / "· ₹2,000 due"
export function PackageBadge({ packages }) {
  const { formatCurrency } = usePreferences()
  const list = relevantPackages(packages)
  if (!list.length) return null
  const states = list.map(packagePaymentState)
  const remaining = states.reduce((s, st) => s + st.summary.remaining, 0)
  const tone = states.some(s => s.tone === 'overdue') ? 'overdue' : remaining > 0.009 ? 'due' : 'paid'
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border ${TONE[tone].badge}`}
      title={list.map(p => p.name || 'Package').join(', ')}>
      📦 Package · {tone === 'paid' ? 'Paid' : `${formatCurrency(remaining)} due`}
    </span>
  )
}

function PackageRow({ pkg, compact }) {
  const { formatCurrency, formatDate } = usePreferences()
  const { tone, summary, next, overdueAmount } = packagePaymentState(pkg)
  const t = TONE[tone]
  const total = Number(pkg.totalAmount) || 0

  let headline, detail
  if (tone === 'paid') {
    headline = 'Fully paid'
    detail = 'Nothing to collect for this package.'
  } else if (tone === 'overdue') {
    headline = `Collect ${formatCurrency(overdueAmount)} now`
    detail = next ? `Installment ${next.installmentNumber} was due on ${formatDate(next.dueDate)}. ${formatCurrency(summary.remaining)} left in total.` : `${formatCurrency(summary.remaining)} left in total.`
  } else {
    headline = `${formatCurrency(summary.remaining)} left to pay`
    detail = next ? `Next ${formatCurrency(next.dueAmount)} is due on ${formatDate(next.dueDate)}.` : ''
  }

  return (
    <div className={`rounded-xl border px-4 py-3 ${t.box}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">📦 {pkg.name || 'Package'}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {[
              pkg.startDate && `Started ${formatDate(pkg.startDate)}`,
              pkg.sessionCount ? `${pkg.sessionCount} sessions` : null,
              `${formatCurrency(summary.paidTotal)} of ${formatCurrency(total)} paid`,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        {tone !== 'paid' && (
          <Link href={`/packages?package=${pkg.id}`}
            className="flex-shrink-0 text-xs font-semibold px-3 py-1.5 rounded-lg bg-primary-600 hover:bg-primary-700 text-white transition-colors">
            Collect payment
          </Link>
        )}
      </div>
      <p className={`mt-2 text-sm font-bold ${t.text}`}>{tone === 'paid' ? '✓ ' : ''}{headline}</p>
      {detail && <p className="text-xs text-gray-600 dark:text-gray-300">{detail}</p>}
      {!compact && <div className="mt-2"><PackageProgress paidTotal={summary.paidTotal} totalAmount={total} compact/></div>}
    </div>
  )
}

// Package status card for a patient. Renders nothing when they have no package.
// compact = Record Visit banner (no progress bar, no heading).
export function PatientPackageStatus({ patientId, packages: given, compact = false }) {
  const { packages: loaded } = usePatientPackagesFor(given ? null : patientId)
  const list = relevantPackages(given ?? loaded)
  if (!list.length) return null
  // Unpaid first, overdue before due
  const order = { overdue: 0, due: 1, paid: 2 }
  const sorted = [...list].sort((a, b) => order[packagePaymentState(a).tone] - order[packagePaymentState(b).tone])
  return (
    <div className="space-y-2">
      {!compact && (
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500">
          Package{sorted.length > 1 ? 's' : ''}
        </p>
      )}
      {sorted.map(pkg => <PackageRow key={pkg.id} pkg={pkg} compact={compact}/>)}
    </div>
  )
}
