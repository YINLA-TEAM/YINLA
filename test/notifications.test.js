const assert = require("node:assert/strict");
const test = require("node:test");
const { setImmediate: nextTurn } = require("node:timers/promises");
const { ChannelType, MessageFlags } = require("discord.js");
const axios = require("axios");
const {
  scheduleNotification, deliverLatest, forEachSubscription,
} = require("../src/services/notificationJob");
const { buildEarthquakeMessage, fetchEarthquake } = require("../src/services/earthquakeReport");
const {
  parseMonthDayToUnix, parseCPCOilPrice, buildCPCMessage,
} = require("../src/services/cpcPrice");
const { pushWeatherAlerts } = require("../src/services/weatherAlertDelivery");
const {
  getLiteLLMProxyBaseUrl, summarizeWeatherAlert, getTextContent,
} = require("../src/services/weatherAlertSummary");
const { buildWeatherAlertAiLogEmbed } = require("../src/services/weatherAlertAiLog");
const {
  readWeatherAlerts, parseWeatherAlerts, buildWeatherAlertMessages,
} = require("../src/utils/weatherAlert");

function fixture(n = 1) {
  const rows = [];
  const sent = [];
  const writes = [];
  const client = { guilds: { cache: new Map() } };
  for (let i = 0; i < n; i++) {
    const guild = { id: String(i + 1), channels: { cache: new Map() } };
    const channel = {
      id: String(i + 10), guildId: guild.id, type: ChannelType.GuildText,
      async send(message) { sent.push({ guild: guild.id, message }); },
    };
    guild.channels.cache.set(channel.id, channel);
    rows.push({ _id: i, Guild: guild.id, Channel: channel.id, LastAlertSignatures: [] });
    client.guilds.cache.set(guild.id, guild);
  }
  const match = (filter) => rows.find((row) => Object.keys(filter).every((key) => (row[key] ?? null) === filter[key]));
  const model = {
    find() {
      return {
        maxTimeMS() { return this; },
        async lean() { return structuredClone(rows); },
      };
    },
    async exists(filter) { return !!match(filter); },
    async updateOne(filter, { $set }) {
      const row = match(filter);
      if (!row) return { matchedCount: 0 };
      writes.push({ filter, $set });
      Object.assign(row, $set);
      return { matchedCount: 1 };
    },
  };
  const controller = new AbortController();
  return {
    rows, writes, model, client, sent, controller,
    channel(i) { return client.guilds.cache.get(rows[i].Guild).channels.cache.get(rows[i].Channel); },
    push(records, options) { return pushWeatherAlerts(client, model, controller.signal, records, options); },
    latest(field, value) { return deliverLatest(client, model, controller.signal, field, value, { content: "test" }); },
  };
}

const record = (text) => ({
  datasetInfo: {
    datasetDescription: "測試警報", issueTime: "2026-12-12T01:00:00+08:00",
    validTime: { startTime: "2026-12-12T02:00:00+08:00", endTime: "2026-12-12T03:00:00+08:00" },
  },
  contents: { content: { contentText: text } },
  hazardConditions: { hazards: { hazard: ["甲", "乙"].map((locationName) => ({
    info: { affectedAreas: { location: [{ locationName }] } },
  })) } },
});

test("scheduler coalesces overlapping ticks and stop waits for the active run", async (t) => {
  const client = {};
  let starts = 0;
  const ready = Promise.withResolvers();
  const work = Promise.withResolvers();
  const options = {
    name: "test", cronTime: "0 10 12 * * 0",
    async run(signal) {
      starts++;
      ready.resolve(signal);
      await work.promise;
    },
  };
  const job = scheduleNotification(client, options);
  t.after(() => { work.resolve(); return job.stop(); });
  assert.equal(scheduleNotification(client, options), job);
  const first = job.tick();
  const signal = await ready.promise;
  assert.equal(job.tick(), first);
  const stopping = job.stop();
  assert.equal(signal.aborted, true);
  assert.equal(client.jobs.size, 1);
  work.resolve();
  await stopping;
  assert.equal(client.jobs.size, 0);
  await job.tick();
  assert.equal(starts, 1);
});

