# 備份與還原

課程繳交用的資料庫備份是 `database/buganle_postgres.dump`，內容與還原方式見 [README](../README.md#資料庫備份檔課程繳交)。以下的 `./backup.sh` 用於保存自己操作產生的本機資料。

`./backup.sh` 暫停本機 app，備份 PostgreSQL、MongoDB 及履歷資料卷，再重新啟動 app 並等待健康檢查。備份位置是 `backups/日期時間/`。

| 檔案 | 內容 |
|---|---|
| postgres.dump | 職缺、帳號、session、偏好、方案與 outbox |
| mongo.archive.gz | 本機事件與索引 |
| resume-data.tar.gz | 原履歷服務 SQLite、額度與工作成果 |
| data-manifest.json | 真實資料來源摘要 |

這種備份可能包含自己輸入的私人資料（履歷、AI 設定以外的帳號資料），所以放在 `backups/`，不會進入版本控制。`.env` 也不打包；請自行妥善保存 AI 設定。

## 還原

以下會以選定備份取代本機資料。只在這份本機專案執行，先備份目前資料。

```sh
./scripts/compose.sh stop app
./scripts/compose.sh exec -T postgres pg_restore \
  -U buganle -d buganle --clean --if-exists --no-owner \
  < backups/日期時間/postgres.dump
./scripts/compose.sh exec -T mongo mongorestore --archive --gzip --drop \
  < backups/日期時間/mongo.archive.gz
./scripts/compose.sh run --rm --no-deps -T app sh -c \
  'find /app/resume-data -mindepth 1 -maxdepth 1 -exec rm -rf {} +; tar -C /app/resume-data -xzf -' \
  < backups/日期時間/resume-data.tar.gz
./scripts/compose.sh up --no-build -d --wait app
```

app 停止後 SQLite 不再寫入，備份同時包含其 WAL 檔案。原資料卷的目錄由 app 使用者擁有，還原也使用同一使用者。事件若有待傳送項目，worker 會繼續送出，MongoDB 的 unique event_id 避免重複。
