'use client'

import Link from 'next/link'
import { useForm, useWatch, type Control } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User,
} from 'lucide-react'
import { authApi } from '@/lib/api'
import axios from 'axios'
import { useAuth } from '@/lib/auth-context'
import { safeReturnPath } from '@/lib/auth-redirect'

const registerSchema = z
  .object({
    fullName: z.string().min(2, 'Họ và tên phải có ít nhất 2 ký tự'),
    email: z.string().email('Địa chỉ email không hợp lệ'),
    password: z
      .string()
      .min(8, 'Mật khẩu phải có ít nhất 8 ký tự')
      .regex(/[A-Z]/, 'Mật khẩu phải chứa ít nhất một chữ cái in hoa')
      .regex(/[0-9]/, 'Mật khẩu phải chứa ít nhất một chữ số'),
    confirmPassword: z.string(),
    agreeToTerms: z.boolean().refine((val) => val === true, {
      message: 'Bạn phải đồng ý với Điều khoản dịch vụ và Chính sách quyền riêng tư',
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Mật khẩu xác nhận không trùng khớp',
    path: ['confirmPassword'],
  })

type RegisterFormData = z.infer<typeof registerSchema>

const inputClass =
  'h-11 w-full rounded-xl border border-input bg-background/70 pl-10 pr-4 text-sm text-foreground transition-colors placeholder:text-muted-foreground/70 focus:border-primary focus:bg-card focus:outline-none focus:ring-2 focus:ring-primary/20'

/** Chỉ render lại phần kiểm tra độ mạnh mật khẩu khi người dùng gõ. */
function PasswordChecklist({ control }: { control: Control<RegisterFormData> }) {
  const password = useWatch({ control, name: 'password', defaultValue: '' })
  const rules = [
    { label: '8+ ký tự', ok: password.length >= 8 },
    { label: 'Chữ hoa (A-Z)', ok: /[A-Z]/.test(password) },
    { label: 'Chữ số (0-9)', ok: /[0-9]/.test(password) },
  ]
  return (
    <div id="password-rules" className="flex flex-wrap gap-1.5 pt-0.5">
      {rules.map((rule) => (
        <span
          key={rule.label}
          className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors ${
            rule.ok
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
              : 'bg-muted/80 text-muted-foreground'
          }`}
        >
          <Check className={`h-3 w-3 ${rule.ok ? 'opacity-100' : 'opacity-35'}`} />
          {rule.label}
        </span>
      ))}
    </div>
  )
}

interface RegisterFormProps {
  switchHref: string
  onSwitchMode?: () => void
  onSuccessClose?: () => void
}

export default function RegisterForm({ switchHref, onSwitchMode, onSuccessClose }: RegisterFormProps) {
  const router = useRouter()
  const { login } = useAuth()
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [serverError, setServerError] = useState('')

  const {
    control,
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      agreeToTerms: false,
    },
  })

  const onSubmit = async (data: RegisterFormData) => {
    setServerError('')
    try {
      const response = await authApi.register({
        email: data.email,
        password: data.password,
        fullName: data.fullName,
      })
      const resData = response.data.data || response.data
      const accessToken = resData.accessToken || resData.access_token
      const refreshToken = resData.refreshToken || resData.refresh_token
      // Quyền do máy chủ quyết định (luôn là Học viên khi tự đăng ký).
      const user = resData.user || { name: data.fullName, email: data.email, role: 'student' }

      if (!accessToken) throw new Error('Không nhận được phiên đăng nhập.')
      login(user, accessToken, refreshToken)
      onSuccessClose?.()
      router.replace(safeReturnPath(window.location.search) || '/dashboard')
    } catch (err) {
      if (axios.isAxiosError(err)) {
        setServerError(
          err.response?.data?.detail ||
            err.response?.data?.message ||
            'Đăng ký không thành công. Vui lòng thử lại.',
        )
      } else {
        setServerError('Đã xảy ra lỗi không xác định. Vui lòng thử lại sau.')
      }
    }
  }

  return (
    <div className="space-y-4">
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/60 p-3 text-xs sm:text-sm text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{serverError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
        {/* Họ và tên */}
        <div>
          <label htmlFor="fullName" className="mb-1.5 block text-xs font-semibold text-secondary-foreground">
            Họ và tên
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id="fullName"
              type="text"
              autoComplete="name"
              placeholder="Nguyễn Văn A"
              aria-invalid={Boolean(errors.fullName)}
              aria-describedby={errors.fullName ? 'full-name-error' : undefined}
              {...register('fullName')}
              className={`${inputClass} py-2.5`}
            />
          </div>
          {errors.fullName && (
            <p id="full-name-error" role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-300">
              {errors.fullName.message}
            </p>
          )}
        </div>

        {/* Email */}
        <div>
          <label htmlFor="register-email" className="mb-1.5 block text-xs font-semibold text-secondary-foreground">
            Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id="register-email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'register-email-error' : undefined}
              {...register('email')}
              className={`${inputClass} py-2.5`}
            />
          </div>
          {errors.email && (
            <p id="register-email-error" role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-300">
              {errors.email.message}
            </p>
          )}
        </div>

        {/* Mật khẩu + Xác nhận mật khẩu (2 cột trên desktop/tablet) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="register-password" className="mb-1.5 block text-xs font-semibold text-secondary-foreground">
              Mật khẩu
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="register-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Mật khẩu mạnh"
                aria-invalid={Boolean(errors.password)}
                aria-describedby={errors.password ? 'password-error' : 'password-rules'}
                {...register('password')}
                className={`${inputClass} py-2.5 pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p id="password-error" role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-300">
                {errors.password.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="confirmPassword" className="mb-1.5 block text-xs font-semibold text-secondary-foreground">
              Xác nhận mật khẩu
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                id="confirmPassword"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Nhập lại mật khẩu"
                aria-invalid={Boolean(errors.confirmPassword)}
                aria-describedby={errors.confirmPassword ? 'confirm-password-error' : undefined}
                {...register('confirmPassword')}
                className={`${inputClass} py-2.5 pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                aria-label={showConfirmPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.confirmPassword && (
              <p id="confirm-password-error" role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-300">
                {errors.confirmPassword.message}
              </p>
            )}
          </div>
        </div>

        <PasswordChecklist control={control} />

        {/* Terms */}
        <div className="flex items-start gap-2.5 pt-1">
          <input
            id="agreeToTerms"
            type="checkbox"
            {...register('agreeToTerms')}
            className="mt-0.5 h-4 w-4 cursor-pointer rounded border-border text-primary focus:ring-primary"
          />
          <label htmlFor="agreeToTerms" className="cursor-pointer text-xs leading-relaxed text-secondary-foreground">
            Tôi đồng ý với{' '}
            <Link href="/terms" onClick={() => onSuccessClose?.()} className="font-medium text-primary hover:underline">
              Điều khoản dịch vụ
            </Link>{' '}
            và{' '}
            <Link href="/privacy" onClick={() => onSuccessClose?.()} className="font-medium text-primary hover:underline">
              Chính sách quyền riêng tư
            </Link>
          </label>
        </div>
        {errors.agreeToTerms && (
          <p className="text-xs text-rose-600 dark:text-rose-300">{errors.agreeToTerms.message}</p>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="mt-1 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 text-sm font-semibold text-white shadow-md shadow-brand-600/15 transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Đang đăng ký…
            </>
          ) : (
            <>
              Tạo tài khoản
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <p className="border-t border-border/80 pt-3.5 text-center text-xs sm:text-sm text-muted-foreground">
        Đã có tài khoản?{' '}
        {onSwitchMode ? (
          <button
            type="button"
            onClick={onSwitchMode}
            className="font-semibold text-primary hover:underline"
          >
            Đăng nhập
          </button>
        ) : (
          <Link href={switchHref} scroll={false} className="font-semibold text-primary hover:underline">
            Đăng nhập
          </Link>
        )}
      </p>
    </div>
  )
}
