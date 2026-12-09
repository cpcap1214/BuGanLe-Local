'use client';
/* oxlint-disable next/no-html-link-for-pages */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  FileText,
  FolderDown,
  Loader2,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import * as api from '../../lib/resume/api';
import { browse } from '../../lib/career/api';
import type { Job } from '../../lib/career/data';
import { prepareBatchExports } from '../../lib/resume/batch-export';
import { toResumeJob } from '../../lib/resume/job-target';
import type { JobSet, ResumeDocument, ResumeJob, SavedResume } from '../../lib/resume/types';
import { ResumeImportDialog } from '../resume/resume-import-dialog';
import { CreditUpsell, type Tier } from '../resume/credit-upsell';
import './batch-resumes.css';

const LIMIT = 20;
const MIN_DESCRIPTION = 40;
const STATUS: Record<string, string> = { queued: '排隊中', running: '產生中', succeeded: '已完成', failed: '失敗' };
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const thin = (job: ResumeJob) => job.description.trim().length < MIN_DESCRIPTION;
const fileName = (title: string) =>
  Array.from(title.trim(), (c) => ('\\/:*?"<>|'.includes(c) ? '-' : c)).join('').slice(0, 80) || '客製履歷';

type Props = {
  owner: string | null;
  saved: Job[];
  onLogin: () => void;
  onBrowseJobs: () => void;
  collection: JobSet;
  saveSource: (id: string, uploaded: ResumeDocument | null) => Promise<void>;
  setBusy: boolean;
  setReady: boolean;
  setError: string;
  reloadSet: () => void;
};

