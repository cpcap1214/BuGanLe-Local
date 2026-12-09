'use client';
/* Static export uses document navigation; the production RSC router is unavailable. */
/* oxlint-disable nextjs/no-html-link-for-pages */

/*
 * The homepage (/): the web app first, styled after the
 * layout and motion of Plaid's homepage (blue gradient hero, floating pill
 * navigation, logo marquee, soft cards). Only the style language is borrowed.
 *
 * The hero picture is the product at work, built in HTML: the fictional demo
 * resume (lib/resume/demo.ts) with the lines AI wants to change boxed, its real
 * pre-written suggestion, and an "accept" button that swaps the line in.
 * Company logos are the ones the production internship directory already
 * uses; the job-list screenshot is a local capture of /app.
 *
 * Below the hero, a numbered tour (01–06) follows the product in the order it
 * is used: find jobs, recommendations, fit check, AI resume, batch resumes and
 * the upcoming apply agent, then plans (from lib/career/plans.ts, shared with
 * the web app's plans page). Product pictures are real screenshots or HTML
 * recreations of the web app's panels with fictional demo content.
 *
 * Motion: a reveal observer for `[data-r]`, count-ups, a score ring, a logo
 * marquee and the resume loop. All content shows without script and under
 * prefers-reduced-motion. The only request is the read-only site totals
 * (see useTotals); nothing is written.
 */

import Image from 'next/image';
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleDashed,
  FileText,
  FolderDown,
  Loader2,
  Minus,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { internships } from '@/lib/internships/data';
import { companyNames } from '@/lib/internships/companies';
import { newGrads } from '@/lib/new-grad/data';
import { companies as browseCompanies } from '@/lib/career/api';
import { PLANS } from '@/lib/career/plans';
import { RewriteCard } from '@/components/ai-resume/rewrite-card';

const reduced = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Motion helpers ---------- */

export function useReveal() {
  useEffect(() => {
    const root = document.querySelector('.bx');
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>('[data-r]'));
    if (reduced() || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.setAttribute('data-in', ''));
      return;
    }
    root.classList.add('bx-js');
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.setAttribute('data-in', '');
            io.unobserve(e.target);
          }
        }),
      { rootMargin: '0px 0px -6% 0px' },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

export const d = (n: number) => ({ '--d': n }) as CSSProperties;

function CountUp({ to, duration = 1400 }: { to: number; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [value, setValue] = useState(to);
  useEffect(() => {
    const el = ref.current;
    if (!el || reduced() || !('IntersectionObserver' in window)) return;
    let raf = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / duration);
        setValue(to * (1 - Math.pow(1 - p, 3)));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      setValue(0);
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, duration]);
  return <span ref={ref}>{Math.round(value).toLocaleString('en-US')}</span>;
}

function useCycle(length: number, every: number) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduced()) return;
    const t = setInterval(() => setI((x) => (x + 1) % length), every);
    return () => clearInterval(t);
  }, [length, every]);
  return i;
}

function Marquee({ children, speed = 36 }: { children: React.ReactNode; speed?: number }) {
  return (
    <div className="bx-marquee pl-marquee" style={{ '--speed': `${speed}s` } as CSSProperties}>
      <div className="bx-marquee-track">
        <div className="bx-marquee-set">{children}</div>
        <div className="bx-marquee-set" aria-hidden="true">
          {children}
        </div>
      </div>
    </div>
  );
}

export function ScoreRing({ score = 78 }: { score?: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="bx-ring" data-r style={{ '--c': c, '--off': c * (1 - score / 100) } as CSSProperties}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r={r} className="bx-ring-track" />
        <circle cx="60" cy="60" r={r} className="bx-ring-fill" />
      </svg>
      <div>
        <strong>
          <CountUp to={score} />
        </strong>
        <span>改寫前評分</span>
      </div>
    </div>
  );
}

/* ---------- Content ---------- */

const logos = [
  ['google.png', 'Google'],
  ['nvidia.png', 'NVIDIA'],
  ['micron.png', 'Micron'],
  ['goldman-sachs.png', 'Goldman Sachs'],
  ['citi.png', 'Citi'],
  ['deloitte.png', 'Deloitte'],
  ['ey.png', 'EY'],
  ['pg.png', 'P&G'],
  ['hsbc.png', 'HSBC'],
  ['nxp.png', 'NXP'],
  ['blackrock.svg', 'BlackRock'],
  ['cathay.svg', 'Cathay'],
] as const;

function Logos() {
  return (
    <ul className="st-logos" aria-label="職缺來自這些公司">
      {logos.map(([file, name]) => (
        <li key={file}>
          <Image src={`/internship-logos/${file}`} width={120} height={40} alt={name} unoptimized />
        </li>
      ))}
    </ul>
  );
}

