import Link from 'next/link';
import { Sparkles } from 'lucide-react';

export function ReviewLessonLink({courseId, lessonId}: {courseId: string | number; lessonId: number}) {
  const prompt = 'Dựa trên học liệu của bài này, hãy giải thích các ý dễ nhầm, dẫn nguồn và đặt 3 câu hỏi để tôi tự luyện tập.';
  const search = new URLSearchParams({lessonId: String(lessonId), askAI: 'true', ask: prompt});
  return <Link href={`/courses/${courseId}/learn?${search}`}
    className="inline-flex items-center gap-1.5 py-1 text-xs font-semibold text-primary hover:underline">
    <Sparkles className="h-3.5 w-3.5" aria-hidden />Ôn bài với AI
  </Link>;
}
