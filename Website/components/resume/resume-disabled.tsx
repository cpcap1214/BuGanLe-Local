'use client';
/* Native links preserve the existing Vinext static navigation contract. */
/* oxlint-disable next/no-html-link-for-pages */
import { ArrowLeft } from 'lucide-react';
import { LibraryHeader, SheetArt, StatePanel } from './workspace-states';
// The workspace is not loaded in this build, so bring its shell styles here.
import './resume.css';
import './controls.css';
import './studio-design.css';
import './resume-library.css';

/** Shown when the route is reached in a build without RESUME_ENABLED=1. */
export function ResumeDisabled() {
  return (
    <div className="resume-studio resume-library-view" data-ui>
      <LibraryHeader />
      <main className="rw-disabled">
        <StatePanel
          labelledBy="rw-disabled-title"
          art={<SheetArt tone="muted" />}
          title="履歷工作區即將推出"
          actions={
            <a className="rs-primary" href="/app">
              <ArrowLeft size={16} />
              返回職缺
            </a>
          }
        >
          <p>我們正在準備職缺專屬履歷功能，開放後會出現在職缺頁與選單中。</p>
        </StatePanel>
      </main>
    </div>
  );
}
