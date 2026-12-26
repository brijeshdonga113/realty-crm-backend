'use client'
import { useState, useEffect, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { PatientForm } from '@/components/patients/PatientForm'
import { usePatients } from '@/hooks/usePatients'
import { patientService } from '@/services/patientService'
import { useAuth } from '@/context/AuthContext'

function NewCaseForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { doctor } = useAuth()
  const { add, patients, loading, error, fromCache } = usePatients({ sorted: false })
  const [numberPreview, setNumberPreview] = useState(null)

  useEffect(() => {
    if (doctor?.viewOnly) router.replace('/patients')
  }, [doctor?.viewOnly, router])

  useEffect(() => {
    if (!doctor?.id) return
    let active = true
    setNumberPreview(null)
    patientService.peekNextPatientNumber().then(n => {
      if (active) setNumberPreview(n)
    }).catch(() => {})
    return () => { active = false }
  }, [doctor?.id])

  const [firstName, ...rest] = (searchParams.get('name') || '').trim().split(/\s+/)
  const phone = searchParams.get('phone') || ''
  if (doctor?.viewOnly) return null
  return (
    <PatientForm key={doctor?.id} initial={{ firstName, lastName: rest.join(' '), phone }}
      patients={patients} numberPreview={numberPreview} checking={loading || fromCache}
      checkError={error} onSave={add}/>
  )
}

export default function NewPatientPage() {
  return <Suspense><NewCaseForm /></Suspense>
}
