import type { QueryClient } from '@tanstack/react-query'
import { coursesApi } from './api'

// QueryClient is recreated on every account/role change in providers.tsx.
// Store only the response body, never Axios request headers or credentials.
export async function loadCourse(client: QueryClient, id: string) {
  const numeric = /^\d+$/.test(id)
  const key = ['courses', 'detail', id]
  const body = await client.fetchQuery({
    queryKey: key,
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
    queryFn: async () => (await (numeric ? coursesApi.getById(id) : coursesApi.getBySlug(id))).data,
  })
  const course = body?.data
  if (course && !numeric && course.canAccessLessons) {
    client.setQueryData(['courses', 'detail', String(course.id)], body, {
      updatedAt: client.getQueryState(key)?.dataUpdatedAt,
    })
  }
  // A locked preview is never enough to enter the learning room.
  if (!course?.canAccessLessons) void client.invalidateQueries({ queryKey: key, exact: true })
  return body
}

export function loadProgress(client: QueryClient, id: string) {
  return client.fetchQuery({
    queryKey: ['courses', 'progress', id],
    queryFn: async () => (await coursesApi.getProgress(id)).data,
    staleTime: 3_000,
    gcTime: 5_000,
    retry: false,
  })
}

// Start on deliberate navigation, not when a grid of cards becomes visible.
export function prepareCourse(client: QueryClient, id: string, learn = false) {
  void loadCourse(client, id).catch(() => undefined)
  if (learn) void loadProgress(client, id).catch(() => undefined)
}
