import type { Metadata } from 'next';
import AiResumeLanding from '../../components/ai-resume/ai-resume-landing';

const description =
  '要投好幾間公司，卻得一份一份改履歷？選好想投的職缺，AI 會依每個職缺的要求各產生一份專屬履歷，連一句經歷也能幫你潤飾。免費試用，馬上開始。';

export const metadata: Metadata = {
  title: 'AI 履歷產生器｜一次為多個職缺客製專屬履歷｜不幹了',
  description,
  alternates: { canonical: 'https://www.buganle.com/ai-resume/' },
  openGraph: {
    title: 'AI 履歷產生器｜一次為多個職缺客製專屬履歷',
    description,
    url: 'https://www.buganle.com/ai-resume/',
    siteName: '不幹了',
    images: [{ url: '/brand/app-icon.png', alt: '不幹了 App Logo' }],
    locale: 'zh_TW',
    type: 'website',
  },
};

export default function Page() {
  return <AiResumeLanding />;
}