/** The batch resume page: pick a source resume, pick up to 20 jobs, generate, download. */
export function BatchResumes({
  owner,
  saved: savedJobs,
  onLogin,
  onBrowseJobs,
  collection,
  saveSource,
  setBusy: sourceBusy,
  setReady: setsReady,
  setError: collectionError,
  reloadSet,
}: Props) {
  const uploaded = collection.data.uploaded;
  const selected = collection.data.document_id;
  const [library, setLibrary] = useState<SavedResume[]>([]);
  const [groups, setGroups] = useState<api.ResumeBatch[]>([]);
  const [libraryReady, setLibraryReady] = useState(false);
  const [batchesReady, setBatchesReady] = useState(false);
  const [healthReady, setHealthReady] = useState(false);
  const ready = libraryReady && batchesReady && healthReady;
  const [ai, setAi] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [tier, setTier] = useState<Tier | undefined>(undefined);
  const [added, setAdded] = useState<ResumeJob[]>([]);
  const [selection, setSelection] = useState<string[] | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [exportNotices, setExportNotices] = useState<string[]>([]);
  const [retry, setRetry] = useState(0);
  const [downloading, setDownloading] = useState('');
  const requestId = useRef(crypto.randomUUID());
  const working = useRef(false);
  const busyPolling = useRef(false);
  const alive = useRef(true);
  const dock = useRef<HTMLDivElement>(null);
  // The source list is loaded inside the polling effect; read the current choice from a ref.
  const selectedRef = useRef(selected);
  useEffect(() => {
    selectedRef.current = selected;
  }, [selected]);
  // The floating feedback button sits above the docked submit bar (and the credit
  // offer when shown) instead of covering the generate button.
  useEffect(() => {
    const element = dock.current;
    if (!element) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty('--bs-dock-height', `${Math.ceil(element.getBoundingClientRect().height)}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--bs-dock-height');
    };
  }, [owner]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // Library, batches, credits and AI status load independently, so each part of the
  // page appears as soon as its own request returns. Polling then asks only for
  // batches, and reloads the library and credits when a batch item changes.
  useEffect(() => {
    if (!owner) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    api.bindIdentity(owner);
    const fail = (e: unknown) => {
      if (active) setError(message(e, '無法載入，請重試。'));
    };
    // Only source resumes: generated outputs are listed by /batches, and loading every
    // output's full body made this list slow for accounts with many batches.
    const loadLibrary = () =>
      api.listSources(selectedRef.current || undefined).then((documents) => {
        if (!active) return;
        setLibrary(documents);
        setLibraryReady(true);
      });
    const loadCredits = () =>
      api.request<{ tier?: Tier; is_pro?: boolean; is_ultra: boolean; full: { free_remaining: number; monthly_remaining: number } }>('/credits').then((credit) => {
        if (!active) return;
        setRemaining(credit.full.free_remaining + credit.full.monthly_remaining);
        setTier(credit.tier ?? (credit.is_ultra ? 'ultra' : credit.is_pro ? 'pro' : 'free'));
      });
    api
      .health()
      .then((health) => {
        if (!active) return;
        setAi(health.ai);
        setHealthReady(true);
      })
      .catch(fail);
    loadLibrary().catch(fail);
    loadCredits().catch(fail);
    let signature: string | null = null;
    async function poll() {
      try {
        const batches = await api.batches();
        if (!active) return;
        setGroups(batches);
        setBatchesReady(true);
        busyPolling.current = batches.some((group) => group.items.some((item) => ['queued', 'running'].includes(item.status)));
        const next = JSON.stringify(batches.map((group) => group.items.map((item) => [item.id, item.status, item.revision])));
        if (signature !== null && signature !== next) {
          loadLibrary().catch(fail);
          loadCredits().catch(fail);
        }
        signature = next;
      } catch (e) {
        fail(e);
      }
      // Poll quickly only while a batch is generating.
      if (active) timer = setTimeout(() => void poll(), busyPolling.current ? 4000 : 30000);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [owner, retry]);

  // Generated documents are outputs, not sources: keep them out of the picker.
  const sources = library.filter((record) => !record.document.batch_id || record.id === selected);
  const source = library.find((record) => record.id === selected);
  const savedResumeJobs = useMemo(() => savedJobs.map(toResumeJob), [savedJobs]);
  const pool = useMemo(() => {
    const seen = new Set<string>();
    return [...added, ...savedResumeJobs].filter((job) => (seen.has(job.id) ? false : (seen.add(job.id), true)));
  }, [added, savedResumeJobs]);
  const generated = new Set(groups.flatMap((group) => group.items.map((item) => item.job_id)));
  const fresh = pool.filter((job) => !generated.has(job.id) && !thin(job));
  const selectedIds = selection ?? fresh.slice(0, LIMIT).map((job) => job.id);
  const chosen = pool.filter((job) => selectedIds.includes(job.id));
  const active = groups.some((group) => group.items.some((item) => ['queued', 'running'].includes(item.status)));
  const locked = !!busy || sourceBusy;
  const hasSource = !!uploaded || !!source;
  const enoughCredit = remaining !== null && remaining >= chosen.length;
  const canGenerate =
    ready && ai && setsReady && !locked && !active && hasSource && chosen.length > 0 && chosen.length <= LIMIT && enoughCredit;
  const blocker = !ready
    ? ''
    : !ai
      ? 'AI 暫時無法使用'
      : active
        ? '上一批還在產生，完成後才能開始新的一批'
        : !hasSource
          ? '先選一份原始履歷'
          : !chosen.length
            ? '至少選一個職缺'
            : !enoughCredit
              ? `額度不足，這批需要 ${chosen.length} 次`
              : '';

  // Updates always start from the latest selection, so quick successive clicks all count.
  const defaultIds = selectedIds;
  const update = (change: (ids: string[]) => string[]) => {
    setSelection((current) => change(current ?? defaultIds));
    requestId.current = crypto.randomUUID();
  };
  const pick = (ids: string[]) => update(() => ids);
  const toggle = (job: ResumeJob) =>
    update((ids) => (ids.includes(job.id) ? ids.filter((id) => id !== job.id) : [...ids, job.id]));
  function add(job: Job) {
    const resumeJob = toResumeJob(job);
    setAdded((current) => (current.some((item) => item.id === job.id) ? current : [resumeJob, ...current]));
    if (!thin(resumeJob)) update((ids) => (ids.includes(job.id) || ids.length >= LIMIT ? ids : [...ids, job.id]));
  }
  function chooseSource(id: string, document: ResumeDocument | null) {
    requestId.current = crypto.randomUUID();
    void saveSource(id, document).catch((e) => setError(message(e, '儲存來源失敗。')));
  }

  async function generate() {
    if (working.current || !canGenerate) return;
    working.current = true;
    setBusy('正在建立批次…');
    setError('');
    try {
      await api.createBatch({
        request_id: requestId.current,
        ...(uploaded ? { uploaded } : { document_id: source!.id, revision: source!.revision }),
        jobs: chosen,
        consent: true,
      });
      requestId.current = crypto.randomUUID();
      if (alive.current) {
        setGroups(await api.batches());
        setSelection([]);
        setRetry((n) => n + 1);
      }
    } catch (e) {
      if (alive.current) setError(message(e, '建立失敗，請重試。'));
    } finally {
      working.current = false;
      if (alive.current) setBusy('');
    }
  }
  async function retryItem(item: api.ResumeBatch['items'][number]) {
    if (working.current) return;
    working.current = true;
    setBusy('正在重試…');
    setError('');
    try {
      await api.request(`/documents/${item.id}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ revision: item.revision, kind: 'tailor', consent: true, batch: true }),
      });
      if (alive.current) setGroups(await api.batches());
    } catch (e) {
      if (alive.current) setError(message(e, '重試失敗。'));
    } finally {
      working.current = false;
      if (alive.current) {
        setBusy('');
        setRetry((n) => n + 1);
      }
    }
  }
  function overflowNotice(title: string, pages: number) {
    const notice = `「${title}」共 ${pages} 頁，超過原訂目標；PDF 仍保留完整內容，可正常下載。`;
    setExportNotices((current) => (current.includes(notice) ? current : [...current, notice]));
  }
  async function render(id: string, revision: number, title: string) {
    const { id: taskId } = await api.start(id, revision, 'render', false);
    let polls = 0;
    while (true) {
      if (!alive.current) return null;
      const task = await api.task(taskId);
      if (task.status === 'failed') throw new Error(task.error || 'PDF 產生失敗，請重試。');
      if (task.status === 'succeeded') {
        if (task.result?.overflow) overflowNotice(title, task.result.pages ?? 0);
        return taskId;
      }
      if (++polls > 154) throw new Error('PDF 仍在背景處理，請稍後重試下載。');
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }
  function save(url: string, name: string) {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  async function downloadOne(item: api.ResumeBatch['items'][number]) {
    if (working.current) return;
    working.current = true;
    setError('');
    setExportNotices([]);
    setBusy('正在準備 PDF…');
    setDownloading(item.id);
    try {
      const taskId = await render(item.id, item.revision, item.title);
      if (taskId && alive.current) save(await api.artifact(taskId, 'pdf'), `${fileName(item.title)}.pdf`);
    } catch (e) {
      if (alive.current) setError(message(e, '下載失敗。'));
    } finally {
      working.current = false;
      if (alive.current) {
        setBusy('');
        setDownloading('');
      }
    }
  }
  async function download(group: api.ResumeBatch) {
    if (working.current) return;
    working.current = true;
    setError('');
    setExportNotices([]);
    setBusy('正在準備 PDF…');
    setDownloading(group.id);
    try {
      const items = await api.request<{ id: string; revision: number; ready?: boolean; pages?: number | null; overflow?: boolean }[]>(
        `/batches/${group.id}/export`,
        { method: 'POST' },
      );
      const title = (id: string) => group.items.find((row) => row.id === id)?.title || '';
      // The server prepares each PDF as soon as its resume finishes; render only the rest.
      const ready = items.filter((item) => item.ready);
      for (const item of ready) if (item.overflow && item.pages) overflowNotice(title(item.id), item.pages);
      const missing = items.filter((item) => !item.ready);
      setBusy(`已準備 PDF ${ready.length}／${items.length}…`);
      const prepared = await prepareBatchExports(
        missing,
        (item) => render(item.id, item.revision, title(item.id)),
        (completed) => setBusy(`已準備 PDF ${ready.length + completed}／${items.length}…`),
        () => alive.current,
      );
      if (!prepared || !alive.current) return;
      setBusy('正在打包下載…');
      save(await api.batchZip(group.id), '客製履歷.zip');
    } catch (e) {
      if (alive.current) setError(message(e, '下載失敗。'));
    } finally {
      working.current = false;
      if (alive.current) {
        setBusy('');
        setDownloading('');
      }
    }
  }

  if (!owner)
    return (
      <section className="bs-page" aria-labelledby="batch-title">
        <BatchHeading remaining={null} />
        <div className="bs-signin">
          <FileText size={28} aria-hidden="true" />
          <p>登入後，就能用自己的履歷一次產生多份客製英文履歷。</p>
          <button className="career-button" onClick={onLogin}>
            登入／註冊
          </button>
        </div>
      </section>
    );

  return (
    <section className="bs-page" aria-labelledby="batch-title">
      <BatchHeading remaining={remaining} />
      {collectionError && (
        <div className="bs-alert" role="alert">
          <p>{collectionError}</p>
          <button className="career-button secondary" disabled={sourceBusy} onClick={reloadSet}>
            重新載入
          </button>
        </div>
      )}

      <div className="bs-steps">
        <section className="bs-step" aria-labelledby="batch-source-title">
          <header className="bs-step-head">
            <span className="bs-step-index" aria-hidden="true">1</span>
            <h2 id="batch-source-title">選擇原始履歷</h2>
          </header>
          {!libraryReady ? (
            <div className="bs-skeleton" aria-busy="true" />
          ) : (
            <div className="bs-sources">
              {uploaded && (
                <SourceCard
                  title={uploaded.title || '上傳的 PDF'}
                  meta="上傳的 PDF"
                  checked={!selected}
                  disabled={locked || !setsReady}
                  onSelect={() => chooseSource('', uploaded)}
                />
              )}
              {sources.map((record) => (
                <SourceCard
                  key={record.id}
                  title={record.document.title || '未命名履歷'}
                  meta={record.updated ? `更新於 ${new Date(record.updated).toLocaleDateString('zh-TW')}` : '履歷庫'}
                  checked={!uploaded && record.id === selected}
                  disabled={locked || !setsReady}
                  onSelect={() => chooseSource(record.id, null)}
                />
              ))}
              <button
                type="button"
                className="bs-source bs-source-upload"
                disabled={!ai || locked || !setsReady}
                onClick={() => setUploadOpen(true)}
              >
                <Upload size={20} aria-hidden="true" />
                <span className="bs-source-title">上傳 PDF 履歷</span>
              </button>
            </div>
          )}
        </section>

        <section className="bs-step" aria-labelledby="batch-jobs-title">
          <header className="bs-step-head">
            <span className="bs-step-index" aria-hidden="true">2</span>
            <h2 id="batch-jobs-title">選擇職缺</h2>
            <span className="bs-count" aria-live="polite">
              已選 {chosen.length}／{LIMIT}
            </span>
          </header>
          <JobSearch disabled={locked} inPool={(id) => pool.some((job) => job.id === id)} onAdd={add} />
          <div className="bs-list-tools">
            <button type="button" disabled={locked || !fresh.length} onClick={() => pick(fresh.slice(0, LIMIT).map((job) => job.id))}>
              選前 {Math.min(LIMIT, fresh.length)} 個未產生
            </button>
            <button type="button" disabled={locked || !chosen.length} onClick={() => pick([])}>
              全部取消
            </button>
          </div>
          {!pool.length ? (
            <div className="bs-empty">
              <p>還沒有可選的職缺。用上面的搜尋加入，或先到職缺頁收藏想投的職缺。</p>
              <button type="button" className="career-button secondary" onClick={onBrowseJobs}>
                去看職缺
              </button>
            </div>
          ) : (
            <ul className="bs-jobs">
              {pool.map((job) => {
                const checked = selectedIds.includes(job.id);
                const tooThin = thin(job);
                const fromSearch = added.some((item) => item.id === job.id);
                return (
                  <li key={job.id}>
                    <label className="bs-job" data-checked={checked || undefined} data-disabled={tooThin || undefined}>
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={locked || tooThin || (!checked && chosen.length >= LIMIT)}
                        onChange={() => toggle(job)}
                        aria-label={`本次產生：${job.company} ${job.title}`}
                      />
                      <span className="bs-check" aria-hidden="true">
                        {checked && <Check size={14} strokeWidth={3} />}
                      </span>
                      <span className="bs-job-text">
                        <strong>{job.title}</strong>
                        <span>{job.company}</span>
                      </span>
                      <span className="bs-tags">
                        {fromSearch && <span className="bs-tag">搜尋加入</span>}
                        {tooThin ? (
                          <span className="bs-tag" data-tone="warn">說明不足</span>
                        ) : (
                          generated.has(job.id) && <span className="bs-tag" data-tone="done">已產生</span>
                        )}
                      </span>
                    </label>
                    {fromSearch && (
                      <button
                        type="button"
                        className="bs-remove"
                        aria-label={`移除：${job.title}`}
                        disabled={locked}
                        onClick={() => {
                          setAdded((current) => current.filter((item) => item.id !== job.id));
                          update((ids) => ids.filter((id) => id !== job.id));
                        }}
                      >
                        <X size={15} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="bs-dock" ref={dock}>
      {/* Out of credits, or not enough for this batch: the offer sits right above the generate button. */}
      {remaining !== null && tier && (remaining === 0 || chosen.length > remaining) && (
        <CreditUpsell
          source="batch_resumes"
          tier={tier}
          title={remaining === 0 ? undefined : `額度不足：這批需要 ${chosen.length} 次，剩餘 ${remaining} 次`}
        />
      )}
      <div className="bs-bar">
        <div className="bs-bar-status">
          {error ? (
            <span className="bs-bar-error" role="alert">
              {error}
              <button
                type="button"
                disabled={!!busy}
                onClick={() => {
                  setError('');
                  setRetry((n) => n + 1);
                }}
              >
                重新載入
              </button>
            </span>
          ) : busy ? (
            <output aria-live="polite">
              <Loader2 className="bs-spin" size={15} />
              {busy}
            </output>
          ) : (
            <span>
              使用 <strong>{chosen.length}</strong> 次額度
              {remaining !== null && `・剩餘 ${remaining} 次`}
              {blocker && <em>・{blocker}</em>}
            </span>
          )}
        </div>
        <button className="career-button" disabled={!canGenerate} onClick={() => void generate()}>
          <Sparkles size={17} />
          產生 {chosen.length} 份英文履歷
        </button>
      </div>
      </div>

      {groups.length > 0 && (
        <section className="bs-history" aria-labelledby="batch-history-title">
          <h2 id="batch-history-title">產出紀錄</h2>
          {exportNotices.length > 0 && (
            <details className="bs-notices">
              <summary>{exportNotices.length} 份履歷超過目標頁數，仍可完整下載</summary>
              {exportNotices.map((notice) => (
                <p key={notice}>{notice}</p>
              ))}
            </details>
          )}
          {groups.map((group, i) => {
            const pending = group.items.some((item) => ['queued', 'running'].includes(item.status));
            const done = group.items.filter((item) => item.status === 'succeeded').length;
            const failed = group.items.filter((item) => item.status === 'failed').length;
            return (
              <article className="bs-group" key={group.id}>
                <header>
                  <div>
                    <h3>第 {groups.length - i} 批</h3>
                    <p>
                      {done}／{group.items.length} 完成{failed > 0 && `・${failed} 份失敗`}
                      {pending && '・產生中，可以先離開這頁'}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="career-button secondary"
                    disabled={!!busy || pending || !done}
                    onClick={() => void download(group)}
                  >
                    {downloading === group.id ? <Loader2 className="bs-spin" size={16} /> : <FolderDown size={16} />}
                    全部下載
                  </button>
                </header>
                <div className="bs-progress" aria-hidden="true">
                  <span style={{ width: `${(done / Math.max(group.items.length, 1)) * 100}%` }} />
                </div>
                <ul>
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <span className="bs-result-title">{item.title}</span>
                      <span className="bs-status" data-status={item.status}>
                        {['queued', 'running'].includes(item.status) && <Loader2 className="bs-spin" size={13} />}
                        {STATUS[item.status] || item.status}
                      </span>
                      <span className="bs-result-actions">
                        {item.status === 'succeeded' && (
                          <>
                            <a href={`/resume?id=${encodeURIComponent(item.id)}`}>
                              <PencilLine size={15} />
                              編輯
                            </a>
                            <button type="button" disabled={!!busy} onClick={() => void downloadOne(item)}>
                              {downloading === item.id ? <Loader2 className="bs-spin" size={15} /> : <Download size={15} />}
                              下載
                            </button>
                          </>
                        )}
                        {item.status === 'failed' && (
                          <button type="button" disabled={!!busy || active} onClick={() => void retryItem(item)}>
                            <RotateCcw size={15} />
                            重試
                          </button>
                        )}
                      </span>
                      {item.status === 'failed' && item.error && <output className="bs-result-error">{item.error}</output>}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </section>
      )}

      {uploadOpen && (
        <ResumeImportDialog
          mode="select"
          ai={ai}
          unavailable={!healthReady}
          close={() => setUploadOpen(false)}
          create={async (document) => {
            await saveSource('', document);
            requestId.current = crypto.randomUUID();
            setUploadOpen(false);
          }}
        />
      )}
    </section>
  );
}

function BatchHeading({ remaining }: { remaining: number | null }) {
  return (
    <header className="bs-heading">
      <div>
        <h1 id="batch-title">批量生成履歷</h1>
      </div>
      {remaining !== null && (
        <p className="bs-credit">
          <strong>{remaining}</strong>
          <span>剩餘額度</span>
        </p>
      )}
    </header>
  );
}

function SourceCard({
  title,
  meta,
  checked,
  disabled,
  onSelect,
}: {
  title: string;
  meta: string;
  checked: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={checked}
      className="bs-source"
      data-checked={checked || undefined}
      disabled={disabled}
      onClick={onSelect}
    >
      <FileText size={20} aria-hidden="true" />
      <span className="bs-source-title">{title}</span>
      <span className="bs-source-meta">{meta}</span>
      {checked && (
        <span className="bs-source-check" aria-hidden="true">
          <Check size={14} strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

/** Searches every job and adds results to this batch without saving them. */
function JobSearch({ disabled, inPool, onAdd }: { disabled: boolean; inPool: (id: string) => boolean; onAdd: (job: Job) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Job[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  async function run(text: string) {
    const term = text.trim();
    if (!term) {
      setResults(null);
      return;
    }
    const id = ++latest.current;
    setSearching(true);
    setFailed(false);
    try {
      const rows = await browse({ p_query: term, p_limit: 8 });
      if (id === latest.current) setResults(rows);
    } catch {
      if (id === latest.current) setFailed(true);
    } finally {
      if (id === latest.current) setSearching(false);
    }
  }
  return (
    <div className="bs-search">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void run(query);
        }}
      >
        <Search size={18} aria-hidden="true" />
        <label className="bs-sr" htmlFor="batch-job-search">
          搜尋職缺加入這批
        </label>
        <input
          id="batch-job-search"
          type="search"
          value={query}
          placeholder="搜尋職稱或公司，加入這一批"
          onChange={(event) => {
            setQuery(event.target.value);
            if (!event.target.value.trim()) setResults(null);
          }}
        />
        <button type="submit" disabled={!query.trim() || searching}>
          {searching ? <Loader2 className="bs-spin" size={16} /> : '搜尋'}
        </button>
      </form>
      {failed && <p className="bs-search-note">搜尋暫時無法使用，請稍後再試。</p>}
      {results && !failed && (
        <ul className="bs-results" aria-live="polite">
          {!results.length && <li className="bs-search-note">找不到符合的職缺。</li>}
          {results.map((job) => {
            const included = inPool(job.id);
            return (
              <li key={job.id}>
                <span className="bs-job-text">
                  <strong>{job.title}</strong>
                  <span>{job.companyName}</span>
                </span>
                <button type="button" disabled={disabled || included} onClick={() => onAdd(job)}>
                  {included ? <Check size={15} /> : <Plus size={15} />}
                  {included ? '已在清單' : '加入'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
