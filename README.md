# 不幹了 BuGanLe｜本機課程版

沿用原網站的首頁、職缺頁、三題求職設定、求職偏好、履歷編輯器、適配度檢查與批量客製介面，以 Docker 在本機執行。這次交付以桌面瀏覽器操作為主，不包含 iOS／Android 原生 App。

![本機職缺頁面](docs/images/desktop.png)

## 期末書面報告

- [查看完整報告 PDF（20 頁，正文 11 pt）](report/BuGanLe_final_report.pdf)
- [報告原始檔、重建方式與效能比較](report/README.md)

報告首頁也附有本儲存庫連結。原始檔包含 LaTeX、ER 與 schema 圖、資料字典、SQL 與實測查詢計畫，方便組員一起修改。

## 本地部署

需要 Git、Docker Engine，以及 Docker Compose v2.24.0 以上。macOS 或 Windows 可以安裝 Docker Desktop，開啟後再執行下面的指令。Windows 建議在 WSL 2 的 Linux 終端機操作。使用 Docker Desktop 時不需要另外安裝 Python、Node.js、PostgreSQL 或 MongoDB。

### 1. 下載專案

```sh
git clone https://github.com/cpcap1214/BuGanLe-Local.git
cd BuGanLe-Local
```

### 2. 啟動服務

```sh
docker compose up --build -d --wait --wait-timeout 180
```

啟動完成後開啟 **http://localhost:4319**。也可以在 macOS／Linux 使用 `./start.sh`，腳本需要主機有 `python3`，會自動選擇 Docker 引擎。已有 Colima 的 Mac 也可以使用，腳本會在需要時啟動獨立的 `buganle` profile。

第一次需要網路下載容器、Python 套件與 PDF 用的 Chromium，建置可能需要幾分鐘。職缺資料、已建置前端、字型與公司圖示都已附上，啟動時會自動建立資料表、匯入公開快照及建立展示帳號，不需要 Supabase、Railway 或 PostHog key。

服務包括網站與 API、PostgreSQL、MongoDB。網站只綁定本機 `127.0.0.1:4319`，資料庫不開放主機連線。

### 3. 登入

| 展示帳號 | 角色 | 密碼 |
|---|---|---|
| student | 一般使用者 | BuganleLocal!2026 |
| student2 | 另一位一般使用者 | BuganleLocal!2026 |
| admin | 營運管理員 | BuganleLocal!2026 |

從原登入入口進入後，會導向清楚標示的「本機課程帳號」頁，也可以註冊自己的本機帳號。首次登入沿用原網站三題設定流程。

## AI 設定

AI 功能另外設定自己的 API key。在專案根目錄執行：

```sh
cp .env.example .env
```

打開 `.env` 填入：

```dotenv
RESUME_OPENAI_API_KEY=你的_API_key
RESUME_AI_MODEL=gpt-6-luna
```

修改後重新執行 `docker compose up -d --wait --wait-timeout 180`，Compose 會重建設定變更的容器，把金鑰交給後端。使用 Colima 腳本啟動時，改用 `./start.sh`。`.env` 已排除版本控制，請勿上傳自己的金鑰。

AI 會使用實際 API，包含單行改寫、整份改寫、履歷評估、職缺適配度、PDF 辨識與批量客製。需要網路、有效金鑰及供應商額度，沒有設定時仍可瀏覽職缺、管理收藏、編輯履歷及匯出 PDF。可從 `/api/resume/health` 查看是否已設定，回應不包含金鑰。

## 桌面操作

| 網址 | 用途 |
|---|---|
| `/` | 原網站首頁 |
| `/app/` | 搜尋、篩選、公司目錄、推薦、收藏、隱藏及求職偏好 |
| `/resume/` | 原履歷編輯器、五種模板、PDF 預覽與匯出、AI 改寫 |
| `/app/#view=batch` | 批量客製入口，亦可點頂部「批量生成履歷」 |
| `/internships/2027/`、`/new-grad/2027/` | 原精選職缺目錄與求職 Set |
| `/local-settings` | 本機 Free／Pro／Ultra 展示切換，不收款 |
| `/course-admin` | 額外課程管理介面：職缺維護、SQL／MongoDB 分析與索引實驗 |
| `/api/docs` | 本機核心 API 文件 |

Google／Apple 的正式 OAuth 與 App Store 付款需要外部服務設定。本機入口以本機帳號及展示方案取代，沒有模擬成功付款或冒用正式帳號。AI 代投在原產品是候補名單，本機同樣保存候補登記，沒有自動寄送申請。爬蟲排程、手機推播及原生 App 不在這次桌面交付範圍。

## 真實資料

隨附 2026-12-05 的正式公開資料快照：4,965 筆職缺、99 家公司、255 個技能、12 種職務、31,955 筆技能關聯、5,370 筆職務關聯與 5,672 筆地點。包含當時 active 職缺與官方來源網址，沒有複製正式帳號、私人履歷或付款資料。職缺狀態以來源公司的最新公告為準。

來源摘要與雜湊見 `data/manifest.json`、`data/SHA256SUMS`。展示帳號由安裝程序建立。

