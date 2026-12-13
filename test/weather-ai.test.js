const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const axios = require("axios");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { ChannelType } = require("discord.js");
const { weatherDelivery } = require("../src/services/weatherAlertDelivery");
const { summarizeWeatherAlert } = require("../src/services/weatherAlertSummary");
const { diagnostics } = require("../src/utils/operationalLogs");

const alert = { type: "測試警報", content: "官方原文", locations: [] };
const response = (content, finish_reason = "stop") => ({
  status: 200, data: { choices: [{ message: { content }, finish_reason }] },
});
function setup(t) {
  const previous = process.env;
  process.env = {
    LITELLM_API_KEY: "private-key", LITELLM_PROXY_URL: "https://private.invalid/v1", LITELLM_MODEL: "private-model",
    WEATHER_ALERT_AI_CACHE_PATH: "/private-cache/summaries.json",
  };
  t.after(() => { process.env = previous; });
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  t.mock.method(fs, "stat", async () => { throw Object.assign(new Error(), { code: "ENOENT" }); });
  t.mock.method(fs, "mkdir", async () => { throw Object.assign(new Error("private-path"), { code: "EACCES" }); });
  return t.mock.method(axios, "post", async () => response("有效摘要"));
}

test("LiteLLM failures retain only approved categories and observed status", async t => {
  setup(t);
  for (const [status, code, detail] of [
    [401, "AI_AUTH"], [403, "AI_DENIED"], [429, "AI_RATE_LIMIT"], [504, "AI_TIMEOUT"],
    [400, "AI_MODEL", "model_not_found"], [404, "AI_REQUEST"], [503, "AI_PROVIDER"],
  ]) {
    const post = async () => {
      throw Object.assign(new Error("private-error"), {
        response: { status, data: { error: { code: detail, message: "private-response" } } },
      });
    };
    await assert.rejects(summarizeWeatherAlert(alert, post), error => {
      const info = diagnostics(error, "WEAA_AI");
      assert.equal(info.code, code);
      assert.equal(info.http, String(status));
      assert.doesNotMatch(JSON.stringify(error) + error.message, /private/);
      return true;
    });
  }
  await assert.rejects(summarizeWeatherAlert(alert, async () => {
    throw Object.assign(new Error("private"), { code: "ERR_CANCELED" });
  }), { code: "AI_TIMEOUT" });
  for (const [result, code] of [
    [response("", "length"), "AI_TRUNCATED"], [response("只回一半", "length"), "AI_TRUNCATED"],
    [response("摘要", null), "AI_MALFORMED"], [response("摘要", "content_filter"), "AI_MALFORMED"],
    [response("@everyone"), "AI_MALFORMED"], [response("not a summary"), "AI_MALFORMED"],
    [response([{ type: "reasoning", text: "不應顯示" }]), "AI_MALFORMED"],
    [response(["部分摘要", {}]), "AI_MALFORMED"],
    [{ status: 200, data: {} }, "AI_MALFORMED"],
  ]) {
    await assert.rejects(summarizeWeatherAlert(alert, async () => result), { code });
  }
});

test("missing LiteLLM configuration never uses legacy credentials and logs once to Error Logs", async t => {
  const post = setup(t);
  delete process.env.LITELLM_API_KEY;
  process.env.EXPTECH_API_KEY = "private-legacy";
  process.env.error_channel = "errors";
  const sent = [];
  const channel = {
    type: ChannelType.GuildText, guild: { roles: { everyone: {} } }, permissionsFor: () => ({ has: () => false }),
    send: message => sent.push(message),
  };
  const client = { on() {}, channels: { cache: new Map([["errors", channel]]) } };
  require("../src/functions/handlers/handleErrors")(client);
  const deliver = weatherDelivery(client, "/weather_alert");
  const official = [];
  for (const enabled of [false, true, true]) await deliver(alert, enabled, m => official.push(m.embeds[0].data.description));
  await nextTurn();
  assert.deepEqual(official, Array(3).fill(alert.content));
  assert.equal(post.mock.callCount(), 0);
  assert.equal(sent.length, 1);
  assert.match(JSON.stringify(sent), /AI_CONFIG/);
  assert.match(JSON.stringify(sent), /weather_alert_ai/);
  assert.doesNotMatch(JSON.stringify(sent), /private|官方原文/);
});

