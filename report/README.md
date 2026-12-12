# 期末書面報告

[查看完整報告 PDF](BuGanLe_final_report.pdf) · [返回專案首頁](../README.md)

PDF 共 20 頁，首頁附有公開 GitHub 專案連結。同學可以直接閱讀 PDF，或編輯 LaTeX 原始檔。

## 檔案

| 路徑 | 內容 |
|---|---|
| `main.tex`、`format.tex` | 主檔、首頁與排版設定 |
| `sections/` | 系統功能、正規化、SQL、NoSQL、索引與成果等章節 |
| `figures/` | ER Diagram 與 relational schema 的圖形原始碼 |
| `dictionaries/` | 十五張核心表的資料字典 |
| `sql/` | 資料表 DDL 與查詢範例 |
| `tools/` | 推薦索引、SQL 改寫、保留主鍵的反向索引比較及查詢計畫檢查程式 |
| `evidence/` | 三組實際效能量測、執行計畫、結果一致性及交付 PDF 的檢查紀錄 |

## 修改並產生 PDF

先安裝 [Tectonic](https://tectonic-typesetting.github.io/)。macOS 可以使用 Homebrew：

```sh
brew install tectonic
```

在專案根目錄執行：

```sh
./report/build.sh
```

產生的檔案是 `report/BuGanLe_final_report.pdf`。第一次編譯需要網路下載 TeX 套件，無須啟動網站或資料庫。安裝完整 TeX Live／MiKTeX 的電腦，也可以在 `report/` 執行兩次 `xelatex -interaction=nonstopmode main.tex`。

正式 PDF 使用新細明體。編譯時會優先使用電腦上的新細明體、PMingLiU 或 Mac 的 Word 字型，沒有時改用儲存庫內附有授權說明的 Noto Sans TC。不同字型可能改變換行與頁數，要維持相同版面請安裝新細明體。此處不附 Microsoft 字型檔。

## 重跑效能比較

先依專案首頁啟動 Docker 服務，再於專案根目錄執行：

```sh
./scripts/compose.sh exec -T app python - < report/tools/measure_recommendation_indexes.py
./scripts/compose.sh exec -T app python - < report/tools/measure_rewrite.py
./scripts/compose.sh exec -T app python - < report/tools/measure_reverse_with_primary_key.py
```

程式會輸出 JSON，包含五次執行時間、查詢計畫與結果一致性。全部推薦的無索引版本每次可能需要數十秒，整組約需數分鐘。索引比較使用 TEMP 副本，查詢改寫以唯讀 SQL 比較，均不移除應用程式使用中的索引。新測量的時間會隨硬體、資料與快取狀態改變，`evidence/` 保存報告採用的量測結果。

`sql/` 中含有寫入操作的教學範例，請依要驗證的功能分段執行。
