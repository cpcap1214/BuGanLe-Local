'use client';
/* A full-page link: the plans page lives in /app. */
/* oxlint-disable next/no-html-link-for-pages */
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Gem } from 'lucide-react';
import { request } from '../../lib/resume/api';
import { trackWeb } from '../../lib/analytics/client';
import './credit-upsell.css';

export type Tier = 'free' | 'pro' | 'ultra';
/** The resume API's message when a reservation finds no free or monthly credit. */
export const CREDITS_EXHAUSTED = 'AI 額度已用完';
export const isCreditsExhausted = (message: string) => message === CREDITS_EXHAUSTED;

const copy: Record<Tier, { title: string; body: string; action: string | null }> = {
  free: {
    title: '免費額度已用完',
    body: 'Pro 每月 30 次整份客製、100 次單行改寫。在 App 訂閱後，網頁會自動同步。',
    action: '查看 Pro 方案',
  },
  pro: {
    title: '本月 Pro 額度已用完',
    body: 'Ultra 每月 100 次整份客製、500 次單行改寫。Pro 額度會在下個月 1 日重置。',
    action: '查看 Ultra 方案',
  },
  ultra: { title: '本月額度已用完', body: '額度會在下個月 1 日重置。', action: null },
};

/**
 * Shown where AI credits run out (the resume editor, batch generation). Plans are
 * bought in the App; the link opens the web plans page with its download links.
 * Without `tier` it reads the account's plan from /credits.
 */
export function CreditUpsell({ source, tier, title }: { source: string; tier?: Tier; title?: string }) {
  const [loaded, setLoaded] = useState<Tier | null>(null);
  const plan = tier ?? loaded;
  const seen = useRef(false);
  useEffect(() => {
    if (tier) return;
    let active = true;
    request<{ tier?: Tier; is_pro?: boolean; is_ultra: boolean }>('/credits')
      .then((b) => {
        if (active) setLoaded(b.tier ?? (b.is_ultra ? 'ultra' : b.is_pro ? 'pro' : 'free'));
      })
      // The plain message still explains the limit; default to the free offer.
      .catch(() => { if (active) setLoaded('free'); });
    return () => { active = false; };
  }, [tier]);
  useEffect(() => {
    if (!plan || seen.current) return;
    seen.current = true;
    trackWeb('upsell_viewed', { source, tier: plan });
  }, [plan, source]);
  if (!plan) return <p className="credit-upsell-pending">{title ?? CREDITS_EXHAUSTED}</p>;
  const text = copy[plan];
  return (
    <section className="credit-upsell" aria-label={title ?? text.title}>
      <Gem size={20} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <h3>{title ?? text.title}</h3>
        <p>{text.body}</p>
      </div>
      {text.action && (
        <a
          className="credit-upsell-action"
          href="/app#view=upgrade"
          onClick={() => trackWeb('upsell_clicked', { source, tier: plan })}
        >
          {text.action}
          <ArrowRight size={16} aria-hidden="true" />
        </a>
      )}
    </section>
  );
}
