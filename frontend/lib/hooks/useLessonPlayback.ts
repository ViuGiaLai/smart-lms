'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { coursesApi } from '@/lib/api'

type Sample = { percent: number; position: number }
type Checkpoint = { latest: Sample; saved?: Sample; inflight: boolean; last: number; flush: boolean }

export function useLessonPlayback(lessonId: string, enabled: boolean) {
  const cache = useQueryClient()
  const checkpoints = useRef(new Map<string,Checkpoint>())
  const [failed, setFailed] = useState<Record<string,boolean>>({})

  // Serialize writes for each lesson. A pause during a slow request must save the newer position last.
  const persist = useCallback(async function persist(id: string, force: boolean) {
    const row = checkpoints.current.get(id)
    if (!row || row.saved === row.latest) return
    if (row.inflight) {
      row.flush ||= force
      return
    }
    if (!force && Date.now() - row.last < 15000) return
    row.last = Date.now()
    row.inflight = true
    const point = row.latest
    try {
      await coursesApi.saveLessonProgress(id, point.percent, point.position)
      row.saved = point
      setFailed(old => old[id] ? {...old, [id]:false} : old)
      void cache.invalidateQueries({queryKey:['student'], refetchType:'none'})
    } catch {
      setFailed(old => ({...old, [id]:true}))
    } finally {
      row.inflight = false
      const again = row.flush && point !== row.latest
      row.flush = false
      if (again) void persist(id, true)
    }
  }, [cache])

  useEffect(() => {
    if (!enabled || !lessonId) return
    const flush = () => { void persist(lessonId, true) }
    const visibility = () => { if (document.hidden) flush() }
    const online = () => checkpoints.current.forEach((_,id) => void persist(id, true))
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('online', online)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('online', online)
      flush()
    }
  }, [enabled, lessonId, persist])

  function report(percent: number, position: number, paused = false) {
    if (!enabled || !lessonId || !Number.isFinite(position) || !Number.isFinite(percent) || position <= 0) return
    const row = checkpoints.current.get(lessonId)
    const sample = {percent: Math.min(99,Math.max(row?.latest.percent || 0, Math.round(percent))), position: Math.floor(position)}
    if (!row) checkpoints.current.set(lessonId, { latest: sample, inflight: false, last: 0, flush: false })
    else if (row.latest.position !== sample.position || row.latest.percent !== sample.percent) row.latest = sample
    void persist(lessonId, paused)
  }
  return {
    report, failed: failed[lessonId], retry: () => void persist(lessonId, true),
    position: (id: string) => checkpoints.current.get(id)?.latest.position,
    percent: (id: string) => checkpoints.current.get(id)?.latest.percent ?? 0,
  }
}