## 生成使用者資料（報告第 3.1 節）

求職者的帳號、偏好與行為無法取得真實資料，報告使用的 50,000 位使用者、1,559,881 筆收藏或隱藏、80,870 筆公司追蹤與約 756 萬筆 MongoDB 事件，由下列腳本以固定亂數種子生成。服務啟動後在專案根目錄執行（約 6 分鐘，MongoDB 約占 700 MB）：

```sh
./scripts/compose.sh exec -T app python - < scripts/generate_synthetic_data.py
```

生成的帳號以 `synth_` 開頭、密碼不公開，無法登入；事件帶有 `properties.synthetic` 標記。重跑會先刪除上一輪的生成資料再重建，不影響職缺與展示帳號。可用 `--users`、`--seed`、`--mean-interactions` 調整規模，例如在 `python -` 後加上 `--users 5000` 可以在 30 秒內生成較小的資料。生成規則見報告第 3.1 節，輸出摘要保存於 `report/evidence/synthetic-data.json`。

## 架構

- 原 React 網站：`Website/`，已建置的靜態前端：`web-dist/`，預設啟動不用安裝 Node.js。
- FastAPI 與參數化 SQL：`app/`，原履歷服務：`Website/resume-service/`。
- PostgreSQL：十五張核心關聯表，以及登入、outbox、原網站偏好與展示方案等支援表。
- SQLite：原履歷服務的本機儲存模式，保留文件、版本、工作佇列及匯出成果，使用獨立持久化 volume。
- MongoDB：本機行為事件，正式產品使用 PostHog，本機透過相同事件格式展示 NoSQL 查詢。
- 推薦沿用原專案評分、求職條件、回饋與多樣性函式，候選資料使用本機快照，無雲端向量檢索，因此排名不保證與正式站相同。

修改前端後執行 `./scripts/build-frontend.sh`，再執行 `./start.sh`。前端開發需要 Node.js 22.13 以上。原產品資料夾與部署均獨立保留。

## 資料庫備份檔（課程繳交）

[`database/buganle_postgres.dump`](database/buganle_postgres.dump)（35 MB，`pg_dump -Fc` 格式）是報告使用的完整 PostgreSQL 資料：99 家公司的 4,965 筆真實職缺與分類，以及 50,000 位生成使用者的職涯資料、1,559,881 筆收藏或隱藏與 80,870 筆追蹤，包含全部資料表、限制與索引。除了 3 個展示帳號，沒有任何真實使用者的資料；登入 session 不在備份內。

服務啟動後，在專案根目錄依序執行，就會以備份取代目前的 PostgreSQL 資料：

```sh
docker compose stop app
docker compose exec -T postgres pg_restore -U buganle -d buganle --clean --if-exists --no-owner < database/buganle_postgres.dump
docker compose up -d --wait app
```

MongoDB 的 756 萬筆行為事件約 700 MB，超過 GitHub 的檔案上限，所以不放進備份。需要時執行上一節的生成腳本重建：它會同時重建 PostgreSQL 的生成使用者與 MongoDB 事件，兩邊互相對應，但筆數可能和報告有些微差異。SHA-256：`8e308d2a2afa549547be4d888417da612f1576b2a78c712ea8390f1200d0f886`。

## 停止、重新啟動與備份

```sh
# 停止服務，保留資料卷
docker compose down

# 重新啟動，保留帳號、偏好與履歷
docker compose up -d --wait --wait-timeout 180

# 查看容器狀態與日誌
docker compose ps
docker compose logs --tail=100 app
```

使用 Colima 腳本啟動時，以上 `docker compose` 改為 `./scripts/compose.sh`。也可以用 `./stop.sh` 停止服務。PostgreSQL、MongoDB 與履歷 SQLite 分別保存在 Docker volume，重新啟動會保留資料。`docker compose down -v` 會連同本機資料一起刪除，重建前請先備份。

自己的本機資料（含履歷 SQLite）可以執行 `./backup.sh` 備份，還原步驟見 [備份還原](docs/BACKUP.md)。

## 常見問題

- **Docker 無法連線**：先開啟 Docker Desktop，確認 `docker info` 可以正常執行。
- **Compose 不認得 `env_file.required`**：執行 `docker compose version` 確認版本至少為 v2.24.0，舊版請先更新。
- **4319 已被使用**：在 `.env` 加上 `BUGANLE_PORT=4320` 後重新啟動，改開 http://localhost:4320。
- **等待健康檢查逾時**：先看 `docker compose ps` 與 `docker compose logs --tail=100 app`，確認首次資料匯入是否仍在進行，再重新執行啟動指令。
- **AI 無法執行**：確認 `.env` 已填自己的有效金鑰、模型可使用且帳戶有額度，修改後重新啟動。一般職缺操作與履歷編輯、PDF 匯出可先使用。

詳見 [展示流程](docs/DEMO.md)、[架構](docs/ARCHITECTURE.md)、[正式環境對照](docs/PRODUCTION_DIFFERENCES.md)、[備份還原](docs/BACKUP.md) 與 [驗證紀錄](docs/VALIDATION.md)。
