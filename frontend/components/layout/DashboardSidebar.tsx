'use client';

import { confirmAction } from '@/components/ui/action-dialog'
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  LayoutDashboard,
  BookOpen,
  PlusCircle,
  Wand2,
  Users,
  ShieldCheck,
  GraduationCap,
  Layers,
  Activity,
  Home,
  LogOut,
  ChevronLeft,
  ChevronRight,
  HelpCircle,
  X,
  UserCheck,
  Award,
  FileText,
  Youtube,
  ClipboardCheck,
  BarChart3,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { UserAvatar } from './AccountActions';
import { ScrollArea } from '@/components/ui/scroll-area';
import Image from 'next/image';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';

interface AuthUser {
  id?: string;
  name?: string;
  fullName?: string;
  email?: string;
  role?: 'student' | 'instructor' | 'admin' | string;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  badge?: string;
  isAI?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

interface DashboardSidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

// Navigation is role-specific; every workspace uses this single left sidebar.
export function getNavSections(role: string): NavSection[] {
  const isAdmin = role === 'admin'
  const isStudent = role === 'student'
  if (isAdmin) {
    return [
      {
        title: 'TỔNG QUAN',
        items: [
          {
            label: 'Tổng quan',
            href: '/admin-dashboard',
            icon: ShieldCheck,
          },
        ],
      },
      {
        title: 'NGƯỜI DÙNG & ĐÀO TẠO',
        items: [
          {
            label: 'Người dùng và phân quyền',
            href: '/admin-dashboard?tab=users',
            icon: Users,
          },
          {
            label: 'Hồ sơ và kỳ đào tạo',
            href: '/admin-catalog',
            icon: Layers,
          },
          { label: 'Lĩnh vực khóa học', href: '/admin-dashboard?tab=categories', icon: BookOpen },
          { label: 'Quản lý lớp học', href: '/classes', icon: Users },
          { label: 'Lịch đào tạo', href: '/calendar', icon: ClipboardCheck },
          {
            label: 'Kiểm duyệt khóa học',
            href: '/admin-dashboard?tab=courses',
            icon: BookOpen,
          },
          { label: 'Đề kiểm tra', href: '/quiz/bank', icon: Layers },
          { label: 'Ngân hàng câu hỏi', href: '/question-bank', icon: BookOpen },
        ],
      },
      {
        title: 'AI & HỌC LIỆU',
        items: [
          { label: 'Kho học liệu dùng chung', href: '/resource-library', icon: FileText },
          {
            label: 'Khám phá học liệu AI',
            href: '/admin-dashboard?tab=discovery',
            icon: Wand2,
            badge: 'AI',
            isAI: true,
          },
          {
            label: 'Nhập học liệu YouTube',
            href: '/youtube-import',
            icon: Youtube,
          },
        ],
      },
      {
        title: 'TÀI CHÍNH',
        items: [ { label: 'Tài chính Demo', href: '/finance', icon: BarChart3 } ],
      },
      {
        title: 'VẬN HÀNH',
        items: [
          {
            label: 'Giám sát AI & dữ liệu',
            href: '/admin-dashboard?tab=ai',
            icon: Activity,
            isAI: true,
          },
          {
            label: 'Nhật ký hoạt động',
            href: '/admin-dashboard?tab=audit',
            icon: ClipboardCheck,
          },
        ],
      },
      {
        title: 'TRANG NGOÀI',
        items: [
          {
            label: 'Xem trang chủ',
            href: '/',
            icon: Home,
          },
          {
            label: 'Duyệt khóa học',
            href: '/courses',
            icon: BookOpen,
          },
        ],
      },
    ];
  }

  if (isStudent) {
    return [
      {
        title: 'HỌC TẬP',
        items: [
          { label: 'Tổng quan', href: '/dashboard', icon: LayoutDashboard },
          { label: 'Khám phá khóa học', href: '/courses', icon: BookOpen },
          { label: 'Khóa học của tôi', href: '/my-courses', icon: GraduationCap },
          { label: 'Lớp học của tôi', href: '/classes', icon: Users },
          { label: 'Lịch học', href: '/calendar', icon: ClipboardCheck },
        ],
      },
      {
        title: 'BÀI TẬP & KẾT QUẢ',
        items: [
          { label: 'Bài tập', href: '/assignments', icon: ClipboardCheck },
          { label: 'Bài kiểm tra', href: '/quizzes', icon: HelpCircle },
          { label: 'Tiến độ học tập', href: '/progress', icon: GraduationCap },
          { label: 'Kết quả học tập', href: '/results', icon: Award },
        ],
      },
      {
        title: 'GIAO DỊCH',
        items: [ { label: 'Đơn hàng và thanh toán', href: '/finance', icon: BarChart3 } ],
      },
      {
        title: 'HỖ TRỢ HỌC TẬP',
        items: [
          { label: 'Gia sư AI', isAI: true, href: '/dashboard#ai-tutor', icon: Wand2 },
          { label: 'Về trang chủ', href: '/', icon: Home },
        ],
      },
    ];
  }

  // Mặc định: Giảng viên (Instructor) — gộp còn 4 nhóm để dễ quét mắt hơn
  return [
    {
      title: 'TỔNG QUAN',
      items: [
        {
          label: 'Tổng quan',
          href: '/instructor-dashboard',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      title: 'KHÓA HỌC & HỌC LIỆU',
      items: [
        {
          label: 'Khóa học của tôi',
          href: '/instructor-dashboard#courses',
          icon: BookOpen,
        },
        {
          label: 'Thư viện học liệu',
          href: '/resource-library',
          icon: FileText,
        },
        { label: 'Học viên của tôi', href: '/instructor/students', icon: UserCheck },
        { label: 'Quản lý lớp học', href: '/classes', icon: Users },
        { label: 'Lịch giảng dạy', href: '/calendar', icon: ClipboardCheck },
      ],
    },
    {
      title: 'KIỂM TRA & ĐÁNH GIÁ',
      items: [
        { label: 'Ngân hàng câu hỏi', href: '/question-bank', icon: BookOpen },
        {
          label: 'Bài nộp và kết quả',
          href: '/instructor/results',
          icon: Award,
        },
        {
          label: 'Phân tích học tập',
          href: '/instructor/analytics',
          icon: BarChart3,
        },
        {
          label: 'Đề kiểm tra',
          href: '/quiz/bank',
          icon: Layers,
        },
      ],
    },
    {
      title: 'DOANH THU',
      items: [ { label: 'Doanh thu Demo', href: '/finance', icon: BarChart3 } ],
    },
    {
      title: 'LIÊN KẾT',
      items: [
        {
          label: 'Về trang chủ',
          href: '/',
          icon: Home,
        },
      ],
    },
  ];
}

export function DashboardSidebar({
  mobileOpen = false,
  onMobileClose,
  collapsed = false,
  onToggleCollapse,
}: DashboardSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const currentUser = user as AuthUser | null;
  const [currentHash, setCurrentHash] = useState('');
  const searchParams = useSearchParams();

  // Keep navigation highlighting in sync with the URL hash (e.g. #courses).
  // Dùng useAuth thay vì tự gọi /auth/profile mỗi lần sidebar mount — bớt 1 request.
  useEffect(() => {
    const sync = () => {
      setCurrentHash(window.location.hash);
    };
    sync();
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, [pathname]);

  // Đóng drawer bằng Esc và khóa cuộn nền khi mở menu trên mobile.
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onMobileClose?.();
    };
    document.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen, onMobileClose]);

  const handleLogout = async () => {
    if (typeof window === 'undefined') return;
    if (!await confirmAction('Bạn có chắc muốn đăng xuất khỏi hệ thống?')) return;
    // Gọi logout của AuthProvider để backend thu hồi token (tăng token_version),
    // không chỉ xóa phiên cục bộ — tránh token cũ dùng được đến khi hết hạn.
    await logout();
    router.push('/?auth=login');
  };

  const role = currentUser?.role || 'student';
  const isAdmin = role === 'admin';
  const isStudent = role === 'student';
  const roleLabel = isAdmin ? 'Quản trị viên' : isStudent ? 'Học viên' : 'Giảng viên';
  const displayName = currentUser?.fullName || currentUser?.name || 'Tài khoản người dùng';

  const navSections = getNavSections(role);

  const renderNavItem = (item: NavItem, itemIdx: number) => {
    const Icon = item.icon;
    const [hrefWithoutHash, hrefHash = ''] = item.href.split('#');
    const [hrefPath, hrefQuery = ''] = hrefWithoutHash.split('?');
    const isExactPath = pathname === hrefPath;
    const isChildPage = hrefPath !== '/' && pathname.startsWith(`${hrefPath}/`);
    const hasQuery = Boolean(hrefQuery);
    const isActive = hrefHash
      ? isExactPath && currentHash === `#${hrefHash}`
      : hasQuery
        ? isExactPath && Array.from(new URLSearchParams(hrefQuery)).every(([key, value]) => searchParams.get(key) === value)
        : (isExactPath || isChildPage) && !searchParams.has('tab') && !searchParams.has('mode') && !currentHash;

    const navButton = (
      <Button
        asChild
        variant={isActive ? 'default' : 'ghost'}
        size="default"
        className={cn(
          'relative min-h-10 lg:min-h-9 h-auto w-full justify-start gap-2 rounded-lg px-2.5 py-2 text-sm font-medium whitespace-normal [&_svg]:size-[18px]',
          isActive && 'bg-accent text-accent-foreground shadow-none hover:bg-accent hover:text-accent-foreground',
          !isActive && 'text-secondary-foreground hover:bg-secondary hover:text-foreground',
          collapsed && 'justify-center px-0',
        )}
      >
        <Link href={item.href} onClick={onMobileClose} aria-label={collapsed ? item.label : undefined} aria-current={isActive ? 'page' : undefined}>
          <Icon
            className={cn(
              'h-4 w-4 shrink-0',
              item.isAI ? 'text-ai-600 dark:text-ai-400' : isActive ? 'text-primary' : 'text-muted-foreground',
            )}
          />
          {!collapsed && (
            <>
              <span className="min-w-0 text-left text-[13px] leading-5">{item.label}</span>
              {item.badge && (
                <Badge
                  variant={isActive ? 'default' : 'secondary'}
                  className={cn(
                    'shrink-0 rounded border px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide',
                    item.isAI &&
                      !isActive &&
                      'border-ai-500/30 bg-ai-500/15 text-ai-700 dark:text-ai-300',
                  )}
                >
                  {item.badge}
                </Badge>
              )}
            </>
          )}
        </Link>
      </Button>
    );

    return (
      <div key={itemIdx} className="group">
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>{navButton}</TooltipTrigger>
            <TooltipContent side="right" sideOffset={8}>
              {item.label}
            </TooltipContent>
          </Tooltip>
        ) : (
          navButton
        )}
      </div>
    );
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-brand-950/60 backdrop-blur-sm transition-opacity lg:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container */}
      <aside
        id="workspace-navigation"
        aria-label="Điều hướng theo vai trò"
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-card text-foreground transition-all duration-200 ease-in-out',
          collapsed ? 'w-[72px]' : 'w-[232px]',
          mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible lg:translate-x-0',
        )}
      >
        {/* Header: Logo & Role badge */}
        <div className="flex h-14 shrink-0 items-center justify-between relative border-b border-border px-4">
          <Link href="/" aria-label="Trang chủ SmartTutor LMS" className="flex min-w-0 items-center gap-2 overflow-hidden">
            <Image src="/smarttutor-mark.svg" alt="" width={36} height={36} className="shrink-0" />
            {!collapsed && (
              <span className="text-lg font-bold tracking-tight">
                SmartTutor<span className="ml-1 text-xs text-primary">LMS</span>
              </span>
            )}
          </Link>

          {/* Mobile close button */}
          <Button
            variant="ghost"
            size="icon"
            onClick={onMobileClose}
            className="rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground lg:hidden"
            aria-label="Đóng menu điều hướng"
          >
            <X className="h-5 w-5" />
          </Button>

          {/* Desktop collapse button */}
          <Button
            variant="ghost"
            size="icon"
            onClick={onToggleCollapse}
            className="absolute -right-3 hidden h-6 w-6 rounded-full border bg-card shadow-sm text-muted-foreground hover:bg-secondary hover:text-foreground lg:inline-flex"
            title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>

        {/* Navigation Menu */}
        <TooltipProvider delayDuration={200}>
          <ScrollArea className="min-h-0 flex-1 px-2 py-2">
            <div className="space-y-2 pb-2">
              {navSections.map((section, idx) => (
                <div key={idx} className="space-y-1">
                  {!collapsed && (
                    <p className="px-3 pb-0.5 pt-2 text-xs font-semibold tracking-normal text-muted-foreground">
                      {section.title}
                    </p>
                  )}
                  <div className="space-y-0.5">{section.items.map(renderNavItem)}</div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </TooltipProvider>

        <div className="flex shrink-0 items-center gap-1 border-t p-2">
          {!collapsed && user && (
            <Link href="/account/profile" onClick={onMobileClose} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 hover:bg-secondary" title={displayName}>
              <UserAvatar user={user} className="h-9 w-9 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold">{displayName}</span>
                <span className="text-xs text-muted-foreground">{roleLabel}</span>
              </span>
            </Link>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={handleLogout}
            className="mx-auto h-9 w-9 shrink-0 px-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            title="Đăng xuất khỏi hệ thống"
            aria-label="Đăng xuất"
          >
            <LogOut className="h-4 w-4 shrink-0" />

          </Button>
        </div>
      </aside>
    </>
  );
}
