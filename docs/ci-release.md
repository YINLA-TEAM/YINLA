# CI、版本與發布

**預設 dry-run。審查與隔離測試 CONDITIONAL GO，正式部署 NO-GO。** 本文件說明分支內的實作。維護者另行核准設定與切換。執行中的工作流程依實際 ref 為準。

[開發入口](../AGENTS.md) · [Commit 契約](../commit.md) · [PR 審查](../pr.md) · [維運與回復](maintenance/operations.md) · [安全通報](../SECURITY.md)

## 驗證

[Verify](../.github/workflows/ci.yml) 檢查每個 PR 及同 SHA 的 main 呼叫。PR 的建置與測試涵蓋 GitHub 合成合併結果，提交檢查明確用事件的 base.sha 和 head.sha。main 用 before 和 github.sha。拒絕空範圍、淺層歷史、不存在的 commit、分歧或 merge commit。不能用合成合併 SHA 代替 PR head。

| Stable job name | What blocks the gate |
| --- | --- |
| JavaScript and commands | Linear commit gate, script-free `npm ci`, syntax, ESLint, coverage and tests including commands and localization, or production CycloneDX SBOM generation and upload fails. Release tests require full Git history, including tags 0.27.1 and 0.28.0. |
| Dependency review and audit | GitHub Dependency Review finds a new moderate or worse advisory in runtime, development or unknown scope, or a denied incident version. npm audit checks the complete lock for high or critical findings. Investigate lower severities too. |
| CodeQL | CodeQL JS/TS analysis fails or emits any default security result. The runner checks SARIF locally, without write access or uploading SARIF or databases. Rule IDs appear in the log. Preserve private details outside PR comments. |
| Workflows and secrets | actionlint, offline zizmor in auditor mode or Gitleaks on the full checked-out history fails. Gitleaks redacts values. Run online provenance and incident checks separately. |
| Docker build and scan | The linux/amd64 build, offline preflight without networking or extra capabilities, or Trivy OS/application vulnerability scan fails. All HIGH and CRITICAL findings block, including unfixed ones. |
| CI gate | The job uses `always()`, verifies the exact five expected result keys and requires every value to be `success`. A skipped, missing, cancelled or failed prerequisite blocks acceptance. |

The verification jobs have read-only tokens. Only CodeQL requests security-event read access. No PR verification job uses deployment secrets, `pull_request_target`, self-hosted runners or persisted checkout credentials. New runs cancel superseded verification on the same ref. The SBOM is retained for seven days. Runner logs are subject to the repository's retention settings.

品質工作用 [check-commits.js](../scripts/check-commits.js) 驗證提交，更新日誌和版本工具共用 [commit-policy.js](../scripts/commit-policy.js)。每次新增必要工作必須同步 needs、聚合器與[失敗測試](../test/release-image.test.js)。保留既有覆蓋率門檻，測試含受控 loopback 與合成 Git 歷史。完整 Git、jq、Node 和 npm 版本見[開發入口](../AGENTS.md)。

## 儲存庫設定與授權清單

以下為建議，不能以工作流程內寫了 environment 名稱當作保護已生效的證明。

- [ ] 合併前先盤點 latest 的自動拉取者、正式 digest、維運負責人及最近可回復的不可變映像。舊 main 直接推 latest，#8 原候選仍有通過驗證後推 latest 的工作。**禁止先讓其中一條路徑執行**。優先將本相依 PR 經審查整合進 #8，重驗整個 #8，再評估進 main。若拆開，先以獨立審查納入停止自動推送的變更，或由管理員暫停舊發布工作。不要合併測試正式服務。
- [ ] 確認 Actions、dependency graph、Dependency Review、Dependabot、可用的私密通報、秘密掃描與 push protection。fork 使用唯讀 token 且沒有 secrets。檢查 bot PR 建立權限、動作完整 SHA pins、workflow 檔案與 release 工具審查權。任何未出現的工作一律不算通過。舊 Bun lock 無法提供完整 npm 比較，逐項查歷史解析清單、npm ls、SBOM、incident deny list 與 lock diff。
- [ ] main 要求 PR、至少一位獨立核准、最後一次推送須由其他人核准、有變更即撤銷過期核准、討論已解決。由維護者確認有效 CODEOWNERS 覆蓋工作流程、scripts、release、Dockerfile、package 與 lock。要求 GitHub Actions 的 **CI gate**，分支須為最新，限制旁路、刪除及強推。以真實近期成功工作確認正確的 check 名稱和來源。
- [ ] 建議只允許 Rebase and merge 並要求線性歷史。保留每筆條目，避免 squash 遺失內文與 merge 破壞逐筆驗證。先驗證 Dependabot 的標題長度、英文與實際影響，必要時改用人工維護 PR。驗證 Release PR、rebase 後審查與 code owners 行為。尚未支援 merge queue，不要直接啟用。保護裸數字版本 tag，禁止移動、刪除與未核准建立。
- [ ] 按下表建立環境，限制允許的 ref、核准者、自我核准與旁路。移除多餘的 repository-wide secrets 前須另行授權。Docker Hub 限定單一倉庫，強制版本與 revision 標籤不可覆寫，僅允許指定 promotion writer 變更 latest。須能匿名讀取該映像的 manifest。無此能力時停止切換。保留回復版本及 staging 收據，不引入 PAT。
- [ ] 先在受控環境驗證 GITHUB_TOKEN、檢查來源、核准、重跑和過期收據。依[維運手冊](maintenance/operations.md) 完成兩個測試伺服器、獨立應用與資料庫、API 條款與額度、個資處理、官方警報、SIGTERM、復原演練與營運核准。切換正式模式及部署各自需要決策。

