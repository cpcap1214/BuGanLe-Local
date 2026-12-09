'use client';
import { useState, type ReactNode } from 'react';
import { Sparkles, X, Check } from 'lucide-react';
import { ResumeButton, ResumeSelect } from './controls';
import type { Bullet } from '../../lib/resume/types';
import { CreditUpsell, isCreditsExhausted } from './credit-upsell';
export type RewriteStyle = 'concise' | 'impact' | 'job';
export function BulletAssist({
  bullet,
  available,
  demo,
  suggestion,
  generate,
  apply,
  actions,
}: {
  bullet: Bullet;
  available: boolean;
  demo: boolean;
  suggestion?: Bullet;
  generate: (style: RewriteStyle) => Promise<Bullet>;
  apply: (b: Bullet) => void;
  actions?: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [style, setStyle] = useState<RewriteStyle>('job');
  const [result, setResult] = useState<{
      source: string;
      bullet: Bullet;
    } | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function run() {
    setBusy(true);
    setError('');
    const source = bullet.text;
    try {
      const next = demo ? suggestion : await generate(style);
      if (!next) throw new Error('這一點沒有預先編寫的示範建議。');
      setResult({ source, bullet: next });
    } catch (e) {
      setError(e instanceof Error ? e.message : '產生失敗，請重試。');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ws-bullet-assist">
      <div className="rs-bullet-toolbar">
        <ResumeButton
          className="ws-inline-ai"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
        >
          <Sparkles size={14} />
          AI 優化
        </ResumeButton>
        {actions}
      </div>
      {open && (
        <div className="ws-assist-panel">
          <div className="ws-assist-heading">
            <strong>讓這段成果更清楚</strong>
            <ResumeButton
              aria-label="關閉 AI 優化"
              onClick={() => setOpen(false)}
            >
              <X size={14} />
            </ResumeButton>
          </div>
          <ResumeSelect
            aria-label="改寫方向"
            value={style}
            disabled={busy || demo}
            onChange={(e) => {
              setStyle(e.target.value as RewriteStyle);
              setResult(null);
            }}
          >
            <option value="job">依職缺調整</option>
            <option value="concise">文字精簡</option>
            <option value="impact">強化成果表達</option>
          </ResumeSelect>
          {(demo || style === 'impact') && (
            <p>{demo
              ? '示範使用預先編寫的職缺建議，不會呼叫 AI。'
              : '僅使用已提供的成果與數字。若缺少量化資料，請先補充真實規模、時間或成效。'}</p>
          )}
          {!available && !demo ? (
            <output>尚未設定 AI 服務。你仍可手動編輯，或查看示範建議。</output>
          ) : (
            <>
              <ResumeButton
                className="ws-btn"
                disabled={busy}
                onClick={() => void run()}
              >
                {busy ? '正在產生並查核…' : demo ? '查看示範建議' : '產生建議'}
              </ResumeButton>
            </>
          )}
          {error && (isCreditsExhausted(error) ? <CreditUpsell source="bullet_rewrite" /> : <p role="alert">{error}</p>)}
          {result && (
            <>
              <div className="ws-assist-original">
                <small>原文</small>
                <p>{result.source}</p>
              </div>
              <div className="ws-assist-proposed">
                <small>建議版本{demo ? ' · 示範' : ''}</small>
                <p>{result.bullet.text}</p>
              </div>
              <p>{result.bullet.reason}</p>
              {result.source !== bullet.text ? (
                <output>原文已變更，請重新產生建議。</output>
              ) : (
                <div className="ws-assist-actions">
                  <ResumeButton
                    className="ws-btn primary"
                    onClick={() => {
                      apply({ ...result.bullet, source: result.source });
                      setOpen(false);
                      setResult(null);
                    }}
                  >
                    <Check size={14} />
                    採用建議
                  </ResumeButton>
                  <ResumeButton
                    onClick={() => {
                      setResult(null);
                      setOpen(false);
                    }}
                  >
                    保留原文
                  </ResumeButton>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
