const assert = require("node:assert/strict");
const test = require("node:test");

const {
  ANNOUNCEMENT_MARKER,
  announceRelease,
  buildAnnouncementPayload,
  isEligibleRelease,
  sendDiscordWebhook,
} = require("../scripts/announce-release");
const {
  validateVersion,
} = require("../scripts/generate-release-notes");

function response(status, payload, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => payload,
  };
}

test("只接受未加 v 的穩定版 SemVer", () => {
  assert.equal(validateVersion("0.28.1"), "0.28.1");
  assert.throws(() => validateVersion("v0.28.1"));
  assert.throws(() => validateVersion("0.28.1-beta.1"));
});

test("Discord payload 會禁止提及、移除去重標記並保留 Release 連結", () => {
  const payload = buildAnnouncementPayload({
    id: 1,
    name: "YINLA v0.28.1",
    tag_name: "0.28.1",
    body: "## 更新\n\n- 修正推播\n\n<!-- yinla-discord-announced -->",
    html_url: "https://github.com/YINLA-TEAM/YINLA/releases/tag/0.28.1",
    published_at: "2026-08-20T00:00:00Z",
  });

  assert.deepEqual(payload.allowed_mentions, { parse: [] });
  assert.doesNotMatch(payload.embeds[0].description, /yinla-discord-announced/);
  assert.match(payload.embeds[0].description, /閱讀完整 Release/);
  assert.ok(payload.embeds[0].description.length <= 4096);
});

test("只有已發布的正式版可公告，Webhook 會依 429 指示重試", async () => {
  assert.equal(isEligibleRelease({ draft: false, prerelease: false, published_at: "2026-08-20T00:00:00Z" }), true);
  assert.equal(isEligibleRelease({ draft: false, prerelease: true, published_at: "2026-08-20T00:00:00Z" }), false);

  let calls = 0;
  const delays = [];
  await sendDiscordWebhook({ content: "test" }, {
    webhookUrl: "https://discord.com/api/webhooks/1/token",
    fetchFn: async () => {
      calls += 1;
      return calls === 1
        ? response(429, { retry_after: 0.001 })
        : response(200, { id: "123456789012345678" });
    },
    sleepFn: async (delay) => delays.push(delay),
  });

  assert.equal(calls, 2);
  assert.equal(delays.length, 1);
});

test("已寫入送達標記的 Release 不會再次呼叫 Discord", async () => {
  let calls = 0;
  const result = await announceRelease({
    id: 1,
    draft: false,
    prerelease: false,
    published_at: "2026-08-20T00:00:00Z",
    body: `更新完成\n${ANNOUNCEMENT_MARKER}`,
  }, {
    fetchFn: async () => {
      calls += 1;
      return response(200, {});
    },
  });

  assert.deepEqual(result, { skipped: "already-announced" });
  assert.equal(calls, 0);
});

test("Reject invalid webhook endpoints before sending any content", async () => {
  let requests = 0;
  for (const webhookUrl of ["http://discord.com/api/webhooks/1/token", "https://discord.com.example.test/api/webhooks/1/token", "https://user@discord.com/api/webhooks/1/token", "https://discord.com/api/other"]) {
    await assert.rejects(sendDiscordWebhook({}, {
      webhookUrl,
      fetchFn: async () => {
        requests++;
        return response(200, {});
      },
    }));
  }
  assert.equal(requests, 0);
});

test("Bound Discord retry delays and avoid arbitrary URL leaks", async () => {
  const webhookUrl = "https://discord.com/api/webhooks/1/token";
  const attempts = [];
  const delays = [];
  await assert.rejects(sendDiscordWebhook({}, {
    webhookUrl,
    fetchFn: async (url, options) => {
      attempts.push(options);
      return response(429, { retry_after: 999 });
    },
    sleepFn: async (ms) => delays.push(ms),
  }));
  assert.equal(attempts.length, 1);
  assert.deepEqual(delays, []);
  assert.equal(attempts[0].redirect, "error");
  assert.ok(attempts[0].signal instanceof AbortSignal);
  await assert.rejects(sendDiscordWebhook({}, {
    webhookUrl, fetchFn: async () => { throw new Error(webhookUrl); },
  }), { name: "Error", message: "Release 公告請求失敗或逾時" });
});

const { PENDING_MARKER } = require("../scripts/announce-release");
function delivery(failAt, receipt = response(200, { id: "123456789012345678" })) {
  const release = { id: 77, tag_name: "0.28.1", draft: false, prerelease: false,
    published_at: "2026-08-20T00:00:00Z", body: "Reviewed",
    html_url: "https://github.com/YINLA-TEAM/YINLA/releases/tag/0.28.1" };
  const sent = [];
  const options = {
    repository: "YINLA-TEAM/YINLA", token: "fixture",
    webhookUrl: "https://discord.com/api/webhooks/1/token",
    fetchFn: async (url, init) => {
      sent.push(init.method || "GET");
      assert.equal(init.redirect, "error");
      assert.ok(init.signal instanceof AbortSignal);
      if (init.method === "POST") assert.equal(init.headers.Authorization, undefined);
      if (sent.length === failAt) return response(503, {});
      if (init.method === "POST") {
        assert.equal(url.searchParams.get("wait"), "true");
        return receipt;
      }
      if (init.method === "PATCH") release.body = JSON.parse(init.body).body;
      return response(200, { ...release });
    },
  };
  return { release, sent, options };
}

test("reserve delivery before posting, then mark delivery on the current release", async () => {
  const { release, sent, options } = delivery();
  assert.deepEqual(await announceRelease({ ...release }, options), { announced: true });
  assert.deepEqual(sent, ["GET", "PATCH", "POST", "GET", "PATCH"]);
  assert.equal(release.body, "Reviewed\n\n" + ANNOUNCEMENT_MARKER);
  await announceRelease(release, options);
  assert.equal(sent.length, 5);
});

test("leave delivery pending when Discord returns no valid message receipt", async () => {
  for (const result of [response(204), new Response("invalid"), response(200, {}),
    response(200, { id: 123 }), response(200, { id: "invalid" })]) {
    const { release, sent, options } = delivery(null, result);
    await assert.rejects(announceRelease({ ...release }, options), /uncertain/);
    assert.ok(release.body.includes(PENDING_MARKER));
    await assert.rejects(announceRelease(release, options), /uncertain/);
    assert.deepEqual(sent, ["GET", "PATCH", "POST"]);
  }
});

for (const attempt of [1, 2, 3, 4, 5]) {
  test("stop on delivery failure at request " + attempt, async () => {
    const { release, sent, options } = delivery(attempt);
    await assert.rejects(announceRelease({ ...release }, options));
    assert.equal(sent.length, attempt);
    if (attempt >= 3) {
      assert.ok(release.body.includes(PENDING_MARKER));
      await assert.rejects(announceRelease(release, options), /uncertain/);
      assert.equal(sent.length, attempt);
    }
  });
}

test("summarize long notes and preserve the migration warning without untrusted content", () => {
  const { release } = delivery();
  release.name = "@everyone";
  release.body = "x".repeat(9000) + "### 不相容變更";
  const message = buildAnnouncementPayload(release);
  assert.ok(message.embeds[0].description.length < 4096);
  assert.match(message.embeds[0].description, /遷移/);
  assert.doesNotMatch(JSON.stringify(message), /@everyone|xxxx/);
  assert.throws(() => buildAnnouncementPayload({ ...release, html_url: "https://other.invalid" }));
});
