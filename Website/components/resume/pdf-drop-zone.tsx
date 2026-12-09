'use client';
import { useRef, useState, type ReactNode } from 'react';
import './pdf-drop-zone.css';

export function PdfDropZone({ children, disabled = false, onFile, onError, className = '' }: {
  children: ReactNode; disabled?: boolean; onFile: (file: File) => void; onError: (message: string) => void; className?: string;
}) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  // File selection is also available through the keyboard-accessible input inside.
  // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Drag-and-drop supplements the existing file picker.
  return <section className={`pdf-drop-zone ${className}${dragging && !disabled ? ' is-dragging' : ''}`} aria-label="拖放履歷 PDF" data-disabled={disabled}
    onDragEnter={event => { event.preventDefault(); depth.current++; if (!disabled) setDragging(true); }}
    onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'; }}
    onDragLeave={event => { event.preventDefault(); depth.current = Math.max(0, depth.current - 1); if (!depth.current) setDragging(false); }}
    onDrop={event => {
      event.preventDefault(); event.stopPropagation(); depth.current = 0; setDragging(false);
      if (disabled) return;
      const files = event.dataTransfer.files;
      if (files.length !== 1) { onError('請一次拖入一份 PDF 履歷。'); return; }
      const file = files[0];
      if (!/\.pdf$/i.test(file.name)) { onError('目前支援 PDF，請先將 CV 匯出為 PDF 再上傳。'); return; }
      if (!file.size || file.size > 10 * 1024 * 1024) { onError('請選擇有內容、10 MB 以內的 PDF。'); return; }
      onFile(file);
    }}>
    <p className="pdf-drop-hint">將履歷 PDF 拖放到這裡，或選擇檔案</p>
    {children}
  </section>;
}
