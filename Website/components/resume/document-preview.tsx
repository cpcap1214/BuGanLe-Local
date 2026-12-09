'use client';
/* oxlint-disable next/no-img-element */
import { useEffect, useRef, useState } from 'react';
import { LivePaper } from './live-paper';
import { request } from '../../lib/resume/api';
import type { ResumeDocument } from '../../lib/resume/types';

type Page = {
  image: string;
  width: number;
  height: number;
  regions: { id: string; label: string; top: number; height: number }[];
};
type Preview = { pages: Page[]; pdf: string };
export type RenderedPreview = {
  pdf: string;
  png: string;
  pages: number;
  snapshot: string;
};

export function DocumentPreview({
  document,
  scale,
  selection,
  choose,
  onReady,
  autoRender = true,
}: {
  document: ResumeDocument;
  scale: number;
  selection: string;
  choose: (id: string) => void;
  onReady?: (preview: RenderedPreview) => void;
  autoRender?: boolean;
}) {
  const key = JSON.stringify(document);
  const latest = useRef({ key, document, onReady });
  useEffect(() => {
    latest.current = { key, document, onReady };
  }, [key, document, onReady]);
  const alive = useRef(true);
  const [result, setResult] = useState<Preview | null>(null);
  const [rendered, setRendered] = useState('');
  const [failed, setFailed] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  // Serialize renders and coalesce edits: a slow old result cannot replace newer input.
  useEffect(() => {
    if (!autoRender || running || key === rendered || key === failed) return;
    const timer = setTimeout(() => {
      const snapshot = latest.current;
      setRunning(true);
      setError('');
      void request<Preview>('/preview', {
        method: 'POST',
        body: JSON.stringify(snapshot.document),
      })
        .then((next) => {
          if (alive.current && latest.current.key === snapshot.key) {
            setResult(next);
            setRendered(snapshot.key);
            latest.current.onReady?.({
              pdf: URL.createObjectURL(
                new Blob(
                  [Uint8Array.from(atob(next.pdf), (c) => c.charCodeAt(0))],
                  { type: 'application/pdf' },
                ),
              ),
              png: URL.createObjectURL(
                new Blob(
                  [
                    Uint8Array.from(atob(next.pages[0].image), (c) =>
                      c.charCodeAt(0),
                    ),
                  ],
                  { type: 'image/png' },
                ),
              ),
              pages: next.pages.length,
              snapshot: JSON.stringify(latest.current.document),
            });
          }
        })
        .catch((e: unknown) => {
          if (alive.current && latest.current.key === snapshot.key) {
            setFailed(snapshot.key);
            setError(e instanceof Error ? e.message : '預覽暫時無法更新');
          }
        })
        .finally(() => {
          if (alive.current) setRunning(false);
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [key, running, rendered, failed, autoRender]);
  return (
    <>
      {autoRender && (key !== rendered || error) && (
        <output className="sf-render-status">
          {error || (result ? '正在背景更新 PDF…' : '正在背景產生 PDF…')}
          {error && <button onClick={() => setFailed('')}>重試</button>}
        </output>
      )}
      <LivePaper
        document={document}
        scale={scale}
        selection={selection}
        choose={choose}
      />
    </>
  );
}
