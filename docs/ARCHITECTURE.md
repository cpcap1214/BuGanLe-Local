# 本機版架構與資料設計

```mermaid
flowchart LR
  A[瀏覽器一] --> B[FastAPI 與靜態網頁]
  C[瀏覽器二] --> B
  B --> D[(PostgreSQL)]
  D --> E[event_outbox]
  E --> F[事件傳送 worker]
  F --> G[(MongoDB events)]
  G --> B
```

本機版在 `/Users/cpcap/BuGanLe-Local` 獨立開發，原產品 `/Users/cpcap/BuGanLe` 不受影響。Docker Compose 啟動應用程式、PostgreSQL 與 MongoDB 三個服務，僅公開 `127.0.0.1:4319`。首次建置需要網路下載映像及 Python 套件，職缺、登入及手動履歷操作使用本機資料；AI 功能使用 `.env` 的模型 API key。原生手機 App 不在這次交付範圍。

## 關聯式資料庫

`app/schema.sql` 是實際建表來源，共有十五個核心資料表：

- 帳號：user_account、user_role、career_profile。
- 職缺：company、job、job_location。
- 技能與職務：skill、occupation、job_skill、job_role。
- 個人多值資料：user_skill、user_target_role、preferred_city。
- 狀態：job_preference、company_follow。

另有 app_session、event_outbox、import_meta，以及 web_profile、web_evidence、local_plan、agent_waitlist 支援原網頁與本機部署。履歷使用原服務的 SQLite 本機儲存與獨立持久化 volume。主要 API 使用 psycopg 參數化 SQL，不使用 ORM。`app/queries.sql` 列出五項使用者功能、四項營運分析、一項 MongoDB 分析，以及版本檢查與索引實驗。

原產品在 PostgreSQL 以 JSONB、特徵陣列與快取儲存部分資料。本機版把實際來源中的公司、地點、技能與職務關係拆進核心模型，讓前端操作直接使用這份關聯設計。

## 真實資料快照

快照日期為 2026-12-05，匯入 4,965 筆當時有效職缺、99 家公司、255 個技能、12 種職務、31,955 筆職缺技能關聯、5,370 筆職缺職務關聯及 5,672 筆職缺地點。職缺與特徵均取自不幹了實際資料庫，沒有以重複複製職缺的方式擴大資料量。

`data/jobs.json.gz` 保存公開職缺，`data/features-*.json` 保存對應的實際分類 ID，`data/taxonomy.json` 為實際分類字典。沒有匯入正式帳號、履歷、裝置 token 或私人偏好。資料完整性摘要及 SHA-256 在 `data/manifest.json`、`data/SHA256SUMS`。

三個展示帳號由安裝流程建立，不代表正式使用者。本機 MongoDB 初始為空，操作發生後才產生紀錄。驗證產生的事件是真正呼叫本機 API 與操作畫面的紀錄，可與正式歷史資料分辨。

## 登入與權限

使用 PBKDF2-SHA256 雜湊密碼，session token 以隨機值產生，資料庫只保存 token 的 SHA-256。瀏覽器 cookie 設為 HttpOnly、SameSite=Lax，登入有效期一天，登出刪除伺服器 session。

一般使用者只能讀寫自己的偏好、個人資料與追蹤。管理 API 每次檢查 Admin 權限，隱藏導覽項目只負責介面呈現。寫入 API 檢查 Origin。資料庫不對主機公開連接埠。

## 推薦

職缺頁呼叫原 `recommendation.ts`、`job_search.ts`、`resume_recommendation.ts` 的轉譯版本，保留條件判斷、多軸評分、回饋調整、履歷訊號與公司多樣性。候選是本機真實快照，沒有雲端向量檢索；語意相似度未知時使用原函式的中性值，缺少的推論特徵使用未知值。預設查詢近七日，也能切換所有職缺。

`/course-admin` 保留另一套直接以 SQL 展示技能與職務比對的課程介面。原網頁的推薦使用上述原專案函式，不使用該簡化 SQL 分數。

## 原履歷引擎

`app/resume_bridge.py` 載入原履歷服務，僅將身分與方案邊界改接本機帳號。文件版本、任務佇列、額度、AI 改寫、適配度、PDF 匯入／匯出、五種模板、職缺 Set 與批量匯出沿用原服務。SQLite、工作成果與額度儲存在 `resume-data` volume，重啟後保留。AI key 只從伺服器環境讀取。

## 交易與併行

個人資料採 revision 條件 UPDATE，成功後才在同一 transaction 替換技能、目標職務與地點。兩個畫面使用相同 revision 儲存時，先成功者更新，後者收到 409，畫面保留輸入並提示重新載入。

收藏與隱藏使用 `(user_id,job_id)` 複合 PK、CHECK 與 UPSERT。取消收藏只刪除目前仍為 saved 的列。偏好更新與事件 outbox 同一 transaction 寫入，失敗時一起回滾。

下架把職缺改成 inactive，保留收藏歷史。官網快照不開放實體刪除，手動建立的職缺可由管理 API 刪除。公司與分類的 FK 採 RESTRICT，個人子表與職缺附屬關係依主資料 CASCADE。

## NoSQL 與事件傳送

正式產品使用 PostHog。本機版沿用 event、timestamp、person_id、properties 的事件格式，寫入本機 MongoDB，避免助教需要登入外部分析專案。

worker 從 PostgreSQL `FOR UPDATE SKIP LOCKED` 取得待處理事件，使用 event_id 對 MongoDB 做 `$setOnInsert` upsert，成功後標記 delivered_at。MongoDB 的 event_id 有 unique index，重送不增加重複文件。MongoDB 暫時無法使用時，主要操作仍可完成，事件留在 outbox 等待重試。

分析功能使用 MongoDB aggregate 依事件類型彙總實際次數與已登入使用者數。properties 僅保存操作需要的職缺、公司與狀態，不記錄密碼、履歷內容或搜尋自由文字。

## 索引實驗

管理頁的索引實驗將實際 job 複製到連線專屬 TEMP 表，先 ANALYZE，在同樣條件下測五次 `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)`，再建立公司與時間的 partial index，重測並逐列比對結果。實驗表 ON COMMIT DROP，不刪除日常操作使用的索引。計時顯示實際執行結果，沒有事先填入改善百分比。
