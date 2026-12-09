'use client';

import { useRef, useState } from 'react';
import { FileText, Upload } from 'lucide-react';
import { importPdf } from '../../lib/resume/api';
import { blankDocument, type Resume, type ResumeDocument } from '../../lib/resume/types';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { ResumeButton, ResumeCheckbox } from './controls';
import './resume-import-dialog.css';
import { PdfDropZone } from './pdf-drop-zone';

export function ResumeImportDialog({ ai, unavailable, close, create, mode = 'create' }: {
  mode?: 'create' | 'select';
  ai: boolean;
  unavailable: boolean;
  close: () => void;
  create: (document: ResumeDocument) => Promise<void>;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [resume, setResume] = useState<Resume | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const working = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  function chooseFile(selected?: File) {
    setError('');
    setFile(null);
    if (!selected) return;
    if (!/\.pdf$/i.test(selected.name)) {
      setError('目前支援 PDF，請先將 CV 匯出為 PDF 再上傳。');
    } else if (!selected.size || selected.size > 10 * 1024 * 1024) {
      setError('請選擇有內容、10 MB 以內的 PDF。');
    } else {
      setFile(selected);
    }
  }

  async function parse() {
    if (!file || !consent || !ai || unavailable || working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    try {
      setResume(await importPdf(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : '無法讀取 CV，請重試。');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  async function confirm() {
    if (!resume || !file || unavailable || working.current) return;
    working.current = true;
    setBusy(true);
    setError('');
    const document = blankDocument();
    document.title = Array.from(file.name.replace(/\.pdf$/i, '').trim() || '匯入的履歷').slice(0, 300).join('');
    document.resume = structuredClone(resume);
    try {
      await create(document);
    } catch (e) {
      setError(e instanceof Error ? e.message : '建立失敗，請重試。');
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !working.current) close(); }}>
      <DialogContent className="resume-dialog resume-cv-import" showCloseButton={false}>
        <DialogTitle>{resume ? '確認 CV 內容' : '上傳現有 CV'}</DialogTitle>
        {resume && <DialogDescription>{mode === 'select' ? '確認辨識內容後，使用這份履歷產生各職缺的客製版本。' : '確認辨識內容後，建立一份新履歷並繼續編輯。'}</DialogDescription>}
        {resume ? (
          <div className="rs-import-review" aria-label="辨識出的履歷內容">
            <h3>{resume.name || '未辨識姓名'}</h3>
            <p>{[resume.email, resume.phone, resume.location, resume.website].filter(Boolean).join(' · ')}</p>
            <p>{resume.summary}</p>
            {resume.entries.map(entry => (
              <section key={entry.id}>
                <h4>{entry.title} · {entry.organization}</h4>
                <p>{entry.date} {entry.location}</p>
                <ul>{entry.bullets.map(bullet => <li key={bullet.id}>{bullet.text}</li>)}</ul>
              </section>
            ))}
            <p>{resume.skills}</p>
          </div>
        ) : (
          <>
            <PdfDropZone className="rcv-file" disabled={busy || unavailable} onFile={chooseFile} onError={setError}>
              <FileText size={28} aria-hidden="true" />
              <ResumeButton className="rs-primary rcv-choose" disabled={busy}
                aria-describedby="resume-cv-limits" onClick={() => fileInput.current?.click()}>
                <Upload size={18} />
                {file ? '重新選擇檔案' : '選擇 PDF 檔案'}
              </ResumeButton>
              <input ref={fileInput} id="resume-cv-file" type="file" accept=".pdf,application/pdf"
                hidden disabled={busy}
                onChange={event => {
                  if (event.target.files?.[0]) chooseFile(event.target.files[0]);
                  event.target.value = '';
                }} />
              <span className="rcv-filename" aria-live="polite">{file ? `已選擇：${file.name}` : '尚未選擇檔案'}</span>
              <span id="resume-cv-limits">文字型 PDF · 最多 10 MB、20 頁</span>
            </PdfDropZone>
            <Label className="rcv-consent">
              <ResumeCheckbox checked={consent} disabled={busy}
                onCheckedChange={checked => setConsent(checked)} />
              我同意將 CV 文字傳送給 OpenAI 進行辨識，並會確認匯入內容。
            </Label>
            {!ai && <output>CV 辨識暫時無法使用，請稍後再試，或先建立空白履歷。</output>}
          </>
        )}
        {unavailable && <p role="alert">請確認網路連線與登入狀態後再繼續。</p>}
        {error && <p className="rcv-error" role="alert">{error}</p>}
        {busy && <output>{resume ? '正在建立履歷…' : '正在辨識 CV，請稍候…'}</output>}
        <div className="rcv-actions">
          <ResumeButton disabled={busy} onClick={close}>取消</ResumeButton>
          {resume ? (
            <>
              <ResumeButton disabled={busy} onClick={() => { setResume(null); setFile(null); setError(''); }}>重新選擇檔案</ResumeButton>
              <ResumeButton className="rs-primary" disabled={busy || unavailable} onClick={() => void confirm()}>
                {mode === 'select' ? '使用這份履歷' : '確認並建立履歷'}
              </ResumeButton>
            </>
          ) : (
            <ResumeButton className="rs-primary" disabled={!file || !consent || !ai || busy || unavailable}
              onClick={() => void parse()}>
              <Upload size={16} />
              上傳並辨識
            </ResumeButton>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
