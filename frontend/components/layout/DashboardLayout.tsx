'use client';

import React, { Suspense, useState } from 'react';
import { QuickNav } from './QuickNav';
import { ThemeToggle } from './ThemeToggle';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Menu,
  Eye,
  PlusCircle,
} from 'lucide-react';
import { DashboardSidebar } from './DashboardSidebar';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth-context';
import { AccountActions } from './AccountActions';

interface DashboardLayoutProps {
  children: React.ReactNode;
}

export function DashboardLayout({ children }: DashboardLayoutProps) {
  const pathname = usePathname();
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { user: currentUser, isLoading } = useAuth();

  const role = currentUser?.role || 'student';
  const isInstructor = role === 'instructor';

  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-background font-sans text-foreground">
        <div className="flex-1 flex flex-col min-w-0">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card/95 px-4 backdrop-blur sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="h-8 w-8 animate-pulse rounded bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          </header>
          <main className="flex-1 pb-16" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-background font-sans text-foreground">
      {/* ── Left Sidebar ── */}
      <Suspense fallback={null}><DashboardSidebar
        mobileOpen={mobileSidebarOpen}
        onMobileClose={() => setMobileSidebarOpen(false)}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(!collapsed)}
      /></Suspense>

      {/* ── Main Content Area ── */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-[232px]'
        }`}
      >
        {/* Top Header inside Dashboard */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-card/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            {/* Mobile Hamburger Button */}
            <button
              onClick={() => {
                setCollapsed(false);
                setMobileSidebarOpen(true);
              }}
              className="rounded-md p-2 text-muted-foreground transition hover:bg-secondary hover:text-foreground lg:hidden"
              title="Mở menu quản lý"
              aria-label="Mở menu điều hướng"
              aria-expanded={mobileSidebarOpen}
              aria-controls="workspace-navigation"
            >
              <Menu className="w-5 h-5" />
            </button>

            <QuickNav role={role} />
          </div>

          {/* Quick Action Badges / Contextual Buttons */}
          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            {/* Chỉ hiện nút xem trước nếu đang quản lý một khóa học cụ thể */}
            {(() => {
              const courseManageMatch = pathname.match(/\/courses\/([^\/]+)\/manage/);
              if (courseManageMatch) {
                const manageId = courseManageMatch[1];
                return (
                  <Button
                    asChild
                    variant="outline"
                    size="sm"
                    className="text-primary hover:text-primary"
                    title="Mở trình phát bài giảng của khóa học này để kiểm tra"
                  >
                    <Link href={`/courses/${manageId}/learn?preview=true`} target="_blank" aria-label="Xem trước bài giảng">
                      <Eye className="h-3.5 w-3.5 text-primary" />
                      <span className="hidden sm:inline">Xem trước bài giảng</span>
                    </Link>
                  </Button>
                );
              }
              return null;
            })()}

            {/* Nút Tạo khóa học (ẩn khi đang ở chính trang /courses/create) */}
            {isInstructor && /^\/courses\/[^/]+\/manage$/.test(pathname) && (
              <Button asChild variant="default" size="sm">
                <Link href="/courses/create" className="gap-1.5" aria-label="Tạo khóa học">
                  <PlusCircle className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Tạo khóa học</span>
                </Link>
              </Button>
            )}

            <ThemeToggle />
            <AccountActions />
          </div>
        </header>

        {/* Page Content */}
        <div className="workspace min-w-0 flex-1 pb-12">
          {children}
        </div>
      </div>
    </div>
  );
}
