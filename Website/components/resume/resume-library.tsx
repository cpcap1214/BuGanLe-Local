'use client';
/* oxlint-disable next/no-html-link-for-pages */
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BriefcaseBusiness,
  Copy,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  SearchX,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ResumeButton, ResumeInput } from './controls';
import type { ResumeDocument, SavedResume } from '../../lib/resume/types';
import { exportDocument } from '../../lib/resume/document';
import { renderResume } from '../../public/resume-layout.js';
import '../../public/resume-layout.css';
import type {
  LibraryAction,
  LibraryResult,
} from '../../lib/resume/library-actions';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { LibraryEmpty } from './workspace-states';
import './resume-library.css';

const templateNames: Record<ResumeDocument['theme'], string> = {
  engineeringresumes: '工程簡約',
  classic: '經典藍調',
  engineeringclassic: '俐落無襯線',
  moderncv: '現代重點',
  sb2nov: '傳統學術',
};

// SQLite timestamps are UTC without a timezone; PostgreSQL sends an offset.
function parseUpdated(value?: string) {
  if (!value) return new Date(NaN);
  return new Date(
    /[Zz]|[+-]\d\d:\d\d$/.test(value) ? value : value.replace(' ', 'T') + 'Z',
  );
}
const timestamp = (value?: string) => parseUpdated(value).getTime() || 0;

function relativeLabel(value?: string) {
  const time = parseUpdated(value).getTime();
  if (Number.isNaN(time)) return '';
  const seconds = Math.round((time - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return '剛剛更新';
  const format = new Intl.RelativeTimeFormat('zh-TW', { numeric: 'auto' });
  const [amount, unit]: [number, Intl.RelativeTimeFormatUnit] =
    abs < 3600
      ? [Math.round(seconds / 60), 'minute']
      : abs < 86400
        ? [Math.round(seconds / 3600), 'hour']
        : abs < 86400 * 30
          ? [Math.round(seconds / 86400), 'day']
          : [0, 'second'];
  return unit === 'second'
    ? `更新於 ${updatedLabel(value)}`
    : `${format.format(amount, unit)}更新`;
}

function updatedLabel(value?: string) {
  const date = parseUpdated(value);
  return Number.isNaN(date.getTime())
    ? ''
    : new Intl.DateTimeFormat('zh-TW', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
}

/** The real first page, drawn only once its card scrolls near the viewport. */
function ResumeThumbnail({ document }: { document: ResumeDocument }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    let alive = true;
    const draw = () => {
      if (alive) renderResume(node, exportDocument(document, 'tailored'));
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        draw();
        void window.document.fonts.ready.then(draw);
      },
      { rootMargin: '300px' },
    );
    observer.observe(node);
    return () => {
      alive = false;
      observer.disconnect();
    };
  }, [document]);
  return (
    <div className="rl-sheet" inert>
      <div ref={root} />
    </div>
  );
}

