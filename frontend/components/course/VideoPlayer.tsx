'use client';

import React, { useEffect, useRef, useState } from 'react';
import YouTubePlayer from 'react-player/youtube'
import DubbingSwitch from './DubbingSwitch'
import { invokeDubbing } from './lesson-language'
import { Play, Pause, Settings2, Gauge, RotateCcw, RotateCw, Video as VideoIcon } from 'lucide-react';

interface VideoPlayerProps {
  videoUrl?: string;
  title?: string;
  /** Mốc bắt đầu (giây) khi mở từ trích dẫn AI Tutor. */
  startSeconds?: number;
  /**
   * Yêu cầu tua tại chỗ khi người học bấm một trích dẫn mới. `token` đổi mỗi
   * lần bấm để hai mốc trùng giây vẫn kích hoạt tua lại.
   */
  seekRequest?: { seconds: number; token: number };
  pauseToken?: number;
  studyControls?: boolean;
  languageTools?: { open: () => void };
  onPlayingChange?: (playing: boolean) => void;
  onDuration?: (duration: number) => void;
  onProgress?: (progressPercent: number, position: number, paused?: boolean) => void;
  onEnded?: () => void;
  /** Bắt đầu phát video (dùng cho phân tích học tập, không ảnh hưởng phát). */
  onPlay?: () => void;
}

import { getYouTubeVideoId } from '@/lib/youtube-video'
export { getYouTubeVideoId }

function toStartSeconds(value?: number): number {
  return Number.isFinite(value) && (value as number) > 0 ? Math.floor(value as number) : 0;
}

