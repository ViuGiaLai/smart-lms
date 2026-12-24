import type { QueryClient } from '@tanstack/react-query'
import api, { adminApi, coursesApi, instructorApi, studentApi } from './api'

// This client belongs to one authenticated account/role (SessionBoundary).
// Cache response bodies only. Never prefetch writes or auto-generated AI results.
export const menuReads = {
  stats: () => adminApi.getStats(),
  ai: () => adminApi.getAIMonitoring(),
  submissions: () => instructorApi.getSubmissions(),
  bank: () => instructorApi.getQuizzes(),
  options: () => instructorApi.courseOptions(),
}

export function readMenu(client: QueryClient, key: keyof typeof menuReads, refresh = false) {
  return client.fetchQuery({
    queryKey: ['menu', key], retry: false, staleTime: refresh ? 0 : 10_000,
    queryFn: async () => (await menuReads[key]()).data,
  })
}

export function prepareMenu(client: QueryClient, role: string, id: string, href: string) {
  const warm = (queryKey: unknown[], queryFn: () => Promise<unknown>) =>
    void client.prefetchQuery({ queryKey, queryFn, staleTime: 10_000, retry: false })
  const read = (key: keyof typeof menuReads) => void readMenu(client, key).catch(() => undefined)
  if (href === '/classes' || (href === '/resource-library' && role !== 'student')) {
    const classes = href === '/classes'
    void client.prefetchInfiniteQuery({
      queryKey: classes ? ['classes', id] : ['library', id, '', ''],
      initialPageParam: null as number | null, retry: false,
      queryFn: async ({ pageParam }) => (await api.get(classes ? '/api/v1/classes' : '/api/v1/library',
        { params: { before: pageParam } })).data,
      getNextPageParam: (page: { nextBefore: number | null }) => page.nextBefore,
    })
  }
  if (href === '/calendar') {
    const start = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 7) + '-01'
    const next = new Date(start)
    next.setUTCMonth(next.getUTCMonth() + 1)
    const end = next.toISOString().slice(0, 10)
    warm(['calendar', id, start], async () => (await api.get('/api/v1/calendar', { params: { start, end } })).data.data)
  }
  if (role === 'admin') {
    if (href === '/admin-dashboard') read('stats')
    if (href === '/admin-dashboard?tab=ai') read('ai')
  }
  if (role === 'instructor') {
    if (href === '/instructor/results') read('submissions')
    if (href === '/quiz/bank') read('bank')
    if (href === '/instructor/analytics') read('options')
    if (href === '/instructor-dashboard') {
      warm(['instructor-dashboard-stats', id], async () => (await instructorApi.getDashboardStats()).data.data)
      warm(['instructor-dashboard-courses', id, 'latest'], async () => (await instructorApi.getCourses({ order: 'created', limit: 4 })).data)
    }
    if (href === '/instructor/courses') {
      warm(['instructor-dashboard-courses', id, '', '', '', '', 'created', 0],
        async () => (await instructorApi.getCourses({ q: '', order: 'created', offset: 0, limit: 12 })).data)
    }
  }
  if (role === 'student') {
    const dashboard = ['/dashboard', '/dashboard#ai-tutor', '/progress'].includes(href)
    if (dashboard || href === '/my-courses') {
      warm(['student', id, 'enrolled-dashboard'], async () => (await coursesApi.getEnrolled()).data)
    }
    if (dashboard) {
      warm(['student', id, 'dashboard'], async () => (await studentApi.getDashboardStats()).data.data)
      warm(['student', id, 'mastery'], async () => (await studentApi.getMastery()).data.data)
    }
  }
}