test("scheduler contains a rejected poll and permits the next one without logging errors or keys", async (t) => {
  const error = t.mock.method(console, "error", () => {});
  let starts = 0;
  const job = scheduleNotification({}, {
    name: "unit", cronTime: "0 10 12 * * 0",
    async run() {
      starts++;
      if (starts === 1) throw new Error("unsafe-test-marker");
    },
  });
  t.after(() => job.stop());
  await job.tick();
  await job.tick();
  assert.equal(starts, 2);
  assert.deepEqual(error.mock.calls.map((call) => call.arguments), [["[unit] Poll failed"]]);
});

test("fan-out waits for all sends and bounds concurrent workers", async () => {
  const f = fixture(13);
  let peak = 0;
  let active = 0;
  let finished = 0;
  await forEachSubscription(f.client, f.model, f.controller.signal, async () => {
    peak = Math.max(peak, ++active);
    await new Promise((resolve) => { setImmediate(resolve); });
    active--;
    finished++;
  });
  assert.equal(finished, 13);
  assert.equal(peak, 4);
});

test("only matching guild text channels receive alerts, once per guild", async () => {
  const f = fixture(4);
  f.channel(0).guildId = "2";
  f.channel(1).type = ChannelType.DM;
  f.channel(2).id = "mismatched";
  f.rows.push({ ...f.rows[3] });
  await f.latest("E_LastReportContent", "one");
  await f.latest("E_LastReportContent", "one");
  await f.latest("S_LastReportContent", "one");
  await f.latest("priceUpdateDate", "12月12日");
  await f.latest("priceUpdateDate", "12月12日");
  assert.deepEqual(f.sent.map((event) => event.guild), ["4", "4", "4"]);
  assert.equal(f.writes.length, 3);
  for (const { filter } of f.writes) {
    assert.deepEqual(filter, { _id: 3, Guild: "4", Channel: "13" });
  }
  assert.deepEqual(f.sent[0].message.allowedMentions, { parse: [] });
});

test("late removal of an AI-enabled subscription prevents sending and checkpointing", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = fixture();
  f.rows[0].AiSummaryEnabled = true;
  await f.push([record("test")], {
    summarize: async () => {
      f.rows[0].Channel = "new-room";
      return { summary: "test" };
    },
  });
  assert.equal(f.sent.length, 0);
  assert.equal(f.writes.length, 0);
});

test("an invalid or partial feed must not clear alert history", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const invalid of [null, "<html>", {}, { records: { record: {} } }, { success: "false", records: { record: [] } }]) {
    assert.throws(() => readWeatherAlerts(invalid));
  }
  const f = fixture();
  await f.push([record("A")]);
  await assert.rejects(f.push([{}]));
  await f.push([record("B"), null]);
  await f.push([record("A"), record("B"), record("A")]);
  assert.equal(f.sent.length, 2);
  await f.push(readWeatherAlerts({ records: { record: [] } }));
  assert.deepEqual(f.rows[0].LastAlertSignatures, []);
  await f.push([record("A")]);
  assert.equal(f.sent.length, 3);
});

test("a malformed alert cannot starve later alerts but a channel failure stops the batch", async t => {
  t.mock.method(console, "warn", () => {});
  for (const code of [50035, 50013, undefined]) {
    const f = fixture();
    const send = f.channel(0).send;
    const rows = [record("A"), record("B")];
    f.channel(0).send = message => {
      if (message.embeds[0].data.description === "A") throw Object.assign(new Error("reject"), { code });
      return send(message);
    };
    await f.push(rows);
    await f.push(rows);
    assert.equal(f.sent.length, code === 50035 ? 1 : 0);
    f.channel(0).send = send;
    await f.push(rows);
    assert.deepEqual(f.sent.map(e => e.message.embeds[0].data.description), code === 50035 ? ["B", "A"] : ["A", "B"]);
    assert.equal(f.rows[0].LastAlertSignatures.length, 2);
  }
});

