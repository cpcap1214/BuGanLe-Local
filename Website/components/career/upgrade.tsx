'use client';
import { useState } from 'react';
import Image from 'next/image';
import { Check, ChevronDown, Minus, RefreshCw, Smartphone } from 'lucide-react';
import { BILLING, PLANS, PRO_PRICES, ULTRA_PRICES, type Billing, type Plan, type Prices } from '../../lib/career/plans';
import './upgrade.css';

export type SubscriptionStatus = 'guest' | 'checking' | 'free' | 'pro' | 'ultra' | 'error';
type Cell = string | boolean;

const saving = (prices: Prices, billing: Billing) => {
  const months = BILLING.find((item) => item.id === billing)!.months;
  return Math.round((1 - prices[billing] / (prices.month * months)) * 100);
};
// The yearly toggle advertises the best saving across paid plans.
const YEAR_SAVING = Math.max(saving(PRO_PRICES, 'year'), saving(ULTRA_PRICES, 'year'));

const FEATURE_GROUPS: { title: string; rows: { label: string; note?: string; cells: [Cell, Cell, Cell] }[] }[] = [
  { title: '找職缺', rows: [
    { label: '瀏覽、搜尋、收藏職缺', cells: [true, true, true] },
    { label: '推薦職缺', cells: ['最多 5 筆', '完整推薦', '完整推薦'] },
    { label: '技能符合分析', cells: ['摘要', '完整分析', '完整分析'] },
    { label: '追蹤公司', cells: [false, true, true] },
  ] },
  { title: 'AI 履歷', rows: [
    { label: '履歷工作台', cells: [true, true, true] },
    { label: '整份改寫／適配度檢查', note: '免費額度為一次性，Pro／Ultra 每月重置', cells: ['1 次', '30 次／月＋免費額度', '100 次／月＋免費額度'] },
    { label: '單行改寫', note: '免費額度為一次性，Pro／Ultra 每月重置', cells: ['5 次', '100 次／月＋免費額度', '500 次／月＋免費額度'] },
  ] },
];
const HOW_TO_ID = 'upgrade-how-to';

function Price({ prices, billing }: { prices: Prices | null; billing: Billing }) {
  if (!prices)
    return (
      <div className="up-price">
        <p><span>NT$</span><strong>0</strong></p>
        <small>不需付款</small>
      </div>
    );
  const period = BILLING.find((item) => item.id === billing)!;
  const price = prices[billing];
  return (
    <div className="up-price">
      <p><span>NT$</span><strong>{price.toLocaleString('en-US')}</strong><em>／{period.unit}</em></p>
      <small>
        {billing === 'month' ? '按月計費' : `約 NT$${Math.round(price / period.months)}／月，省 ${saving(prices, billing)}%`}
      </small>
    </div>
  );
}

function Cell({ value }: { value: Cell }) {
  if (value === true) return <><Check size={17} aria-hidden="true" /><span className="career-sr-only">包含</span></>;
  if (value === false) return <><Minus size={17} className="up-none" aria-hidden="true" /><span className="career-sr-only">不包含</span></>;
  return <>{value}</>;
}

