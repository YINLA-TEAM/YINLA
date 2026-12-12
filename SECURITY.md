# Security and responsible disclosure

Report issues affecting the current stable release or the proposed maintenance version privately. Use [GitHub private reporting](https://github.com/YINLA-TEAM/YINLA/security/advisories/new) when available. If unavailable, contact the [maintainer](https://github.com/YinCheng0106) through the [support community](https://discord.gg/mnCHdBbh65) to arrange a private channel. Only request a private contact in public. Avoid posting details in issues, Discord channels, PRs or the bot's report form.

Include the revision, affected component, impact and minimal redacted reproduction using test data. Omit tokens, URLs containing credentials, real Discord content, user IDs, database records and raw logs. Use a test application and synthetic examples. Avoid accessing other users' systems or data. Coordinate disclosure after remediation and verification. No response time or bounty is guaranteed.

Maintainers should restrict access, preserve timestamps, digests and redacted evidence, isolate suspect builds and check historical locks and images. If compromise is credible, stop executing the affected artifacts. Coordinate containment and approved revocation and replacement of affected credentials from a clean environment. Rebuild from reviewed sources, check audit trails and confirm remediation before resuming.

## 資安通報

請私下通報正式版或維護候選版的安全問題。若 GitHub 未開放私人通報，請透過[支援社群](https://discord.gg/mnCHdBbh65)向[維護者](https://github.com/YinCheng0106)索取私密聯絡方式。公開場合只提出聯絡需求，勿公布細節。機器人回報表單也不適合傳送敏感資料。

請附版本、影響範圍及使用測試資料的最小重現步驟。請移除權杖、帶憑證網址、身分資訊、私人訊息、資料庫內容與原始日誌。請勿測試他人系統。修補與驗證完成後再協調揭露時間。
