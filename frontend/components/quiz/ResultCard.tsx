'use client';

import React from 'react';
import Link from 'next/link';
import { Award, RotateCcw, PlayCircle, LayoutDashboard, ArrowLeft } from 'lucide-react';

interface ResultCardProps {
  score: number;
  totalQuestions: number;
  onRetry?: () => void;
  courseId?: string | number;
  lessonId?: string | number;
}

export default function ResultCard({
  score,
  totalQuestions,
  onRetry,
  courseId = '1',
  lessonId = '1',
}: ResultCardProps) {
  const percentage = Math.round((score / totalQuestions) * 100);
  const isPassed = percentage >= 70;

  return (
    <div className="bg-card border border-border rounded-lg p-4 sm:p-5 shadow-sm text-center max-w-md mx-auto space-y-6">
      <div
        className={`w-20 h-20 rounded-full mx-auto flex items-center justify-center shadow-lg ${
          isPassed
            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300 shadow-emerald-100'
            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 shadow-amber-100'
        }`}
      >
        <Award className="w-10 h-10" />
      </div>

      <div className="space-y-1">
        <h3 className="text-2xl font-bold text-foreground">
          {isPassed ? 'Chúc mừng bạn đã đạt!' : 'Cần cố gắng thêm nhé!'}
        </h3>
        <p className="text-xs text-muted-foreground">
          Kết quả bài trắc nghiệm củng cố kiến thức bài học
        </p>
      </div>

      <div className="bg-background rounded-lg p-4 border border-border flex justify-around items-center">
        <div>
          <p className="text-xs text-muted-foreground font-medium">Đúng</p>
          <p className="text-xl font-bold text-emerald-600 dark:text-emerald-300">
            {score} / {totalQuestions}
          </p>
        </div>
        <div className="h-8 w-px bg-muted" />
        <div>
          <p className="text-xs text-muted-foreground font-medium">Tỷ lệ</p>
          <p className={`text-xl font-bold ${isPassed ? 'text-brand-600 dark:text-brand-300' : 'text-amber-600 dark:text-amber-300'}`}>
            {percentage}%
          </p>
        </div>
      </div>

      {/* ── Các nút điều hướng thông minh (Smart Actions) ── */}
      <div className="space-y-2.5 pt-2">
        {/* Nút chính: Quay lại bài học để tiếp tục xem bài giảng */}
        <Link
          href={`/courses/${courseId}/learn?lessonId=${lessonId}`}
          className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg font-bold text-xs sm:text-sm bg-brand-600 hover:bg-brand-700 text-white transition shadow-md shadow-brand-100"
        >
          <PlayCircle className="w-4 h-4" />
          <span>Tiếp tục bài giảng (Quay lại bài học)</span>
        </Link>

        {/* Nút làm lại bài kiểm tra */}
        {onRetry && (
          <button
            onClick={onRetry}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-semibold text-xs sm:text-sm bg-muted hover:bg-muted text-secondary-foreground transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Làm lại bài kiểm tra</span>
          </button>
        )}

        {/* Lối tắt về Bàn học */}
        <Link
          href="/dashboard"
          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 text-xs text-muted-foreground hover:text-secondary-foreground transition"
        >
          <LayoutDashboard className="w-3.5 h-3.5" />
          <span>Về Bàn học (Dashboard)</span>
        </Link>
      </div>
    </div>
  );
}
