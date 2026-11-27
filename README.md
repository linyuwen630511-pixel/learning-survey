# 醫護教育與數位學習理論－學習經驗與需求調查

**Learning Experience and Needs Assessment**
匿名學習需求調查與質性分析平台｜教師後台：**質性研究資料管理與分析中心**

> **免費版：** 只使用 Firebase Spark 免費方案（Firestore＋Authentication）與 GitHub Pages，**不需付費、不需綁定信用卡**。

提供大學及研究所教師以匿名開放式問卷蒐集學生的學習經驗、困難、問題與需求，並在後台完成逐題彙整、開放式編碼、代碼本、類別／主題分析與研究資料匯出，作為教學實踐研究與課程改善之依據。

---

## 功能總覽

| 模組 | 內容 |
|---|---|
| 學生問卷首頁 | 研究說明、自願參與勾選（未勾選無法進入）、「暫不參與」、隱私說明 |
| 匿名填答 | 不註冊、不登入、不蒐集姓名／學號／Email／IP／裝置指紋；系統以密碼學亂數產生匿名編號（如 `S-K7M2`），由資料庫交易確認唯一 |
| 填答介面 | 模式A單題逐頁（預設）／模式B完整問卷；即時字數；可跳過；上一題下一題；瀏覽器自動暫存；送出前預覽與未填提醒 |
| 安全提交 | 唯一提交識別碼＋資料庫批次寫入（重送不重複寫入、匿名編號重複時自動換新）；防連續點擊；網路異常保留本機答案；雲端確認寫入後才顯示完成畫面 |
| 教師登入 | Firebase Authentication（Email／密碼）＋ `admins` 授權名單；帳密與金鑰不寫入前端 |
| 管理儀表板 | 提交總數、開放狀態、各題有效／未回答人數、平均字數、編碼進度、代碼／類別／主題數、長條圖、回收率（設定預計人數時） |
| 個別回答 | 列表、搜尋、上一份／下一份、研究備註、標記重要、列印、匯出 Word／JSON；原始回答唯讀，另存「分析用副本」並記錄修改歷程 |
| 逐題彙整（核心） | Q1～Q9 切換；統計卡；關鍵字／匿名編號／代碼／類別／主題篩選；字數排序；未編碼篩選；重要引文；表格／卡片／純文字三種模式；複製單筆／全部；匯出與列印 |
| 質性編碼工作區 | 三欄式；選取文字建立意義單元；一個意義單元可多個代碼；代碼跨學生套用；代表性引文與反例標記；分析備註 |
| 代碼本 | 初始為**空白**；代碼編號、名稱、操作性定義、納入／排除原則、代表性引文、使用次數、涉及問卷數；編輯、合併、刪除 |
| 類別與主題 | 意義單元→代碼→類別→次主題→主題；拖曳（亦可用鍵盤按鈕）歸類；合併類別；主題定義；追溯至原始問卷；反例保留；分析決策與研究者反思紀錄 |
| AI輔助分析（選配，預設關閉，免費） | 系統產生提示詞，教師貼到學校核可的 AI 工具，再貼回結果；系統逐字比對引文並標示可追溯性；一律標示「AI分析建議，尚待研究者確認」；可接受／拒絕／註記 |
| 資料匯出 | Excel 多工作表、CSV（UTF-8 BOM、防公式注入）、Word（正式學術格式）、PDF（列印）、JSON 備份與還原 |
| 問卷管理 | 建立／複製／封存；不同學期獨立問卷；說明與倫理文字；題目新增刪除排序、必填設定；開放／截止時間；手動開關；預覽；**已收件版本自動另存新版本** |
| QR Code | 專屬網址、一鍵複製、PNG／SVG 下載、全螢幕課堂投影畫面 |
| 研究倫理 | 延後檢視原始回答（資料庫規則強制，只能延後不能提前）、資料保留期限、二次確認刪除、不可修改的分析紀錄 |

## 架構（免費版）

```
GitHub Pages（免費靜態網站）             Firebase Spark 免費方案（asia-east1）
┌──────────────────────┐   讀取公開問卷   ┌───────────────────────────────────────┐
│ index.html 學生端     │───────────────▶│ publicSurveys（題目、說明、開放狀態）   │
│ 不登入、只能「新增」  │   一次批次寫入   │ responses / anonCodes / receipts /      │
│ 一份完整問卷          │───────────────▶│ versionLocks（安全規則逐項驗證）        │
└──────────────────────┘                 │                                         │
┌──────────────────────┐   Email登入     │ Authentication（教師）                  │
│ admin.html 教師後台   │───────────────▶│ 研究資料與分析資料（僅 admins 可讀寫）  │
└──────────────────────┘   即時同步       └───────────────────────────────────────┘
```