## Updating dependencies

Dependabot proposes npm, Docker and Actions updates weekly after a seven-day cooldown for routine changes and fourteen days for npm majors. Security updates may arrive sooner. No automatic merge. For urgent fixes, explicitly document why expedited review is justified. Inspect exact transitive changes, maintainer and release history, incident reports, npm/OSV/GitHub advisories, lifecycle scripts and integrity values in a credential-free environment before execution. Use the public npm registry, disable install scripts, inspect lock changes and keep the runtime version, base digest and lock synchronized. Never use an unreviewed `npm audit fix --force`.

Verify Action refs in the source repository using the signed commit and release tag. Resolve annotated tags to their commit. Compare `git ls-remote https://github.com/OWNER/REPO.git 'refs/tags/VERSION*'` with the commit SHA. For the CLI assets in [ci-tool.sh](../scripts/ci-tool.sh), compare the GitHub release digest with a local SHA-256 and review the archive contents before changing both pins together. Recheck these tools manually with each maintenance release. Offline zizmor skips network-based checks. The sole inline `self-repository` exception applies to a GitHub-resolved same-commit reusable workflow. actionlint 1.7.12 rejects [the newer self-repository syntax](https://docs.zizmor.sh/audits/#self-repository). Switch to `$/` and remove that comment when both linters support it.

## 版本與可重現預演

用 `npm run release:plan -- "$(git rev-parse HEAD)"` 做唯讀 GitHub 查詢及本機 Git 分析。需要完整 tags、可讀取的 GitHub API 及已提交的目標。公開查詢看不到私人草稿，寫入前另用受保護工作重查。JSON 含 previous、base、source、current、impact、version、changes、migrationReview 和 notes。預演不寫版本、標籤、PR、映像或公告。

若匿名 GitHub API 額度耗盡，可用已登入的 gh 在私有暫存目錄保存唯讀清單。用同一清單重現預演，記下擷取時間，勿將未公開草稿資料提交 Git。受保護工作拒絕本機清單，始終重新查詢。

```sh
set -eo pipefail
umask 077
snapshot=$(mktemp -d)
gh api --paginate --slurp 'repos/YINLA-TEAM/YINLA/releases?per_page=100' |
  jq '[.[][] | {tag_name, prerelease, draft, published_at}]' > "$snapshot/releases.json"
gh api --paginate --slurp 'repos/YINLA-TEAM/YINLA/tags?per_page=100' |
  jq '[.[][] | {name, commit:{sha:.commit.sha}}]' > "$snapshot/tags.json"
latest=$(gh api repos/YINLA-TEAM/YINLA/releases/latest --jq .tag_name)
jq -n --slurpfile r "$snapshot/releases.json" --slurpfile t "$snapshot/tags.json" --arg v "$latest" \
  '{releases:$r[0], tags:$t[0], latest:$v}' > "$snapshot/inventory.json"
npm run --silent release:plan -- "$(git rev-parse HEAD)" --inventory "$snapshot/inventory.json"
```

[規劃器](../scripts/generate-release-notes.js) 分頁讀取 GitHub Releases 和 tags。僅接受標準裸數字 X.Y.Z，排除草稿、prerelease 和非規範名稱，最高有效穩定版須與 latest、遠端 tag 和本機解開後的 commit 一致，且目標沿單一父鏈可回到基準。查核基準的 package、lock 和 changelog。新版本撞到任何 tag 或 release（含草稿）即停止。發布端只允許重新確認指定的同一份草稿或正式版。

自基準後取所有 [impact](../commit.md) 的最高值一次，遵循 [SemVer](https://semver.org/) 並明訂 0.x 行為。none 不發布，patch 加一修訂號，minor 加一次版號並歸零修訂號。breaking 在 0.x 提高次版號，1.x 起提高主版號並歸零其餘欄位，須審核遷移。依賴版本和提交數不參與計算。若要明確核准主版里程碑，以獨立審查的 `release/milestone.json` 指定例如 `{"from":"0.29.0","to":"1.0.0","reason":"Approve the stable public contract"}`。僅對完全一致的先前穩定版有效，須有可發布內容，只可升到下一個 X.0.0。0.x 不自動升到 1.0.0。

條目依類別和提交順序產出，繁中優先、英文折疊，附每筆來源 SHA 和穩定版至完整來源 SHA 的比較。發布後另附已驗證的版本提交。Release PR 只更新 package.json 及 package-lock.json 的頂層和根套件版本、[CHANGELOG.md](../CHANGELOG.md)，不重新解析依賴。bot 顯示 package 及 revision，無映像 revision 的本機建置顯示 local。CI 驗證 OCI version、完整 revision、映像平台與離線啟動，release tag 與版本映像用相同數字。

## 首次遷移

[一次性清單](../release/bootstrap.json) 逐筆列出 [0.28.0 到 #8 的 13 筆提交](https://github.com/YINLA-TEAM/YINLA/compare/0.28.0...2e652e2e4a009bef3f4e708188510250fbc859c3)。第一段為 main 的五筆，後八筆為 #8。每筆有原始 SHA、等級、理由和對應條目。只有基準 `6675e9067c664b6a826d3c1abbfe6a834914e55d` 允許歷史 package 0.22.4 與 tag 0.28.0 的已知差異。第 13 筆 `2e652e2e4a009bef3f4e708188510250fbc859c3` 之後全面採用新規則。rebase 後逐筆比對順序、tree、作者、作者時間及完整訊息，保留原 SHA 並連到實際提交。任何不合均停止人工核對。不得擴大例外範圍。

- 工程初審為 6 筆內部、5 筆 patch、2 筆 breaking。`a4c4292` 僅引入發布工具，沒有產品新功能。`d6f6089` 使原本只靠 EXPTECH_API_KEY 和預設服務的摘要配置失效。依維運手冊遷移 LiteLLM 設定，未核准時關閉摘要。`398c62f` 退出 Bun 開發流程與 Node 20 容器，改用固定 Node、npm 和非 root 資料卷。
- 另查 GuildMembers intent、邀請權限、管理員設定、歡迎角色階層和 4096 字元上限，移除設定會清除同伺服器同類的重複紀錄。先檢查現存資料，不自動遷移或建立索引。
- 保留 **0.28.1 候選**。依目前部署契約建議首次 **0.29.0**。維護者須核准此分類和遷移，或在恢復相容性、確認原行為不屬公開契約後，透過審查調整清單的影響、條目和理由並重跑驗證。不得直接手填 patch 跳過決策。

## 受保護的工作

[main.yml](../.github/workflows/main.yml) 串行處理可信 main push。重新執行完整 Verify，成功後才唯讀計畫。`YINLA_RELEASE_MODE` 未設定或為 `dry-run` 時只輸出摘要。`draft` 才開放 Release PR、不可變映像與 GitHub 草稿，**已涉及 registry 寫入**。`stable` 另允許[正式發布工作](../.github/workflows/release-announcement.yml)。任何模式都不部署。環境核准前凍結目標，不能以變數替代人工保護。

| 工作與環境 | 授權與行為 |
| --- | --- |
| plan | contents read。核對當前 main、基準、條目和版本，輸出計畫雜湊。無更新時跳過。 |
| prepare · release-pr | main 限定。contents 和 pull-requests write。按計畫重算，使用 Git Data API 產生 release/yinla-完整來源SHA 分支與唯一草稿。相同來源重用或更新，遇到其他來源只關閉可識別且仍是草稿的舊 PR，再開新草稿。審查中或所有權異常時停止。不強推、不自動合併。 |
| stage · release-image | main 限定。核對合併的工具 PR、核准者寫入權、被審查 tree 和父提交，下載同次 run 的已掃描映像並檢查 artifact 與 tar 雜湊。環境提供 DOCKERHUB_USERNAME、DOCKERHUB_TOKEN。推 sha-完整SHA-run-attempt，讀回 manifest 核對 image config，建立相同 digest 的版本標籤。保存先前 latest digest、run、attempt、tar SHA-256、config 和 manifest digest。 |
| draft · release-draft | main 限定。核對相同收據、唯讀查 registry，以 contents write 建立指定 SHA 的 GitHub 草稿。標題 YINLA vX.Y.Z。 |
| publish · release-publish | main 手動 dispatch 輸入核准的 release ID，或保護的數字標籤發出 published 事件。驗證最新 main、PR、草稿全文、版本、收據、映像及防撞條件。若仍是草稿才以 contents write 正式發布。 |
| promote · production | 另行核准。相同來源限制，GitHub 唯讀。只在穩定版、tag SHA 與版本映像全部一致時以受保護 Docker Hub 憑證將相同 manifest 指向 latest。先前 digest 漂移即停。 |
| announce · release-announcement | 另行核准。相同來源限制。確認 latest digest 後使用 DISCORD_RELEASE_WEBHOOK_URL，contents write 用於保留及完成送達標記。禁用提及，只傳固定摘要、遷移警示與完整 Release 連結。 |

發版時以已驗證的 image.tar 內指定標籤的設定檔內容計算 config digest，另行核對版本、平台及 revision。Docker inspect 的 ID 也可能是 manifest 或 OCI index 的 digest。若 ID 與 config 不同，registry 的最上層 digest 必須等於該 ID。索引限一份 linux/amd64 映像及連回它的 attestation，逐層驗證 manifest 位元組及 config 引用。升版沿用最上層原始位元組。這些檢查未驗證 attestation 簽章。若 registry 改寫格式，停止對帳。

DOCKERHUB_USERNAME 為各映像查詢工作可讀的變數。正式流程各工作以 actions read 檢查成功的 main push run、SHA 和收據雜湊命名的 artifact。保留 30 天。只接受對應的 GitHub Actions bot PR 與草稿。流程假設所有受保護寫入者遵守同一個發版凍結期，跨 GitHub、Docker Hub 和 Discord 沒有原子交易。

[GitHub 事件規則](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) 使 GITHUB_TOKEN 建立或更新的 PR 可能等待有寫入權限者在 PR 核准工作。須確認該 head 的六項結果；沒有檢查就阻擋合併。自動推送與發布不能假設會產生下一次工作。正式 dispatch 直接串接 publish、promote、announce。人工發布的 published 事件也走同一條序列。兩條入口共用 concurrency 和送達狀態。無需新增廣泛權限 token。

## 停止與復原

1. **計畫過期、版本碰撞、已合併的版本提交後又出現新提交**。凍結發版，對照 GitHub、main、tag、PR 和 registry。未合併的舊候選回到草稿再由當前 main 重新計畫。已合併的過期 intent 需維護者另行審查恢復方案，工具拒絕帶入其他變更。已發布歷史與不可變標籤一律保留。
2. **映像只有部分成功**。保留原 run、attempt 與收據，先核對 revision 標籤的 config 和 manifest。重跑失敗工作，沿用原驗證 attempt。只有相同 config 和 digest 才能沿用。映像 tar 保留一天，過期且尚未寫入才可重新完整驗證。已寫入而證據不足時停止對帳，不靠重建覆蓋。
3. **草稿建立或發布結果不明**。先查現有 ID、SHA、草稿、標籤與 seal。不要重建同版本。草稿已存在而 run 未成功、收據過期、內容遭編輯或 main 已移動時，停止並交維護者核對。正式發布成功後若 promotion 失敗，先保留前一個 latest，核對穩定版與 digest，再用相同 ID 重跑受保護流程。latest 已相符就不再寫入。
4. **通知失敗**。送出前先把 yinla-discord-pending 寫進 Release。只對明確的 HTTP 429 有限次重試。逾時、5xx 或送達後標記失敗均停止自動重送。人工核對目標頻道與發送時間，已送達則以 yinla-discord-announced 替換 pending，確認未送達才移除 pending 並重新授權。保留原始收據與其餘本文。無法保證恰好一次。
5. **正式環境異常**。按[維運手冊](maintenance/operations.md) 使用已核准的上一個 digest 與相符設定回復，禁止以移動版本 tag 代替回復。

## 工具選擇

採用 DPIP 的[文件入口](https://github.com/ExpTechTW/DPIP/blob/49cef6afa6430e97ed6c4101c9ebc807913e8117/AGENTS.md)、[逐筆檢查](https://github.com/ExpTechTW/DPIP/blob/49cef6afa6430e97ed6c4101c9ebc807913e8117/tool/check/commits.sh)、[雙語摘錄](https://github.com/ExpTechTW/DPIP/blob/49cef6afa6430e97ed6c4101c9ebc807913e8117/tool/release/notes.sh)及[發布分工](https://github.com/ExpTechTW/DPIP/blob/49cef6afa6430e97ed6c4101c9ebc807913e8117/.github/workflows/release.yml)。保留 YINLA 的裸數字標籤和 Node 工具。[Release Please](https://github.com/googleapis/release-please) 已能處理 Node 版本檔和 Release PR，但預設可發布類型、覆寫和合併假設與此處雙語逐筆配對、歷史指紋、遷移決策不同。仍須另寫驗證與映像交付邏輯。共用現有 Node 入口可讓 CI 與發布使用同一套規則，沒有新增套件或發布用 AI。