test("only failed alerts are retried and one broken channel cannot block another", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = fixture(2);
  const send = f.channel(0).send;
  f.channel(0).send = (message) => {
    if (message.embeds[0].data.description === "B") throw new Error("rejected");
    return send(message);
  };
  const rows = [record("A"), record("B")];
  await f.push(rows);
  assert.deepEqual(f.rows.map((row) => row.LastAlertSignatures.length), [1, 2]);
  f.channel(0).send = send;
  await f.push(rows);
  assert.deepEqual(f.rows.map((row) => row.LastAlertSignatures.length), [2, 2]);
  for (const id of ["1", "2"]) {
    assert.deepEqual(f.sent.filter((event) => event.guild === id)
      .map((event) => event.message.embeds[0].data.description), ["A", "B"]);
  }
});

function failSegment(f, guildIndex, number, code) {
  const channel = f.channel(guildIndex);
  const send = channel.send;
  let attempts = 0;
  channel.send = async (message) => {
    if (++attempts === number) throw Object.assign(new Error("segment rejected"), { code });
    await send(message);
  };
}

function descriptions(f, guild = "1") {
  return f.sent.filter((event) => event.guild === guild)
    .map((event) => event.message.embeds[0].data.description);
}

test("partial deliveries resume in order across retries and independently per subscription", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = fixture(2);
  const text = "甲".repeat(3799) + "🙂" + "乙".repeat(4094) + "末段";
  const feed = [record(text), record("下一則")];
  failSegment(f, 0, 2);
  await f.push(feed);
  assert.equal(descriptions(f).length, 1);
  assert.equal(descriptions(f, "2").join(""), text + "下一則");
  failSegment(f, 0, 2);
  await f.push(feed);
  assert.equal(descriptions(f).length, 2);
  await f.push(feed);
  await f.push(feed);
  assert.deepEqual(descriptions(f), descriptions(f, "2"));
  assert.ok(descriptions(f).every((part) => part.isWellFormed()));
  assert.deepEqual(f.rows[0].AlertSegments, []);
  assert.equal(f.rows[0].LastAlertSignatures.length, 2);
});

test("a restart resumes from persisted state even when summary availability flips", async (t) => {
  t.mock.method(console, "warn", () => {});
  const text = "甲".repeat(3799) + "🙂" + "乙".repeat(200);
  const feed = [record(text)];
  const { alerts } = parseWeatherAlerts(feed);
  const alert = [...alerts.values()][0];
  const parts = (summary) => buildWeatherAlertMessages(alert, summary)
    .map((message) => message.embeds[0].data.description);
  assert.deepEqual(parts(null).slice(1), parts("摘要").slice(1));
  for (const available of [true, false]) {
    const first = fixture();
    first.rows[0].AiSummaryEnabled = true;
    failSegment(first, 0, 2);
    const result = { summary: "摘要", cacheHit: true };
    await first.push(feed, { summarize: async () => available ? result : null });
    assert.equal(first.rows[0].LastAlertSignatures.length, 0);
    const restarted = fixture();
    const WeatherSubscription = require("../src/Model/weatherAlertChannel");
    const stored = new WeatherSubscription({ ...first.rows[0], _id: undefined });
    await stored.validate();
    restarted.rows[0] = JSON.parse(JSON.stringify(stored));
    const summarize = t.mock.fn(async () => available ? null : result);
    await restarted.push(feed, { summarize });
    assert.equal(summarize.mock.callCount(), 0);
    assert.deepEqual([...descriptions(first), ...descriptions(restarted)], parts(available ? "摘要" : null));
    assert.equal(restarted.rows[0].LastAlertSignatures.length, 1);
    assert.deepEqual(restarted.rows[0].AlertSegments, []);
  }
});

test("progress belongs to one signature and expires only on a complete feed", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = fixture();
  const a = record("甲".repeat(4200));
  const b = record("乙".repeat(4200));
  failSegment(f, 0, 2, 50035);
  await f.push([a, b]);
  assert.deepEqual(descriptions(f).map((part) => part[0]), ["甲", "乙", "乙"]);
  await f.push([b, null]);
  assert.equal(f.rows[0].AlertSegments.length, 1);
  await f.push([b]);
  assert.deepEqual(f.rows[0].AlertSegments, []);
  await f.push([a, b]);
  assert.equal(descriptions(f).slice(3).join(""), "甲".repeat(4200));
});

