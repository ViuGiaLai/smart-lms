'use client';

import React from 'react';
import Link from 'next/link';
import { Navbar } from './Navbar';

/**
 * Khung trang công khai cho khách chưa đăng nhập.
 *
 * Trang catalog khóa học (`/courses`, `/courses/[id]`) được phép truy cập tự do,
 * nhưng không nên hiển thị sidebar học viên vì như vậy khách sẽ thấy toàn bộ
 * menu nội bộ (Bảng học tập, Tiến độ, Kết quả...). Khung này chỉ giữ thương hiệu
 * và hai lối vào: đăng nhập / đăng ký.
 */
export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background font-sans text-foreground">
      <Navbar />

      <main className="public-view flex-1">{children}</main>

      <footer className="border-t border-border bg-card py-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-6">
          <span>© 2026 SmartTutor LMS</span>
          <div className="flex items-center gap-4">
            <Link href="/terms" className="transition hover:text-foreground">
              Điều khoản
            </Link>
            <Link href="/privacy" className="transition hover:text-foreground">
              Chính sách bảo mật
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
