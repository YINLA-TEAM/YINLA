# Commit 與雙語更新日誌

以 [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) 為基礎。每筆提交只處理一個可獨立回退的目的。使用 `type(scope)!: subject`，scope 和驚嘆號均可省略。標題最多 72 個 ASCII 字元，使用英文祈使句，句尾不加句號。scope 用小寫英數，識別字之間可用 `-`、`_`、`.`、`/`。正文與標題間空一行。選填的解釋放在中繼資料之前。

| Type | 最低 impact | 一般提交必要條目 |
| --- | --- | --- |
| feat | minor | New |
| fix | patch | Fix |
| perf | patch | Optimization |
| security | patch | Security |
| docs、test、ci、style、refactor、build、chore | none | 無 |
| revert | 作者指定 | 按實際效果配對，另填 Revert-Reason |

`security` 是本專案擴充。`Release: none`、`Release: patch`、`Release: minor` 可標明例外，不可降級。依賴或內部重構若改變執行行為須明示影響。revert 須說明原因和等級。`!` 或 `BREAKING CHANGE:` 都代表 breaking，優先於一般分類。必填英文 `BREAKING CHANGE:` 遷移摘要與 Breaking 雙語條目，省略 Release。回退造成不相容時也照此宣告並保留 Revert-Reason。另附 [PR 遷移計畫](pr.md)。

## 條目

以 `New`、`Optimization`、`Fix`、`Security`、`Breaking` 表示新功能、改善、修正、安全、不相容變更。每項先寫 zh-Hant，再寫同類 en-US，重複類別依出現順序配對。New 至少為 minor。Breaking 只供不相容變更使用。可發布提交至少一對，none 不可有條目。每筆最多 20 對、整篇 16 KiB。每行說明一個使用者或自行部署者能觀察的結果。

每種語言使用 2 至 240 個 UTF-16 單位的單行純文字，避免網址、HTML、Markdown 標記、底線、提及、控制及不可見字元，勿貼秘密、未揭露漏洞或私人內容。遷移與回退原因也用純文字。解析器檢查漢字、英文字母、格式及等級。審查者確認祈使語氣、繁體用字、翻譯對等、效果真實、相容性與披露範圍。發布時直接引用經審查的條目。

```text
fix(translation): handle malformed provider responses

Fix(zh-Hant): 翻譯服務回傳異常資料時顯示錯誤提示
Fix(en-US): Show an error when the translation provider returns malformed data
```

```text
feat(notify): add notification settings

New(zh-Hant): 新增伺服器通知設定
New(en-US): Add server notification settings
```

```text
chore(deps): update runtime dependencies

Release: patch
Security(zh-Hant): 更新執行階段套件以修補已知安全性問題
Security(en-US): Update runtime packages to address known security issues
```

```text
fix(config)!: replace legacy notification settings

BREAKING CHANGE: Migrate legacy notification settings before upgrading
Breaking(zh-Hant): 升級前須遷移既有通知設定
Breaking(en-US): Migrate existing notification settings before upgrading
```

```text
revert: remove an unused test helper

Revert-Reason: The helper duplicates the shared fixture
Release: none
```

```text
docs(contributing): clarify local verification
```

## 驗證

```sh
npm run commit:check -- --file .git/COMMIT_EDITMSG
npm run commit:check -- --range "$(git rev-parse origin/main)" "$(git rev-parse HEAD)"
git config --get core.hooksPath
```

將 origin/main 換成實際 PR base。使用完整歷史，兩端必須是 40 位 commit SHA。沒有設定 hooksPath 時，最後一行可能回傳 1。確認舊 hooks 不受影響後，可選用 `git config --local core.hooksPath .githooks`，取消時還原原值，原本未設定才用 `git config --local --unset core.hooksPath`。hook 驗證單一訊息，CI 驗證真實分支範圍。依錯誤中的 SHA 修正未分享的工作，已公開歷史先協調維護者。

`chore(release): prepare X.Y.Z from A.B.C` 保留給工具。必須是單一提交，且檔案內容與模式符合重新生成結果。歷史邊界與版本計算見 [CI 與發布](docs/ci-release.md)。
