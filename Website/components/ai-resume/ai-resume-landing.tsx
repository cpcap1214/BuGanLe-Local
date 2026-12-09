'use client';

/* Public landing page for the AI resume tools, in the homepage's visual language. */
/* Static export uses document navigation; the production RSC router is unavailable. */
/* oxlint-disable nextjs/no-html-link-for-pages */

import Image from 'next/image';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { BatchPanel, d, useReveal } from '../../app/_home/home-page';
import '../../app/_home/home-page.css';
import './ai-resume.css';
import { RewriteCard } from './rewrite-card';

const BATCH_URL = '/app#view=batch';
const RESUME_URL = '/resume/';

const navLinks = [
  ['首頁', '/'],
  ['2027 實習', '/internships/2027/'],
  ['2027 New Grad', '/new-grad/2027/'],
  ['AI 代投', '/agent/'],
  ['常見問題', '#faq'],
] as const;

const steps = ['匯入你的履歷', '選好想投的職缺', '每個職缺各產生一份', '打包下載 PDF'];

const questions: [string, string][] = [
  [
    '免費嗎？',
    '新帳號可以免費試用：1 次整份履歷客製或適配度檢查，加上 5 次單句潤飾，試用額度不會每月重置。需要更多可升級方案。',
  ],
  [
    '一次可以為幾個職缺產生履歷？',
    '批次功能一次最多可選 20 個職缺，AI 依每個職缺的要求各產生一份專屬履歷，每個職缺會用掉 1 次整份客製額度。',
  ],
  ['一定要下載 App 嗎？', '不用。AI 履歷功能直接在網頁版使用，登入後就能開始。'],
  [
    '可以用我現在的履歷嗎？',
    '可以。上傳現有的 PDF 履歷，系統會把內容帶進來，你再挑職缺產生專屬版本。',
  ],
  [
    '只想改其中一句經歷可以嗎？',
    '可以。選那一行，AI 會給你改寫建議，你決定採用或保留原文。',
  ],
  ['產生的履歷可以匯出嗎？', '可以。批次產生的履歷會打包成 PDF 下載，方便直接投遞。'],
];

export default function AiResumeLanding() {
  useReveal();
  return (
    <div className="st bx ai-resume" data-v="plaid">
      <a className="pl-skip" href="#main">
        跳至主要內容
      </a>
      <section className="pl-hero" aria-labelledby="pl-title" id="top">
        <header className="pl-nav">
          <a href="/" className="st-brand" aria-label="不幹了首頁">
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
              <span className="pl-phrase">不用再一間一間</span>
              <span className="pl-phrase">改履歷了。</span>
            </h1>
            <div className="pl-actions" data-r style={d(2)}>
              <a className="pl-pill pl-pill-mint" href={BATCH_URL}>
                免費試用批次客製履歷 <ArrowRight size={15} />
              </a>
              <a className="pl-pill pl-pill-glass" href={RESUME_URL}>
                只改一份履歷
              </a>
            </div>
          </div>
          <div className="pl-hero-visual ai-resume-hero-visual" data-r style={d(2)}>
            <BatchPanel />
          </div>
        </div>
      </section>

      <main id="main" tabIndex={-1}>
        <section className="pl-shell pl-agent" id="how" aria-labelledby="ai-how-title">
          <div className="pl-agent-inner" data-r>
            <div>
              <h2 id="ai-how-title">
                <span className="pl-phrase">選好職缺，</span>
                <span className="pl-phrase">每一份都對準。</span>
              </h2>
              <a className="pl-pill pl-pill-mint" href={BATCH_URL}>
                開始批次客製 <ArrowRight size={15} />
              </a>
            </div>
            <ol className="pl-agent-steps" aria-label="批次客製履歷流程">
              {steps.map((t, i) => (
                <li key={t} style={d(i)}>
                  <Check size={14} /> {t}
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="pl-band ai-resume-band" aria-labelledby="ai-rewrite-title">
          <div className="pl-shell pl-band-inner">
            <div data-r>
              <h2 id="ai-rewrite-title">一句經歷，也能改到位。</h2>
              <a className="pl-pill pl-pill-mint pl-band-link" href={RESUME_URL}>
                開始單句潤飾
              </a>
            </div>
            <div className="ai-resume-edit" data-r style={d(1)}>
              <RewriteCard />
            </div>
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

        <section className="pl-download" aria-labelledby="ai-start-title">
          <div className="pl-shell pl-download-inner">
            <div>
              <h2 id="ai-start-title" data-r>
                開始改履歷。
              </h2>
              <div className="pl-download-actions" data-r style={d(2)}>
                <a className="pl-pill pl-pill-dark" href={BATCH_URL}>
                  免費試用 <ArrowRight size={15} />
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
            <a href="/">首頁</a>
            <a href="/app/">開啟網頁版</a>
            <a href="/internships/2027/">2027 實習總表</a>
            <a href="/new-grad/2027/">2027 New Grad 總表</a>
            <a href="/agent/">AI 代投候補</a>
            <a href="/docs/">實習指南 Docs</a>
            <a href="/android-testing">Android 下載教學</a>
            <a href="https://www.buganle.com/privacy">隱私政策</a>
            <a href="https://www.buganle.com/terms">使用條款</a>
            <a href="mailto:admin@buganle.com">聯絡我們</a>
          </nav>
          <div className="pl-footer-bottom">
            <p>© {new Date().getFullYear()} 不幹了</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
