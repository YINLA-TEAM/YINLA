const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { once } = require("node:events");
const { Client, request } = require("undici");
const {
  createTranslationService,
  normalizeTarget,
  TranslationError,
} = require("../src/services/translation");

function body(text = "早安") {
  return JSON.stringify([[[text, "good morning"], [null, null]], null, "en", null, null, null, null, null, [["en"]]]);
}

// Route the real v3 package through a local Undici client, including its
// HTTP status handling, JSON parser, and response stream cancellation.
async function localService(t, respond, options = {}) {
  const requests = [];
  const delays = [];
  const server = http.createServer((req, res) => {
    requests.push({ method: req.method, url: new URL(req.url, "http://localhost") });
    respond(res, requests.length);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const origin = "http://127.0.0.1:" + server.address().port;
  const translate = createTranslationService({
    createClient: (settings) => new Client(origin, settings),
    delay: async (ms) => delays.push(ms),
    ...options,
  });
  return { translate, requests, delays, origin };
}

test("the old unconditional JSON read throws on HTML and v3 returns a safe error", async (t) => {
  const { translate, requests, origin } = await localService(t, (res) => {
    res.writeHead(403, { "Content-Type": "text/html" });
    res.end("<html><head>test fixture</head></html>");
  });
  const legacy = await request(origin);
  await assert.rejects(legacy.body.json(), SyntaxError);
  await assert.rejects(translate("example", "en"), { kind: "blocked", status: 403 });
  await assert.rejects(translate("example", "en"), { kind: "limited" });
  assert.equal(requests.length, 2);
});

test("validate input before dispatch, preserving the UTF-16 length boundary", async (t) => {
  const { translate, requests } = await localService(t, (res) => res.end(body()));
  for (const value of [null, undefined, {}, "", " \t\r\n "]) {
    await assert.rejects(translate(value, "en"), { kind: "empty" });
  }
  await assert.rejects(translate("😀".repeat(250) + "x", "en"), { kind: "long" });
  for (const value of ["constructor", "auto", null, "en-US", "unknown", {}]) {
    await assert.rejects(translate("sample", value), { kind: "unsupported" });
  }
  assert.equal(requests.length, 0);
  assert.equal(await translate("😀".repeat(250), "zh-tw"), "早安");
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].url.searchParams.get("tl"), "zh-TW");
  assert.equal(requests[0].url.searchParams.has("tk"), false);
  assert.equal(normalizeTarget("ZH-CN"), "zh-CN");
  assert.equal(normalizeTarget("iw"), "iw");
});

test("HTML with HTTP 200, invalid JSON and invalid schemas never trigger retries", async (t) => {
  const samples = [
    "<html>denied</html>", "{", "null", "{}", '[["string"]]',
    body(123), body({ secret: "fixture" }), body("   "),
    JSON.stringify([[["ok"]], null, "en", null, null, null, null, null, "en"]),
    JSON.stringify({ 0: [["ok"]], 2: "en", 8: [["en"]] }),
  ];
  const { translate, requests, delays } = await localService(t, (res, i) => res.end(samples[i - 1]));
  for (const sample of samples) {
    await assert.rejects(translate("fixture", "en"), (error) => {
      assert.ok(error instanceof TranslationError);
      assert.equal(error.kind, "invalid");
      assert.equal(error.cause, undefined);
      assert.equal(error.status, 200);
      assert.ok(!error.stack.includes(sample));
      return true;
    });
  }
  assert.equal(requests.length, samples.length);
  assert.deepEqual(delays, []);
});

test("oversized upstream response is rejected", async (t) => {
  const { translate, requests } = await localService(t, (res) => res.end(body("a".repeat(140_000))));
  await assert.rejects(translate("test", "en"), { kind: "invalid" });
  assert.equal(requests.length, 1);
});

for (const [status, retryAfter, expiresAt] of [
  [429, "120", 120_000],
  [429, "invalid", 60_000],
  [503, new Date(90_000).toUTCString(), 90_000],
]) {
  test("honor " + status + " Retry-After " + retryAfter, async (t) => {
    let now = 0;
    const { translate, requests, delays } = await localService(t, (res, i) => {
      if (i === 1) res.writeHead(status, { "Retry-After": retryAfter });
      res.end(body());
    }, { now: () => now });
    await assert.rejects(translate("test", "ja"), { kind: status === 429 ? "limited" : "unavailable" });
    now = expiresAt - 1;
    await assert.rejects(translate("test", "ko"), { kind: "limited" });
    assert.equal(requests.length, 1);
    now++;
    assert.equal(await translate("test", "zh-tw"), "早安");
    assert.deepEqual(delays, []);
  });
}

test("retry a transient 502 once with bounded jitter", async (t) => {
  const { translate, requests, delays } = await localService(t, (res, i) => {
    if (i === 1) res.writeHead(502);
    res.end(body());
  });
  assert.equal(await translate("example", "zh-TW"), "早安");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url.pathname, "/translate_a/single");
  assert.equal(requests[0].url.searchParams.get("q"), "example");
  assert.equal(delays.length, 1);
  assert.ok(delays[0] >= 250 && delays[0] < 500);
});

for (const [status, count] of [[400, 1], [500, 1], [503, 2], [504, 2], ["network", 2]]) {
  test("bound attempts for " + status, async (t) => {
    const { translate, requests } = await localService(t, (res) => {
      if (status === "network") return res.destroy();
      res.writeHead(status).end("unexpected");
    });
    await assert.rejects(translate("example", "zh-tw"), { kind: "unavailable" });
    assert.equal(requests.length, count);
  });
}

test("a deadline aborts the stalled HTTP response and closes its socket", { timeout: 10_000 }, async (t) => {
  const { promise: closed, resolve: confirmClose } = Promise.withResolvers();
  const { translate, requests } = await localService(t, (res) => {
    res.on("close", confirmClose);
    res.write("[");
  }, { timeoutMs: 1000 });
  await assert.rejects(translate("example", "ja"), { kind: "timeout" });
  await closed;
  assert.equal(requests.length, 1);
});

test("reject excess concurrent work and recover after completion", { timeout: 10_000 }, async (t) => {
  const pending = [];
  const { promise: started, resolve: ready } = Promise.withResolvers();
  const { translate, requests } = await localService(t, (res, i) => {
    if (i > 4) return res.end(body());
    pending.push(res);
    if (i === 4) ready();
  });
  const inFlight = Promise.all(Array.from({ length: 4 }, () => translate("example", "ko")));
  await started;
  await assert.rejects(translate("example", "en"), { kind: "busy" });
  for (const res of pending) res.end(body());
  await inFlight;
  assert.equal(await translate("example", "zh-tw"), "早安");
  assert.equal(requests.length, 5);
});

test("transport timeouts are not retried and their details stay private", async () => {
  let attempts = 0;
  const translate = createTranslationService({
    createClient() {
      attempts++;
      throw Object.assign(new Error("fixture-private"), { code: "UND_ERR_CONNECT_TIMEOUT" });
    },
  });
  await assert.rejects(translate("example", "en"), (error) => {
    assert.equal(error.kind, "timeout");
    assert.doesNotMatch(error.stack, /fixture-private/);
    return true;
  });
  assert.equal(attempts, 1);
});
