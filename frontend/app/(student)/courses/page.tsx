'use client'

import { courseDuration } from '@/lib/course-duration'
import { useAuth } from '@/lib/auth-context'
import { useQuery } from '@tanstack/react-query'
import { showResults } from '@/components/ui/workspace-action'
import { useState, useEffect, useMemo } from 'react'
import CourseCover from '@/components/course/CourseCover';
import { useQueryClient } from '@tanstack/react-query'
import { prepareCourse } from '@/lib/course-load'
import Link from 'next/link'
import { useCourses } from '@/lib/hooks/useCourse'
import { coursesApi, categoriesApi, educationLevelsApi } from '@/lib/api'
import { CourseListItem, CourseFilters, LearningCategoryItem, EducationLevelItem } from '@/types'
import { Search, Filter, Star, Clock, Users, BookOpen, ChevronDown, Sparkles, Layers, GraduationCap, Globe, Cpu, TrendingUp, HeartHandshake } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState, ErrorState } from '@/components/ui/empty-state'

const SORT_OPTIONS = [
  { value: 'popularity', label: 'Phổ biến nhất' },
  { value: 'newest', label: 'Mới nhất' },
  { value: 'rating', label: 'Đánh giá cao nhất' },
]

const AUDIENCES = [
  { value: 'All', label: 'Tất cả đối tượng' },
  { value: 'Người mới bắt đầu', label: 'Người mới bắt đầu' },
  { value: 'Người tự học', label: 'Người tự học' },
  { value: 'Sinh viên', label: 'Sinh viên' },
  { value: 'Sinh viên năm 1 - 2', label: 'Sinh viên năm 1 - 2 (Đại cương)' },
  { value: 'Sinh viên năm 2 - 3', label: 'Sinh viên năm 2 - 3' },
  { value: 'Sinh viên năm cuối', label: 'Sinh viên năm cuối' },
  { value: 'Sinh viên năm 3 - 4', label: 'Sinh viên năm 3 - 4 (Chuyên ngành)' },
  { value: 'Sinh viên làm đồ án', label: 'Sinh viên làm đồ án tốt nghiệp' },
  { value: 'Giảng viên & Nghiên cứu sinh', label: 'Giảng viên & Nghiên cứu sinh' },
]

const levelNames: Record<string, string> = { SELF_LEARNING: 'Tự học', UNIVERSITY: 'Đại học' }

const levelBadgeVariant = {
  beginner: 'success',
  intermediate: 'warning',
  advanced: 'destructive',
} as const