export function ResumeLibrary({
  docs,
  unavailable,
  create,
  upload,
  demo,
  onAction,
}: {
  docs: SavedResume[];
  unavailable: boolean;
  localMode: boolean;
  create: () => void;
  upload: () => void;
  demo: () => void;
  onAction: (action: LibraryAction) => Promise<LibraryResult>;
}) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'recent' | 'name'>('recent');
  const [selection, setSelection] = useState<{
    type: 'rename' | 'delete';
    record: SavedResume;
  } | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState('');
  const returnFocusId = useRef('');
  const cancel = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const returnFocus = () =>
    document.getElementById(`rl-actions-${returnFocusId.current}`) ||
    document.getElementById('resume-library-heading');
  function openAction(type: 'rename' | 'delete', record: SavedResume) {
    setActionError('');
    setName(record.document.title);
    returnFocusId.current = record.id;
    setSelection({ type, record });
    setDialogOpen(true);
  }
  async function perform(action: LibraryAction) {
    if (working || unavailable) return;
    setWorking(true);
    setActionError('');
    try {
      const result = await onAction(action);
      returnFocusId.current = result.type === 'saved' ? result.saved.id : '';
      setDialogOpen(false);
      if (action.type === 'duplicate')
        requestAnimationFrame(() => returnFocus()?.focus());
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : '操作未完成，請稍後重試。',
      );
    } finally {
      setWorking(false);
    }
  }
  const term = query.trim().toLocaleLowerCase();
  const visible = docs
    .filter(({ document: d }) =>
      [d.title, d.job.company, d.job.title, d.resume.name, d.base.name].some(
        (value) => (value || '').toLocaleLowerCase().includes(term),
      ),
    )
    .sort(
      sort === 'name'
        ? (a, b) =>
            (a.document.title || '').localeCompare(
              b.document.title || '',
              'zh-Hant',
            )
        : (a, b) => timestamp(b.updated) - timestamp(a.updated),
    );
  return (
    <section className="rl-library" aria-labelledby="resume-library-heading">
      <div className="rl-heading">
        <div className="rl-heading-copy">
          <h1 id="resume-library-heading" tabIndex={-1}>
            我的履歷
          </h1>
        </div>
        {docs.length > 0 && (
          <div className="rl-create-actions">
          <ResumeButton className="rs-secondary" disabled={unavailable} onClick={upload}>
            <Upload size={18} />
            上傳現有 CV
          </ResumeButton>
          <ResumeButton
            className="rs-primary rl-create"
            disabled={unavailable}
            onClick={create}
          >
            <Plus size={18} />
            建立空白履歷
          </ResumeButton>
          </div>
        )}
      </div>
      {!dialogOpen && actionError && (
        <p className="rl-action-error" role="alert">
          {actionError}
        </p>
      )}
      {working && !dialogOpen && (
        <output className="rl-action-progress">正在複製履歷…</output>
      )}
      {docs.length > 0 ? (
        <>
          <div className="rl-toolbar">
            <div className="rl-search">
              <Search size={18} aria-hidden="true" />
              <ResumeInput
                type="search"
                aria-label="搜尋履歷"
                placeholder="搜尋履歷名稱、公司或職稱"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <ResumeButton
                  aria-label="清除搜尋"
                  onClick={() => setQuery('')}
                >
                  <X size={16} />
                </ResumeButton>
              )}
            </div>
            <fieldset className="rl-sort">
              <legend className="rw-sr">排序方式</legend>
              {(
                [
                  ['recent', '最近更新'],
                  ['name', '名稱'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={sort === value}
                  onClick={() => setSort(value)}
                >
                  {label}
                </button>
              ))}
            </fieldset>
            <output className="rl-count" aria-live="polite">
              {term ? `找到 ${visible.length} 份` : ''}
            </output>
          </div>
          <ul className="rl-list" aria-label="所有履歷">
            {!term && (
              <li className="rl-new-tile">
                <button type="button" disabled={unavailable} onClick={create}>
                  <span className="rl-new-icon" aria-hidden="true">
                    <Plus size={22} />
                  </span>
                  <strong>建立新履歷</strong>
                </button>
              </li>
            )}
            {visible.map((record) => {
              const { id, document: d, updated } = record;
              return (
                <li key={id} className="rl-row">
                  <a
                    className="rl-document"
                    href={`/resume?id=${encodeURIComponent(id)}`}
                    aria-disabled={working}
                    onClick={(event) => {
                      if (working) event.preventDefault();
                    }}
                  >
                    <span className="rl-stage" aria-hidden="true">
                      <ResumeThumbnail document={d} />
                    </span>
                    <span className="rl-document-copy">
                      <strong>{d.title || '未命名履歷'}</strong>
                      <span className="rl-tags">
                        {d.demo ? (
                          <span className="rl-tag rl-tag-demo">示範</span>
                        ) : d.job.company ? (
                          <span className="rl-tag rl-tag-job">
                            <BriefcaseBusiness size={12} aria-hidden="true" />
                            {d.job.company}
                          </span>
                        ) : (
                          <span className="rl-tag">一般履歷</span>
                        )}
                        <span className="rl-tag rl-tag-plain">
                          {templateNames[d.theme] ?? 'RenderCV'}
                        </span>
                      </span>
                      <time
                        className="rl-updated"
                        dateTime={updated}
                        title={updatedLabel(updated)}
                      >
                        {relativeLabel(updated)}
                      </time>
                    </span>
                  </a>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      id={`rl-actions-${id}`}
                      className="rl-menu-trigger"
                      aria-label={`${d.title || '未命名履歷'}的操作`}
                      disabled={unavailable || working}
                    >
                      <MoreHorizontal size={20} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="rl-action-menu">
                      <DropdownMenuItem
                        onClick={() => openAction('rename', record)}
                      >
                        <Pencil size={16} />
                        重新命名
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => {
                          returnFocusId.current = id;
                          void perform({ type: 'duplicate', id });
                        }}
                      >
                        <Copy size={16} />
                        複製履歷
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        variant="destructive"
                        onClick={() => openAction('delete', record)}
                      >
                        <Trash2 size={16} />
                        刪除履歷
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
          {!visible.length && (
            <div className="rl-no-results">
              <span className="rw-state-icon" aria-hidden="true">
                <SearchX size={24} />
              </span>
              <strong>找不到「{query.trim()}」</strong>
              <p>試試公司名稱、職稱，或履歷上的姓名。</p>
              <ResumeButton
                className="rs-secondary"
                onClick={() => setQuery('')}
              >
                清除搜尋
              </ResumeButton>
            </div>
          )}
          <footer className="rl-footer">
            <span>
              想針對特定職缺？到職缺頁點「製作專屬履歷」即可帶入職缺內容。
            </span>
            <ResumeButton disabled={unavailable} onClick={demo}>
              開啟示範履歷
              <ArrowRight size={15} />
            </ResumeButton>
          </footer>
        </>
      ) : (
        <LibraryEmpty disabled={unavailable} create={create} upload={upload} demo={demo} />
      )}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open && !working) {
            setDialogOpen(false);
            setActionError('');
          }
        }}
      >
        <DialogContent
          className="resume-dialog rl-action-dialog"
          showCloseButton={false}
          initialFocus={selection?.type === 'rename' ? nameInput : cancel}
          finalFocus={returnFocus}
        >
          <DialogTitle>
            {selection?.type === 'rename' ? '重新命名履歷' : '刪除履歷？'}
          </DialogTitle>
          {selection?.type === 'rename' ? (
            <>
              <DialogDescription>
                只更改名稱，履歷內容會保留。
              </DialogDescription>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (selection)
                    void perform({
                      type: 'rename',
                      id: selection.record.id,
                      title: name,
                    });
                }}
              >
                <label className="rl-name-label" htmlFor="rl-rename">
                  履歷名稱
                </label>
                <ResumeInput
                  id="rl-rename"
                  ref={nameInput}
                  value={name}
                  required
                  maxLength={300}
                  disabled={working}
                  onChange={(event) => setName(event.target.value)}
                  aria-describedby={actionError ? 'rl-action-error' : undefined}
                />
                {actionError && (
                  <p
                    id="rl-action-error"
                    className="rl-action-error"
                    role="alert"
                  >
                    {actionError}
                  </p>
                )}
                <div className="rl-dialog-actions">
                  <ResumeButton
                    type="button"
                    className="rs-secondary"
                    disabled={working}
                    onClick={() => {
                      setDialogOpen(false);
                      setActionError('');
                    }}
                  >
                    取消
                  </ResumeButton>
                  <ResumeButton
                    type="submit"
                    className="rs-primary"
                    disabled={working || unavailable || !name.trim()}
                  >
                    {working ? '儲存中…' : '儲存名稱'}
                  </ResumeButton>
                </div>
              </form>
            </>
          ) : (
            <>
              <DialogDescription>
                將刪除「{selection?.record.document.title || '未命名履歷'}
                」及其 PDF。此操作無法復原。
              </DialogDescription>
              {actionError && (
                <p className="rl-action-error" role="alert">
                  {actionError}
                </p>
              )}
              <div className="rl-dialog-actions">
                <ResumeButton
                  ref={cancel}
                  className="rs-secondary"
                  disabled={working}
                  onClick={() => {
                    setDialogOpen(false);
                    setActionError('');
                  }}
                >
                  取消
                </ResumeButton>
                <ResumeButton
                  className="rs-danger"
                  disabled={working || unavailable}
                  onClick={() => {
                    if (selection)
                      void perform({
                        type: 'delete',
                        id: selection.record.id,
                        revision: selection.record.revision,
                      });
                  }}
                >
                  {working ? '刪除中…' : '確認刪除'}
                </ResumeButton>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
