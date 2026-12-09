'use client';

import { useId } from 'react';
import './ai-progress.css';

export function AiProgress({ label }: { label: string }) {
  const id = useId();
  return <div className="resume-ai-progress">
    <output id={id}>{label}</output>
    <progress className="resume-ai-progress-track" aria-labelledby={id} />
  </div>;
}
