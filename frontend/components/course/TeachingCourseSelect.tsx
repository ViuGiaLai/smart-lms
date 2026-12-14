'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fieldClass } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { instructorApi, coursesApi } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

export type CourseChoice = { id: string; title: string }
export type Curriculum = { lessons: { id: string; title: string; section_id?: number | null }[]; sections: { id: number; title: string }[] }

export function useTeachingCurriculum(courseId?: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['teaching-curriculum', user?.id, courseId],
    enabled: Boolean(user && courseId),
    queryFn: async () => (await coursesApi.getById(courseId!)).data.data as Curriculum,
  })
}

export function TeachingCourseSelect({ value, onChange }: { value?: CourseChoice; onChange: (course?: CourseChoice) => void }) {
  const { user } = useAuth()
  const [search, setSearch] = useState('')
  const [term, setTerm] = useState('')
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    const timer = setTimeout(() => { setTerm(search.trim()); setOffset(0) }, 250)
    return () => clearTimeout(timer)
  }, [search])
  const query = useQuery({
    queryKey: ['teaching-course-select', user?.id, term, offset],
    enabled: Boolean(user),
    queryFn: async () => (await instructorApi.getCourses({ q: term, offset, limit: 20 })).data as { data: CourseChoice[]; nextOffset: number | null },
  })
  const options = query.data?.data.filter((course) => course.id !== value?.id) ?? []
  return <div className="space-y-2">
    <input className={fieldClass} type="search" maxLength={100} value={search} onChange={(event) => setSearch(event.target.value)}
      aria-label="Tìm khóa học phụ trách" placeholder="Tìm khóa học phụ trách" />
    <label className="block space-y-1 text-sm font-medium">Khóa học
      <select className={fieldClass} value={value?.id ?? ''} onChange={(event) => onChange(options.find((course) => course.id === event.target.value))}>
        <option value="">Chọn khóa học</option>
        {value && <option value={value.id}>{value.title}</option>}
        {options.map((course) => <option key={course.id} value={course.id}>{course.title}</option>)}
      </select>
    </label>
    {query.isFetching && <p role="status" className="text-sm text-muted-foreground">Đang tải khóa học…</p>}
    {query.isError && <button type="button" className="text-sm underline" onClick={() => void query.refetch()}>Tải lại khóa học</button>}
    {(offset > 0 || query.data?.nextOffset != null) && <div className="flex gap-2">
      <Button type="button" size="sm" variant="outline" disabled={!offset || query.isFetching} onClick={() => setOffset(Math.max(0, offset - 20))}>Trước</Button>
      <Button type="button" size="sm" variant="outline" disabled={query.data?.nextOffset == null || query.isFetching}
        onClick={() => setOffset(query.data?.nextOffset ?? 0)}>Sau</Button>
    </div>}
  </div>
}
