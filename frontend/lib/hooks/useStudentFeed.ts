'use client'

import { useEffect, useState } from 'react'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

type FeedPage<Item> = {
  data: Item[]
  nextOffset: number | null
  courses?: {id: string; title: string}[]
  total?: number
  passed?: number
  summary?: {total: number; graded: number; average: number | null; best: number | null; passRate: number | null}
}

export function useStudentFeed<Item>(feed: 'quizzes' | 'assignments' | 'results', options: {
  search?: string; course?: string; state?: string; quiz?: string
}) {
  const { user } = useAuth()
  const keyword = (options.search || '').trim()
  const [q, setQ] = useState(keyword)
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(keyword), 250)
    return () => window.clearTimeout(timer)
  }, [keyword])
  const params = {q: q || undefined, state: options.state, quiz_id: options.quiz || undefined,
    course_id: options.course === 'all' ? undefined : options.course}
  const query = useInfiniteQuery({
    queryKey: ['student', user?.id, feed, params],
    enabled: user?.role === 'student', initialPageParam: 0, staleTime: 0,
    refetchOnWindowFocus: true, placeholderData: keepPreviousData,
    queryFn: async ({pageParam, signal}) => (await api.get<FeedPage<Item>>('/api/v1/student/' + feed,
      {params: {...params, offset: pageParam}, signal})).data,
    getNextPageParam: page => page.nextOffset,
  })
  return {
    ...query, first: query.data?.pages[0],
    rows: query.data?.pages.flatMap(page => page.data) ?? [],
    updating: keyword !== q || query.isPlaceholderData,
    problem: query.isError ? 'Không tải được dữ liệu. Kiểm tra kết nối và thử lại.' : '',
  }
}
