'use client';

import type {VideoFrame} from '@/components/course/video-bridge'
import { lmsFetch } from '@/lib/session-request'
import { useState, useCallback, useEffect, useRef } from 'react';
import { ChatMessage, ChatSourceRef } from '@/types';

interface UseAIChatOptions {
  courseId: string;
  lessonId?: string;
  sessionId?: string;
  videoSecond?: number;
  localCues?: import('@/components/course/video-study').Cue[];
  tutorMode?: 'socratic' | 'direct' | 'practice';
}

interface UseAIChatReturn {
  messages: ChatMessage[];
  isLoading: boolean;
  isStreaming: boolean;
  error: string | null;
  sendMessage: (content: string, attachment?:VideoFrame) => Promise<void>;
  clearMessages: () => Promise<void>;
  stopReply: () => void;
  hasOlder: boolean;
  loadOlder: () => Promise<void>;
  historyReady: boolean;
  currentSessionId: string | null;
}

const MAX_SAVED_MESSAGES = 40;

function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
}

function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem('accessToken');
  } catch {
    return null;
  }
}

interface ServerChatMessage {
  frame?: ChatMessage['frame'];
  id?: unknown;
  role?: unknown;
  content?: unknown;
  sources?: unknown;
  timestamp?: unknown;
  feedback?: unknown;
}

type HistoryPage = { messages: ChatMessage[]; before: number | null }

