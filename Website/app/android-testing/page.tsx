/* Static export uses document navigation; the production RSC router is unavailable. */
/* oxlint-disable nextjs/no-html-link-for-pages */
import type { Metadata } from 'next';
import Image from 'next/image';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';

export const metadata: Metadata = {
  title: 'Android 下載圖解教學｜不幹了',
  description:
    '加入 Google Group、成為測試人員，再從 Google Play 安裝不幹了。Android 封閉測試三步驟圖解。',
  alternates: { canonical: 'https://www.buganle.com/android-testing' },
  openGraph: {
    title: 'Android 下載圖解教學｜不幹了',
    description: '三個步驟，加入不幹了 Android 封閉測試。',
    url: 'https://www.buganle.com/android-testing',
  },
};

const steps = [
  {
    title: '加入測試群組',
    image: 'group',
    text: '登入你在 Android 手機 Play 商店使用的 Google 帳號，開啟群組頁面，點選「加入群組」。若出現加入設定，確認後完成加入。',
    label: '加入 Google Group',
    url: 'https://groups.google.com/g/buganle-android-testing',
    note: '群組用來確認你的測試資格，不需要發文。',
  },
  {
    title: '成為測試人員',
    image: 'join',
    text: '加入群組後，使用同一個 Google 帳號開啟測試頁面，點選「成為測試人員」。看到已成為測試人員的提示，就可以前往安裝。',
    label: '前往測試頁面',
    url: 'https://play.google.com/apps/testing/com.cpcap.buganle',
    note: '只加入 Google Group 還不算參與測試，這一步也要完成。',
  },
  {
    title: '從 Play 商店安裝',
    image: 'install',
    text: '在 Android 手機開啟下載連結，確認 Play 商店使用相同帳號，再點選「安裝」。安裝完成後，就能開啟不幹了探索工作機會。',
    label: '前往 Google Play',
    url: 'https://play.google.com/store/apps/details?id=com.cpcap.buganle',
    note: '之後直接透過 Play 商店更新即可，不必重新加入群組或測試。',
  },
];

export default function AndroidTesting() {
  return (
    <div className="android-guide product-content">
      <header className="site-header">
        <div className="site-header-inner">
          <a href="/" className="wordmark" aria-label="不幹了首頁">
            <Image
              src="/brand/app-icon.png"
              alt=""
              width={44}
              height={44}
              unoptimized
            />
            不幹了
          </a>
          <a href="/" className="header-link">
            <ArrowLeft size={18} /> 回到首頁
          </a>
        </div>
      </header>
      <main className="content-wrap" id="main">
        <div className="guide-intro">
          <h1>Android 下載教學</h1>
        </div>
        <ol className="guide-steps">
          {steps.map((step, index) => (
            <li key={step.image}>
              <div className="guide-step-copy">
                <h2>{step.title}</h2>
                <p>{step.text}</p>
                <a
                  className="guide-button"
                  href={step.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {step.label}
                  <ArrowUpRight size={20} />
                </a>
                <p className="guide-caption">{step.note}</p>
              </div>
              <Image
                src={`/guides/android/${step.image}.${index === 0 ? 'png' : 'svg'}`}
                alt={`${step.title}${index === 0 ? '畫面' : '示意'}：點選「${index === 0 ? '加入群組' : index === 1 ? '成為測試人員' : '安裝'}」按鈕`}
                width={index === 0 ? 1632 : 800}
                height={index === 0 ? 770 : 620}
                unoptimized
              />
            </li>
          ))}
        </ol>
        <section className="guide-faq" aria-labelledby="help-heading">
          <h2 id="help-heading">卡住了？先看這裡。</h2>
          <details>
            <summary>顯示無法加入測試或找不到 App</summary>
            <p>
              先確認已加入群組並成為測試人員，且瀏覽器與 Play 商店使用同一個
              Google
              帳號。權限更新可能需要一段時間，請稍後重試；封閉測試期間請使用本頁連結，不必在商店搜尋。
            </p>
          </details>
          <details>
            <summary>手機有多個 Google 帳號</summary>
            <p>
              在 Play
              商店點右上角的帳號頭像，切換到加入群組及測試時使用的帳號。瀏覽器右上角也要確認是同一個帳號。
            </p>
          </details>
          <details>
            <summary>以前已經加入內部測試</summary>
            <p>請先退出內部測試，再透過本頁第二步加入封閉測試。</p>
          </details>
          <details>
            <summary>顯示所在國家或地區無法使用</summary>
            <p>
              這次測試開放 Google Play 帳號地區為台灣的使用者。判定依據是 Play
              帳號地區，而不只是你目前所在的位置。
            </p>
          </details>
          <p>
            需要協助或想分享測試心得？
            <a href="mailto:admin@buganle.com">來信 admin@buganle.com</a>
          </p>
        </section>
      </main>
      <footer className="page-footer content-wrap">
        <a href="/">不幹了 · 回到首頁</a>
        <a href="/privacy">隱私政策</a>
      </footer>
    </div>
  );
}
