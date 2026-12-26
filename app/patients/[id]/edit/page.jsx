'use client'
import { useParams } from 'next/navigation'
import { AppLayout } from '@/components/layout/AppLayout'
import { PatientForm } from '@/components/patients/PatientForm'
import { usePatient } from '@/hooks/usePatients'

export default function EditPatientPage() {
  const { id } = useParams()
  const { patient, loading, error, update } = usePatient(id)
  if (loading || !patient) return (
    <AppLayout title="Edit Patient">
      <p className="text-center py-20 text-gray-500 text-sm">
        {loading ? 'Loading…' : error ? 'Could not load this patient.' : 'Patient not found.'}
      </p>
    </AppLayout>
  )
  return <PatientForm key={patient.id} patient={patient} onSave={update}/>
}
