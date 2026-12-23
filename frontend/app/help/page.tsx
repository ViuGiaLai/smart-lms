import { Suspense } from 'react'
import { GuidePanel } from '@/components/layout/RoleGuide'
import { SupportPanel } from './SupportPanel'
import Link from 'next/link'
import { PublicShell } from '@/components/layout/PublicShell'

export default function HelpPage() {
  return <PublicShell>
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <h1 className="text-2xl font-semibold">Trợ giúp SmartTutor LMS</h1>
      <div className="grid items-start gap-6 lg:grid-cols-2">
      <div className="min-w-0 space-y-4"><GuidePanel/>
      <section aria-label="Câu hỏi thường gặp" className="divide-y divide-border rounded-xl border border-border bg-card px-4 sm:px-6">
        <details className="py-4">
          <summary className="cursor-pointer font-medium">Tôi quên mật khẩu thì làm thế nào?</summary>
          <p className="mt-2 text-sm text-muted-foreground">Yêu cầu đặt lại mật khẩu bằng địa chỉ email đã đăng ký.</p>
          <Link href="/forgot-password" className="mt-2 inline-block text-sm font-medium underline">Đặt lại mật khẩu</Link>
        </details>
        <details className="py-4">
          <summary className="cursor-pointer font-medium">Tôi nhập mã mời lớp học ở đâu?</summary>
          <p className="mt-2 text-sm text-muted-foreground">Đăng nhập bằng tài khoản học viên, mở Lớp học của tôi và nhập mã tham gia do giảng viên cấp.</p>
          <Link href="/classes" className="mt-2 inline-block text-sm font-medium underline">Lớp học của tôi</Link>
        </details>
        <details className="py-4">
          <summary className="cursor-pointer font-medium">Tôi yêu cầu xác minh hồ sơ đào tạo ở đâu?</summary>
          <p className="mt-2 text-sm text-muted-foreground">Chọn trường và thông tin đào tạo trong hồ sơ, sau đó gửi yêu cầu cho quản trị viên. Kết quả sẽ xuất hiện trong thông báo.</p>
          <Link href="/account/profile" className="mt-2 inline-block text-sm font-medium underline">Thông tin cá nhân</Link>
        </details>
        <details className="py-4">
          <summary className="cursor-pointer font-medium">Tôi liên hệ ai khi cần hỗ trợ?</summary>
          <p className="mt-2 text-sm text-muted-foreground">Liên hệ giảng viên phụ trách về học liệu, bài tập hoặc điểm. Với lỗi tài khoản và hồ sơ, liên hệ quản trị viên SmartTutor LMS của đơn vị đào tạo.</p>
        </details>
      </section></div>
      <Suspense fallback={<p role="status">Đang tải hỗ trợ…</p>}><SupportPanel /></Suspense>
      </div>
    </div>
  </PublicShell>
}
