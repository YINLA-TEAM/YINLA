# YINLA 執行架構

YINLA 是長時間執行的 CommonJS 程序。Discord 互動和排程共用同一個 client，Mongoose 連接 MongoDB。沒有對外 HTTP 伺服器。以下描述已納入 Git 的模組。

## 程序生命週期

[入口](src/index.js) 載入 dotenv，呼叫 [runtime](src/runtime.js) 組裝 client、Collection、工作集合和錯誤處理器。僅要求 Guilds、GuildMembers，預設不允許提及。啟動依序驗證 token、botId、databaseToken，啟用 sanitizeFilter、連 MongoDB，以 [REST v10 PUT](src/functions/handlers/handleCommands.js) 替換該應用所有全域指令，然後登入 Gateway。45 秒看門狗限制啟動等待，排程與外部來源仍須另外驗證。[preflight](src/preflight.js) 只建構及關閉本機 client。

SIGINT、SIGTERM 或啟動失敗共用一次關機流程。停止接受新事件，停止並等待已登記工作，接著並行關閉 client 和資料庫。15 秒後可強制結束。一般互動與已送出 REST 請求沒有完整的排空保證。[建置識別](src/utils/buildVersion.js) 從 package 取得版本，顯示 revision 短碼或 local。

## 從互動到服務

- [registry](src/registry.json) 列出 30 個指令、9 個選單、1 個表單和 14 個事件。[handlers](src/functions/handlers) 拒絕空指令集合與重複的指令或同類元件名稱。事件可有多個同名 listener，mongo 事件綁定資料庫連線，其餘綁定 Discord。未登記檔案不會自動載入。[測試](test/runtime.test.js) 對照 Git 索引與註冊清單。
- [interactionCreate](src/events/client/interactionCreate.js) 依 commandName 或 customId 派送，元件可退回冒號前綴。未匹配的元件留給 collector。錯誤時按狀態使用 reply、editReply、followUp 或空的 autocomplete 回應。編輯已延後的回應沿用原可見性。
- 公共資料請求使用 [HTTP 工具](src/utils/http.js) 或各服務自己的 Axios、Undici 設定。修改時逐一檢查逾時、大小、轉址與上游格式。[翻譯服務](src/services/translation.js) 及[回覆處理](src/utils/translationReply.js) 支援四個訊息選單與斜線指令，以私人回覆顯示結果。第三方傳輸見[翻譯說明](docs/translation.md)。
- [天氣摘要](src/services/weatherAlertSummary.js) 可將官方公開警報送到選用的 LiteLLM 服務。摘要不可取代官方內容。摘要及公廁快取使用本機 JSON 與暫存檔更名。摘要鍵含模型、快取版次及警報指紋，切換供應商時依[維運手冊](docs/maintenance/operations.md) 更新快取版次。

## 伺服器資料與排程

[設定工具](src/utils/setup.js) 依 Guild 在程序內阻擋重疊設定，檢查使用者管理權限、同伺服器文字頻道及 bot 權限。[歡迎事件](src/events/client/guildMemberAdd.js) 在加入時再次檢查身分組階層與可指派性，只允許提及新成員。[模型](src/Model) 以 Guild 和 Channel 保存油價、兩類地震、天氣警特報和歡迎設定。送達狀態包括日期、內容或警報簽章。天氣另有摘要開關，歡迎設定包含訊息與身分組。設定沒有跨程序鎖或唯一索引，移除會清除該伺服器此類設定的所有符合紀錄。

[Guild 事件](src/events/guild) 在 clientReady 註冊 Asia/Taipei 工作。[通知服務](src/services/notificationJob.js) 避免同名重複排程及 tick 重疊，關閉時發出取消訊號並等待執行中的工作。最多四個工作者處理訂閱，每個伺服器每輪只選一個有效頻道。送出前重查文件 ID、Guild、Channel 與適用的摘要旗標，送出後依相同條件儲存進度。地震來源只取各自最新一筆，停機可能漏送。只操作單一排程實例。

[警特報](src/services/weatherAlertDelivery.js) 依官方原文分段，首段固定預留摘要空間，後續分段不受摘要可用性影響。每段送達後，排程在該訂閱的 MongoDB 文件中依警報簽章記錄下一段索引（`AlertSegments`），寫入成功才送下一段。重啟時從已儲存的進度續傳。最後一段送達後，同一次寫入會移除分段進度並更新 `LastAlertSignatures`。只有完整來源清單才能清除已消失的警報。舊文件缺少分段欄位時沿用既有完成簽章。重新設定會清空兩者並更換 `DeliveryVersion`，即使頻道相同也能阻擋舊排程回寫。

[LeetCode 每日題目](src/events/guild/new_leetcode_daily.js)只在設定頻道時啟用。確認題目日期為臺灣當天後才傳送，成功後在獨立的 `leetcodeDeliveries` 集合依頻道 ID 記錄最近成功日期。維持單一排程程序，不改動既有訂閱。

Discord 傳送與 MongoDB 寫入無法合併成一筆原子操作。若 Discord 已收件，但程序在進度寫入前中斷或寫入失敗，重試時可能重送該段。

## 錯誤與日誌

[指令紀錄](src/events/logs/command.js)與[錯誤處理](src/functions/handlers/handleErrors.js)共用[維運 Embed](src/utils/operationalLogs.js)。指令送往 logs_channel，錯誤優先使用 error_channel，未設定或為空時沿用 logs_channel。可共用受限文字頻道。若明確指定的目的地不可用、非伺服器文字頻道或無法確認已拒絕 everyone 檢視，僅在本機警告，不改送其他頻道。維運者仍需逐一查核其他角色與成員。兩者以互動 ID 關聯，僅列呼叫者、伺服器、頻道、已註冊指令、時間和建置資訊。錯誤另列允許的類別、代碼、實際 HTTP 狀態及最多四個已知原始檔的相對位置。排程只帶可用來源及必要的投遞位置。禁止序列化例外、互動、參數、網址、上游回應與翻譯內容。每個 client 依指令、伺服器、頻道與診斷內容合併 30 秒內的重複錯誤，最多保留 256 個鍵。失敗解除抑制，慢速日誌不阻塞指令及排程。

[使用者回報](src/components/modals/report.js) 含填入的標題與內容，[摘要紀錄](src/services/weatherAlertAiLog.js) 含公開警報及摘要。排程推播與查詢在首段傳送成功後於背景寫入摘要日誌，後續原文與進度寫入不等待日誌。日誌失敗或程序中斷時，該筆日誌可能遺失。這兩類另外指定 report_channel、log_channel，未設定時仍會回退到 logs_channel。啟用前審核讀取權與保存期限。