const batchStatus = ['已完成', '已完成', '產生中', '排隊中', '排隊中'] as const;
const batchRows = internships
  .filter((e, i, list) => list.findIndex((x) => x.company === e.company) === i)
  .slice(0, 5)
  .map((entry, i) => ({ entry, status: batchStatus[i] }));

/* HTML recreation of the signed-in batch dialog: same copy, statuses, 20-job limit. */
export function BatchPanel() {
  const done = batchStatus.filter((s) => s === '已完成').length;
  return (
    <div className="st-batch" aria-hidden="true">
      <div className="st-batch-head">
        <strong>批次客製履歷</strong>
        <span>正在背景產生，可以先關閉視窗</span>
      </div>
      <div className="st-batch-source">
        <span>原始履歷</span>
        <strong>Alex Chen · 工程簡約</strong>
      </div>
      <div className="st-batch-bar">
        <span style={{ width: `${(done / batchRows.length) * 100}%` }} />
      </div>
      <p className="st-batch-count">
        {done} / {batchRows.length} 份已完成 · 一次最多 20 個職缺
      </p>
      <ul>
        {batchRows.map(({ entry, status }) => {
          const Icon = status === '已完成' ? Check : status === '產生中' ? Loader2 : CircleDashed;
          return (
            <li key={entry.id}>
              <span className="st-batch-job">
                <strong>{entry.title}</strong>
                <span>{companyNames(entry.company)[0]}</span>
              </span>
              <span className="st-chip" data-status={status}>
                <Icon size={12} className={status === '產生中' ? 'st-spin' : undefined} />
                {status}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="st-batch-foot">
        <span>選前 20 個未產生</span>
        <span className="st-batch-zip">
          <FolderDown size={14} /> 下載 客製履歷.zip
        </span>
      </div>
    </div>
  );
}

/*
 * The hero picture: the demo resume being edited. Steps loop:
 * 0 the line is boxed · 1 the suggestion is read · 2 "採用建議" is pressed ·
 * 3 the rewritten line is in place. Reduced motion holds step 0, which
 * already shows the box, the suggestion and the button.
 */
export function ResumeEdit() {
  const step = useCycle(4, 1700);
  const applied = step === 3;
  return (
    <div className="pl-edit" data-step={step}>
      <p className="st-sr">
        示意：AI 在履歷中框出需要修改的句子，提出改寫建議，按下「採用建議」後句子被替換。
      </p>
      <div className="pl-paper" aria-hidden="true">
        <p className="pl-paper-name">Alex Chen</p>
        <p className="pl-paper-contact">Taipei, Taiwan | alex.chen@example.com | example.com</p>
        <p className="pl-paper-h">Projects</p>
        <p className="pl-paper-row">
          <b>Campus Opportunities</b>
          <span>Feb 2026 – Present</span>
        </p>
        <p className="pl-paper-sub">Personal project</p>
        <ul>
          <li className="pl-mark" data-state={applied ? 'done' : 'todo'}>
            <span className="pl-mark-label">{applied ? '已採用' : '需要修改'}</span>
            <span className="pl-line pl-line-old">
              Built a job board with Python and PostgreSQL. Created REST endpoints for searching and saving jobs.
            </span>
            <span className="pl-line pl-line-new">
              Developed Python REST APIs backed by PostgreSQL to support job search and saved-job workflows.
            </span>
          </li>
          <li className="pl-mark pl-mark-next">
            <span className="pl-mark-label">待確認</span>
            Wrote automated tests for the API and documented the database schema.
          </li>
        </ul>
        <p className="pl-paper-h">Experience</p>
        <p className="pl-paper-row">
          <b>Sample Studio</b>
          <span>Taipei, Taiwan</span>
        </p>
        <p className="pl-paper-row pl-paper-sub">
          <span>Software Development Intern</span>
          <span>Jul 2025 – Sep 2025</span>
        </p>
        <ul>
          <li>Worked with designers to implement a React dashboard for an internal tool.</li>
          <li>Used Git pull requests to review changes with the engineering team.</li>
        </ul>
        <p className="pl-paper-h">Education</p>
        <p className="pl-paper-row">
          <b>Example University</b>
          <span>Sep 2023 – Expected Jun 2027</span>
        </p>
        <p className="pl-paper-sub">B.S. in Computer Science — in progress</p>
        <p className="pl-paper-h">Skills</p>
        <p className="pl-paper-sub">Python, TypeScript, SQL, PostgreSQL, React, Git</p>
      </div>
      <div className="pl-suggest" aria-hidden="true">
        <p className="pl-suggest-tag">
          <Sparkles size={14} /> AI 改寫建議 · 1 / 2
        </p>
        <p className="pl-suggest-text">
          Developed Python REST APIs backed by PostgreSQL to support job search and saved-job workflows.
        </p>
        <p className="pl-suggest-why">把與職缺直接相關的 Python、PostgreSQL 與 API 實作放在句首，保留原有事實。</p>
        <div className="pl-suggest-actions">
          <span className="pl-apply">
            {applied ? (
              <>
                <Check size={14} /> 已採用
              </>
            ) : (
              '採用建議'
            )}
          </span>
          <span className="pl-keep">保留原文</span>
        </div>
      </div>
    </div>
  );
}

const APP_STORE = 'https://apps.apple.com/tw/app/id6808796981';
const internCount = internships.length;
const newGradCount = newGrads.length;

/*
 * Site-wide totals, read live from the same public `browse_companies` query the
 * web app's company directory uses. Until it answers (or if it fails) the page
 * shows the snapshot taken on 2026-11-15.
 */
const totalsSnapshot = { companies: 97, jobs: 5076 };
function useTotals() {
  const [totals, setTotals] = useState(totalsSnapshot);
  useEffect(() => {
    let alive = true;
    browseCompanies()
      .then((list) => {
        if (!alive || list.length === 0) return;
        setTotals({
          companies: list.length,
          jobs: list.reduce((sum, c) => sum + c.jobCount, 0),
        });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return totals;
}


const navLinks = [
  ['功能', '#tour'],
  ['AI 履歷', '/ai-resume/'],
  ['方案', '#plans'],
  ['2027 實習', '/internships/2027/'],
  ['2027 New Grad', '/new-grad/2027/'],
  ['常見問題', '#faq'],
] as const;

/* The feature tour, in the order someone actually uses the product. */
const tour = [
  ['01', '找職缺', '#jobs'],
  ['02', '收到推薦', '#match'],
  ['03', '檢查適配度', '#fit'],
  ['04', 'AI 改履歷', '#resume'],
  ['05', '批量客製', '#batch'],
  ['06', 'AI 代投', '#agent'],
] as const;

const questions = [
  [
    '不幹了是什麼？',
    '不幹了是一款探索外商、科技業工作機會的 App 與網頁版。你可以瀏覽企業官方職缺、回答三個問題取得個人化推薦、收藏感興趣的機會，再用 AI 檢查適配度、把履歷對準每個職缺。',
  ],
  [
    'App 和網頁版有什麼不同？',
    '兩邊使用同一個帳號，收藏、偏好與方案都會同步。職缺瀏覽與推薦兩邊都有；AI 履歷、適配度檢查與批量客製履歷在網頁版使用。',
  ],
  [
    '適配度檢查會看什麼？',
    'AI 會把職缺列出的條件逐項對照你的履歷，標出符合、部分符合與履歷未提及的項目，並列出先補哪些。分數是參考，不是錄取機率。',
  ],
  [
    'AI 履歷怎麼用？',
    '匯入 PDF 或從頭填寫，選好目標職缺後，AI 會先評分，再逐條提出改寫建議與原因。每一條都由你決定採用或保留原文；也可以只改其中一行，最後選模板匯出 PDF。',
  ],
  [
    '批量客製履歷一次可以做幾份？',
    '一次最多選 20 個收藏職缺，AI 會在背景各產生一份專屬履歷，完成後打包成 ZIP 下載。每個職缺使用 1 次整份改寫額度。',
  ],
  [
    '免費可以用到什麼？',
    '職缺瀏覽、搜尋、收藏與最多 5 筆推薦都免費。新帳號另有 AI 履歷試用：整份改寫或適配度檢查 1 次、單行改寫 5 次，試用額度不會每月重置。',
  ],
  [
    '我的履歷會被拿去做什麼？',
    '只有在你勾選同意後，履歷與目標職缺才會傳送給 AI 處理。履歷存放在你的帳號底下，可以隨時改名、複製或刪除。',
  ],
  [
    '可以直接投履歷嗎？',
    '目前會連到企業原始職缺頁，讓你依照企業的流程申請。AI 代投正在準備中，可以先加入候補名單；招募狀態請以企業官網為準。',
  ],
] as const;

function Phone({ name, alt }: { name: string; alt: string }) {
  return (
    <Image
      className="st-img"
      src={`/showcase/${name}.webp`}
      alt={alt}
      width={804}
      height={1748}
      unoptimized
    />
  );
}

function StoreBadges() {
  return (
    <div className="pl-badges">
      <a href={APP_STORE} target="_blank" rel="noopener noreferrer" aria-label="App Store 下載（開啟新分頁）">
        <Image src="/badges/app-store.svg" alt="在 App Store 下載" width={131} height={48} unoptimized />
      </a>
      <a href="/android-testing" aria-label="Android 下載教學，透過 Google Play 安裝">
        <Image src="/badges/google-play.png" alt="立即下載 Google Play" width={186} height={72} unoptimized />
      </a>
    </div>
  );
}

/* The production walkthrough video, played only while visible and allowed. */
function AppDemo() {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const player = video.current;
    if (!player || reduced() || !('IntersectionObserver' in window)) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void player.play().catch(() => {});
        else player.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(player);
    return () => {
      io.disconnect();
      player.pause();
    };
  }, []);
  return (
    <video
      ref={video}
      className="st-img"
      width={720}
      height={1566}
      poster="/showcase/companies.webp"
      src="/showcase/company-walkthrough.mp4"
      muted
      loop
      playsInline
      preload="none"
      aria-label="App 操作影片：從公司目錄進入 Amazon 職缺，再展開工作內容。無聲音。"
    />
  );
}

/* A chapter's number, name and heading. The number ties it to the tour above. */
function Chapter({ n, name, title, id, dark }: { n: string; name: string; title: React.ReactNode; id: string; dark?: boolean }) {
  return (
    <header className="pl-chapter" data-dark={dark ? '' : undefined} data-r>
      <p className="pl-chapter-tag">
        <span>{n}</span>
        {name}
      </p>
      <h2 id={id}>{title}</h2>
    </header>
  );
}

function Tags({ items }: { items: readonly string[] }) {
  return (
    <ul className="pl-tags">
      {items.map((t) => (
        <li key={t}>
          <Check size={13} aria-hidden="true" />
          {t}
        </li>
      ))}
    </ul>
  );
}

/* HTML recreation of the web app's three-question onboarding, first step. */
function OnboardingCard() {
  const roles = ['軟體工程師', '資料分析師', '產品經理', '後端工程師', 'UI/UX 設計師', '資料科學家'];
  const picked = new Set(['軟體工程師', '後端工程師', '資料科學家']);
  return (
    <div className="st-batch pl-ob">
      <p className="st-sr">示意：第一題「想找什麼工作？」，從常見職務中選擇，最多 5 項。接著回答地點與正職或實習。</p>
      <div aria-hidden="true">
        <div className="pl-ob-steps">
          <span data-on="" />
          <span />
          <span />
        </div>
        <p className="pl-ob-q">想找什麼工作？</p>
        <p className="pl-ob-limit">最多 5 項</p>
        <div className="pl-ob-chips">
          {roles.map((r) => (
            <span key={r} data-on={picked.has(r) ? '' : undefined}>
              {picked.has(r) && <Check size={12} />}
              {r}
            </span>
          ))}
        </div>
        <div className="pl-ob-foot">
          <span>已選 3 項</span>
          <span className="st-batch-zip">下一步</span>
        </div>
      </div>
    </div>
  );
}

/* HTML recreation of the job-fit report: score, breakdown, and what to fix first. */
const fitRows = [
  { status: 'not_shown', title: '雲端部署經驗', job: 'Experience deploying services on AWS or GCP.', preferred: true },
  { status: 'partial', title: '自動化測試', job: 'Write unit and integration tests.', preferred: false },
  { status: 'matched', title: 'Python 後端開發', job: 'Build backend services in Python.', preferred: false },
  { status: 'matched', title: 'SQL 與資料庫', job: 'Work with relational databases such as PostgreSQL.', preferred: false },
] as const;
const fitLabels = { matched: '符合', partial: '部分符合', not_shown: '履歷未提及' } as const;
const fitIcons = { matched: Check, partial: Plus, not_shown: Minus } as const;
/* The report lists 6 criteria; the card shows the two gaps and two of the three matches. */
const fitGroups = [
  { heading: '先補這些', total: 2, rows: fitRows.filter((r) => r.status !== 'matched') },
  { heading: '已經對上的', total: 3, rows: fitRows.filter((r) => r.status === 'matched') },
];

function FitCard() {
  return (
    <div className="st-batch pl-fit">
      <p className="st-sr">
        示意：職缺適配度 74 分。6 項條件中 3 項符合、2 項部分符合、1 項履歷未提及，並列出先補的項目，例如雲端部署經驗與自動化測試。
      </p>
      <div className="pl-fit-grid" aria-hidden="true">
        <div className="pl-fit-score">
          <small>職缺適配度</small>
          <p>
            <strong>
              <CountUp to={74} />
            </strong>
            <span>/ 100</span>
          </p>
          <div className="pl-fit-bar">
            <span data-s="matched" style={{ flexGrow: 3 }} />
            <span data-s="partial" style={{ flexGrow: 2 }} />
            <span data-s="not_shown" style={{ flexGrow: 1 }} />
          </div>
          <ul className="pl-fit-legend">
            <li>
              <i data-s="matched" />
              符合 <b>3</b>
            </li>
            <li>
              <i data-s="partial" />
              部分符合 <b>2</b>
            </li>
            <li>
              <i data-s="not_shown" />
              履歷未提及 <b>1</b>
            </li>
          </ul>
        </div>
        <div className="pl-fit-list">
          {fitGroups.map(({ heading, total, rows }) => (
            <div key={heading}>
              <p className="pl-fit-h">
                {heading} <span>{total}</span>
              </p>
              <ul>
                {rows.map((row, i) => {
                  const Icon = fitIcons[row.status];
                  return (
                    <li key={row.title} style={d(i)}>
                      <span className="pl-fit-icon" data-s={row.status}>
                        <Icon size={12} />
                      </span>
                      <span className="pl-fit-row">
                        <strong>{row.title}</strong>
                        <em>{row.job}</em>
                      </span>
                      <span className="pl-fit-tags">
                        <span data-s={row.status}>{fitLabels[row.status]}</span>
                        {row.preferred && <span>加分條件</span>}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* The five real resume templates, fanned out. */
const templates = [
  ['engineeringresumes', '工程簡約'],
  ['classic', '經典藍調'],
  ['engineeringclassic', '俐落無襯線'],
  ['moderncv', '現代重點'],
  ['sb2nov', '傳統學術'],
] as const;

function TemplateFan() {
  return (
    <ul className="pl-templates" aria-label="五種履歷模板">
      {templates.map(([file, name], i) => (
        <li key={file} style={d(i)}>
          <Image src={`/resume-templates/${file}.png`} width={124} height={176} alt={`${name}模板`} unoptimized />
          <span>{name}</span>
        </li>
      ))}
    </ul>
  );
}

/* PDF in, PDF out: the import drop zone above the saved-resume list. */
function LibraryCard() {
  const files = [
    ['Alex Chen 履歷', '工程簡約 · 剛剛'],
    ['Alex Chen · Google SWE Intern', '經典藍調 · 2 天前'],
    ['Alex Chen · NVIDIA Data Intern', '現代重點 · 5 天前'],
  ];
  return (
    <div className="st-batch pl-lib">
      <p className="st-sr">示意：上傳文字型 PDF 履歷匯入內容；履歷庫列出每個職缺的版本，可以下載 PDF。</p>
      <div aria-hidden="true">
        <div className="pl-lib-drop">
          <Upload size={18} />
          <strong>拖曳 PDF 履歷到這裡</strong>
          <span>文字型 PDF · 最多 10 MB、20 頁</span>
        </div>
        <ul>
          {files.map(([name, meta]) => (
            <li key={name}>
              <FileText size={16} />
              <span className="st-batch-job">
                <strong>{name}</strong>
                <span>{meta}</span>
              </span>
              <span className="pl-lib-pdf">PDF</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Plans() {
  return (
    <div className="pl-plan-grid">
      {PLANS.map((plan, i) => (
        <article key={plan.id} className="pl-plan" data-plan={plan.id} data-r style={d(i)}>
          {plan.id === 'ultra' && <span className="pl-plan-flag">AI 履歷額度最多</span>}
          <h3>{plan.name}</h3>
          <p className="pl-plan-fit">{plan.fit}</p>
          <p className="pl-plan-price">
            <span>NT$</span>
            <strong>{plan.prices ? plan.prices.month.toLocaleString('en-US') : 0}</strong>
            {plan.prices && <em>／月</em>}
          </p>
          <ul>
            {plan.perks.map((perk) => (
              <li key={perk}>
                <Check size={14} aria-hidden="true" />
                {perk}
              </li>
            ))}
          </ul>
          <a
            className={`pl-pill ${plan.id === 'free' ? 'pl-pill-line' : plan.id === 'ultra' ? 'pl-pill-mint' : 'pl-pill-dark'}`}
            href={plan.id === 'free' ? '/app/' : '/app#view=upgrade'}
          >
            {plan.id === 'free' ? '免費開始' : `看 ${plan.name} 方案`}
          </a>
        </article>
      ))}
    </div>
  );
}

export default function HomePage() {
  useReveal();
  const totals = useTotals();
  return (
    <div className="st bx" data-v="plaid">
      <a className="pl-skip" href="#main">
        跳至主要內容
      </a>
      <section className="pl-hero" aria-labelledby="pl-title" id="top">
        <header className="pl-nav">
          <a href="#top" className="st-brand" aria-label="不幹了首頁">
            <Image src="/brand/app-icon.png" width={24} height={24} alt="" unoptimized />
            不幹了
          </a>
          <nav aria-label="主要導覽">
            {navLinks.map(([label, href]) => (
              <a key={label} href={href}>
                {label}
              </a>
            ))}
          </nav>
          <div className="pl-nav-actions">
            <a className="pl-pill pl-pill-dark" href="/app/">
              開啟網頁版
            </a>
          </div>
        </header>
        <div className="pl-shell pl-hero-grid">
          <div className="pl-hero-copy">
            <h1 id="pl-title" data-r>
              <span className="pl-phrase">別再一間一間</span>
              <span className="pl-phrase">找工作了。</span>
            </h1>
            <div className="pl-actions" data-r style={d(2)}>
              <a className="pl-pill pl-pill-mint" href="/app/">
                直接瀏覽職缺 <ArrowRight size={15} />
              </a>
              <a className="pl-pill pl-pill-glass" href="/ai-resume/">
                AI 客製履歷
              </a>
              <a className="pl-pill pl-pill-glass" href="#tour">
                看所有功能
              </a>
            </div>
            <div data-r style={d(3)}>
              <StoreBadges />
            </div>
          </div>
          <div className="pl-hero-visual" data-r style={d(2)}>
            <ResumeEdit />
          </div>
        </div>
        <Marquee>
          <Logos />
        </Marquee>
      </section>
      <main id="main" tabIndex={-1}>
        <section className="pl-shell pl-stats" aria-labelledby="pl-stats-title">
          <h2 id="pl-stats-title" className="st-sr">
            收錄規模
          </h2>
          <dl>
            {[
              [totals.companies, '間公司', '/app/'],
              [totals.jobs, '筆職缺', '/app/'],
            ].map(([n, label, href], i) => (
              <div key={String(label)} data-r style={d(i)}>
                <dt>{label}</dt>
                <dd>
                  <a href={String(href)}>
                    <CountUp to={Number(n)} />
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Tour: one row of numbered stops that jump to each chapter. */}
        <section className="pl-shell pl-tour" id="tour" aria-labelledby="pl-tour-title">
          <h2 id="pl-tour-title" data-r>
            <span className="pl-phrase">從找到投，</span>
            <span className="pl-phrase">一個地方做完。</span>
          </h2>
          <ol className="pl-tour-list">
            {tour.map(([n, name, href], i) => (
              <li key={n} data-r style={d(i)}>
                <a href={href}>
                  <span>{n}</span>
                  <strong>{name}</strong>
                  <ArrowRight size={16} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ol>
        </section>

        {/* 01 Jobs */}
        <section className="pl-shell pl-chapter-section" aria-labelledby="pl-jobs-title">
          <span className="pl-anchor" id="jobs" />
          <Chapter n="01" name="找職缺" id="pl-jobs-title" title={<><span className="pl-phrase">外商、科技業官方職缺，</span><span className="pl-phrase">集中在一起。</span></>} />
          <div className="pl-feature-grid">
            <article className="pl-feature pl-feature-tall" data-r>
              <div className="pl-feature-copy">
                <h3>依公司瀏覽</h3>
              </div>
              <div className="pl-feature-phone">
                <AppDemo />
              </div>
            </article>
            <article className="pl-feature" data-r style={d(1)}>
              <div className="pl-feature-copy">
                <h3>最近收錄的職缺</h3>
              </div>
              <div className="pl-feature-phone">
                <Phone name="recent" alt="近期職缺依日期展開的實際畫面" />
              </div>
            </article>
            <article className="pl-feature" data-r style={d(2)}>
              <div className="pl-feature-copy">
                <h3>一間公司的所有職缺</h3>
              </div>
              <div className="pl-feature-phone">
                <Phone name="company-jobs" alt="單一公司職缺列表的實際畫面" />
              </div>
            </article>
            <article className="pl-feature pl-feature-wide pl-feature-web" data-r>
              <div className="pl-feature-copy">
                <h3>網頁版搜尋、篩選、收藏</h3>
                <a className="pl-link pl-link-blue" href="/app/">
                  開啟網頁版 <ArrowRight size={14} />
                </a>
              </div>
              <div className="pl-feature-window">
                <Image
                  className="st-img"
                  src="/showcase/web-jobs.webp"
                  width={1920}
                  height={1200}
                  alt="網頁版職缺列表：搜尋、篩選與職缺詳情"
                  unoptimized
                />
              </div>
            </article>
          </div>
          <div data-r>
            <Tags items={['企業官方來源', '搜尋與篩選', '公司目錄', '收藏與隱藏', '追蹤公司新職缺（Pro）', '連到原始職缺頁']} />
          </div>
        </section>

        {/* 02 Recommendations */}
        <section className="pl-route-section pl-chapter-dark" aria-labelledby="pl-match-title">
          <span className="pl-anchor" id="match" />
          <div className="pl-shell">
            <Chapter n="02" name="收到推薦" id="pl-match-title" title={<><span className="pl-phrase">回答三題，</span><span className="pl-phrase">推薦就對準你。</span></>} dark />
            <div className="pl-match">
              <div className="pl-match-ob" data-r>
                <OnboardingCard />
                <Tags items={['想找什麼工作', '想在哪裡工作', '正職或實習']} />
                <a className="pl-pill pl-pill-mint" href="/app#view=onboarding">
                  開始設定 <ArrowRight size={15} />
                </a>
              </div>
              <figure className="pl-match-phone" data-r style={d(1)}>
                <Phone name="recommendations" alt="推薦畫面中的職務、推薦分數、原因與收藏按鈕" />
                <figcaption>知道為什麼推薦給你</figcaption>
              </figure>
              <figure className="pl-match-phone" data-r style={d(2)}>
                <Image
                  className="st-img"
                  src="/screenshots/skills.png"
                  width={1206}
                  height={2622}
                  alt="Pro 技能分析實際畫面：技能符合 17%，已符合 Python、Git，並列出尚未具備的技能"
                  unoptimized
                />
                <figcaption>
                  對照職缺要求的技能 <span className="pl-pro">Pro</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* 03 Fit check */}
        <section className="pl-shell pl-chapter-section pl-fit-section" aria-labelledby="pl-fit-title">
          <span className="pl-anchor" id="fit" />
          <div className="pl-split">
            <div>
              <Chapter n="03" name="檢查適配度" id="pl-fit-title" title={<><span className="pl-phrase">投之前，</span><span className="pl-phrase">先知道差在哪。</span></>} />
              <div data-r style={d(1)}>
                <Tags items={['逐項對照職缺條件', '標出加分條件', '列出先補的項目', '一鍵改寫成這個職缺的版本']} />
                <a className="pl-pill pl-pill-dark" href="/app/">
                  挑一個職缺試試 <ArrowRight size={15} />
                </a>
              </div>
            </div>
            <div className="pl-fit-stage" data-r style={d(1)}>
              <FitCard />
            </div>
          </div>
        </section>

        {/* 04 AI resume */}
        <section className="pl-shell pl-chapter-section" aria-labelledby="pl-resume-title">
          <span className="pl-anchor" id="resume" />
          <Chapter n="04" name="AI 改履歷" id="pl-resume-title" title={<><span className="pl-phrase">每一份申請，</span><span className="pl-phrase">都有對準職缺的履歷。</span></>} />
          <div className="pl-grid">
            <article className="pl-card" data-r>
              <header>
                <h3>
                  <strong>整份改寫</strong>
                </h3>
                <a href="/resume/" aria-label="開始整份改寫">
                  <ArrowRight size={16} />
                </a>
              </header>
              <div className="pl-card-stage">
                <ScoreRing />
              </div>
            </article>
            <article className="pl-card" data-r style={d(1)}>
              <header>
                <h3>
                  <strong>只改一行</strong>
                </h3>
                <a href="/resume/" aria-label="開始單行改寫">
                  <ArrowRight size={16} />
                </a>
              </header>
              <div className="pl-card-stage pl-card-stage-rewrite">
                <RewriteCard />
              </div>
            </article>
            <article className="pl-card" data-r>
              <header>
                <h3>
                  <strong>五種模板</strong>
                </h3>
                <a href="/resume/" aria-label="選擇履歷模板">
                  <ArrowRight size={16} />
                </a>
              </header>
              <div className="pl-card-stage pl-card-stage-templates">
                <TemplateFan />
              </div>
            </article>
            <article className="pl-card" data-r style={d(1)}>
              <header>
                <h3>
                  <strong>PDF 匯入、匯出</strong>
                </h3>
                <a href="/resume/" aria-label="匯入 PDF 履歷">
                  <ArrowRight size={16} />
                </a>
              </header>
              <div className="pl-card-stage pl-card-stage-batch">
                <LibraryCard />
              </div>
            </article>
          </div>
        </section>

        {/* 05 Batch */}
        <section className="pl-band pl-batch-band" aria-labelledby="pl-batch-title">
          <span className="pl-anchor" id="batch" />
          <div className="pl-shell pl-band-inner">
            <div>
              <Chapter n="05" name="批量客製" id="pl-batch-title" title={<><span className="pl-phrase">收藏 20 個職缺，</span><span className="pl-phrase">一次產生 20 份。</span></>} dark />
              <ol className="pl-steps" data-r style={d(1)}>
                {['匯入你的履歷', '選好想投的職缺', '每個職缺各產生一份', '打包下載 ZIP'].map((t, i) => (
                  <li key={t}>
                    <span>{i + 1}</span>
                    {t}
                  </li>
                ))}
              </ol>
              <a className="pl-pill pl-pill-mint pl-band-link" href="/app#view=batch" data-r style={d(2)}>
                開始批量客製 <ArrowRight size={15} />
              </a>
            </div>
            <div className="pl-batch-stage" data-r style={d(1)}>
              <BatchPanel />
            </div>
          </div>
        </section>

        {/* 06 Agent */}
        <section className="pl-shell pl-agent" aria-labelledby="pl-agent-title">
          <span className="pl-anchor" id="agent" />
          <div className="pl-agent-inner" data-r>
            <div>
              <p className="pl-chapter-tag pl-chapter-tag-light">
                <span>06</span>
                AI 代投 · 即將推出
              </p>
              <h2 id="pl-agent-title">右滑一下，AI 幫你投。</h2>
              <a className="pl-pill pl-pill-mint" href="/agent/">
                加入 AI 代投候補 <ArrowRight size={15} />
              </a>
            </div>
            <ol className="pl-agent-steps" aria-label="AI 代投流程">
              {['讀懂這份職缺', '為它調整履歷', '填表、送出', '留下紀錄'].map((t, i) => (
                <li key={t} style={d(i)}>
                  <Check size={14} /> {t}
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Plans */}
        <section className="pl-shell pl-plans" id="plans" aria-labelledby="pl-plans-title">
          <h2 id="pl-plans-title" data-r>
            先免費用，需要再升級。
          </h2>
          <Plans />
          <p className="pl-plans-note" data-r>
            App 與網頁版共用同一個方案，付款在 App 內完成。價格與權益以 App 內顯示為準。
          </p>
        </section>

        <section className="pl-shell pl-dirs" aria-labelledby="pl-dirs-title">
          <h2 id="pl-dirs-title" data-r>
            整理好的職缺總表
          </h2>
          <div className="pl-dir-grid">
            {[
              { href: '/internships/2027/', t: '2027 台灣實習總表', s: `${internCount} 筆` },
              { href: '/new-grad/2027/', t: '2027 New Grad 總表', s: `${newGradCount} 筆` },
              { href: '/docs/', t: '實習指南 Docs', s: '' },
            ].map((x, i) => (
              <a key={x.href} className="pl-dir" href={x.href} data-r style={d(i)}>
                <strong>{x.t}</strong>
                {x.s && <span>{x.s}</span>}
                <em>
                  前往 <ArrowRight size={14} />
                </em>
              </a>
            ))}
          </div>
        </section>

        <section className="pl-shell pl-faq" id="faq" aria-labelledby="pl-faq-title">
          <h2 id="pl-faq-title" data-r>
            常見問題
          </h2>
          <div className="pl-faq-list">
            {questions.map(([q, a], i) => (
              <details key={q} name="pl-faq" open={i === 0}>
                <summary>
                  {q}
                  <ChevronDown size={18} aria-hidden="true" />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="pl-download" id="download" aria-labelledby="pl-download-title">
          <div className="pl-shell pl-download-inner">
            <div>
              <h2 id="pl-download-title" data-r>
                開始找。
              </h2>
              <div className="pl-download-actions" data-r style={d(2)}>
                <StoreBadges />
                <a className="pl-pill pl-pill-dark" href="/app/">
                  開啟網頁版 <ArrowRight size={15} />
                </a>
              </div>
            </div>
            <Image className="pl-download-icon" src="/brand/app-icon.png" width={180} height={180} alt="" unoptimized />
          </div>
        </section>
      </main>
      <footer className="pl-footer">
        <div className="pl-shell pl-footer-inner">
          <a href="#top" className="st-brand" aria-label="不幹了，回到頂端">
            <Image src="/brand/app-icon.png" width={28} height={28} alt="" unoptimized />
            不幹了
          </a>
          <nav aria-label="下載、法律與聯絡資訊">
            <a href="/app/">開啟網頁版</a>
            <a href="/ai-resume/">AI 履歷</a>
            <a href="#plans">方案</a>
            <a href="/internships/2027/">2027 實習總表</a>
            <a href="/new-grad/2027/">2027 New Grad 總表</a>
            <a href="/agent/">AI 代投候補</a>
            <a href="/docs/">實習指南 Docs</a>
            <a href="/android-testing">Android 下載教學</a>
            <a href="https://www.buganle.com/privacy">隱私政策</a>
            <a href="https://www.buganle.com/terms">使用條款</a>
            <a href="https://www.buganle.com/delete-account">刪除帳號</a>
            <a href="mailto:admin@buganle.com">聯絡我們</a>
          </nav>
          <div className="pl-footer-bottom">
            <p>© {new Date().getFullYear()} 不幹了</p>
            <p>免費下載，提供 App 內購買</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
