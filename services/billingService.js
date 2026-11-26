import { dataStore } from '@/lib/dataStore'
import { createInvoice, createLineItem, calculateInvoiceTotals } from '@/models/Invoice'
import { inventoryService } from './inventoryService'
import { patientService } from './patientService'

const COLLECTION = 'invoices'
const COUNTER_KEY = 'invoiceCounter'

async function nextInvoiceNumber() {
  const year    = new Date().getFullYear()
  const current = (await dataStore.getMeta(COUNTER_KEY)) ?? 0
  const next    = current + 1
  await dataStore.setMeta(COUNTER_KEY, next)
  return `INV-${year}-${String(next).padStart(4, '0')}`
}

export const billingService = {
  async getAll() {
    const invoices = await dataStore.getAll(COLLECTION)
    return invoices.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  },

  async getById(id) {
    return dataStore.getById(COLLECTION, id)
  },

  async getForPatient(patientId) {
    return dataStore.getWhere(COLLECTION, 'patientId', '==', patientId)
  },

  async create(data) {
    // Counter wrapped in try/catch so a Firestore meta permission error never blocks invoice creation
    let invoiceNumber = data.invoiceNumber ?? null
    try {
      invoiceNumber = await nextInvoiceNumber()
    } catch {
      const year = new Date().getFullYear()
      invoiceNumber = `INV-${year}-${Date.now().toString().slice(-5)}`
    }

    // Auto-attach createdBy from session if caller didn't supply it
    let createdBy = data.createdBy ?? null
    if (!createdBy) {
      try {
        const session = JSON.parse(localStorage.getItem('clinic_crm_doctor') ?? 'null')
        if (session?._role === 'receptionist') {
          createdBy = { role: 'receptionist', name: session._receptionistName ?? '', uid: session._receptionistUid ?? '' }
        } else if (session?.id) {
          createdBy = { role: 'doctor', name: `Dr. ${session.firstName ?? ''} ${session.lastName ?? ''}`.trim(), uid: session.id }
        }
      } catch {}
    }

    // Visit-created invoices used to omit patientPhone, which hid the WhatsApp
    // action on the billing list. Fill it from the patient record when missing.
    let patientPhone = data.patientPhone ?? ''
    if (!patientPhone && data.patientId) {
      try {
        const p = await patientService.getById(data.patientId)
        patientPhone = p?.phone ?? ''
      } catch {}
    }

    const invoice = createInvoice({ ...data, invoiceNumber, createdBy, patientPhone })
    const saved = await dataStore.create(COLLECTION, invoice)

    // Update stock here, not in each page, so every way of creating a bill
    // (New Bill, Record Visit, …) keeps inventory in sync. Failures are logged
    // and never block the bill itself.
    try { await inventoryService.applyInvoiceLines(invoice.lineItems, 1) } catch (e) { console.error(e) }

    return saved
  },

  async createFromPackagePayment(pkg, payment) {
    const amount = Number(payment.amount) || 0
    const method = payment.paymentMethod === 'cheque' ? 'bank_transfer' : (payment.paymentMethod || 'cash')
    const description = payment.installmentId
      ? `${pkg.name} — installment payment`
      : `${pkg.name} — package payment`
    let collectedBy = ''
    try {
      const session = JSON.parse(localStorage.getItem('clinic_crm_doctor') ?? 'null')
      collectedBy = session?._role === 'receptionist' ? 'receptionist' : 'doctor'
    } catch {}
    return this.create({
      patientId:         pkg.patientId,
      patientName:       pkg.patientName,
      patientPhone:      pkg.patientPhone,
      issueDate:         payment.date || new Date().toISOString().slice(0, 10),
      status:            'paid',
      paymentMethod:     method,
      paymentDate:       payment.date || new Date().toISOString().slice(0, 10),
      collectedBy,
      lineItems:         [createLineItem({ description, quantity: 1, unitPrice: amount, itemType: 'package' })],
      source:            'package',
      packageId:         pkg.id,
      packageName:       pkg.name,
      packagePaymentId:  payment.id,
      notes:             payment.notes || '',
    })
  },

  async update(id, patch) {
    // Recalculate totals if lineItems changed
    if (patch.lineItems) {
      const { subtotal, taxAmount, total } = calculateInvoiceTotals(
        patch.lineItems,
        patch.taxRate,
        patch.discount ?? 0
      )
      patch = { ...patch, subtotal, taxAmount, total }
    }
    return dataStore.update(COLLECTION, id, patch)
  },

  async markPaid(id, paymentMethod, collectedBy = '') {
    const updated = await dataStore.update(COLLECTION, id, {
      status: 'paid',
      paymentMethod,
      collectedBy,
      paymentDate: new Date().toISOString().slice(0, 10),
    })

    return updated
  },

  async remove(id) {
    // Undo this invoice's stock effect (refund lines are reversed correctly too)
    try {
      const invoice = await dataStore.getById(COLLECTION, id)
      await inventoryService.applyInvoiceLines(invoice?.lineItems, -1)
    } catch {}
    return dataStore.remove(COLLECTION, id)
  },

  async getStats() {
    const all = await dataStore.getAll(COLLECTION)
    const paid    = all.filter(inv => inv.status === 'paid')
    const pending = all.filter(inv => ['draft', 'sent'].includes(inv.status))
    const overdue = all.filter(inv => inv.status === 'overdue')
    const totalRevenue  = paid.reduce((s, inv) => s + inv.total, 0)
    const pendingAmount = pending.reduce((s, inv) => s + inv.total, 0)
    const today = new Date().toISOString().slice(0, 10)
    const todayRevenue = paid
      .filter(inv => inv.issueDate === today)
      .reduce((s, inv) => s + inv.total, 0)
    return { total: all.length, paid: paid.length, pending: pending.length, overdue: overdue.length, totalRevenue, pendingAmount, todayRevenue }
  },

  async getMonthlyRevenue(months = 6) {
    const all = await dataStore.getAll(COLLECTION)
    const now  = new Date()
    const result = []

    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const label = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
      const prefix = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const revenue = all
        .filter(inv => inv.status === 'paid' && inv.issueDate?.startsWith(prefix))
        .reduce((s, inv) => s + inv.total, 0)
      result.push({ label, revenue })
    }
    return result
  },
}
