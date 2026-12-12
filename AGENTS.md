# YINLA 開發入口

適用整個儲存庫。先讀 [繁中說明](README.zh-TW.md) 或 [English README](README.md)。新貢獻者請見 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 開始工作

1. 在現有 checkout 執行 `git status --short --branch`、`git diff --stat`、`git diff --cached --stat`。確認目標分支與進行中的工作。保留未追蹤檔與既有變更，避免整批加入索引、擅自 stash 或改寫歷史。
2. 使用完整 Git 歷史與 tags、`jq`、[.nvmrc](.nvmrc) 指定的 Node、[package.json](package.json) 指定的 npm 及既有 lock。CI 使用 Linux。確認工作目錄可重新安裝依賴後，執行 `npm ci --ignore-scripts --no-audit`。此命令會更換 node_modules。
3. 先找到行為的擁有者。修改指令、事件或元件時同步 [registry](src/registry.json)。用 `node --test test/runtime.test.js` 等聚焦測試重現行為。新增測試採 `node:test`、隔離資料、模擬服務及必要的 loopback。
4. 執行 `npm run verify`。語法檢查只涵蓋 Git 索引內的 JavaScript，ESLint 也會掃描本機目錄。確認新增檔已納入驗證，並分別核對未追蹤檔。執行 `git diff --check`，以實際 base/head 驗證提交，交代未執行項目與原因。

`npm start` 和 `npm run dev` 都會讀取環境、連資料庫、替換全域指令並登入 Discord。日常開發只使用離線預檢。不得讀取或提交正式憑證、使用正式應用測試、外送私人資料、直接向 main 推送或自行發布、部署、改保護規則。不可為通過 CI 放寬門檻。保留測試失敗與未驗證結果。

## 權威文件

| 主題 | 文件 |
| --- | --- |
| 程式邊界、資料流與日誌 | [ARCHITECTURE.md](ARCHITECTURE.md) |
| 提交、雙語條目與 release impact | [commit.md](commit.md) |
| PR 內容與審查證據 | [pr.md](pr.md) |
| 版本計算、CI、庫設定與發布復原 | [docs/ci-release.md](docs/ci-release.md) |
| 私密通報 | [SECURITY.md](SECURITY.md) |
| 翻譯資料處理 | [docs/translation.md](docs/translation.md) |
| 隔離測試、部署、回復 | [operations.md](docs/maintenance/operations.md) |
| 尚未實作的構想 | [roadmap.md](docs/maintenance/roadmap.md) |

[CHANGELOG.md](CHANGELOG.md) 由工具生成。變更規範時同步對應的檢查及測試。
