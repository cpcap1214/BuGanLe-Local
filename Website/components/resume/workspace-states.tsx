'use client';
/* Native links preserve the existing Vinext static navigation contract. */
/* oxlint-disable next/no-html-link-for-pages */
import type { ReactNode } from 'react';
import { ResumeButton } from './controls';
import {
  ArrowRight,
  CloudOff,
  LockKeyhole,
  Plus,
  RotateCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import './workspace-states.css';
import { AppTabs } from '../career/app-tabs';

/** A stylised page with text lines; never real user content. */
export function SheetArt({ tone = 'default' }: { tone?: 'default' | 'muted' }) {
  return (
    <div className={`rw-art rw-art-${tone}`} aria-hidden="true">
      <span className="rw-art-page rw-art-back" />
      <span className="rw-art-page rw-art-front">
        <i className="rw-l rw-l-name" />
        <i className="rw-l rw-l-meta" />
        <i className="rw-l rw-l-rule" />
        <i className="rw-l" />
        <i className="rw-l rw-l-short" />
        <i className="rw-l" />
        <i className="rw-l rw-l-rule" />
        <i className="rw-l rw-l-short" />
        <i className="rw-l" />
      </span>
      {tone === 'default' && (
        <span className="rw-art-badge">
          <Sparkles size={16} />
        </span>
      )}
    </div>
  );
}

export function StatePanel({
  icon,
  art,
  title,
  children,
  actions,
  labelledBy,
}: {
  icon?: ReactNode;
  art?: ReactNode;
  title: string;
  children?: ReactNode;
  actions?: ReactNode;
  labelledBy: string;
}) {
  return (
    <section className="rw-state" aria-labelledby={labelledBy}>
      {art ?? (icon && <span className="rw-state-icon">{icon}</span>)}
      <h2 id={labelledBy} className="rw-state-title" tabIndex={-1}>
        {title}
      </h2>
      {children && <div className="rw-state-copy">{children}</div>}
      {actions && <div className="rw-state-actions">{actions}</div>}
    </section>
  );
}

/** First run: no documents in this account / computer yet. */
export function LibraryEmpty({
  disabled,
  create,
  upload,
  demo,
}: {
  disabled: boolean;
  create: () => void;
  upload: () => void;
  demo: () => void;
}) {
  return (
    <div className="rw-empty">
      <div className="rw-empty-hero">
        <SheetArt />
        <div className="rw-empty-copy">
          <h2 id="rw-empty-title">建立你的第一份履歷</h2>
          <div className="rw-state-actions">
            <ResumeButton
              className="rs-primary"
              disabled={disabled}
              onClick={create}
            >
              <Plus size={18} />
              建立空白履歷
            </ResumeButton>
            <ResumeButton className="rs-secondary" disabled={disabled} onClick={upload}>
              <Upload size={18} />
              上傳現有 CV
            </ResumeButton>
            <ResumeButton
              disabled={disabled}
              onClick={demo}
            >
              先看示範履歷
              <ArrowRight size={16} />
            </ResumeButton>
          </div>
        </div>
      </div>
      <p className="rw-empty-tip">
        想針對特定職缺？在
        <a href="/app">職缺頁</a>
        點「製作專屬履歷」，會自動帶入公司與職缺說明。
      </p>
    </div>
  );
}

/** Placeholder cards with the same footprint as the real library grid. */
export function LibrarySkeleton() {
  return (
    <section className="rw-skeleton" aria-busy="true" aria-live="polite">
      <span className="rw-sr">正在開啟履歷工作區…</span>
      <div className="rw-skeleton-head" aria-hidden="true">
        <i className="rw-bone rw-bone-title" />
        <i className="rw-bone rw-bone-button" />
      </div>
      <i className="rw-bone rw-bone-search" aria-hidden="true" />
      <ul className="rw-skeleton-grid" aria-hidden="true">
        {[0, 1, 2, 3].map((key) => (
          <li key={key}>
            <i className="rw-bone rw-bone-stage" />
            <i className="rw-bone rw-bone-line" />
            <i className="rw-bone rw-bone-line rw-bone-short" />
          </li>
        ))}
      </ul>
    </section>
  );
}

const loginPoints = [
  '履歷儲存在你的帳號，可在不同裝置繼續編輯',
  '每個職缺一份專屬版本，原始經歷不會被覆蓋',
  '即時預覽排版，一鍵匯出 PDF',
];

export function LoginState({ href }: { href: string }) {
  return (
    <section className="rw-login" aria-labelledby="rw-login-title">
      <div className="rw-login-copy">
        <span className="rw-eyebrow">
          <LockKeyhole size={14} />
          需要登入
        </span>
        <h1 id="rw-login-title">登入後開始製作履歷</h1>
        <ul>
          {loginPoints.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
        <div className="rw-state-actions">
          <a className="rs-primary" href={href}>
            登入／註冊
            <ArrowRight size={16} />
          </a>
          <a className="rs-secondary" href="/app">
            先逛職缺
          </a>
        </div>
      </div>
      <SheetArt />
    </section>
  );
}

export function LoadErrorState({
  detail,
  retry,
}: {
  detail: string;
  retry: () => void;
}) {
  return (
    <StatePanel
      labelledBy="rw-error-title"
      icon={<CloudOff size={26} />}
      title="無法開啟履歷工作區"
      actions={
        <>
          <ResumeButton className="rs-primary" onClick={retry}>
            <RotateCw size={16} />
            重新載入
          </ResumeButton>
          <a className="rs-secondary" href="/app">
            返回職缺
          </a>
        </>
      }
    >
      <p>你的履歷沒有遺失，只是暫時連不上履歷服務。請檢查網路後重試。</p>
      {detail && <p className="rw-state-detail">{detail}</p>}
    </StatePanel>
  );
}

/** Library-level header shared by every non-editor state. */
export function LibraryHeader({ localMode = false }: { localMode?: boolean }) {
  return (
    <header className="rs-header">
      <a className="rs-brand" href="/app">
        不幹了
        <span />
      </a>
      <AppTabs className="rs-tab" active="resume" />
      {localMode && <span className="rs-local">本機預覽</span>}
    </header>
  );
}
