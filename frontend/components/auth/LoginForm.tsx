'use client'

import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
} from 'lucide-react'
import { authApi } from '@/lib/api'
import axios from 'axios'
import { useAuth } from '@/lib/auth-context'
import { safeReturnPath } from '@/lib/auth-redirect'
import { syncAuthCookieFromStorage } from '@/lib/auth-cookie'

const loginSchema = z.object({
  email: z.string().email('Địa chỉ email không hợp lệ'),
  password: z.string().min(6, 'Mật khẩu phải có ít nhất 6 ký tự'),
})

type LoginFormData = z.infer<typeof loginSchema>

// Nút đăng nhập nhanh chỉ hiển thị khi được bật rõ ràng lúc build.
// Backend cũng kiểm tra ALLOW_DEMO_LOGIN nên đây chỉ là lớp UI.
const ALLOW_DEMO_LOGIN = process.env.NEXT_PUBLIC_ALLOW_DEMO_LOGIN === 'true'

const inputClass =
  'h-11 w-full rounded-xl border border-input bg-background/70 pl-10 pr-4 text-sm text-foreground transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/20'

interface LoginFormProps {
  switchHref: string
  onSwitchMode?: () => void
  onSuccessClose?: () => void
}

export default function LoginForm({ switchHref, onSwitchMode, onSuccessClose }: LoginFormProps) {
  const router = useRouter()
  const { login } = useAuth()
  const [showPassword, setShowPassword] = useState(false)
  const [serverError, setServerError] = useState('')
  const [passwordChanged, setPasswordChanged] = useState(false)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
  })

  // Trang bị chặn trước đó được giữ trong ?next= để quay lại đúng chỗ.
  const resolveNextPath = () => {
    if (typeof window === 'undefined') return null
    return safeReturnPath(window.location.search)
  }

  useEffect(() => {
    setPasswordChanged(new URLSearchParams(window.location.search).get('passwordChanged') === '1')
  }, [])

  // Phiên cũ chỉ có localStorage (tạo trước khi có middleware) bị đẩy về đây.
  // Đồng bộ cookie rồi quay lại đúng trang bị chặn thay vì bắt đăng nhập lại.
  useEffect(() => {
    if (typeof window === 'undefined' || !localStorage.getItem('accessToken')) return
    syncAuthCookieFromStorage()
    const nextPath = resolveNextPath()
    let role: string | undefined
    try {
      role = JSON.parse(localStorage.getItem('currentUser') || '{}')?.role
    } catch {
      role = undefined
    }
    const fallback =
      role === 'admin'
        ? '/admin-dashboard'
        : role === 'instructor'
        ? '/instructor-dashboard'
        : '/dashboard'
    onSuccessClose?.()
    router.replace(nextPath || fallback)
  }, [router, onSuccessClose])

  // Đăng nhập nhanh an toàn qua Demo API phía server (không lộ password)
  const handleQuickDemoLogin = async (role: 'student' | 'instructor' | 'admin') => {
    setServerError('')
    try {
      const response = await authApi.demoLogin(role)
      const resData = response.data.data || response.data
      const accessToken = resData.accessToken || resData.access_token
      const refreshToken = resData.refreshToken || resData.refresh_token
      const userRole = resData.user?.role || role

      if (!accessToken || !refreshToken || !resData.user?.id) throw new Error('Phiên đăng nhập không đầy đủ.')
      login(resData.user, accessToken, refreshToken)
      onSuccessClose?.()

      const nextPath = resolveNextPath()
      if (nextPath) {
        router.replace(nextPath)
      } else if (userRole === 'admin') {
        router.push('/admin-dashboard')
      } else if (userRole === 'instructor') {
        router.push('/instructor-dashboard')
      } else {
        router.push('/dashboard')
      }
    } catch {
      setServerError('Không thể xác thực nhanh tài khoản. Bạn vui lòng nhập email và mật khẩu bên dưới.')
    }
  }

  const onSubmit = async (data: LoginFormData) => {
    setServerError('')
    try {
      const response = await authApi.login(data.email, data.password)
      const resData = response.data.data || response.data
      const accessToken = resData.accessToken || resData.access_token
      const refreshToken = resData.refreshToken || resData.refresh_token
      const role = resData.user?.role || 'student'

      if (!accessToken || !refreshToken || !resData.user?.id) throw new Error('Phiên đăng nhập không đầy đủ.')
      login(resData.user, accessToken, refreshToken)
      onSuccessClose?.()

      // Điều hướng thông minh theo vai trò (ưu tiên trang bị chặn trước đó)
      const nextPath = resolveNextPath()
      if (nextPath) {
        router.replace(nextPath)
      } else if (role === 'admin') {
        router.push('/admin-dashboard')
      } else if (role === 'instructor') {
        router.push('/instructor-dashboard')
      } else {
        router.push('/dashboard')
      }
    } catch (err) {
      if (axios.isAxiosError(err)) {
        setServerError(
          err.response?.data?.detail ||
          err.response?.data?.message ||
          'Đăng nhập thất bại. Vui lòng kiểm tra lại email hoặc mật khẩu.'
        )
      } else {
        setServerError('Đã xảy ra lỗi không xác định. Vui lòng thử lại sau.')
      }
    }
  }

  return (
    <div className="space-y-4">
      {/* Khối Tài khoản Trải nghiệm Nhanh (chỉ bật khi ALLOW_DEMO_LOGIN=true) */}
      {ALLOW_DEMO_LOGIN && (
        <details className="rounded-xl border border-border bg-muted/40 p-2.5">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            Tài khoản thử nghiệm
          </summary>
          <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
            <button
              type="button"
              onClick={() => handleQuickDemoLogin('admin')}
              className="flex flex-col items-center gap-0.5 rounded-lg border border-border bg-card px-2 py-1.5 font-medium text-secondary-foreground shadow-sm transition-colors hover:border-brand-400 hover:bg-brand-50/50 dark:hover:bg-brand-950/60"
              title="Đăng nhập nhanh tài khoản Quản trị viên"
            >
              <ShieldCheck className="h-4 w-4 text-rose-600 dark:text-rose-300" />
              <span className="text-xs font-bold">Admin</span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickDemoLogin('instructor')}
              className="flex flex-col items-center gap-0.5 rounded-lg border border-border bg-card px-2 py-1.5 font-medium text-secondary-foreground shadow-sm transition-colors hover:border-brand-400 hover:bg-brand-50/50 dark:hover:bg-brand-950/60"
              title="Đăng nhập nhanh tài khoản Giảng viên"
            >
              <GraduationCap className="h-4 w-4 text-emerald-600 dark:text-emerald-300" />
              <span className="text-xs font-bold">Giảng viên</span>
            </button>

            <button
              type="button"
              onClick={() => handleQuickDemoLogin('student')}
              className="flex flex-col items-center gap-0.5 rounded-lg border border-border bg-card px-2 py-1.5 font-medium text-secondary-foreground shadow-sm transition-colors hover:border-brand-400 hover:bg-brand-50/50 dark:hover:bg-brand-950/60"
              title="Đăng nhập nhanh tài khoản Học viên"
            >
              <BookOpen className="h-4 w-4 text-brand-600 dark:text-brand-300" />
              <span className="text-xs font-bold">Học viên</span>
            </button>
          </div>
        </details>
      )}

      {passwordChanged && (
        <p role="status" className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
          Đã đổi mật khẩu. Hãy đăng nhập bằng mật khẩu mới.
        </p>
      )}

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 p-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
        <div>
          <label htmlFor="email" className="mb-1.5 block text-xs font-semibold text-secondary-foreground">
            Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'email-error' : undefined}
              {...register('email')}
              className={inputClass}
            />
          </div>
          {errors.email && (
            <p id="email-error" role="alert" className="mt-1.5 text-xs text-rose-600 dark:text-rose-300">
              {errors.email.message}
            </p>
          )}
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="password" className="block text-xs font-semibold text-secondary-foreground">
              Mật khẩu
            </label>
            <Link
              href="/forgot-password"
              onClick={() => onSuccessClose?.()}
              className="text-xs font-medium text-primary transition-colors hover:underline"
            >
              Quên mật khẩu?
            </Link>
          </div>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Nhập mật khẩu"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'password-error' : undefined}
              {...register('password')}
              className={`${inputClass} pr-11`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p id="password-error" role="alert" className="mt-1.5 text-xs text-rose-600 dark:text-rose-300">
              {errors.password.message}
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 text-sm font-semibold text-white shadow-md shadow-brand-600/15 transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang đăng nhập...
            </>
          ) : (
            <>
              Đăng nhập
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <p className="border-t border-border/80 pt-3.5 text-center text-xs sm:text-sm text-muted-foreground">
        Chưa có tài khoản?{' '}
        {onSwitchMode ? (
          <button
            type="button"
            onClick={onSwitchMode}
            className="font-semibold text-primary hover:underline"
          >
            Đăng ký miễn phí
          </button>
        ) : (
          <Link href={switchHref} scroll={false} className="font-semibold text-primary hover:underline">
            Đăng ký miễn phí
          </Link>
        )}
      </p>
    </div>
  )
}
