// Kept outside app/expenses/page.jsx so other pages (e.g. Reports) can use the
// list without pulling the whole Expenses page into their bundle.
export const EXPENSE_CATEGORIES = [
  { value: 'rent',      label: 'Rent / Lease' },
  { value: 'utilities', label: 'Utilities / Bills' },
  { value: 'salaries',  label: 'Salaries / Staff' },
  { value: 'supplies',  label: 'Medical Supplies' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'marketing', label: 'Marketing' },
  { value: 'other',     label: 'Other' },
]