* 本版不使用需付費的 Cloud Functions。學生送出時以**一次批次寫入**建立 4 份文件，Firestore 安全規則在 Google 伺服器端檢查：問卷是否開放且在收件時間內、版本是否最新、題目代碼是否正確、必填是否填寫、欄位是否多餘、提交識別碼格式、匿名編號格式；任何一項不符，整批都不會寫入。
* 匿名編號以文件 ID 登記於 `anonCodes`，**已存在就無法再建立**，由資料庫保證唯一；若恰好重複，學生端會自動換一組重送。
* 學生**無法讀取**任何研究資料；只能讀取問卷題目，以及用自己瀏覽器中的提交識別碼確認是否已送出成功。
* 原始回答（`responses`）任何人都無法修改；只有教師啟動「刪除整份問卷」程序後才能刪除。
* 分析資料（意義單元、代碼、類別、主題、備註）與原始回答分開儲存。

### 專案結構

```
├── index.html                 學生問卷
├── admin.html                 教師後台
├── src/
│   ├── student/               學生端（survey.js 亦供後台預覽共用）
│   ├── admin/                 後台：main.js（登入、路由）、store.js（即時資料層）、views/（各功能頁）
│   ├── lib/                   firebase.js、core.js、dom.js（防 XSS 的 DOM 建構）、exporters.js、aiPrompt.js、util.js、defaultSurvey.js（正式9題）
│   └── styles/
├── firestore.rules            資料存取權限與學生提交驗證（本版的核心安全機制）
├── firebase.json / firestore.indexes.json
├── scripts/add-admin.mjs      教師帳號授權工具（選用；也可在 Firebase Console 手動設定）
├── tests/                     unit / integration（Emulator）/ ui（瀏覽器）
├── .github/workflows/deploy.yml  GitHub Pages 自動部署
└── docs/                      SETUP.md、TEACHER_MANUAL.md、TESTING.md
```

### 資料集合

`surveys`、`surveyVersions`（題目以陣列存於版本內，確保題目與版本一致；對應規格中的 questions）、`responses`、`responseAnnotations`（教師備註、重要標記、分析用副本）、`meaningUnits`、`codes`、`codeAssignments`、`categories`、`themes`（`level: theme | subtheme`）、`researchMemos`、`analysisLogs`（只增不改）、`aiSuggestions`、`admins`、`settings`；另有供學生端使用的 `publicSurveys`、`publicConfig`，以及確保唯一與完整性的 `anonCodes`、`receipts`、`versionLocks`。

每筆資料皆含 `surveyId`；回答另含 `versionId`／`versionNo`；回答只記錄**日期**（`submittedDay`），不記錄精確填答時間。回答題數與字數由後台讀取時計算，不由學生端提交。

## 快速開始

完整圖文步驟見 **[docs/SETUP.md](docs/SETUP.md)**（全程可用網頁操作完成，不需安裝軟體）：

1. 建立 Firebase 專案（Spark 免費方案，不要升級）→ 建立 Firestore（asia-east1）→ 啟用電子郵件／密碼登入。
2. 將 `firestore.rules` 內容貼到 Firestore「規則」分頁並發布。
3. 新增教師帳號，並在 Firestore 建立 `admins/{UID}`（`active: true`）。
4. 將專案上傳到 GitHub 公開儲存庫，設定 4 個 `VITE_FIREBASE_*` 變數，啟用 GitHub Pages（GitHub Actions）。
5. 登入後台建立問卷、開放收件、分享 QR Code。

## 需要您提供的資訊

| 項目 | 取得位置 | 放在哪裡 |
|---|---|---|
| Firebase 網頁設定（apiKey、authDomain、projectId、appId） | 專案設定 → 一般 → 您的應用程式 | GitHub Variables（本機開發時放 `.env.local`） |
| 教師帳號 Email | Authentication → 新增使用者 | Firestore `admins/{UID}` |
| GitHub 帳號 | github.com | 免費 |

> Firebase 網頁設定中的 `apiKey` 是公開的專案識別碼而非密碼，安全性由 Security Rules 把關。教師密碼不會出現在程式碼中。本版**不需要**任何 API Key、服務帳戶金鑰或信用卡。

## 測試

```bash
npm test             # 單元測試（12 項）
npm run test:rules   # Emulator 整合測試：實際驗證安全規則、寫入、讀取、權限（需 Java 11+）
npm run test:ui      # 瀏覽器介面測試（需 Python Playwright 與 Chrome，並先執行 npm run dev）
```

測試結果、尚待在實機完成的項目與已知限制見 **[docs/TESTING.md](docs/TESTING.md)**。

## 教師使用

見 **[docs/TEACHER_MANUAL.md](docs/TEACHER_MANUAL.md)**。

## 研究倫理聲明

本系統提供匿名化、權限控制與稽核紀錄等技術措施，但**不代表已自動符合研究倫理審查要求**。研究者仍須依所屬機構規定完成 IRB／REC 等相關程序，並依核准內容使用與保存資料。雲端服務（Google Firebase、GitHub Pages）在提供服務時可能產生必要的技術性存取紀錄，本平台不宣稱「絕對無法追蹤」。