async function fetchServerHistory(
  courseId: string,
  lessonId: number,
  signal: AbortSignal,
  before?: number,
): Promise<HistoryPage | null> {
  const token = getAccessToken();
  if (!token) return null;
  try {
    const res = await lmsFetch(
      `${getApiBaseUrl()}/api/v1/ai-tutor/history?lesson_id=${lessonId}&limit=${MAX_SAVED_MESSAGES}${before ? `&before=${before}` : ''}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      },
    );
    if (!res.ok) return null;
    const payload = await res.json();
    const rows: ServerChatMessage[] = Array.isArray(payload?.data) ? payload.data : [];
    const messages = rows
      .filter(
        (row) =>
          row &&
          (row.role === 'user' || row.role === 'assistant') &&
          typeof row.content === 'string' &&
          row.content.trim().length > 0,
      )
      .map<ChatMessage>((row, index) => {
        const sources = Array.isArray(row.sources)
          ? (row.sources.filter((item) => item !== null && item !== undefined) as Array<
              string | ChatSourceRef
            >)
          : [];
        return {
          id: typeof row.id === 'string' && row.id ? row.id : `server-${lessonId}-${index}`,
          serverId:
            typeof row.id === 'string' && row.id.startsWith('db-') ? row.id : undefined,
          role: row.role as 'user' | 'assistant',
          content: row.content as string,
          frame: row.frame,
          timestamp:
            typeof row.timestamp === 'string' && row.timestamp
              ? row.timestamp
              : new Date().toISOString(),
          isStreaming: false,
          feedback:
            row.feedback === 'up' || row.feedback === 'down' ? row.feedback : null,
          metadata:
            sources.length > 0
              ? { courseId, lessonId: String(lessonId), sources }
              : { courseId, lessonId: String(lessonId) },
        };
      });
    return {messages, before: payload.nextBefore ?? null}
  } catch {
    return null;
  }
}


/**
 * Phiên trò chuyện thuộc về đúng người dùng, khóa học và bài học. Không dùng
 * session id ngẫu nhiên để việc đóng/mở panel vẫn khôi phục được hội thoại.
 */
function getHistoryStorageKey(courseId: string, lessonId?: string): string | null {
  if (typeof window === 'undefined' || !lessonId) return null;
  try {
    const storedUser = window.localStorage.getItem('currentUser');
    const user = storedUser ? JSON.parse(storedUser) : null;
    const userScope = user?.id || user?.email;
    if (!userScope) return null;
    return `smart-lms:ai-tutor:${encodeURIComponent(String(userScope))}:${courseId}:${lessonId}`;
  } catch {
    return null;
  }
}

/**
 * Đọc lỗi thật từ Response của backend thay vì luôn báo "AI Service chưa sẵn sàng".
 * Backend trả JSON `{detail}` cho lỗi 401/403/404/422, hoặc SSE `{error}` khi AI lỗi.
 */
async function readErrorMessage(response: Response): Promise<string> {
  const fallback = `Trợ lý AI trả về lỗi ${response.status}. Vui lòng thử lại.`;
  try {
    const text = await response.text();
    if (!text.trim()) return fallback;
    try {
      const parsed = JSON.parse(text);
      const detail = parsed?.detail ?? parsed?.error ?? parsed?.message;
      if (typeof detail === 'string' && detail.trim()) return detail;
      if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg);
    } catch {
      return fallback;
    }
  } catch {
    /* không đọc được body: dùng thông báo mặc định */
  }
  return fallback;
}

export function useAIChat({
  courseId,
  lessonId,
  videoSecond,
  localCues,
  tutorMode = 'socratic',
}: UseAIChatOptions): UseAIChatReturn {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyReady, setHistoryReady] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [before, setBefore] = useState<number | null>(null)
  const historyController = useRef<AbortController | null>(null)
  // Đánh dấu người dùng đã thao tác (gửi/xóa) để phản hồi lịch sử đến muộn
  // không ghi đè nội dung đang hiển thị.
  const hasLocalActivityRef = useRef(false);

  // Khôi phục sau hydration để không tạo khác biệt HTML giữa server và client.
  // Recheck enrollment server-side before displaying private chat history.
  useEffect(() => {
    setBefore(null)
    setHistoryReady(false);
    setMessages([]);
    setError(null);
    setIsStreaming(false);
    setIsLoading(false);

    const numericLessonId = Number(lessonId);
    if (!Number.isInteger(numericLessonId) || numericLessonId <= 0) {
      setHistoryReady(true)
      return
    }

    hasLocalActivityRef.current = false;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      controller.abort()
      setError('Chưa tải được hội thoại trước. Bạn vẫn có thể đặt câu hỏi mới.')
      setHistoryReady(true)
    }, 7000)
    void fetchServerHistory(courseId, numericLessonId, controller.signal).then((serverMessages) => {
      window.clearTimeout(timeout)
      if (controller.signal.aborted || hasLocalActivityRef.current) return;
      if (!serverMessages) setError('Chưa tải được lịch sử trò chuyện.')
      setMessages(serverMessages?.messages ?? [])
      setBefore(serverMessages?.before ?? null)
      setHistoryReady(true);
    });

    return () => {
      window.clearTimeout(timeout)
      controller.abort()
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      historyController.current?.abort()
      historyController.current = null
    };
  }, [courseId, lessonId]);

  const loadOlder = useCallback(async () => {
    if (!before || isLoading || isStreaming || historyController.current) return
    const controller = new AbortController()
    historyController.current = controller
    setIsLoading(true)
    setError(null)
    const timer = window.setTimeout(() => controller.abort(), 12000)
    try {
      const page = await fetchServerHistory(courseId, Number(lessonId), controller.signal, before)
      if (historyController.current !== controller) return
      if (!page) setError('Không tải được tin nhắn cũ. Vui lòng thử lại.')
      else {
        setMessages(current => [...page.messages, ...current])
        setBefore(page.before)
      }
    } finally {
      window.clearTimeout(timer)
      if (historyController.current === controller) {
        historyController.current = null
        setIsLoading(false)
      }
    }
  }, [courseId, lessonId, isStreaming, isLoading, before])

  const stopReply = useCallback(() => {
    const active = abortControllerRef.current
    if (!active) return
    abortControllerRef.current = null
    active.abort()
    setMessages(rows => rows.map(row => row.isStreaming ? {
      ...row, content: ('⚠️ Đã dừng trả lời.\n\n' + row.content).trim(), isStreaming: false
    } : row))
    setIsStreaming(false)
    setIsLoading(false)
  }, [])

  const clearMessages = useCallback(async () => {
    if (isStreaming || isLoading || !historyReady) return
    const token = getAccessToken()
    setIsLoading(true)
    try {
      const res = await lmsFetch(`${getApiBaseUrl()}/api/v1/ai-tutor/history?lesson_id=${Number(lessonId)}`, {
        method: 'DELETE', headers: {Authorization: `Bearer ${token}`},
        signal: AbortSignal.timeout(12000),
      })
      if (!res.ok) throw new Error()
      hasLocalActivityRef.current = true
      setMessages([])
      setBefore(null)
      const key = getHistoryStorageKey(courseId, lessonId)
      if (key) { try { localStorage.removeItem(key) } catch {} }
      setError(null)
    } catch {
      setError('Chưa xóa được hội thoại. Vui lòng thử lại.')
    } finally {
      setIsLoading(false)
    }
  }, [courseId, lessonId, isStreaming, isLoading, historyReady]);

  const sendMessage = useCallback(
    async (content: string, attachment?:VideoFrame) => {
      const numericLessonId = Number(lessonId);
      if (content.trim().length < 2 || isStreaming || isLoading || !historyReady || abortControllerRef.current) return;
      if (!Number.isInteger(numericLessonId) || numericLessonId <= 0) {
        setError('Không xác định được bài học hiện tại. Vui lòng mở lại bài học rồi thử lại.');
        return;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      hasLocalActivityRef.current = true;

      setIsLoading(true);
      setError(null);

      // Lịch sử gần nhất giúp AI hiểu câu hỏi tiếp nối ("nó", "ví dụ đó"...).
      // Chỉ gửi nội dung hội thoại, không gửi metadata/nguồn.
      const history = messages
        .filter((message) => !message.isStreaming && message.content.trim() && !message.content.startsWith('⚠️'))
        .slice(-6)
        .map((message) => ({
          role: message.role,
          content: message.content.slice(0, 1500),
        }));

      // 1. Thêm tin nhắn của User
      const userMessage: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: content.trim(),
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMessage]);

      // 2. Tạo tin nhắn phản hồi đang streaming của Assistant
      const assistantMessageId = `assistant-${Date.now()}`;
      const assistantMessage: ChatMessage = {
        id: assistantMessageId,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        isStreaming: true,
        // Giữ ngữ cảnh để nguồn trích dẫn có thể mở lại đúng khóa/bài học.
        metadata: { courseId: String(courseId), lessonId: String(lessonId ?? '') },
      };
      setMessages((prev) => [...prev, assistantMessage]);

      // Render Markdown at most once per frame, even when a network packet
      // carries many events. Always flush the last frame before final status.
      let frame: number | undefined
      let accumulated = ''
      const flush = () => {
        if (frame !== undefined) cancelAnimationFrame(frame)
        frame = undefined
        if (controller.signal.aborted || !accumulated) return
        const content = accumulated
        setMessages(prev => prev.map(m => m.id === assistantMessageId ? {...m, content} : m))
      }
      try {
        setIsLoading(false);
        setIsStreaming(true);

        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
        const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
        const numericCourseId = Number(courseId);

        let receivedEnd = false;
        let streamError: string | null = null;

        const appendText = (piece: string) => {
          accumulated += piece;
          if (frame === undefined) frame = requestAnimationFrame(flush);
        };

        const applySources = (rawSources: unknown) => {
          if (!Array.isArray(rawSources)) return;
          // Giữ nguyên object nguồn (filename, start_seconds…) để ChatMessage
          // dựng được liên kết xem lại đoạn video; chuỗi cũ vẫn được chấp nhận.
          const refs: Array<string | ChatSourceRef> = rawSources
            .filter((s) => s !== null && s !== undefined)
            .map((s) => (typeof s === 'string' ? s : (s as ChatSourceRef)));
          if (refs.length === 0) return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? { ...m, metadata: { ...(m.metadata || {}), sources: refs } }
                : m,
            ),
          );
        };

        /**
         * Xử lý MỘT dòng `data:` của SSE. Tách riêng khỏi vòng đọc để có thể
         * xử lý cả dòng cuối còn dở trong buffer.
         */
        const handleDataLine = (line: string) => {
          if (!line.startsWith('data:')) return;
          const dataStr = line.slice(5).trim();
          if (!dataStr) return;
          if (dataStr === '[DONE]') {
            receivedEnd = true;
            return;
          }
          try {
            const parsed = JSON.parse(dataStr);
            if (parsed.type === 'frame_saved' && attachment && parsed.frame) {
              setMessages(prev => prev.map(m => m.id === userMessage.id ? { ...m, frame: parsed.frame } : m))
              return
            }
            if (parsed.done || parsed.type === 'done') {
              receivedEnd = true;
              return;
            }
            if (parsed.type === 'error' || parsed.error) {
              streamError = String(parsed.error || 'Trợ lý AI gặp lỗi không xác định.');

              return;
            }
            if (parsed.type === 'message_saved' && typeof parsed.id === 'string') {
              // Backend lưu câu trả lời xong mới trả ID thật; gắn vào tin nhắn
              // để nút đánh giá hữu ích/không hữu ích gọi đúng bản ghi.
              const savedId = parsed.id;
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMessageId ? { ...m, serverId: savedId } : m,
                ),
              );
              return;
            }
            if (parsed.type === 'sources') {
              applySources(Array.isArray(parsed.data) ? parsed.data : parsed.sources);
              return;
            }
            const textPiece =
              parsed.token || parsed.content || (parsed.type === 'chunk' ? parsed.content : null);
            if (textPiece) {
              appendText(String(textPiece));

              return;
            }
            // Backend cũ trả thẳng {answer: "..."} (không streaming)
            if (typeof parsed.answer === 'string' && parsed.answer) {
              appendText(parsed.answer);

            }
          } catch {
            // Không phải JSON: coi là văn bản thuần đã stream
            appendText(dataStr);

          }
        };

        const at = attachment?.second ?? videoSecond
        const excerpt = at === undefined ? '' : localCues?.filter(c =>
          c.start <= at + 4 && (c.end ?? c.start) >= at - 55
        ).slice(-16).map(c => c.text).join(' ').slice(-1200)
        const res = await lmsFetch(`${apiUrl}/api/v1/ai-tutor/chat`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            question: content.trim(),
            ...(excerpt ? { personal_caption: excerpt } : {}),
            ...(attachment ? { video_second:attachment.second, frame:{video_id:attachment.videoId, jpeg:attachment.image.split(',')[1]} }
              : videoSecond === undefined ? {} : {video_second: Math.floor(videoSecond)}),
            // Không gửi course_id nếu client không có mã khóa hợp lệ: backend sẽ
            // đối chiếu với khóa thật của bài học, tránh gán nhầm ngữ cảnh.
            ...(Number.isInteger(numericCourseId) && numericCourseId > 0
              ? { course_id: numericCourseId }
              : {}),
            lesson_id: numericLessonId,
            tutor_mode: tutorMode,
            ...(history.length > 0 ? { chat_history: history } : {}),
          }),
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          streamError = await readErrorMessage(res);
        } else {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          // SSE frame có thể bị cắt ngang giữa hai lần đọc mạng → phải giữ
          // lại phần dòng dở, nếu không JSON sẽ vỡ và rơi vào nhánh văn bản thuần.
          let lineBuffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            lineBuffer += decoder.decode(value, { stream: true });
            const lines = lineBuffer.split('\n');
            lineBuffer = lines.pop() ?? '';
            for (const line of lines) {
              handleDataLine(line.trim());
            }
          }

          lineBuffer += decoder.decode();
          if (lineBuffer.trim()) {
            handleDataLine(lineBuffer.trim());
          }
        }

        if (controller.signal.aborted) return;
        if (frame !== undefined) flush()
        if (!receivedEnd && !streamError) streamError = 'Phản hồi bị gián đoạn. Hãy thử lại.';
        if (streamError) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? {
                    ...m,
                    content: accumulated.trim()
                      ? `⚠️ ${streamError}\n\n${accumulated}`
                      : `⚠️ ${streamError}`,
                  }
                : m,
            ),
          );
        } else if (!accumulated.trim()) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? { ...m, content: '⚠️ Trợ lý AI không trả về nội dung. Vui lòng thử lại.' }
                : m,
            ),
          );
        }
      } catch (err: any) {
        if (frame !== undefined) flush()
        if (!controller.signal.aborted && err?.name !== 'AbortError') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMessageId
                ? {
                    ...m,
                    content:
                      `⚠️ Không kết nối được tới Gia sư AI. Vui lòng thử lại sau.\n\n${m.content}`,
                  }
                : m,
            ),
          );
        }
      } finally {
        if (frame !== undefined) cancelAnimationFrame(frame)
        if (controller.signal.aborted || abortControllerRef.current !== controller) return;
        abortControllerRef.current = null;
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMessageId ? { ...m, isStreaming: false } : m)),
        );
        setIsStreaming(false);
        setIsLoading(false);
      }
    },
    [courseId, lessonId, videoSecond, localCues, tutorMode, isStreaming, isLoading, historyReady, messages],
  );

  return {
    messages,
    isLoading,
    isStreaming,
    error,
    sendMessage,
    clearMessages,
    stopReply,
    hasOlder: before !== null,
    loadOlder,
    historyReady,
    currentSessionId: null,
  };
}
