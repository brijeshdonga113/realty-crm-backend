/**
 * Shared WhatsApp URL helpers.
 * Country code is read from the doctor's waTemplates profile setting,
 * falling back to the localStorage key (legacy) and then +91 (India).
 */

import { formatDate as fmtDateLib } from '@/lib/preferences'

function getCountryCode() {
  if (typeof window === 'undefined') return '91'
  try {
    // Primary: doctor profile stored in session cache
    const session = JSON.parse(localStorage.getItem('clinic_crm_doctor') || 'null')
    const fromProfile = session?.waTemplates?.countryCode
    if (fromProfile) return fromProfile.replace(/\D/g, '')
    // Legacy fallback
    const legacy = JSON.parse(localStorage.getItem('whatsapp_templates') || '{}')
    return (legacy.countryCode || '+91').replace(/\D/g, '')
  } catch {
    return '91'
  }
}

/**
 * Normalise a raw phone number into a full international number string
 * (digits only, no +). Uses the stored country code unless the number
 * already starts with a country code (i.e. is 11+ digits).
 */
export function formatWAPhone(phone) {
  if (!phone) return ''
  const digits = phone.replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return ''
  const cc = getCountryCode()
  if (digits.length <= 10) return `${cc}${digits}`
  return digits
}

/**
 * Encode message text for WhatsApp URLs.
 * Iterates by Unicode code point (for...of), so 4-byte emoji surrogate pairs
 * are never split. Each code point is then UTF-8 encoded byte-by-byte so that
 * emojis like 🙏 become %F0%9F%99%8F instead of the broken %EF%BF%BD.
 */
function encodeWAText(text) {
  const enc = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null
  let out = ''
  for (const char of text) {
    const cp = char.codePointAt(0)
    // RFC 3986 unreserved — pass through unchanged
    if ((cp >= 0x41 && cp <= 0x5A) ||
        (cp >= 0x61 && cp <= 0x7A) ||
        (cp >= 0x30 && cp <= 0x39) ||
        cp === 0x2D || cp === 0x5F || cp === 0x2E || cp === 0x7E) {
      out += char
      continue
    }
    if (enc) {
      // TextEncoder handles multi-byte chars and surrogate pairs correctly
      const bytes = enc.encode(char)
      for (const b of bytes) out += '%' + b.toString(16).toUpperCase().padStart(2, '0')
    } else {
      // Fallback for environments without TextEncoder
      out += encodeURIComponent(char)
    }
  }
  return out
}

/**
 * Build a wa.me URL. If no phone, opens WhatsApp Web compose with just the text.
 */
export function buildWAUrl(phone, text) {
  const full = formatWAPhone(phone)
  const encoded = text ? `?text=${encodeWAText(text)}` : ''
  return full ? `https://wa.me/${full}${encoded}` : `https://wa.me/${encoded}`
}

export const DEFAULT_INVOICE_WA_TEMPLATE =
  'Hello {name},\n\nYour invoice *{invoice}* dated {date} is ready.\n\n{items}\n\n*Total: {total}*\n\nThank you!'

export const DEFAULT_PACKAGE_WA_TEMPLATE =
  'Hello {name},\n\nThis is a reminder that installment #{installment} of your *{package}* package at {clinic} is due on *{date}*.\n\nAmount due: *{amount}*\nRemaining on package: *{remaining}*\n\nPlease contact us to complete the payment.\n\nThank you!'

/**
 * Fill a package-installment WhatsApp reminder. Uses the doctor's saved
 * package template when provided, otherwise the default reminder.
 */
