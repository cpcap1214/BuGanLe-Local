# 桌面本機版驗證

2026-12-05 至 2026-12-06，在本台 Apple Silicon Mac 的 Docker／Colima 環境驗證。原版前端已建置，實際以 Chrome 桌面瀏覽器操作；不以原先簡化版的瀏覽器測試結果代替這次驗證。

| 類別 | 通過檢查數 | 紀錄 |
|---|---:|---|
| 核心 HTTP、SQL、權限、併行、索引及 MongoDB outbox | 32 | api-verification.json |
| 原網站 API、履歷服務、實際 AI 與 PDF／批量 ZIP | 50 | full-site-api-verification.json |
| 原版桌面瀏覽器操作 | 14 | full-site-browser-verification.json |
| 獨立空資料卷、重啟與三種儲存備份還原 | 11 | full-site-persistence-verification.json |

原網站 API 的檢查包含三題設定資料、舊版本衝突、帳號與履歷隔離、真實職缺搜尋、收藏／隱藏、技能分析、公司追蹤、方案切換、經歷版本、履歷編輯、原 Chromium PDF 匯出、原職缺 Set，以及實際模型的單行改寫、適配度、兩種 PDF 匯入與批量客製 ZIP。

桌面瀏覽器實際走過首頁、原登入入口、本機註冊、三題設定、收藏、隱藏原因、隱藏列表、職缺詳情、履歷編輯與重新載入後的自動保存。沒有未捕捉的 JavaScript 錯誤、外部 runtime 請求或非預期 HTTP 錯誤。Free 使用者查詢完整技能分析時，原協定會先收到預期的 403，再取得免費預覽；此回應是已驗證的方案限制。

另對首頁、登入、AI 履歷、候補名單、實習、New Grad、Docs、隱私與條款執行桌面路由檢查，紀錄在 full-site-route-verification.json。五種履歷模板分別執行真實 PDF 產生與文字檢查，紀錄在 full-site-template-verification.json。

獨立測試 project `buganle-fullcheck` 從全新 volumes 初始化，建立獨立測試帳號、收藏與履歷；重啟後檢查，再備份並實際還原 PostgreSQL、MongoDB 和履歷 SQLite。測試用容器與 volumes 已清除。主專案的原始正式資料快照與三個展示帳號保留。

AI 驗證使用明確標示的測試履歷及 `.env` 中實際有效的 key，沒有使用假的成功回覆。測試後刪除測試帳號與其履歷，事件紀錄保留為本機實際操作來源。交付檔排除 `.env`、私人備份、資料卷與測試履歷內容。

原專案 144 份對照中的 React／CSS 檔案有 143 份一致，差異為 layout 移除外部分析追蹤。API、登入與分析適配位於其他模組。此對照用來確認介面來源，不代表雲端服務、付款或推薦排名與正式站相同。

2026-12-06 另以實際資料表核對索引使用。所有職缺按時間排序已補上 job_active_seen_idx，公司列表使用 job_active_company_seen_idx，技能反查使用 job_skill_reverse_idx。三項均由 EXPLAIN ANALYZE 確認，新增索引前後的三十筆列表結果一致。
