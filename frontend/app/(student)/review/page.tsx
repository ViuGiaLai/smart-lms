'use client'

import { useRoleGuard } from '@/lib/hooks/useRoleGuard'
import { CardLibrary } from '@/components/course/CardLibrary'
import { PageSkeleton } from '@/components/ui/page-skeleton'

export default function ReviewPage() {
  const {isAuthorized, user} = useRoleGuard(['student','instructor'])
  return isAuthorized && user ? <CardLibrary key={user.id} uid={String(user.id)} student={user.role==='student'}/> : <PageSkeleton/>
}