function CourseCard({
  course,
  membership,
}: {
  course: CourseListItem
  membership?: 'enrolled' | 'pending'
}) {
  const courseCache = useQueryClient()
  const levelLabel =
    course.level === 'beginner'
      ? 'Cơ bản'
      : course.level === 'intermediate'
      ? 'Trung cấp'
      : course.level === 'advanced'
      ? 'Nâng cao'
      : 'Đa trình độ'

  return (
    <Link onPointerDown={() => { if (membership === 'enrolled') prepareCourse(courseCache, String(course.slug || course.id)) }}
      href={`/courses/${course.slug || course.id}`} className="soft-enter group block h-full min-w-0">
      <Card className="flex h-full flex-col overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-md border border-border">
        <div className="relative m-2 mb-0 aspect-video overflow-hidden rounded-lg bg-muted">
          <CourseCover
            src={course.thumbnail}
            alt={course.title}
            fill
            unoptimized
            className="object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute left-3 top-3 flex flex-wrap gap-1.5 max-w-[calc(100%-7rem)]">
            <Badge variant={levelBadgeVariant[course.level as keyof typeof levelBadgeVariant] ?? 'secondary'} className="text-xs font-semibold shadow-sm">
              {course.gradeLabel || levelLabel}
            </Badge>
            {course.educationLevelName && (
              <Badge variant="outline" className="max-w-full bg-card/95 text-foreground text-xs font-medium backdrop-blur-xs shadow-sm">
                <span className="truncate">{levelNames[course.educationLevelName] ?? course.educationLevelName}</span>
              </Badge>
            )}
          </div>
          {(course.isEnrolled || membership) && (
            <div className="absolute right-3 top-3">
              <Badge variant="default" className="text-xs font-semibold shadow">
                {membership === 'pending' ? 'Chờ duyệt' : 'Đã ghi danh'}
              </Badge>
            </div>
          )}
        </div>

        <CardContent className="flex flex-1 flex-col justify-between p-4">
          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2 text-xs font-semibold text-brand-600 dark:text-brand-300">
              <span className="truncate">{course.categoryName || course.category?.name || 'Đa lĩnh vực'}</span>
              {course.targetAudience && (
                <span className="text-xs text-muted-foreground font-normal">{course.targetAudience}</span>
              )}
            </div>
            <h3 className="mb-2 line-clamp-2 text-base font-bold leading-snug text-foreground transition-colors group-hover:text-primary">
              {course.title}
            </h3>
            <p className="mb-3 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
              {course.shortDescription || course.description}
            </p>
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3 border-t border-border pt-2 text-xs text-muted-foreground">
              <span className="flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-muted-foreground/70" />
                {courseDuration(course.duration)}
              </span>
              <span className="flex items-center gap-1">
                <BookOpen className="h-3.5 w-3.5 text-muted-foreground/70" />
                {course.totalLessons ?? 0} bài học
              </span>
              <span className="flex items-center gap-1">
                <Users className="h-3.5 w-3.5 text-muted-foreground/70" />
                {course.totalStudents ? course.totalStudents.toLocaleString() : '0'} học viên
              </span>
              {course.rating ? (
                <span
                  className="flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-300"
                  title={`${course.totalReviews ?? 0} lượt đánh giá`}
                >
                  <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                  {course.rating.toFixed(1)}
                  <span className="font-normal text-muted-foreground">
                    ({course.totalReviews ?? 0})
                  </span>
                </span>
              ) : null}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <span className="text-sm font-semibold text-primary">
                  Xem khóa học →
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="max-w-[120px] truncate text-xs font-medium text-foreground/70" title={course.instructor?.fullName || 'Giảng viên'}>
                  {course.instructor?.fullName || 'Giảng viên'}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </Link>
  )
}

