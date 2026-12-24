'use client'

import React, { createContext, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowLeftRight, Expand, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { coursesApi } from '@/lib/api'
import { useLessonPlayback } from '@/lib/hooks/useLessonPlayback'
import dynamic from 'next/dynamic'
import { clock } from './video-study'

const VideoPlayer = dynamic(() => import('./VideoPlayer'), {ssr:false})

type PlayerProps = React.ComponentProps<typeof VideoPlayer>
type Source = {
  lessonId: string
  courseId: string
  courseTitle: string
  videoId: string
  student: boolean
  completed: boolean
  player: PlayerProps
  sync: (position: number, duration: number, playing: boolean) => void
}
type Mount = {
  slot: HTMLDivElement
  source: React.MutableRefObject<Source>
}
type Media = {
  key: string
  info: Omit<Source, 'player' | 'sync'>
  url: string
  title: string
  start: number
  started: boolean
  mount: Mount | null
  seek?: PlayerProps['seekRequest']
  pause?: number
  languageTools?: PlayerProps['languageTools']
}
type Control = {
  attach: (m: Mount) => void
  detach: (m: Mount) => void
  command: (m: Mount) => void
  clear: () => void
}
const ControlContext = createContext<Control | null>(null)
type Active = {courseId:string; lessonId:string; title:string; position:number; playing:boolean}
const ActiveContext = createContext<Active | null>(null)
export const useActiveVideo = () => useContext(ActiveContext)
export const useVideoControl = () => useContext(ControlContext)

// Keep one iframe in a stable DOM parent. Moving an iframe into a portal on
// navigation would reload YouTube and lose playback, speed and captions.
export function StudyPlayerProvider({children}: {children: React.ReactNode}) {
  const [media, setMedia] = useState<Media | null>(null)
  const [active, setActive] = useState<Active | null>(null)
  const control = useMemo<Control>(() => ({
    attach(mount) {
      const {player, sync, ...info} = mount.source.current
      const key = [info.courseId, info.lessonId, info.videoId].join(':')
      setMedia(old => ({
        key, info, mount, url: player.videoUrl!, title: player.title || 'Bài giảng',
        start: old?.key === key ? old.start : player.startSeconds || 0,
        started: old?.key === key && old.started,
      }))
    },
    detach(mount) {
      setMedia(old => old?.mount !== mount ? old : old.started && old.info.student
        ? {...old, mount:null, languageTools:undefined, seek:undefined, pause:undefined} : null)
    },
    command(mount) {
      const {player, completed} = mount.source.current
      setMedia(old => old?.mount !== mount ? old : {...old, info:{...old.info,completed},
        languageTools:player.languageTools, pause:player.pauseToken, seek:player.seekRequest})
    },
    clear() { setMedia(null) },
  }), [])
  return <ControlContext.Provider value={control}>
    <ActiveContext.Provider value={media && active?.lessonId === media.info.lessonId ? active : null}>
      {children}
    </ActiveContext.Provider>
    {media && <PlayerHost key={media.key} media={media} publish={setActive}
      onStart={() => setMedia(old => old?.key === media.key && !old.started ? {...old,started:true} : old)}
      close={control.clear}/>}
  </ControlContext.Provider>
}

export function StudyPlayerSlot(props: Source) {
  const control = useVideoControl()!
  const slot = useRef<HTMLDivElement>(null)
  const source = useRef(props)
  const binding = useRef<Mount>()
  useLayoutEffect(() => { source.current = props })
  useLayoutEffect(() => {
    const mount = {slot:slot.current!,source}
    binding.current = mount
    control.attach(mount)
    return () => control.detach(mount)
  }, [control,props.courseId,props.lessonId,props.videoId])
  useLayoutEffect(() => {
    control.command(binding.current!)
  }, [control,props.completed,props.player.seekRequest,props.player.pauseToken,props.player.languageTools])
  return <div className="study-slot" ref={slot}/>
}

function PlayerHost({media, onStart, close, publish}: {
  media:Media; onStart:()=>void; close:()=>void; publish:(value:Active|null)=>void
}) {
  const {mount,info,title} = media
  const {lessonId,courseId,courseTitle,student,completed} = info
  const box = useRef<HTMLDivElement>(null)
  const [side,setSide] = useState(false)
  const [endedError,setEndedError] = useState(false)
  const time = useRef(media.start)
  const length = useRef(0)
  const playing = useRef(false)
  const [second,setSecond] = useState(media.start)
  const cache = useQueryClient()
  const mini = !mount
  const track = mini && student && !completed
  const playback = useLessonPlayback(lessonId,track)
  const href = '/courses/'+courseId+'/learn?lessonId='+lessonId
  const update = () => {
    if (!student) return
    publish({courseId,lessonId,title,position:Math.floor(time.current),playing:playing.current})
  }
  useLayoutEffect(() => () => publish(null), [publish])
  useLayoutEffect(() => {
    const el = box.current!
    if (!mount) {
      el.removeAttribute('style')
      return
    }
    const {slot,source} = mount
    source.current.sync(time.current,length.current,playing.current)
    const place = () => {
      const r = slot.getBoundingClientRect()
      const viewport = slot.closest('[data-video-viewport]')?.getBoundingClientRect()
      const cut = Math.max(0,(viewport?.top ?? 0)-r.top)
      const bottom = Math.max(0,r.bottom-(viewport?.bottom ?? window.innerHeight))
      Object.assign(el.style, {left:r.left+'px',top:r.top+'px',width:r.width+'px',
        clipPath:cut || bottom ? 'inset('+cut+'px 0 '+bottom+'px)' : ''})
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(slot)
    observer.observe(slot.parentElement!)
    window.addEventListener('resize',place)
    window.addEventListener('scroll',place,true)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize',place)
      window.removeEventListener('scroll',place,true)
    }
  },[mount])

  async function finish() {
    try {
      await coursesApi.markLessonComplete(courseId,lessonId,Math.floor(time.current))
      setEndedError(false)
      for (const key of ['student','lesson-options','courses']) void cache.invalidateQueries({queryKey:[key]})
    } catch { setEndedError(true) }
  }
  return <section ref={box} className={'study-player'+(mini ? ' mini' : '')+(side ? ' side' : '')}
    aria-label={mini ? 'Trình phát thu nhỏ' : 'Video bài học'}>
    <VideoPlayer videoUrl={media.url} title={title} startSeconds={media.start} studyControls
      pauseToken={media.pause} seekRequest={media.seek}
      languageTools={mini ? undefined : media.languageTools}
      onDuration={duration => { length.current=duration; mount?.source.current.player.onDuration?.(duration) }}
      onPlay={() => { onStart(); mount?.source.current.player.onPlay?.() }}
      onPlayingChange={value => {playing.current=value;mount?.source.current.player.onPlayingChange?.(value);update()}}
      onProgress={(percent,position,paused) => {
        if (!Number.isFinite(position)) return
        time.current=position
        setSecond(Math.floor(position))
        update()
        if (mount) mount.source.current.player.onProgress?.(percent,position,paused)
        else playback.report(percent,position,paused)
      }}
      onEnded={() => {
        if (mount) mount.source.current.player.onEnded?.()
        else if (track) void finish()
      }}/>
    {mini && <div className="study-mini-meta">
      <Link href={href} className="min-w-0 flex-1 hover:underline" title={courseTitle+' · '+title}>
        <span className="block truncate text-xs text-muted-foreground">{courseTitle}</span>
        <strong className="block truncate text-[13px]">{clock(second)} · {title}</strong>
      </Link>
      <button aria-label="Đổi góc phát" title="Đổi góc phát" onClick={()=>setSide(!side)}><ArrowLeftRight size={16}/></button>
      <Link aria-label="Trở lại bài học" title="Trở lại bài học" href={href}><Expand size={16}/></Link>
      <button aria-label="Đóng trình phát" title="Đóng trình phát" onClick={close}><X size={18}/></button>
    </div>}
    {mini && (endedError || playback.failed) && <p role="alert" className="px-3 pb-2 text-xs text-destructive">
      Chưa lưu được tiến độ. <button onClick={endedError ? finish : playback.retry}>Thử lại</button>
    </p>}
  </section>
}
