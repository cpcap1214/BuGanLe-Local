'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import * as api from '../../lib/career/api';
import {
  profileUpdate,
  type Preferences,
  type Profile,
} from '../../lib/career/preferences';
import {
  emptyEntry,
  getEvidence,
  saveEvidence,
  parseCv,
  mergeCv,
  mergeCvEvidence,
  normalizeEvidence,
  getSkillMatch,
  type Evidence,
  type EvidenceEntry,
  type CvDraft,
  type SkillResult,
} from '../../lib/career/profile-tools';
import { PdfDropZone } from '../resume/pdf-drop-zone';
import { PreferencesFields } from './preferences-fields';
const kinds = {
  work: '工作',
  internship: '實習',
  project: '專案',
  research: '研究',
  education: '學歷',
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : '暫時無法完成，請重試。';
export function EvidenceEditor({
  entries,
  onChange,
  onEditingChange,
  disabled = false,
}: {
  entries: EvidenceEntry[];
  onChange: (v: EvidenceEntry[]) => void;
  onEditingChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState<EvidenceEntry | null>(null),
    [skills, setSkills] = useState(''),
    [error, setError] = useState('');
  const editorRef = useRef<HTMLElement>(null);
  const editingId = editing?.id;
  useEffect(() => {
    if (editingId)
      editorRef.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
  }, [editingId]);
  function edit(e: EvidenceEntry) {
    onEditingChange(true);
    setEditing({ ...e });
    setSkills(e.skills.join('、'));
    setError('');
  }
  function confirm() {
    if (!editing) return;
    try {
      const e = {
        ...editing,
        title: editing.title.trim(),
        skills: [
          ...new Set(
            skills
              .split(/[、,，\n]/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ],
      };
      const education = e.kind === 'education';
      if (education) {
        e.start_month = null;
        e.end_month = null;
        e.ongoing = false;
      } else {
        e.degree = null;
        e.major = null;
        e.graduation_month = null;
        e.student_status = null;
        if (e.ongoing) e.end_month = null;
      }
      normalizeEvidence({ entries: [e], confirmations: [] });
      const next = entries.some((v) => v.id === e.id)
        ? entries.map((v) => (v.id === e.id ? e : v))
        : [...entries, e];
      normalizeEvidence({ entries: next, confirmations: [] });
      onChange(next);
      setEditing(null);
      onEditingChange(false);
      setError('');
    } catch {
      setError(
        '請確認名稱、年月順序及欄位長度；最多 20 筆經歷、每筆最多 30 項技能。',
      );
    }
  }
  return (
    <fieldset className="career-tools-editor" disabled={disabled}>
      <div className="career-tools-toolbar">
        <h2>經歷與學歷</h2>
        <button
          type="button"
          className="career-button secondary"
          disabled={entries.length >= 20 || !!editing}
          onClick={() => edit(emptyEntry())}
        >
          新增經歷
        </button>
      </div>
      <p>最多 20 筆；修改或移除後，按下方儲存按鈕才會同步。</p>
      {entries.map((e) => (
        <article className="career-evidence-row" key={e.id}>
          <div>
            <small>{kinds[e.kind]}</small>
            <h3>{e.title}</h3>
            <p>
              {e.kind === 'education'
                ? [
                    e.major,
                    e.student_status === 'studying'
                      ? '在學'
                      : e.student_status === 'not_studying'
                        ? '非在學'
                        : null,
                    e.graduation_month
                      ? `畢業年月 ${e.graduation_month}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : [e.start_month, e.ongoing ? '至今' : e.end_month]
                    .filter(Boolean)
                    .join(' — ')}
            </p>
            <p>{e.description}</p>
            <small>{e.skills.join('、')}</small>
          </div>
          <div className="career-tools-toolbar">
            <button
              type="button"
              disabled={!!editing}
              className="career-text-link"
              onClick={() => edit(e)}
            >
              編輯
            </button>
            <button
              type="button"
              disabled={!!editing}
              className="career-text-link"
              onClick={() => onChange(entries.filter((v) => v.id !== e.id))}
            >
              移除
            </button>
          </div>
        </article>
      ))}
      {!entries.length && !editing && (
        <p>還沒有經歷，可新增工作、實習、專案、研究或學歷。</p>
      )}
      {editing && (
        <section ref={editorRef} className="career-evidence-edit">
          <label>
            類型
            <select
              value={editing.kind}
              onChange={(e) =>
                setEditing({
                  ...editing,
                  kind: e.target.value as EvidenceEntry['kind'],
                })
              }
            >
              {Object.entries(kinds).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            {editing.kind === 'education' ? '科系／學歷名稱' : '職務／專案名稱'}
            <input
              maxLength={150}
              value={editing.title}
              onChange={(e) =>
                setEditing({ ...editing, title: e.target.value })
              }
            />
          </label>
          <label>
            {editing.kind === 'education'
              ? '相關課程與研究（選填）'
              : '實際職責、本人貢獻與成果（選填）'}
            <textarea
              rows={5}
              maxLength={2000}
              value={editing.description}
              onChange={(e) =>
                setEditing({ ...editing, description: e.target.value })
              }
            />
          </label>
          <label>
            使用技能（以頓號或逗號分隔，選填）
            <input
              value={skills}
              maxLength={2500}
              onChange={(e) => setSkills(e.target.value)}
            />
          </label>
          {editing.kind === 'education' ? (
            <>
              <label>
                學位
                <select
                  value={editing.degree ?? ''}
                  onChange={(e) =>
                    setEditing({ ...editing, degree: e.target.value || null })
                  }
                >
                  {[
                    ['', '未填'],
                    ['high_school', '高中職'],
                    ['associate', '專科'],
                    ['bachelor', '學士'],
                    ['master', '碩士'],
                    ['doctorate', '博士'],
                  ].map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                科系（選填）
                <input
                  maxLength={120}
                  value={editing.major ?? ''}
                  onChange={(e) =>
                    setEditing({ ...editing, major: e.target.value || null })
                  }
                />
              </label>
              <label>
                就學狀態
                <select
                  value={editing.student_status ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      student_status:
                        (e.target.value as EvidenceEntry['student_status']) ||
                        null,
                    })
                  }
                >
                  <option value="">未填</option>
                  <option value="studying">在學</option>
                  <option value="not_studying">非在學</option>
                </select>
              </label>
              <label>
                畢業／預計畢業年月
                <input
                  type="month"
                  min="1900-01"
                  max="2099-12"
                  value={editing.graduation_month ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      graduation_month: e.target.value || null,
                    })
                  }
                />
              </label>
            </>
          ) : (
            <>
              <label>
                開始年月
                <input
                  type="month"
                  min="1900-01"
                  max="2099-12"
                  value={editing.start_month ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      start_month: e.target.value || null,
                    })
                  }
                />
              </label>
              <label className="career-tools-check">
                <input
                  type="checkbox"
                  checked={editing.ongoing}
                  onChange={(e) =>
                    setEditing({ ...editing, ongoing: e.target.checked })
                  }
                />
                持續中
              </label>
              {!editing.ongoing && (
                <label>
                  結束年月
                  <input
                    type="month"
                    min="1900-01"
                    max="2099-12"
                    value={editing.end_month ?? ''}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        end_month: e.target.value || null,
                      })
                    }
                  />
                </label>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="career-inline-error">
              {error}
            </p>
          )}
          <div className="career-tools-toolbar">
            <button
              type="button"
              className="career-button secondary"
              onClick={() => {
                setEditing(null);
                onEditingChange(false);
              }}
            >
              取消編輯
            </button>
            <button type="button" className="career-button" onClick={confirm}>
              確認這筆
            </button>
          </div>
        </section>
      )}
    </fieldset>
  );
}
export function ProfileTools({
  owner,
  mode,
  onBack,
  onSaved,
}: {
  owner: string;
  mode: 'cv' | 'evidence';
  onBack: () => void;
  onSaved: () => void;
}) {
  const [base, setBase] = useState<Evidence | null>(null),
    [entries, setEntries] = useState<EvidenceEntry[]>([]),
    [profile, setProfile] = useState<Profile | null>(null),
    [candidate, setCandidate] = useState<Preferences | null>(null),
    [cv, setCv] = useState<CvDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [consent, setConsent] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [reload, setReload] = useState(0);
  const alive = useRef(true),
    abort = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    let live = true;
    Promise.all([getEvidence(owner), api.profile(owner)])
      .then(([e, p]) => {
        if (live) {
          setBase(e);
          setEntries(e.document.entries);
          setProfile(p);
          setLoaded(true);
          setError('');
        }
      })
      .catch((e) => {
        if (live) setError(errorText(e));
      });
    return () => {
      live = false;
      alive.current = false;
      abort.current?.abort();
    };
  }, [owner, reload]);
  async function parse() {
    if (!file || !consent || !base) return;
    setBusy(true);
    setError('');
    setNotice('');
    const controller = new AbortController();
    abort.current = controller;
    try {
      const result = await parseCv(owner, file, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      setCv(result);
      setCandidate(mergeCv(profile, result));
      setEntries(mergeCvEvidence(base, result));
    } catch (e) {
      if (alive.current && !controller.signal.aborted) setError(errorText(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function save() {
    if (!base) return;
    setBusy(true);
    setError('');
    setNotice('');
    let evidenceSaved = false;
    try {
      if (candidate) profileUpdate(profile, candidate); // Validate before either write.
      const saved = await saveEvidence(owner, base, entries);
      evidenceSaved = true;
      if (!alive.current) return;
      setBase(saved);
      setEntries(saved.document.entries);
      if (candidate) {
        const p = await api.saveProfile(owner, profile, candidate);
        if (!alive.current) return;
        setProfile(p);
        setCv(null);
        setCandidate(null);
        setFile(null);
      }
      if (alive.current) {
        setNotice('已同步到手機與網頁');
        onSaved();
      }
    } catch (e) {
      if (alive.current)
        setError(
          (evidenceSaved && candidate ? '經歷已儲存；求職偏好尚未套用。' : '') +
            errorText(e),
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <section className="career-preferences-page career-tools-page">
      <button
        type="button"
        className="career-back"
        disabled={busy}
        onClick={onBack}
      >
        ← 返回求職偏好
      </button>
      <h1>{mode === 'cv' ? 'CV 匯入' : '經歷與學歷'}</h1>
      {!loaded ? (
        <div className="career-panel">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <button
                className="career-button secondary"
                onClick={() => setReload((v) => v + 1)}
              >
                重新載入
              </button>
            </>
          ) : (
            <p>正在載入…</p>
          )}
        </div>
      ) : (
        <>
          {mode === 'cv' && !cv && (
            <section className="career-panel career-cv-upload">
              <h2>上傳 CV 自動填寫</h2>
              <p>
                接受 10 MB 以下的
                PDF。解析結果可先檢查與修改，確認後才會更新資料。
              </p>
              <PdfDropZone disabled={busy} onFile={file => { setFile(file); setError(''); }} onError={setError}>
              <label>
                選擇 PDF
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={busy}
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
              </label>
                {file && <p aria-live="polite">已選擇：{file.name}</p>}
              </PdfDropZone>
              <label className="career-tools-check">
                <input
                  type="checkbox"
                  checked={consent}
                  disabled={busy}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                我同意將這份履歷傳送至 AI 服務解析。
              </label>
              <a
                href="https://www.privacypolicies.com/live/25abe43b-4854-4130-974f-d85eaf41ee86"
                target="_blank"
                rel="noreferrer"
              >
                隱私權政策
              </a>
              <p>
                網頁不會另外保存 PDF 或解析文字；確認的職涯資料會同步到帳號。
              </p>
              <button
                type="button"
                className="career-button"
                disabled={!file || !consent || busy}
                onClick={parse}
              >
                {busy ? '正在解析…' : '解析 CV'}
              </button>
              {busy && (
                <button
                  type="button"
                  className="career-button secondary"
                  onClick={() => abort.current?.abort()}
                >
                  取消解析
                </button>
              )}
            </section>
          )}
          {cv && candidate && (
            <>
              <section className="career-panel">
                <h2>審核 CV 資料</h2>
                <p>
                  AI
                  擷取的內容仍需確認，未提供的偏好不會自行推測。既有經歷會保留。
                </p>
                {cv.warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
                <details>
                  <summary>查看 AI 擷取欄位</summary>
                  {Object.entries(cv.field_status).map(([k, v]) => (
                    <p key={k}>
                      {(
                        {
                          current_title: '目前職稱',
                          experience_range: '年資',
                          current_city: '城市',
                          core_skills: '核心技能',
                          target_roles: '理想職務',
                          preferred_industries: '偏好產業',
                        } as Record<string, string>
                      )[k] ?? k}
                      ：
                      {(
                        {
                          extracted: 'AI 擷取',
                          suggested: 'AI 建議',
                          missing: '請補填',
                        } as Record<string, string>
                      )[v] ?? v}
                    </p>
                  ))}
                </details>
                <details>
                  <summary>查看 CV 文字</summary>
                  <p className="career-cv-text">{cv.cv_text}</p>
                </details>
              </section>
              <fieldset disabled={busy} className="career-pref-editor">
                <PreferencesFields
                  draft={candidate}
                  onChange={setCandidate}
                  onError={setError}
                />
              </fieldset>
            </>
          )}
          {(mode === 'evidence' || cv) && (
            <>
              <EvidenceEditor
                entries={entries}
                onChange={setEntries}
                onEditingChange={setEditing}
                disabled={busy}
              />
              <div className="career-preferences-actions">
                <button
                  type="button"
                  className="career-button secondary"
                  disabled={busy || editing}
                  onClick={() => {
                    setEntries(base!.document.entries);
                    setCv(null);
                    setCandidate(null);
                    setNotice('已捨棄尚未儲存的修改');
                  }}
                >
                  捨棄修改
                </button>
                <button
                  type="button"
                  className="career-button"
                  disabled={busy || editing}
                  onClick={save}
                >
                  {busy ? '儲存中…' : candidate ? '確認並套用' : '儲存經歷'}
                </button>
              </div>
            </>
          )}
          {error && (
            <div role="alert" className="career-inline-error">
              {error}
              {(error.includes('重新載入') || error.includes('重新開啟')) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setLoaded(false);
                    setCv(null);
                    setCandidate(null);
                    setReload((v) => v + 1);
                  }}
                >
                  重新載入（捨棄草稿）
                </button>
              )}
            </div>
          )}
          {notice && <output>{notice}</output>}
        </>
      )}
    </section>
  );
}
export function SkillAnalysis({
  owner,
  jobId,
  profileVersion,
  onLogin,
  onPreferences,
  onUpgrade,
}: {
  owner: string | null;
  jobId: string;
  profileVersion?: string;
  onLogin: () => void;
  onPreferences: () => void;
  onUpgrade: () => void;
}) {
  const [result, setResult] = useState<SkillResult | null>(null),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    const c = new AbortController();
    queueMicrotask(() => {
      if (live) {
        setResult(null);
        setError('');
      }
    });
    if (owner)
      getSkillMatch(owner, jobId, c.signal)
        .then((r) => {
          if (live) setResult(r);
        })
        .catch((e) => {
          if (live) setError(errorText(e));
        });
    return () => {
      live = false;
      c.abort();
    };
  }, [owner, jobId, profileVersion, revision]);
  const summary = result?.locked ? result.preview : result?.match;
  const total = summary?.total;
  const matched = summary?.matched;
  const hasCounts = typeof total === 'number' && total > 0 && typeof matched === 'number';
  const ratio = hasCounts ? Math.max(0, Math.min(1, matched / total)) : 0;
  return (
    <section className="career-skill-sidebar" aria-label="技能符合分析">
      <h2>技能符合分析</h2>
      {!owner ? <button className="career-button secondary" onClick={onLogin}>登入查看技能分析</button>
        : error ? <div role="alert"><p>{error}</p><button className="career-text-link" onClick={() => setRevision(v => v + 1)}>重試</button></div>
        : !result ? <output>正在分析…</output>
        : <>
          {hasCounts ? <>
            {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- Composite chart groups its SVG and numeric caption as one graphic. */}
            <div className="career-skill-ring" role="img" aria-label={`符合 ${total} 項技能中的 ${matched} 項`}>
              <svg viewBox="0 0 112 112" aria-hidden="true"><circle className="track" cx="56" cy="56" r="48" /><circle className="fill" cx="56" cy="56" r="48" strokeDasharray={301.593} strokeDashoffset={301.593 * (1 - ratio)} /></svg>
              <div><strong>{matched}<small> / {total}</small></strong><span>項技能符合</span></div>
            </div>
            <h3>已符合 {matched} 項技能</h3>
            <p className="career-skill-caption">{total === matched ? '職缺列出的技能皆已具備' : `還有 ${total - matched} 項技能可以補強`}</p>
          </> : <p className="career-skill-caption">{result.preview?.has_skill_data ? '技能摘要暫時無法載入，請重新確認。' : '這份職缺尚無可比對的技能資料。'}</p>}
          {result.locked ? <>
            <div className="career-skill-vertical-list">
              {result.preview?.matched_skill && <span><Check size={15} aria-hidden="true" />{result.preview.matched_skill}</span>}
              {hasCounts && Array.from({ length: Math.min(5, Math.max(0, total - (result.preview?.matched_skill ? 1 : 0))) }, (_, i) => <span className="career-skill-obscured" key={i} aria-hidden="true"><i /><b /></span>)}
            </div>
            <div className="career-skill-sidebar-upgrade"><p>解鎖完整技能清單與待補強項目</p><button className="career-button" onClick={onUpgrade}>查看 Pro <ArrowRight size={16} aria-hidden="true" /></button></div>
          </> : result.match && <>
            <div className="career-skill-vertical-list">
              {result.match.matched_skills.map(s => <span key={s}><Check size={15} aria-hidden="true" />{s}</span>)}
              {result.match.missing_skills.length > 0 && <h4>待補強</h4>}
              {result.match.missing_skills.map(s => <span className="missing" key={s}><span aria-hidden="true">−</span>{s}</span>)}
            </div>
            <button className="career-text-link" onClick={onPreferences}>更新我的技能</button>
          </>}
        </>}
    </section>
  );
}
