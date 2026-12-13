const test = require("node:test");
const assert = require("node:assert/strict");
const { request, api } = require("../src/utils/http");
const { cpblCached, cpblFetch } = require("../src/types/cpblFetch");
const { fetchSchedule, fetchGameDetail, fetchStandings } = require("../src/types/cpblStats");
const { parseStatus } = require("../src/commands/publicTransport/trtc");
const { readPages } = require("../src/scripts/fetchRestroomData");
const { fetchLeetCodeDaily } = require("../src/events/guild/new_leetcode_daily");

test("public fetch rejects oversized bodies, non-success and aborts a stalled request", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "large") return new Response("123456");
    if (url === "error") return new Response("no", { status: 503 });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, 2000);
      options.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(options.signal.reason);
      });
    });
  });
  await assert.rejects(request("large", {}, 4), RangeError);
  await assert.rejects(request("error"), { status: 503 });
  await assert.rejects(request("wait", {}, 4, 20), { name: "TimeoutError" });
  assert.equal(api.defaults.maxRedirects, 0);
});

test("malformed CPBL standings never mask a subsequent valid response", async t => {
  const queue = [{}, { TeamRecords: { A: { FirstHalf: {}, FullYear: [] } } },
    { TeamRecords: { A: { FullYear: ["valid"] } } }];
  t.mock.method(globalThis, "fetch", async () => Response.json({ Data: queue.shift() }));
  await assert.rejects(fetchStandings(2025), /Invalid standings/);
  await assert.rejects(fetchStandings(2025), /Invalid standings/);
  assert.deepEqual(await fetchStandings(2025), { firstHalf: [], secondHalf: [], fullYear: ["valid"] });
  assert.equal(queue.length, 0);
});

test("CPBL accepts the stats origin only, rejects bad data and observes cooldown", async (t) => {
  const queue = [{ Data: { Games: [] } }, {}, { Data: { TeamRecords: { A: { FullYear: [] } } } }];
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url.href, options.redirect]);
    return queue.length ? Response.json(queue.shift()) :
      new Response("", { status: 429, headers: { "retry-after": "1800" } });
  });
  await assert.rejects(cpblFetch("https://example.invalid/api/proxy/v1"));
  await assert.rejects(fetchGameDetail("../"));
  assert.deepEqual(await fetchSchedule("A", 2026, 10), []);
  await assert.rejects(fetchSchedule("A", 2026, 11), /schedule/);
  assert.deepEqual((await fetchStandings(2026)).fullYear, []);
  await assert.rejects(fetchGameDetail("2026-A-1"), { status: 429 });
  await assert.rejects(fetchGameDetail("2026-A-1"), /rate limit/);
  assert.equal(calls.length, 4);
  for (const [url, redirect] of calls) {
    assert.equal(new URL(url).origin, "https://stats.cpbl.com.tw");
    assert.equal(redirect, "error");
  }
});

test("concurrent CPBL requests share work and failures do not poison the cache", async () => {
  let calls = 0;
  const read = () => cpblCached("unit", 10000, async () => {
    if (++calls === 1) throw new Error("temporary");
    return "OK";
  });
  await assert.rejects(read());
  assert.deepEqual(await Promise.all([read(), read(), read()]), ["OK", "OK", "OK"]);
  assert.equal(await read(), "OK");
  assert.equal(calls, 2);
});

test("metro markup changes cannot appear as normal service or select off-site images", () => {
  const sample = '<div class="route"><b class="routetitle">紅線</b><span class="routebox">R</span>' +
    '<span class="statusimg"><img title="紅線目前正常營運"></span></div>' +
    '<div id="abgne_marquee"><marquee><a href="/map.png">公告</a></marquee></div>';
  const parsed = parseStatus(sample);
  assert.match(parsed.description, /🟢 目前正常營運/);
  assert.match(parsed.description, /公告/);
  assert.equal(parsed.image, "https://web.metro.taipei/map.png");
  assert.equal(parseStatus(sample.replace("/map.png", "https://example.invalid/")).image, undefined);
  assert.throws(() => parseStatus("<html></html>"), /Missing/);
  assert.throws(() => parseStatus(sample.replace("title=", "alt=")), /Incomplete/);
});

test("restroom pagination preserves good data by rejecting empty and malformed updates", async () => {
  const sample = { name: "fixture", address: "fixture" };
  const offsets = [];
  const get = async (url, { params }) => {
    offsets.push(params.offset);
    return { data: { records: Array(params.offset ? 1 : 1000).fill(sample) } };
  };
  assert.equal((await readPages("fixture", null, get)).length, 1001);
  assert.deepEqual(offsets, [0, 1000]);
  for (const data of [[], {}, [null], [{ name: "missing" }], "HTML"]) {
    await assert.rejects(readPages("fixture", null, async () => ({ data })));
  }
});

test("daily task rejects invalid responses before creating Discord components", async (t) => {
  const data = {
    question: "fixture", questionTitle: "fixture", date: "2026-12-12",
    questionLink: "https://leetcode.com/problems/test", questionFrontendId: 1,
  };
  t.mock.method(globalThis, "fetch", async () => Response.json(data));
  assert.equal((await fetchLeetCodeDaily()).questionLink, data.questionLink + "/");
  data.questionLink = "https://example.invalid/";
  await assert.rejects(fetchLeetCodeDaily(), /Invalid/);
});

