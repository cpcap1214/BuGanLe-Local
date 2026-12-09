'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';

export function SortableRow({ label, group, index, count, disabled, move, className = '', children }: {
  label: string; group: string; index: number; count: number; disabled?: boolean;
  move: (offset: number) => void; className?: string; children: ReactNode;
}) {
  const row = useRef<HTMLDivElement>(null);
  const cleanup = useRef<() => void>(() => {});
  const target = useRef(index);
  const pointer = useRef<number | null>(null);
  const settleFrame = useRef(0);
  const [dragging, setDragging] = useState(false);
  const [status, setStatus] = useState('');
  useEffect(() => () => { cleanup.current(); cancelAnimationFrame(settleFrame.current); }, []);
  const finish = (commit: boolean) => {
    const source = row.current;
    const items = source ? Array.from(source.ownerDocument.querySelectorAll<HTMLElement>('[data-sort-group]'))
      .filter(item => item.dataset.sortGroup === group && item.getClientRects().length > 0) : [];
    const before = items.map(item => ({ item, bounds: item.getBoundingClientRect() }));
    items.forEach(item => { item.style.transition = 'none'; });
    cleanup.current();
    pointer.current = null;
    setDragging(false);
    if (commit && !disabled && target.current !== index) move(target.current - index);
    setStatus(commit ? `${label}已移至第 ${target.current + 1} 項` : '已取消排序');
    cancelAnimationFrame(settleFrame.current);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      settleFrame.current = requestAnimationFrame(() => {
        for (const { item, bounds } of before) {
          if (!item.isConnected) continue;
          const after = item.getBoundingClientRect();
          item.animate([
            { transform: `translate(${bounds.left - after.left}px, ${bounds.top - after.top}px) scale(${bounds.width / after.width})`,
              boxShadow: item === source ? '0 16px 36px rgba(31, 49, 85, .18)' : 'none' },
            { transform: 'translate(0, 0) scale(1)', boxShadow: 'none' },
          ], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
          item.style.removeProperty('transition');
        }
      });
    } else items.forEach(item => item.style.removeProperty('transition'));
  };
  return <div ref={row} className={`${className} rs-sortable${dragging ? ' is-dragging' : ''}`} data-sort-group={group} data-sort-index={index}>
    <button type="button" className="rs-drag-handle" aria-label={`拖曳排序${label}`} title="拖曳調整順序"
      disabled={disabled || count < 2} aria-pressed={dragging}
      onClick={event => event.stopPropagation()}
      onPointerDown={event => {
        if (disabled || count < 2 || event.button !== 0 || !row.current) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        pointer.current = event.pointerId;
        target.current = index;
        setDragging(true);
        let y = event.clientY;
        let x = event.clientX;
        const startY = y, startX = x;
        const source = row.current;
        const rows = Array.from(source.ownerDocument.querySelectorAll<HTMLElement>('[data-sort-group]'))
          .filter(item => item.dataset.sortGroup === group && item.getClientRects().length > 0);
        let scroll = source.parentElement;
        while (scroll && !/(auto|scroll)/.test(getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
        const container = scroll;
        const initialScroll = container?.scrollTop || 0;
        const positions = rows.map(item => ({ item, bounds: item.getBoundingClientRect(), position: Number(item.dataset.sortIndex) }));
        const sourceBounds = source.getBoundingClientRect();
        const gap = parseFloat(getComputedStyle(source.parentElement!).rowGap) || 0;
        const shift = sourceBounds.height + gap;
        let frame = 0;
        const update = (event: PointerEvent) => {
          if (event.pointerId === pointer.current) { y = event.clientY; x = event.clientX; }
        };
        const tick = () => {
          if (container) {
            const bounds = container.getBoundingClientRect();
            if (y < bounds.top + 40) container.scrollTop -= 8;
            else if (y > bounds.bottom - 40) container.scrollTop += 8;
          }
          const scrolled = (container?.scrollTop || 0) - initialScroll;
          let next = index;
          for (const { bounds, position } of positions) {
            const center = bounds.top + bounds.height / 2 - scrolled;
            if (position < index && y < center) { next = position; break; }
            if (position > index && y > center) next = position;
          }
          target.current = next;
          source.style.transform = `translate3d(${Math.max(-18, Math.min(18, x - startX))}px, ${y - startY + scrolled}px, 0) scale(1.025)`;
          for (const { item, position } of positions) {
            if (item === source) continue;
            const offset = next > index && position > index && position <= next ? -shift
              : next < index && position >= next && position < index ? shift : 0;
            item.style.transform = `translateY(${offset}px)`;
          }
          frame = requestAnimationFrame(tick);
        };
        source.ownerDocument.addEventListener('pointermove', update);
        cleanup.current = () => {
          cancelAnimationFrame(frame);
          source.ownerDocument.removeEventListener('pointermove', update);
          rows.forEach(item => { item.style.removeProperty('transform'); });
        };
        frame = requestAnimationFrame(tick);
      }}
      onPointerUp={event => { if (event.pointerId === pointer.current) finish(true); }}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => { if (pointer.current !== null) finish(false); }}
      onKeyDown={event => {
        if (event.key === 'Escape' && dragging) { event.preventDefault(); finish(false); }
        else if ((event.key === ' ' || event.key === 'Enter') && pointer.current === null) {
          event.preventDefault();
          if (dragging) finish(true);
          else { target.current = index; setDragging(true); setStatus('使用方向鍵調整位置，空白鍵確認，Escape 取消'); }
        } else if (dragging && pointer.current === null && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          target.current = Math.max(0, Math.min(count - 1, target.current + (event.key === 'ArrowUp' ? -1 : 1)));
          setStatus(`${label}，第 ${target.current + 1} 項`);
        }
      }}
      onBlur={() => { if (dragging && pointer.current === null) finish(false); }}>
      <GripVertical size={16} />
    </button>
    {children}
    <span className="sr-only" aria-live="polite">{status}</span>
  </div>;
}

export function moveItem<T>(items: T[], index: number, offset: number): T[] {
  const target = index + offset;
  if (index < 0 || target < 0 || index >= items.length || target >= items.length) return items;
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}
