'use client';
import { useLayoutEffect, useRef } from 'react';
import type { ResumeDocument } from '../../lib/resume/types';
import { renderResume } from '../../public/resume-layout.js';
import '../../public/resume-layout.css';

export function LivePaper({
  document,
  scale,
  selection,
  choose,
}: {
  document: ResumeDocument;
  scale: number;
  selection: string;
  choose: (id: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const renderKey = JSON.stringify(document);
  const interaction = useRef({ selection, choose });
  useLayoutEffect(() => {
    interaction.current = { selection, choose };
  }, [selection, choose]);
  function bindInteractions() {
    if (!root.current) return;
    for (const node of root.current.querySelectorAll<HTMLElement>('[data-paper-id]')) {
      node.classList.toggle('selected', node.dataset.paperId === interaction.current.selection);
      node.onclick = (event) => {
        event.preventDefault();
        interaction.current.choose(node.dataset.paperId!);
      };
      node.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          interaction.current.choose(node.dataset.paperId!);
        }
      };
    }
  }
  useLayoutEffect(() => {
    let alive = true;
    const draw = () => {
      if (!root.current || !alive) return;
      renderResume(root.current, JSON.parse(renderKey));
      bindInteractions();
    };
    draw();
    if (window.document.fonts.status !== 'loaded') {
      void window.document.fonts.ready.then(draw);
    }
    return () => { alive = false; };
  }, [renderKey]);
  useLayoutEffect(() => {
    bindInteractions();
  }, [selection]);
  return (
    <div style={{ zoom: scale }} ref={root} aria-label="履歷即時文字預覽" />
  );
}