export function Upgrade({ email, status, onLogin, onRefresh, onRecommendations }: {
  email?: string; status: SubscriptionStatus; onLogin: () => void;
  onRefresh: () => void; onRecommendations: () => void;
}) {
  const [billing, setBilling] = useState<Billing>('year');
  const current: Plan | null = status === 'pro' || status === 'ultra' ? status : status === 'free' ? 'free' : null;
  const paid = current === 'pro' || current === 'ultra';
  const toHowTo = () => document.getElementById(HOW_TO_ID)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  function action(plan: Plan) {
    if (plan === current) return <span className="up-current"><Check size={16} />目前方案</span>;
    if (plan === 'free')
      return status === 'guest'
        ? <button className="up-button" onClick={onLogin}>登入免費使用</button>
        : <span className="up-current up-included">已包含在所有方案</span>;
    if (current === 'ultra' && plan === 'pro') return <span className="up-current up-included">已包含在 Ultra</span>;
    const label = current === 'pro' && plan === 'ultra' ? '升級 Ultra' : `在 App 訂閱 ${plan === 'pro' ? 'Pro' : 'Ultra'}`;
    return (
      <button className={`up-button${plan === 'ultra' ? ' up-button-strong' : ''}`} onClick={toHowTo}>
        <Smartphone size={16} />
        {label}
      </button>
    );
  }

  return (
    <section className="career-upgrade career-panel" aria-labelledby="upgrade-title">
      <header className="up-head">
        <div>
          <h1 id="upgrade-title">{paid ? '你的方案' : '選擇適合你的方案'}</h1>
        </div>
        <fieldset className="up-billing">
          <legend className="career-sr-only">付款週期</legend>
          {BILLING.map((item) => (
            <button key={item.id} type="button" aria-pressed={billing === item.id} onClick={() => setBilling(item.id)}>
              {item.label}
              {item.id === 'year' && <span>省 {YEAR_SAVING}%</span>}
            </button>
          ))}
        </fieldset>
      </header>

      <div className="up-plans">
        {PLANS.map((plan) => (
          <article
            key={plan.id}
            className="up-plan"
            data-plan={plan.id}
            data-current={plan.id === current || undefined}
            aria-labelledby={`plan-${plan.id}`}
          >
            {plan.id === 'ultra' && !paid && <span className="up-flag">AI 履歷額度最多</span>}
            <h2 id={`plan-${plan.id}`}>{plan.name}</h2>
            <p className="up-fit">{plan.fit}</p>
            <Price prices={plan.prices} billing={billing} />
            {action(plan.id)}
            <ul>
              {plan.perks.map((perk) => (
                <li key={perk}><Check size={16} aria-hidden="true" />{perk}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      <section className="up-how" id={HOW_TO_ID} aria-labelledby="upgrade-how-title">
        <div className="up-how-copy">
          <h2 id="upgrade-how-title">{paid ? '在 App 管理訂閱' : '如何訂閱'}</h2>
          <ol>
            <li><strong>下載不幹了 App</strong><span>掃右邊的 QR code，或點連結前往商店。</span></li>
            <li><strong>用同一個帳號登入</strong><span>{email ? `目前網頁帳號：${email}` : '登入方式要和網頁一樣，例如都用 Apple 登入。'}</span></li>
            <li><strong>選方案並付款</strong><span>付款完成後，回到這頁按「重新確認」。</span></li>
          </ol>
          {status === 'guest' && (
            <button className="up-button up-button-strong up-login" onClick={onLogin}>先登入網頁帳號</button>
          )}
        </div>
        <div className="up-qr">
          <a href="https://apps.apple.com/tw/app/id6808796981" target="_blank" rel="noopener noreferrer">
            <Image src="/career/qr/ios.svg" width={112} height={112} alt="掃描 QR code，前往 App Store 下載不幹了" unoptimized />
            <strong>iPhone／iPad</strong>
            <span>App Store ↗</span>
          </a>
          <a href="/android-testing" target="_blank" rel="noopener noreferrer">
            <Image src="/career/qr/android.svg" width={112} height={112} alt="掃描 QR code，開啟 Android 下載教學" unoptimized />
            <strong>Android</strong>
            <span>下載步驟 ↗</span>
          </a>
        </div>
        <div className="up-confirm" aria-live="polite">
          {paid ? (
            <>
              <p>已確認 {status === 'ultra' ? 'Ultra' : 'Pro'}，推薦清單與完整技能分析已解鎖。</p>
              <button className="up-button" onClick={onRecommendations}>查看推薦職缺</button>
            </>
          ) : status === 'guest' ? (
            <p>方案價格與付款資訊以 App 內顯示為準。</p>
          ) : (
            <>
              <p role={status === 'error' ? 'alert' : undefined}>
                {status === 'error'
                  ? '暫時無法確認訂閱，這不代表你的方案已失效，請稍後重試。'
                  : status === 'free'
                    ? '還沒查到這個帳號的訂閱。已經付款的話，請在 App 確認登入帳號並恢復購買。'
                    : '正在確認訂閱狀態…'}
              </p>
              <button className="up-button" disabled={status === 'checking'} onClick={onRefresh}>
                <RefreshCw size={15} />
                已在 App 訂閱，重新確認
              </button>
            </>
          )}
        </div>
      </section>

      <details className="up-compare">
        <summary>
          比較所有功能
          <ChevronDown size={18} aria-hidden="true" />
        </summary>
        <table>
          <caption className="career-sr-only">三種方案的功能比較</caption>
          <thead>
            <tr>
              <td><span className="career-sr-only">功能</span></td>
              <th scope="col">免費版</th>
              <th scope="col">Pro</th>
              <th scope="col">Ultra</th>
            </tr>
          </thead>
          {FEATURE_GROUPS.map((group) => (
            <tbody key={group.title}>
              <tr className="up-group">
                <th scope="rowgroup" colSpan={4}>{group.title}</th>
              </tr>
              {group.rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}{row.note && <small>{row.note}</small>}</th>
                  {row.cells.map((cell, index) => <td key={index}><Cell value={cell} /></td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </details>
    </section>
  );
}
