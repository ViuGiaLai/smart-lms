'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { ArrowRight, ArrowUpRight, BookOpen, Search, Sparkles, GraduationCap, Users, Library, PlayCircle } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { categoriesApi, coursesApi, educationLevelsApi, publicApi } from '@/lib/api';

interface CourseItem {
  id: string | number;
  title: string;
  slug?: string;
  description?: string;
  shortDescription?: string;
  thumbnail?: string;
  price?: number;
  totalStudents?: number;
  totalLessons?: number;
  instructor?: { fullName?: string };
  category?: { name?: string } | string;
  categoryName?: string;
  gradeLabel?: string;
  educationLevelName?: string;
  level?: string;
}

const FALLBACK_COVER =
  'https://res.cloudinary.com/dqe5syxc0/image/upload/f_auto,q_auto,w_1200/smart-lms/courses/nextjs-ui.jpg';

const levelLabel: Record<string, string> = {
  beginner: 'Cơ bản',
  intermediate: 'Trung cấp',
  advanced: 'Nâng cao',
};

const formatPrice = (price?: number) => {
  if (!price) return 'Miễn phí';
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(price);
};

interface CategoryNode {
  id: number;
  name: string;
  description?: string | null;
  children?: CategoryNode[];
}

interface EducationLevelItem {
  id: number;
  name: string;
  code: string;
}

