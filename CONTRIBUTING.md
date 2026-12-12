# 參與 YINLA

感謝協助維護臺灣社群使用的 Discord 工具。產品介紹見 [繁中](README.zh-TW.md) 和 [English](README.md)。

## 回報與提案

先搜尋現有 [Issues](https://github.com/YINLA-TEAM/YINLA/issues) 及[維護規劃](docs/maintenance/roadmap.md)。一般錯誤請提供版本、指令、已去識別的輸入、最短重現步驟、預期與實際結果。涉及安全或私人資料請改走 [SECURITY.md](SECURITY.md)。新功能請說明使用情境、資料來源、權限、費用及如何在上游中斷時保留可用資訊。

## 提交修改

- 依 [開發入口](AGENTS.md) 準備工具及執行離線檢查。從最新目標分支建立功能分支。外部貢獻者可從個人 fork 送出 PR。
- 閱讀[架構](ARCHITECTURE.md)。重現問題後加上回歸測試，再修改行為。涉及翻譯請核對[供應商與資料處理](docs/translation.md)。涉及警特報時驗證官方原文、失敗降級與重複送達。
- 按 [commit.md](commit.md) 分成可獨立審查的提交。需要本機提示可選用其中的 hook。不要自行調整版本或編輯生成的更新日誌。
- 依 [pr.md](pr.md) 提供審查材料。未完成可先開草稿。依回饋補證據，更新後確認新 SHA 的完整 [CI](docs/ci-release.md)。維護者確認風險與相容性後才能合併。
