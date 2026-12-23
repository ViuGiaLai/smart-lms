'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { RoleGuide } from './RoleGuide';
import Link from 'next/link'
import { QuickNav } from './QuickNav';
import { ThemeToggle } from './ThemeToggle';
import { usePathname } from 'next/navigation';
import {
  Menu,
} from 'lucide-react';
import { DashboardSidebar } from './DashboardSidebar';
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

  useEffect(() => { setMobileSidebarOpen(false) }, [pathname]);

  const role = currentUser?.role || 'student';
  const sections = role==='student' ? [
    [['/progress','Tiến độ'],['/results','Kết quả và sửa lỗi']],
    [['/review','Ôn tập'],['/tutor','Tài liệu bổ trợ']],
  ] : role==='instructor' ? [
    [['/quiz/bank','Đề kiểm tra'],['/question-bank','Ngân hàng câu hỏi'],['/quiz/generate','Tạo đề với AI']],
    [['/classes','Lớp học'],['/instructor/students','Học viên']],
    [['/resource-library','Kho học liệu'],['/instructor/materials','Học liệu theo bài']],
  ] : []
  const tabs = sections.find(group=>group.some(([href])=>pathname===href))


  if (isLoading) {
    return (
      <div className="flex min-h-screen bg-background font-sans text-foreground">
        <div className="flex-1 flex flex-col min-w-0">
          <header className="studio-bar sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border px-4 backdrop-blur sm:px-6">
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
        className={`flex-1 flex flex-col min-w-0 lg:transition-[padding-left] lg:duration-200 ${
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-[244px]'
        }`}
      >
        {/* Top Header inside Dashboard */}
        <header className="studio-bar sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-card/90 px-4 backdrop-blur sm:px-6">
          <div className="flex items-center gap-0.5 sm:gap-2 min-w-0">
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
            {currentUser?.role && <RoleGuide role={currentUser.role} />}
          </div>

          {/* Quick Action Badges / Contextual Buttons */}
          <div className="flex items-center gap-1 sm:gap-3 shrink-0">
            <ThemeToggle />
            <AccountActions />
          </div>
        </header>

        {/* Page Content */}
        <div className="workspace min-w-0 flex-1 pb-12">
          {tabs && <nav aria-label="Nội dung liên quan" className="mx-auto flex max-w-7xl gap-5 overflow-x-auto border-b px-4 pt-4 sm:px-7">
            {tabs.map(([href,label])=><Link href={href} key={href} aria-current={pathname===href?'page':undefined}
              className="shrink-0 border-b-2 border-transparent pb-3 text-sm font-medium text-muted-foreground hover:text-primary aria-[current=page]:border-primary aria-[current=page]:text-primary">{label}</Link>)}
          </nav>}
          {children}
        </div>
      </div>
    </div>
  );
}
