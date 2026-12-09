'use client';

/* Static export uses document navigation; the production RSC router is unavailable. */
/* oxlint-disable nextjs/no-html-link-for-pages */

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Check, X } from 'lucide-react';
import { PUBLIC_KEY, SUPABASE_URL } from '@/lib/career/api';
import './agent.css';

type Job = {
  company: string;
  initial: string;
  title: string;
  tags: string[];
  score: number;
  reasons: string[];
};

/* Sample cards for the demo; not live listings. */
const jobs: Job[] = [
  {
    company: 'Microsoft',
    initial: 'M',
    title: 'Software Engineer 2',
    tags: ['台北市', '正職', '2 年以上'],
    score: 80,
    reasons: ['符合軟體工程師方向', '已具備 Python、Git、C#'],
  },
  {
    company: 'Deloitte',
    initial: 'D',
    title: 'QA 與自動化工程師',
    tags: ['台北市', '正職', '1 年以上'],
    score: 81,
    reasons: ['符合測試自動化經驗', '已具備 Selenium、Python'],
  },
  {
    company: 'Appier',
    initial: 'A',
    title: 'Data Scientist',
    tags: ['台北市', '正職', '新鮮人可'],
    score: 76,
    reasons: ['符合資料分析方向', '已具備 SQL、Python'],
  },
  {
    company: 'NVIDIA',
    initial: 'N',
    title: 'System Software Intern',
    tags: ['台北市', '實習', '2027 夏季'],
    score: 74,
    reasons: ['符合實習偏好', '已具備 C++、Linux'],
  },
  {
    company: 'Shopee',
    initial: 'S',
    title: 'Backend Engineer (Go)',
    tags: ['台北市', '正職', '1 年以上'],
    score: 70,
    reasons: ['符合後端工程方向', '已具備 Go、Redis'],
  },
];

const steps = ['讀取職缺要求', '調整履歷重點', '填寫申請表', '已送出'];
const STEP_MS = 1100;
const THRESHOLD = 96;

type Application = { id: number; job: Job; startedAt: number };