export function buildPackageWhatsAppMessage(reminder, {
  template,
  clinicName,
  formatCurrency,
  formatDate,
} = {}) {
  const tmpl = (template && String(template).trim()) ? template : DEFAULT_PACKAGE_WA_TEMPLATE
  let days = '0'
  if (reminder?.dueDate) {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const target = new Date(`${String(reminder.dueDate).slice(0, 10)}T00:00:00`)
    days = String(Math.abs(Math.round((target - today) / 86400000)))
  }
  const amount = reminder?.dueAmount ?? reminder?.amount ?? 0
  const remaining = reminder?.remaining ?? 0
  return tmpl
    .replace(/\{name\}/g, reminder?.patientName || 'Patient')
    .replace(/\{clinic\}/g, clinicName || 'our clinic')
    .replace(/\{date\}/g, formatDate ? formatDate(reminder?.dueDate) : (reminder?.dueDate || ''))
    .replace(/\{days\}/g, days)
    .replace(/\{package\}/g, reminder?.packageName || 'package')
    .replace(/\{amount\}/g, formatCurrency ? formatCurrency(amount) : String(amount))
    .replace(/\{remaining\}/g, formatCurrency ? formatCurrency(remaining) : String(remaining))
    .replace(/\{installment\}/g, String(reminder?.installmentNumber ?? ''))
}

/**
 * Fill an invoice WhatsApp template. Uses the doctor's saved invoice template
 * when provided, otherwise the default billing message.
 */
export function buildInvoiceWhatsAppMessage(inv, {
  template,
  clinicName,
  formatCurrency,
  formatDate,
  statusLabel,
} = {}) {
  const items = (inv.lineItems ?? []).map(i => {
    const qty = i.quantity ?? 1
    const lineTotal = i.total != null ? Number(i.total) : qty * (Number(i.unitPrice) || 0)
    return `• ${i.description} x${qty} — ${formatCurrency(lineTotal)}`
  }).join('\n')

  const tmpl = (template && String(template).trim()) ? template : DEFAULT_INVOICE_WA_TEMPLATE
  return tmpl
    .replace(/\{name\}/g, inv.patientName || 'Patient')
    .replace(/\{clinic\}/g, clinicName || 'our clinic')
    .replace(/\{date\}/g, formatDate ? formatDate(inv.issueDate) : (inv.issueDate || ''))
    .replace(/\{invoice\}/g, inv.invoiceNumber || '')
    .replace(/\{items\}/g, items)
    .replace(/\{total\}/g, formatCurrency ? formatCurrency(inv.total ?? 0) : String(inv.total ?? 0))
    .replace(/\{status\}/g, statusLabel || inv.status || '')
}

function daysFromToday(dateStr) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const target = new Date(dateStr + 'T00:00:00')
  return Math.round((target - today) / 86400000)
}

/**
 * Follow-up reminder text for a patient, using the doctor's saved WhatsApp
 * templates (Settings → WhatsApp templates) with built-in defaults.
 * templateKey: 'followup' | 'tomorrow' | 'today' | 'missed'
 */
export function buildFollowUpWhatsAppMessage(entry, doctor, templateKey = 'followup') {
  const templates = doctor?.waTemplates ?? {}
  const defaults = {
    followup:   'Hello {name},\n\nThis is a reminder that your follow-up at {clinic} is scheduled on *{date}*.\n\nPlease let us know if you need to reschedule.\n\nThank you!',
    tomorrow:   'Hello {name},\n\nJust a reminder — your follow-up at {clinic} is *tomorrow, {date}*.\n\nWe look forward to seeing you!\n\nThank you!',
    today:      'Hello {name},\n\nYour follow-up at {clinic} is *today*. Please visit us at your earliest convenience.\n\nThank you!',
    missed:     'Hello {name},\n\nWe noticed your follow-up scheduled on *{date}* was {days} day(s) ago. Please visit us at {clinic} soon.\n\nYour health is our priority. Thank you!',
  }
  const tmpl = templates[templateKey]?.template || defaults[templateKey] || defaults.followup
  const date = entry.dueDate || entry.followUpDate || ''
  return tmpl
    .replace(/\{name\}/g,   entry.patientName || 'Patient')
    .replace(/\{clinic\}/g, doctor?.clinicName || 'our clinic')
    .replace(/\{date\}/g,   fmtDateLib(date, templates.dateFormat || 'DD/MM/YYYY'))
    .replace(/\{time\}/g,   entry.dueTime || '')
    .replace(/\{days\}/g,   String(Math.abs(daysFromToday(date))))
}