test("a checkpoint write failure stops delivery at the unconfirmed segment", async (t) => {
  t.mock.method(console, "warn", () => {});
  const f = fixture();
  const feed = [record("甲".repeat(3800) + "乙".repeat(4096) + "丙")];
  const update = f.model.updateOne;
  f.model.updateOne = async (...args) => {
    if (f.writes.length === 1) throw new Error("write failed");
    return update(...args);
  };
  await f.push(feed);
  assert.deepEqual(descriptions(f).map((part) => part[0]), ["甲", "乙"]);
  f.model.updateOne = update;
  await f.push(feed);
  assert.deepEqual(descriptions(f).map((part) => part[0]), ["甲", "乙", "乙", "丙"]);
  assert.deepEqual(f.rows[0].AlertSegments, []);
});

test("an invalid cursor cannot suppress an alert or retire a legacy completion", async () => {
  const f = fixture();
  const feed = [record("已送達"), record("新警報")];
  const [completed, signature] = parseWeatherAlerts(feed).alerts.keys();
  f.rows[0].LastAlertSignatures = [completed];
  f.rows[0].AlertSegments = [{ signature, nextSegment: 99 }];
  await f.push(feed);
  assert.deepEqual(descriptions(f), ["新警報"]);
  assert.deepEqual(f.rows[0].AlertSegments, []);
  assert.deepEqual(f.rows[0].LastAlertSignatures, [completed, signature]);
});

test("a same-channel reset fences in-flight writes for legacy and versioned subscriptions", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const version of [undefined, "old"]) {
    const f = fixture();
    if (version) f.rows[0].DeliveryVersion = version;
    const channel = f.channel(0);
    const send = channel.send;
    channel.send = async (message) => {
      await send(message);
      f.rows[0].DeliveryVersion = "new";
      channel.send = send;
    };
    const feed = [record("甲".repeat(4200))];
    await f.push(feed);
    assert.equal(f.writes.length, 0);
    assert.equal(f.sent.length, 1);
    await f.push(feed);
    assert.equal(descriptions(f).slice(1).join(""), "甲".repeat(4200));
  }
});

test("a pending AI log cannot stall scheduled checkpoints, retries or later alerts", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const f = fixture(2);
  for (const row of f.rows) row.AiSummaryEnabled = true;
  const text = "甲".repeat(3800) + "末段";
  const feed = [record(text), record("下一則")];
  const gate = Promise.withResolvers();
  const log = t.mock.fn(async () => {
    await gate.promise;
    throw new Error("private-log-error");
  });
  const options = {
    summarize: async (alert) => alert.content === text ? { summary: "摘要" } : null,
    log,
  };
  failSegment(f, 0, 2);
  const first = f.push(feed, options);
  try {
    // All mocks except the log settle in microtasks.
    const finished = await Promise.race([first.then(() => true), nextTurn(false)]);
    assert.equal(log.mock.callCount(), 1);
    assert.equal(f.rows[0].AlertSegments[0].nextSegment, 1);
    assert.equal(f.rows[1].LastAlertSignatures.length, 2);
    assert.ok(finished);
    await f.push(feed, options);
    for (const guild of ["1", "2"]) {
      const parts = descriptions(f, guild);
      assert.equal(parts.length, 3);
      assert.ok(parts.join("").endsWith(text + "下一則"));
    }
    assert.deepEqual(f.rows[0].AlertSegments, []);
    assert.equal(f.rows[0].LastAlertSignatures.length, 2);
    assert.equal(log.mock.callCount(), 1);
  } finally {
    gate.resolve();
    await first;
    await nextTurn();
  }
  assert.deepEqual(warn.mock.calls.at(-1).arguments, ["[weather] AI log failed"]);
});

