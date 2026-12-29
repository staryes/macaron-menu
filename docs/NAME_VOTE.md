# 新商品徵名頁與 Google Sheets 收票

更新日期：2026-12-29。所有發布及正式收票啟用須先經專案負責人確認。

## 本機整合

- 頁面：`/projects/a-new-adventure`，保留暗色背景與燈火效果。
- 全站導覽：`app.vue` 掛載共用 `components/SiteNavigation.vue`，首頁、部落格、文章與新品頁皆含 New Project。1200px 以上單列，較窄畫面使用可展開的雙欄選單。
- 問卷說明放在 What would you call them? 標題下方；桌機原右欄留白。
- 紙本 PDF 下載連結已自網頁移除，PDF 檔案保留。
- 公開內容只有七組特色、描述、分配考量及候選人名，不包含內部暱稱與種族。
- 樣式限定 `.enki-name-vote`；互動於 Nuxt 掛載時啟動、卸載時清理。新頁 CSP 限定同來源素材及連線。

## 收票流程

```text
訪客勾選與預覽 → 同來源 /api/name-vote 驗證
  → 伺服器取得 Google OAuth 存取權杖
  → Sheets API 將一張選票附加到私有試算表的 Votes 工作表
  → Sheets 回覆確實新增一列後，網站顯示收票確認
```

前端不接觸 Google 憑證或試算表 ID。API 檢查同來源、JSON 格式、16 KB 大小、活動 ID、選票 UUID、合法姓名、重複選項及 300 字元建議長度。請求處理集中在 `server/utils/name-vote-request.mjs`，可不經 Nuxt 直接測試。不向填答者索取姓名或 Email；選票欄位不包含 IP 或瀏覽器資訊。瀏覽器 `sessionStorage` 暫存草稿及尚未確認的選票，不保存權杖。收到相符的收據後清除。

資料會儲存在 Google Sheets，由 Google 帳戶／Workspace 的分享權限、保留政策及備份設定管理。主機與監控服務可能另有請求紀錄；啟用前應確認不記錄選票本文或憑證。API 失敗時只回一般錯誤，前端保留填答供重試。Google 已寫入但回應逾時時，重試可能產生相同 UUID 的重複列；統計工具會去重。匿名問卷無法保證一人一票。

### 送出與重試

送出時固定選項、建議和 UUID，並鎖定表單。關閉預覽不會取消送出。第一次送出若在寫入前明確遭拒（如 429），可修改後再試。若回應遺失、收據不符或無法確認寫入結果，原票可能已經入表，只能重送同一份內容。即使重試時遇到限流，也不能據此判定前一次未寫入。

有兩種拒收不管重送幾次都不會成功，所以會解鎖讓訪客修改：投票已關閉（503），以及選票內容不再有效（400，例如候選名單改過）。伺服器在錯誤回應的 `data.reason` 標明 `closed` 或 `invalid`，前端只認這兩個值；開頁時間戳記過期、限流、Google 寫入失敗都不標，維持鎖定重送。重新整理後若投票頁已關閉，或原本選的名字已不在名單上，也會解鎖。解鎖後**沿用同一個 UUID**，因此同一張選票在統計時最多算一票：若第一次其實已寫入，以第一次的內容為準，之後改過的那列會被排除並記為衝突。若第一次選的名字已從名單移除，那列會算無效，改計後來那列。

同一分頁重新整理時會從可用的 sessionStorage 恢復待確認的選票。收到相符的收據後，再編輯會建立另一張選票，不會更改已收的票。

## 防灌票

同來源檢查擋不住自行填寫 `Origin` 的腳本，因此另有兩道輕量關卡，都不收集訪客資料：

- **隱藏欄位（honeypot）：** 表單內有一個訪客看不到的 `website` 欄位。有值的選票會回覆「已收到」，但不寫入試算表，伺服器只記一行警告。
- **最短填答時間：** 頁面載入時向 `/api/name-vote-token` 取得一個由伺服器簽章的開頁時間戳記（金鑰由服務帳戶私鑰衍生，不需新增環境變數）。送出時伺服器檢查：少於 3 秒回 429，超過 24 小時、缺少或偽造回 400，前端會重新取得戳記，填答內容保留。

第三道是 **Netlify 限流（2026-12-18 決定，不加 Turnstile）：** `netlify/edge-functions/name-vote-rate-limit.js` 對 `/api/name-vote` 與 `/api/name-vote-token` 設定每位訪客（依 IP 與網域）每 60 秒最多 10 次請求，超過由 Netlify 回 429，前端顯示可重試的訊息並保留填答。Nuxt 的 API 在 Netlify 上由框架產生的單一伺服器函式處理，無法在該函式或 `netlify.toml` 掛限流，因此用一個什麼都不做的 edge function 承載規則。IP 只由 Netlify 在邊緣計數，本站不儲存。

- 免費方案每個專案最多 2 條程式設定的限流規則；超過門檻後最多約 10 秒才開始阻擋。
- 部署後應在部署紀錄的 post-processing 段落確認規則已被偵測（無效規則不會讓部署失敗）。
- 同一個 Wi-Fi（學校、活動現場）共用 IP 時，多人同時送出可能碰到上限；如有此類活動，可暫時調高 `windowLimit`。

這三道都不能保證一人一票。

- **不記 IP 雜湊（2026-12-18 決定）：** 不記錄 IP 或其雜湊，維持「選票不含 IP」的說明。

## 寫入可靠度與錯誤紀錄

