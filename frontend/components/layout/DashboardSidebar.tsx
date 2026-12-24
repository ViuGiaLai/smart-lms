'use client';

import { confirmAction } from '@/components/ui/action-dialog'
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query'
import { prepareMenu } from '@/lib/menu-data'
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Building2,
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
  const link = (label:string, href:string, icon: React.ElementType, isAI=false) => ({label,href,icon,isAI})
  const group = (title:string,...items:NavItem[]) => ({title,items})
  const calendar = link(role==='student'?'Lịch học':'Lịch đào tạo','/calendar',ClipboardCheck)
  const classes = link(role==='student'?'Lớp của tôi':'Lớp học','/classes',Users)
  const library = link('Kho học liệu','/resource-library',FileText)
  if(role==='admin') return [
    group('ĐIỀU HÀNH',link('Tổng quan','/admin-dashboard',LayoutDashboard),
      link('Tài khoản và quyền','/admin-dashboard?tab=users',UserCheck),
      link('Danh mục khóa học','/admin-dashboard?tab=categories',Layers),
      link('Duyệt khóa học','/admin-dashboard?tab=courses',BookOpen),classes,calendar,library),
    group('HỆ THỐNG',link('Giám sát Gia sư AI','/admin-dashboard?tab=ai',Activity,true),
      link('Nhật ký hoạt động','/admin-dashboard?tab=audit',ShieldCheck)),
  ]
  if(role==='instructor') return [
    group('GIẢNG DẠY',link('Tổng quan','/instructor-dashboard',LayoutDashboard),
      link('Khóa học của tôi','/instructor/courses',BookOpen),link('Soạn khóa học','/courses/create',PlusCircle),library,
      classes,calendar),
    group('ĐÁNH GIÁ',link('Kiểm tra','/quiz/bank',HelpCircle),
      link('Chấm bài và kết quả','/instructor/results',ClipboardCheck),
      link('Phân tích học tập','/instructor/analytics',BarChart3),link('Thẻ luyện tập','/review',Layers,true)),
  ]
  return [
    group('GÓC HỌC TẬP',link('Hôm nay','/dashboard',LayoutDashboard),
      link('Khóa học của tôi','/my-courses',GraduationCap),link('Tìm khóa học','/courses',BookOpen),classes,calendar),
    group('LUYỆN TẬP',link('Bài tập','/assignments',ClipboardCheck),link('Bài kiểm tra','/quizzes',HelpCircle),
      link('Tiến độ và kết quả','/progress',BarChart3)),
    group('GIA SƯ AI',link('Hỏi theo bài học','/dashboard#ai-tutor',Wand2,true),
      link('Ôn tập thông minh','/review',Layers),link('Hỏi từ tài liệu','/tutor',FileText)),
  ]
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
  const cache = useQueryClient()
  const intent = React.useRef<ReturnType<typeof setTimeout>>()
  const cancelIntent = () => clearTimeout(intent.current)
  useEffect(() => cancelIntent, [cache])
  const lastWarm = React.useRef({ href: '', at: 0 })
  function warm(href: string) {
    cancelIntent()
    if (!currentUser?.id || !currentUser.role) return
    const at = Date.now()
    if (lastWarm.current.href === href && at - lastWarm.current.at < 500) return
    lastWarm.current = { href, at }
    if (href.split(/[?#]/)[0] !== pathname) router.prefetch(href)
    prepareMenu(cache, currentUser.role, currentUser.id, href)
  }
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
    const isExactPath = pathname === hrefPath ||
      (hrefPath === '/instructor/courses' && /^\/courses\/[^/]+\/manage(?:\/|$)/.test(pathname)) ||
      (hrefPath === '/progress' && pathname === '/results') ||
      (hrefPath === '/quiz/bank' && ['/question-bank','/quiz/generate'].includes(pathname)) ||
      (hrefPath === '/classes' && pathname === '/instructor/students');
    const isChildPage = hrefPath !== '/' && pathname.startsWith(`${hrefPath}/`);
    const hasQuery = Boolean(hrefQuery);
    const isActive = hrefHash
      ? isExactPath && currentHash === `#${hrefHash}`
      : hasQuery
        ? isExactPath && Array.from(new URLSearchParams(hrefQuery)).every(([key, value]) => searchParams.get(key) === value)
        : (isExactPath || isChildPage) && (hrefPath !== '/admin-dashboard' || !searchParams.has('tab')) && !navSections.some(g => g.items.some(i => i.href === pathname + currentHash && !!currentHash));

    const navButton = (
      <Button
        asChild
        variant="ghost"
        size="default"
        className={cn(
          'relative min-h-10 lg:min-h-9 h-auto w-full justify-start gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium whitespace-normal [&_svg]:size-[18px]',
          isActive && 'bg-accent text-accent-foreground shadow-none hover:bg-accent hover:text-accent-foreground',
          !isActive && 'text-secondary-foreground hover:bg-secondary hover:text-foreground',
          collapsed && 'justify-center px-0',
        )}
      >
        <Link href={item.href} data-ai={item.isAI}
          onMouseEnter={() => {
            cancelIntent()
            if (!isActive) intent.current = setTimeout(() => warm(item.href), 110)
          }}
          onMouseLeave={cancelIntent}
          onFocus={() => { if (!isActive) warm(item.href) }}
          onClick={event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
            if (!isActive) warm(item.href)
            // The admin sections are local views of the same client component.
            if (pathname === '/admin-dashboard' && hrefPath === pathname) {
              event.preventDefault()
              if (location.pathname + location.search + location.hash !== item.href) {
                window.history.pushState(null, '', item.href)
                window.scrollTo(0, 0)
              }
            }
            setCurrentHash(hrefHash ? '#' + hrefHash : '')
            onMobileClose?.()
          }} aria-label={collapsed ? item.label : undefined} aria-current={isActive ? 'page' : undefined}>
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
          'studio-nav fixed inset-y-0 left-0 z-50 flex flex-col border-r border-border bg-card text-foreground transition-all duration-200 ease-in-out',
          collapsed ? 'w-[72px]' : 'w-[244px]',
          mobileOpen ? 'visible translate-x-0' : 'invisible -translate-x-full lg:visible lg:translate-x-0',
        )}
      >
        {/* Header: Logo & Role badge */}
        <div className="flex h-16 shrink-0 items-center justify-between relative px-4">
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
            <div className="space-y-3 pb-3">
              {navSections.map((section, idx) => (
                <div key={idx} className="space-y-1">
                  {!collapsed && (
                    <p className="px-3 pb-1 pt-3 text-xs font-semibold tracking-[.06em] text-muted-foreground">
                      {section.title}
                    </p>
                  )}
                  <div className="space-y-0.5">{section.items.map(renderNavItem)}</div>
                </div>
              ))}
            </div>
          </ScrollArea>
        </TooltipProvider>

        <div className="mx-2 mb-2 flex shrink-0 items-center gap-1 rounded-xl bg-muted p-1.5">
          {!collapsed && user && (
            <Link href="/account/profile" onClick={onMobileClose} className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-1 hover:bg-secondary" title={displayName}>
              <UserAvatar user={user} className="h-9 w-9 shrink-0" />
              <span className="min-w-0">
                <span className="block line-clamp-2 break-words text-[13px] font-semibold leading-4">{displayName}</span>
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
