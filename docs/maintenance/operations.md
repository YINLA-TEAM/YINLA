# YINLA maintenance release runbook

The tentative version is 0.28.1. Validate this change as a unit. The npm lock, provider adapters, command registry and runtime permissions must travel together. Do not start a second polling instance on the same database. No schema or index migration is required.

## Build and test without bot credentials

Use jq and a complete Git history with tags. Keep credentials out of your build environment. Review all lockfile sources, integrity, lifecycle scripts and alerts before installing updates. The pinned Node 26.15.0 release includes npm 11.21.3. Run the same tests with 24.24.0 before using it as a fallback. Bun and its binary lockfile are retired.

```sh
npm ci --ignore-scripts --no-audit
npm ls --all
npm audit
npm audit signatures
npm run check:syntax
npm run lint
npm test
npm run coverage
npm run preflight
npm sbom --omit=dev --sbom-format=cyclonedx > /tmp/yinla-production.cdx.json
git archive HEAD | docker build --platform linux/amd64 -t yinla:review -
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges yinla:review node src/preflight.js
trivy image --scanners vuln --severity HIGH,CRITICAL --exit-code 1 yinla:review
```

- The release tests read tags 0.27.1 and 0.28.0. Translation tests include a loopback server. Automated tests do not require Discord, a database server or external provider keys. Add regression cases for any changed command, language, permission check or scheduler. Coverage thresholds on loaded source and scripts are 75% lines, 75% branches and 80% functions. Inspect the per-file report for missed critical paths.
- Build from a Git archive or an ephemeral clean CI checkout. Local source folders may also contain work in progress. The runtime loads [an explicit manifest](../../src/registry.json). Keep this synchronized with tracked modules. Confirm the image contains no environment files, development dependencies, cache or credentials. Refresh Alpine security pins together with the official Node digest. If the mirror retires a pinned package, review and rescan a new revision. Do not drop the scan or integrity checks.
- See [CI and release operations](../ci-release.md) for required checks, protected environments, release tools and policy. The default main workflow only verifies and plans. Follow the protected release procedure for registry changes. Identify any external watcher of the latest tag before merge. Never test production publication with a dummy release.

## Provision a separate staging environment