test("AI failure, invalid output and log failure preserve raw alerts without leaking subscriber IDs", async (t) => {
  t.mock.method(console, "warn", () => {});
  for (const result of [null, { summary: "@everyone" }, { summary: "簡短摘要" }]) {
    const f = fixture(3);
    f.rows[0].AiSummaryEnabled = f.rows[1].AiSummaryEnabled = true;
    let calls = 0;
    const logs = [];
    await f.push([record("原文")], {
      summarize: async () => {
        calls++;
        if (!result) throw new Error("AI timeout");
        return result;
      },
      log: (client, payload) => { logs.push(payload); throw new Error("log unavailable"); },
    });
    assert.equal(calls, 1);
    assert.equal(f.sent.length, 3);
    assert.equal(f.writes.length, 3);
    for (const { guild, message } of f.sent) {
      const desc = message.embeds[0].data.description;
      assert.ok(desc.endsWith("原文"));
      assert.equal(desc.includes("簡短摘要"), result?.summary === "簡短摘要" && guild !== "3");
      assert.ok(!desc.includes("@everyone"));
    }
    assert.equal(logs.length, result?.summary === "簡短摘要" ? 1 : 0);
    if (logs.length) {
      assert.deepEqual(Object.keys(logs[0]), ["alert", "summary", "source"]);
      const embed = buildWeatherAlertAiLogEmbed({
        ...logs[0], guild: { name: "private-name", id: "secret-id" }, channel: "private-room",
      });
      assert.doesNotMatch(JSON.stringify(embed.toJSON()), /private|secret/);
    }
  }
});

test("disabled summaries never contact a provider and all hazard regions are retained", async () => {
  const f = fixture();
  let calls = 0;
  await f.push([record("原文")], { summarize: () => { calls++; } });
  assert.equal(calls, 0);
  assert.match(f.sent[0].message.embeds[0].data.fields[0].value, /甲.*乙/);
});

test("long official text survives Discord chunking, including a surrogate pair on the boundary", () => {
  const text = "甲".repeat(3799) + "🙂" + "乙".repeat(5000);
  const { alerts } = parseWeatherAlerts([record(text)]);
  const messages = buildWeatherAlertMessages([...alerts.values()][0], "摘要");
  assert.equal(messages.length, 3);
  const descriptions = messages.map((message) => message.embeds[0].toJSON().description);
  assert.ok(descriptions.every((part) => part.isWellFormed() && part.length <= 4096));
  assert.ok(descriptions.join("").endsWith(text));
});

test("LiteLLM requests reject unsafe origins, redirects, malformed and incomplete results", async (t) => {
  const old = process.env;
  process.env = { LITELLM_MODEL: "test-model", LITELLM_API_KEY: "fixture" };
  t.after(() => { process.env = old; });
  for (const url of ["not-a-url", "http://example.org", "https://invalid.example/?a=1", "https://user@example.org"]) {
    process.env.LITELLM_PROXY_URL = url;
    assert.equal(getLiteLLMProxyBaseUrl(), null);
  }
  process.env.LITELLM_PROXY_URL = "https://example.invalid/v1/";
  assert.equal(getLiteLLMProxyBaseUrl(), "https://example.invalid/v1");
  assert.equal(getTextContent([{ text: "x" }, { text: 4 }, " y"]), "x y");
  const alert = { content: "原文" };
  let options;
  const summary = await summarizeWeatherAlert(alert, async (url, body, config) => {
    options = { url, body, config };
    return { data: { choices: [{ message: { content: "簡短摘要" }, finish_reason: "stop" }] } };
  });
  assert.equal(summary, "簡短摘要");
  assert.equal(options.url, "https://example.invalid/v1/chat/completions");
  assert.deepEqual(JSON.parse(options.body.messages.at(-1).content), alert);
  assert.equal(options.config.maxRedirects, 0);
  assert.equal(options.config.timeout, 20000);
  assert.equal(options.body.max_tokens, 4096);
  assert.ok(options.config.signal instanceof AbortSignal);
  for (const choice of [{}, { message: { content: "x" }, finish_reason: "length" }, { message: { content: "x".repeat(101) } }]) {
    await assert.rejects(summarizeWeatherAlert(alert, async () => ({ data: { choices: [choice] } })));
  }
});

function earthquake(number = 115001) {
  return {
    EarthquakeNo: number, ReportContent: "測試官方完整內容", ReportColor: "綠色",
    EarthquakeInfo: {
      OriginTime: "2026-01-02 03:04:05", FocalDepth: 20.1,
      EarthquakeMagnitude: { MagnitudeValue: 4.1 }, Epicenter: { Location: "示範區" },
    },
    Intensity: { ShakingArea: [{ AreaDesc: "震度", CountyName: "示範區" }] },
    Web: "https://scweb.cwa.gov.tw/test",
  };
}

