'use client';

import React, { useEffect, useRef, useState } from 'react';
import YouTubePlayer from 'react-player/youtube'
import { Video as VideoIcon } from 'lucide-react';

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
  onDuration?: (duration: number) => void;
  onProgress?: (progressPercent: number, position: number, paused?: boolean) => void;
  onEnded?: () => void;
  /** Bắt đầu phát video (dùng cho phân tích học tập, không ảnh hưởng phát). */
  onPlay?: () => void;
}

/**
 * Trích xuất YouTube Video ID từ link bất kỳ
 */
export function getYouTubeVideoId(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url)
    if (!['https:', 'http:'].includes(parsed.protocol)) return null
    const host = parsed.hostname.replace(/^(www\.|m\.|music\.)/, '')
    const [, action, key] = parsed.pathname.split('/')
    const id = host === 'youtu.be' ? action
      : ['youtube.com','youtube-nocookie.com'].includes(host)
        ? ['embed','shorts','v','live'].includes(action) ? key : parsed.searchParams.get('v')
        : null
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
  } catch { return null }
}

function toStartSeconds(value?: number): number {
  return Number.isFinite(value) && (value as number) > 0 ? Math.floor(value as number) : 0;
}

export default function VideoPlayer({
  videoUrl,
  title,
  startSeconds = 0,
  seekRequest,
  pauseToken,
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
  const started = useRef(false)
  const [seekStart, setSeekStart] = useState(() => toStartSeconds(startSeconds));

  useEffect(() => {
    if (pauseToken) setPlaying(false)
  }, [pauseToken])

  // Mở trang bằng ?t=<giây> (hoặc đổi bài) → đặt lại mốc tua ban đầu.
  useEffect(() => {
    setSeekStart(toStartSeconds(startSeconds));
  }, [startSeconds]);

  // Bấm trích dẫn trong câu trả lời AI Tutor → tua ngay tại chỗ, không remount <video>.
  useEffect(() => {
    if (!seekRequest) return;
    const target = toStartSeconds(seekRequest.seconds);
    if (youtubeId && player.current) {
      player.current.seekTo(target, 'seconds')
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
    <div className="relative w-full aspect-video bg-[#090811] rounded-xl overflow-hidden shadow-xl border border-[#323047] group">
      {youtubeId ? (
        // Trường hợp 1: Video YouTube
        <div className="w-full h-full relative">
          {failed ? <div role="alert" className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-sm text-white">
            <p>Không phát được video nhúng. Bạn có thể mở video trên YouTube.</p>
            <a href={videoUrl} target="_blank" rel="noopener noreferrer" className="underline">Mở video</a>
            <button type="button" onClick={() => setFailed(false)} className="underline">Thử lại</button>
          </div> : <YouTubePlayer
            ref={player} width="100%" height="100%" controls playsinline playing={playing}
            url={'https://www.youtube-nocookie.com/embed/'+youtubeId}
            config={{playerVars: {start:seekStart, rel:0}}}
            onDuration={onDuration}
            onReady={() => {
              const frame = player.current?.getInternalPlayer()?.getIframe?.()
              if (frame) frame.title = title || 'Video bài giảng'
            }}
            onPlay={() => { started.current = true; setPlaying(true); onPlay?.() }}
            onPause={() => {
              setPlaying(false)
              const duration = player.current?.getDuration() || 0
              const position = player.current?.getCurrentTime() || 0
              if (started.current && duration > 0 && position > 0) onProgress?.(100*position/duration,position,true)
            }}
            onProgress={({played,playedSeconds}) => {
              if (started.current && playedSeconds > 0 && Number.isFinite(played)) onProgress?.(played*100,playedSeconds)
            }}
            onEnded={() => {setPlaying(false); onEnded?.()}}
            onError={() => {setPlaying(false); setFailed(true)}}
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
  );
}
