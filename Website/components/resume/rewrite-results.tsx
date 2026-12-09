'use client';
import { useEffect, useState } from 'react';
import { Sparkles, Check } from 'lucide-react';
import { AiProgress } from './ai-progress';
import type { ResumeDocument } from '../../lib/resume/types';
import { applyAllReviewChanges, reviewChanges } from '../../lib/resume/review';
import { ResumeButton, ResumeCheckbox } from './controls';
import { Label } from '../ui/label';
import './rewrite-results.css';

export function RewriteResults({ doc, disabled, available, running, consent, setConsent, run, update }: {
  doc: ResumeDocument; disabled: boolean; available: boolean; running: boolean;
  consent: boolean; setConsent: (value: boolean) => void; run: () => void;
  update: (patch: Partial<ResumeDocument>) => void;
}) {
  const [openGroup, setOpenGroup] = useState<string | null | undefined>(undefined);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => { let active = true; queueMicrotask(() => { if (active) { setOpenGroup(undefined); setExpanded({}); } }); return () => { active = false; }; }, [doc.review_assessment?.generated_at]);
  const assessment = doc.review_assessment;
  const changes = doc.review_original && doc.review_resume ? reviewChanges(doc.review_original, doc.review_resume) : [];
  const decisions = doc.review_decisions || {};
  const completed = changes.filter(item => decisions[item.key] !== undefined).length;
  const groups = Array.from(new Set(changes.map(item => item.entryId || item.key))).map(key => ({
    key, label: doc.review_resume?.entries.find(entry => entry.id === key)?.title || changes.find(item => (item.entryId || item.key) === key)!.label,
    items: changes.filter(item => (item.entryId || item.key) === key),
  }));
  const activeGroup = openGroup === undefined ? groups[0]?.key : openGroup;
  function decide(item: typeof changes[number], accept: boolean) {
    update({ resume: item.apply(doc.resume, accept), review_decisions: { ...decisions, [item.key]: accept } });
    setExpanded(current => ({ ...current, [item.key]: false }));
  }
  function nextPending() {
    const pending = changes.filter(item => decisions[item.key] === undefined);
    const next = pending.find(item => (item.entryId || item.key) !== activeGroup) || pending[0];
    if (next) { setOpenGroup(next.entryId || next.key); setExpanded(current => ({ ...current, [next.key]: true })); }
  }
  const dimensions = assessment ? [
    { label: '職缺契合', ...assessment.relevance }, { label: '成果證據', ...assessment.evidence },
    { label: '表達清晰', ...assessment.clarity }, { label: '內容完整', ...assessment.completeness },
  ] : [];
  return <div className="rr-results">
    <div className="rr-action">
      <ResumeButton className="rs-primary" disabled={disabled || !available || !consent || !doc.resume.entries.length || doc.job.description.trim().length < 40}
        onClick={run}><Sparkles size={16} />{running ? '正在改寫與評分…' : assessment ? '重新整份改寫' : '整份改寫'}</ResumeButton>
      {!consent && <Label className="rr-consent"><ResumeCheckbox checked={consent} disabled={disabled} onCheckedChange={setConsent} />同意將履歷與目標職缺傳送給 AI。</Label>}
      {!available && <output>AI 尚未啟用。</output>}
      {doc.job.description.trim().length < 40 && <p>請先選擇有完整說明的目標職缺。</p>}
      {!doc.resume.entries.length && <p>請先新增至少一筆經歷。</p>}
      {running && <AiProgress label="正在改寫履歷、查核內容並評分…" />}
    </div>
    {assessment ? <section className="rr-assessment" aria-label="履歷評分">
      <div className="rr-score-heading"><h2>改寫前評分</h2>{doc.demo && <span className="rr-demo">示範資料</span>}</div>
      <div className="rr-total"><strong>{dimensions.reduce((sum, dimension) => sum + dimension.score, 0)}</strong><span>/ 100</span></div>
      <p className="rr-job">{assessment.company} · {assessment.job_title}</p>
      <details className="rr-score-details"><summary>查看評分細節</summary><div className="rr-dimensions">{dimensions.map(dimension => <details key={dimension.label}><summary><span>{dimension.label}</span><strong>{dimension.score}<small> / 25</small></strong></summary><progress max={25} value={dimension.score} aria-label={`${dimension.label}評分`} /><p>{dimension.reason}</p></details>)}</div>
      <details className="rr-priorities"><summary>優先改善 · {assessment.improvements.length} 項</summary><ul className="rr-improvements">{assessment.improvements.map((text, index) => <li key={index}>{text}</li>)}</ul></details>
      </details>
    </section> : doc.review_resume ? <p className="rr-context">這次舊版建議沒有評分，重新整份改寫後會一併產生。</p> : null}
    <section className="rr-suggestions" aria-label="逐項改寫建議">
      <header><h2>改寫建議</h2>{changes.length > 0 && <span>{completed} / {changes.length} 已確認</span>}</header>
      {!changes.length && <p className="rr-context">{doc.review_resume ? '沒有需要採用的改寫差異。' : '整份改寫完成後，建議會列在這裡。'}</p>}
      {changes.length > 0 && <div className="rr-bulk-actions">
        <ResumeButton disabled={disabled || running || changes.every(item => decisions[item.key] === true)} onClick={() => {
          update(applyAllReviewChanges(doc.resume, changes, decisions)); setExpanded({}); setOpenGroup(null);
        }}>全部套用</ResumeButton>
        <ResumeButton disabled={completed === changes.length} onClick={nextPending}>下一項待確認</ResumeButton>
      </div>}
      {groups.map(group => <section className="rr-group" key={group.key}>
        <button className="rr-group-heading" aria-expanded={activeGroup === group.key} onClick={() => setOpenGroup(activeGroup === group.key ? null : group.key)}>
          <span>{group.label}</span><small>{group.items.filter(item => decisions[item.key] !== undefined).length} / {group.items.length} 已確認</small>
        </button>
        {activeGroup === group.key && <div className="rr-group-items">{group.items.map((item, index) => {
          const show = expanded[item.key] ?? decisions[item.key] === undefined;
          return <article className="rr-suggestion" key={item.key}>
            <button className="rr-item-heading" aria-expanded={show} onClick={() => setExpanded(current => ({ ...current, [item.key]: !show }))}>
              <span>建議 {index + 1}</span>{decisions[item.key] !== undefined && <small><Check size={12} />{decisions[item.key] ? '已採用' : '保留原文'}</small>}
            </button>
            {show && <>
              <p className="rr-proposal-text">{item.after || '（空白）'}</p>
              {(item.after.includes('[NUMBER]') || item.after.includes('[數字]')) && <p className="rr-fill-metric">待補真實數據：{item.after.includes('[NUMBER]') ? '[NUMBER]' : '[數字]'}</p>}
              <details className="rr-diff"><summary>查看差異與原因</summary>
                <div className="rr-original"><span>原文</span><p>{item.before || '（空白）'}</p></div>
                {item.reason && <p className="rr-reason">{item.reason}</p>}
                {item.requirement && <blockquote>{item.requirement}</blockquote>}
              </details>
              <div className="rr-decisions"><ResumeButton disabled={disabled || running} aria-pressed={decisions[item.key] === true} onClick={() => decide(item, true)}>採用建議</ResumeButton><ResumeButton disabled={disabled || running} aria-pressed={decisions[item.key] === false} onClick={() => decide(item, false)}>保留原文</ResumeButton></div>
            </>}
          </article>;
        })}</div>}
      </section>)}
    </section>
  </div>;
}
