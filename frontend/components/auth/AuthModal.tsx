'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import LoginForm from './LoginForm'
import RegisterForm from './RegisterForm'

export function AuthModal() {
  const search = useSearchParams()
  const path = usePathname()
  const router = useRouter()
  const mode = search.get('auth')
  if (mode !== 'login' && mode !== 'register') return null
  const registering = mode === 'register'
  const switchParams = new URLSearchParams(search.toString())
  switchParams.set('auth', registering ? 'login' : 'register')
  switchParams.delete('passwordChanged')

  return (
    <Dialog open onOpenChange={(open) => {
      if (open) return
      const params = new URLSearchParams(search.toString())
      for (const field of ['auth', 'next', 'redirect', 'passwordChanged']) params.delete(field)
      router.replace(params.size ? `${path}?${params}` : path, { scroll: false })
    }}>
      <DialogContent className="studio-auth max-w-[440px] gap-4 rounded-2xl p-6 sm:p-7">
        <div className="mx-auto h-12 w-12 bg-[url(/smarttutor-mark.svg)] bg-cover" aria-hidden />
        <DialogTitle className="text-center text-2xl font-bold">{registering ? 'Đăng ký học viên' : 'Đăng nhập'}</DialogTitle>
        <DialogDescription className="sr-only">
          {registering ? 'Tạo tài khoản học viên SmartTutor LMS.' : 'Đăng nhập vào SmartTutor LMS.'}
        </DialogDescription>
        {registering ? <RegisterForm switchHref={`${path}?${switchParams}`} /> : <LoginForm switchHref={`${path}?${switchParams}`} />}
      </DialogContent>
    </Dialog>
  )
}
