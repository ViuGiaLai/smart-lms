import { Navbar } from '@/components/layout/Navbar'
import Link from 'next/link'
import { ArrowLeft, ShieldCheck } from 'lucide-react'

export const metadata = {
  title: 'Chính sách bảo mật',
  description: 'Chính sách bảo mật và xử lý dữ liệu của nền tảng SmartTutor LMS.',
}

const POLICIES = [
  {
    title: '1. Dữ liệu chúng tôi thu thập',
    body: 'Thông tin tài khoản (họ tên, email), tiến độ học tập, kết quả bài kiểm tra và lịch sử trao đổi với Trợ lý Gia sư AI phục vụ việc cá nhân hóa nội dung học.',
  },
  {
    title: '2. Mục đích sử dụng',
    body: 'Dữ liệu được dùng để xác thực người dùng, hiển thị tiến độ, tổng hợp báo cáo học tập cho giảng viên và cải thiện chất lượng truy xuất ngữ cảnh của AI Tutor.',
  },
  {
    title: '3. Lưu trữ và bảo vệ',
    body: 'Mật khẩu được băm bằng thuật toán bcrypt và không bao giờ lưu dạng văn bản thuần. Phiên làm việc sử dụng JWT có thời hạn. Dữ liệu quan hệ và vector embedding được lưu trong PostgreSQL (pgvector) với phân quyền theo vai trò.',
  },
  {
    title: '4. Chia sẻ với bên thứ ba',
    body: 'Nội dung câu hỏi của người học chỉ được gửi tới nhà cung cấp mô hình AI (Google Gemini) để sinh câu trả lời cho đúng phiên hỏi đáp. Hệ thống không bán hoặc trao đổi dữ liệu cá nhân cho mục đích quảng cáo.',
  },
  {
    title: '5. Quyền của người dùng',
    body: 'Bạn có thể yêu cầu xem, chỉnh sửa hoặc xóa dữ liệu cá nhân của mình bằng cách liên hệ Ban quản trị qua admin@donga.edu.vn.',
  },
  {
    title: '6. Thời gian lưu trữ',
    body: 'Dữ liệu được lưu trong suốt thời gian tài khoản còn hoạt động. Khi tài khoản bị xóa, bản ghi tiến độ và lịch sử chat liên quan cũng được xóa theo ràng buộc khóa ngoại.',
  },
]

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[270px_minmax(0,1fr)]">
        <nav className="grid gap-1 rounded-xl border bg-card p-4 lg:sticky lg:top-20" aria-label="Mục lục">
          <h2 className="px-2 py-1 font-semibold">Mục lục</h2>
          {POLICIES.map((item,index) => <a key={item.title} className="rounded-lg p-2 text-sm hover:bg-accent hover:text-accent-foreground" href={'#part-'+index}>{item.title}</a>)}
        </nav>

        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-md border border-brand-200 dark:border-brand-800 bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 flex items-center justify-center">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h1 className="text-[26px] leading-tight text-foreground">Chính sách bảo mật</h1>
          </div>
          <p className="text-xs text-muted-foreground mb-8">
            Cập nhật lần cuối: 13/10/2026 • Nền tảng học tập trực tuyến SmartTutor LMS
          </p>

          <div className="space-y-6">
            {POLICIES.map((item,index) => (
              <section key={item.title} id={'part-'+index}>
                <h2 className="text-sm font-bold text-foreground mb-1.5">{item.title}</h2>
                <p className="text-sm text-secondary-foreground leading-relaxed">{item.body}</p>
              </section>
            ))}
          </div>

          <div className="mt-10 pt-6 border-t border-border">
            <Link
              href="/?auth=login"
              className="inline-flex items-center gap-2 bg-muted hover:bg-muted text-secondary-foreground font-medium py-2.5 px-4 rounded-lg transition-colors text-sm"
            >
              <ArrowLeft className="w-4 h-4" />
              Quay lại trang Đăng nhập
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