test("unreadable, unsupported and oversized caches do not trigger paid regeneration or overwrite data", async t => {
  const post = setup(t);
  const errors = [];
  const deliver = () => weatherDelivery({ sendErrorLog: e => errors.push(e.code) }, "排程推播");
  const read = t.mock.method(fs, "readFile", async () => "{");
  const send = t.mock.fn();
  fs.stat.mock.mockImplementation(async () => ({ size: 30 }));
  await deliver()(alert, true, send);
  read.mock.mockImplementation(async () => JSON.stringify({ version: 2, summaries: {} }));
  await deliver()(alert, true, send);
  fs.stat.mock.mockImplementation(async () => ({ size: 3 * 1024 * 1024 }));
  await deliver()(alert, true, send);
  fs.stat.mock.mockImplementation(async () => { throw Object.assign(new Error(), { code: "EACCES" }); });
  await deliver()(alert, true, send);
  assert.deepEqual(errors, Array(4).fill("AI_CACHE_READ"));
  assert.equal(send.mock.callCount(), 4);
  assert.equal(fs.mkdir.mock.callCount(), 0);
  assert.equal(post.mock.callCount(), 0);
});

test("a failed cache write keeps a single paid result and a single summary log", async t => {
  const post = setup(t);
  const errors = [];
  const client = { sendErrorLog(error, ctx, source) {
    errors.push(diagnostics(error, source));
    throw new Error("private-log");
  } };
  const log = t.mock.fn();
  const send = t.mock.fn();
  const deliver = () => weatherDelivery(client, "排程推播", { log })(alert, true, send);
  await Promise.all([deliver(), deliver()]);
  await deliver();
  await nextTurn();
  assert.equal(post.mock.callCount(), 1);
  assert.equal(send.mock.callCount(), 3);
  for (const call of send.mock.calls) assert.match(call.arguments[0].embeds[0].data.description, /有效摘要[\s\S]+官方原文$/);
  assert.equal(log.mock.callCount(), 1);
  assert.deepEqual(errors.map(e => [e.source, e.code]), [["WEAA_AI", "AI_CACHE_WRITE"]]);
  assert.doesNotMatch(JSON.stringify(console.warn.mock.calls), /private/);
});

test("failed generations cool down across deliveries without delaying official alerts", async t => {
  const post = setup(t);
  post.mock.mockImplementation(async () => response("", "length"));
  const input = { ...alert, content: "另一則" };
  const send = t.mock.fn();
  const errors = [];
  const client = { sendErrorLog(error) { errors.push(error.code); return new Promise(() => {}); } };
  for (let i = 0; i < 3; i++) await weatherDelivery(client, "排程推播")(input, true, send);
  assert.equal(send.mock.callCount(), 3);
  assert.equal(post.mock.callCount(), 1);
  assert.deepEqual(errors, ["AI_TRUNCATED"]);
});

test("the whole batch shares a deadline even if the summary or error log never settles", async t => {
  setup(t);
  const controller = new AbortController();
  const summarize = t.mock.fn(() => new Promise(() => {}));
  const send = t.mock.fn();
  const errors = [];
  const client = { sendErrorLog(error) { errors.push(error.code); return new Promise(() => {}); } };
  const deliver = weatherDelivery(client, "排程推播", { summarize, deadline: controller.signal });
  const first = deliver(alert, true, send);
  await nextTurn();
  controller.abort();
  assert.equal(await Promise.race([first.then(() => true), nextTurn(false)]), true);
  await deliver({ ...alert, content: "第二則" }, true, send);
  assert.equal(summarize.mock.callCount(), 1);
  assert.equal(send.mock.callCount(), 2);
  assert.deepEqual(errors, ["AI_TIMEOUT"]);
});

test("rate limits pause new requests across alerts but permit cache hits and recovery", async t => {
  const post = setup(t);
  const { getOrCreateWeatherAlertSummary: get } = require("../src/services/weatherAlertSummaryCache");
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const saved = { ...alert, content: "先前警報" };
  await get(saved);
  post.mock.mockImplementationOnce(async () => { throw { response: { status: 429 } }; });
  const limited = { ...alert, content: "暫時失敗" };
  await assert.rejects(get(limited), { code: "AI_RATE_LIMIT" });
  assert.equal((await get(saved)).cacheHit, true);
  assert.equal((await get({ ...alert, content: "不同警報" })).summary, null);
  assert.equal(post.mock.callCount(), 2);
  now += 60001;
  assert.equal((await get(limited)).summary, "有效摘要");
  assert.equal(post.mock.callCount(), 3);
});