test("both earthquake feeds use current-event CWA images without uploads or stale fallback", () => {
  for (const [number, expected] of [[115001, "EC0102030441001_H.png"], [115000, "ECL2026010203040541_H.png"]]) {
    const report = earthquake(number);
    const message = buildEarthquakeMessage(report);
    const embed = message.embeds[0].toJSON();
    assert.equal(embed.description, report.ReportContent);
    assert.equal(embed.image.url, "https://www.cwa.gov.tw/Data/earthquake/img/" + expected);
    assert.equal(embed.timestamp, "2026-01-01T19:04:05.000Z");
    assert.equal(embed.fields.at(-1).value, "示範區");
    assert.equal(message.components[0].toJSON().components.length, 2);
  }
});

test("earthquake messages reject malformed data, omit untrusted links and respect Discord limits", async () => {
  await assert.rejects(fetchEarthquake("unknown"));
  for (const report of [null, {}, { ...earthquake(), EarthquakeNo: "oops" }]) {
    assert.throws(() => buildEarthquakeMessage(report));
  }
  const report = earthquake();
  report.Web = "https://scweb.cwa.gov.tw.invalid/";
  report.Intensity.ShakingArea = Array(80).fill({ AreaDesc: "震度", CountyName: "甲".repeat(1024) });
  const message = buildEarthquakeMessage(report);
  assert.equal(message.components[0].toJSON().components.length, 1);
  assert.ok(message.embeds[0].length <= 6000);
  assert.ok(message.embeds[0].toJSON().fields.length <= 25);
});

test("CPC date uses Taiwan time across year boundaries and preserves unchanged-price display", () => {
  assert.equal(parseMonthDayToUnix("1月1日", Date.UTC(2026, 11, 31)), Date.UTC(2026, 11, 31, 16) / 1000);
  assert.throws(() => parseMonthDayToUnix("2月31日"));
  assert.throws(() => parseCPCOilPrice({}));
  const oil = parseCPCOilPrice({
    PriceUpdate: "1月1日", sPrice1: "30.5", sPrice2: "@everyone",
    UpOrDown_Html: '<div><span class="sys">不調整</span><div class="rate"><i></i></div></div>',
  });
  const body = JSON.stringify(buildCPCMessage(oil).components[0].toJSON());
  assert.match(body, /本週汽油價格不調整/);
  assert.match(body, /30\.5/);
  assert.doesNotMatch(body, /@everyone/);
});

test("earthquake and CPC command failures edit the ephemeral response without exposing provider errors", async (t) => {
  const calls = [];
  t.mock.method(axios, "get", async (url, config) => {
    calls.push({ url, config });
    throw new Error("test-private-value");
  });
  const eq = require("../src/commands/cwa/eq");
  for (const [command, option] of [[eq, "有編號"], [eq, "無編號"], [require("../src/commands/cpc/cpc_oilprice"), null]]) {
    let flags;
    const replies = [];
    await command.execute({
      options: { getString: () => option },
      deferReply: (args) => { flags = args.flags; },
      editReply: (reply) => replies.push(reply),
    });
    assert.equal(flags, MessageFlags.Ephemeral);
    assert.deepEqual(replies, [{ content: "發生錯誤，請稍後再試。" }]);
  }
  assert.equal(calls.length, 3);
  assert.ok(calls[0].url.endsWith("E-A0015-001"));
  assert.ok(calls[1].url.endsWith("E-A0016-001"));
  assert.ok(calls.every((call) => call.config.signal instanceof AbortSignal && call.config.maxRedirects === 0));
});

