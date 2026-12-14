import type { Metadata } from 'next'
import { ThemeProvider } from 'next-themes'
import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import '@fontsource/be-vietnam-pro/700.css'
import './globals.css'
import { Providers } from './providers'
import { ActionDialog } from '@/components/ui/action-dialog'

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXTAUTH_URL || 'http://localhost:3000'),
  title: {
    default: 'SmartTutor LMS · Nền tảng học tập số ',
    template: '%s | SmartTutor LMS',
  },
  description:
    'Giáo trình số, bài luyện trắc nghiệm và trợ lý học tập giới hạn theo từng bài giảng — câu trả lời kèm trích dẫn để người học kiểm chứng.',
  keywords: ['LMS', 'e-learning', 'học trực tuyến', 'khóa học online', 'giáo dục số', ''],
  authors: [{ name: 'Nhóm Phát triển SmartTutor LMS' }],
  openGraph: {
    type: 'website',
    locale: 'vi_VN',
    url: 'https://smartlms.example.com',
    siteName: 'SmartTutor LMS',
    title: 'SmartTutor LMS · Nền tảng học tập số ',
    description: 'Giáo trình số, bài luyện trắc nghiệm và trợ lý học tập theo từng bài giảng.',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'SmartTutor LMS',
      },
    ],
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: `
          (function () {
            function retry() {
              try {
                var key = 'smarttutor-asset-retry';
                var now = Date.now();
                if (now - Number(sessionStorage.getItem(key)) < 60000) return;
                sessionStorage.setItem(key, String(now));
                location.reload();
              } catch (_) {}
            }
            window.addEventListener('error', function (event) {
              var target = event.target;
              var url = target && (target.tagName === 'SCRIPT' ? target.src :
                target.tagName === 'LINK' && target.rel === 'stylesheet' ? target.href : '');
              if (url && url.indexOf(location.origin + '/_next/static/') === 0) retry();
              else if (event.error && event.error.name === 'ChunkLoadError') retry();
            }, true);
            window.addEventListener('unhandledrejection', function (event) {
              if (event.reason && event.reason.name === 'ChunkLoadError') retry();
            });
          })();
        ` }} />
      </head>
      <body className="font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="light" disableTransitionOnChange>
          <Providers>{children}</Providers>
          <ActionDialog />
        </ThemeProvider>
      </body>
    </html>
  )
}
