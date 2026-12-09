import type { Metadata } from 'next';
import CareerApp from '../../components/career/career-app';

export const metadata: Metadata = {
  title: '不幹了｜探索職缺與公司',
  alternates: { canonical: 'https://www.buganle.com/app/' },
  robots: { index: false, follow: false },
};

export default function Page() {
  return <CareerApp />;
}
