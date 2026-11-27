# 免費建置教學：Firebase（Spark 免費方案）＋ GitHub Pages

本平台**完全不需付費**，也**不需綁定信用卡**：

| 服務 | 方案 | 費用 |
|---|---|---|
| Firebase Firestore（資料庫） | Spark 免費方案 | 0 元 |
| Firebase Authentication（教師登入） | Spark 免費方案 | 0 元 |
| GitHub Pages（網站） | 免費（公開儲存庫） | 0 元 |
| AI 輔助分析（選配） | 手動模式，使用學校已提供的 AI 工具 | 0 元 |

> 本版本不使用 Cloud Functions（需付費方案），所有資料檢查改由 Firestore 安全規則在 Google 伺服器端執行，安全性不會因此降低。

全程約 30～40 分鐘，**不需要安裝任何軟體也能完成**（以下提供「網頁操作」與「指令操作」兩種方式）。

---

## 1. 建立 Firebase 專案（免費）

1. 前往 <https://console.firebase.google.com/>，以 Google 帳號登入（建議使用學校帳號）。
2. **建立專案** → 輸入名稱（例如 `lena-survey`）。
3. **Google Analytics：選擇不啟用**（本平台不使用任何行為分析）。
4. 建立完成。專案預設就是 **Spark 免費方案**，請**不要**按「升級」。

### 1-1 建立資料庫

1. 左側 **建構 → Firestore Database** → **建立資料庫**。
2. 位置選 **asia-east1（台灣）**。（建立後無法更改）
3. 選 **以正式版模式啟動**。

### 1-2 啟用教師登入

1. 左側 **建構 → Authentication** → **開始使用** → **登入方式** → 啟用 **電子郵件/密碼** → 儲存。
2. **Authentication → 設定 → 使用者動作**：取消勾選 **「啟用建立（註冊）」**，避免陌生人自行註冊。
3. **Authentication → 設定 → 授權網域**：按「新增網域」，加入 `你的GitHub帳號.github.io`（第 5 步部署後的網域）。

### 1-3 取得網頁設定值

1. 左上角齒輪 → **專案設定** → **一般** → 「您的應用程式」→ 點選 **`</>`** 圖示。
2. 輸入暱稱（例如 `web`），**不要**勾選 Firebase Hosting → 註冊。
3. 畫面會顯示一段 `firebaseConfig`，記下四個值：`apiKey`、`authDomain`、`projectId`、`appId`。

> 這四個值是公開的專案識別資訊，不是密碼；資料安全由下一步的安全規則保護。

---

## 2. 部署資料庫安全規則（最重要的一步）

**方法A：網頁操作（不需安裝軟體）**

1. Firestore Database → 上方 **規則（Rules）** 分頁。
2. 刪除編輯器內原本的內容，將本專案 `firestore.rules` 檔案的**全部內容**貼上。
3. 按 **發布（Publish）**。

**方法B：指令操作**

```bash
npm install
cp .firebaserc.example .firebaserc        # 將 your-firebase-project-id 改成您的 projectId
npx firebase login
npm run deploy:rules
```

> ⚠️ 若未發布本專案的安全規則，學生將無法送出問卷、教師也無法讀取資料。日後若規則檔有更新，請再發布一次。

---

## 3. 建立教師帳號

### 3-1 建立登入帳號
Authentication → **使用者** → **新增使用者** → 輸入教師 Email 與強密碼（12 字元以上）。

### 3-2 授權為管理者（網頁操作）
1. 在使用者列表複製該帳號的 **使用者 UID**。
2. Firestore Database → **資料** → **+ 開始集合**：
   * 集合 ID：`admins`
   * 文件 ID：貼上 **UID**
   * 欄位：`email`（string）= 教師 Email；`active`（boolean）= `true`
3. 儲存。

**停用教師**：將該文件的 `active` 改為 `false`。

> 也可使用指令工具 `scripts/add-admin.mjs`（需下載服務帳戶金鑰，步驟較多，一般不需要）。

---

## 4. 上傳網站到 GitHub Pages（免費）

1. 註冊／登入 <https://github.com>，右上角 **+ → New repository**：
   * 名稱例如 `learning-survey`
   * 選 **Public**（免費帳號的 GitHub Pages 需公開儲存庫；程式碼不含任何密碼或學生資料，學生回答只存在 Firebase）