function fixture(options) {
  const replies = [];
  return {
    replies,
    options: { getString: (name) => options[name] },
    deferReply: async () => {},
    editReply: async (value) => replies.push(value),
  };
}

test("YouBike lookup is independent of another user's last autocomplete list", async (t) => {
  const command = require("../src/commands/youbike/station");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    calls.push(url);
    if (url.endsWith("area-all.json")) return Response.json([{ area_code: "a", area_name_tw: "區" }]);
    if (url.endsWith("station-min-yb2.json")) return Response.json([
      { area_code: "a", station_no: "111", name_tw: "甲" },
      { area_code: "a", station_no: "222", name_tw: "乙" },
    ]);
    return Response.json({ retVal: { data: [{ station_no: "111", lat: 24, lng: 121, status: 1 }] } });
  });
  await command.autocomplete({
    options: { getFocused: () => ({ value: "乙", name: "station" }), getString: () => "a" },
    respond: async () => {},
  });
  const item = fixture({ station: "111", area: "a" });
  await command.execute(item);
  assert.match(JSON.stringify(item.replies), /甲/);
  await command.execute(fixture({ station: "bad", area: "a" }));
  assert.equal(calls.length, 3);
});

test("weather commands reject invalid radar origins and city parameters, tolerate missing UV", async (t) => {
  const get = t.mock.method(api, "get", async () => ({
    data: { records: { Station: [] }, cwaopendata: { dataset: { resource: { ProductURL: "https://example.invalid/" } } } },
  }));
  await assert.rejects(require("../src/commands/cwa/weather_tool").execute(fixture({ city: "999" })));
  assert.equal(get.mock.callCount(), 0);
  await assert.rejects(require("../src/commands/cwa/radar").execute(fixture({})), /radar/);
  const uv = fixture({ station: "臺北" });
  await require("../src/commands/cwa/uv").execute(uv);
  assert.match(uv.replies[0], /無紫外線/);
});

test("partial station reports preserve current values when daily extremes are absent", async (t) => {
  const row = { GeoInfo: { CountyName: "臺中市", TownName: "龍井區" }, WeatherElement: { AirTemperature: 22 } };
  t.mock.method(api, "get", async () => ({ data: { records: { Station: [row] } } }));
  const input = fixture({});
  await require("../src/commands/cwa/weather_station").execute(input);
  const response = JSON.stringify(input.replies);
  assert.match(response, /未提供/);
  assert.match(response, /22/);
});

test("CWA schedules remain idle without a key", (t) => {
  const env = process.env;
  process.env = {};
  t.after(() => { process.env = env; });
  t.mock.method(console, "warn", () => {});
  const client = { jobs: new Set() };
  for (const file of ["earthquake_report", "s_earthquake_report", "weather_alert"]) {
    require("../src/events/guild/new_" + file).execute(client);
  }
  assert.equal(client.jobs.size, 0);
});

test("weather assistant routes all registered city choices to private forecast embeds", async t => {
  const command = require("../src/commands/cwa/weather_tool");
  const previous = process.env;
  process.env = { cwa_key: "fixture&key" };
  t.after(() => { process.env = previous; });
  const choices = command.data.toJSON().options[0].choices;
  const names = "台北市 新北市 基隆市 花蓮縣 宜蘭縣 金門縣 澎湖縣 台南市 高雄市 嘉義縣 嘉義市 " +
    "苗栗縣 台中市 桃園市 新竹縣 新竹市 屏東縣 南投縣 臺東縣 彰化縣 雲林縣 連江縣";
  assert.deepEqual(choices.map(({ name, value }) => [name, value]),
    names.split(" ").map((name, index) => [name, String(index + 9).padStart(3, "0")]));
  const calls = [];
  // Synthetic contract only. A live, authenticated JSON response is a separate release check.
  t.mock.method(api, "get", async url => {
    const { pathname, searchParams } = new URL(url);
    calls.push(pathname);
    assert.equal(searchParams.get("Authorization"), "fixture&key");
    assert.equal(searchParams.get("format"), "JSON");
    const Location = {
      LocationName: choices[calls.length - 1].name,
      WeatherElement: { ElementValue: { WeatherDescription: ["測試甲", "測試乙"] } },
    };
    return { status: 200, data: { cwaopendata: { Dataset: { Locations: { Location } } } } };
  });
  for (const { name, value } of choices) {
    const input = fixture({ city: value });
    let flags;
    input.deferReply = async options => { flags = options.flags; };
    await command.execute(input);
    assert.equal(flags, require("discord.js").MessageFlags.Ephemeral);
    assert.equal(calls.at(-1), "/fileapi/v1/opendataapi/F-C0032-" + value);
    const embed = input.replies[0].embeds[0].toJSON();
    assert.equal(embed.title, name);
    assert.equal(embed.description, "測試甲\n\n測試乙");
  }
  assert.equal(new Set(calls).size, 22);
});

