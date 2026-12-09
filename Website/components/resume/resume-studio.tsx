'use client';
import { PdfDropZone } from './pdf-drop-zone';
import { LayoutSettings } from './layout-settings';
import { DateRangeField } from './date-range-field';
import { Label } from '../ui/label';
import { Alert, AlertDescription } from '../ui/alert';
import {
  ResumeButton,
  ResumeSelect,
  ResumeInput,
  ResumeTextarea,
  ResumeCheckbox,
} from './controls';
/* Native links preserve the existing Vinext static navigation contract; blob previews cannot use the image optimizer. */
/* oxlint-disable next/no-html-link-for-pages, next/no-img-element */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import * as api from '../../lib/resume/api';
import { sameDocument, reconcileResume, retainDraft, recoverDraft, recoverMissingDraft, clearRecovery, clearSavedDrafts, discardDraft, type RecoveryDraft } from '../../lib/resume/sync';
import { exportDocument, downloadName, singleResumeDocument, type ResumeVersion } from '../../lib/resume/document';
import { client, browse } from '../../lib/career/api';
import { jobSnapshotKey, toResumeJob } from '../../lib/resume/job-target';
import { getEvidence } from '../../lib/career/profile-tools';
import {
  blankDocument,
  newBullet,
  type ResumeDocument,
  type SavedResume,
  type Resume,
  type Entry,
  type Task,
} from '../../lib/resume/types';
import { demoDocument } from '../../lib/resume/demo';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import './resume.css';
import { Workspace } from './workspace';
import { JobSelector } from './job-selector';
import { BulletAssist } from './bullet-assist';
import { ResumeLibrary } from './resume-library';
import { CreditBalance } from './credit-balance';
import { CreditUpsell, isCreditsExhausted } from './credit-upsell';
import { ResumeImportDialog } from './resume-import-dialog';
import { LibraryHeader, LibrarySkeleton, LoadErrorState, LoginState } from './workspace-states';
import { applyLibraryAction, type LibraryAction } from '../../lib/resume/library-actions';
import './workspace.css';
import './controls.css';
import './document-editor.css';
import './simplify-layout.css';
import './studio-design.css';

const copy = <T,>(value: T): T => structuredClone(value);
const message = (e: unknown) =>
  e instanceof Error ? e.message : '暫時無法完成，請重試。';
