# 期末書面報告

[查看完整報告 PDF](BuGanLe_final_report.pdf) · [返回專案首頁](../README.md)

PDF 共 22 頁（課程上限），章節架構依照老師的期末報告範例。首頁的展示影片連結（`main.tex` 的 `\videolink`）與第 4、5 節的分工、個人心得以紅字【待補】標示，交出前請替換並重新編譯，確認仍在 22 頁以內。

## 檔案

| 路徑 | 內容 |
|---|---|
| `main.tex`、`format.tex` | 主檔、首頁與排版設定 |
| `sections/` | 系統功能、刪除策略、正規化、前端設計與前後端整合、NoSQL、資料來源、SQL、分析、索引、交易與併行控制、分工與心得 |
| `figures/` | ER Diagram 與 relational schema 的圖形原始碼 |
| `images/` | 附錄中的 Windows 部署與操作截圖 |
| `dictionaries/` | 十五張核心表的資料字典 |
| `sql/` | 資料表 DDL、查詢範例，以及第 3.3 節的分析指令 `analysis.sql` |
| `tools/` | 分析執行（`run_analyses.py`）、推薦索引與收藏清單索引比較；`measure_rewrite.py`、`measure_reverse_with_primary_key.py` 是先前版本的補充比較，報告已不引用 |
| `evidence/` | 生成資料摘要、分析結果（含 A3 兩種寫法的五次計時）、索引量測與執行計畫 |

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

正式 PDF 的中文使用思源宋體（Source Han Serif TC，免費、開放授權）。編譯時會優先使用電腦上的思源宋體；沒有時依序改用新細明體、PMingLiU 或 Mac 的 Word 字型，最後是儲存庫內附有授權說明的 Noto Sans TC。不同字型可能改變換行與頁數，要維持相同版面請先安裝思源宋體繁中版。此處不附字型檔。

## 重跑分析與效能比較

先依專案首頁啟動 Docker 服務並執行 `scripts/generate_synthetic_data.py` 生成使用者資料，再於專案根目錄執行：

```sh
./scripts/compose.sh exec -T -e ANALYSIS_SQL="$(cat report/sql/analysis.sql)" app python - < report/tools/run_analyses.py > report/evidence/analyses.json
./scripts/compose.sh exec -T app python - < report/tools/measure_recommendation_indexes.py
./scripts/compose.sh exec -T app python - < report/tools/measure_preference_index.py > report/evidence/preference-index-comparison.json
```

程式會輸出 JSON，包含分析結果、五次執行時間、查詢計畫與結果一致性。全部推薦的無索引版本每次可能需要數十秒。索引比較使用 TEMP 副本，不移除應用程式使用中的索引。新測量的時間會隨硬體、資料與快取狀態改變，`evidence/` 保存報告採用的量測結果。

`sql/` 中含有寫入操作的教學範例，請依要驗證的功能分段執行。
