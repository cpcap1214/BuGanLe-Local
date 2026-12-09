'use client';

import { useEffect, useState } from 'react';
import { FileSearch } from 'lucide-react';
import type { Job } from '../../lib/career/data';
import * as api from '../../lib/resume/api';
import type { ResumeDocument, SavedResume } from '../../lib/resume/types';
import { blankDocument } from '../../lib/resume/types';
import { toResumeJob } from '../../lib/resume/job-target';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { FitCheck } from '../resume/fit-check';
import '../resume/controls.css';
import '../resume/rewrite-results.css';
import './job-fit-check.css';

export function JobFitCheck({ job, owner }: { job: Job; owner: string | null }) {
  const [draft, setDraft] = useState<ResumeDocument | null>(null);
  const [savedResult, setSavedResult] = useState<SavedResume | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'disabled' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  const [doc, setDoc] = useState(() => ({ ...blankDocument(), job: toResumeJob(job) }));
  useEffect(() => {
    if (!open || !owner) return;
    let active = true;
    api.bindIdentity(owner);
    queueMicrotask(() => { if (active) setStatus('loading'); });
    api.health().then(result => { if (active) setStatus(result.ai ? 'ready' : 'disabled'); })
      .catch(() => { if (active) setStatus('error'); });
    return () => { active = false; api.invalidateIdentity(); };
  }, [open, owner, retry]);

  return <section className="career-fit">
    <button className="career-button secondary career-fit-toggle" aria-haspopup="dialog" disabled={busy} onClick={() => setOpen(value => !value)}>
      <FileSearch size={18} />履歷適配度檢查
    </button>
    <Dialog open={open} onOpenChange={value => { if (!busy) setOpen(value); }}>
    <DialogContent className={`resume-dialog career-fit-panel${doc.fit_review ? ' has-report' : ''}`} showCloseButton={!busy}>
      <DialogTitle>履歷適配度檢查</DialogTitle>
      {!owner ? <p>請先從右上角登入，再選擇履歷或上傳 PDF。</p>
        : status === 'loading' ? <output>正在載入…</output>
        : status === 'error' ? <div role="alert"><p>暫時無法連線，請重試。</p><button className="career-button secondary" onClick={() => setRetry(n => n + 1)}>重試</button></div>
        : <FitCheck draft={draft} setDraft={setDraft} savedResult={savedResult} setSavedResult={setSavedResult} doc={doc} disabled={false} available={status === 'ready'} update={patch => setDoc(current => ({ ...current, ...patch }))} onBusy={setBusy} />}
    </DialogContent>
    </Dialog>
  </section>;
}
