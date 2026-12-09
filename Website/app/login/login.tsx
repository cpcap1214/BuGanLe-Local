'use client';

import Image from 'next/image';
// Full-page links avoid Vinext static-export RSC prefetch.
/* eslint-disable next/no-html-link-for-pages */
import { useRef, useState } from 'react';
import { startWebSignIn, finishWebSignIn } from '../../lib/analytics/client';
import { client } from '../../lib/career/api';
import {
  safeResumeReturn,
  resumeReturnKey,
} from '../../lib/resume/auth-return';
import './login.css';

// Enable only after the Apple Services ID and OAuth secret are configured and verified.
const APPLE_WEB_READY = true;

export default function Login() {
  const [pending, setPending] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function signIn(provider: 'google' | 'apple') {
    if (inFlight.current || (provider === 'apple' && !APPLE_WEB_READY)) return;
    inFlight.current = true;
    setPending(provider);
    setError('');
    startWebSignIn(provider);
    try {
      const next = safeResumeReturn(
        new URLSearchParams(window.location.search).get('next'),
      );
      if (next)
        sessionStorage.setItem(
          resumeReturnKey,
          JSON.stringify({ path: next, at: Date.now() }),
        );
      else sessionStorage.removeItem(resumeReturnKey);
      const { error } = await client().auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/app` },
      });
      if (error) throw error;
    } catch {
      finishWebSignIn(false);
      setError('暫時無法開啟登入，請稍後再試。');
      inFlight.current = false;
      setPending(null);
    }
  }

  return (
    <div className="login-page">
      <header>
        <a className="login-brand" href="/">
          <Image src="/brand/app-icon.png" alt="" width={32} height={32} />
          不幹了
        </a>
        <a href="/app/">繼續瀏覽職缺 →</a>
      </header>
      <main className="login-main">
        <div className="login-card">
          <Image
            className="login-icon"
            src="/brand/app-icon.png"
            alt=""
            width={64}
            height={64}
          />
          <h1>找到你的下一步。</h1>
          <div className="login-providers">
            <button disabled={!!pending} onClick={() => void signIn('google')}>
              <Image src="/career/google.png" alt="" width={22} height={22} />
              {pending === 'google' ? '正在前往 Google…' : '使用 Google 繼續'}
            </button>
            <button
              className="login-apple"
              disabled={!!pending || !APPLE_WEB_READY}
              onClick={() => void signIn('apple')}
              aria-describedby={!APPLE_WEB_READY ? 'apple-status' : undefined}
            >
              <Image src="/brand/apple.svg" alt="" width={22} height={22} />
              {pending === 'apple' ? '正在前往 Apple…' : '使用 Apple 繼續'}
            </button>
          </div>
          {!APPLE_WEB_READY && (
            <p className="login-note" id="apple-status">
              Apple 網頁登入準備中，現可使用 iOS App 登入。
            </p>
          )}
          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}
          <p className="login-note">已有 App 帳號？請使用相同的登入方式。</p>
          <p className="login-legal">
            繼續即表示你同意<a href="/terms">使用條款</a>與
            <a href="/privacy">隱私權政策</a>。
          </p>
        </div>
      </main>
    </div>
  );
}
