import type { Metadata } from 'next';
import NewGradList from './new-grad-list';
import '../../internships/2027/internships.css';

const title = '2027 台灣 New Grad 新鮮人職缺總表｜不幹了';
const description =
  '整理台灣企業與外商的 2027 New Grad 新鮮人職缺、校園招募與 Graduate Program，依公司與職務類別搜尋，查看完整資格與官方申請方式。';
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: 'https://www.buganle.com/new-grad/2027/' },
  openGraph: {
    title,
    description,
    url: 'https://www.buganle.com/new-grad/2027/',
  },
};
export default function Page() {
  return <NewGradList />;
}
