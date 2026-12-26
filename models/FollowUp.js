let _counter = 0
function uid() {
  return `${Date.now().toString(36)}-${(++_counter).toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

export function createFollowUp(data = {}) {
  const now = new Date().toISOString()
  return {
    id:          data.id ?? uid(),
    doctorId:    data.doctorId ?? '',
    patientId:   data.patientId ?? '',
    patientName: data.patientName ?? '',
    phone:       data.phone ?? '',
    dueDate:     data.dueDate ?? '',        // YYYY-MM-DD
    dueTime:     data.dueTime ?? '',        // HH:MM, optional
    note:        data.note ?? '',
    status:      data.status ?? 'pending',  // 'pending' | 'done'
    visitId:     data.visitId ?? null,
    notificationId: data.notificationId ?? null,
    createdAt:   data.createdAt ?? now,
    updatedAt:   now,
  }
}