export default function HomePage() {
  const router = useRouter();
  const [searchKeyword, setSearchKeyword] = useState('');
  const [failed, setFailed] = useState(false);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [domains, setDomains] = useState<CategoryNode[]>([]);
  const [levels, setLevels] = useState<EducationLevelItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [platformStats, setPlatformStats] = useState<{
    totalCourses: number;
    totalLessons: number;
    totalStudents: number;
    totalInstructors: number;
  } | null>(null);

  useEffect(() => {
    let isMounted = true;
    const fetchLandingData = async () => {
      try {
        const [coursesRes, statsRes, treeRes, levelsRes] = await Promise.allSettled([
          coursesApi.getAll({ limit: 30 }),
          publicApi.getStats(),
          categoriesApi.getTree(),
          educationLevelsApi.getAll(),
        ]);
        if (!isMounted) return;
        setFailed(coursesRes.status === 'rejected');
        if (coursesRes.status === 'fulfilled' && coursesRes.value.data?.data) {
          setCourses(coursesRes.value.data.data);
        }
        if (statsRes.status === 'fulfilled' && statsRes.value.data?.data) {
          setPlatformStats(statsRes.value.data.data);
        }
        if (treeRes.status === 'fulfilled') {
          setDomains(treeRes.value.data?.data?.tree || []);
        }
        if (levelsRes.status === 'fulfilled') {
          setLevels(levelsRes.value.data?.data || []);
        }
      } catch (err) {
        console.error('Không tải được dữ liệu trang chủ:', err);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    fetchLandingData();
    return () => {
      isMounted = false;
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const keyword = searchKeyword.trim();
    router.push(keyword ? `/courses?search=${encodeURIComponent(keyword)}` : '/courses');
  };

  // Khóa học nổi bật phải trải đều lĩnh vực, không chỉ lấy 3 khóa đầu (thường cùng một môn).
  const featuredCourses = useMemo(() => {
    const seen = new Set<string>();
    const picked: CourseItem[] = [];
    for (const course of courses) {
      const key =
        course.categoryName ||
        (typeof course.category === 'string' ? course.category : course.category?.name) ||
        '';
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      picked.push(course);
      if (picked.length >= 6) break;
    }
    return picked.length > 0 ? picked : courses.slice(0, 6);
  }, [courses]);

  const stats = [
    { label: 'Học viên đã đăng ký', value: platformStats?.totalStudents },
    { label: 'Khóa học đã xuất bản', value: platformStats?.totalCourses },
    { label: 'Bài giảng đã số hóa', value: platformStats?.totalLessons },
    { label: 'Giảng viên phụ trách', value: platformStats?.totalInstructors },
  ];

  return (
    <div className="min-h-screen bg-background font-sans text-foreground">
      <Navbar />

      <section className="hero-surface border-b">
        <div className="mx-auto grid max-w-7xl items-center gap-5 px-5 py-12 sm:px-8 lg:grid-cols-[1.12fr_1fr] lg:py-16">
          <div>
            <Link href="#about" className="inline-flex items-center gap-2 rounded-full border border-ai-200 dark:border-ai-800 bg-ai-50 dark:bg-ai-950/60 px-3 py-1.5 text-xs font-semibold text-ai-700 dark:text-ai-300">
              <Sparkles className="h-4 w-4" /> Gia sư AI theo từng bài học
            </Link>
            <h1 className="mt-5 text-[36px] font-bold leading-[1.18] tracking-tight sm:text-[48px] lg:text-[54px]">
              Học trực tuyến<br /><span className="text-primary">theo cách của bạn</span>
            </h1>
            <p className="mt-5 max-w-lg text-base leading-7 text-secondary-foreground">
              Khám phá khóa học, luyện tập cùng gia sư AI và theo dõi tiến độ của bạn trên SmartTutor LMS.
            </p>

            <form
              onSubmit={handleSearchSubmit}
              className="mt-7 flex max-w-xl items-center rounded-xl border bg-card p-1 shadow-lg shadow-brand-900/5 focus-within:ring-2 focus-within:ring-ring"
              role="search"
            >
              <Search className="ml-3 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                placeholder="Bạn muốn học gì?"
                aria-label="Tìm kiếm khóa học"
                className="w-full bg-transparent px-3 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="submit"
                className="h-11 rounded-lg flex shrink-0 items-center gap-2 bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Tìm kiếm
                <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            </form>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
              <span className="font-semibold">Gợi ý</span>
              {['Toán cao cấp', 'Tiếng Anh chuyên ngành', 'Lập trình Python', 'Cơ sở dữ liệu'].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => router.push(`/courses?search=${encodeURIComponent(tag)}`)}
                  className="text-accent-foreground hover:underline"
                >
                  {tag}
                </button>
              ))}
            </div>

            <Link href="/courses" className="mt-7 inline-flex items-center gap-2 font-semibold text-accent-foreground hover:underline">
              Khám phá tất cả khóa học <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <Image src="/learning.svg" alt="" width={550} height={420} priority className="mx-auto hidden w-full max-w-[520px] lg:block" />
        </div>
      </section>

      {/* ── Số liệu nền tảng ── */}
      {platformStats && <section className="border-b border-border bg-card">
        <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-border px-5 sm:px-8 md:grid-cols-4">
          {stats.map((item, index) => (
            <div
              key={item.label}
              className={`relative px-4 py-6 first:pl-0 ${index === 2 ? 'md:border-l-0' : ''}`}
            >
              {React.createElement([Users, Library, PlayCircle, GraduationCap][index], {className: "mb-2 h-5 w-5 text-primary lg:absolute lg:right-6 lg:top-9"})}
              <p className="font-bold text-2xl text-foreground sm:text-3xl">
                {item.value !== undefined ? item.value.toLocaleString('vi-VN') : '—'}
              </p>
              <p className="mt-1.5 text-xs leading-snug text-muted-foreground">{item.label}</p>
            </div>
          ))}
        </div>
      </section>}

      {/* ── Khóa học nổi bật ── */}
      <section className="border-b border-border">
        <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
            <div>
              <p className="kicker">Danh mục đào tạo</p>
              <h2 className="mt-2 font-bold text-3xl text-foreground">Khóa học nổi bật</h2>
            </div>
            <Link
              href="/courses"
              className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground transition-colors hover:text-brand-700 dark:hover:text-brand-300"
            >
              Toàn bộ danh mục
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </div>

          {isLoading ? (
            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="animate-pulse">
                  <div className="aspect-video border border-border bg-muted" />
                  <div className="mt-3 h-4 w-3/4 bg-muted" />
                  <div className="mt-2 h-3 w-1/2 bg-muted" />
                </div>
              ))}
            </div>
          ) : failed ? (
            <div role="alert" className="mt-6 rounded-xl border bg-card p-6">Không tải được danh sách khóa học. <button className="font-semibold text-primary" onClick={() => location.reload()}>Thử lại</button></div>
          ) : courses.length === 0 ? (
            <div className="mt-8 border border-dashed border-border px-6 py-12 text-center">
              <BookOpen className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden />
              <p className="mt-3 text-sm text-muted-foreground">
                Chưa có khóa học nào được xuất bản.
              </p>
            </div>
          ) : (
            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
              {featuredCourses.map((course) => (
                <Link key={course.id} href={`/courses/${course.id}`} className="group block rounded-2xl border bg-card p-4 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-lg">
                  <div className="cover-frame relative aspect-video">
                    <Image
                      src={course.thumbnail || FALLBACK_COVER}
                      alt={course.title}
                      fill
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="object-cover transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="mt-3.5 flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-muted-foreground">
                    <span>
                      {course.categoryName ||
                        (typeof course.category === 'string' ? course.category : course.category?.name) ||
                        'Đa lĩnh vực'}
                    </span>
                    <span aria-hidden>·</span>
                    <span>{levelLabel[course.level || ''] || 'Mọi trình độ'}</span>
                  </div>
                  <h3 className="mt-1.5 text-[15px] font-semibold leading-snug text-foreground group-hover:text-brand-700 dark:group-hover:text-brand-300">
                    {course.title}
                  </h3>
                  {(course.shortDescription || course.description) && <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                    {course.shortDescription || course.description}
                  </p>}
                  <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-xs text-muted-foreground">
                    <span>{course.totalLessons ?? 0} bài giảng</span>
                    <span className="font-medium text-foreground">{formatPrice(course.price)}</span>
                  </div>
                </Link>
              ))}
            </div>
          )}

        </div>
      </section>

      {/* ── Lĩnh vực & cấp độ đào tạo — đọc trực tiếp cây danh mục động ── */}
      {domains.length > 0 && (
        <section id="domains" className="border-b border-border bg-card">
          <div className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
              <div>
                <p className="kicker">Khám phá theo chủ đề</p>
                <h2 className="mt-2 font-bold text-3xl text-foreground">Lĩnh vực & cấp độ đào tạo</h2>
                <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-muted-foreground">
                  Chọn lĩnh vực hoặc cấp độ phù hợp để lọc danh sách khóa học.
                </p>
              </div>
              <Link
                href="/courses"
                className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-foreground transition-colors hover:text-brand-700 dark:hover:text-brand-300"
              >
                Xem toàn bộ khóa học
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {domains.map((domain) => {
                const subjectCount = domain.children?.length ?? 0;
                return (
                  <Link
                    key={domain.id}
                    href={`/courses?category_id=${domain.id}`}
                    className="group rounded-xl border bg-background px-5 py-5 transition-colors hover:bg-accent"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-[15px] font-semibold text-foreground group-hover:text-brand-700 dark:group-hover:text-brand-300">
                        {domain.name}
                      </h3>
                      <span className="shrink-0 border border-border px-2 py-0.5 text-xs text-muted-foreground">
                        {subjectCount > 0 ? `${subjectCount} môn` : 'Đang mở'}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {domain.description ||
                        domain.children?.slice(0, 4).map((child) => child.name).join(' · ') ||
                        'Chương trình đào tạo đang được cập nhật.'}
                    </p>
                  </Link>
                );
              })}
            </div>

            {levels.length > 0 && (
              <div className="mt-8 flex flex-wrap items-center gap-2 border-t border-border pt-5">
                <span className="mr-1 text-xs uppercase tracking-[0.12em] text-muted-foreground">
                  Cấp độ
                </span>
                {levels.map((level) => (
                  <Link
                    key={level.id}
                    href={`/courses?education_level_id=${level.id}`}
                    className="border border-border px-3 py-1 text-xs text-foreground/80 transition-colors hover:border-brand-600 hover:text-brand-700 dark:hover:text-brand-300"
                  >
                    {level.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <section id="about" className="hero-surface">
        <div id="features" className="mx-auto max-w-7xl px-5 py-16 sm:px-8">
          <h2 className="text-2xl font-bold sm:text-3xl">Học cùng SmartTutor</h2>
          <div className="mt-7 grid gap-5 md:grid-cols-3">
            {[
              { Icon: BookOpen, title: 'Học theo chương', body: 'Xem video, đọc tài liệu và tiếp tục từ bài học gần nhất.' },
              { Icon: Sparkles, title: 'Hỏi gia sư AI', body: 'Đặt câu hỏi ngay trong bài học và đối chiếu câu trả lời với nguồn được trích dẫn.' },
              { Icon: GraduationCap, title: 'Theo dõi kết quả', body: 'Làm bài tập, xem điểm và đọc nhận xét từ giảng viên.' },
            ].map(({Icon, title, body}) => <article key={title} className="rounded-2xl border bg-card p-6">
              <Icon className={Icon === Sparkles ? 'text-ai-600 dark:text-ai-300' : 'text-primary'} />
              <h3 className="mt-4 text-lg font-semibold">{title}</h3>
              <p className="mt-2 leading-6 text-muted-foreground">{body}</p>
            </article>)}
          </div>
        </div>
      </section>

      {/* ── Chân trang ── */}
      <footer className="border-t border-border bg-background">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 text-xs sm:px-8 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <p className="font-bold text-lg text-foreground">SmartTutor LMS</p>
            <p className="mt-2 max-w-sm leading-relaxed text-muted-foreground">
              Nền tảng học tập số tích hợp trợ lý theo ngữ cảnh bài giảng, phục vụ học tập, luyện tập và theo dõi tiến độ.
            </p>
          </div>
          <div>
            <p className="kicker">Học tập</p>
            <div className="mt-3 space-y-2">
              <Link href="/courses" className="block text-foreground/80 hover:text-foreground">Danh mục khóa học</Link>
              <Link href="/my-courses" className="block text-foreground/80 hover:text-foreground">Khóa học của tôi</Link>
              <Link href="/progress" className="block text-foreground/80 hover:text-foreground">Tiến độ học tập</Link>
            </div>
          </div>
          <div>
            <p className="kicker">Tài khoản</p>
            <div className="mt-3 space-y-2">
              <Link href="/?auth=login" className="block text-foreground/80 hover:text-foreground">Đăng nhập</Link>
              <Link href="/?auth=register" className="block text-foreground/80 hover:text-foreground">Đăng ký</Link>
              <Link href="/forgot-password" className="block text-foreground/80 hover:text-foreground">Quên mật khẩu</Link>
              <Link href="/help" className="block text-foreground/80 hover:text-foreground">Trợ giúp</Link>
              <Link href="/terms" className="block text-foreground/80 hover:text-foreground">Điều khoản</Link>
              <Link href="/privacy" className="block text-foreground/80 hover:text-foreground">Quyền riêng tư</Link>
            </div>
          </div>
        </div>
        <div className="border-t border-border px-5 py-4 text-center text-xs text-muted-foreground sm:px-8">
          © 2026 SmartTutor LMS · Nguyễn Thanh Phước, Phan Thanh Huy, Rmah Viu
        </div>
      </footer>
    </div>
  );
}
