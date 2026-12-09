import type { Metadata } from 'next';
import InternshipList from './internship-list';
import './internships.css';
export const metadata: Metadata = {
  title: '2027 台灣實習職缺總表｜不幹了',
  description: '整理台灣企業與外商的 2027 實習職缺、官方專區、申請期限與方式，從不幹了找到下一個實習機會。',
  alternates: { canonical: 'https://www.buganle.com/internships/2027/' },
  openGraph: { title: '2027 台灣實習職缺總表｜不幹了', url: 'https://www.buganle.com/internships/2027/' },
};
export default function Page() { return <InternshipList />; }
