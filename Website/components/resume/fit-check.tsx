'use client';
import { useEffect, useRef, useState } from 'react';
import { FitReport } from './fit-report';
import { AiProgress } from './ai-progress';
import { CreditUpsell, isCreditsExhausted } from './credit-upsell';
import { FileSearch, Upload } from 'lucide-react';
import * as api from '../../lib/resume/api';
import { blankDocument } from '../../lib/resume/types';
import { singleResumeDocument } from '../../lib/resume/document';
import type { ResumeDocument, SavedResume } from '../../lib/resume/types';
import { ResumeButton, ResumeSelect, ResumeInput } from './controls';
import { Label } from '../ui/label';

export function FitCheck({ doc, disabled, available, update, onBusy, draft, setDraft, savedResult, setSavedResult }: {
  doc: ResumeDocument; disabled: boolean; available: boolean;
  update: (patch: Partial<ResumeDocument>) => void;
  onBusy: (value: boolean) => void;
  draft: ResumeDocument | null; setDraft: (value: ResumeDocument | null) => void;
  savedResult: SavedResume | null; setSavedResult: (value: SavedResume | null) => void;
}) {
  const [operationId, setOperationId] = useState(() => crypto.randomUUID());
  function resetResult() { setOperationId(crypto.randomUUID()); setSavedResult(null); setDraft(null); update({ fit_review: null }); }
  const [dragging, setDragging] = useState(false);
  const [source, setSource] = useState('saved');
  const [saved, setSaved] = useState<SavedResume[]>([]);
  const [selected, setSelected] = useState('');
  const [uploaded, setUploaded] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const filename = file?.name.slice(0, 300) || '';
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [listReady, setListReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; onBusy(false); }; }, [onBusy]);
  useEffect(() => {
    if (source !== 'saved') return;
    let active = true;
    queueMicrotask(() => { if (active) setListReady(false); });
    api.list().then(items => { if (active) { setSaved(items); setListReady(true); setError(''); } })
      .catch(() => { if (active) { setListReady(true); setError('無法載入履歷，請重試。'); } });
    return () => { active = false; };
  }, [source, retry]);
  const chosen = saved.find(item => item.id === selected);
  const resume = source === 'upload' ? null
    : chosen ? singleResumeDocument(chosen.document).resume : null;
  const sourceName = source === 'upload' ? filename : chosen?.document.title || '';
  const locked = disabled || Boolean(busy);
  const report = doc.fit_review;
  function selectFile(next?: File) {
    if (!next || locked) return;
    setUploaded(null); setFile(null);
    if (!next.name.toLowerCase().endsWith('.pdf') || next.size > 10 * 1024 * 1024) {
      setError('請選擇 10 MB 以內的 PDF。'); return;
    }
    setError(''); setFile(next); resetResult();
  }
  async function check() {
    if (locked || !available || (source === 'upload' ? !file : !resume)) return;
    setBusy(source === 'upload' && !uploaded ? '正在讀取 PDF…' : '正在檢查職缺適配度…'); onBusy(true); setError('');
    try {
      let text = uploaded;
      if (source === 'upload' && !text && file) {
        text = (await api.readFitPdf(file)).text;
        if (!alive.current) return;
        setUploaded(text);
      }
      if (!alive.current) return;
      setBusy('正在檢查職缺適配度…');
      const result = await api.request<{ document: ResumeDocument; id?: string; revision?: number }>('/fit-check', {
        method: 'POST', body: JSON.stringify({ resume: resume || blankDocument().resume, resume_text: source === 'upload' ? text : '', job: doc.job, source_name: sourceName, consent: true, save_result: source === 'saved', prepare_document: source === 'upload', operation_id: operationId, document_id: source === 'saved' ? chosen?.id : '', revision: source === 'saved' ? chosen?.revision : null }),
      });
      if (alive.current) {
        if (result.id) {
          setSavedResult(result as SavedResume);
          setSaved(items => items.map(item => item.id === result.id ? result as SavedResume : item));
        } else setDraft({ ...result.document, fit_review: result.document.fit_review ? { ...result.document.fit_review, operation_id: operationId } : null });
        update({ fit_review: result.document.fit_review });
      }
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : '檢查失敗。'); }
    finally { if (alive.current) { setBusy(''); onBusy(false); } }
  }
  async function createResume() {
    if (!draft || locked || savedResult) return;
    setBusy('正在建立履歷…'); onBusy(true); setError('');
    try {
      const saved = await api.create(draft, draft.fit_review?.operation_id || operationId);
      if (alive.current) setSavedResult(saved);
    } catch (e) { if (alive.current) setError(e instanceof Error ? e.message : '建立失敗，請重試。'); }
    finally { if (alive.current) { setBusy(''); onBusy(false); } }
  }
  if (report) return <FitReport report={report} actions={<>
    {draft && !savedResult && <ResumeButton className="rs-primary" disabled={locked} onClick={() => void createResume()}>{busy || '建立履歷'}</ResumeButton>}
    {error && (isCreditsExhausted(error) ? <CreditUpsell source="fit_check" /> : <p role="alert">{error}</p>)}
    {savedResult && <a className="rf-open-resume" href={`/resume?id=${encodeURIComponent(savedResult.id)}`}>開啟履歷 →</a>}
    <ResumeButton className="rf-again" disabled={locked} onClick={resetResult}>換一份履歷再檢查</ResumeButton>
  </>} />;
  return <div className="rf-check">
    <fieldset className="rf-sources" aria-label="檢查的履歷來源">
      {[['saved','現有履歷'],['upload','上傳 PDF']].map(([value,label]) =>
        <ResumeButton key={value} aria-pressed={source === value} disabled={locked} onClick={() => { setSource(value); setError(''); resetResult(); }}>{label}</ResumeButton>)}
    </fieldset>
    {source === 'saved' && <>
      <Label htmlFor="fit-source">選擇現有履歷</Label>
      <ResumeSelect id="fit-source" value={selected} disabled={locked || !listReady} onChange={e => { setSelected(e.target.value); resetResult(); }}>
        <option value="">{!listReady ? '載入中…' : '請選擇履歷'}</option>
        {saved.map(item => <option key={item.id} value={item.id}>{item.document.title}</option>)}
      </ResumeSelect>
      {listReady && !saved.length && <p>尚無現有履歷，請改用上傳 PDF。</p>}
      {error && <ResumeButton disabled={locked} onClick={() => setRetry(n => n + 1)}>重新載入履歷</ResumeButton>}
    </>}
    {source === 'upload' && <div className={`rf-upload${dragging ? ' is-dragging' : ''}`}
      onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
      onDrop={e => { e.preventDefault(); setDragging(false); if (!locked && available) selectFile(e.dataTransfer.files[0]); }}>
      <p>將履歷 PDF 拖放到這裡</p>
      <Label htmlFor="fit-pdf"><Upload size={16} />選擇 PDF</Label>
      <ResumeInput id="fit-pdf" type="file" accept=".pdf,application/pdf" disabled={locked || !available}
        onChange={e => { selectFile(e.target.files?.[0]); e.target.value = ''; }} />
      {filename && <p>{filename}</p>}
      {uploaded && <details><summary>確認讀取的履歷內容</summary>
        <p style={{ whiteSpace: 'pre-wrap' }}>{uploaded}</p>
      </details>}
    </div>}
    <ResumeButton className="rs-primary" disabled={locked || !available || (source === 'upload' ? !file : !resume) || doc.job.description.trim().length < 40}
      onClick={() => void check()}><FileSearch size={16} />{busy || '開始檢查'}</ResumeButton>
    <p className="rr-context">使用 1 次整份改寫／適配度檢查額度</p>
    {doc.job.description.trim().length < 40 && <p>請先設定有完整說明的目標職缺。</p>}
    {!available && <p>AI 尚未啟用。</p>}
    {busy && <AiProgress label={busy} />}
    {error && (isCreditsExhausted(error) ? <CreditUpsell source="fit_check" /> : <p role="alert">{error}</p>)}
  </div>;
}
