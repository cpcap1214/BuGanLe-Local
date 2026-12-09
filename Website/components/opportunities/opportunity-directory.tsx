'use client';
/* oxlint-disable nextjs/no-html-link-for-pages */
import Image from 'next/image';
import { Search, ArrowUpRight, ArrowRight, X } from 'lucide-react';
import { useSyncExternalStore, useState, useEffect } from 'react';
import type { Opportunity, OpportunityJob } from '@/lib/opportunities/types';
import { companyNames } from '@/lib/internships/companies';
import { PUBLIC_KEY, SUPABASE_URL } from '@/lib/career/api';

const subscribe = (callback: () => void) => {
  const timer = setInterval(callback, 60000);
  return () => clearInterval(timer);
};
const getToday = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
const companyLogos: Record<string, string> = {
  BlackRock: 'blackrock.svg',
  'ASM International': 'asm-international.png',
  Citi: 'citi.png',
  Deloitte: 'deloitte.png',
  'EY 安永': 'ey.png',
  'Goldman Sachs': 'goldman-sachs.png',
  Google: 'google.png',
  'HSBC 滙豐': 'hsbc.png',
  Micron: 'micron.png',
  NVIDIA: 'nvidia.png',
  NXP: 'nxp.png',
  'P&G': 'pg.png',
  國泰人壽: 'cathay.svg',
  綠藤生機: 'greenvines.png',
  長榮航空: 'eva.svg',
};
function CompanyLogo({
  company,
  companyId,
}: {
  company: string;
  companyId?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = companyLogos[company]
    ? `/internship-logos/${companyLogos[company]}`
    : companyId
      ? `${SUPABASE_URL}/storage/v1/object/public/company-logos/${encodeURIComponent(companyId)}.png`
      : '';
  return (
    <span
      className={`intern-company-logo${company === '綠藤生機' ? ' intern-logo-dark' : ''}`}
    >
      {src && !failed ? (
        <Image
          src={src}
          alt={`${company} logo`}
          width={52}
          height={36}
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <span aria-label={company}>{company.slice(0, 2)}</span>
      )}
    </span>
  );
}
const categories = ['全部', '科技與工程', '金融與顧問', '商業與營運'];
type Props = {
  initialEntries: Opportunity[];
  checkedAt: string;
  kind: 'internship' | 'new-grad';
  loadJobs: (
    signal: AbortSignal,
    config: { url: string; key: string },
  ) => Promise<OpportunityJob[]>;
  mergeEntries: (
    seeds: Opportunity[],
    jobs: OpportunityJob[],
  ) => Promise<Opportunity[]>;
  entryHref: (entry: Opportunity) => string;
};
export default function OpportunityDirectory({
  initialEntries,
  checkedAt,
  kind,
  loadJobs,
  mergeEntries,
  entryHref,
}: Props) {
  const isGrad = kind === 'new-grad';
  const noun = isGrad ? '職缺' : '實習';
  const [entries, setEntries] = useState(initialEntries);
  const [syncStatus, setSyncStatus] = useState('正在同步 App 職缺…');
  useEffect(() => {
    let live = true;
    let request: AbortController | null = null;
    async function refresh() {
      if (request || document.visibilityState === 'hidden') return;
      const controller = new AbortController();
      request = controller;
      const timeout = setTimeout(() => controller.abort(), 20000);
      try {
        const jobs = await loadJobs(controller.signal, {
          url: SUPABASE_URL,
          key: PUBLIC_KEY,
        });
        const next = await mergeEntries(initialEntries, jobs);
        if (live) {
          setEntries(next);
          setSyncStatus(
            `已同步 App · ${new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())}`,
          );
        }
      } catch {
        if (live) setSyncStatus('同步暫時失敗，顯示上次資料');
      } finally {
        clearTimeout(timeout);
        request = null;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 300000);
    const resume = () => void refresh();
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      live = false;
      request?.abort();
      clearInterval(timer);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [initialEntries, loadJobs, mergeEntries]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('全部');
  const today = useSyncExternalStore(subscribe, getToday, () => checkedAt);
  const shown = entries.filter(
    (e) =>
      (category === '全部' || e.category === category) &&
      `${companyNames(e.company).join(' ')} ${e.company} ${e.title} ${e.location}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const groups = [...new Set(shown.map((e) => e.company))]
    .sort((a, b) =>
      companyNames(a)[0].localeCompare(companyNames(b)[0], 'en', {
        sensitivity: 'base',
      }),
    )
    .map((company) => ({
      company,
      entries: shown.filter((e) => e.company === company),
    }));
  return (
    <div className="intern-directory">
      <header className="site-header">
        <div className="site-header-inner">
          <a href="/" className="wordmark" aria-label="不幹了首頁">
            <Image
              src="/brand/app-icon.png"
              width={44}
              height={44}
              alt=""
              unoptimized
            />
            不幹了
          </a>
          <nav aria-label="主要導覽">
            <a
              href="/internships/2027/"
              aria-current={!isGrad ? 'page' : undefined}
            >
              2027 實習
            </a>
            <a
              href="/new-grad/2027/"
              aria-current={isGrad ? 'page' : undefined}
            >
              2027 New Grad
            </a>
            <a href="/app/">探索職缺</a>
          </nav>
          <a href="/app/" className="header-action">
            開啟網頁版 <ArrowUpRight size={18} />
          </a>
        </div>
      </header>
      <main className="intern-content" id="main">
        <nav className="opportunity-switch" aria-label="2027 招募類型">
          <a
            href="/internships/2027/"
            aria-current={!isGrad ? 'page' : undefined}
          >
            實習 Internships
          </a>
          <a href="/new-grad/2027/" aria-current={isGrad ? 'page' : undefined}>
            新鮮人 New Grad
          </a>
        </nav>
        <section className="intern-heading" aria-labelledby="intern-title">
          <h1 id="intern-title">
            {isGrad ? '2027 台灣 New Grad 新鮮人職缺' : '2027 台灣實習'}
          </h1>
          <dl className="intern-stats">
            <div>
              <dt>公司</dt>
              <dd>{new Set(entries.map((e) => e.company)).size}</dd>
            </div>
            <div>
              <dt>{noun}</dt>
              <dd>{entries.length}</dd>
            </div>
          </dl>
        </section>
        <aside
          className="intern-app-callout"
          aria-labelledby="intern-app-title"
        >
          <div className="intern-app-message">
            <Image
              className="intern-app-icon"
              src="/brand/app-icon.png"
              alt=""
              width={56}
              height={56}
              unoptimized
            />
            <div>
              <h2 id="intern-app-title">
                不想每天看職缺網站？<span>下載不幹了！</span>
              </h2>
            </div>
          </div>
          <div className="intern-app-badges">
            <a
              className="store-badge"
              href="https://apps.apple.com/tw/app/id6808796981"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="在 App Store 下載不幹了（開啟新分頁）"
            >
              <Image
                src="/badges/app-store.svg"
                alt="在 App Store 下載"
                width={131}
                height={48}
                unoptimized
              />
            </a>
            <a
              className="store-badge google-play-badge"
              href="/android-testing"
              aria-label="Android 下載教學，透過 Google Play 安裝不幹了"
            >
              <Image
                src="/badges/google-play.png"
                alt="立即下載 Google Play"
                width={186}
                height={72}
                unoptimized
              />
            </a>
          </div>
        </aside>
        <div className="intern-toolbar">
          <label className="intern-search">
            <Search size={20} aria-hidden="true" />
            <span className="intern-sr">搜尋公司、職缺或地點</span>
            <input
              type="search"
              placeholder="搜尋公司、職缺或地點"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button aria-label="清除搜尋" onClick={() => setQuery('')}>
                <X size={18} />
              </button>
            )}
          </label>
          <div className="intern-categories" aria-label="職務類別">
            {categories.map((c) => (
              <button
                key={c}
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>
        <div className="intern-results-heading">
          <h2>
            {isGrad ? '新鮮人機會' : '實習機會'}{' '}
            <span aria-live="polite">{shown.length}</span>
          </h2>
          <span className="intern-sync">{syncStatus}</span>
        </div>
        <div className="intern-groups">
          {groups.map(({ company, entries }, index) => (
            <section
              className="intern-company-group"
              key={company}
              aria-labelledby={`company-group-${index}`}
            >
              <header className="intern-group-heading">
                <CompanyLogo
                  company={company}
                  companyId={entries[0].companyId}
                />
                <h2 id={`company-group-${index}`}>
                  <a
                    href={entries[0].programUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span className="intern-company-names">
                      <span lang="en">{companyNames(company)[0]}</span>
                      {companyNames(company)[1] && (
                        <span className="intern-company-name-zh" lang="zh-TW">
                          {companyNames(company)[1]}
                        </span>
                      )}
                    </span>
                    <ArrowUpRight size={15} />
                  </a>
                </h2>
                <span>
                  {entries.length} 筆{noun}
                </span>
              </header>
              {entries.map((e) => (
                <article className="intern-row" key={e.id}>
                  <div className="intern-role-content">
                    <h3>
                      <a href={entryHref(e)}>
                        {e.title
                          .replace(
                            '(Taiwan) Campus Recruiting -2027 P&G Internship Program -',
                            '2027 P&G Internship — ',
                          )
                          .replace(
                            '實習生 - 2027忙季實習 - 審計服務 - 審計與確信諮詢服務',
                            '2027 忙季實習｜審計與確信諮詢',
                          )}
                      </a>
                    </h3>
                    <div className="intern-row-meta">
                      <span>{e.location}</span>
                      {e.method !== '一般申請' && (
                        <span className="intern-restriction">{e.method}</span>
                      )}
                    </div>
                  </div>
                  <div className="intern-row-action">
                    {e.deadline && (
                      <span className="intern-deadline">
                        {e.deadline < today
                          ? '已截止'
                          : `${e.deadline.slice(5).replace('-', '/')} 截止`}
                      </span>
                    )}
                    <a
                      className="intern-open"
                      href={entryHref(e)}
                      aria-label={`查看／申請 ${e.company} ${e.title}`}
                    >
                      查看／申請 <ArrowRight size={16} />
                    </a>
                  </div>
                </article>
              ))}
            </section>
          ))}
          {!shown.length && (
            <div className="intern-empty">
              <h3>還沒找到符合的{noun}</h3>
              <p>換個關鍵字，或看看其他類別。</p>
              <button
                onClick={() => {
                  setQuery('');
                  setCategory('全部');
                }}
              >
                清除篩選
              </button>
            </div>
          )}
        </div>
        <p className="intern-disclaimer">
          {isGrad
            ? '收錄有明確 2027 招募或畢業資格的台灣新鮮人機會，包含另標資格的研發替代役。'
            : '收錄已確認的 2027 實習。'}
          尚非全台完整名單，招募狀態與申請資格以企業官網為準。
        </p>
      </main>
      <footer className="intern-bottom">
        <a href="/">不幹了</a>
        <a href="/app/">
          探索更多職缺 <ArrowRight size={16} />
        </a>
      </footer>
    </div>
  );
}
