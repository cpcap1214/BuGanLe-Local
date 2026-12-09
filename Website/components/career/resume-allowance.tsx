'use client';
/* Native links preserve Vinext static navigation. */
/* oxlint-disable next/no-html-link-for-pages */
import { useEffect, useState } from 'react';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { client } from '../../lib/career/api';
import { createResumeTransport } from '../../lib/resume/transport';

import { type CreditBalance as Balance, creditCacheEvent, creditCacheKey, readCreditCache, writeCreditCache, creditCacheVersion } from '../../lib/resume/credit-cache';

type State = { owner: string | null; balance?: Balance; error?: boolean; login?: boolean };
export function ResumeAllowance({ userId, onLogin }: { userId: string | null; onLogin: () => void }) {
  const [state, setState] = useState<State | null>(null);
  const [retry, setRetry] = useState(0);
  const current = state?.owner === userId ? state : null;
  useEffect(() => {
    let active = true;
    let pending = false;
    let rerun = false;
    const transport = createResumeTransport({
      getSession: () => client().auth.getSession(),
      refreshSession: () => client().auth.refreshSession(),
    });
    transport.bind(userId);
    const base = (process.env.NEXT_PUBLIC_RESUME_API_URL || '').replace(/\/$/, '') + '/api/resume';
    const key = creditCacheKey(base, userId);
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* Live-only fallback. */ }
    const cached = storage && readCreditCache(storage, key);
    if (cached) queueMicrotask(() => { if (active) setState({ owner: userId, balance: cached.balance }); });
    async function refresh(force = false) {
      if (pending && force) rerun = true;
      const cached = storage && readCreditCache(storage, key);
      if (!force && cached?.fresh) return;
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      const version = storage ? creditCacheVersion(storage, key) : null;
      try {
        const health = await transport.fetch(base + '/health', { signal: AbortSignal.timeout(15000) });
        if (!health.ok) throw new Error();
        const mode = (await health.json() as { mode: string }).mode;
        if (!userId && mode !== 'local') {
          if (active) setState({ owner: userId, login: true });
          return;
        }
        const response = await transport.fetch(base + '/credits', { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw new Error();
        const balance: Balance = await response.json();
        if (active && (!storage || creditCacheVersion(storage, key) === version)) {
          if (storage) writeCreditCache(storage, key, balance, version);
          setState({ owner: userId, balance });
        }
      } catch {
        if (active) setState(() => {
          const fallback = storage && readCreditCache(storage, key);
          return fallback ? { owner: userId, balance: fallback.balance, error: true }
            : { owner: userId, error: true };
        });
      }
      finally { pending = false; if (active && rerun) { rerun = false; void refresh(true); } }
    }
    void refresh(retry > 0);
    const timer = setInterval(() => void refresh(), 60000);
    const focus = () => void refresh();
    const changed = (event: Event) => {
      const changedKey = event instanceof StorageEvent ? event.key : (event as CustomEvent<string>).detail;
      if ((!(event instanceof StorageEvent) && changedKey === key) || changedKey === key + ':version' || changedKey === null) void refresh(true);
    };
    window.addEventListener('storage', changed);
    window.addEventListener(creditCacheEvent, changed);
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      active = false; transport.invalidate(); clearInterval(timer);
      window.removeEventListener('storage', changed);
      window.removeEventListener(creditCacheEvent, changed);
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [userId, retry]);
  const b = current?.balance;
  return <section className="career-panel career-resume-allowance" aria-label="AI 履歷額度">
    <header><h2>AI 履歷額度</h2></header>
    <div aria-live="polite">
      {b ? <>
        <dl>
          {([['full', '整份改寫／適配度檢查'], ['rewrite', '單行改寫']] as const).map(([kind, label]) =>
            <div key={kind} title={b.is_pro || b.is_ultra
              ? `本月剩餘 ${b[kind].monthly_remaining} 次，另有免費試用 ${b[kind].free_remaining} 次`
              : '免費試用剩餘額度，不會每月重置'}>
              <dt>{label}</dt>
              <dd aria-label={`${label}剩餘 ${b[kind].monthly_remaining + b[kind].free_remaining} 次`}>
                <strong>{b[kind].monthly_remaining + b[kind].free_remaining}</strong><span>次</span>
              </dd>
            </div>)}
        </dl>
        <a className="career-text-link" href="/resume">前往我的履歷<ArrowRight size={15} /></a>
      </> : current?.login ? <button className="career-button secondary" onClick={onLogin}>登入查看剩餘額度</button>
        : current?.error ? <><p>暫時無法讀取額度</p><button className="career-text-link" onClick={() => setRetry(n => n + 1)}><RefreshCw size={15} />重試</button></>
          : <p>正在讀取額度…</p>}
    </div>
  </section>;
}