test("/weather_alert delivers all private follow-ups before a delayed AI log fails", async (t) => {
  const weather = require("../src/commands/cwa/weather_alert");
  const model = require("../src/Model/weatherAlertChannel");
  const cache = require("../src/services/weatherAlertSummaryCache");
  const prior = process.env;
  process.env = { log_channel: "test-log" };
  t.after(() => { process.env = prior; });
  const warn = t.mock.method(console, "warn", () => {});
  const text = "甲".repeat(3800) + "末段";
  t.mock.method(axios, "get", async () => ({
    data: { records: { record: [record(text), record("下一則")] } },
  }));
  t.mock.method(model, "findOne", async () => ({ AiSummaryEnabled: true }));
  t.mock.method(cache, "getOrCreateWeatherAlertSummary", async (alert) =>
    alert.content === text ? { summary: "摘要" } : null);
  const gate = Promise.withResolvers();
  const send = t.mock.fn(async () => {
    await gate.promise;
    throw new Error("private-log-error");
  });
  const replies = [];
  const command = weather.execute({
    guild: { id: "guild" },
    client: { channels: { fetch: async () => ({ isTextBased: () => true, send }) } },
    deferReply: ({ flags }) => assert.equal(flags, MessageFlags.Ephemeral),
    editReply: (message) => replies.push(message),
    followUp: (message) => {
      assert.equal(message.flags, MessageFlags.Ephemeral);
      replies.push(message);
    },
  });
  try {
    const finished = await Promise.race([command.then(() => true), nextTurn(false)]);
    assert.equal(send.mock.callCount(), 1);
    assert.equal(replies.length, 3);
    assert.ok(finished);
    assert.ok(replies.map((msg) => msg.embeds[0].data.description).join("").endsWith(text + "下一則"));
  } finally {
    gate.resolve();
    await command;
    await nextTurn();
  }
  assert.deepEqual(warn.mock.calls.map((call) => call.arguments), [["[weather] AI log failed"]]);
});

test("weather command reports provider errors distinctly and keeps every follow-up private", async (t) => {
  const weather = require("../src/commands/cwa/weather_alert");
  const responses = [
    { records: {} },
    { records: { record: [] } },
    { records: { record: [record("A"), record("B"), null] } },
  ];
  t.mock.method(axios, "get", async () => ({ data: responses.shift() }));
  const replies = [];
  const followups = [];
  const deferred = [];
  const interaction = {
    guild: null,
    deferReply: (options) => deferred.push(options),
    editReply: (msg) => replies.push(msg),
    followUp: (msg) => followups.push(msg),
  };
  for (let i = 0; i < 3; i++) await weather.execute(interaction);
  assert.ok(deferred.every((options) => options.flags === MessageFlags.Ephemeral));
  assert.deepEqual(replies.map((msg) => msg.embeds[0].data.title), ["發生錯誤", "目前沒有任何天氣警報", "測試警報"]);
  assert.equal(followups.length, 2);
  assert.equal(followups[0].embeds[0].data.description, "B");
  assert.match(followups[1].content, /部分/);
  assert.ok(followups.every((msg) => msg.flags === MessageFlags.Ephemeral));
});

test("weather cache shares a generation, rotates by model and ignores unsafe entries", async (t) => {
  const fs = require("node:fs/promises");
  const { tmpdir } = require("node:os");
  const { join } = require("node:path");
  const { getOrCreateWeatherAlertSummary, getWeatherAlertCacheKey } = require("../src/services/weatherAlertSummaryCache");
  const directory = await fs.mkdtemp(join(tmpdir(), "yinla-alert-test-"));
  const file = join(directory, "summaries.json");
  const prior = process.env;
  process.env = {
    LITELLM_MODEL: "fixture-model", LITELLM_API_KEY: "test-key",
    LITELLM_PROXY_URL: "https://example.invalid/v1", WEATHER_ALERT_AI_CACHE_PATH: file,
  };
  t.after(async () => {
    process.env = prior;
    await fs.rm(directory, { recursive: true, force: true });
  });
  const { alerts } = parseWeatherAlerts([record("A")]);
  const alert = [...alerts.values()][0];
  const { key } = getWeatherAlertCacheKey(alert);
  await fs.writeFile(file, JSON.stringify({ summaries: { [key]: { summary: "@everyone" } } }));
  let calls = 0;
  t.mock.method(axios, "post", async () => {
    calls++;
    await new Promise((resolve) => { setImmediate(resolve); });
    return { data: { choices: [{ message: { content: "摘要" }, finish_reason: "stop" }] } };
  });
  const results = await Promise.all([getOrCreateWeatherAlertSummary(alert), getOrCreateWeatherAlertSummary(alert)]);
  assert.equal(calls, 1);
  assert.deepEqual(results.map((result) => result.summary), ["摘要", "摘要"]);
  assert.equal(results.filter((result) => result.cacheHit).length, 1);
  assert.deepEqual(await fs.readdir(directory), ["summaries.json"]);
  assert.equal(JSON.parse(await fs.readFile(file, "utf8")).summaries[key].summary, "摘要");
  assert.equal((await getOrCreateWeatherAlertSummary(alert)).cacheHit, true);
  Object.assign(process.env, { LITELLM_MODEL: "fixture-2" });
  assert.equal((await getOrCreateWeatherAlertSummary(alert)).cacheHit, false);
  delete process.env.LITELLM_API_KEY;
  assert.equal((await getOrCreateWeatherAlertSummary(alert)).summary, null);
  assert.equal(calls, 2);
});

