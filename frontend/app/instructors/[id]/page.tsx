'use client'

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useInfiniteQuery } from '@tanstack/react-query'
import { academicLabels } from '@/components/account/Profile'
import { PublicShell } from '@/components/layout/PublicShell'
import { UserAvatar } from '@/components/layout/AccountActions'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import api from '@/lib/api'

type PublicProfile = {
  name: string
  avatarUrl?: string
  bio?: string
  credentials: Partial<Record<keyof typeof academicLabels, string | null>>
  specializations: string[]
  courses: { id: number; slug: string; title: string }[]
}

export default function InstructorProfilePage() {
  const { id } = useParams<{ id: string }>()
  const query = useInfiniteQuery({
    queryKey: ['public-instructor', id],
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => (await api.get<{ data: PublicProfile; nextBefore: number | null }>(
      `/api/v1/public/instructors/${id}`, { params: { before: pageParam } },
    )).data,
    getNextPageParam: (page) => page.nextBefore,
    retry: false,
  })
  const profile = query.data?.pages[0]?.data
  const notPublic = (query.error as { response?: { status?: number } } | null)?.response?.status === 404
  return <PublicShell>
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8 sm:px-6">
      <Link href="/courses" className="text-sm font-medium text-primary underline">Khám phá khóa học</Link>
      {query.isPending && <p role="status">Đang tải hồ sơ giảng viên…</p>}
      {query.isError && <ErrorState message={notPublic ? 'Hồ sơ giảng viên chưa được công khai.' : 'Không tải được hồ sơ giảng viên.'}
        actionLabel={notPublic ? undefined : 'Thử lại'} onAction={notPublic ? undefined : () => void query.refetch()} />}
      {profile && <>
      <div className="grid items-start gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <section className="hero-surface space-y-4 rounded-xl border border-border bg-card p-5 sm:p-7">
          <div className="flex flex-col items-start gap-4">
            <UserAvatar user={{ id, name: profile.name, avatarUrl: profile.avatarUrl }} className="h-16 w-16" />
            <div><p className="text-sm text-muted-foreground">Giảng viên</p><h1 className="text-2xl font-semibold">{profile.name}</h1></div>
          </div>
          <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-1">{Object.entries(profile.credentials).map(([key, value]) => value &&
            <div key={key}><dt className="text-muted-foreground">{academicLabels[key as keyof typeof academicLabels]}</dt><dd>{value}</dd></div>)}</dl>
          {profile.specializations.length > 0 && <ul aria-label="Chuyên môn" className="flex flex-wrap gap-2">
            {profile.specializations.map((topic, index) => <li key={`${topic}-${index}`} className="rounded-md bg-muted px-2 py-1 text-sm">{topic}</li>)}
          </ul>}
          {profile.bio && <p className="whitespace-pre-wrap break-words text-sm">{profile.bio}</p>}
        </section>
        <section className="rounded-xl border border-border bg-card p-5 sm:p-7">
          <h2 className="mb-3 font-semibold">Khóa học công khai</h2>
          {profile.courses.length ? <ul className="divide-y divide-border">
            {query.data?.pages.flatMap((page) => page.data.courses).map((course) => <li key={course.id} className="py-2.5">
              <Link className="font-medium underline underline-offset-2" href={`/courses/${course.slug}`}>{course.title}</Link>
            </li>)}
          </ul> : <p className="text-sm text-muted-foreground">Chưa có khóa học công khai.</p>}
          {query.hasNextPage && <Button className="mt-3" variant="outline" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>Tải thêm</Button>}
        </section>
      </div>
      </>}
    </div>
  </PublicShell>
}