const forecastFile = "https://cwaopendata.s3.ap-northeast-1.amazonaws.com/Forecast/F-C0032-009.json";

function forecastResponse(WeatherDescription = ["甲", "乙", "丙"]) {
  const Location = {
    LocationName: "臺北市",
    WeatherElement: { ElementValue: { WeatherDescription } },
  };
  return { cwaopendata: { Dataset: { Locations: { Location } } } };
}

function weatherAdapter(t, respond) {
  const previous = process.env;
  const adapter = api.defaults.adapter;
  process.env = { cwa_key: "fixture&key" };
  t.after(() => {
    process.env = previous;
    api.defaults.adapter = adapter;
  });
  const calls = [];
  api.defaults.adapter = async config => {
    calls.push(config);
    assert.equal(config.maxRedirects, 0);
    const response = respond(calls.length);
    if (!config.validateStatus(response.status)) {
      throw Object.assign(new Error("provider secret"), { response, config });
    }
    return response;
  };
  return calls;
}

test("weather assistant follows the exact CWA 302 once without forwarding authorization", async t => {
  const calls = weatherAdapter(t, n => n === 1
    ? { status: 302, headers: { location: forecastFile } }
    : { status: 200, headers: { "content-type": "binary/octet-stream" }, data: JSON.stringify(forecastResponse()) });
  const input = fixture({ city: "009" });
  await require("../src/commands/cwa/weather_tool").execute(input);
  assert.equal(calls.length, 2);
  assert.equal(new URL(api.getUri(calls[0])).searchParams.get("Authorization"), "fixture&key");
  assert.equal(api.getUri(calls[1]), forecastFile);
  assert.doesNotMatch(JSON.stringify(calls[1].headers), /authorization|fixture/i);
  const embed = input.replies[0].embeds[0].toJSON();
  assert.equal(embed.title, "臺北市");
  assert.equal(embed.description, "甲\n\n乙\n\n丙");
});

test("weather assistant rejects missing credentials, off-target redirects and redirect chains", async t => {
  const command = require("../src/commands/cwa/weather_tool");
  let location;
  const calls = weatherAdapter(t, () => ({ status: 302, headers: { location } }));
  const run = () => command.execute(fixture({ city: "009" }));
  process.env.cwa_key = "  ";
  await assert.rejects(run(), { code: "CWA_KEY_MISSING" });
  assert.equal(calls.length, 0);
  process.env.cwa_key = "fixture";
  for (location of [undefined, forecastFile.replace("https:", "http:"), forecastFile + "?secret",
    forecastFile.replace("009", "010"), forecastFile.replace("amazonaws.com", "amazonaws.com.example.invalid")]) {
    const before = calls.length;
    await assert.rejects(run(), { code: "CWA_REDIRECT", status: 302 });
    assert.equal(calls.length, before + 1);
  }
  location = forecastFile;
  const before = calls.length;
  await assert.rejects(run());
  assert.equal(calls.length, before + 2);
});

test("weather assistant rejects incomplete, mismatched and unrenderable forecast data", async t => {
  let data;
  weatherAdapter(t, () => ({ status: 200, data }));
  const wrong = forecastResponse();
  wrong.cwaopendata.Dataset.Locations.Location.LocationName = "嘉義市";
  const missing = forecastResponse();
  delete missing.cwaopendata.Dataset.Locations.Location.WeatherElement.ElementValue;
  const multiple = forecastResponse();
  const locations = multiple.cwaopendata.Dataset.Locations;
  locations.Location = [locations.Location, locations.Location];
  for (data of [null, "<html>secret</html>", {}, wrong, missing, multiple,
    ...[[], "text", [null], ["甲", "  "], [{}], ["x".repeat(4097)]].map(forecastResponse)]) {
    const input = fixture({ city: "009" });
    await assert.rejects(require("../src/commands/cwa/weather_tool").execute(input),
      { code: "CWA_FORECAST", status: 200 });
    assert.deepEqual(input.replies, []);
  }
});

test("weather authorization failure edits the deferred reply and logs only safe diagnostics", async t => {
  const calls = weatherAdapter(t, () => ({ status: 403, data: "response secret" }));
  const command = require("../src/commands/cwa/weather_tool");
  const logs = [];
  const client = {
    commands: new Map([["weather_tool", command]]),
    sendErrorLog: error => logs.push(require("../src/utils/operationalLogs").diagnostics(error, "interactionCreate")),
  };
  const item = Object.assign(fixture({ city: "009" }), {
    commandName: "weather_tool", isChatInputCommand: () => true, isAutocomplete: () => false,
    async deferReply(options) {
      assert.equal(options.flags, require("discord.js").MessageFlags.Ephemeral);
      this.deferred = true;
    },
  });
  await require("../src/events/client/interactionCreate").execute(item, client);
  assert.equal(calls.length, 1);
  assert.equal(logs[0].http, "403");
  assert.equal(item.replies.length, 1);
  assert.match(item.replies[0].content, /發生錯誤/);
  assert.doesNotMatch(JSON.stringify([item.replies, logs]), /fixture|secret|https:|Authorization/i);
});