function SwipeDemo() {
  const [top, setTop] = useState(0);
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [exit, setExit] = useState<'left' | 'right' | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [applications, setApplications] = useState<Application[]>([]);
  const [now, setNow] = useState(0);
  const [announce, setAnnounce] = useState('');
  const start = useRef<number | null>(null);
  const nextId = useRef(0);

  const busy = applications.some((a) => now - a.startedAt < STEP_MS * 3);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [busy]);

  const done = top >= jobs.length;

  function commit(direction: 'left' | 'right') {
    if (done || exit) return;
    const job = jobs[top];
    setExit(direction);
    setDx(direction === 'right' ? 560 : -560);
    if (direction === 'right') {
      const startedAt = Date.now();
      setNow(startedAt);
      setApplications((list) =>
        [{ id: nextId.current++, job, startedAt }, ...list].slice(0, 3),
      );
      setAnnounce(`已交給 AI 投遞 ${job.company} ${job.title}`);
    } else {
      setSkipped((n) => n + 1);
      setAnnounce(`已略過 ${job.company} ${job.title}`);
    }
    window.setTimeout(() => {
      setTop((n) => n + 1);
      setExit(null);
      setDx(0);
    }, 300);
  }

  function reset() {
    setTop(0);
    setSkipped(0);
    setApplications([]);
    setAnnounce('已重新整理職缺');
  }

  const applied = top - skipped - (exit === 'left' ? 1 : 0);

  return (
    <div className="agent-stage" data-ui data-enter>
      <div className="agent-swipe">
        <div className="swipe-deck">
          {done && (
            <div className="swipe-empty">
              <p>今天的推薦看完了。</p>
              <button type="button" className="swipe-reset" onClick={reset}>
                再看一次
              </button>
            </div>
          )}
          {jobs
            .map((job, index) => ({ job, depth: index - top }))
            .filter(({ depth }) => depth >= 0 && depth < 3)
            .reverse()
            .map(({ job, depth }) => {
              const isTop = depth === 0;
              const offset = isTop ? dx : 0;
              const style = isTop
                ? {
                    transform: `translateX(${offset}px) rotate(${offset / 18}deg)`,
                    opacity: exit ? 0 : 1,
                  }
                : {
                    transform: `translateY(${depth * 18}px) scale(${1 - depth * 0.05})`,
                  };
              return (
                <article
                  key={job.company}
                  className={`swipe-card${isTop && dragging ? ' is-dragging' : ''}`}
                  style={style}
                  aria-hidden={!isTop}
                  onPointerDown={
                    isTop
                      ? (event) => {
                          if (exit) return;
                          start.current = event.clientX;
                          setDragging(true);
                          event.currentTarget.setPointerCapture(
                            event.pointerId,
                          );
                        }
                      : undefined
                  }
                  onPointerMove={
                    isTop
                      ? (event) => {
                          if (start.current === null) return;
                          setDx(event.clientX - start.current);
                        }
                      : undefined
                  }
                  onPointerUp={
                    isTop
                      ? () => {
                          if (start.current === null) return;
                          start.current = null;
                          setDragging(false);
                          if (dx > THRESHOLD) commit('right');
                          else if (dx < -THRESHOLD) commit('left');
                          else setDx(0);
                        }
                      : undefined
                  }
                  onPointerCancel={() => {
                    start.current = null;
                    setDragging(false);
                    setDx(0);
                  }}
                >
                  {isTop && (
                    <>
                      <span
                        className="swipe-stamp swipe-stamp-apply"
                        style={{
                          opacity: Math.min(Math.max(dx / THRESHOLD, 0), 1),
                        }}
                        aria-hidden="true"
                      >
                        投遞
                      </span>
                      <span
                        className="swipe-stamp swipe-stamp-skip"
                        style={{
                          opacity: Math.min(Math.max(-dx / THRESHOLD, 0), 1),
                        }}
                        aria-hidden="true"
                      >
                        略過
                      </span>
                    </>
                  )}
                  <div className="swipe-company">
                    <span className="swipe-logo" aria-hidden="true">
                      {job.initial}
                    </span>
                    <span>
                      <strong>{job.company}</strong>
                      企業官方職缺
                    </span>
                  </div>
                  <h3>{job.title}</h3>
                  <ul className="swipe-tags" aria-label="職缺條件">
                    {job.tags.map((tag) => (
                      <li key={tag}>{tag}</li>
                    ))}
                  </ul>
                  <div className="swipe-score">
                    <span>推薦分數</span>
                    <strong>{job.score}</strong>
                  </div>
                  <ul className="swipe-reasons">
                    {job.reasons.map((reason) => (
                      <li key={reason}>
                        <Check size={16} strokeWidth={3} aria-hidden="true" />
                        {reason}
                      </li>
                    ))}
                  </ul>
                </article>
              );
            })}
        </div>
        <div className="swipe-controls">
          <button
            type="button"
            className="swipe-button swipe-button-skip"
            onClick={() => commit('left')}
            disabled={done}
          >
            <X size={22} strokeWidth={2.6} aria-hidden="true" />
            略過
          </button>
          <button
            type="button"
            className="swipe-button swipe-button-apply"
            onClick={() => commit('right')}
            disabled={done}
          >
            <Check size={22} strokeWidth={2.6} aria-hidden="true" />
            交給 AI 投遞
          </button>
        </div>
      </div>
      <div className="agent-feed">
        <div className="agent-feed-head">
          <h2>AI 投遞進度</h2>
          <p>
            已投 {Math.max(applied, 0)} · 略過 {skipped}
          </p>
        </div>
        {applications.length === 0 ? (
          <div className="agent-feed-empty">
            <p>右滑一張職缺，AI 會依序完成：</p>
            <ul>
              {steps.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          </div>
        ) : (
          <ol className="agent-feed-list">
            {applications.map((application) => {
              const step = Math.min(
                steps.length - 1,
                Math.floor((now - application.startedAt) / STEP_MS),
              );
              const sent = step === steps.length - 1;
              return (
                <li
                  key={application.id}
                  className={sent ? 'is-sent' : undefined}
                >
                  <span className="swipe-logo" aria-hidden="true">
                    {application.job.initial}
                  </span>
                  <div>
                    <strong>{application.job.title}</strong>
                    <span className="agent-feed-status">
                      {application.job.company} · {steps[step]}
                      {!sent && '…'}
                    </span>
                    <span className="agent-feed-bar" aria-hidden="true">
                      {steps.map((label, index) => (
                        <i
                          key={label}
                          className={index <= step ? 'on' : undefined}
                        />
                      ))}
                    </span>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <p className="visually-hidden" aria-live="polite">
          {announce}
        </p>
      </div>
    </div>
  );
}

function Receipt() {
  return (
    <div className="agent-receipt" data-ui data-enter>
      <div className="receipt-head">
        <span className="swipe-logo" aria-hidden="true">
          M
        </span>
        <div>
          <strong>Software Engineer 2</strong>
          <span>Microsoft · 台北市 · 正職</span>
        </div>
        <span className="receipt-status">已送出</span>
      </div>
      <dl>
        <div>
          <dt>使用履歷</dt>
          <dd>履歷_SWE_Microsoft.pdf</dd>
        </div>
        <div>
          <dt>依職缺強調</dt>
          <dd>分散式系統、C#、Azure 專案經驗</dd>
        </div>
        <div>
          <dt>申請表</dt>
          <dd>14 個欄位已填寫</dd>
        </div>
        <div>
          <dt>先問過你的</dt>
          <dd>期望薪資、可到職日</dd>
        </div>
        <div>
          <dt>送出時間</dt>
          <dd>11 月 12 日 21:04</dd>
        </div>
      </dl>
      <p className="receipt-foot">企業的後續聯絡會直接寄到你的信箱。</p>
    </div>
  );
}

const rules = [
  { label: '每日最多投遞', value: '10 份' },
  { label: '每一份送出前先讓我確認', toggle: false },
  { label: '遇到開放式問題先問我', toggle: true },
  { label: '只投企業官方職缺', toggle: true },
] as const;

function RulesPanel() {
  const [state, setState] = useState(() =>
    rules.map((rule) => ('toggle' in rule ? rule.toggle : true)),
  );
  return (
    <ul className="agent-rules" data-ui>
      {rules.map((rule, index) => (
        <li key={rule.label}>
          <span id={`rule-${index}`}>{rule.label}</span>
          {'value' in rule ? (
            <span className="rule-value">{rule.value}</span>
          ) : (
            <button
              type="button"
              role="switch"
              aria-checked={state[index]}
              aria-labelledby={`rule-${index}`}
              className="rule-switch"
              onClick={() =>
                setState((list) =>
                  list.map((on, i) => (i === index ? !on : on)),
                )
              }
            >
              <span />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function Waitlist() {
  const [status, setStatus] = useState<'idle' | 'sending' | 'done' | 'error'>(
    'idle',
  );
  const [email, setEmail] = useState('');

  async function submit(element: HTMLFormElement) {
    const value = new FormData(element).get('email');
    const address = typeof value === 'string' ? value.trim() : '';
    setEmail(address);
    setStatus('sending');
    try {
      const response = await fetch(
        `${SUPABASE_URL}/rest/v1/rpc/join_agent_waitlist`,
        {
          method: 'POST',
          headers: {
            apikey: PUBLIC_KEY,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ p_email: address }),
        },
      );
      if (!response.ok) throw new Error(String(response.status));
      setStatus('done');
    } catch {
      setStatus('error');
    }
  }

  if (status === 'done') {
    return (
      <div className="waitlist-done" id="waitlist" aria-live="polite">
        <span className="waitlist-check" aria-hidden="true">
          <Check size={22} strokeWidth={3} />
        </span>
        <p>
          你已在候補名單上，開放時會寄信到 <strong>{email}</strong>。
        </p>
      </div>
    );
  }

  return (
    <form
      className="waitlist-form"
      id="waitlist"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}
    >
      <div className="waitlist-row">
        <label className="visually-hidden" htmlFor="waitlist-email">
          Email
        </label>
        <input
          id="waitlist-email"
          type="email"
          name="email"
          required
          autoComplete="email"
          inputMode="email"
          placeholder="輸入你的 Email"
          maxLength={254}
          aria-describedby="waitlist-note"
        />
        <button
          type="submit"
          className="waitlist-submit"
          disabled={status === 'sending'}
        >
          {status === 'sending' ? '送出中…' : '加入候補名單'}
          <span aria-hidden="true">→</span>
        </button>
      </div>
      {status === 'error' ? (
        <p
          className="waitlist-note waitlist-error"
          id="waitlist-note"
          role="alert"
        >
          目前無法送出，請稍後再試，或寄信到{' '}
          <a
            href={`mailto:admin@buganle.com?subject=${encodeURIComponent('AI 代投候補名單')}`}
          >
            admin@buganle.com
          </a>
          。
        </p>
      ) : (
        <p className="waitlist-note" id="waitlist-note">
          只用來通知開放消息，可隨時來信要求刪除。
        </p>
      )}
    </form>
  );
}

const questions = [
  [
    'AI 代投什麼時候開放？',
    '目前開放候補名單，會依加入順序分批開放。輪到你時，我們會寄 Email 通知，也會在 App 內提醒。',
  ],
  [
    '右滑之後就一定會送出嗎？',
    '只有你右滑的職缺會被投遞。你可以設定每日上限，或改成每一份都先讓你確認再送出；左滑的職缺不會有任何動作。',
  ],
  [
    'AI 會用到我的哪些資料？',
    '你在不幹了建立的履歷與求職偏好。只用在你右滑的職缺上；遇到期望薪資、可到職日這類沒把握的問題，會先問你。',
  ],
  [
    '投遞之後怎麼追蹤？',
    '每一份都會留下申請紀錄：用了哪份履歷、強調了什麼、填了哪些欄位、何時送出。企業的後續聯絡仍會直接寄給你。',
  ],
  [
    '需要付費嗎？',
    '收費方式尚未決定。開放前會在 App 與 Email 中說明，加入候補名單不需要付費。',
  ],
];

export default function AgentLanding() {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('arrived');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12 },
    );
    root.current
      ?.querySelectorAll('[data-enter]')
      .forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  return (
    <div className="poster-site agent-page" ref={root} id="top">
      <a className="skip-link" href="#main">
        跳至主要內容
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <a href="/" className="wordmark" aria-label="不幹了首頁">
            <Image
              src="/brand/app-icon.png"
              width={44}
              height={44}
              alt=""
              unoptimized
            />
            不幹了
          </a>
          <nav aria-label="主要導覽">
            <a href="/">首頁</a>
            <a href="/agent/" aria-current="page">
              AI 代投
            </a>
            <a href="#how">運作方式</a>
            <a href="#control">投遞規則</a>
            <a href="#faq">常見問題</a>
          </nav>
          <a href="#waitlist" className="header-action">
            加入候補
          </a>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="hero agent-hero" aria-labelledby="hero-title">
          <div className="hero-panel agent-hero-panel">
            <div className="hero-copy">
              <h1 id="hero-title">
                右滑一下，
                <wbr />
                AI 幫你投。
              </h1>
              <Waitlist />
            </div>
            <SwipeDemo />
          </div>
        </section>

        <section
          id="how"
          className="agent-how shell"
          aria-labelledby="how-heading"
        >
          <h2 id="how-heading" className="section-title" data-enter>
            右滑之後，交給它。
          </h2>
          <div className="agent-how-board">
            <ol className="agent-steps">
              <li data-enter>
                <h3>讀懂這份職缺</h3>
                <p>
                  拆出必備技能、加分條件與申請表要問的問題，對照你的履歷與求職偏好。
                </p>
              </li>
              <li data-enter>
                <h3>為它調整履歷</h3>
                <p>
                  依職缺把最相關的經歷與技能往前放，產生這份申請專用的版本，不捏造你沒有的經驗。
                </p>
              </li>
              <li data-enter>
                <h3>填表、送出</h3>
                <p>
                  到企業官方招募頁填寫申請表並上傳履歷。遇到薪資期待這類問題，先停下來問你。
                </p>
              </li>
              <li data-enter>
                <h3>留下紀錄</h3>
                <p>
                  每一份都看得到用了哪份履歷、填了什麼、何時送出，之後追蹤面試也有依據。
                </p>
              </li>
            </ol>
            <Receipt />
          </div>
        </section>

        <section
          id="control"
          className="agent-control shell"
          aria-labelledby="control-heading"
        >
          <h2 id="control-heading" className="section-title" data-enter>
            你決定，它才動手。
          </h2>
          <div className="agent-control-board">
            <article className="control-card control-rules">
              <div data-enter>
                <h3>規則由你設定</h3>
                <p>每天投幾份、哪些情況要先問你，隨時都能改。</p>
              </div>
              <RulesPanel />
            </article>
            <article className="control-card control-only">
              <h3 data-enter>只投你右滑的</h3>
              <p>左滑就是不要。AI 不會自己挑職缺、不會替你多投一份。</p>
            </article>
            <article className="control-card control-honest">
              <h3 data-enter>不替你編履歷</h3>
              <p>
                它只重新排列與改寫你真的做過的事，沒有的技能不會出現在申請裡。
              </p>
            </article>
          </div>
        </section>

        <section
          className="questions-section shell"
          id="faq"
          aria-labelledby="faq-heading"
        >
          <h2 id="faq-heading" className="section-title" data-enter>
            常見問題
          </h2>
          <div className="question-stack">
            {questions.map(([question, answer], i) => (
              <details
                name="questions"
                key={question}
                className="question"
                open={i === 0}
              >
                <summary>
                  <span className="question-title">
                    {question}
                    <span className="question-plus" aria-hidden="true" />
                  </span>
                </summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="shell footer-inner">
          <a href="#top" className="footer-mark" aria-label="不幹了，回到頂端">
            <Image
              src="/brand/app-icon.png"
              width={40}
              height={40}
              alt=""
              unoptimized
            />
            不幹了
          </a>
          <nav aria-label="下載、法律與聯絡資訊">
            <a href="/">首頁</a>
            <a href="/app/">開啟網頁版</a>
            <a href="/internships/2027/">2027 實習總表</a>
            <a href="/new-grad/2027/">2027 New Grad 總表</a>
            <a href="/android-testing">Android 下載教學</a>
            <a href="https://www.buganle.com/privacy">隱私政策</a>
            <a href="https://www.buganle.com/terms">使用條款</a>
            <a href="mailto:admin@buganle.com">聯絡我們</a>
          </nav>
          <div className="footer-bottom">
            <p>© {new Date().getFullYear()} 不幹了</p>
            <p>AI 代投尚未開放，畫面為功能示意</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
