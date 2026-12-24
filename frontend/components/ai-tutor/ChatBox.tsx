'use client';

import React, { useState, useRef, useEffect } from 'react';
import { ArrowDown, X, Send, Sparkles, Square, Trash2, Bot, ShieldCheck, Lightbulb, BookOpen, PenTool } from 'lucide-react';
import {useFrameCapture} from './FrameCapture'
import ChatMessage from './ChatMessage';
import { useAIChat } from '@/lib/hooks/useAIChat';
import { TutorMode } from '@/types';

interface ChatBoxProps {
  lessonId: string;
  courseId?: string;
  lessonTitle?: string;
  initialPrompt?: string;
  initialMode?: TutorMode;
  video?: {
    capture?: {id:string;user:string;pinned?:number;whole:boolean}
    localCues?: import('@/components/course/video-study').Cue[]
    second?: number
    playheadSecond?: number
    label: string
    explain?: string
    hasMistake?: boolean
    scope?: React.ReactNode
    canPractice: boolean
    panel?: React.ReactNode
    openChat: () => void
    practice: () => void
  };
  draftPrompt?: string;
  selectionPrompt?: {text:string;token:number};
  /** Tua trình phát tới mốc trích dẫn khi người học bấm timestamp trong câu trả lời. */
  onClose?: () => void;
  onSeek?: (seconds: number) => void;
}

