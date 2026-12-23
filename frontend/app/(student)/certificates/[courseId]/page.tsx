'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  Award,
  BookOpen,
  GraduationCap,
  Printer,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { studentApi } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { CompletionChecklist, type Completion } from '@/components/course/CompletionChecklist';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/ui/page-header';
import { ErrorState } from '@/components/ui/empty-state';
import { PageSkeleton } from '@/components/ui/page-skeleton';

import api from '@/lib/api';

type CertificateData = Completion & {
  courseId: string;
  courseTitle: string;
  studentName: string;
  studentEmail: string;
  certificateCode?: string | null;
  verificationUrl?: string | null;
  issuedAt: string | null;
};

function formatIssuedAt(value: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function CertificatePage() {
  const params = useParams();
  const courseId = (params?.courseId as string) || '';
  const { isAuthorized } = useRoleGuard(['student']);
  const { isLoading: authLoading } = useAuth();
  const [data, setData] = useState<CertificateData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadCertificate = useCallback(async () => {
    if (!courseId) return;
    setLoading(true);
    setError('');
    try {
      const response = await studentApi.getCertificate(courseId);
      setData(response.data?.data ?? null);
    } catch (err: any) {
      setError(
        err?.response?.data?.detail ||
          'Không thể kiểm tra điều kiện cấp chứng chỉ cho khóa học này.',
      );
    } finally {
      setLoading(false);
    }
  }, [courseId]);

  useEffect(() => {
    if (isAuthorized && !authLoading) void loadCertificate();
  }, [authLoading, isAuthorized, loadCertificate]);

  if (!isAuthorized || authLoading) {
    return <PageSkeleton />;
  }

  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="print:hidden">
          <PageHeader
            title={data?.isEligible ? 'Chứng nhận hoàn thành khóa học' : 'Điều kiện hoàn thành'}
            description="Xét bài học bắt buộc, bài tập, từng đề kiểm tra và điểm tổng kết theo quy định của khóa."
            badges={
              data?.isEligible ? [{ label: 'Đủ điều kiện', variant: 'success' as const }] : undefined
            }
            actions={[
              {
                label: 'Kiểm tra lại',
                icon: <RefreshCw className="h-3.5 w-3.5" />,
                onClick: () => void loadCertificate(),
              },
              { label: 'Khóa học của tôi', icon: <GraduationCap className="h-3.5 w-3.5" />, href: '/my-courses' },
            ]}
          />
        </div>

        {loading && (
          <Card className="p-8">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="mt-4 h-10 w-72" />
            <Skeleton className="mt-6 h-3 w-full" />
            <Skeleton className="mt-3 h-3 w-2/3" />
          </Card>
        )}

        {!loading && error && (
          <div className="space-y-3 print:hidden">
            <ErrorState message={error} actionLabel="Thử lại" onAction={() => void loadCertificate()} />
            <Button asChild variant="outline" size="sm">
              <Link href="/my-courses">Về danh sách khóa học của tôi</Link>
            </Button>
          </div>
        )}

        {!loading && !error && data && !data.isEligible && (
          <Card className="print:hidden">
            <CardContent className="space-y-5 p-6 sm:p-8">
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <Award className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-foreground">
                    {data.isComplete ? 'Đã hoàn thành khóa học' : 'Điều kiện còn thiếu'}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {data.courseTitle}
                  </p>
                </div>
              </div>

              <CompletionChecklist data={data} courseId={courseId} />
            </CardContent>
          </Card>
        )}

        {!loading && !error && data?.isEligible && !data.certificateCode && (
          <Card><CardContent className="space-y-4 p-6">
            <h2 className="font-semibold">Đã hoàn thành · {data.courseTitle}</h2>
            <p>{data.completedLessons} bài bắt buộc · {data.passedQuizzes} đề đạt · {data.gradedAssignments} bài tập đã chấm{data.grade != null && ` · Điểm tổng kết ${data.grade}/10`}</p>
            <Button onClick={async () => {
              setLoading(true)
              try { setData((await api.post(`/api/v1/student/certificates/${courseId}`)).data.data) }
              catch { setError('Chưa thể cấp chứng nhận. Vui lòng tải lại điều kiện.') }
              finally { setLoading(false) }
            }}>Nhận chứng nhận</Button>
          </CardContent></Card>
        )}
        {!loading && !error && data && data.isEligible && data.certificateCode && (
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_230px] print:block">
            <div
              id="certificate-print-root"
              className="relative overflow-hidden rounded-lg border-2 border-primary/25 bg-card p-6 sm:p-10"
            >
              <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10" />
              <div className="pointer-events-none absolute -bottom-20 -left-16 h-52 w-52 rounded-full bg-emerald-500/10" />

              <div className="relative space-y-6 text-center">
                <div className="flex flex-col items-center gap-2">
                  <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm">
                    <Award className="h-7 w-7" />
                  </span>
                  <p className="text-xs font-bold uppercase tracking-[0.3em] text-primary">
                    SmartTutor LMS · AI Tutoring Platform
                  </p>
                </div>

                <div className="space-y-2">
                  <h1 className="text-xl font-bold uppercase tracking-wide text-foreground sm:text-2xl">
                    Chứng nhận hoàn thành khóa học
                  </h1>
                  <p className="text-xs italic text-muted-foreground">Certificate of Completion</p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Chứng nhận học viên
                  </p>
                  <p className="text-2xl font-bold text-foreground sm:text-3xl">{data.studentName}</p>
                  <p className="mx-auto max-w-xl text-xs leading-relaxed text-muted-foreground">
                    đã hoàn thành toàn bộ bài giảng, tương tác cùng Trợ lý Gia sư AI và đạt yêu cầu
                    kiểm tra của khóa học
                  </p>
                  <p className="mx-auto max-w-2xl text-base font-bold text-primary sm:text-lg">
                    {data.courseTitle}
                  </p>
                </div>

                <div className="mx-auto grid max-w-xl gap-3 border-t border-primary/15 pt-5 text-left sm:grid-cols-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Ngày cấp
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">
                      {formatIssuedAt(data.issuedAt)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Bài giảng hoàn thành
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">
                      {data.completedLessons}/{data.totalLessons}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Bài kiểm tra đạt
                    </p>
                    <p className="mt-0.5 text-sm font-bold text-foreground">
                      {data.totalQuizzes > 0 ? `${data.passedQuizzes}/${data.totalQuizzes} đề` : 'Không bắt buộc'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-center gap-1 border-t border-primary/15 pt-5">
                  <p className="text-xs font-semibold text-foreground">
                    Cấp tự động bởi hệ thống SmartTutor LMS
                  </p>
                  {data.certificateCode && (
                    <p className="font-mono text-xs font-bold tracking-wider text-primary">
                      Mã xác thực chứng chỉ: {data.certificateCode}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Học viên: {data.studentEmail}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 xl:flex-col xl:items-start print:hidden">
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                Dùng “In / Lưu PDF” để tải chứng chỉ về máy hoặc nộp kèm hồ sơ.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/courses/${courseId}/learn`}>
                    <BookOpen className="h-3.5 w-3.5" />
                    Ôn lại bài giảng
                  </Link>
                </Button>
                <Button type="button" size="sm" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  In / Lưu PDF
                </Button>
              </div>
            </div>
            </div>
        )}
      </div>
    </main>
  );
}