export default function CoursesPage() {
  const [filters, setFilters] = useState<CourseFilters>({
    page: 1,
    limit: 12,
    sortBy: 'popularity',
  })
  const [search, setSearch] = useState('')
  const [instructorId, setInstructorId] = useState<number>()
  const [selectedCategory, setSelectedCategory] = useState<number | 'All'>('All')
  const [selectedLevelId, setSelectedLevelId] = useState<number | 'All'>('All')
  const [selectedAudience, setSelectedAudience] = useState<string>('All')

  const [term, setTerm] = useState('')
  const categoryQuery = useQuery({
    queryKey: ['discovery', 'categories'],
    queryFn: async (): Promise<LearningCategoryItem[]> => (await categoriesApi.getTree()).data.data.tree,
  })
  const levelQuery = useQuery({
    queryKey: ['discovery', 'levels'],
    queryFn: async (): Promise<EducationLevelItem[]> => (await educationLevelsApi.getAll()).data.data,
  })
  const categories = useMemo(() => {
    const flatten = (items: LearningCategoryItem[], depth = 0): LearningCategoryItem[] =>
      items.flatMap(item => [{ ...item, name: '— '.repeat(depth) + item.name }, ...flatten(item.children ?? [], depth + 1)])
    return flatten(categoryQuery.data ?? [])
  }, [categoryQuery.data])
  const educationLevels = levelQuery.data ?? []

  const [filtersReady, setFiltersReady] = useState(false)
  useEffect(() => {
    // Nhận bộ lọc từ URL để link sâu từ trang chủ hoạt động: /courses?category_id=…
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const owner = Number(params.get('instructor_id'))
    if (Number.isInteger(owner) && owner > 0 && owner <= 2147483647) setInstructorId(owner)
    const categoryId = Number(params.get('category_id'))
    if (Number.isFinite(categoryId) && categoryId > 0) setSelectedCategory(categoryId)
    const levelId = Number(params.get('education_level_id'))
    if (Number.isFinite(levelId) && levelId > 0) setSelectedLevelId(levelId)
    const keyword = params.get('search')
    if (keyword) { setSearch(keyword); setTerm(keyword) }
    const audience = params.get('target_audience')
    if (audience && AUDIENCES.some(item => item.value === audience)) setSelectedAudience(audience)
    const page = Number(params.get('page'))
    const sort = SORT_OPTIONS.find(item => item.value === params.get('sortBy'))
    setFilters(prev => ({ ...prev, page: Number.isSafeInteger(page) && page > 0 ? page : 1,
      sortBy: (sort?.value ?? 'popularity') as CourseFilters['sortBy'] }))
    setFiltersReady(true)
  }, [])

  useEffect(() => {
    if (!filtersReady) return
    const url = new URL(window.location.href)
    const values = {
      search, instructor_id: instructorId, category_id: selectedCategory, education_level_id: selectedLevelId,
      target_audience: selectedAudience, sortBy: filters.sortBy === 'popularity' ? '' : filters.sortBy,
      page: filters.page === 1 ? '' : filters.page,
    }
    for (const [key, value] of Object.entries(values)) {
      if (!value || (key !== 'search' && value === 'All')) url.searchParams.delete(key)
      else url.searchParams.set(key, String(value))
    }
    if (url.href !== window.location.href) window.history.replaceState(null, '', url)
  }, [filtersReady, search, instructorId, selectedCategory, selectedLevelId, selectedAudience, filters.page, filters.sortBy])

  const { data, isLoading: catalogLoading, isPlaceholderData, error, refetch } = useCourses({
    ...filters,
    search: search || undefined,
    instructor_id: instructorId,
    category_id: selectedCategory !== 'All' ? selectedCategory : undefined,
    education_level_id: selectedLevelId !== 'All' ? selectedLevelId : undefined,
    target_audience: selectedAudience !== 'All' ? selectedAudience : undefined,
  }, filtersReady)

  const [composing, setComposing] = useState(false)
  useEffect(() => {
    if (!filtersReady || composing || term.trim() === search) return
    const timer = window.setTimeout(() => {
      setSearch(term.trim())
      setFilters(prev => ({ ...prev, page: 1 }))
    }, 320)
    return () => window.clearTimeout(timer)
  }, [term, search, filtersReady, composing])
  const isLoading = !filtersReady || catalogLoading
  const courses: CourseListItem[] = data?.data ?? []
  const total: number = data?.total ?? courses.length

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setSearch(term.trim())
    setFilters((prev) => ({ ...prev, page: 1 }))
  }

  const { user: currentUser } = useAuth()
  const pageIds = courses.map(item => String(item.id))
  const enrolled = useQuery({
    queryKey: ['discovery', 'enrolled', currentUser?.id, pageIds],
    enabled: currentUser?.role === 'student' && pageIds.length > 0,
    staleTime: 0, refetchOnWindowFocus: true,
    queryFn: async ({signal}) => (await coursesApi.membership(pageIds, signal)).data.data,
  })
  const hasFilters = instructorId || (filters.page ?? 1) > 1 || search || selectedCategory !== 'All' || selectedLevelId !== 'All' || selectedAudience !== 'All' || filters.sortBy !== 'popularity'
  function resetFilters() {
    setInstructorId(undefined)
    setSearch(''); setTerm(''); setSelectedCategory('All'); setSelectedLevelId('All'); setSelectedAudience('All')
    setFilters({ page: 1, limit: 12, sortBy: 'popularity' })
  }
  const pageSize = filters.limit ?? 12;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = filters.page ?? 1;

  return (
    <div className="pb-28 md:pb-12 font-sans">
      {/* Header */}
      <div className="hero-surface relative isolate overflow-hidden border-b border-border">
        <div className="relative mx-auto max-w-7xl px-4 py-7 sm:px-6">
          <div aria-hidden className="absolute inset-y-2 right-6 -z-10 hidden w-[23%] bg-[url(/book-orbit.svg)] bg-contain bg-center bg-no-repeat xl:block"/>
          <div className="flex items-center gap-2 mb-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 border border-brand-200 dark:border-brand-800">
              <Sparkles className="w-3.5 h-3.5 text-brand-600 dark:text-brand-300" /> Danh mục đào tạo
            </span>
          </div>
          <h1 className="mb-2 text-2xl font-bold text-foreground tracking-tight sm:text-3xl">Khám phá khóa học</h1>
          <p className="text-sm text-muted-foreground max-w-2xl leading-relaxed">
            Tìm theo tên, giảng viên hoặc chọn lĩnh vực phù hợp với mục tiêu học tập của bạn.
          </p>

          {instructorId && <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-md bg-muted px-3 py-1.5 font-medium">
              Giảng viên · {courses.find(c => Number(c.instructor?.id) === instructorId)?.instructor.fullName || `#${instructorId}`}
            </span>
            <button type="button" className="text-primary underline underline-offset-2" onClick={() => {
              setInstructorId(undefined)
              setFilters(prev => ({ ...prev, page: 1 }))
            }}>Bỏ lọc giảng viên</button>
          </div>}

          {/* Search Bar */}
          <form onSubmit={handleSearch} className="mt-5 flex max-w-3xl gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-4 top-1/2 hidden sm:block h-5 w-5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search" aria-label="Tìm khóa học" maxLength={150}
                onCompositionStart={()=>setComposing(true)} onCompositionEnd={()=>setComposing(false)}
                value={term}
                onChange={e => {
                  setTerm(e.target.value)
                  if (!e.target.value) { setSearch(''); setFilters(prev => ({ ...prev, page: 1 })) }
                }}
                placeholder="Tên khóa học hoặc giảng viên"
                className="h-11 sm:pl-11 text-sm bg-card"
              />
            </div>
            <Button type="submit" size="default" aria-label="Tìm kiếm" className="text-sm font-semibold h-11 px-4 sm:px-6">
              <span className="hidden sm:inline">Tìm kiếm</span><Search className="sm:hidden"/>
            </Button>
          </form>


        </div>
      </div>

      <div className="mx-auto grid max-w-[1440px] items-start gap-5 px-4 py-6 sm:px-6 grid-cols-1">
        <section tabIndex={-1} id="search-results" aria-label="Kết quả tìm kiếm" className="min-w-0">
        {/* Sub-Filters: Cấp học, Đối tượng, Sắp xếp */}
        <div className="studio-panel mb-4 grid grid-cols-2 items-end gap-2 rounded-xl border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4 sm:gap-3">
          <div className="contents">
            <label className="grid min-w-0 gap-1.5 text-xs font-medium text-muted-foreground">Lĩnh vực
            <select aria-label="Lĩnh vực" className="h-10 w-full min-w-0 truncate rounded-lg border border-input bg-background px-2 text-sm text-foreground"
              value={selectedCategory} onChange={event => {
                setSelectedCategory(event.target.value === 'All' ? 'All' : Number(event.target.value))
                setFilters(p => ({ ...p, page: 1 }))
              }}>
              <option value="All">Tất cả lĩnh vực</option>
              {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
            </select></label>
            <div className="grid min-w-0 gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Cấp học</span>
              <select
                aria-label="Cấp học" value={selectedLevelId}
                onChange={(e) => {
                  const val = e.target.value === 'All' ? 'All' : Number(e.target.value);
                  setSelectedLevelId(val);
                  setFilters(p => ({ ...p, page: 1 }));
                }}
                className="h-10 w-full min-w-0 truncate cursor-pointer rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground shadow-2xs outline-none focus:ring-1 focus:ring-brand-500"
              >
                <option value="All">Tất cả cấp học</option>
                {educationLevels.map((lvl) => (
                  <option key={lvl.id} value={lvl.id}>
                    {lvl.name} ({lvl.code})
                  </option>
                ))}
              </select>
            </div>

            {/* Đối tượng / Target Audience */}
            <div className="grid min-w-0 gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Đối tượng</span>
              <select
                aria-label="Đối tượng" value={selectedAudience}
                onChange={(e) => {
                  setSelectedAudience(e.target.value);
                  setFilters(p => ({ ...p, page: 1 }));
                }}
                className="h-10 w-full min-w-0 truncate cursor-pointer rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground shadow-2xs outline-none focus:ring-1 focus:ring-brand-500"
              >
                {AUDIENCES.map((aud) => (
                  <option key={aud.value} value={aud.value}>
                    {aud.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Sắp xếp */}
          <div className="grid min-w-0 gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Sắp xếp</span>
            <div className="relative">
              <select
                aria-label="Sắp xếp" value={filters.sortBy}
                onChange={(e) =>
                  setFilters((prev) => ({
                    ...prev,
                    sortBy: e.target.value as CourseFilters['sortBy'],
                    page: 1,
                  }))
                }
                className="h-10 w-full min-w-0 truncate cursor-pointer appearance-none rounded-lg border border-input bg-background px-3 py-1 pr-7 text-xs font-medium text-foreground shadow-2xs outline-none focus:ring-1 focus:ring-brand-500"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>
        </div>

        {hasFilters && <Button className="mb-3" variant="outline" size="sm" onClick={resetFilters}>Xóa bộ lọc</Button>}
        {(categoryQuery.isError || levelQuery.isError || enrolled.isError) && <p role="alert" className="mb-3 text-sm text-destructive">
          Chưa tải được {categoryQuery.isError ? 'lĩnh vực' : levelQuery.isError ? 'cấp học' : 'trạng thái ghi danh'}.
          <Button variant="link" onClick={() => {
            if (categoryQuery.isError) void categoryQuery.refetch()
            if (levelQuery.isError) void levelQuery.refetch()
            if (enrolled.isError) void enrolled.refetch()
          }}>Thử lại</Button>
        </p>}
        <div aria-live="polite" role="status" className="relative">
          {isPlaceholderData && <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden rounded-full bg-primary/15"><div className="progress-sweep"/><span className="sr-only">Đang cập nhật khóa học</span></div>}
        </div>
        {error ? (
          <ErrorState
            actionLabel="Thử lại" onAction={() => void refetch()} message="Không thể nạp dữ liệu khóa học. Vui lòng thử lại sau."
          />
        ) : isLoading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i} className="overflow-hidden p-4">
                <Skeleton className="h-40 w-full rounded-lg" />
                <div className="mt-3 space-y-2">
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-5 w-5/6" />
                  <Skeleton className="h-4 w-full" />
                </div>
              </Card>
            ))}
          </div>
        ) : courses.length === 0 ? (
          <EmptyState
            icon={<BookOpen className="h-8 w-8 text-muted-foreground" />}
            title="Không tìm thấy khóa học phù hợp"
            description="Hãy thử chọn danh mục hoặc cấp học khác, hoặc thay đổi từ khóa tìm kiếm."
            className="py-16"
          />
        ) : (
          <div aria-busy={isPlaceholderData} className="transition-opacity aria-busy:opacity-60">
            <div className="mb-4 flex items-center justify-between text-xs font-medium text-muted-foreground">
              <span role="status">{isPlaceholderData ? 'Đang cập nhật…' : 'Hiển thị '+courses.length+' khóa học trong '+total+' kết quả'}</span>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {courses.map((course) => (
                <CourseCard
                  key={course.id}
                  course={course}
                  membership={enrolled.data?.[String(course.id)]}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <nav
                aria-label="Phân trang khóa học"
                className="mt-8 flex items-center justify-center gap-2"
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPlaceholderData || currentPage <= 1}
                  onClick={() => { showResults('search-results'); setFilters((prev) => ({ ...prev, page: currentPage - 1 })) }}
                >
                  Trang trước
                </Button>
                <span className="px-2 text-xs font-semibold text-muted-foreground">
                  Trang {currentPage}/{totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isPlaceholderData || currentPage >= totalPages}
                  onClick={() => { showResults('search-results'); setFilters((prev) => ({ ...prev, page: currentPage + 1 })) }}
                >
                  Trang sau
                </Button>
              </nav>
            )}
          </div>
        )}
        </section>
      </div>
    </div>
  )
}