Google Sheets API 對單一帳號每分鐘約 60 次寫入，服務帳戶所有選票共用此上限。Google 回 429 或 5xx 時，伺服器稍候 1 秒左右重試一次，仍失敗才回 502；權限錯誤（如 403）不重試。重試可能讓已寫入的選票多一列相同 UUID，統計工具會去重。

失敗時伺服器只記錄階段（`token`、`append`、`confirm`）與 Google 的狀態碼，例如 `[name-vote] Google request failed { stage: 'append', status: 429 }`，不記選票內容或憑證，方便在部署平台的函式紀錄中排查。

## Google 設定（目前關閉）

1. 在專用 Google Cloud 專案啟用 Google Sheets API，建立只用於此問卷的服務帳戶。目前程式使用該服務帳戶的私鑰取得 OAuth 存取權杖。
2. 建立**私有** Google 試算表，新增名為 `Votes` 的工作表。A1:L1 依序填入下列欄名：

   ```text
   campaign | submission_id | submitted_at | magic | sense | craft | growth | instinct | grit | lore | suggestion | payload_hash
   ```

   七組的實際欄位順序以 `assets/name-vote/ballot.json` 中的 `companions` 順序為準；如內容更新，先同步調整標題列。寫入範圍由組數自動計算（目前 7 組為 A:L，每多一組多一欄）。不要在寫入範圍內插入其他欄位或合併儲存格。
3. 只將這份試算表分享給服務帳戶的 Email，權限設為「編輯者」；不要開啟「知道連結的使用者皆可存取」。此憑證的 Sheets 權限取決於服務帳戶可存取的試算表範圍。
4. 由授權管理員在部署平台的受控設定中填入下列私密環境變數。不要把私鑰放在 Git、公開頁面、一般郵件或聊天內容。

| 環境變數 | 用途 |
|---|---|
| `NUXT_NAME_VOTE_GOOGLE_SHEET_ID` | 試算表網址 `/d/` 後面的 ID |
| `NUXT_NAME_VOTE_GOOGLE_SHEET_TAB` | 工作表名稱；預設 `Votes` |
| `NUXT_NAME_VOTE_GOOGLE_CLIENT_EMAIL` | 服務帳戶 Email |
| `NUXT_NAME_VOTE_GOOGLE_PRIVATE_KEY` | 服務帳戶 PEM 私鑰；可保留換行，或使用 `\n` 表示換行 |
| `NUXT_PUBLIC_NAME_VOTE_ENABLED` | 預設 `false`；部署與受控測試確認後才設為 `true` |

缺少任一必要設定時，API 回覆 503。正式主機需執行 Node.js 後端並允許 HTTPS 連線至 Google OAuth 與 Sheets API；純靜態部署無法收票。部署前還需確認 Netlify 限流規則已生效（見「防灌票」），並監控 API 錯誤率與 Google API 配額。

## 儲存格式與統計

每列包含活動 ID、選票 UUID、伺服器 UTC 時間、七組選擇、選填建議與內容 SHA-256。Google Sheets 使用 `RAW` 寫入；可能被試算表軟體當作公式的建議文字另加前置單引號，以降低匯出 CSV 後的公式風險。UUID 用於統計去重，不是身分驗證。

從 Votes 工作表匯出 CSV 後可在本機執行：

```sh
node scripts/summarize-name-votes.mjs /path/to/votes.csv /path/to/results/enki-name-votes
```

工具也接受單一 JSON 或 JSON／CSV 資料夾；輸出 49 個候選人名的票數 CSV、建議 CSV，以及包含重複／無效列的 JSON 報告。輸出前綴的父目錄須已存在。若同 UUID 的選擇衝突，工具排除後續列並記錄衝突。

## 測試

```sh
yarn test
```

涵蓋前端鎖定與解鎖、選票驗證、API 的 503／403／415／413／400／429 與 honeypot、時間戳記、Sheets 寫入與重試、寫入範圍，以及統計工具的去重與衝突。

## CSP 與分析工具

本頁的 CSP 只允許同來源的腳本與連線，因此**直接開啟本頁時 Google Tag Manager 會被擋下，這頁沒有分析數據**。從站內連結點進來（前端換頁）時，瀏覽器沿用前一頁的標頭，這份 CSP 不會套用，GTM 也可能已在前一頁載入。**2026-12-18 決定：本頁維持擋下 GTM**，投票頁不收分析數據。日後若要放行，需在 `nuxt.config.ts` 的本頁 CSP 加入 GTM 所需網域。

## 啟用順序

1. 確認實際部署主機、Google 專案、私有試算表與存取權限。
2. 在主機設定中放入憑證與試算表 ID，保持 `NUXT_PUBLIC_NAME_VOTE_ENABLED=false`。
3. 取得發布與受控測試寫入許可後，才部署並暫時啟用測試；核對測試列、欄位、UUID 與統計輸出，再排除測試列。
4. 確認成功與限流設定後才公開邀請填答。

管理員已建立私有試算表、授予服務帳戶編輯權，並回報已在 Netlify 設定上述五項環境變數，其中收票開關為 `false`。本機程式尚未部署，尚未驗證 Netlify 執行時對 Google OAuth 與 Sheets API 的連線，也尚未寫入真實選票。

## 官方參考

- [Sheets API append 方法](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append)
- [Google 服務帳戶 OAuth 流程](https://developers.google.com/identity/protocols/oauth2/service-account)
- [服務帳戶私鑰安全建議](https://docs.cloud.google.com/iam/docs/best-practices-for-managing-service-account-keys)
