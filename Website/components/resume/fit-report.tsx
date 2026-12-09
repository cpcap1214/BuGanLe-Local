import type { ReactNode } from 'react';
import { ArrowRight, Check, Minus, Plus } from 'lucide-react';
import type { FitReview } from '../../lib/resume/types';
import './fit-report.css';

type Criterion = FitReview['criteria'][number];

const statuses = {
  matched: { label: '符合', Icon: Check },
  partial: { label: '部分符合', Icon: Plus },
  not_shown: { label: '履歷未提及', Icon: Minus },
} as const;

function urgency(item: Criterion) {
  return (item.importance === 'preferred' ? 2 : 0) + (item.status === 'partial' ? 1 : 0);
}

function CriterionRow({ item }: { item: Criterion }) {
  const { label, Icon } = statuses[item.status];
  // Reports saved before titles existed use the job sentence as their heading.
  const quotesJob = Boolean(item.title);
  return <li className="rf-item">
    <span className={`rf-mark rf-${item.status}`} aria-hidden="true"><Icon size={14} strokeWidth={2.75} /></span>
    <div className="rf-item-body">
      <div className="rf-item-head">
        <h4>{item.title || item.requirement}</h4>
        <p className="rf-tags">
          <span className={`rf-tag rf-${item.status}`}>{label}</span>
          {item.importance === 'preferred' && <span className="rf-tag">加分條件</span>}
        </p>
      </div>
      {item.reason && <p className="rf-reason">{item.reason}</p>}
      {item.advice && <p className="rf-advice"><ArrowRight size={15} aria-hidden="true" /><span>{item.advice}</span></p>}
      {(quotesJob || item.evidence) && <details className="rf-source">
        <summary>看原文</summary>
        <dl>
          {quotesJob && <div><dt>職缺寫的</dt><dd>{item.requirement}</dd></div>}
          <div><dt>你的履歷寫的</dt><dd>{item.evidence || '沒有找到相關內容'}</dd></div>
        </dl>
      </details>}
    </div>
  </li>;
}

export function FitReport({ report, actions }: { report: FitReview; actions?: ReactNode }) {
  const count = (status: Criterion['status']) => report.criteria.filter(c => c.status === status).length;
  const breakdown = (['matched', 'partial', 'not_shown'] as const).map(status => ({ status, total: count(status) }));
  const [matched, partial, notShown] = breakdown.map(b => b.total);
  const gaps = report.criteria.filter(c => c.status !== 'matched').sort((a, b) => urgency(a) - urgency(b));
  const strengths = report.criteria.filter(c => c.status === 'matched');
  const summary = report.summary || `這個職缺列出的 ${report.criteria.length} 項條件中，${matched} 項符合、${partial} 項部分符合、${notShown} 項履歷未提及。`;
  return <section className="rf-report" aria-label="職缺適配度結果">
    <div className="rf-layout">
      <aside className="rf-overview">
        <h2>職缺適配度</h2>
        <p className="rf-score"><strong>{report.score}</strong><span>/ 100</span></p>
        <div className="rf-bar" aria-hidden="true">
          {breakdown.filter(b => b.total).map(b => <span key={b.status} className={`rf-${b.status}`} style={{ flexGrow: b.total }} />)}
        </div>
        <ul className="rf-legend">
          {breakdown.map(b => <li key={b.status}><i className={`rf-${b.status}`} aria-hidden="true" />{statuses[b.status].label}<b>{b.total}</b></li>)}
        </ul>
        <dl className="rf-meta">
          <div><dt>職缺</dt><dd>{[report.company, report.job_title].filter(Boolean).join(' · ')}</dd></div>
          {report.source_name && <div><dt>履歷</dt><dd>{report.source_name}</dd></div>}
        </dl>
        {actions && <div className="rf-actions">{actions}</div>}
      </aside>
      <div className="rf-findings">
        <p className="rf-summary">{summary}</p>
        {gaps.length > 0 && <section>
          <h3>先補這些<span>{gaps.length}</span></h3>
          <ul className="rf-list">{gaps.map((item, i) => <CriterionRow key={i} item={item} />)}</ul>
        </section>}
        {strengths.length > 0 && <section>
          <h3>已經對上的<span>{strengths.length}</span></h3>
          <ul className="rf-list">{strengths.map((item, i) => <CriterionRow key={i} item={item} />)}</ul>
        </section>}
      </div>
    </div>
  </section>;
}
