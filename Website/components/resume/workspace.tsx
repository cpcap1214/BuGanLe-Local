'use client';
import { SortableRow, moveItem } from './order-controls';
import { sectionOrder } from '../../public/resume-layout.js';
import { FitReport } from './fit-report';
import { RewriteResults } from './rewrite-results';
import { DocumentPreview, type RenderedPreview } from './document-preview';
import { Label } from '../ui/label';
import { ResumeButton, ResumeInput } from './controls';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/tabs';
import { useSyncExternalStore } from 'react';
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from '../ui/resizable';
/* Native links preserve the existing Vinext navigation contract. */
/* oxlint-disable next/no-img-element, next/no-html-link-for-pages */
import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react';
import {
  Check,
  Plus,
  Download,
  FileText,
  ListChecks,
  PenLine,
  Sparkles,
  Settings2,
  User,
  BriefcaseBusiness,
  GraduationCap,
  Code2,
  ChevronRight,
  ArrowLeft,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { newEntry, type ResumeDocument, type Resume } from '../../lib/resume/types';
import { reviewChanges } from '../../lib/resume/review';
import { exportDocument } from '../../lib/resume/document';
const serverMobile = () => false;
const subscribeDesktop = (notify: () => void) => {
  const q = window.matchMedia('(min-width: 1050px)');
  q.addEventListener('change', notify);
  return () => q.removeEventListener('change', notify);
};
const desktopSnapshot = () => window.matchMedia('(min-width: 1050px)').matches;
const groups = [
  { section: 'Experience', label: '工作經驗', Icon: BriefcaseBusiness },
  { section: 'Projects', label: '專案經歷', Icon: Code2 },
  { section: 'Education', label: '教育背景', Icon: GraduationCap },
] as const;
function Pane({
  desktop,
  size,
  min,
  children,
}: {
  desktop: boolean;
  size?: string;
  min: string;
  children: ReactNode;
}) {
  return desktop ? (
    <ResizablePanel defaultSize={size} minSize={min}>
      {children}
    </ResizablePanel>
  ) : (
    <>{children}</>
  );
}
function Layout({
  desktop,
  children,
}: {
  desktop: boolean;
  children: ReactNode;
}) {
  return desktop ? (
    <ResizablePanelGroup
      orientation="horizontal"
      className="ws-grid ws-resizable"
    >
      {children}
    </ResizablePanelGroup>
  ) : (
    <div className="ws-grid">{children}</div>
  );
}
type Props = {
  returnToLibrary: () => void;
  library: ReactNode;
  doc: ResumeDocument;
  current: Resume;
  update: (p: Partial<ResumeDocument>) => void;
  updateResume: (p: Partial<Resume>) => void;
  unavailable: boolean;
  saveError: string;
  syncStatus: string;
  syncBlocked: boolean;
  preview: { pdf: string; png: string; pages: number; snapshot: string } | null;
  stale: boolean;
  save: () => void;
  render: () => void;
  onPreview: (preview: RenderedPreview) => void;
  remove: () => void;
  duplicate: () => void;
  localMode: boolean;
  rewriteAvailable: boolean;
  rewriteRunning: boolean;
  rewriteConsent: boolean;
  onRewriteConsent: (value: boolean) => void;
  onRewrite: () => void;
  editor: (selection: string, choose: (selection: string) => void) => ReactNode;
  pdfPanel: ReactNode;
};
export function Workspace(p: Props) {
  const { doc, current } = p;
  const desktop = useSyncExternalStore(
    subscribeDesktop,
    desktopSnapshot,
    serverMobile,
  );
  const paper = useRef<HTMLDivElement>(null);

  const inspector = useRef<HTMLElement>(null);
  const leftEditor = useRef<HTMLElement>(null);
  const [selection, setSelection] = useState('outline');
  const [leftMode, setLeftMode] = useState<'edit' | 'layout'>('edit');
  const [mode, setMode] = useState<'edit' | 'review' | 'pdf'>('edit');
  const [mobile, setMobile] = useState<'paper' | 'panel' | 'review'>('paper');
  const [zoom, setZoom] = useState<number | null>(null);
  const [paperWidth, setPaperWidth] = useState(794);
  const fitZoom = Math.max(30, Math.min(100, (paperWidth / ((210 * 96) / 25.4)) * 100));
  const displayZoom = zoom ?? fitZoom;
  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      setPaperWidth(
        // One spare pixel keeps a fractional fit from showing a scrollbar.
        el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - 1,
      );
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [desktop]);
  const changes = useMemo(
    () =>
      doc.review_resume && doc.review_original
        ? reviewChanges(doc.review_original, doc.review_resume)
        : [],
    [doc.review_resume, doc.review_original],
  );
  const decisions = doc.review_decisions || {};
  const completed = changes.filter(
    (c) => decisions[c.key] !== undefined,
  ).length;

  useEffect(() => {
    inspector.current
      ?.querySelector<HTMLElement>('[data-slot="tabs-content"]')
      ?.scrollTo({ top: 0 });
    leftEditor.current
      ?.querySelector<HTMLElement>('[data-slot="tabs-content"]:not([hidden])')
      ?.scrollTo({ top: 0 });
  }, [selection, mode, leftMode]);
  function choose(s: string) {
    setSelection(s);
    setLeftMode('edit');
    setMode('edit');
    setMobile('panel');
    requestAnimationFrame(() => {
      const target = paper.current?.querySelector<HTMLElement>(
        `[data-paper-id="${CSS.escape(s)}"]`,
      );
      if (target && paper.current)
        paper.current.scrollTo({
          top:
            target.getBoundingClientRect().top -
            paper.current.getBoundingClientRect().top +
            paper.current.scrollTop -
            32,
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
        });
    });
  }
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const animation = paper.current
      ?.querySelector('.selected')
      ?.animate(
        [{ backgroundColor: '#dfedff' }, { backgroundColor: '#f3f7fd' }],
        { duration: 900, easing: 'ease-out' },
      );
    return () => animation?.cancel();
  }, [current]);

  const assessmentVersion = doc.review_assessment?.generated_at;
  const lastAssessment = useRef(assessmentVersion);
  useEffect(() => {
    if (assessmentVersion && assessmentVersion !== lastAssessment.current) {
      setMode('review'); setMobile('review');
    }
    lastAssessment.current = assessmentVersion;
  }, [assessmentVersion]);
  const order = sectionOrder({ ...doc, resume: current });
  const sectionCards = [
    { id: 'contact', label: '履歷開頭', Icon: User },
    { id: 'summary', label: '個人簡介', Icon: FileText },
    ...groups.map(g => ({ id: g.section, label: g.label, Icon: g.Icon })),
    { id: 'skills', label: '技能', Icon: Code2 },
  ].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const activeEntry = current.entries.find(
    (e) => `entry:${e.id}` === selection,
  );
  const activeGroup = groups.find((g) => selection === `group:${g.section}` || activeEntry?.section === g.section);
  const titles: Record<string, string> = {
    contact: '履歷開頭',
    summary: '個人簡介',
    entries: '經歷與專案',
    skills: '技能',
    job: '目標職缺',
    ai: '依職缺改寫',
  };
  const checks = [
    {
      title: '聯絡資料',
      heading: '履歷開頭',
      good: !!(current.name.trim() && current.email.trim()),
      text:
        current.name.trim() && current.email.trim()
          ? '已填寫姓名與 Email。'
          : '補上姓名與 Email，方便招募人員聯絡。',
    },
    {
      title: '成果描述',
      heading: '工作經驗與專案',
      good:
        current.entries.some((e) => e.included && e.section !== 'Education') &&
        current.entries
          .filter((e) => e.included && e.section !== 'Education')
          .every((e) => e.bullets.some((b) => b.text.trim())),
      text: current.entries
        .filter((e) => e.included && e.section !== 'Education')
        .every((e) => e.bullets.some((b) => b.text.trim()))
        ? '檢查各段內容是否清楚說明你的貢獻與成果。'
        : '部分經歷尚未填寫成果，建議加入具體描述。',
    },
    {
      title: '敘述長度',
      heading: '成果與貢獻',
      good: !current.entries.some(
        (e) => e.included && e.bullets.some((b) => b.text.length > 220),
      ),
      text: current.entries.some(
        (e) => e.included && e.bullets.some((b) => b.text.length > 220),
      )
        ? '有較長的成果敘述，可使用 AI 優化精簡文字。'
        : '目前沒有超過 220 字元的成果敘述。',
    },
    {
      title: '目標職缺',
      heading: doc.job.company || '職缺內容',
      good: doc.job.description.trim().length >= 40,
      text:
        doc.job.description.trim().length >= 40
          ? '已加入職缺說明，可作為客製化履歷的依據。'
          : '補充職缺說明後，才能依職缺調整履歷。',
    },
  ];
  const modeTabs = (
    <TabsList className="ws-modes" variant="line" aria-label="履歷檢查與審閱">
      <TabsTrigger value="edit">
        <ListChecks size={15} />
        履歷檢查
      </TabsTrigger>
      <TabsTrigger value="review">
        <Sparkles size={15} />
        整份改寫
        {changes.length > 0 && (
          <span>
            {completed}/{changes.length}
          </span>
        )}
      </TabsTrigger>
    </TabsList>
  );
  return (
    <Tabs
      className={`ws sf-workspace mode-${mode} mobile-${mobile}`}
      value={mode}
      onValueChange={(value) => {
        const next = value as 'edit' | 'review' | 'pdf';
        setMode(next);
        if (next === 'review') setMobile('review');
      }}
    >
      <header className="ws-top">
        <div className="ws-breadcrumb">
          <a className="sf-brand" href="/app" aria-label="不幹了，返回職缺">
            不幹了
          </a>

        </div>
        <div className="ws-top-actions">
          <ResumeButton onClick={() => { setMode('review'); setMobile('review'); }}><Sparkles size={16} />整份改寫</ResumeButton>
          <output className="ws-status">
            {p.syncStatus}
          </output>
          {p.saveError && !p.syncBlocked && (
            <ResumeButton
              className="ws-btn"
              onClick={p.save}
              disabled={p.unavailable}
            >
              重試儲存
            </ResumeButton>
          )}
          <ResumeButton
            className="ws-btn primary"
            disabled={p.unavailable}
            onClick={() => {
              setLeftMode('layout');
              setMode('edit');
              setMobile('panel');
              if (!p.preview || p.stale) p.render();
            }}
          >
            <Download size={17} />
            匯出 PDF
          </ResumeButton>
        </div>
      </header>

      <div className="ws-mobile-switch">
        <ResumeButton
          onClick={() => setMobile('paper')}
          className={mobile === 'paper' ? 'active' : ''}
        >
          履歷畫面
        </ResumeButton>
        <ResumeButton
          onClick={() => setMobile('panel')}
          className={mobile === 'panel' ? 'active' : ''}
        >
          編輯與設定
        </ResumeButton>
        <ResumeButton
          onClick={() => { setMobile('review'); setMode('review'); }}
          className={mobile === 'review' ? 'active' : ''}
        >
          整份改寫
        </ResumeButton>
      </div>
      <Layout desktop={desktop}>
        <Pane desktop={desktop} size="23.866%" min="270px">
          <aside ref={leftEditor} className="sf-editor" aria-label="履歷編輯器">
            <Tabs
              value={leftMode}
              onValueChange={(value) =>
                setLeftMode(value as 'edit' | 'layout')
              }
              className="sf-left-tabs"
            >
              <TabsList
                className="sf-tabs"
                variant="line"
                aria-label="編輯工具"
              >
                <TabsTrigger value="edit">
                  <PenLine size={15} />
                  編輯
                </TabsTrigger>
                <TabsTrigger value="layout">
                  <Settings2 size={15} />
                  版型
                </TabsTrigger>
              </TabsList>
              <TabsContent value="edit" className="sf-left-body">
                {selection === 'outline' ? (
                  <div className="sf-outline">
                    <Label className="rs-field">履歷名稱
                      <ResumeInput value={doc.title} maxLength={300} disabled={p.unavailable} onChange={(e) => p.update({ title: e.target.value })} />
                    </Label>
                    {sectionCards.map(({ id, label, Icon }, index) => (
                      <SortableRow className="sf-sort-row" key={id} group="sections" label={label} index={index} count={sectionCards.length} disabled={p.unavailable}
                        move={offset => p.update({ section_order: moveItem(order, index, offset) })}>
                        <ResumeButton className="sf-section-card" onClick={() => choose(groups.some(g => g.section === id) ? `group:${id}` : id)}>
                          <Icon size={17} /><span>{label}</span><ChevronRight size={17} />
                        </ResumeButton>
                      </SortableRow>
                    ))}
                    <div className="sf-outline-footer">
                      {' '}

                      <ResumeButton onClick={() => choose('job')}>
                        <BriefcaseBusiness size={15} />
                        設定目標職缺
                      </ResumeButton>
                      <ResumeButton disabled={p.unavailable} onClick={p.remove}>
                        <Trash2 size={15} />
                        刪除履歷
                      </ResumeButton>
                      <ResumeButton disabled={p.unavailable} onClick={p.duplicate}>
                        <FileText size={15} />另存副本
                      </ResumeButton>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="sf-editor-heading">
                      <ResumeButton onClick={() => choose(activeEntry ? `group:${activeEntry.section}` : 'outline')}>
                        <ArrowLeft size={15} />
                        {activeEntry ? `返回${activeGroup?.label}列表` : '返回履歷章節'}
                      </ResumeButton>
                      <h2>
                        {selection.startsWith('group:')
                          ? groups.find(
                              (g) => `group:${g.section}` === selection,
                            )?.label
                          : titles[selection] ||
                            activeEntry?.title ||
                            '編輯經歷'}
                      </h2>
                    </div>
                    {selection.startsWith('group:') && activeGroup ? (
                      <div className="sf-outline sf-entry-list">
                        {current.entries.filter((e) => e.section === activeGroup.section).map((entry, index, entries) => (
                          <SortableRow className="sf-sort-row" key={entry.id} group={`entries:${activeGroup.section}`} label={entry.title || activeGroup.label} index={index} count={entries.length} disabled={p.unavailable}
                            move={offset => {
                              const reordered = moveItem(entries, index, offset);
                              let next = 0;
                              p.updateResume({ entries: current.entries.map(e => e.section === activeGroup.section ? reordered[next++] : e) });
                            }}>
                          <ResumeButton className="sf-section-card" onClick={() => choose(`entry:${entry.id}`)}>
                            <activeGroup.Icon size={17} />
                            <span>
                              {entry.title.trim() || `未命名${activeGroup.label}`}
                              <small>{[entry.organization, entry.date].filter(Boolean).join(' · ') || '尚未填寫詳細資料'}</small>
                            </span>
                            <ChevronRight size={17} />
                          </ResumeButton>
                          </SortableRow>
                        ))}
                        {!current.entries.some((e) => e.section === activeGroup.section) && (
                          <p className="rs-empty-entries">尚未新增{activeGroup.label}</p>
                        )}
                        <ResumeButton
                          className="sf-add-section"
                          disabled={p.unavailable || current.entries.length >= 30}
                          onClick={() => {
                            const entry = { ...newEntry(), section: activeGroup.section };
                            p.updateResume({ entries: [...current.entries, entry] });
                            choose(`entry:${entry.id}`);
                          }}
                        >
                          <Plus size={17} />新增{activeGroup.label}
                        </ResumeButton>
                      </div>
                    ) : p.editor(selection, setSelection)}
                  </>
                )}
              </TabsContent>
              <TabsContent value="layout" className="sf-left-body">
                {p.pdfPanel}
              </TabsContent>
            </Tabs>
          </aside>
        </Pane>
        {desktop && <ResizableHandle aria-label="調整導覽寬度" />}
        <Pane desktop={desktop} min="320px">
          <section className="ws-canvas" aria-label="即時履歷畫面">
            <div className="ws-canvas-tools">
              <span className="ws-preview-label">即時預覽</span>
              <span>
                {Math.round(displayZoom)}% · A4{' '}
                {leftMode === 'layout' ? '· 正式 PDF' : ''}
              </span>
            </div>
            <div
              ref={paper}
              className="ws-paper-scroll"
              aria-label="可捲動的履歷"
            >
              <DocumentPreview
                document={exportDocument(doc)}
                scale={displayZoom / 100}
                selection={selection}
                choose={choose}
                onReady={p.onPreview}
                autoRender={p.localMode}
              />
            </div>
            <div className="ws-zoom">
              <ResumeButton
                aria-label="縮小履歷"
                disabled={displayZoom <= 30}
                onClick={() =>
                  setZoom(Math.max(30, Math.round(displayZoom) - 10))
                }
              >
                <ZoomOut size={16} />
              </ResumeButton>
              <span>{Math.round(displayZoom)}%</span>
              <ResumeButton
                aria-label="放大履歷"
                disabled={displayZoom >= 150}
                onClick={() =>
                  setZoom(Math.min(150, Math.round(displayZoom) + 10))
                }
              >
                <ZoomIn size={16} />
              </ResumeButton>
              <ResumeButton onClick={() => setZoom(null)}>
                符合頁面
              </ResumeButton>
            </div>
          </section>
        </Pane>
        {desktop && <ResizableHandle aria-label="調整編輯欄寬度" />}
        <Pane desktop={desktop} size="23.866%" min="260px">
          <aside
            ref={inspector}
            className="ws-inspector"
            aria-label={mode === 'review' ? '整份改寫' : '編輯面板'}
          >
            {modeTabs}
            {mode === 'edit' && (
              <TabsContent value="edit" className="sf-checks">
                <div className="sf-checks-frame">
                  {doc.fit_review && <FitReport report={doc.fit_review} />}
                  {checks.map((check) => (
                    <section className="sf-check-card" key={check.title}>
                      <h3>{check.title}</h3>

                      <p>
                        <span
                          className={
                            check.good ? 'sf-check-good' : 'sf-check-missing'
                          }
                        >
                          {check.good ? <Check size={12} /> : <span>!</span>}
                        </span>
                        {check.text}
                      </p>
                    </section>
                  ))}
                  <ResumeButton
                    className="sf-review-link"
                    onClick={() => {
                      setMode('review');
                    }}
                  >
                    <Sparkles size={15} />
                    整份改寫
                    <ChevronRight size={15} />
                  </ResumeButton>
                </div>
              </TabsContent>
            )}
            {mode === 'review' && (
              <TabsContent value="review" className="ws-review">
                <RewriteResults doc={doc} disabled={p.unavailable} available={p.rewriteAvailable} running={p.rewriteRunning}
                  consent={p.rewriteConsent} setConsent={p.onRewriteConsent} run={p.onRewrite} update={p.update} />
              </TabsContent>
            )}
          </aside>
        </Pane>
      </Layout>
    </Tabs>
  );
}
