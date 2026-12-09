'use client';
import { useEffect, useState } from 'react';
import { request } from '../../lib/resume/api';
import { CreditUpsell, type Tier } from './credit-upsell';
type Balance = { tier?: Tier; is_pro?: boolean; is_ultra?: boolean; full: { free_remaining: number; monthly_remaining: number }; rewrite: { free_remaining: number; monthly_remaining: number } };
export function CreditBalance({ userId, busy }: { userId: string | null; busy: boolean }) {
  const [balance, setBalance] = useState<Balance | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) { setBalance(null); setError(''); } });
    async function refresh() {
      try {
        const next = await request<Balance>('/credits');
        if (active) { setBalance(next); setError(''); }
      } catch { if (active) { setBalance(null); setError('暫時無法讀取剩餘額度，操作時會重新確認。'); } }
    }
    if (!busy) void refresh();
    const timer = setInterval(() => { if (!busy) void refresh(); }, 30000);
    return () => { active = false; clearInterval(timer); };
  }, [userId, busy]);
  const full = balance ? balance.full.free_remaining + balance.full.monthly_remaining : null;
  const tier: Tier | undefined = balance ? balance.tier ?? (balance.is_ultra ? 'ultra' : balance.is_pro ? 'pro' : 'free') : undefined;
  return <>
    <p aria-live="polite">{balance
      ? `剩餘：整份改寫／適配度檢查 ${full} 次、單行改寫 ${balance.rewrite.free_remaining + balance.rewrite.monthly_remaining} 次。`
      : error || '正在確認 AI 額度…'}</p>
    {full === 0 && <CreditUpsell source="resume_panel" tier={tier} />}
  </>;
}
