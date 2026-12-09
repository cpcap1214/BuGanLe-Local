import type { Metadata } from 'next';
import { Analytics } from '@vercel/analytics/react';
import GoogleAnalytics from '@/components/google-analytics';
import FeedbackButton from '@/components/feedback-button';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.buganle.com'),
  alternates: { canonical: 'https://www.buganle.com/' },
  title: '不幹了｜個人化職缺推薦與找工作 App',
  description:
    '不幹了，為你的下一站找到更多可能。探索企業官方職缺、個人化推薦、近期機會與收藏清單，讓下一份工作更靠近你喜歡的樣子。',
  robots: { index: true, follow: true },
  icons: { icon: '/brand/app-icon.png', apple: '/brand/app-icon.png' },
  openGraph: {
    title: '不幹了｜個人化職缺推薦與找工作 App',
    description:
      '不再將就，從看見更多可能開始。探索個人化職缺推薦與企業官方機會。',
    url: 'https://www.buganle.com/',
    siteName: '不幹了',
    images: [{ url: '/brand/app-icon.png', alt: '不幹了 App Logo' }],
    locale: 'zh_TW',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-Hant-TW">
      <body>
        {children}
        <FeedbackButton />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'WebSite',
                  '@id': 'https://www.buganle.com/#website',
                  name: '不幹了',
                  alternateName: 'BuGanLe',
                  url: 'https://www.buganle.com/',
                  inLanguage: 'zh-Hant-TW',
                },
                {
                  '@type': 'MobileApplication',
                  name: '不幹了',
                  operatingSystem: 'iOS',
                  applicationCategory: 'BusinessApplication',
                  url: 'https://www.buganle.com/',
                  image: 'https://www.buganle.com/brand/app-icon.png',
                  downloadUrl: 'https://apps.apple.com/tw/app/id6808796981',
                  description:
                    '探索企業官方職缺、個人化推薦、近期機會與收藏清單。',
                },
              ],
            }).replace(/</g, '\\u003c'),
          }}
        />


      </body>
    </html>
  );
}
