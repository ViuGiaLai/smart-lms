'use client';

import { API_BASE_URL, lmsFetch } from '@/lib/session-request'
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Clock3, FileText, Play, ThumbsDown, ThumbsUp, User } from 'lucide-react';
import StreamingText from './StreamingText';
import { ChatMessage as ChatMessageType, ChatSourceRef } from '@/types';
import { clock } from '@/components/course/video-study';
import { aiTutorApi } from '@/lib/api';

function SavedFrame({ frame }: { frame: NonNullable<ChatMessageType['frame']> }) {
  const expires = Date.parse(frame.expiresAt)
  const [expired, setExpired] = useState(() => !(expires > Date.now()))
  const [open, setOpen] = useState(false)
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (expired) return
    const check = () => { if (Date.now() >= expires) setExpired(true) }
    const timer = window.setTimeout(check, Math.max(0, expires - Date.now()))
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [expires, expired])

  useEffect(() => {
    if (!open || expired) return
    const controller = new AbortController()
    let url = ''
    async function load() {
      const response = await lmsFetch(`${API_BASE_URL}/api/v1/ai-tutor/frames/${frame.messageId}`,
        { signal: controller.signal, cache: 'no-store' })
      if (response.status === 404) { setExpired(true); return }
      if (!response.ok) throw new Error()
      const blob = await response.blob()
      if (controller.signal.aborted || Date.now() >= expires) return
      url = URL.createObjectURL(blob)
      setSrc(url)
    }
    void load().catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [open, expired, expires, frame.messageId])

  if (expired) return null
  return <div className="mb-2 text-xs">
    <button type="button" aria-expanded={open} className="font-semibold underline underline-offset-4"
      onClick={() => { setSrc(''); setFailed(false); setOpen(!open) }}>
      {open ? 'Ẩn ảnh' : 'Xem khung hình'} · {clock(frame.second)}
    </button>
    {open && <div className="mt-2 space-y-1">
      {/* Blob URLs stay local and must be revoked when the preview closes. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src ? <img src={src} alt={`Khung hình tại ${clock(frame.second)}`} className="w-full rounded-lg" />
        : <span role="status">{failed ? 'Không tải được ảnh. Đóng rồi mở lại để thử.' : 'Đang tải ảnh…'}</span>}
      <p>Ảnh hết hạn lúc {new Date(expires).toLocaleString('vi-VN')}</p>
    </div>}
  </div>
}

interface ChatMessageProps {
  message: ChatMessageType;
  /** Tua video tới mốc trích dẫn khi đoạn trích thuộc bài học đang mở. */
  onSeek?: (seconds: number) => void;
  /** ID bài học đang mở trong trình phát. */
  currentLessonId?: string;
}

function asSource(value: string | ChatSourceRef): ChatSourceRef | null {
  return typeof value === 'string' ? null : value;
}

function isDocument(source: ChatSourceRef) {
  return source.page != null || ['pdf', 'slide', 'document'].includes(source.source_type ?? '') ||
    [source.filename, source.document_id].some(name => /\.(pdf|docx?|pptx?|xlsx?)(?:$|[?#])/i.test(name ?? ''))
}

function ChatMessage({ message, onSeek, currentLessonId }: ChatMessageProps) {
  const isUser = message.role === 'user';
  const sources = message.metadata?.sources ?? [];
  const [openSource, setOpenSource] = useState<number | null>(null);
  const literal = sources.some(source => asSource(source)?.source_type === 'literal_excerpt')
  const selectedSource = openSource === null ? null : asSource(sources[openSource]);
  const passage = React.useRef<HTMLQuoteElement>(null);
  useEffect(() => {
    if (openSource !== null) passage.current?.scrollIntoView({block: 'nearest'});
  }, [openSource]);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(message.feedback ?? null);
  const [feedbackSaving, setFeedbackSaving] = useState(false);
  const [feedbackError, setFeedbackError] = useState('');

  useEffect(() => {
    setFeedback(message.feedback ?? null);
  }, [message.feedback]);

  const feedbackTarget = message.serverId || (message.id.startsWith('db-') ? message.id : null);
  const canRate = !isUser && !message.isStreaming && Boolean(feedbackTarget);

  const submitFeedback = async (rating: 'up' | 'down') => {
    if (!feedbackTarget || feedbackSaving) return;
    const next = feedback === rating ? null : rating;
    setFeedbackSaving(true);
    setFeedbackError('');
    try {
      // Bỏ đánh giá chưa có API xóa; bấm lại chỉ giữ nguyên lựa chọn cũ trên UI.
      if (next) {
        await aiTutorApi.rateMessage(feedbackTarget, next);
        setFeedback(next);
      }
    } catch {
      setFeedbackError('Không lưu được phản hồi. Vui lòng thử lại.');
    } finally {
      setFeedbackSaving(false);
    }
  };

  // Tin nhắn cũ có thể thuộc bài học khác bài đang mở; khi đó bấm mốc thời gian
  // phải điều hướng sang bài đó thay vì tua trình phát hiện tại.
  const messageLessonId = message.metadata?.lessonId ? String(message.metadata.lessonId) : '';
  const seekHere =
    onSeek && (!messageLessonId || !currentLessonId || messageLessonId === String(currentLessonId))
      ? onSeek
      : undefined;
  const videoSources = sources.map(asSource).filter((s): s is ChatSourceRef =>
    !!s && !isDocument(s) && typeof s.start_seconds === 'number' &&
    (!currentLessonId || !s.lesson_id || String(s.lesson_id) === String(currentLessonId)))
  const sourceLessonTitle = sources
    .map((item) => asSource(item)?.lesson_title)
    .find((title): title is string => Boolean(title));

  return (
    <div className={`my-3 flex ${isUser ? 'flex-row-reverse gap-3' : 'flex-row'}`}>
      {isUser && (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
          <User className="h-4 w-4" />
        </div>
      )}

      <div
        className={`min-w-0 rounded-2xl py-3 text-sm leading-6 ${
          isUser
            ? 'max-w-[85%] rounded-tr-sm bg-accent px-4 text-accent-foreground [overflow-wrap:anywhere]'
            : 'w-full max-w-none bg-transparent px-1 text-foreground sm:px-2'
        }`}
      >
        {isUser && message.frame && <SavedFrame key={message.frame.messageId} frame={message.frame} />}
        <StreamingText
          content={message.content}
          isStreaming={message.isStreaming}
          renderMarkdown={!isUser && !literal}
          onTimestampSeek={isUser || !videoSources.length ? undefined : seekHere}
          canSeek={seconds => videoSources.some(s =>
            seconds >= s.start_seconds! && seconds <= (s.end_seconds ?? s.start_seconds!))}
        />

        {!isUser && sources.length > 0 && (
          <details className="mt-2 border-t border-border pt-1.5">
            <summary className="cursor-pointer text-xs font-medium text-primary">
              {sourceLessonTitle ? `Nguồn tham khảo · ${sources.length}` : `Nguồn trong bài giảng · ${sources.length}`}
            </summary>
            <div className="mt-1.5 flex flex-wrap gap-1.5 pb-1">
              {sources.map((item, idx) => {
                const source = asSource(item);
                if (!source) {
                  return (
                    <span
                      key={idx}
                      className="rounded border border-border bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground"
                    >
                      {String(item)}
                    </span>
                  );
                }

                const label =
                  (!isDocument(source) && source.video_title) ||
                  source.filename ||
                  source.document_id ||
                  `Đoạn ${source.chunk_index ?? idx + 1}`;
                const startSeconds =
                  !isDocument(source) && typeof source.start_seconds === 'number' ? source.start_seconds : null;
                const timestamp = startSeconds !== null ? source.start_timestamp || clock(startSeconds) : undefined;
                const timeLabel =
                  timestamp && source.end_timestamp
                    ? `${timestamp}–${source.end_timestamp}`
                    : timestamp;
                const courseId = source.course_id ?? message.metadata?.courseId;
                const lessonId = source.lesson_id ?? message.metadata?.lessonId;
                const canReplay = Boolean(
                  timestamp && startSeconds !== null && courseId && lessonId,
                );
                const snippet =
                  typeof source.content === 'string'
                    ? source.content.replace(/\s+/g, ' ').trim()
                    : '';

                const content = (
                  <>
                    <span>[{idx + 1}]</span>
                    {timestamp ? (
                      <Play className="h-3 w-3 shrink-0" aria-hidden />
                    ) : source.page ? (
                      <FileText className="h-3 w-3 shrink-0" aria-hidden />
                    ) : null}
                    {timestamp ? (
                      <span className="inline-flex items-center gap-0.5 whitespace-nowrap font-medium text-ai-700 dark:text-ai-300">
                        <Clock3 className="h-3 w-3" aria-hidden />
                        {source.source_type === 'video_frame' ? 'Khung hình' : 'Video'} · {timeLabel}
                      </span>
                    ) : source.page ? (
                      <span className="min-w-0 truncate text-muted-foreground">{label} · trang {source.page}</span>
                    ) : <span className="max-w-[150px] truncate" title={label}>{label}</span>}
                  </>
                );

                const className =
                  'inline-flex max-w-full items-center gap-1.5 rounded border border-border bg-muted/60 px-2 py-1 text-xs text-muted-foreground';
                const interactiveClass = `${className} transition-colors hover:border-ai-300 hover:bg-ai-50 dark:hover:bg-ai-950/60 hover:text-ai-800 dark:hover:text-ai-300`;
                const title = snippet ? `${label}${snippet ? ` — ${snippet}` : ''}` : label;

                // Đoạn trích thuộc bài đang mở → tua ngay tại chỗ.
                if (seekHere && startSeconds !== null && videoSources.includes(source)) {
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => seekHere(startSeconds)}
                      title={`${title} · bấm để tua video tới đoạn này`}
                      className={interactiveClass}
                    >
                      {content}
                    </button>
                  );
                }

                if (!canReplay && snippet) {
                  return <button key={idx} type="button" className={interactiveClass}
                    aria-expanded={openSource === idx}
                    aria-label={`${openSource === idx ? 'Ẩn' : 'Xem'} trích đoạn ${idx + 1} · ${label}`}
                    onClick={() => setOpenSource(openSource === idx ? null : idx)}>
                    {content}
                  </button>
                }
                return canReplay ? (
                  <Link
                    key={idx}
                    href={`/courses/${courseId}/learn?lessonId=${lessonId}&t=${startSeconds}`}
                    title={`${title} · bấm để xem lại đoạn video`}
                    className={interactiveClass}
                  >
                    {content}
                  </Link>
                ) : (
                  <span key={idx} className={className} title={title}>
                    {content}
                  </span>
                );
              })}
            </div>
            {selectedSource?.content && <blockquote ref={passage} tabIndex={0} className="mt-2 max-h-48 scroll-mb-3 overflow-y-auto whitespace-pre-wrap break-words rounded-r-lg border-l-2 border-primary/50 bg-muted/60 px-3 py-2 text-sm leading-relaxed">
              <span className="mb-1 block text-xs font-semibold text-primary">Trích đoạn · {selectedSource.filename || selectedSource.lesson_title || 'Bài học'}</span>
              {selectedSource.content}
            </blockquote>}
          </details>
        )}
        {canRate && !literal && (
          <div className="mt-2 flex items-center gap-2 border-t border-border pt-2">
            <span className="text-xs text-muted-foreground">Câu trả lời này có hữu ích?</span>
            <button
              type="button"
              onClick={() => void submitFeedback('up')}
              disabled={feedbackSaving}
              aria-pressed={feedback === 'up'}
              aria-label="Hữu ích"
              title="Hữu ích"
              className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors disabled:opacity-50 ${
                feedback === 'up'
                  ? 'border-ai-300 bg-ai-50 dark:bg-ai-950/60 text-ai-700 dark:text-ai-300'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => void submitFeedback('down')}
              disabled={feedbackSaving}
              aria-pressed={feedback === 'down'}
              aria-label="Chưa hữu ích"
              title="Chưa hữu ích"
              className={`inline-flex h-6 w-6 items-center justify-center rounded border transition-colors disabled:opacity-50 ${
                feedback === 'down'
                  ? 'border-amber-300 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  : 'border-border bg-card text-muted-foreground hover:bg-muted'
              }`}
            >
              <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
            </button>
            {feedback && !feedbackError && (
              <span className="text-xs text-muted-foreground">Đã ghi nhận phản hồi</span>
            )}
            {feedbackError && (
              <span className="text-xs text-red-600 dark:text-red-300">{feedbackError}</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default React.memo(ChatMessage);
