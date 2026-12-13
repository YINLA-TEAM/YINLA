<p align="center">
  <img src="./assets/yinla-readme-splash-compact.png" alt="YINLA：在 Discord 取得天氣、翻譯、棒球與地震資訊" width="100%" />
</p>

<!-- README-I18N:START -->

[English](./README.md) | **繁體中文（台灣）**

<!-- README-I18N:END -->

# YINLA

> 為 Discord 社群打造的臺灣資訊助理：把公共資訊、即時通知與日常查詢整合在同一個機器人裡。

[![Discord](https://img.shields.io/discord/1031159028505641011?color=5865F2&label=Discord&logo=discord&logoColor=white&style=flat-square)](https://discord.gg/mnCHdBbh65)
[![授權條款：GPL v3](https://img.shields.io/badge/License-GPL%20v3-blue.svg?style=flat-square)](./License)
[![執行環境](https://img.shields.io/badge/runtime-Node.js%2026%20LTS-111111?style=flat-square)](./package.json)

YINLA 把以臺灣為主的資訊服務帶進 Discord。你可以查詢天氣與災害資訊、追蹤中華職棒、查看交通與生活服務、翻譯文字，並為伺服器設定各式推播。無論是直接使用公開機器人，或自行部署一套專屬版本，都能快速開始。

## YINLA 可以做什麼？

| 類別 | 重點功能 |
| --- | --- |
| 氣象與防災 | 氣象署天氣小幫手、測站資料、紫外線、雷達回波、颱風資訊、地震報告與天氣警特報。 |
| 社群推播 | 可設定天氣警特報 AI 摘要、地震報告、中油油價與新成員歡迎訊息。 |
| 運動資訊 | 中華職棒即時比分、戰績與詳細賽事資訊。 |
| 臺灣日常服務 | YouBike 即時站點、臺北捷運營運狀況、公共廁所查詢與中油油價。 |
| 實用工具 | Slash 指令翻譯、訊息右鍵翻譯成中／英／日／韓文、Discord 資訊工具與問題回報。 |

## 使用公開機器人

1. [邀請 YINLA 加入你的 Discord 伺服器](https://discord.com/oauth2/authorize?client_id=914150570250625044&permissions=19456&integration_type=0&scope=applications.commands+bot)。
2. 在任一頻道輸入 `/help`，從選單瀏覽可用指令與說明。
3. 若要啟用推播，請由伺服器管理員設定相應的 `/setup-*` 指令。

需要協助或想回報問題，請加入[支援伺服器](https://discord.gg/mnCHdBbh65)，或到 [Issues](https://github.com/YINLA-TEAM/YINLA/issues) 提出回報。

## 指令總覽

當 Discord 語言設為繁體中文（臺灣）時，會顯示中文在地化的指令名稱；下表保留 API 使用的英文識別名稱。

| 想做的事 | 指令 |
| --- | --- |
| 基本操作與 Discord 工具 | `/help`、`/invite`、`/bot-info`、`/server-info`、`/user-info`、`getAvatar`（使用者選單）、`/report` |
| 氣象、防災與警特報 | `/weather_tool`、`/weather_station`、`/weather_alert`、`/earthquake_report`、`/radar`、`/typhoon`、`/uv` |
| 中華職棒 | `/cpbl_score`、`/cpbl_standing`、`/cpbl_game` |
| 翻譯 | `/translator`，以及訊息右鍵選單翻譯 |
| 交通與生活資訊 | `/youbike`、`/mrt-trtc`、`/restroom`、`/cpc_oil` |
| 伺服器設定 | `/setup-weather-alert`、`/setup-eqchannel`、`/setup-cpcchannel`、`/setup-welcome` |

### 推播與隱私

只有伺服器管理員可以設定推播。請在目標頻道授予機器人檢視頻道、傳送訊息及嵌入連結的權限。需要自動指派歡迎身分組時，才另外授予管理身分組權限，並將機器人排在目標身分組上方。不可指派整合服務管理的身分組、@everyone 或具管理員權限的身分組。

伺服器可選擇啟用氣象警特報 AI 摘要。LiteLLM 只接收氣象署公開警特報，推播保留官方原文，摘要失敗仍可閱讀原文。請同時參考政府官方防災管道。

翻譯會將選定文字傳給非官方 Google 端點，Discord 回覆僅本人可見。請勿傳送機密或未獲授權的內容。問題回報會把填寫的標題及內容傳到機器人維護者設定的頻道。資安問題請走[私密通報管道](SECURITY.md)。詳見[翻譯服務評估](docs/translation.md)。

為調查濫用與排除故障，維運人員的私密頻道可接收呼叫者的 Discord ID、伺服器名稱與 ID、頻道、指令與互動 ID、指令名稱、時間、版本及過濾後的錯誤資訊。維運紀錄不含指令參數、訊息或翻譯內容。自架者應限制讀取權，訂定保存及刪除程序，詳見[維運檢查表](docs/maintenance/operations.md)。

## 自行部署與開發

使用 Node.js 26.15.0 LTS 和 npm 11.21.3，另已測試 Node 24.24.0。以 npm 鎖檔為準。請在不含憑證的乾淨環境審查相依套件並測試。

```sh
npm ci --ignore-scripts --no-audit
npm run check:syntax
npm run lint
npm run coverage
npm audit
npm run preflight
```

離線預檢只載入指令與事件。測試使用本機測試資料及包含發行標籤的 Git 歷史。新增或移動指令、元件及事件時請同步更新[註冊清單](src/registry.json)。升級套件前請閱讀 [CI 與發版說明](docs/ci-release.md)。

開發請先閱讀[貢獻指南](CONTRIBUTING.md)、[開發入口](AGENTS.md)、[架構](ARCHITECTURE.md)與[更新日誌](CHANGELOG.md)。驗證需要完整 Git 歷史、發行標籤及 jq。

經核准後，將 [.env.example](.env.example) 複製到私密的 .env，填入獨立的測試應用程式、權杖與資料庫。歡迎功能需要 Server Members Intent。[訊息選單指令](https://docs.discord.com/developers/events/gateway#message-content-intent)不需要 Message Content Intent。依測試項目設定外部服務金鑰。執行 `npm start` 會改寫該應用程式的全域指令並啟動排程。

```sh
git archive HEAD | docker build --platform linux/amd64 -t yinla:review -
docker run --rm --network none --cap-drop ALL yinla:review node src/preflight.js
```

正式作業請依[部署、移轉及回滾檢查表](docs/maintenance/operations.md)進行。請勿提交環境變數、執行期快取或日誌。另見[後續功能研究](docs/maintenance/roadmap.md)。

## 授權條款

YINLA 採用 [GNU General Public License v3.0](./License) 授權。

## 製作與維護

由 [YinCheng](https://github.com/YinCheng0106) 建立與維護。
