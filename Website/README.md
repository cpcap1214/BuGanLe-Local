# 不幹了官方網站

正式網址：https://www.buganle.com

首頁以「別再一間一間／找工作了」為主標，深藍漸層主視覺搭配真實 App 截圖，呈現外商、科技業官方職缺的彙整與推薦。全站共用 `app/globals.css` 的設計 token（`--ink`、`--blue`、`--mist`、`--line` 等）：鈷藍為主要行動色、深藍為重量色，圓角面板與膠囊按鈕，標題下不放副標題。首頁依序為主視覺、收錄規模、功能導覽（01 找職缺、02 推薦、03 適配度檢查、04 AI 改履歷、05 批量客製、06 AI 代投）、方案、職缺總表、FAQ 與下載區。方案內容來自 `lib/career/plans.ts`，與網頁版方案頁共用。右上角、主標下方與頁尾提供 `/app/` 網頁版入口，並保留 App 下載、Android 教學、Docs、影片與法律連結。

## 本機執行

需要 Node.js 22.13 以上（建議 24）。

```sh
npm ci
npm run dev
```

## 驗證與部署

```sh
npm run lint
npx tsc --noEmit
vercel pull --yes --environment=production
vercel build --prod
node scripts/prepare-vercel-output.mjs
vercel deploy --prebuilt --prod --yes
```

完整網頁版正式建置需設定 `RESUME_ENABLED=1`、
`RESUME_API_URL=https://resume-api-production-c24f.up.railway.app`；兩個值已設定於 Vercel production。
履歷 API 部署於 Railway 的 `resume-api`，使用獨立的 Supabase `resume_backend` 角色及驗證 TLS。
公開連線設定不含資料庫或 AI 金鑰。批次履歷功能與驗證方式見 `docs/resume-batch.md`。

使用 React / Vinext 靜態輸出，部署內容僅為 `dist/client/`。`vercel.json` 已指定輸出路徑與基本安全標頭。Vercel 專案必須以 `Website` 為根目錄。

部署建置須保留完整儲存庫：網站引用 `../supabase/functions/_shared/` 的共用模組，直接從 `Website` 上傳原始碼讓雲端建置會缺少這些檔案。上述流程在本機完整專案建置，調整首頁路由後只上傳靜態輸出。

## 維護

- `app/page.tsx`：文案、頁面結構、下載連結與互動。
- `app/globals.css`：響應式樣式、品牌色與裝置展示。
- `app/layout.tsx`：繁體中文語系、搜尋摘要與網頁標題。
- 首頁與功能展示使用 `public/showcase/` 的真實 App 畫面：2026-10-18 從 iPhone 18 Pro 模擬器擷取五張截圖與一段約 22 秒的操作影片。素材紀錄位於 `design-qa/taste-rebuild/media-manifest.json`，不代表即時職缺數量。
- 影片以靜音播放，提供暫停控制，離開可視區域會停止播放；減少動態效果時先顯示靜態畫面，停用 JavaScript 時保留原生影片控制。
- 介面與履歷（預覽及 PDF）的中文字型都使用 Noto Sans TC 可變字型（來源 `public/fonts/resume/NotoSansTC.ttf`）切出的 WOFF2 子集（`public/fonts/career/`），支援 100–900 字重及 20,745 個 Unicode 字元，瀏覽器只下載實際用到的子集。`Career Sans` 與 `Resume Noto Sans TC` 兩個 CSS 字型家族共用同一批檔案；由 `scripts/subset-career-font.py` 產生，`scripts/check-career-font.py` 驗證。授權位於 `public/brand/OFL-NotoSansTC.txt`。
- 正式 App Store 連結：https://apps.apple.com/tw/app/id6808796981；集中於 `app/page.tsx` 的 `APP_STORE` 常數。
- 網站保留既有 Vercel Analytics；此次設計修改未新增追蹤工具。靜態輸出不包含資料庫或任何金鑰。
- `components/ui` 是產生器提供的元件庫；FAQ 使用原生 details，求職階段切換支援滑鼠與鍵盤方向鍵/Home/End。lint 檢查應用程式、設定及既有 accordion 元件，不包含其他未使用的上游元件。
- 內部頁面使用原生連結進行整頁導覽。Vinext 1.0.0-beta.5 的正式靜態輸出中，`next/link` 會呼叫未提供的 RSC 導覽／預載函式，造成 Android 教學無法開啟；兩個頁面僅停用要求使用 `next/link` 的 lint 規則，其餘檢查保留。

## 依賴套件注意事項

2026-09-04 的 npm audit 仍回報產生器上游套件警示（包含伺服器函式、影像解析與開發伺服器相關套件）。本次交付是純靜態 HTML/CSS/JavaScript，不部署 RSC 伺服器、影像解析器、開發伺服器或 Server Actions；不應將這份專案直接改成動態伺服器對外開放。若未來要新增伺服器功能，須先更新依賴並重新審核。未執行會廣泛改動依賴的 `npm audit fix --force`。

## 實習指南 Docs

Docusaurus 專案位於 `docs-site/`，正式路徑為 `/docs/`。目前不含文章，首頁在 `docs-site/src/pages/index.jsx`。目前暫停 docs plugin，避免空文章目錄造成建置失敗。未來新增 Markdown 文章後，將設定中的 `docs: false` 改回 `docs: { routeBasePath: '/', sidebarPath: './sidebars.js' }`，側邊目錄會自動產生；文章請使用非根路徑的 slug，保留 `/docs/` 作為首頁。

第一次開發請執行 `npm --prefix docs-site ci`，再執行 `npm run docs:dev`。Docs 開發伺服器與官網分開啟動。

`npm run build` 會先建置官網，再依 Docs lockfile 安裝依賴、建置指南並複製到 `dist/client/docs/`；既有 Vercel 專案可一併部署。`npm run docs:build` 可單獨更新 Docs 輸出。請勿手動編輯產生的 build 或 dist 目錄。

## 2027 招募總表

- `/internships/2027/`：實習總表。
- `/new-grad/2027/`：台灣 New Grad 新鮮人總表，包含校園招募、Graduate Program 與另標資格的研發替代役。
- 兩頁共用 `components/opportunities/opportunity-directory.tsx`，保留各自的資料與同步篩選規則。
- 新鮮人頁面從 `lib/new-grad/2027.json` 顯示初始資料，再以既有公開 `browse_jobs` 更新；收錄規則與來源限制見 `docs/new-grad/2027-verification.md`。
- 同步測試：`node --test tests/internship-sync.test.ts tests/new-grad-sync.test.ts`（Node.js 24）。