test("daily notifications retry failed sends, skip stale data and survive a worker restart", async t => {
  const { connection } = require("mongoose");
  const daily = require("../src/events/guild/new_leetcode_daily");
  const previous = process.env;
  const env = { leetcode_channel: "qa" };
  process.env = env;
  t.after(() => { process.env = previous; });
  const saved = new Map();
  t.mock.method(connection, "collection", name => {
    assert.equal(name, "leetcodeDeliveries");
    return {
      async findOne({ _id }) { return saved.get(_id); },
      async updateOne({ _id }, { $set }, options) {
        assert.equal(options.upsert, true);
        saved.set(_id, $set);
      },
    };
  });
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Taipei" });
  let date = "2020-01-01";
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({
    questionLink: "https://leetcode.com/problems/test/", questionTitle: "QA", date,
    question: "test content", questionFrontendId: "1",
  }));
  let fail = true;
  let attempts = 0;
  const send = async message => {
    attempts++;
    if (fail) throw new Error("synthetic");
    assert.ok(JSON.stringify(message).includes(today));
    assert.deepEqual(message.allowedMentions.parse, []);
  };
  function start() {
    const client = { channels: { cache: new Map([["qa", { send }], ["other", { send }]]) } };
    const job = daily.execute(client);
    t.after(() => job.stop());
    return job;
  }
  const first = start();
  await first.tick();
  assert.equal(attempts, 0);
  date = today;
  await first.tick();
  assert.equal(saved.size, 0);
  fail = false;
  await first.tick();
  await first.tick();
  await first.stop();
  const restarted = start();
  await restarted.tick();
  assert.equal(attempts, 2);
  assert.equal(fetch.mock.callCount(), 3);
  assert.deepEqual(saved.get("qa"), { date: today });
  env.leetcode_channel = "other";
  await restarted.tick();
  assert.equal(saved.size, 2);
  assert.equal(attempts, 3);
});

test("earthquake queries render the selected feed through the full command", async t => {
  const command = require("../src/commands/cwa/eq");
  const calls = [];
  t.mock.method(axios, "get", async (url, options) => {
    assert.equal(options.maxRedirects, 0);
    assert.ok(options.signal instanceof AbortSignal);
    calls.push(new URL(url).pathname.split("/").at(-1));
    return { data: { records: { Earthquake: [earthquake(url.endsWith("E-A0015-001") ? 115001 : 115000)] } } };
  });
  for (const [choice, dataset, image] of [
    ["有編號", "E-A0015-001", "EC0102030441001_H.png"],
    ["無編號", "E-A0016-001", "ECL2026010203040541_H.png"],
  ]) {
    let reply;
    await command.execute({
      options: { getString: () => choice },
      deferReply: async options => assert.equal(options.flags, MessageFlags.Ephemeral),
      editReply: async message => { reply = JSON.parse(JSON.stringify(message)); },
    });
    assert.equal(calls.at(-1), dataset);
    assert.equal(reply.embeds[0].description, "測試官方完整內容");
    assert.ok(reply.embeds[0].image.url.endsWith(image));
    assert.equal(reply.components[0].components.length, 2);
    assert.deepEqual(reply.allowedMentions.parse, []);
  }
});
