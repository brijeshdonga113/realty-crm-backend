'use client'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/context/AuthContext'

// Redirects a receptionist/staff account away from a module page they
// haven't been granted access to (Inventory/Billing/Packages/Expenses/Reports).
// Doctors always pass. Call at the top of a page component:
//   useRequireModuleAccess('inventory')
export function useRequireModuleAccess(moduleKey) {
  const router = useRouter()
  const { doctor, isReceptionist, authVerified } = useAuth()

  useEffect(() => {
    // Wait for the verified profile: the cached session may carry stale
    // permissions (e.g. access granted since the last visit).
    if (!authVerified) return
    if (isReceptionist && doctor?.permissions?.[moduleKey] !== true) {
      router.replace('/dashboard')
    }
  }, [doctor, isReceptionist, authVerified, moduleKey, router])
}