export default function VideoPlayer({
  videoUrl,
  title,
  startSeconds = 0,
  seekRequest,
  pauseToken, studyControls, languageTools, onPlayingChange,
  onDuration,
  onProgress,
  onEnded,
  onPlay,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const youtubeId = getYouTubeVideoId(videoUrl);
  const player = useRef<YouTubePlayer>(null)
  const [failed, setFailed] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const started = useRef(false)
  const positionRef = useRef(toStartSeconds(startSeconds))
  const pendingSeek = useRef<number | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [buffering, setBuffering] = useState(false)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (!youtubeId || failed || (ready && !buffering)) {
      setSlow(false)
      return
    }
    const timer = window.setTimeout(() => setSlow(true), 8000)
    return () => window.clearTimeout(timer)
  }, [youtubeId, ready, buffering, failed, attempt])
  const [rate, setRate] = useState(1)
  const [rates, setRates] = useState<number[]>([])
  function refreshRates() {
    const available: number[] = player.current?.getInternalPlayer()?.getAvailablePlaybackRates?.() ?? []
    if (available.length) setRates(available)
  }
  function skip(delta: number) {
    const api = player.current?.getInternalPlayer()
    if (!api) return
    const target = Math.min(api.getDuration() || Infinity, Math.max(0, api.getCurrentTime() + delta))
    positionRef.current = Math.floor(target)
    api.seekTo(target, true)
    if (started.current && !playing) {
      api.pauseVideo()
      if (api.getDuration()) onProgress?.(100 * target / api.getDuration(), target, true)
    }
  }
  function togglePlay() {
    const api = player.current?.getInternalPlayer()
    if (playing) api?.pauseVideo()
    else if (api) {
      setBuffering(true)
      api.playVideo()
    }
  }
  const [seekStart, setSeekStart] = useState(() => toStartSeconds(startSeconds));

  useEffect(() => {
    if (pauseToken) {
      player.current?.getInternalPlayer()?.pauseVideo?.()
      setPlaying(false)
    }
  }, [pauseToken])

  function retry(at: number) {
    pendingSeek.current = null
    positionRef.current = at
    setSeekStart(at)
    setFailed(false)
    setBuffering(false)
    setSlow(false)
    setReady(false)
    started.current = false
    setPlaying(true)
    setAttempt(previous => previous + 1)
  }

  // Mở trang bằng ?t=<giây> (hoặc đổi bài) → đặt lại mốc tua ban đầu.
  useEffect(() => {
    setSeekStart(toStartSeconds(startSeconds));
  }, [startSeconds]);

  // Bấm trích dẫn trong câu trả lời AI Tutor → tua ngay tại chỗ, không remount <video>.
  useEffect(() => {
    if (!seekRequest) return;
    const target = toStartSeconds(seekRequest.seconds);
    if (youtubeId) {
      positionRef.current = target
      const api = player.current?.getInternalPlayer()
      if (!api?.seekTo) pendingSeek.current = target
      else api.seekTo(target, true)
      setPlaying(true)
      return
    }
    setSeekStart(target);
    const video = videoRef.current;
    if (!video) return;
    try {
      video.currentTime = target;
      void video.play().catch(() => undefined);
    } catch {
      /* trình duyệt có thể chặn autoplay; người dùng vẫn thấy đúng vị trí */
    }
  }, [seekRequest, youtubeId]);

  // Video MP4: tua tới mốc trích dẫn khi metadata đã sẵn sàng.
  useEffect(() => {
    const video = videoRef.current;
    const start = seekStart;
    if (!video || start <= 0) return;
    const seek = () => {
      try {
        video.currentTime = start;
      } catch {
        /* trình duyệt có thể chặn autoplay; người dùng vẫn thấy đúng vị trí */
      }
    };
    if (video.readyState >= 1) seek();
    else video.addEventListener('loadedmetadata', seek, { once: true });
    return () => video.removeEventListener('loadedmetadata', seek);
  }, [seekStart]);

  const handleTimeUpdate = (paused = false) => {
    if (!videoRef.current || !onProgress) return;
    const { currentTime, duration } = videoRef.current;
    if (started.current && Number.isFinite(duration) && duration > 0) {
      const percent = Math.min(100, Math.round((currentTime / duration) * 100));
      onProgress(percent, currentTime, paused);
    }
  };

  return (
    <>
    <div className="relative w-full aspect-video bg-[#090811] rounded-xl overflow-hidden shadow-xl border border-[#323047] group">
      {youtubeId ? (
        // Trường hợp 1: Video YouTube
        <div className="w-full h-full relative">
          {failed ? <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-sm text-white">
            <p>Không phát được video. Hãy thử lại hoặc báo giảng viên kiểm tra quyền nhúng.</p>
            <button type="button" onClick={() => retry(positionRef.current)} className="underline">Thử lại</button>
            {positionRef.current > 0 && <button type="button" onClick={() => retry(0)} className="underline">Xem từ đầu</button>}
          </div> : <YouTubePlayer
            key={attempt} ref={player} width="100%" height="100%" controls playsinline playing={playing}
            url={'https://www.youtube-nocookie.com/embed/'+youtubeId}
            config={{playerVars: {rel:0, start:seekStart}}}
            playbackRate={rate}
            onPlaybackRateChange={(actual: number) => setRate(actual)}
            onDuration={onDuration}
            onReady={() => {
              const frame = player.current?.getInternalPlayer()?.getIframe?.()
              if (pendingSeek.current !== null) {
                player.current?.getInternalPlayer()?.seekTo(pendingSeek.current, true)
                pendingSeek.current = null
              }
              setReady(true)
              refreshRates()
              if (frame) frame.title = title || 'Video bài giảng'
            }}
            onBuffer={() => {setBuffering(true); onPlayingChange?.(false)}}
            onPlay={() => {
              setBuffering(false)
              started.current = true
              refreshRates()
              setPlaying(true)
              onPlayingChange?.(true)
              onPlay?.()
            }}
            onPause={() => {
              setBuffering(false)
              setPlaying(false)
              onPlayingChange?.(false)
              const duration = player.current?.getDuration() || 0
              const position = player.current?.getCurrentTime() || 0
              if (started.current && duration > 0 && position > 0 && !buffering) {
                positionRef.current = Math.floor(position)
                onProgress?.(100*position/duration,position,true)
              }
            }}
            onProgress={({played,playedSeconds}) => {
              if (started.current && playedSeconds > 0 && Number.isFinite(played)
                && player.current?.getInternalPlayer()?.getPlayerState?.() === 1) {
                positionRef.current = Math.floor(playedSeconds)
                onProgress?.(played*100,playedSeconds)
              }
            }}
            onEnded={() => {setBuffering(false); setPlaying(false); onPlayingChange?.(false); onEnded?.()}}
            onError={() => {setPlaying(false); setReady(false); onPlayingChange?.(false); setFailed(true)}}
          />}
        </div>
      ) : videoUrl ? (
        // Trường hợp 2: Video HTML5 trực tiếp (MP4, WebM, ...)
        <video
          ref={videoRef}
          src={videoUrl}
          controls
          className="w-full h-full object-contain"
          onTimeUpdate={() => handleTimeUpdate()}
          onPause={() => handleTimeUpdate(true)}
          onPlay={() => { started.current = true; onPlay?.() }}
          onEnded={onEnded}
        />
      ) : (
        // Trường hợp 3: Chưa có video bài giảng
        <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 space-y-3 p-6 text-center bg-[#10101b]">
          <div className="w-16 h-16 rounded-lg bg-slate-800/80 border border-slate-700/80 flex items-center justify-center text-muted-foreground shadow-inner">
            <VideoIcon className="w-8 h-8 text-brand-400" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-300">Bài giảng đang được chuẩn bị hoặc dùng Slide</p>
            <p className="text-xs text-muted-foreground mt-1">Giảng viên có thể dán liên kết video YouTube hoặc tải lên học liệu ở mục quản lý</p>
          </div>
        </div>
      )}
    </div>
    {studyControls && youtubeId && slow && !failed ? <div className="study-transport" role="status">
      <span className="mr-auto">Tải chậm</span>
      <button type="button" onClick={() => retry(positionRef.current)}>Thử lại</button>
      {positionRef.current > 0 && <button type="button" onClick={() => retry(0)}>Từ đầu</button>}
    </div> : studyControls && youtubeId && <div className="study-transport" role="group" aria-label="Điều khiển video">
      <button disabled={!ready} onClick={togglePlay} aria-label={playing ? 'Tạm dừng video' : 'Phát video'}>
        {playing ? <Pause size={16}/> : <Play size={16}/>}
      </button>
      <button disabled={!ready} onClick={() => skip(-10)} aria-label="Lùi 10 giây"><RotateCcw size={15}/>10s</button>
      <button disabled={!ready} onClick={() => skip(10)} aria-label="Tiến 10 giây">10s<RotateCw size={15}/></button>
      <span className="ml-auto" />
      {languageTools && (
        <div className="dubbing-controls" role="group" aria-label="Dịch và lồng tiếng">
          <DubbingSwitch key={youtubeId} videoId={youtubeId} ready={ready} onUnavailable={languageTools.open} />
          <button type="button" data-smarttutor-dubbing="" aria-haspopup="dialog" aria-label="Cài đặt Dubbing"
            className="language-tools" onClick={event => {
              if (event.defaultPrevented) return
              if (!invokeDubbing('open-settings')) languageTools.open()
            }}>
            <Settings2 size={17} aria-hidden="true" />
          </button>
        </div>
      )}
      <label className="flex items-center gap-1"><Gauge size={16}/>
        <select aria-label="Tốc độ phát" disabled={!ready || rates.length < 2}
          title={rates.length < 2 ? 'Chờ video hỗ trợ thay đổi tốc độ' : 'Tốc độ phát'}
          value={rate} onChange={event => setRate(Number(event.target.value))}>
          {Array.from(new Set([...rates,rate])).sort((a,b)=>a-b).map(r => <option key={r} value={r}>{r}×</option>)}
        </select>
      </label>
    </div>}
    </>
  );
}