export default function ChatBox({
  lessonId,
  courseId = '',
  lessonTitle,
  initialPrompt,
  initialMode = 'socratic',
  draftPrompt,
  video,
  selectionPrompt,
  onClose,
  onSeek,
}: ChatBoxProps) {
  const frame = useFrameCapture(video?.capture)
  const [confirmClear, setConfirmClear] = useState(false);
  const [input, setInput] = useState(draftPrompt?.slice(0,4000) ?? '');
  const [queued, setQueued] = useState('')
  const composer = useRef<HTMLTextAreaElement>(null)
  const [showLatest, setShowLatest] = useState(false)
  useEffect(() => {
    const field = composer.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = Math.min(field.scrollHeight + 2, 144) + 'px'
  }, [input])
  const latestSelection = useRef(0)
  useEffect(() => {
    if (!selectionPrompt || selectionPrompt.token === latestSelection.current) return
    latestSelection.current = selectionPrompt.token
    if (input.trim()) setQueued(selectionPrompt.text)
    else {
      setInput(selectionPrompt.text)
      frame.startDraft()
      composer.current?.focus()
    }
  }, [selectionPrompt, input, frame])
  const [tutorMode, setTutorMode] = useState<TutorMode>(initialMode);

  const { messages, isStreaming, isLoading, historyReady, error, sendMessage, clearMessages, stopReply, hasOlder, loadOlder } = useAIChat({
    courseId,
    lessonId,
    tutorMode,
    videoSecond: video?.second ?? video?.playheadSecond,
    localCues: video?.localCues,
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const autoPromptSentRef = useRef(false);

  useEffect(() => {
    const prompt = initialPrompt?.trim();
    if (!historyReady || !prompt || autoPromptSentRef.current) return;
    autoPromptSentRef.current = true;
    sendMessage(prompt);
  }, [initialPrompt, sendMessage, historyReady]);

  const quickPromptsByMode: Record<TutorMode, string[]> = {
    socratic: [
      'Gợi ý cho mình hướng giải hoặc suy nghĩ bài này',
      'Mình hiểu thế này có đúng bản chất không?',
      'Tại sao bước này lại thực hiện phép biến đổi như vậy?',
      'Hãy chỉ ra chỗ sai trong cách tư duy của mình',
    ],
    direct: [
      'Tóm tắt 3 ý chính trọng tâm của bài giảng này',
      'Giải thích từng bước công thức và ví dụ minh họa',
      'Cho mình một ví dụ thực tế liên hệ đời sống',
      'Lỗi phổ biến nhất mà học viên hay gặp ở phần này là gì?',
    ],
    practice: [
      'Cho mình một bài tập tương tự kèm gợi ý từng bước',
      'Đố mình 1 câu hỏi kiểm tra nhanh mức độ hiểu bài',
      'Cho mình một tình huống thực hành áp dụng kiến thức',
    ],
  };

  // Sau mỗi lượt trả lời, học viên luôn có đường đi tiếp theo thay vì phải
  // tự nghĩ một câu hỏi mới. Các câu này vẫn đi qua RAG của chính bài học.
  const followUpPromptsByMode: Record<TutorMode, string[]> = {
    socratic: [
      'Hãy cho mình một gợi ý tiếp theo, chưa cần đáp án.',
      'Bạn hãy kiểm tra cách mình hiểu phần này bằng một câu hỏi ngắn.',
      'Mình nên xem lại khái niệm nào trước khi làm tiếp?',
    ],
    direct: [
      'Tóm tắt phần vừa giải thích thành 3 ý dễ nhớ.',
      'Cho mình một ví dụ khác đơn giản hơn từ bài học.',
      'Điểm nào trong phần này dễ nhầm nhất?',
    ],
    practice: [
      'Cho mình một bài tập tương tự với độ khó vừa phải.',
      'Hỏi mình một câu kiểm tra nhanh về phần này.',
      'Gợi ý bước đầu tiên để mình tự làm bài tiếp theo.',
    ],
  };

  const last = messages[messages.length - 1]
  const excerptOnly = last?.metadata?.sources?.some(source => typeof source !== 'string' && source.source_type === 'literal_excerpt')
  const retryQuestion = last?.role === 'assistant' && (last.content.startsWith('⚠️') || excerptOnly)
    ? messages[messages.length - 2] : null
  const latestCompletedAssistantMessageId = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === 'assistant' &&
        !message.isStreaming &&
        Boolean(message.content.trim()) &&
        !message.content.trim().startsWith('⚠️'),
    )?.id;

  const showingPanel = !!video?.panel
  const followReply = useRef(true);
  const readingTop = useRef(0)
  const previousPanel = useRef(showingPanel)
  const streamingId = useRef<string>()
  const followToEnd = useRef(false)
  const prepend = useRef<{height:number; top:number} | null>(null)
  useEffect(() => {
    const list = messagesEndRef.current?.parentElement
    if (!list || !prepend.current || isLoading) return
    list.scrollTop = prepend.current.top + list.scrollHeight - prepend.current.height
    prepend.current = null
  }, [messages, isLoading])
  useEffect(() => {
    const list = messagesEndRef.current?.parentElement;
    const restored = previousPanel.current && !showingPanel
    previousPanel.current = showingPanel
    if (!list) return
    if (last?.isStreaming && streamingId.current !== last.id) {
      streamingId.current = last.id
      followReply.current = true
      followToEnd.current = false
    }
    if (!last?.isStreaming && !followReply.current) streamingId.current = undefined
    if (!followReply.current) {
      if (restored) list.scrollTop = readingTop.current
      return
    }
    const reply = messagesEndRef.current?.previousElementSibling
    // Stop following once the first line would scroll out of view.
    if (reply && streamingId.current && last?.role === 'assistant' && !followToEnd.current &&
        reply.clientHeight >= list.clientHeight - 24) {
      list.scrollTop += reply.getBoundingClientRect().top - list.getBoundingClientRect().top - 12
      readingTop.current = list.scrollTop
      followReply.current = false
      setShowLatest(true)
    } else {
      list.scrollTop = list.scrollHeight
    }
    if (!last?.isStreaming) streamingId.current = undefined
  }, [messages, isStreaming, last, historyReady, showingPanel]);

  const [submitting, setSubmitting] = useState(false);
  const busy = !historyReady || isLoading || isStreaming || frame.busy || submitting;
  const cannotSend = busy || !!frame.notice || input.trim().length < 2;
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cannotSend) return;
    const text = input.trim();
    video?.openChat();
    followReply.current = true;
    setSubmitting(true);
    try {
      const { frame: attachment, aborted } = await frame.refreshForSend(video?.second ?? video?.playheadSecond, text);
      if (aborted) {
        return;
      }
      void sendMessage(text, attachment);
      frame.clear();
      setInput('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickPrompt = (prompt: string) => {
    if (busy) return;
    video?.openChat();
    followReply.current = true;
    if (frame.auto || frame.image) {
      if(input.trim()) {
        setQueued(prompt)
        return
      }
      setInput(prompt)
      frame.startDraft()
      composer.current?.focus()
    } else {
      sendMessage(prompt)
    }
  };

  return (
    <div className={video ? 'flex min-h-0 flex-1 flex-col' : 'flex flex-col h-full bg-background border-l border-border font-sans'}>
      {video?.panel || <>
      {/* ── Header ── */}
      {!video && <div className="px-4 py-2.5 hero-surface border-b border-border flex items-center justify-between shrink-0 shadow-sm">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-ai-600 text-white">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="text-sm font-bold text-foreground">Gia sư AI</h3>

            </div>
            <p className="text-xs text-muted-foreground truncate max-w-[140px]" title={lessonTitle}>
              {lessonTitle ? `Bài: ${lessonTitle}` : 'Theo ngữ cảnh học liệu'}
            </p>
          </div>
        </div>

        <div className="flex items-center">
        <button
          disabled={busy || !messages.length}
          aria-label="Xóa lịch sử trò chuyện"
          onClick={() => setConfirmClear(true)}
          title="Xóa lịch sử trò chuyện"
          className="text-muted-foreground hover:text-secondary-foreground hover:bg-muted p-1.5 rounded-lg transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
        {onClose && <button type="button" aria-label="Đóng gia sư AI" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>}
        </div>
      </div>}

      {error && <p role="alert" className="p-2 text-xs text-destructive">{error}</p>}
      {confirmClear && <div className="flex flex-wrap items-center gap-3 border-b p-3 text-sm" role="alert">
        Xóa hội thoại của bài này?
        <button className="font-medium text-primary" onClick={() => setConfirmClear(false)}>Hủy</button>
        <button className="text-destructive" disabled={busy} onClick={() => {setConfirmClear(false); clearMessages()}}>Xóa hội thoại</button>
      </div>}
      {/* ── Tutor Mode Selector (Socratic vs Direct vs Practice) ── */}
      <div className="shrink-0 px-2 py-1 bg-card border-b border-border flex flex-wrap items-center gap-1 text-xs">
        <span className="text-xs sr-only">Chế độ:</span>
        <div className="mr-auto flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTutorMode('socratic')}
            className={`px-2 py-1 rounded-lg text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'socratic'
                ? 'bg-accent text-accent-foreground shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Dạy theo tư duy: Gợi ý từng bước, hỏi ngược để học viên tự ngộ ra"
          >
            <Lightbulb className="w-3 h-3" /> Gợi mở
          </button>
          <button
            type="button"
            onClick={() => setTutorMode('direct')}
            className={`px-2 py-1 rounded-lg text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'direct'
                ? 'bg-accent text-accent-foreground shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Giải thích trực tiếp toàn diện"
          >
            <BookOpen className="w-3 h-3" /> Trực tiếp
          </button>
          <button
            type="button"
            onClick={() => setTutorMode('practice')}
            className={`px-2 py-1 rounded-lg text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'practice'
                ? 'bg-accent text-accent-foreground shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Luyện tập & bài tập tương tự"
          >
            <PenTool className="w-3 h-3" /> Luyện tập
          </button>
        </div>
      {showLatest && <button type="button" title="Tin mới nhất" aria-label="Tin mới nhất" className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary hover:bg-primary/20" onClick={()=>{
        const list = messagesEndRef.current?.parentElement
        if (list) list.scrollTop = list.scrollHeight
        followReply.current = true
        followToEnd.current = true
        setShowLatest(false)
      }}><ArrowDown size={14}/></button>}
        {video && <button type="button" aria-label="Xóa lịch sử trò chuyện" disabled={busy || !messages.length}
        onClick={() => setConfirmClear(true)} className="p-1 text-muted-foreground disabled:opacity-40">
        <Trash2 size={15}/></button>}
      </div>

      {/* ── Anti-hallucination Badge ── */}
      {!video && <div className="px-3.5 py-1.5 bg-ai-50/70 dark:bg-ai-950/60 border-b border-ai-100/60 dark:border-ai-800 flex items-center gap-1.5 text-xs text-ai-700 dark:text-ai-300 font-medium">
        <ShieldCheck className="w-3.5 h-3.5 text-ai-600 dark:text-ai-300 shrink-0" />
        <span className="truncate">
          {tutorMode === 'socratic'
            ? 'Gợi ý từng bước theo bài học'
            : 'Ưu tiên học liệu của bài đang chọn'}
        </span>
      </div>}
      {/* ── Messages Container ── */}
      <div className="relative min-h-0 flex-1">
      <div className="scrollbar-slim h-full overflow-y-auto overscroll-contain px-3 py-1 space-y-3 [overflow-wrap:anywhere]" onScroll={event => {
        const list = event.currentTarget;
        const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 4
        if (atBottom && !followReply.current && list.scrollTop > readingTop.current) followToEnd.current = true
        readingTop.current = list.scrollTop
        followReply.current = atBottom;
        setShowLatest(!followReply.current);
      }}>
        {hasOlder && <button type="button" disabled={busy}
          className="block mx-auto rounded-full border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-60"
          onClick={() => {
            const list = messagesEndRef.current?.parentElement
            if (list) prepend.current = {height:list.scrollHeight, top:list.scrollTop}
            followReply.current = false
            void loadOlder()
          }}>{isLoading ? 'Đang tải…' : 'Xem tin nhắn trước'}</button>}
        {!historyReady ? <p role="status" className="p-4 text-sm">Đang mở hội thoại…</p> : messages.length === 0 ? (
          <div className="min-h-full flex flex-col items-center justify-center text-center p-2 text-muted-foreground space-y-3">
            <div className="w-11 h-11 rounded-lg bg-ai-50 dark:bg-ai-950/60 text-ai-600 dark:text-ai-300 flex items-center justify-center shadow-inner">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-foreground">
                {tutorMode === 'socratic' ? 'Cùng tìm cách giải' : 'Gia sư theo bài học'}
              </p>
              <p className="text-xs text-muted-foreground max-w-[260px] leading-relaxed">
                {tutorMode === 'socratic'
                  ? 'Mình sẽ không giải hộ ngay mà đồng hành cùng bạn tìm ra gốc rễ vấn đề, gợi ý từng bước cho đến khi bạn tự giải được.'
                  : 'Đặt câu hỏi về bài đang học. Mở nguồn bên dưới câu trả lời để đối chiếu với học liệu.'}
              </p>
            </div>

            {/* Quick Prompts tailored to active mode */}
            <div className="w-full space-y-1.5 pt-2">
              <p className="text-xs uppercase font-bold text-muted-foreground tracking-wider text-left">
                Gợi ý câu hỏi
              </p>
              {quickPromptsByMode[tutorMode].map((qp, idx) => (
                <button
                  key={idx}
                  onClick={() => handleQuickPrompt(qp)}
                  className="w-full text-left text-xs bg-card hover:bg-ai-50 dark:hover:bg-ai-950/60 hover:text-ai-700 dark:hover:text-ai-300 hover:border-ai-300 border border-border text-secondary-foreground px-3 py-2 rounded-lg transition shadow-sm flex items-center gap-2 group"
                >
                  <Sparkles className="w-3 h-3 text-ai-500 group-hover:scale-110 transition-transform shrink-0" />
                  <span>{qp}</span>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <ChatMessage
              key={msg.id}
              message={msg}
              onSeek={onSeek}
              currentLessonId={lessonId}
            />
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      </div>

      {retryQuestion?.role === 'user' && !busy && (
        <button type="button" className="shrink-0 border-t border-border px-4 py-3 text-sm font-semibold text-primary hover:bg-muted"
          onClick={() => handleQuickPrompt(retryQuestion.content)}>Gửi lại câu hỏi</button>
      )}
      {!video && !retryQuestion && latestCompletedAssistantMessageId && !isStreaming && (
        <div className="shrink-0 border-t border-ai-100 dark:border-ai-800 bg-ai-50/50 dark:bg-ai-950/60 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-ai-700 dark:text-ai-300">
            <Sparkles className="h-3 w-3" /> Hỏi tiếp
          </div>
          <div className="scrollbar-slim flex gap-1.5 overflow-x-auto pb-0.5">
            {followUpPromptsByMode[tutorMode].map((prompt) => (
              <button
                key={prompt}
                type="button"
                onClick={() => handleQuickPrompt(prompt)}
                className="shrink-0 rounded-md border border-ai-100 dark:border-ai-800 bg-card px-2.5 py-1.5 text-left text-xs text-foreground transition hover:border-ai-300 hover:bg-ai-50 dark:hover:bg-ai-950/60"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      )}

      </>}
      {queued && <div className="flex flex-wrap items-center gap-2 border-t p-2 text-xs">
        <span>Giữ câu đang soạn?</span>
        <button className="font-semibold text-primary" onClick={()=>setQueued('')}>Giữ lại</button>
        <button className="font-semibold text-primary" onClick={()=>{setInput(queued);setQueued('');frame.startDraft()}}>Dùng câu hỏi về bài</button>
      </div>}
      <form onSubmit={handleSubmit} className="p-3 bg-card border-t border-border shrink-0">
        {frame.controls}
        {video && <div className="mb-2.5 flex flex-wrap gap-1.5 text-xs font-medium">
          {video.scope}
          <button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 hover:bg-muted disabled:opacity-50"
            onClick={() => handleQuickPrompt(video.explain || (video.second !== undefined ? 'Giải thích ý chính của đoạn video này theo từng bước.' : 'Giải thích ý chính của bài học theo từng bước.'))}>
            <Lightbulb size={14} className="text-primary"/>{video.hasMistake?'Phân tích lỗi':'Giải thích'}</button>
          <button type="button" disabled={busy} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 hover:bg-muted disabled:opacity-50"
            onClick={() => handleQuickPrompt(video.second !== undefined ? 'Cho một ví dụ cụ thể về nội dung trong đoạn video này.' : 'Cho một ví dụ cụ thể về nội dung bài học.')}>
            <BookOpen size={14} className="text-primary"/>Cho ví dụ</button>
          <button type="button" disabled={busy && !video.canPractice} onClick={()=>video.canPractice ? video.practice() :
              handleQuickPrompt('Dựa trên nội dung đang học, đặt một câu hỏi yêu cầu tôi vận dụng kiến thức vào tình huống thực tế. Chờ tôi trả lời rồi nhận xét cách làm.')} className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1.5 hover:bg-muted">
            <PenTool size={14} className="text-primary"/>{video.canPractice?'Luyện tập':'Vận dụng'}</button>
        </div>}
        <div className="relative flex items-center">
          <textarea
            ref={composer}
            rows={1}
            onKeyDown={event=>{
              if (event.key==='Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode!==229) {
                event.preventDefault()
                if (!busy) event.currentTarget.form?.requestSubmit()
              }
            }}
            aria-label="Câu hỏi cho Gia sư AI" minLength={2} maxLength={4000}
            value={input}
            onChange={(e) => {
              if (!input.trim() && e.target.value.trim()) frame.startDraft()
              if (!e.target.value.trim()) frame.clear()
              setInput(e.target.value)
            }}
            placeholder={
              video ? video.label : tutorMode === 'socratic'
                ? 'Bạn cần gợi ý gì?'
                : 'Hỏi về bài học…'
            }
            disabled={!historyReady}
            className="studio-search max-h-36 min-h-12 w-full resize-none border bg-card text-foreground text-base sm:text-sm rounded-2xl pl-3.5 pr-12 py-3.5 focus:outline-none focus:ring-2 focus:ring-ai-500 focus:bg-card transition"
          />
          {isStreaming ? <button key="stop" type="button" onClick={stopReply} aria-label="Dừng trả lời"
            className="absolute right-2 rounded-full bg-foreground p-2.5 text-background" title="Dừng trả lời">
            <Square className="h-3.5 w-3.5 fill-current" />
          </button> : <button
            key="send" type="submit"
            disabled={cannotSend}
            className={`absolute right-2 p-2.5 rounded-full transition ${
              !cannotSend
                ? 'bg-primary text-primary-foreground hover:bg-primary/90'
                : 'text-slate-300 cursor-not-allowed'
            }`}
            aria-label="Gửi câu hỏi" title="Gửi câu hỏi"
          >
            <Send className="w-3.5 h-3.5" />
          </button>}
        </div>
        {isStreaming && <p className="sr-only" role="status">Đang trả lời. Bạn có thể dừng hoặc soạn câu tiếp theo.</p>}
        {!video && onSeek && <p className="text-xs text-muted-foreground mt-1.5 text-center">
          Chọn mốc thời gian trong nguồn để xem lại video
        </p>}
      </form>
    </div>
  );
}
