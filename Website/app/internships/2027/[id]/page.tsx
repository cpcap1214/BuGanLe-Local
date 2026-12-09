/* oxlint-disable nextjs/no-html-link-for-pages */
import type { Metadata } from 'next';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { internships, appHref } from '@/lib/internships/data';
import '../internships.css';
export function generateStaticParams() { return internships.map(({ id }) => ({ id })); }
export const dynamicParams = false;
export async function generateMetadata({ params }: { params: Promise<{id: string}> }): Promise<Metadata> {
  const { id } = await params; const entry = internships.find(e => e.id === id);
  return { title: entry ? `${entry.title}｜${entry.company}｜不幹了` : '找不到實習職缺', alternates: { canonical: `https://www.buganle.com/internships/2027/${id}/` } };
}
export default async function Page({ params }: { params: Promise<{id: string}> }) {
  const { id } = await params; const e = internships.find(entry => entry.id === id); if (!e) notFound();
  return <div className="intern-detail-page"><header className="site-header"><div className="site-header-inner"><a href="/" className="wordmark" aria-label="不幹了首頁"><Image src="/brand/app-icon.png" alt="" width={44} height={44} unoptimized />不幹了</a><a href="/internships/2027/" className="header-link">← 2027 實習總表</a></div></header><div className="intern-page intern-detail"><main id="main">
    <p className="intern-eyebrow">{e.company} · {e.category}</p><h1>{e.title}</h1>
    <dl><div><dt>實習地點</dt><dd>{e.location}</dd></div><div><dt>實習期間</dt><dd>{e.period}</dd></div><div><dt>申請期限</dt><dd>{e.deadline || '請以官方職缺頁為準'}</dd></div><div><dt>申請方式</dt><dd>{e.method}</dd></div><div><dt>查核日期</dt><dd>{e.checkedAt}</dd></div></dl>
    <h2>申請前先看</h2><p className="intern-detail-copy">{e.note}</p>
    {e.departments && <section aria-labelledby="intern-departments-title"><h2 id="intern-departments-title">實習部門</h2><dl>{e.departments.map(department => <div key={department.name}><dt>{department.name}</dt><dd>{department.description}</dd></div>)}</dl></section>}
    <p className="intern-detail-copy">此頁整理官方已公布的 2027 實習資訊。職缺可能提前關閉，完整資格、職務內容與即時招募狀態請以企業官網為準。</p>
    <div className="intern-detail-actions">{e.jobId && <a className="intern-apply" href={appHref(e)}>在不幹了查看完整職缺 →</a>}<a className="intern-apply" href={e.officialUrl} target="_blank" rel="noopener noreferrer">{e.method === '一般申請' ? '前往官方職缺 / 申請 ↗' : '查看官方申請說明 ↗'}</a></div>
    <p className="intern-footnote">官方來源：<a href={e.programUrl} target="_blank" rel="noopener noreferrer">{e.company} 實習專區 ↗</a></p>
  </main><footer className="page-footer"><a href="/internships/2027/">← 返回實習總表</a><a href="/app/">探索更多職缺 →</a></footer></div></div>;
}