const safeLink = (url: string) => {
  try {
    return new URL(url).protocol === 'https:' ? url : '';
  } catch {
    return '';
  }
};
type Pending = { id: string; snapshot: ResumeDocument; documentId: string; version?: ResumeVersion };
export default function ResumeStudio() {
  const [docs, setDocs] = useState<SavedResume[]>([]);
  const [record, setRecord] = useState<SavedResume | null>(null);
  const [doc, setDoc] = useState<ResumeDocument>(blankDocument);
  const [ready, setReady] = useState(false),
    [online, setOnline] = useState(false),
    [ai, setAi] = useState(false);
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [conflict, setConflictState] = useState<SavedResume | 'deleted' | null>(null);
  const conflictRef = useRef(conflict);
  const [connected, setConnected] = useState(true);
  const [syncError, setSyncError] = useState('');
  const [authExpired, setAuthExpired] = useState(false);
  const [backupError, setBackupError] = useState('');
  const [confirmCloud, setConfirmCloud] = useState(false);
  const retrySave = useRef(false);
  const writeGeneration = useRef(0);
  const libraryActionBusy = useRef(false);
  const editorId = useRef('');
  const draftOwner = useRef('');
  const draftRevision = useRef(0);
  const recoveredBackup = useRef<RecoveryDraft | null>(null);
  const [busy, setBusy] = useState(false),
    [pending, setPending] = useState<Pending | null>(null),
    [progress, setProgress] = useState('');
  const [consent, setConsent] = useState(false),
    [userId, setUserId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    pdf: string;
    png: string;
    pages: number;
    snapshot: string;
  } | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [imported, setImported] = useState<Resume | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [localMode, setLocalMode] = useState(false);
  const [loginRequired, setLoginRequired] = useState(false);
  const [loadFailed, setLoadFailed] = useState('');
  const [reuseId, setReuseId] = useState('');
  const recordRef = useRef(record),
    docRef = useRef(doc),
    chain = useRef<Promise<unknown>>(Promise.resolve());
  const pendingKey = useRef('resume-pending:guest'),
    recoveryKey = useRef('resume-recovery:guest');
  const authOwner = useRef<string | null | undefined>(undefined);
  const scope = useRef(0),
    previewRef = useRef(preview);
  const docsRef = useRef(docs);
  const activity = useRef({ saving, busy, pending, ready, online, authExpired });
  useEffect(() => {
    activity.current = { saving, busy, pending, ready, online, authExpired };
  }, [saving, busy, pending, ready, online, authExpired]);
  useEffect(() => {
    recordRef.current = record;
    docRef.current = doc;
    previewRef.current = preview;
    docsRef.current = docs;
  }, [record, doc, preview, docs]);
  const setConflict = useCallback((value: SavedResume | 'deleted' | null) => {
    conflictRef.current = value;
    setConflictState(value);
  }, []);
  const changed =
    !!record && !sameDocument(doc, record.document);
  const stale = !!preview && !sameDocument(JSON.parse(preview.snapshot), exportDocument(doc));
  const clearPreview = useCallback(() => {
    const p = previewRef.current;
    if (p) {
      URL.revokeObjectURL(p.pdf);
      URL.revokeObjectURL(p.png);
    }
    setPreview(null);
  }, []);

  const select = useCallback((r: SavedResume) => {
    writeGeneration.current++;
    recordRef.current = r;
    draftRevision.current = r.revision;
    docRef.current = singleResumeDocument(copy(r.document));
    setRecord(r);
    setDoc(singleResumeDocument(copy(r.document)));

    setError('');
    setSaveError('');
    setConflict(null);
    setConfirmCloud(false);
    recoveredBackup.current = null;
    retrySave.current = false;
    setNotice('');
    const p = previewRef.current;
    if (p) {
      URL.revokeObjectURL(p.pdf);
      URL.revokeObjectURL(p.png);
    }
    setPreview(null);
    window.history.replaceState({}, '', `/resume?id=${r.id}`);
  }, [setConflict]);

  const openSaved = useCallback((saved: SavedResume) => {
    select(saved);
    try {
      clearSavedDrafts(localStorage, draftOwner.current, saved);
      const recovery = recoverDraft(localStorage, draftOwner.current, saved, editorId.current);
      if (!recovery) return;
      recoveredBackup.current = recovery;
      draftRevision.current = recovery.revision;
      docRef.current = singleResumeDocument(copy(recovery.document));
      setDoc(singleResumeDocument(copy(recovery.document)));
      if (saved.revision !== recovery.revision) setConflict(saved);
      else setNotice('已恢復這台裝置尚未同步的修改。');
    } catch {
      setBackupError('這個瀏覽器無法保留離線備份，請確認同步完成後再離開。');
    }
  }, [select, setConflict]);

  useEffect(() => {
    let alive = true;
    async function init() {
      try {
        const {
          data: { session },
        } = await client().auth.getSession();
        if (!alive) return;
        const uid = session?.user.id ?? null;
        api.bindIdentity(uid);
        editorId.current = crypto.randomUUID();
        setConnected(navigator.onLine);
        setUserId(uid);
        authOwner.current = uid;
        pendingKey.current = `resume-pending:${uid ?? 'guest'}`;
        recoveryKey.current = `resume-recovery:${uid ?? 'guest'}`;
        // A signed-in account needs both; request the library alongside health instead
        // of after it. (Local previews still wait: health sets their session cookie.)
        const listing = uid ? api.list() : null;
        listing?.catch(() => { /* Handled where it is awaited below. */ });
        const h = await api.health();
        if (!alive) return;
        setLocalMode(h.mode === 'local');
        draftOwner.current = `${h.mode}:${uid ?? 'guest'}`;
        if (h.mode !== 'local' && !uid) {
          setLoginRequired(true);
          return;
        }
        setOnline(true);
        setAi(h.ai);
        const items = await (listing ?? api.list());
        if (!alive) return;
        setDocs(items);
        const params = new URLSearchParams(window.location.search);
        const active = items.find((d) => d.id === params.get('id'));
        let restored: Pending | null = null;
        try {
          restored = JSON.parse(
            sessionStorage.getItem(pendingKey.current) || 'null',
          );
        } catch {
          /* ignore corrupt session metadata */
        }
        if (active) openSaved(active);
        if (params.has('id') && !active) setNotice('找不到這份履歷，可能已刪除或不屬於目前帳號。');
        if (!active && params.has('id') && !params.has('job')) {
          try {
            const recovery = recoverMissingDraft(localStorage, draftOwner.current, items.map(item => item.id), params.get('id'));
            if (recovery) {
              select({ id: recovery.id, revision: recovery.revision, document: blankDocument() });
              recoveredBackup.current = recovery;
              docRef.current = singleResumeDocument(copy(recovery.document));
              setDoc(singleResumeDocument(copy(recovery.document)));
              setConflict('deleted');
            }
          } catch { /* Storage restrictions do not block server documents. */ }
        }
        if (restored && active?.id === restored.documentId) setPending(restored);
        if (params.has('job')) {
          try {
            const jobId = params.get('job')!;
            let job = null;
            try {
              const cached = JSON.parse(sessionStorage.getItem(jobSnapshotKey(jobId)) || 'null');
              if (cached?.id === jobId && typeof cached.title === 'string' &&
                  typeof cached.company === 'string' && typeof cached.description === 'string' &&
                  typeof cached.url === 'string') job = cached;
            } catch { /* A direct link also works without session storage. */ }
            if (!job) {
              const matches = await browse({ p_job_id: jobId, p_limit: 1 });
              if (!alive) return;
              const match = matches.find(item => item.id === jobId);
              if (match) job = toResumeJob(match);
            }
            if (job) {
              const next = blankDocument();
              next.job = job;
              next.title = `${job.company} · ${job.title}`;
              const result = await api.create(next);
              if (!alive) return;
              setDocs([result, ...items]);
              select(result);

            } else
              setNotice('找不到這個職缺，請返回職缺頁重新選擇。');
          } catch {
            setNotice('職缺內容尚未帶入，請重新從職缺頁開啟。');
          }
        }
        // Migrate the older per-tab backup without overwriting a newer server revision.
        try {
          const recovery = JSON.parse(
            sessionStorage.getItem(recoveryKey.current) || 'null',
          );
          if (
            recovery &&
            active &&
            active.id === recovery.id &&
            !recoveredBackup.current &&
            !sameDocument(active.document, recovery.document)
          ) {
            docRef.current = singleResumeDocument(copy(recovery.document));
            draftRevision.current = recovery.revision;
            setDoc(singleResumeDocument(copy(recovery.document)));
            if (active.revision !== recovery.revision) setConflict(active);
            else setNotice('已恢復這個分頁尚未儲存的內容。');
          }
        } catch {
          /* ignore corrupt recovery */
        }
      } catch (e) {
        if (alive) {
          if (e instanceof api.ResumeApiError && e.status === 401) {
            setOnline(false);
            setLoginRequired(true);
          } else {
            setLoadFailed(message(e));
          }
        }
      } finally {
        if (alive) setReady(true);
      }
    }
    void init();
    const {
      data: { subscription },
    } = client().auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;
      if (
        (event === 'SIGNED_OUT' || event === 'SIGNED_IN') &&
        authOwner.current !== undefined &&
        (session?.user.id ?? null) !== authOwner.current
      ) {
        try {
          if (recordRef.current) retainDraft(localStorage, draftOwner.current, editorId.current, { ...recordRef.current, revision: draftRevision.current }, docRef.current);
        } catch { /* Existing in-tab recovery remains available. */ }
        scope.current++;
        api.invalidateIdentity();
        recordRef.current = null;
        setRecord(null);
        window.location.reload();
      } else if (session?.user.id === authOwner.current && event === 'TOKEN_REFRESHED') {
        setAuthExpired(false);
        window.dispatchEvent(new Event('resume-auth-ready'));
      }
    });
    return () => {
      alive = false;
      subscription.unsubscribe();
    };
  }, [select, openSaved, setConflict]);

  useEffect(() => {
    if (!record || !ready) return;
    try {
      sessionStorage.setItem(
        recoveryKey.current,
        JSON.stringify({
          id: record.id,
          revision: draftRevision.current,
          document: doc,
        }),
      );
      retainDraft(localStorage, draftOwner.current, editorId.current, { ...record, revision: draftRevision.current }, doc);
      // Browser storage availability is external state, detected by this write.
      // oxlint-disable-next-line react/react-compiler
      setBackupError('');
    } catch {
      setBackupError('這個瀏覽器無法保留離線備份，請確認同步完成後再離開。');
    }
  }, [doc, record, ready]);
  useEffect(() => {
    const beforeUnload = (e: BeforeUnloadEvent) => {
      if (recordRef.current && !sameDocument(docRef.current, recordRef.current.document)) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [changed]);

  const refreshing = useRef(false);
  const refreshRemote = useCallback(async () => {
    const state = activity.current;
    if (refreshing.current || !state.ready || !state.online || state.authExpired ||
        state.busy || state.saving || state.pending || !navigator.onLine) return;
    refreshing.current = true;
    const epoch = scope.current, stamp = writeGeneration.current;
    try {
      const index = await api.index();
      const known = new Map(docsRef.current.map(item => [item.id, item]));
      const changedItems = index.filter(item => known.get(item.id)?.revision !== item.revision);
      // Fetch only changed documents; the polling response never carries CV text.
      for (let i = 0; i < changedItems.length; i += 3) {
        const fresh = await Promise.all(changedItems.slice(i, i + 3).map(async item => {
          try { return await api.get(item.id); }
          catch (e) { if (e instanceof api.ResumeApiError && e.status === 404) return null; throw e; }
        }));
        for (const item of fresh) if (item) known.set(item.id, item);
      }
      if (epoch !== scope.current || stamp !== writeGeneration.current ||
          activity.current.saving || activity.current.busy || activity.current.pending) return;
      const items = index.flatMap(item => known.has(item.id) ? [known.get(item.id)!] : []);
      docsRef.current = items;
      setDocs(items);
      const saved = recordRef.current;
      if (saved) {
        const remote = items.find(item => item.id === saved.id) ?? null;
        const decision = reconcileResume(saved, docRef.current, remote);
        if (remote && (decision === 'replace' || decision === 'acknowledge')) {
          recordRef.current = remote;
          draftRevision.current = remote.revision;
          setRecord(remote);
          if (decision === 'replace') {
            docRef.current = singleResumeDocument(copy(remote.document));
            setDoc(singleResumeDocument(copy(remote.document)));
            clearPreview();
            setNotice('已載入其他裝置儲存的最新版本。');
          }
          setConflict(null);
          setSaveError('');
          setError('');
          retrySave.current = false;
          try { clearSavedDrafts(localStorage, draftOwner.current, remote); } catch { /* Next save can retry. */ }
        } else if (decision === 'conflict') setConflict(remote);
        else if (decision === 'deleted') {
          if (!sameDocument(saved.document, docRef.current)) setConflict('deleted');
          else {
            recordRef.current = null;
            setRecord(null);
            clearPreview();
            setNotice('這份履歷已在其他裝置刪除。');
            window.history.replaceState({}, '', '/resume');
          }
        }
      }
      setConnected(true);
      setSyncError('');
      if (retrySave.current && !conflictRef.current) setSaveError('');
    } catch (e) {
      if (epoch !== scope.current) return;
      if (e instanceof api.ResumeApiError && e.status === 401) setAuthExpired(true);
      else setSyncError('暫時無法確認其他裝置的更新；這台裝置的修改仍保留。');
    } finally { refreshing.current = false; }
  }, [clearPreview, setConflict]);

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void refreshRemote(); };
    const reconnect = () => { setConnected(true); refresh(); };
    const disconnect = () => setConnected(false);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', disconnect);
    window.addEventListener('resume-auth-ready', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 30_000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', disconnect);
      window.removeEventListener('resume-auth-ready', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [refreshRemote]);

  const persist = useCallback(async (): Promise<SavedResume> => {
    const captured = copy(docRef.current),
      r = recordRef.current;
    if (!r) throw new Error('請先建立履歷。');
    const epoch = scope.current;
    const work = chain.current
      .catch(() => {})
      .then(async () => {
        const current = recordRef.current;
        if (!current || current.id !== r.id || epoch !== scope.current)
          throw new Error('工作階段已變更。');
        if (conflictRef.current) throw new api.ResumeApiError('請先選擇要保留的版本；目前修改仍保留。', 409);
        if (sameDocument(current.document, captured))
          return current;
        setSaving(true);
        activity.current.saving = true;
        writeGeneration.current++;
        setSaveError('');
        try {
          const saved = await api.save(current.id, current.revision, captured);
          if (epoch !== scope.current) throw new Error('工作階段已變更。');
          recordRef.current = saved;
          draftRevision.current = saved.revision;
          setRecord(saved);
          setDocs((items) =>
            items.map((item) => (item.id === saved.id ? saved : item)),
          );
          retrySave.current = false;
          try { clearSavedDrafts(localStorage, draftOwner.current, saved); } catch { /* Keep the backup if storage is unavailable. */ }
          return saved;
        } catch (e) {
          if (epoch !== scope.current) throw e;
          retrySave.current = api.retryableSaveError(e);
          if (e instanceof api.ResumeApiError && e.status === 401) setAuthExpired(true);
          if (e instanceof api.ResumeApiError && (e.status === 409 || e.status === 404)) {
            try {
              const remote = await api.get(current.id);
              if (epoch !== scope.current) throw e;
              // A lost response may hide a successful save. Acknowledge the
              // exact content instead of creating a false editing conflict.
              if (sameDocument(remote.document, captured)) {
                recordRef.current = remote;
                draftRevision.current = remote.revision;
                setRecord(remote);
                setDocs(items => items.map(item => item.id === remote.id ? remote : item));
                setSaveError('');
                setConflict(null);
                try { clearSavedDrafts(localStorage, draftOwner.current, remote); } catch { /* Best effort. */ }
                return remote;
              }
              setConflict(remote);
            } catch (lookup) {
              if (epoch !== scope.current) throw lookup;
              if (lookup instanceof api.ResumeApiError && lookup.status === 404) setConflict('deleted');
              else if (!conflictRef.current) retrySave.current = true;
            }
          }
          setSaveError(message(e));
          throw e;
        } finally {
          setSaving(false);
          activity.current.saving = false;
        }
      });
    chain.current = work;
    return work;
  }, [setConflict]);

  useEffect(() => {
    if (!ready || !record || !changed || !online || !connected || authExpired || conflict || busy || pending || saveError) return;
    const timer = setTimeout(() => {
      void persist().catch((e) => setError(message(e)));
    }, 1600);
    return () => clearTimeout(timer);
  }, [doc, record, ready, changed, online, connected, authExpired, conflict, busy, pending, saveError, persist]);

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const t = await api.task(pending!.id);
        if (cancelled) return;
        setProgress(
          t.kind === 'render'
            ? '正在排版 PDF…'
            : t.kind === 'analyze'
              ? '正在比對職缺與經歷…'
              : '正在整份改寫、查核並評分…',
        );
        if (t.status === 'queued' || t.status === 'running') {
          timer = setTimeout(poll, 1200);
          return;
        }
        if (t.status === 'failed')
          throw new Error(t.error || '處理失敗，請重試。');
        if (t.kind === 'render' && t.result) {
          const pdf = await api.artifact(t.id, 'pdf');
          let png: string;
          try {
            png = await api.artifact(t.id, 'png');
          } catch (e) {
            URL.revokeObjectURL(pdf);
            throw e;
          }
          if (cancelled) {
            URL.revokeObjectURL(pdf);
            URL.revokeObjectURL(png);
            return;
          }
          if (recordRef.current?.id === pending!.documentId) {
            const old = previewRef.current;
            if (old) {
              URL.revokeObjectURL(old.pdf);
              URL.revokeObjectURL(old.png);
            }
            setPreview({
              pdf,
              png,
              pages: t.result.pages ?? 1,
              snapshot: JSON.stringify(exportDocument(pending!.snapshot, pending!.version ?? 'tailored')),
            });
            setNotice(
              t.result.overflow
                ? `目前為 ${t.result.pages} 頁，超過目標頁數。可以刪減內容或調整為兩頁。`
                : 'PDF 已更新，可以檢查並下載。',
            );
          } else {
            URL.revokeObjectURL(pdf);
            URL.revokeObjectURL(png);
          }
        } else if (t.result?.document) {
          if (
            recordRef.current?.id === pending!.documentId &&
            sameDocument(docRef.current, pending!.snapshot)
          ) {
            const next =
              t.kind === 'tailor'
                ? {
                    ...t.result.document,
                    resume: copy(
                      pending!.snapshot.resume.entries.length
                        ? pending!.snapshot.resume
                        : pending!.snapshot.base,
                    ),
                    review_resume: t.result.document.resume,
                    review_original: copy(
                      pending!.snapshot.resume.entries.length
                        ? pending!.snapshot.resume
                        : pending!.snapshot.base,
                    ),
                    review_decisions: {},
                  }
                : t.result.document;
            const current = recordRef.current;
            const saved = await api.save(current.id, current.revision, next);
            if (cancelled) return;
            recordRef.current = saved;
            draftRevision.current = saved.revision;
            docRef.current = next;
            setRecord(saved);
            setDoc(next);
            setDocs((items) =>
              items.map((item) => (item.id === saved.id ? saved : item)),
            );

            setNotice(
              t.kind === 'analyze'
                ? '已整理需要補充的資訊。回答後請把確認的事實補進基本經歷，再產生草稿。'
                : '評分與改寫建議已完成，可逐項採用。',
            );
          } else
            setNotice(
              '你已修改內容，這次結果未覆蓋目前草稿。請儲存後重新產生。',
            );
        }
        sessionStorage.removeItem(pendingKey.current);
        setPending(null);
        setProgress('');
      } catch (e) {
        if (!cancelled) {
          setError(message(e));
          setPending(null);
          setProgress('');
          sessionStorage.removeItem(pendingKey.current);
        }
      }
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pending]);

  async function run(kind: Task['kind']) {
    if (busy || pending) return;
    setError('');
    setSaveError('');
    setNotice('');
    setBusy(true);
    try {
      const saved = await persist();
      const task = await api.start(saved.id, saved.revision, kind, consent, 'tailored');
      const p = { id: task.id, snapshot: saved.document, documentId: saved.id, version: 'tailored' as const };
      sessionStorage.setItem(pendingKey.current, JSON.stringify(p));
      setPending(p);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function add(demo = false) {
    setBusy(true);
    setError('');
    try {
      if (recordRef.current) await persist();
      const initial = demo ? demoDocument() : blankDocument();
      if (demo) {
        initial.review_resume = copy(initial.resume);
        initial.review_original = copy(initial.base);
        initial.resume = copy(initial.base);
        initial.review_decisions = {};
      }
      const result = await api.create(initial);
      setDocs((items) => [result, ...items]);
      select(result);

      if (demo) {
        const t = await api.start(result.id, result.revision, 'render', false);
        const p = {
          id: t.id,
          snapshot: result.document,
          documentId: result.id,
        };
        sessionStorage.setItem(pendingKey.current, JSON.stringify(p));
        setPending(p);
      }
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function switchDocument(r: SavedResume) {
    if (pending || busy || r.id === recordRef.current?.id) return;
    setBusy(true);
    try {
      if (recordRef.current) await persist();
      openSaved(await api.get(r.id));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function createImported(document: ResumeDocument) {
    if (libraryActionBusy.current || !online || authExpired || !connected)
      throw new Error('目前無法建立履歷，請確認連線與登入狀態後重試。');
    libraryActionBusy.current = true;
    activity.current.busy = true;
    writeGeneration.current++;
    setBusy(true);
    const epoch = scope.current;
    try {
      const result = await api.create(document);
      if (epoch !== scope.current) throw new Error('帳號已變更，請重新開啟履歷。');
      setDocs(items => [result, ...items]);
      select(result);
      setImportOpen(false);
      setNotice('已從 CV 建立履歷，可以繼續編輯與調整排版。');
    } finally {
      libraryActionBusy.current = false;
      activity.current.busy = false;
      setBusy(false);
    }
  }
  async function returnToLibrary() {
    if (busy || pending) return;
    setBusy(true);
    try {
      if (recordRef.current) await persist();
      window.location.assign('/resume');
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  async function manageLibrary(action: LibraryAction) {
    if (libraryActionBusy.current) throw new Error('請等待目前操作完成。');
    libraryActionBusy.current = true;
    activity.current.busy = true;
    writeGeneration.current++;
    setBusy(true);
    setNotice('');
    const epoch = scope.current;
    try {
      const result = await applyLibraryAction(api, action);
      if (epoch !== scope.current) throw new Error('帳號已變更，請重新開啟履歷。');
      setDocs(items => result.type === 'deleted'
        ? items.filter(item => item.id !== result.id)
        : [result.saved, ...items.filter(item => item.id !== result.saved.id)]);
      setNotice(action.type === 'rename' ? '已重新命名履歷。' : action.type === 'duplicate' ? '已建立履歷副本。' : '已刪除履歷。');
      return result;
    } catch (e) {
      if (e instanceof api.ResumeApiError && e.status === 401) setAuthExpired(true);
      throw e;
    } finally {
      libraryActionBusy.current = false;
      activity.current.busy = false;
      setBusy(false);
      // Refresh the list after a conflict, a remote deletion or an ambiguous response.
      void refreshRemote();
    }
  }
  async function duplicate() {
    if (busy || pending) return;
    setBusy(true);
    try {
      await chain.current.catch(() => {});
      const document = copy(docRef.current);
      const source = copy(docRef.current);
      const original = recordRef.current;
      const epoch = scope.current;
      document.title = `${document.title.slice(0, 290)}（副本）`;
      const result = await api.create(document);
      if (epoch !== scope.current) return;
      const laterEdits = copy(docRef.current);
      try {
        if (original) discardDraft(localStorage, draftOwner.current, original.id, editorId.current);
        if (original) clearSavedDrafts(localStorage, draftOwner.current, { ...original, document: source });
        if (recoveredBackup.current) clearRecovery(localStorage, recoveredBackup.current);
      } catch { /* Keeping an extra backup is safe. */ }
      setDocs((items) => [result, ...items]);
      select(result);
      if (!sameDocument(source, laterEdits)) {
        const next = { ...laterEdits, title: result.document.title };
        docRef.current = next;
        setDoc(next);
      }
      setNotice('已另存副本');
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  async function loadRemoteVersion() {
    const current = recordRef.current;
    if (!current || busy || pending) return;
    setBusy(true);
    const epoch = scope.current;
    try {
      let remote: SavedResume | null;
      try { remote = await api.get(current.id); }
      catch (e) { if (e instanceof api.ResumeApiError && e.status === 404) remote = null; else throw e; }
      if (epoch !== scope.current) return;
      try {
        discardDraft(localStorage, draftOwner.current, current.id, editorId.current);
        clearSavedDrafts(localStorage, draftOwner.current, { ...current, document: docRef.current });
        if (recoveredBackup.current) clearRecovery(localStorage, recoveredBackup.current);
        sessionStorage.removeItem(recoveryKey.current);
      } catch { /* Storage restrictions must not block the user's resolution. */ }
      if (remote) {
        select(remote);
        setDocs(items => items.map(item => item.id === remote.id ? remote : item));
        setNotice('已載入最新儲存版本。');
      } else {
        recordRef.current = null;
        setRecord(null);
        setDocs(items => items.filter(item => item.id !== current.id));
        setConflict(null);
        setError('');
        clearPreview();
        window.history.replaceState({}, '', '/resume');
      }
      setConfirmCloud(false);
    } catch (e) { setError(message(e)); }
    finally { setBusy(false); }
  }
  const update = (patch: Partial<ResumeDocument>) => {
    setSaveError('');
    const next = { ...docRef.current, ...patch };
    docRef.current = next;
    setDoc(next);
  };
  const current = doc.resume;
  function updateResume(patch: Partial<Resume>) {
    setSaveError('');
    const d = docRef.current;
    const next = {
      ...d,
      resume: {
        ...d.resume,
        ...patch,
      },
    };
    docRef.current = next;
    setDoc(next);
  }
  function updateEntry(id: string, patch: Partial<Entry>) {
    updateResume({
      entries: current.entries.map((e) =>
        e.id === id ? { ...e, ...patch } : e,
      ),
    });
  }
  async function importEvidence() {
    if (!userId) return;
    setBusy(true);
    setError('');
    try {
      const evidence = await getEvidence(userId);
      const entries: Entry[] = evidence.document.entries.map((e) => ({
        id: crypto.randomUUID(),
        section:
          e.kind === 'education'
            ? 'Education'
            : e.kind === 'project' || e.kind === 'research'
              ? 'Projects'
              : 'Experience',
        title: e.title,
        organization: '',
        date: [e.start_month, e.ongoing ? 'Present' : e.end_month]
          .filter(Boolean)
          .join(' – '),
        location: '',
        included: true,
        bullets: e.description
          .split('\n')
          .filter(Boolean)
          .slice(0, 12)
          .map(newBullet),
      }));
      update({
        resume: {
          ...doc.resume,
          entries: [...doc.resume.entries, ...entries].slice(0, 30),
        },
      });
      setNotice(
        '已帶入帳號中的經歷。請確認英文內容、公司、學位與日期，再產生履歷。',
      );
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function upload(file: File | undefined) {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('PDF 不可超過 10 MB。');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const resume = await api.importPdf(file);
      setImported(resume);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const unavailable = !online || authExpired || busy || !!pending;
  const loginHref = `/login?next=${encodeURIComponent('/resume' + (typeof window === 'undefined' ? '' : window.location.search))}`;
  const syncStatus = authExpired ? '請重新登入' : conflict ? '有版本衝突' : !connected ? '離線，待同步'
    : saving ? (localMode ? '儲存中…' : '同步中…') : saveError ? '尚未儲存'
    : changed ? (localMode ? '等待儲存…' : '等待同步…') : syncError ? '等待連線'
    : localMode ? '已儲存本機' : '已同步雲端';
  return (
    <div className={`resume-studio${record ? '' : ' resume-library-view'}`} data-ui>
      {!record && <LibraryHeader localMode={localMode} />}
      <div className="rs-layout">
        <main className="rs-main">
          <div className="rs-notifications">
          {authExpired && <Alert className="rs-alert error" variant="destructive"><AlertDescription>登入已失效，請重新登入後繼續同步。這台裝置的修改仍保留。</AlertDescription><a className="rs-secondary" href={loginHref}>重新登入</a></Alert>}
          {conflict && <Alert className="rs-alert rs-sync-conflict" variant="destructive">
            <AlertDescription>{conflict === 'deleted' ? '這份履歷已在其他裝置刪除。你的修改仍保留，可以另存副本。' : '這份履歷已在其他裝置更新。你的修改仍保留，請選擇要使用的版本。'}</AlertDescription>
            <div className="rs-sync-actions">
              <ResumeButton className="rs-primary" disabled={unavailable || !connected} onClick={() => void duplicate()}>保留我的修改為副本</ResumeButton>
              <ResumeButton className="rs-secondary" disabled={unavailable || !connected} onClick={() => setConfirmCloud(true)}>{conflict === 'deleted' ? '捨棄這台裝置的修改' : '使用最新儲存版本'}</ResumeButton>
            </div>
          </Alert>}
          {backupError && <Alert className="rs-alert error" variant="destructive"><AlertDescription>{backupError}</AlertDescription></Alert>}
          {syncError && !conflict && !authExpired && <Alert className="rs-alert"><AlertDescription>{syncError}</AlertDescription><ResumeButton disabled={!connected} onClick={() => void refreshRemote()}>重新連線</ResumeButton></Alert>}
          {error && !conflict && !authExpired && isCreditsExhausted(error) && (
            <div className="rs-upsell" role="alert">
              <CreditUpsell source="resume_editor" />
              <ResumeButton aria-label="關閉提示" onClick={() => setError('')}>
                <X size={16} />
              </ResumeButton>
            </div>
          )}
          {error && !conflict && !authExpired && !isCreditsExhausted(error) && (
            <Alert className="rs-alert error" variant="destructive">
              <AlertDescription>{error}</AlertDescription>
              <ResumeButton aria-label="關閉錯誤" onClick={() => setError('')}>
                <X size={16} />
              </ResumeButton>
              {saveError && record && <ResumeButton disabled={unavailable} onClick={() => void duplicate()}>另存副本保留目前內容</ResumeButton>}
            </Alert>
          )}
          {notice && !conflict && !authExpired && !error && (
            <Alert className="rs-alert" aria-live="polite">
              <AlertDescription>{notice}</AlertDescription>
              <ResumeButton aria-label="關閉提示" onClick={() => setNotice('')}>
                <X size={16} />
              </ResumeButton>
            </Alert>
          )}
          </div>
          {!ready ? (
            <LibrarySkeleton />
          ) : loginRequired ? (
            <LoginState href={loginHref} />
          ) : loadFailed && !record ? (
            <LoadErrorState detail={loadFailed} retry={() => window.location.reload()} />
          ) : !record ? (
            <ResumeLibrary docs={docs} unavailable={unavailable} localMode={localMode} onAction={manageLibrary}
              create={() => void add()} upload={() => setImportOpen(true)} demo={() => void add(true)} />
          ) : (
            <>
              <Workspace
                returnToLibrary={() => void returnToLibrary()}
                library={
                  <div className="ws-library">
                    <ResumeSelect
                      aria-label="切換履歷"
                      title={doc.title}
                      value={record.id}
                      disabled={unavailable}
                      onChange={(e) => {
                        const r = docs.find((d) => d.id === e.target.value);
                        if (r) void switchDocument(r);
                      }}
                    >
                      {!docs.some(item => item.id === record.id) && <option value={record.id}>{doc.title}（未同步）</option>}
                      {docs.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.id === record.id ? doc.title : d.document.title}
                        </option>
                      ))}
                    </ResumeSelect>
                    <ResumeButton
                      disabled={unavailable}
                      onClick={() => void add()}
                      aria-label="建立新履歷"
                    >
                      <Plus size={17} />
                    </ResumeButton>
                  </div>
                }
                key={record.id}
                doc={doc}
                current={current}
                update={update}
                updateResume={updateResume}
                unavailable={unavailable}
                saveError={saveError}
                syncStatus={syncStatus}
                syncBlocked={!!conflict || authExpired || !connected}
                preview={preview}
                onPreview={(next) => {
                  const old = previewRef.current;
                  if (old) {
                    URL.revokeObjectURL(old.pdf);
                    URL.revokeObjectURL(old.png);
                  }
                  previewRef.current = next;
                  setPreview(next);
                }}
                stale={stale}
                save={() => void persist().catch((e) => setError(message(e)))}
                render={() => void run('render')}
                remove={() => setDeleteId(record.id)}
                duplicate={() => void duplicate()}
                localMode={localMode}
                rewriteAvailable={ai}
                rewriteRunning={!!pending && progress.includes('改寫')}
                rewriteConsent={consent}
                onRewriteConsent={setConsent}
                onRewrite={() => void run('tailor')}
                editor={(selection, choose) => {
                  const group = selection.startsWith('group:') ? selection.slice(6) : current.entries.find((e) => `entry:${e.id}` === selection)?.section;
                  const entrySection: Entry['section'] = group === 'Experience' || group === 'Education' ? group : 'Projects';
                  const entryLabel = { Experience: '工作經驗', Projects: '專案經歷', Education: '教育背景' }[entrySection];
                  const sectionEntries = current.entries.filter((e) => e.section === entrySection);
                  return (
                  <section className="rs-editor" aria-label="履歷內容編輯器">
                    <fieldset
                      disabled={busy || !!pending}
                      className="rs-fields"
                    >
                      <details
                        className="rs-job-panel"
                        hidden={selection !== 'job'}
                        open
                      >
                        <summary>
                          <span>
                            <FileText size={16} />
                            目標職缺
                          </span>
                          <ChevronDown size={16} />
                        </summary>
                        {selection === 'job' && <JobSelector value={doc.job} disabled={unavailable} onChange={job => update({ job })} />}
                      </details>
                      {selection === 'ai' && (
                        <div className="rs-import">
                          <div>
                            <strong>匯入履歷</strong>
                          </div>
                          <PdfDropZone disabled={!ai || !consent || unavailable} onFile={file => void upload(file)} onError={setError}>
                          <div className="rs-import-actions">
                            <Label
                              className={`rs-secondary ${!ai || !consent ? 'disabled' : ''}`}
                            >
                              <Upload size={15} />
                              上傳 PDF
                              <input
                                type="file"
                                accept="application/pdf"
                                disabled={!ai || !consent}
                                onChange={(e) => {
                                  void upload(e.target.files?.[0]);
                                  e.target.value = '';
                                }}
                              />
                            </Label>
                            {userId && (
                              <ResumeButton
                                className="rs-secondary"
                                onClick={() => void importEvidence()}
                              >
                                帶入帳號經歷
                              </ResumeButton>
                            )}
                          </div>
                          </PdfDropZone>
                          {docs.some((d) => d.id !== record.id && !d.document.demo) && (
                            <div className="rs-reuse">
                              <Label className="rs-field">使用現有履歷
                                <ResumeSelect value={reuseId} onChange={(e) => setReuseId(e.target.value)}>
                                  <option value="">選擇履歷</option>
                                  {docs.filter((d) => d.id !== record.id && !d.document.demo).map((d) => <option key={d.id} value={d.id}>{d.document.title}</option>)}
                                </ResumeSelect>
                              </Label>
                              <ResumeButton disabled={!reuseId} onClick={() => {
                                const source = docs.find((d) => d.id === reuseId);
                                if (source) setImported(copy(singleResumeDocument(source.document).resume));
                              }}>帶入經歷</ResumeButton>
                            </div>
                          )}
                        </div>
                      )}
                      <section
                        className="rs-form-section"
                        data-section="contact"
                        hidden={
                          selection !== 'contact' && selection !== 'summary'
                        }
                      >
                        <div className="rs-section-heading">
                          <h2>個人資料</h2>

                        </div>
                        <div
                          className="rs-form-grid"
                          hidden={selection === 'summary'}
                        >
                          <Field
                            label="英文姓名"
                            placeholder="Your full name"
                            value={current.name}
                            onChange={(name) => updateResume({ name })}
                          />
                          <Field
                            label="Email"
                            placeholder="you@example.com"
                            value={current.email}
                            onChange={(email) => updateResume({ email })}
                          />
                          <Field
                            label="所在地"
                            placeholder="Taipei, Taiwan"
                            value={current.location}
                            onChange={(location) => updateResume({ location })}
                          />
                          <Field
                            label="作品集 / 個人網站"
                            placeholder="https://…"
                            value={current.website}
                            onChange={(website) => updateResume({ website })}
                          />
                          <Field
                            label="電話（選填）"
                            placeholder="+886…"
                            value={current.phone}
                            onChange={(phone) => updateResume({ phone })}
                          />
                        </div>
                        <Label
                          className="rs-field"
                          hidden={selection !== 'summary'}
                        >
                          個人摘要（選填）
                          <ResumeTextarea
                            value={current.summary}
                            rows={3}
                            placeholder="A concise introduction in English…"
                            onChange={(e) =>
                              updateResume({ summary: e.target.value })
                            }
                          />
                        </Label>
                      </section>
                      <section
                        className="rs-form-section"
                        data-section="entries"
                        hidden={!selection.startsWith('entry:')}
                      >
                        <div className="rs-section-heading">
                          <h2>{entryLabel}</h2>

                        </div>
                        {!sectionEntries.length && (
                          <div className="rs-empty-entries">
                            <FileText size={26} />
                            <p>尚未新增{entryLabel}</p>
                          </div>
                        )}
                        {sectionEntries.map((entry) => (
                          <article
                            key={entry.id}
                            data-entry={entry.id}
                            hidden={selection !== `entry:${entry.id}`}
                            className={`rs-entry ${!entry.included ? 'excluded' : ''}`}
                          >
                            <div className="rs-entry-top">
                              <span className="rs-entry-category">{entryLabel}</span>
                              <Label className="rs-include">
                                <ResumeCheckbox
                                  checked={entry.included}
                                  onCheckedChange={(checked) =>
                                    updateEntry(entry.id, {
                                      included: checked,
                                    })
                                  }
                                />
                                納入
                              </Label>
                              <div className="rs-entry-actions">
                                <ResumeButton
                                  className="rs-icon"
                                  aria-label="移除經歷"
                                  onClick={() => {
                                    updateResume({
                                      entries: current.entries.filter(
                                        (e) => e.id !== entry.id,
                                      ),
                                    });
                                    choose(`group:${entry.section}`);
                                  }}
                                >
                                  <X size={15} />
                                </ResumeButton>
                              </div>
                            </div>
                            <Field
                              label={{ Experience: '職稱', Projects: '專案名稱', Education: '學位／科系' }[entrySection]}
                              value={entry.title}
                              placeholder={{ Experience: 'Software Engineering Intern', Projects: '專案名稱', Education: 'B.S. in Computer Science' }[entrySection]}
                              onChange={(title) =>
                                updateEntry(entry.id, { title })
                              }
                            />
                            <div className="rs-form-grid">
                              <Field
                                label={{ Experience: '公司', Projects: '所屬組織', Education: '學校' }[entrySection]}
                                value={entry.organization}
                                onChange={(organization) =>
                                  updateEntry(entry.id, { organization })
                                }
                              />
                            </div>
                            <DateRangeField
                              value={entry.date}
                              section={entry.section}
                              onChange={(date) => updateEntry(entry.id, { date })}
                            />
                            <Field
                              label="地點（選填）"
                              value={entry.location}
                              onChange={(location) =>
                                updateEntry(entry.id, { location })
                              }
                            />
                            {entry.bullets.map((bullet, bi) => (
                              <div className="rs-bullet" key={bullet.id}>
                                <Label className="rs-field">
                                  <span>
                                    成果與貢獻 {bi + 1}
                                    {bullet.reason && (
                                      <em>
                                        <Sparkles size={12} />
                                        已調整
                                      </em>
                                    )}
                                  </span>
                                  <ResumeTextarea
                                    rows={2}
                                    value={bullet.text}
                                    placeholder="描述你完成的工作、具體貢獻與成果。"
                                    onChange={(e) =>
                                      updateEntry(entry.id, {
                                        bullets: entry.bullets.map((b) =>
                                          b.id === bullet.id
                                            ? {
                                                ...b,
                                                text: e.target.value,
                                              }
                                            : b,
                                        ),
                                      })
                                    }
                                  />
                                </Label>
                                <BulletAssist
                                  actions={
                                    <ResumeButton className="rs-remove-bullet" aria-label={`移除第 ${bi + 1} 點`}
                                      onClick={() => updateEntry(entry.id, { bullets: entry.bullets.filter((b) => b.id !== bullet.id) })}>
                                      移除此點
                                    </ResumeButton>
                                  }
                                  bullet={bullet}
                                  available={ai}
                                  demo={doc.demo}
                                  suggestion={doc.review_resume?.entries
                                    .find((e) => e.id === entry.id)
                                    ?.bullets.find((b) => b.id === bullet.id)}
                                  generate={async (style) => {
                                    const saved = await persist();
                                    return api.rewriteBullet(
                                      saved.id,
                                      saved.revision,
                                      'tailored',
                                      entry.id,
                                      bullet.id,
                                      style,
                                    );
                                  }}
                                  apply={(next) => {
                                    updateEntry(entry.id, {
                                      bullets: entry.bullets.map((b) =>
                                        b.id === bullet.id ? next : b,
                                      ),
                                    });
                                    if (doc.review_resume) {
                                      const decisions = {
                                        ...doc.review_decisions,
                                      };
                                      const key = `bullet:${entry.id}:${bullet.id}`;
                                      const proposed =
                                        doc.review_resume?.entries
                                          .find((e) => e.id === entry.id)
                                          ?.bullets.find(
                                            (b) => b.id === bullet.id,
                                          );
                                      if (proposed?.text === next.text)
                                        decisions[key] = true;
                                      else delete decisions[key];
                                      update({ review_decisions: decisions });
                                    }
                                  }}
                                />
                                <div className="rs-bullet-actions">
                                  {doc.review_resume &&
                                    bullet.source &&
                                    bullet.source !== bullet.text && (
                                      <details>
                                        <summary>
                                          查看原文與修改理由
                                          <ChevronDown size={13} />
                                        </summary>
                                        <div className="rs-diff">
                                          <small>原文</small>
                                          <p>{bullet.source}</p>
                                          <small>調整理由</small>
                                          <p>
                                            {bullet.reason ||
                                              '這段內容由你手動調整。'}
                                          </p>
                                          {bullet.requirement && (
                                            <>
                                              <small>對應職缺要求</small>
                                              <p>{bullet.requirement}</p>
                                            </>
                                          )}
                                          <ResumeButton
                                            className="rs-text-link"
                                            onClick={() =>
                                              updateEntry(entry.id, {
                                                bullets: entry.bullets.map(
                                                  (b) =>
                                                    b.id === bullet.id
                                                      ? {
                                                          ...b,
                                                          text: b.source,
                                                          reason: '',
                                                          requirement: '',
                                                        }
                                                      : b,
                                                ),
                                              })
                                            }
                                          >
                                            <RotateCcw size={13} />
                                            還原原文
                                          </ResumeButton>
                                        </div>
                                      </details>
                                    )}
                                </div>
                              </div>
                            ))}
                            <ResumeButton
                              className="rs-text-link"
                              disabled={entry.bullets.length >= 12}
                              onClick={() =>
                                updateEntry(entry.id, {
                                  bullets: [...entry.bullets, newBullet()],
                                })
                              }
                            >
                              <Plus size={14} />
                              新增一點
                            </ResumeButton>
                          </article>
                        ))}
                      </section>
                      <section
                        className="rs-form-section"
                        data-section="skills"
                        hidden={selection !== 'skills'}
                      >
                        <div className="rs-section-heading">
                          <h2>技能</h2>

                        </div>
                        <Label className="rs-field">
                          只列出你確實具備的技能
                          <ResumeTextarea
                            rows={2}
                            placeholder="Python, SQL, React…"
                            value={current.skills}
                            onChange={(e) =>
                              updateResume({ skills: e.target.value })
                            }
                          />
                        </Label>
                      </section>
                      {doc.questions.length > 0 && selection === 'ai' && (
                        <section className="rs-form-section">
                          <div className="rs-section-heading">
                            <h2>補充資訊</h2>

                          </div>
                          {doc.questions.map((q, i) => (
                            <Label className="rs-field" key={i}>
                              {q.question}
                              <ResumeTextarea
                                rows={2}
                                value={q.answer}
                                placeholder="沒有相關資訊可略過；確認後請同步補進基本經歷。"
                                onChange={(e) =>
                                  update({
                                    questions: doc.questions.map((item, n) =>
                                      n === i
                                        ? { ...item, answer: e.target.value }
                                        : item,
                                    ),
                                  })
                                }
                              />
                            </Label>
                          ))}
                        </section>
                      )}
                      <div className="rs-ai-panel" hidden={selection !== 'ai'}>
                        <h3>
                          <Sparkles size={17} />
                          依職缺改寫
                        </h3>

                        {!ai && (
                          <div className="rs-ai-unavailable">
                            AI 功能尚未啟用。可先手動編輯、產生 PDF，或查看示範。
                            {localMode && <details><summary>設定本機 AI</summary><p>在履歷服務的 .env.local 設定 RESUME_OPENAI_API_KEY，再重新啟動本機預覽。金鑰只由本機後端讀取。</p></details>}
                          </div>
                        )}
                        <CreditBalance userId={userId} busy={busy || Boolean(pending)} />
                        <p>每個帳號免費提供 1 次整份客製、5 次單列改寫（一次性）。Pro 另有每月 30 次整份客製、100 次單列改寫，Ultra 為每月 100 次與 500 次；失敗不扣額度。</p>
                        <Label className="rs-consent">
                          <ResumeCheckbox
                            checked={consent}
                            onCheckedChange={(checked) => setConsent(checked)}
                          />
                          我同意將履歷與職缺內容傳送給 AI，並會確認產生的內容。
                        </Label>
                        <div className="rs-ai-actions">
                          <ResumeButton
                            className="rs-secondary"
                            disabled={!ai || !consent}
                            onClick={() => void run('analyze')}
                          >
                            先找出資訊缺口
                          </ResumeButton>
                          <ResumeButton
                            className="rs-primary"
                            disabled={!ai || !consent}
                            onClick={() => void run('tailor')}
                          >
                            <Sparkles size={16} />
                            整份改寫與評分
                          </ResumeButton>
                        </div>

                      </div>
                    </fieldset>
                  </section>
                  );
                }}
                pdfPanel={
                  <aside className="rs-preview-panel" aria-label="PDF 預覽">
                    <div className="rs-preview-sticky">
                      <LayoutSettings document={doc} disabled={unavailable} update={update} />
                      {pending && <output className="rs-preview-processing">{progress || '正在準備…'}</output>}
                      {stale && (
                        <p className="rs-stale">
                          {localMode ? '正在自動更新 PDF，完成後即可下載。' : '內容已變更，請更新 PDF。'}
                        </p>
                      )}
                      <div className="rs-preview-actions">
                        {!localMode && (!preview || stale) && <ResumeButton className="rs-primary" disabled={unavailable} onClick={() => void run('render')}>更新 PDF</ResumeButton>}
                        {preview && !stale ? (
                          <a
                            className="rs-primary"
                            href={preview.pdf}
                            download={downloadName(doc)}
                          >
                            <Download size={16} />
                            下載 PDF
                          </a>
                        ) : (
                          <ResumeButton className="rs-primary" disabled>
                            <Download size={16} />
                            下載 PDF
                          </ResumeButton>
                        )}
                      </div>
                      {safeLink(doc.job.url) && (
                        <a
                          className="rs-apply-link"
                          href={safeLink(doc.job.url)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          準備好了？前往公司投遞
                          <ExternalLink size={14} />
                        </a>
                      )}
                    </div>
                  </aside>
                }
              />
            </>
          )}
        </main>
      </div>
      {importOpen && !record && (
        <ResumeImportDialog ai={ai} unavailable={!online || authExpired || !connected}
          close={() => setImportOpen(false)} create={createImported} />
      )}
      {imported && (
        <Modal label="確認匯入履歷" close={() => setImported(null)}>
          <DialogTitle>確認匯入履歷</DialogTitle>
          <p>確認後會取代這份履歷的內容。如要保留原本內容，請先另存副本。</p>
          <div className="rs-import-review">
            <h3>{imported.name || '未辨識姓名'}</h3>
            <p>{[imported.email, imported.phone, imported.location, imported.website].filter(Boolean).join(' · ')}</p>
            <p>{imported.summary}</p>
            {imported.entries.map((entry) => <section key={entry.id}>
              <h4>{entry.title} · {entry.organization}</h4>
              <p>{entry.date} {entry.location}</p>
              <ul>{entry.bullets.map((bullet) => <li key={bullet.id}>{bullet.text}</li>)}</ul>
            </section>)}
            <p>{imported.skills}</p>
          </div>
          <div className="rs-ai-actions">
            <ResumeButton onClick={() => setImported(null)} disabled={busy}>取消匯入</ResumeButton>
            <ResumeButton className="rs-primary" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                await persist();
                update({ resume: imported });
                setImported(null);

                setNotice('已帶入履歷，請確認內容後下載 PDF。');
              } catch (e) { setError(message(e)); }
              finally { setBusy(false); }
            }}>確認帶入履歷</ResumeButton>
          </div>
        </Modal>
      )}
      {confirmCloud && (
        <Modal label="確認使用儲存版本" close={() => { if (!busy) setConfirmCloud(false); }}>
          <DialogTitle>{conflict === 'deleted' ? '捨棄這台裝置的修改？' : '使用最新儲存版本？'}</DialogTitle>
          <p>這台裝置尚未同步的修改將捨棄。如要保留，請先另存副本。</p>
          <div className="rs-ai-actions">
            <ResumeButton disabled={busy} onClick={() => setConfirmCloud(false)}>取消</ResumeButton>
            <ResumeButton className="rs-primary" disabled={busy || !connected} onClick={() => void loadRemoteVersion()}>
              {busy ? '處理中…' : '確認'}
            </ResumeButton>
          </div>
        </Modal>
      )}
      {deleteId && (
        <Modal label="刪除履歷" close={() => setDeleteId(null)}>
          <DialogTitle>刪除這份履歷？</DialogTitle>
          <p>這份履歷及其 PDF 都會移除。</p>
          <div className="rs-ai-actions">
            <ResumeButton
              className="rs-secondary"
              onClick={() => setDeleteId(null)}
            >
              取消
            </ResumeButton>
            <ResumeButton
              className="rs-danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await chain.current.catch(() => {});
                  await api.remove(deleteId);
                  try {
                    discardDraft(localStorage, draftOwner.current, deleteId, editorId.current);
                    if (recoveredBackup.current) clearRecovery(localStorage, recoveredBackup.current);
                    sessionStorage.removeItem(recoveryKey.current);
                  } catch { /* A blocked browser store must not prevent deletion. */ }
                  setDocs((items) => items.filter((d) => d.id !== deleteId));
                  setRecord(null);
                  recordRef.current = null;
                  setConflict(null);
                  setSaveError('');
                  clearPreview();
                  setDeleteId(null);
                  window.history.replaceState({}, '', '/resume');
                } catch (e) {
                  setError(message(e));
                  setDeleteId(null);
                } finally {
                  setBusy(false);
                }
              }}
            >
              刪除履歷
            </ResumeButton>
          </div>
        </Modal>
      )}
    </div>
  );
}
function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <Label className="rs-field">
      {label}
      <ResumeInput
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </Label>
  );
}

function Modal({
  children,
  label,
  close,
}: {
  children: ReactNode;
  label: string;
  close: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="resume-dialog"
        aria-label={label}
        showCloseButton={false}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
