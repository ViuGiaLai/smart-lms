'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { BookOpen, CheckCircle2, Sparkles } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import LoginForm from './LoginForm'
import RegisterForm from './RegisterForm'

export type AuthMode = 'login' | 'register'

const AUTH_MODAL_EVENT = 'smartlms:auth-modal'

/** Mở hộp thoại đăng nhập / đăng ký ngay lập tức tại trang hiện tại (không chuyển route). */
export function openAuthModal(mode: AuthMode) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<{ mode: AuthMode }>(AUTH_MODAL_EVENT, { detail: { mode } }))
}

const HIGHLIGHTS = [
  {
    icon: BookOpen,
    title: 'Giáo trình bài bản',
    desc: 'Video bài giảng, tài liệu và bài kiểm tra đồng bộ theo từng chương.',
  },
  {
    icon: Sparkles,
    title: 'Gia sư AI đồng hành 24/7',
    desc: 'Giải đáp thắc mắc ngay trong bài học kèm trích dẫn học liệu chuẩn.',
  },
  {
    icon: CheckCircle2,
    title: 'Luyện tập & theo dõi tiến độ',
    desc: 'Chấm điểm tự động và ôn lại những câu chưa vững không áp lực.',
  },
]

export function AuthModal() {
  const search = useSearchParams()
  const path = usePathname()
  const router = useRouter()
  const urlAuth = search.get('auth')
  const urlMode: AuthMode | null = urlAuth === 'login' || urlAuth === 'register' ? urlAuth : null

  const [activeMode, setActiveMode] = useState<AuthMode | null>(urlMode)

  useEffect(() => {
    setActiveMode(urlMode)
  }, [urlMode])

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const mode = (event as CustomEvent<{ mode?: AuthMode }>).detail?.mode
      if (mode === 'login' || mode === 'register') {
        setActiveMode(mode)
      }
    }
    window.addEventListener(AUTH_MODAL_EVENT, handleOpen)
    return () => window.removeEventListener(AUTH_MODAL_EVENT, handleOpen)
  }, [])

  if (!activeMode) return null

  const registering = activeMode === 'register'
  const switchParams = new URLSearchParams(search.toString())
  switchParams.set('auth', registering ? 'login' : 'register')
  switchParams.delete('passwordChanged')
  const switchHref = `${path}?${switchParams}`

  const handleClose = () => {
    setActiveMode(null)
    if (urlMode) {
      const params = new URLSearchParams(search.toString())
      for (const field of ['auth', 'next', 'redirect', 'passwordChanged']) params.delete(field)
      router.replace(params.size ? `${path}?${params}` : path, { scroll: false })
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) handleClose()
      }}
    >
      <DialogContent
        disableBlur
        fastAnimation
        unpadded
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const target = event.currentTarget as HTMLElement | null
          target?.querySelector<HTMLInputElement>('form input')?.focus({ preventScroll: true })
        }}
        className="w-[calc(100%-1.5rem)] max-w-[460px] md:max-w-[840px] gap-0 overflow-hidden rounded-2xl border border-border/90 bg-card shadow-2xl"
      >
        <div className="grid grid-cols-1 md:grid-cols-12">
          {/* Cột trái: Giới thiệu thương hiệu & điểm nổi bật (Desktop) */}
          <aside className="relative hidden md:flex md:col-span-5 flex-col justify-between overflow-hidden bg-gradient-to-br from-[#0f2354] via-[#261f68] to-[#13385c] p-7 lg:p-8 text-white">
            <div
              aria-hidden
              className="pointer-events-none -right-16 -top-16 absolute h-56 w-56 rounded-full bg-[#38d399]/15"
            />
            <div
              aria-hidden
              className="pointer-events-none -left-16 -bottom-20 absolute h-56 w-56 rounded-full bg-[#7c5cff]/25"
            />

            <div className="relative space-y-6">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/20">
                  <div className="h-6 w-6 bg-[url(/smarttutor-mark.svg)] bg-contain bg-center bg-no-repeat" aria-hidden />
                </div>
                <div>
                  <p className="text-base font-bold tracking-tight text-white">
                    SmartTutor <span className="text-[#89e9c9]">LMS</span>
                  </p>
                  <p className="text-[11px] font-medium text-white/70">Hệ thống học tập tích hợp AI</p>
                </div>
              </div>

              <div className="space-y-2">
                <h2 className="text-2xl font-bold leading-snug tracking-tight text-white">
                  Học từng bài.
                  <br />
                  <span className="text-[#98f5cd]">Hiểu từng câu sai.</span>
                </h2>
                <p className="text-xs leading-relaxed text-white/75">
                  {registering
                    ? 'Chỉ mất 30 giây để mở khóa lộ trình học tập cá nhân hóa và Gia sư AI riêng cho bạn.'
                    : 'Tiếp tục khóa học đang theo dõi, làm bài kiểm tra và trao đổi cùng Gia sư AI.'}
                </p>
              </div>

              <ul className="space-y-3.5 pt-2">
                {HIGHLIGHTS.map((item) => {
                  const Icon = item.icon
                  return (
                    <li key={item.title} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-[#98f5cd] ring-1 ring-white/15">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div>
                        <p className="text-xs font-semibold text-white">{item.title}</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-white/70">{item.desc}</p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>

            <p className="relative pt-6 text-[11px] text-white/55 border-t border-white/10">
              SmartTutor LMS · Học tập chủ động &amp; Gia sư AI
            </p>
          </aside>

          {/* Cột phải: Biểu mẫu Đăng nhập / Đăng ký */}
          <div className="md:col-span-7 bg-card p-6 sm:p-8 space-y-5">
            <div className="pr-8">
              <div className="mb-3 flex items-center gap-2 md:hidden">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-muted ring-1 ring-border">
                  <div className="h-6 w-6 bg-[url(/smarttutor-mark.svg)] bg-contain bg-center bg-no-repeat" aria-hidden />
                </div>
                <span className="text-sm font-bold text-foreground">
                  SmartTutor <span className="text-primary">LMS</span>
                </span>
              </div>

              <DialogTitle className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {registering ? 'Tạo tài khoản học viên' : 'Đăng nhập tài khoản'}
              </DialogTitle>
              <DialogDescription className="mt-1 text-xs sm:text-sm text-muted-foreground">
                {registering
                  ? 'Điền thông tin bên dưới để bắt đầu học ngay.'
                  : 'Chào mừng trở lại! Nhập email và mật khẩu của bạn.'}
              </DialogDescription>
            </div>

            {/* Thanh chuyển đổi nhanh */}
            <div
              role="tablist"
              aria-label="Chọn hình thức xác thực"
              className="grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={!registering}
                onClick={() => setActiveMode('login')}
                className={`rounded-lg py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  !registering
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Đăng nhập
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={registering}
                onClick={() => setActiveMode('register')}
                className={`rounded-lg py-2 text-xs sm:text-sm font-semibold transition-colors ${
                  registering
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Đăng ký
              </button>
            </div>

            {registering ? (
              <RegisterForm
                switchHref={switchHref}
                onSwitchMode={() => setActiveMode('login')}
                onSuccessClose={() => setActiveMode(null)}
              />
            ) : (
              <LoginForm
                switchHref={switchHref}
                onSwitchMode={() => setActiveMode('register')}
                onSuccessClose={() => setActiveMode(null)}
              />
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
