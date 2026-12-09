/* Native links keep the static-export navigation contract between /app and /resume. */
/* oxlint-disable next/no-html-link-for-pages */
import type { MouseEvent } from 'react';

export type AppTab = 'jobs' | 'batch' | 'resume';

const resumeEnabled = process.env.NEXT_PUBLIC_RESUME_ENABLED === '1';

const tabs: { key: AppTab; label: string; href: string }[] = [
  { key: 'jobs', label: '職缺', href: '/app' },
  { key: 'batch', label: '批量生成履歷', href: '/app#view=batch' },
  { key: 'resume', label: '履歷', href: '/resume' },
];

/**
 * The web app's three top-level sections, shared by /app and /resume.
 * Inside /app, `onSelect` switches views without a page load; elsewhere the
 * links navigate normally. Builds without the resume service show only jobs.
 */
export function AppTabs({
  active,
  className,
  onSelect,
}: {
  active: AppTab | null;
  className: string;
  onSelect?: (tab: Exclude<AppTab, 'resume'>) => void;
}) {
  const shown = resumeEnabled ? tabs : tabs.filter((tab) => tab.key === 'jobs');
  return (
    <nav aria-label="主要導覽" className="app-tabs">
      {shown.map((tab) => (
        <a
          key={tab.key}
          href={tab.href}
          className={`${className}${active === tab.key ? ' active' : ''}`}
          aria-current={active === tab.key ? 'page' : undefined}
          onClick={(event: MouseEvent<HTMLAnchorElement>) => {
            if (!onSelect || tab.key === 'resume') return;
            // Let modified clicks open a new tab as usual.
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
            event.preventDefault();
            onSelect(tab.key);
          }}
        >
          {tab.label}
        </a>
      ))}
    </nav>
  );
}
