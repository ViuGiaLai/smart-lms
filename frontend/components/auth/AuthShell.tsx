import Link from 'next/link'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { PublicShell } from '@/components/layout/PublicShell'

import { cn } from '@/lib/utils'

interface AuthShellProps {
  title: string
  subtitle?: string
  children: React.ReactNode
  /** Nhãn nhỏ phía trên tiêu đề, ví dụ "Khôi phục tài khoản". */
  eyebrow?: string
  /** Hiện nút quay lại ở đầu thẻ (dùng cho trang con như quên/đặt lại mật khẩu). */
  backHref?: string
  backLabel?: string
  /** Nội dung dưới thẻ (ví dụ liên kết đăng ký/đăng nhập). */
  footer?: React.ReactNode
  className?: string
  /** Nội dung riêng của phần giới thiệu desktop cho từng luồng xác thực. */
  asideTitle?: string
  asideDescription?: string
}

export function AuthShell({
  title,
  subtitle,
  children,
  eyebrow,
  backHref,
  backLabel = 'Quay lại',
  footer,
  className,
  asideTitle,
  asideDescription,
}: AuthShellProps) {
  return (
    <PublicShell>
      <main className="hero-surface grid min-h-[75dvh] place-items-center px-4 py-10">
        <section className={cn('w-full max-w-[460px] rounded-2xl border bg-card p-6 shadow-lg sm:p-8', className)}>
          <ShieldCheck className="mb-4 h-9 w-9 text-primary" />
            {backHref && (
              <Link
                href={backHref}
                className="mb-6 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel}
              </Link>
            )}

            {eyebrow && <p className="kicker">{eyebrow}</p>}
            <h1 className="mt-2 text-[26px] leading-tight text-foreground">{title}</h1>
            {subtitle && (
              <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p>
            )}

            <div className="mt-7">{children}</div>

            {footer && <div className="mt-7 border-t border-border pt-5">{footer}</div>}
          {asideTitle && <details className="mt-5 text-sm text-muted-foreground">
            <summary className="cursor-pointer">{asideTitle}</summary>
            <p className="mt-2">{asideDescription}</p>
          </details>}
        </section>
      </main>
    </PublicShell>
  )
}
