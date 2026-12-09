# 第 2 版官網驗證

日期：2026-10-05

## 視覺來源

- 使用者選定的第二張 AI 圖：`/Users/cpcap/.codex/generated_images/01a0fe26-8e31-7962-bb87-3a905a44306c/exec-42b16059-f39b-424c-817d-fab20d5a458a.png`，1435×1096。
- 實作：`design-qa/option2-desktop.png`，1435×1096，Codex 內建瀏覽器；CSS viewport 1435×1096，截圖為 1:1。
- 同畫布比較：`design-qa/option2-comparison.png`，左側來源、右側實作，無縮放拉伸。
- 手機：`design-qa/option2-mobile.png`，390px viewport；另檢查 320 與 768px。

## 比較歷程

1. 初版字重不足、主畫面比指定 viewport 多出 9px 高度。更新為 Noto Sans TC 900 的本機字型子集、微調文字位置，並依 viewport 扣除 header/footer 配置主畫面。
2. 重新擷取並同畫布比對：主標題兩行、左右雙欄、雙手機、上下兩個下载入口、精簡頁尾已完成。無阻擋使用的 P0/P1/P2 問題。

## 五項檢查

- 字體：Noto Sans TC 900 主標題與品牌字；其餘系統字型。沒有副標題、h2、h3 或說明段落。
- 間距：桌機對應選定版型，手機改為主標題在上、雙手機在下，320/390/768/1435px 均未橫向溢出。
- 顏色：CSS 主色 #0666f5，瀏覽器 computed style 已確認 rgb(6,102,245)。內建瀏覽器截圖顯示較偏紫，擷取色彩與 CSS 值有差異，未據此修改品牌色。
- 影像：使用原始 companies/recommendations 截圖及既有 Goldie 銀色手機框 PNG，完整載入。與 AI 圖的手機透視、文字內容不同是保留真實 UI 的刻意選擇；沒有以生成文字取代原始截圖。
- 文案：僅品牌、單一主標題、下載按鈕及必要法律/帳號連結；保留刪除帳號入口。

## 功能與檢查

- App Store 兩個連結均為 https://apps.apple.com/tw/app/id6808796981，target=_blank 並帶 noopener noreferrer。
- 回到首頁連結已點擊驗證。法律/帳號連結保留既有正式站網址。
- 所有圖片載入成功，DOM 沒有副標題或說明段落。
- 內建瀏覽器 console error：0。
- lint、TypeScript、production build 通過。
- 本機預覽 http://localhost:4173，未部署、commit 或 push。

## 後續細節

- P3：AI 設計稿的三維透視與本機銀色框略有差異；原始 App 截圖优先。
- 擷取色彩差異尚未定位，實際 CSS 色值已核對。

final result: passed


## 2026-10-05：依使用者回饋補齊 App 介紹

- 保留已選定首屏；使用者要求「介紹 app、豐富一點」，新增推薦/收藏/隱藏、三種探索方式、Pro 技能分析、使用流程及 FAQ。新增區域由原有藍白字體/圖片語言延伸，不再以整頁等同單張首屏設計稿判定。
- 功能文案核對 Mobile/README.md：近期為最近七天首次收錄有效職缺、CV 可選、技能分析為 Pro、應徵前往企業官網。
- 無裝飾性眉標，保留內容標題與必要功能說明；首屏不加副標題。
- 證據：design-qa/app-introduction-desktop.png、app-introduction-mobile.png。內建瀏覽器有 70% 縮放，已用 DOM 讀回 CSS 寬度，343/390/768/1440px 均無橫向溢位；不將原始截圖像素等同 CSS viewport。
- 已實際切換公司職缺、近期職缺、公司目錄；方向鍵切換及 aria-selected 同步正確，FAQ 已開啟驗證。
- 手機頁面檢視後修正品牌字換行；桌機主畫面增加最低高度，避免手機圖超出藍底。
- 原始 skills 截圖為延遲載入，捲到該區後正常顯示；所有圖片讀回皆載入成功。
- 無瀏覽器 error；lint、TypeScript、production build 通過。
- 未新增資料串接、部署、commit 或 push。

final result: passed