1. Use a new staging Discord application, disposable MongoDB database and dedicated test guilds. Keep the production bot offline from this environment. Limit DB credentials to the required database. Require verified TLS for remote traffic and a restricted network. Define `token`, `botId`, `databaseToken` and optional `bot_status` via a secrets manager or a private file outside the repository. See [.env.example](../../.env.example). Missing required configuration exits nonzero. Login replaces all global commands for that application. Confirm that the token and application ID belong together first.
2. Enable Server Members Intent. Guilds and GuildMembers are the only gateway intents. Grant View Channel, Send Messages and Embed Links. Grant Manage Roles only where welcome roles are needed. Verify role hierarchy and channel overrides. Do not give the bot Administrator. Check existing welcomes for administrator, managed, stale or higher roles that will now be skipped. Existing subscriptions remain keyed by Guild and Channel.
3. Review an authorized, read-only count of duplicate Guild records in each settings collection before moving traffic. Resolve duplicates with their owners. No bulk cleanup or unique index is applied automatically. An explicit removal clears that guild's rows for that setting, including duplicates. Concurrent settings changes in a guild are rejected while one is pending.
4. Set `cwa_key` for CWA data. Two earthquake feeds plus the weather feed at 15 seconds use up to 17,280 polls per day per instance before manual queries. Check the account's actual request and byte limits against the [CWA FAQ](https://opendata.cwa.gov.tw/faq). Without this key all three polls stay off. Set `moenv_key` to populate the restroom cache. It refreshes when stale at startup or lookup and on day 5 monthly. CPC uses Sunday 12:10 and LeetCode uses 08:10 daily if `leetcode_channel` is configured. All schedules use Asia/Taipei. When enabling LeetCode, allow reads and upserts on the dedicated `leetcodeDeliveries` collection. It stores one latest confirmed date per configured channel ID. Check the last manual send before the first run or a rollback. Old versions do not read this receipt.
5. Send commands to `logs_channel` and errors to `error_channel`. If the latter is unset or empty, errors use `logs_channel` as in 0.29.0. Both streams may share a restricted guild text channel. Without either setting, errors still produce sanitized console diagnostics. An unavailable or unrestricted destination produces a local warning without forwarding to another channel. Deny View Channel to everyone and audit role and member overrides individually. The bot checks the effective everyone permission before each embed. Allow only designated operators and the bot. Define a retention window, deletion process and cross-server disclosure policy before enabling. Check both destinations with synthetic data after migration. Correlate by interaction ID. Expect invoking user, server, channel and command references, server name, time and build, plus allowlisted error details. Identical failures in the same command, guild and channel may coalesce for 30 seconds. Never enable HTTP body, URL or token tracing. Configure separate private `report_channel` and `log_channel` for form submissions and official weather summaries. Those two still default to `logs_channel`. Form submissions contain user-entered text. Review access to all four destinations.
6. Leave AI credentials blank unless authorized. Set `LITELLM_API_KEY` and `LITELLM_MODEL`. Use the approved proxy base for `LITELLM_PROXY_URL`. The bot appends `/chat/completions` exactly once. Include `/v1` only if the proxy requires it. There is no default model, alternate provider or fallback to EXPTECH_API_KEY. Use HTTPS except for loopback development. The legacy WEATHER_ALERT_AI_MODEL and WEATHER_ALERT_AI_BASE_URL aliases apply when their replacements are absent. Confirm consent, processing terms, cost and limits before enabling a server's AI setting. Verify that only official alerts are sent. Rotate WEATHER_ALERT_AI_CACHE_VERSION when changing provider or policy. Cache path defaults to /bot/src/data/weatherAlertSummaries.json and accepts WEATHER_ALERT_AI_CACHE_PATH. Never send translation text through this proxy.
7. Review the [translation provider decision](../translation.md), [Discord developer terms](https://support-dev.discord.com/hc/en-us/articles/8562894815383-Discord-Developer-Terms-of-Service) and user notice, including authority to process messages by other authors. Obtain a maintainer decision on third-party processing and network routing before rollout. Prevent URL and body logging in any intermediaries.

### Weather summary diagnostics

Only an explicit guild opt-in enables summaries for queries and polls. Each batch shares a 20-second AI deadline, including cache access. Each generation allows 4,096 completion tokens, including any non-visible tokens. Review provider limits before enabling. Only a completed response with at most 100 display characters can accompany the first official segment. A failed summary never schedules a separate alert.

Error Logs use `weather_alert_ai` for commands and `WEAA_AI` for scheduled delivery. Inspect the code and observed HTTP status without collecting keys, URLs, prompts or provider bodies.

- `AI_CONFIG`, `AI_AUTH`, `AI_DENIED`, `AI_MODEL` indicate missing or invalid settings, authentication, access or model errors. Verify the approved settings and permissions.
- `AI_TIMEOUT`, `AI_RATE_LIMIT`, `AI_REQUEST`, `AI_PROVIDER` indicate a deadline, throttling, rejected request or upstream failure. Check the proxy health and budget. There are two concurrent generations at most. Failed keys cool down for 60 seconds. Authentication, access, model and rate errors also pause new generations across keys for 60 seconds.
- `AI_TRUNCATED` indicates a length stop. `AI_MALFORMED` covers missing or unsafe output and other non-successful completion reasons. Do not publish partial responses.
- `AI_CACHE_READ` blocks generation to avoid replacing an unreadable cache or paying for previously generated summaries. `AI_CACHE_WRITE` keeps validated summaries in memory, up to 256 entries. A restart loses unsaved entries and cooldowns. Verify UID 1000 can read the file and create and rename files in the mounted directory. Preserve the existing version 1 cache when diagnosing permissions.

## Staging acceptance checklist

Use synthetic messages and private test channels. Obtain approval for any real API usage and do not incur new costs. Record image digest, source commit, times, redacted event counts and tester. Record untested cases explicitly.

- [ ] Verify the image signature or digest from a trusted registry receipt. Use the unprivileged runtime. Ensure /bot/src/data is a writable volume for UID 1000. Test the offline preflight, then a controlled launch. Verify the database connected, registration succeeded, gateway became ready and the expected version appeared. A running PID alone is insufficient. Use supervisor logs and a staging command probe. No inbound HTTP port is required.
- [ ] Inspect 30 registered commands, Traditional Chinese names, help categories, private responses, expiry and permission denial. Exercise all four settings in two guilds. Verify create, update where supported, removal, invalid role, inaccessible channel, welcome mention and isolation. Confirm the invitation targets the staging app. Check bot, user and server information, avatar and the redacted report route.
- [ ] On the approved network, use non-sensitive text for four context translators and /translator. Include a 500-unit input. Confirm other users cannot see replies, and that no text reaches logs. Stop on blocking or rate limiting. No circumvention.
- [ ] Compare earthquake number, location, time, depth, magnitude, intensity, links and image to CWA. Check both feeds. A delayed image must not delay text. Compare a real public weather alert and its locations to the official version. Validate a second poll, a changed alert, restart, delivery failure, revoked permissions and malformed feeds using controlled fixtures when no event occurs. Do not create public disaster messages.
- [ ] Test summaries off and unavailable. Confirm full official text is preserved. Verify the approved summary path only if authorized. An AI response must be labeled and may not replace official text. Test missing CWA/MOENV keys, provider delay, invalid responses and database disconnect. Check station, forecast, UV, radar and typhoon links.
- [ ] Check CPC dates/prices, all five CPBL game views and standings, YouBike capacity and area isolation, metro status against the operator, restroom autocomplete, test-only daily task and actual upstream terms. Verify failed refresh leaves the previous cache usable.
- [ ] Send SIGTERM, allow at least 20 seconds, check that pending work drains and the instance stops. Start one replacement and inspect the next two poll intervals. Check command latency, duplicates, failed delivery, provider throttling, memory and database errors through an agreed observation window.

## Production migration and rollback

Requires separate approval. Preserve a verified backup, the last known-good immutable image digest, versioned secret references, volume ownership, command list, roles, database settings and rollback owner. Confirm the target and rollback digests can be pulled. A historical latest tag alone is inadequate. Do not assume an older vulnerable image is safe to restore.

An example for an authorized operator with a pre-provisioned volume and immutable IMAGE reference follows.

```sh
docker run -d --name yinla --restart unless-stopped --stop-timeout 25 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --env-file "$PRIVATE_ENV_FILE" --mount type=volume,source=yinla-data,target=/bot/src/data \
  "$IMAGE"
```

- Stop the old scheduler gracefully before starting a replacement. Retain its stopped instance under a distinct name. Rehearse rollback and use a controlled maintenance window. Verify startup, a private utility, a private translation, subscriptions, data freshness and the next two polling cycles. Compare the deployed digest with the receipt.
- Stop on missing official content, wrong destination, repeated notifications, new data disclosure, gateway instability, registration failure or material error increases. On a privacy incident isolate the affected service and preserve minimal private evidence. Notify the incident owner before resuming delivery.
- Stop the candidate, confirm its jobs are gone, restore the previous approved digest, matching configuration, previous runtime permissions and cache volume. Start one instance. Verify global command registration and compare Mongo checkpoints against successful Discord deliveries. Reconcile potentially missing or duplicate events with an operator. Do not blindly restore a stale database or republish old alerts.
- Discord delivery and database acknowledgement are separate operations. A crash between them may duplicate a notification. Only the newest item of each earthquake feed is selected. Events can be missed during downtime. A CPC outage at its weekly tick may defer delivery. Use official sources to cover gaps.
