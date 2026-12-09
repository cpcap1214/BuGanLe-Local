'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, Building2, Check, ExternalLink, MapPin, Search } from 'lucide-react';
import { companies, browse } from '../../lib/career/api';
import { safeUrl, type Company, type Job } from '../../lib/career/data';
import type { ResumeJob } from '../../lib/resume/types';
import { ResumeButton, ResumeInput, ResumeSelect } from './controls';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import './job-selector.css';

const PAGE_SIZE = 30;
const toTarget = (job: Job): ResumeJob => ({
  id: job.id, company: job.companyName, title: job.title,
  description: [job.description, ...job.responsibilities, ...job.minimum, ...job.preferred].filter(Boolean).join('\n').slice(0, 40000), url: job.url,
});

function JobChooser({ currentId, disabled, confirm }: {
  currentId: string; disabled: boolean; confirm: (job: Job) => void;
}) {
  const [companyList, setCompanyList] = useState<Company[]>([]);
  const [companyError, setCompanyError] = useState(false);
  const [companyRetry, setCompanyRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [company, setCompany] = useState('');
  const [page, setPage] = useState(0);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [selected, setSelected] = useState<Job | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) setCompanyError(false); });
    companies().then(items => { if (active) setCompanyList(items.sort((a, b) => a.name.localeCompare(b.name, 'zh-TW'))); })
      .catch(() => { if (active) setCompanyError(true); });
    return () => { active = false; };
  }, [companyRetry]);
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) { setLoading(true); setError(false); } });
    const timer = window.setTimeout(() => {
      browse({ p_company_id: company || null, p_query: query.trim() || null, p_offset: page * PAGE_SIZE, p_limit: PAGE_SIZE + 1 })
        .then(items => {
          if (!active) return;
          setJobs(previous => page === 0 ? items.slice(0, PAGE_SIZE) : [...previous, ...items.slice(0, PAGE_SIZE)]);
          setHasMore(items.length > PAGE_SIZE);
        }).catch(() => { if (active) setError(true); })
        .finally(() => { if (active) setLoading(false); });
    }, page === 0 && query ? 250 : 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [company, query, page, retry]);
  function resetResults() {
    setPage(0); setJobs([]); setHasMore(false); setSelected(null); setLoading(true); setError(false);
    if (results.current) results.current.scrollTop = 0;
  }
  return <>
    <header className="rj-heading">
      <DialogTitle>選擇目標職缺</DialogTitle>
    </header>
    <div className="rj-filters">
      <div className="rj-search"><Search size={18} aria-hidden="true" /><ResumeInput aria-label="搜尋公司或職稱" placeholder="搜尋公司或職稱，例如 Google、工程師" maxLength={120} value={query} onChange={event => { setQuery(event.target.value); resetResults(); }} /></div>
      <ResumeSelect aria-label="篩選公司" value={company} onChange={event => { setCompany(event.target.value); resetResults(); }}>
        <option value="">所有公司</option>
        {companyList.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </ResumeSelect>
    </div>
    {companyError && <output className="rj-message">公司篩選暫時無法載入，仍可搜尋職缺。<ResumeButton onClick={() => setCompanyRetry(n => n + 1)}>重試</ResumeButton></output>}
    <div className={`rj-browser ${selected ? 'has-selection' : ''}`}>
      <div ref={results} className="rj-results" aria-label="職缺搜尋結果" aria-busy={loading}>
        <p className="rj-result-label" aria-live="polite">{query.trim() || company ? '搜尋結果' : '最新職缺'}{jobs.length ? ` · 已顯示 ${jobs.length} 筆` : ''}</p>
        {jobs.map(job => <button type="button" className="rj-result" key={job.id} aria-pressed={selected?.id === job.id} onClick={() => { setSelected(job); if (detail.current) detail.current.scrollTop = 0; }}>
          <span className="rj-company">{job.companyName}{currentId === job.id && <span className="rj-current"><Check size={12} />目前目標</span>}</span>
          <strong>{job.title}</strong>
          <span className="rj-location"><MapPin size={13} />{job.location}</span>
        </button>)}
        {loading && <output className="rj-message">正在搜尋職缺…</output>}
        {error && <div className="rj-message" role="alert">無法載入職缺。<ResumeButton onClick={() => setRetry(n => n + 1)}>重試</ResumeButton></div>}
        {!loading && !error && !jobs.length && <div className="rj-empty"><Search size={24} /><strong>沒有找到符合的職缺</strong></div>}
        {hasMore && !error && <ResumeButton className="rj-more" disabled={loading} onClick={() => setPage(n => n + 1)}>載入更多職缺</ResumeButton>}
      </div>
      <div ref={detail} className="rj-detail">
        {selected ? <>
          <ResumeButton className="rj-back" onClick={() => setSelected(null)}><ArrowLeft size={15} />返回搜尋結果</ResumeButton>
          <span className="rj-company">{selected.companyName}</span>
          <h3>{selected.title}</h3>
          <p className="rj-location"><MapPin size={15} />{selected.location}</p>
          {safeUrl(selected.url) && <a href={safeUrl(selected.url)} target="_blank" rel="noreferrer" className="rj-source">查看原始職缺<ExternalLink size={13} /></a>}
          {selected.description && <section><h4>職缺說明</h4><p>{selected.description}</p></section>}
          {([['工作內容', selected.responsibilities], ['基本條件', selected.minimum], ['加分條件', selected.preferred]] as const).map(([title, items]) => items.length > 0 && <section key={title}><h4>{title}</h4><ul>{items.map((text, i) => <li key={i}>{text}</li>)}</ul></section>)}
          {!selected.description && !selected.responsibilities.length && !selected.minimum.length && !selected.preferred.length && <p>此職缺尚未提供詳細說明，請查看原始職缺。</p>}
        </> : <div className="rj-empty"><BriefcaseBusiness size={30} /><strong>選一個職缺看看</strong></div>}
      </div>
    </div>
    <footer className="rj-footer"><ResumeButton className="rs-primary" disabled={!selected || disabled} onClick={() => { if (selected) confirm(selected); }}>設為目標職缺</ResumeButton></footer>
  </>;
}

export function JobSelector({ value, onChange, disabled }: {
  value: ResumeJob; onChange: (job: ResumeJob) => void; disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hasTarget = Boolean(value.title || value.company);
  return <div className="rs-job-selector">
    {hasTarget ? <article className="rj-target">
      <span className="rj-eyebrow"><BriefcaseBusiness size={15} />目前目標職缺</span>
      <h3>{value.title || '尚未選擇職缺'}</h3>
      <p className="rj-company"><Building2 size={14} />{value.company}</p>
      <div className="rj-target-actions"><ResumeButton disabled={disabled} onClick={() => setOpen(true)}>更換</ResumeButton><ResumeButton disabled={disabled} onClick={() => onChange({ id: '', title: '', company: '', description: '', url: '' })}>移除</ResumeButton></div>
      {safeUrl(value.url) && <a className="rj-source" href={safeUrl(value.url)} target="_blank" rel="noreferrer">查看原始職缺<ExternalLink size={13} /></a>}
    </article> : <div className="rj-target rj-empty"><BriefcaseBusiness size={26} /><strong>這份履歷要投哪個職缺？</strong><ResumeButton className="rs-primary" disabled={disabled} onClick={() => setOpen(true)}>選擇目標職缺</ResumeButton></div>}
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="rj-dialog">
        {open && <JobChooser currentId={value.id} disabled={disabled} confirm={job => { onChange(toTarget(job)); setOpen(false); }} />}
      </DialogContent>
    </Dialog>
  </div>;
}
