import { dataStore } from '@/lib/dataStore'

const COLLECTION = 'inventory'

let _counter = 0
function uid() {
  return `${Date.now().toString(36)}-${(++_counter).toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function createInventoryItem(data = {}) {
  const now = new Date().toISOString()
  return {
    id:               data.id ?? uid(),
    name:             data.name ?? '',
    generic:          data.generic ?? '',
    potency:          data.potency ?? '',
    dosageForm:       data.dosageForm ?? '',
    category:         data.category ?? '',
    quantity:         Number(data.quantity) || 0,
    unit:             data.unit ?? '',
    mrp:          data.mrp          ?? '',
    billingPrice: data.billingPrice ?? '',
    expiry:       data.expiry       ?? '',
    batch:            data.batch ?? '',
    supplier:         data.supplier ?? '',
    lowStockThreshold: Number(data.lowStockThreshold) || 10,
    notes:            data.notes ?? '',
    customFields:     data.customFields ?? {},
    createdAt:        data.createdAt ?? now,
  }
}

// Stock change caused by one invoice line: sold medicine deducts its quantity;
// a negative unit price marks a refund/return line, which puts stock back.
export function invoiceLineStockEffect(li) {
  const qty = Number(li?.quantity) || 0
  if (!li?.inventoryItemId || qty <= 0) return 0
  return Number(li.unitPrice) < 0 ? +qty : -qty
}

export const inventoryService = {
  subscribe(cb) {
    return dataStore.subscribe(COLLECTION, items =>
      cb(items.sort((a, b) => a.name.localeCompare(b.name)))
    )
  },

  async create(data) {
    const item = createInventoryItem(data)
    return dataStore.create(COLLECTION, item)
  },

  async update(id, patch) {
    return dataStore.update(COLLECTION, id, patch)
  },

  async adjustQty(id, delta) {
    if (!id || !delta) return null
    return dataStore.adjustNumber(COLLECTION, id, 'quantity', delta, 0)
  },

  // Apply an invoice's line items to stock. sign = +1 when the invoice is
  // created (deduct sold items), -1 when it is deleted (undo that). Lines for
  // the same item are netted first so each item gets a single adjustment.
  async applyInvoiceLines(lineItems, sign = 1) {
    const deltas = new Map()
    for (const li of lineItems ?? []) {
      const d = invoiceLineStockEffect(li) * sign
      if (d) deltas.set(li.inventoryItemId, (deltas.get(li.inventoryItemId) ?? 0) + d)
    }
    const results = await Promise.allSettled(
      [...deltas].filter(([, d]) => d).map(([invId, d]) => this.adjustQty(invId, d))
    )
    results.forEach(r => { if (r.status === 'rejected') console.error('Inventory adjustment failed:', r.reason) })
  },

  async remove(id) {
    return dataStore.remove(COLLECTION, id)
  },

  async bulkCreate(items) {
    return Promise.all(items.map(item => this.create(item)))
  },
}
