import { Navbar } from '@/components/layout/Navbar'
import Link from 'next/link'
import { ArrowLeft, FileText } from 'lucide-react'

export const metadata = {
  title: 'Điều khoản sử dụng',
  description: 'Điều khoản sử dụng nền tảng học tập SmartTutor LMS.',
}

const TERMS = [
  {
    title: '1. Phạm vi áp dụng',
    body: 'Điều khoản này áp dụng cho mọi tài khoản truy cập nền tảng SmartTutor LMS, bao gồm Học viên, Giảng viên và Quản trị viên. Khi đăng nhập, bạn đồng ý tuân thủ các nội dung được nêu tại đây.',
  },
  {
    title: '2. Tài khoản và bảo mật',
    body: 'Người dùng có trách nhiệm bảo mật thông tin đăng nhập của mình. Mọi hành vi sử dụng tài khoản để truy cập trái phép học liệu hoặc thao tác dữ liệu của người khác đều bị coi là vi phạm.',
  },
  {
    title: '3. Sử dụng Trợ lý Gia sư AI',
    body: 'Trợ lý AI trả lời dựa trên ngữ cảnh của đúng bài học đang mở (Lesson-bounded RAG). Nội dung do AI sinh ra mang tính hỗ trợ học tập, không thay thế hoàn toàn kết luận của giảng viên.',
  },
  {
    title: '4. Học liệu và quyền sở hữu trí tuệ',
    body: 'Tài liệu, slide, video bài giảng thuộc quyền sở hữu của giảng viên và/hoặc cơ sở đào tạo. Người dùng không được sao chép, phát hành lại vì mục đích thương mại khi chưa được chấp thuận.',
  },
  {
    title: '5. Hành vi bị nghiêm cấm',
    body: 'Nghiêm cấm tấn công, dò quét, khai thác lỗ hổng; tự động thu thập dữ liệu; gian lận trong kiểm tra, đánh giá; hoặc đăng tải nội dung sai lệch, xúc phạm.',
  },
  {
    title: '6. Thay đổi điều khoản',
    body: 'Ban quản trị có thể cập nhật điều khoản để phù hợp với thực tế vận hành. Phiên bản mới sẽ có hiệu lực ngay khi được công bố trên trang này.',
  },
]

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="mx-auto grid max-w-6xl items-start gap-6 px-4 py-8 sm:px-6 lg:grid-cols-[270px_minmax(0,1fr)]">
        <nav className="grid gap-1 rounded-xl border bg-card p-4 lg:sticky lg:top-20" aria-label="Mục lục">
          <h2 className="px-2 py-1 font-semibold">Mục lục</h2>
          {TERMS.map((item,index) => <a key={item.title} className="rounded-lg p-2 text-sm hover:bg-accent hover:text-accent-foreground" href={'#part-'+index}>{item.title}</a>)}
        </nav>

        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-8">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-600 dark:text-brand-300 flex items-center justify-center">
              <FileText className="w-5 h-5" />
            </div>
            <h1 className="text-[26px] leading-tight text-foreground">Điều khoản sử dụng</h1>
          </div>
          <p className="text-xs text-muted-foreground mb-8">
            Cập nhật lần cuối: 13/10/2026 • Nền tảng học tập trực tuyến SmartTutor LMS
          </p>

          <div className="space-y-6">
            {TERMS.map((item,index) => (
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
