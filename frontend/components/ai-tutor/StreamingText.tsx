'use client';

import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Clock3 } from 'lucide-react';

interface StreamingTextProps {
  content: string;
  isStreaming?: boolean;
  /** Tin nhắn người dùng hiển thị nguyên văn; câu trả lời AI render markdown nhẹ. */
  renderMarkdown?: boolean;
  /** Bong bóng nền đậm (tin nhắn người dùng) cần chữ sáng. */
  inverted?: boolean;
  /**
   * Có callback thì mọi mốc [mm:ss–mm:ss] trong câu trả lời trở thành nút tua
   * video tới đúng thời điểm. Không có callback (nguồn thuộc bài học khác) thì
   * giữ nguyên văn bản để tránh nút bấm không tác dụng.
   */
  canSeek?: (seconds: number) => boolean;
  onTimestampSeek?: (seconds: number) => void;
}

// Mốc thời gian dạng mm:ss hoặc hh:mm:ss, có thể là một mốc hoặc một khoảng.
const CLOCK = String.raw`\d{1,3}:\d{2}(?::\d{2})?`;
const CITATION_RE = new RegExp(String.raw`\[\s*(?:Nguồn\s+(\d+)\s*\|[^\]\d]*?)?(${CLOCK})\s*(?:[–—−-]\s*(${CLOCK}))?\s*\]`, 'gi');
// Loại bỏ trích dẫn nội dung kiểu [Nguồn 1 | Tên bài dài dòng] hoặc [Nguồn 1] vì Nguồn tham khảo đã hiển thị bên dưới.
const REDUNDANT_SOURCE_RE = /[ \t]*\[\s*Nguồn\s+\d+(?:\s*\|\s*[^\]\n]*?)?\s*\]/gi;

/** Đổi "01:20" / "1:01:20" thành số giây. */
export function clockToSeconds(value: string): number | null {
  const parts = value.split(':').map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

/**
 * Rút gọn trích dẫn dài trong văn bản trả lời:
 * - [Nguồn 1 | ... 01:20–01:42] -> giữ mốc thời gian gọn (và linkify nếu tua được video)
 * - [Nguồn 1 | slide.pdf, trang 2] -> (trang 2)
 * - [Nguồn 1 | Tên bài học] hoặc [Nguồn 1] -> ẩn vì mục Nguồn tham khảo đã liệt kê bên dưới.
 */
function stripInlineSourceLabels(content: string): string {
  return content.replace(REDUNDANT_SOURCE_RE, (match) => {
    const clockMatch = match.match(new RegExp(String.raw`(${CLOCK})(?:\s*[–—−-]\s*(${CLOCK}))?`));
    if (clockMatch) {
      const time = clockMatch[2] ? `${clockMatch[1]}–${clockMatch[2]}` : clockMatch[1];
      return ` [${time}]`;
    }
    const pageMatch = match.match(/trang\s+(\d+)/i);
    if (pageMatch) {
      return ` (trang ${pageMatch[1]})`;
    }
    return '';
  });
}

/**
 * Biến trích dẫn [01:20–01:42] thành link markdown nội bộ `#seek=80`.
 * Chỉ thay khi đã đủ cặp ngoặc nên văn bản đang stream dở vẫn hiển thị bình thường.
 */
function linkifyCitations(content: string): string {
  return content.replace(CITATION_RE, (match, _source: string | undefined, start: string, end?: string) => {
    const seconds = clockToSeconds(start);
    if (seconds === null) return match;
    const time = end ? `${start}–${end}` : start;
    return `[${time}](#seek=${seconds})`;
  });
}

export default function StreamingText({
  content,
  isStreaming,
  renderMarkdown = true,
  inverted = false,
  onTimestampSeek,
  canSeek,
}: StreamingTextProps) {
  // Một số model chèn ngoặc full-width 【】 quanh mốc thời gian; chuẩn hóa để
  // trích dẫn hiển thị nhất quán dạng [00:12–00:38].
  const normalizedContent = stripInlineSourceLabels(
    content
      .replace(/【/g, '[')
      .replace(/】/g, ']')
      .replace(/\[\[/g, '[')
      .replace(/\]\]/g, ']'),
  ).replace(/ +([.,;:!?])/g, '$1');

  const preparedContent = onTimestampSeek
    ? linkifyCitations(normalizedContent)
    : normalizedContent;

  const cursor = isStreaming ? (
    <span
      className={`ml-1 inline-block h-4 w-2 animate-pulse rounded-sm align-middle ${
        inverted ? 'bg-primary-foreground' : 'bg-ai-600'
      }`}
    />
  ) : null;

  if (!renderMarkdown) {
    return (
      <div
        className={`whitespace-pre-wrap leading-relaxed ${
          inverted ? 'text-primary-foreground' : 'text-foreground'
        }`}
      >
        {content}
        {cursor}
      </div>
    );
  }

  return (
    <div className="prose prose-sm min-w-0 max-w-none leading-relaxed [overflow-wrap:anywhere] [&_p+p]:mt-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 text-foreground prose-headings:mt-3 prose-headings:mb-1.5 prose-headings:font-bold prose-headings:text-foreground prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-strong:text-foreground prose-code:rounded prose-code:bg-muted prose-code:px-1 prose-code:py-0.5 prose-code:font-mono prose-code:text-[0.85em] prose-code:before:content-none prose-code:after:content-none prose-pre:overflow-x-auto prose-pre:rounded-lg prose-pre:bg-slate-900 prose-pre:p-3 prose-pre:text-xs prose-pre:text-slate-100">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ href, children }) => {
            // Link nội bộ do linkifyCitations tạo ra → tua video, không mở tab mới.
            if (href?.startsWith('#seek=')) {
              const seconds = Number(href.slice('#seek='.length));
              if (!Number.isFinite(seconds) || !onTimestampSeek || (canSeek && !canSeek(seconds))) return <>{children}</>;
              if (onTimestampSeek) {
                return (
                  <button
                    type="button"
                    onClick={() => onTimestampSeek(seconds)}
                    title="Bấm để tua video tới đoạn giảng viên nhắc tới"
                    className="mx-0.5 inline-flex items-baseline gap-1 rounded border border-ai-200 dark:border-ai-800 bg-ai-50 dark:bg-ai-950/60 px-1.5 py-0.5 align-baseline font-mono text-[0.78em] font-semibold text-ai-800 dark:text-ai-300 no-underline transition-colors hover:border-ai-400 hover:bg-ai-100 dark:hover:bg-ai-950/60"
                  >
                    <Clock3 className="h-3 w-3 self-center" aria-hidden />
                    {children}
                  </button>
                );
              }
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-ai-700 dark:text-ai-300 underline underline-offset-2"
              >
                {children}
              </a>
            );
          },
          table: ({ children }) => (
            <div className="my-2 max-w-full overflow-x-auto">
              <table className="w-full border-collapse text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => (
            <th className="border border-border bg-background px-2 py-1 text-left font-semibold">
              {children}
            </th>
          ),
          td: ({ children }) => (
            <td className="border border-border px-2 py-1 align-top">{children}</td>
          ),
        }}
      >
        {preparedContent}
      </ReactMarkdown>
      {cursor}
    </div>
  );
}
