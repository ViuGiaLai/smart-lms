'use client';

import { ThemeToggle } from './ThemeToggle';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Library, LogOut } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { openAuthModal } from '@/components/auth/AuthModal';

/**
 * Header công khai. Sau khi đăng nhập, toàn bộ điều hướng nằm ở sidebar
 * trong khu vực làm việc theo vai trò — header chỉ giữ lối quay lại.
 */
export function Navbar() {
  const router = useRouter();
  const { user: currentUser, isLoading, logout } = useAuth();

  const role = currentUser?.role || 'student';
  const workspaceHref =
    role === 'admin' ? '/admin-dashboard' : role === 'instructor' ? '/instructor-dashboard' : '/dashboard';

  const handleLogout = async () => {
    await logout();
    router.push('/?auth=login');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-border/70 bg-card/90 backdrop-blur-lg">
      <div className="mx-auto flex min-h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-8">
        <Link href="/" className="group flex items-center gap-2" aria-label="Trang chủ SmartTutor LMS">
          <Image src="/smarttutor-mark.svg" alt="" width={36} height={36} className="shrink-0" />
          <span className="hidden min-[480px]:inline text-base font-bold leading-tight tracking-tight text-foreground sm:text-xl">
            SmartTutor <span className="text-sm text-primary">LMS</span>
          </span>
        </Link>

        <nav aria-label="Điều hướng công khai" className="flex shrink-0 items-center gap-0 sm:gap-2">
          <Link
            href="/courses"
            aria-label="Khóa học"
            className="inline-flex items-center rounded-md p-2 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground sm:px-3"
          >
            <Library size={19} className="sm:hidden" /><span className="hidden sm:inline">Khóa học</span>
          </Link>
          <Link
            href="/#about"
            className="hidden rounded-md px-3 py-2 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground sm:inline"
          >
            Cách học
          </Link>

          <span className="mx-1 hidden h-5 border-l sm:block" />
          <ThemeToggle />
          {isLoading ? (
            <span className="ml-2 h-8 w-24 animate-pulse rounded-md bg-muted" />
          ) : currentUser ? (
            <div className="flex items-center gap-1">
              <Link
                href={workspaceHref}
                className="studio-cta rounded-full bg-primary px-3 sm:px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                {role === 'student' ? 'Vào học' : role === 'instructor' ? 'Khu giảng viên' : 'Khu quản trị'}
              </Link>
              <button
                onClick={handleLogout}
                className="rounded-md border border-border p-2 text-muted-foreground transition-colors hover:border-destructive/40 hover:text-destructive"
                title="Đăng xuất"
                aria-label="Đăng xuất"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="rounded-md px-2 sm:px-3 py-2 text-sm font-medium text-foreground/80 transition-colors hover:text-foreground"
              >
                Đăng nhập
              </button>
              <button
                type="button"
                onClick={() => openAuthModal('register')}
                className="studio-cta rounded-full bg-primary px-3 sm:px-4 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
              >
                Đăng ký
              </button>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}

export default Navbar;
