'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { QuickPractice } from '@/components/course/QuickPractice';
import { CourseLookup } from '@/components/course/CourseLookup';
import CourseCover from '@/components/course/CourseCover';
import { ArrowRight, ArrowUpRight, BookOpen, Sparkles } from 'lucide-react';
import { PublicShell } from '@/components/layout/PublicShell';
import { useAuth } from '@/lib/auth-context'
import { coursesApi } from '@/lib/api';

interface CourseItem {
  id: string | number;
  title: string;
  slug?: string;
  description?: string;
  shortDescription?: string;
  thumbnail?: string;

  totalStudents?: number;
  totalLessons?: number;
  instructor?: { fullName?: string };
  category?: { name?: string } | string;
  categoryName?: string;
  gradeLabel?: string;
  educationLevelName?: string;
  level?: string;
}



export default function HomePage() {
  const {user} = useAuth()
  const courses = useQuery<CourseItem[]>({
    queryKey:['home','courses'],
    queryFn: async () => (await coursesApi.getAll({limit:6,sortBy:'popularity',ready:true})).data.data,
  })
  const workspace = user?.role === 'admin' ? '/admin-dashboard' : user?.role === 'instructor' ? '/instructor-dashboard' : '/dashboard'
  return <PublicShell>
    <div className="mx-auto max-w-7xl px-4 py-4 sm:px-8 sm:py-7">
      <section className="launch grid items-center gap-7 rounded-[28px] px-4 py-6 sm:px-8 sm:py-10 md:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)] lg:gap-12 lg:px-12">
        <div className="min-w-0">
          <p className="mb-5 flex items-center gap-2 text-sm font-medium text-[#89e9c9]"><Sparkles size={18}/> Học trực tuyến cùng Gia sư AI</p>
          <h1 className="text-[clamp(2rem,4.1vw,3.8rem)] font-bold leading-[1.16] tracking-[-.048em] text-white">Học từng bài.<br/><span className="text-[#98f5cd]">Hiểu từng câu sai.</span></h1>
          <p className="mt-5 max-w-md text-sm leading-6 text-[#c6d7d2] sm:text-base sm:leading-7">Học theo bài giảng, hỏi AI ngay khi chưa hiểu và luyện lại những câu bạn còn vướng.</p>
          <CourseLookup/>
          {user && <Link href={workspace} className="mt-5 inline-flex items-center gap-2 font-semibold text-white hover:underline">Trở lại {user.role==='student'?'góc học tập':'không gian làm việc'} <ArrowUpRight size={16}/></Link>}
        </div>
        <QuickPractice/>
      </section>
      <section className="my-8">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold sm:text-2xl">Khóa học nổi bật</h2>
          <Link href="/courses" className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-primary hover:underline">Xem tất cả <ArrowRight size={16}/></Link>
        </div>
        {courses.isError ? <button className="rounded-xl border p-4" onClick={()=>void courses.refetch()}>Chưa tải được khóa học. Tải lại</button> :
          courses.isLoading ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" role="status" aria-label="Đang tải khóa học">
            {Array.from({length:6},(_,i)=><div key={i} className="animate-pulse rounded-2xl border bg-card">
              <div className="aspect-[2.22] rounded-t-2xl bg-muted"/><div className="space-y-3 p-4">
                <div className="h-3 w-24 rounded bg-muted"/><div className="h-10 rounded bg-muted"/><div className="h-3 w-1/3 rounded bg-muted"/>
              </div></div>)}</div> :
          !courses.data?.length ? <p className="rounded-xl border p-6 text-muted-foreground">Chưa có khóa học công khai.</p> :
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{courses.data.map(course=>
            <Link key={course.id} href={'/courses/'+(course.slug||course.id)} className="soft-enter group overflow-hidden rounded-2xl border bg-card transition-colors hover:border-primary">
              <div className="relative aspect-[2.22] overflow-hidden bg-muted"><CourseCover src={course.thumbnail} alt={course.title} fill sizes="(max-width: 640px) 100vw, 400px" className="object-cover transition-transform duration-300 group-hover:scale-105"/></div>
              <div className="p-4"><p className="flex items-center gap-2 text-xs font-medium text-primary"><BookOpen size={14}/>{course.totalLessons} bài học</p>
                <h3 className="mt-2 line-clamp-2 text-base font-semibold">{course.title}</h3>
                <p className="mt-2 text-xs text-muted-foreground">{course.instructor?.fullName}</p></div>
            </Link>)}</div>}
      </section>
      <section id="about" className="grid gap-6 border-t py-8 md:grid-cols-3">
        {['Học theo giáo trình','Hỏi Gia sư AI','Luyện lại câu sai'].map((title,i)=><div key={title}>
          <span className="font-mono text-xs text-primary">0{i+1}</span><h2 className="my-2 text-base font-semibold">{title}</h2>
          <p className="leading-6 text-muted-foreground">{['Chọn khóa học hoặc tham gia lớp bằng mã mời của giảng viên.','Mở Gia sư AI trong bài giảng để đặt câu hỏi và đối chiếu nguồn học liệu.','Vào Kết quả sau khi bài được chấm. Thử lại từng câu mà không ảnh hưởng điểm thi.'][i]}</p>
        </div>)}
      </section>
    </div>
  </PublicShell>
}