2. 上傳程式碼：
   * **網頁操作**：在新儲存庫頁面點「uploading an existing file」，將解壓縮後的專案資料夾內**所有檔案與資料夾**拖曳上傳（`node_modules` 不需上傳）→ Commit changes。
     注意：`.github` 資料夾為隱藏資料夾，Mac 請按 `Command+Shift+.` 顯示後再拖曳；若無法上傳，可在 GitHub 網頁上「Add file → Create new file」，檔名輸入 `.github/workflows/deploy.yml` 並貼上該檔內容。
   * **指令操作**：
     ```bash
     git init && git add . && git commit -m "init"
     git branch -M main
     git remote add origin https://github.com/你的帳號/learning-survey.git
     git push -u origin main
     ```
3. 儲存庫 → **Settings → Secrets and variables → Actions → Variables 分頁 → New repository variable**，新增四個變數：

| Name | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | 1-3 的 apiKey |
| `VITE_FIREBASE_AUTH_DOMAIN` | 1-3 的 authDomain |
| `VITE_FIREBASE_PROJECT_ID` | 1-3 的 projectId |
| `VITE_FIREBASE_APP_ID` | 1-3 的 appId |

4. **Settings → Pages → Build and deployment → Source** 選 **GitHub Actions**。
5. **Actions** 分頁 → 左側「Deploy to GitHub Pages」→ **Run workflow**。約 2 分鐘後出現綠色勾勾即完成（之後每次更新檔案都會自動重新部署）。
6. 網址：
   * 學生端：`https://你的帳號.github.io/learning-survey/`
   * 教師後台：`https://你的帳號.github.io/learning-survey/admin.html`
7. 確認第 1-2 步「授權網域」已加入 `你的帳號.github.io`。

---

## 5. 建立第一份問卷

1. 開啟教師後台並登入。
2. **問卷管理 → 建立新問卷** → 題目來源選「正式問卷（9題）」。
3. 檢查說明文字與題目 → **預覽學生填答畫面**。
4. 按 **手動開放問卷**。
5. **QR Code分享** → 複製網址或全螢幕投影。
6. 用自己的手機掃描測試填寫一份，確認後台「個別回答」出現資料。

---

## 6. 免費額度說明

Spark 免費方案每天的額度（每日台灣時間下午約 3～4 點重置）：

| 項目 | 每日免費額度 | 一般課堂使用量（估計） |
|---|---|---|
| 資料寫入 | 20,000 次 | 每份問卷 4 次；100 人填答 ≈ 400 次 |
| 資料讀取 | 50,000 次 | 教師開啟後台一次 ≈ 問卷份數＋編碼筆數；100 份問卷約 500～2,000 次 |
| 儲存空間 | 1 GiB | 1,000 份問卷約 5～10 MB |

一般大學課程（數十至數百人）遠低於免費額度。若超過當日額度，系統會暫停讀寫並在畫面顯示「已達免費方案的每日使用上限」，**不會產生任何費用**，隔天自動恢復。

建議：教師後台使用時，避免同時開啟大量分頁（每個分頁都會各自讀取一次資料）。

---

## 7.（選配）AI 輔助分析：免費手動模式

不需要 API Key、不需付費、不需部署：

1. 後台 **系統設定** → 勾選「啟用 AI 輔助質性分析模組」。
2. **AI輔助分析** 頁面選擇範圍與分析內容，勾選三項研究倫理確認 → **產生分析提示詞** → **複製**。
3. 貼到**學校或研究計畫核可**的 AI 工具，取得回覆。
4. 將回覆完整貼回系統 → **核對並儲存**。系統會逐字比對每一則引文是否真的出現在學生原始回答中，並標示 ✓ 或 ⚠。

## 8.（選配）App Check 防止機器人灌票

App Check 搭配 reCAPTCHA v3 在免費額度內不收費（每月 10,000 次驗證），但會在學生瀏覽器載入 Google 服務。課堂使用通常不需要；若問卷網址會公開於網路，可考慮啟用：

1. Firebase Console → **App Check** → 註冊網頁應用程式（reCAPTCHA v3），取得 site key。
2. 新增 GitHub Variable `VITE_APPCHECK_RECAPTCHA_SITE_KEY`，重新執行部署。
3. 確認學生可正常送出後，於 App Check → Firestore → **強制執行**。
4. 同步更新問卷首頁的隱私說明。

## 9. 本機開發（選用）

```bash
npm install
cp .env.example .env.local     # 填入 1-3 的設定值
npm run dev                    # http://localhost:5173/admin.html
```
