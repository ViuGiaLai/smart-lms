'use client';

import React, { useState, useRef, useEffect } from 'react';
import { X, Send, Sparkles, RefreshCw, AlertCircle, Bot, ShieldCheck, HelpCircle, Lightbulb, BookOpen, PenTool } from 'lucide-react';
import ChatMessage from './ChatMessage';
import { useAIChat } from '@/lib/hooks/useAIChat';
import { TutorMode } from '@/types';

interface ChatBoxProps {
  lessonId: string;
  courseId?: string;
  lessonTitle?: string;
  initialPrompt?: string;
  /** Tua trình phát tới mốc trích dẫn khi người học bấm timestamp trong câu trả lời. */
  onClose?: () => void;
  onSeek?: (seconds: number) => void;
}

export default function ChatBox({
  lessonId,
  courseId = '1',
  lessonTitle,
  initialPrompt,
  onClose,
  onSeek,
}: ChatBoxProps) {
  const [input, setInput] = useState('');
  const [tutorMode, setTutorMode] = useState<TutorMode>('socratic');

  const { messages, isStreaming, sendMessage, clearMessages } = useAIChat({
    courseId,
    lessonId,
    tutorMode,
  });
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const autoPromptSentRef = useRef(false);

  useEffect(() => {
    const prompt = initialPrompt?.trim();
    if (!prompt || autoPromptSentRef.current) return;
    autoPromptSentRef.current = true;
    sendMessage(prompt);
  }, [initialPrompt, sendMessage]);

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

  const latestCompletedAssistantMessageId = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === 'assistant' &&
        !message.isStreaming &&
        Boolean(message.content.trim()) &&
        !message.content.trim().startsWith('⚠️'),
    )?.id;

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isStreaming]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isStreaming) return;
    sendMessage(input.trim());
    setInput('');
  };

  const handleQuickPrompt = (prompt: string) => {
    if (isStreaming) return;
    sendMessage(prompt);
  };

  return (
    <div className="flex flex-col h-full bg-background border-l border-border font-sans">
      {/* ── Header ── */}
      <div className="px-4 py-2.5 bg-card border-b border-border flex items-center justify-between shrink-0 shadow-sm">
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
          onClick={clearMessages}
          title="Xóa lịch sử trò chuyện"
          className="text-muted-foreground hover:text-secondary-foreground hover:bg-muted p-1.5 rounded-lg transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
        {onClose && <button type="button" aria-label="Đóng gia sư AI" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>}
        </div>
      </div>

      {/* ── Tutor Mode Selector (Socratic vs Direct vs Practice) ── */}
      <div className="px-3 py-1.5 bg-muted border-b border-border flex items-center justify-between text-xs">
        <span className="text-xs sr-only">Chế độ:</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTutorMode('socratic')}
            className={`px-2 py-0.5 rounded text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'socratic'
                ? 'bg-ai-600 text-white shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Dạy theo tư duy: Gợi ý từng bước, hỏi ngược để học viên tự ngộ ra"
          >
            <Lightbulb className="w-3 h-3" /> Gợi mở (Socratic)
          </button>
          <button
            type="button"
            onClick={() => setTutorMode('direct')}
            className={`px-2 py-0.5 rounded text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'direct'
                ? 'bg-ai-600 text-white shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Giải thích trực tiếp toàn diện"
          >
            <BookOpen className="w-3 h-3" /> Trực tiếp
          </button>
          <button
            type="button"
            onClick={() => setTutorMode('practice')}
            className={`px-2 py-0.5 rounded text-xs font-medium transition flex items-center gap-1 ${
              tutorMode === 'practice'
                ? 'bg-ai-600 text-white shadow-sm'
                : 'bg-card text-secondary-foreground hover:bg-muted'
            }`}
            title="Luyện tập & bài tập tương tự"
          >
            <PenTool className="w-3 h-3" /> Luyện tập
          </button>
        </div>
      </div>

      {/* ── Anti-hallucination Badge ── */}
      <div className="px-3.5 py-1.5 bg-ai-50/70 dark:bg-ai-950/60 border-b border-ai-100/60 dark:border-ai-800 flex items-center gap-1.5 text-xs text-ai-700 dark:text-ai-300 font-medium">
        <ShieldCheck className="w-3.5 h-3.5 text-ai-600 dark:text-ai-300 shrink-0" />
        <span className="truncate">
          {tutorMode === 'socratic'
            ? 'Triết lý Socratic: Dạy theo tư duy · Không giải hộ'
            : 'Bám sát học liệu bài học · Trích dẫn mốc thời gian'}
        </span>
      </div>

      {/* ── Messages Container ── */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-4 text-muted-foreground space-y-3">
            <div className="w-11 h-11 rounded-lg bg-ai-50 dark:bg-ai-950/60 text-ai-600 dark:text-ai-300 flex items-center justify-center shadow-inner">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-bold text-foreground">
                {tutorMode === 'socratic' ? 'Gia sư Gợi mở Tư duy' : 'Gia sư Trực tiếp'}
              </p>
              <p className="text-xs text-muted-foreground max-w-[260px] leading-relaxed">
                {tutorMode === 'socratic'
                  ? 'Mình sẽ không giải hộ ngay mà đồng hành cùng bạn tìm ra gốc rễ vấn đề, gợi ý từng bước cho đến khi bạn tự giải được.'
                  : 'Mình giải thích chi tiết dựa trên video, slide bài học và trích dẫn mốc thời gian chính xác.'}
              </p>
            </div>

            {/* Quick Prompts tailored to active mode */}
            <div className="w-full space-y-1.5 pt-2">
              <p className="text-xs uppercase font-bold text-muted-foreground tracking-wider text-left">
                Gợi ý câu hỏi:
              </p>
              {quickPromptsByMode[tutorMode].map((qp, idx) => (
                <button
                  key={idx}
                  onClick={() => handleQuickPrompt(qp)}
                  className="w-full text-left text-xs bg-card hover:bg-ai-50 dark:hover:bg-ai-950/60 hover:text-ai-700 dark:hover:text-ai-300 hover:border-ai-300 border border-border text-secondary-foreground px-3 py-2 rounded-lg transition shadow-sm flex items-center gap-2 group"
                >
                  <Sparkles className="w-3 h-3 text-ai-500 group-hover:scale-110 transition-transform shrink-0" />
                  <span className="truncate">{qp}</span>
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

      {latestCompletedAssistantMessageId && !isStreaming && (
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

      {/* ── Input Form ── */}
      <form onSubmit={handleSubmit} className="p-3 bg-card border-t border-border shrink-0">
        <div className="relative flex items-center">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              tutorMode === 'socratic'
                ? 'Nhập câu hỏi hoặc bài tập bạn muốn được gợi mở...'
                : 'Hỏi về nội dung slide hoặc video bài giảng...'
            }
            disabled={isStreaming}
            className="w-full bg-muted text-foreground text-xs rounded-lg pl-3.5 pr-11 py-2.5 focus:outline-none focus:ring-2 focus:ring-ai-500 focus:bg-card transition"
          />
          <button
            type="submit"
            disabled={!input.trim() || isStreaming}
            className={`absolute right-1.5 p-1.5 rounded-lg transition ${
              input.trim() && !isStreaming
                ? 'bg-ai-600 text-white hover:bg-ai-700 shadow-sm'
                : 'text-slate-300 cursor-not-allowed'
            }`}
            title="Gửi câu hỏi"
          >
            <Send className="w-3.5 h-3.5" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground mt-1.5 text-center">
          Bấm mốc thời gian ở nguồn để xem lại đúng đoạn video
        </p>
      </form>
    </div>
  );
}
