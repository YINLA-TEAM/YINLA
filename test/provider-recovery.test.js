const test = require("node:test");
const assert = require("node:assert/strict");
const axios = require("axios");
const { ComponentType, MessageFlags } = require("discord.js");
const { parseCPCOilPrice } = require("../src/services/cpcPrice");
const metro = require("../src/commands/publicTransport/trtc");

// Selected facts cross-checked against CPC open data on 2026-12-13.
// Markup is reconstructed. No full upstream documents or hidden form fields.
const prices = {
  PriceUpdate: "12月14日", sPrice1: "31.2", sPrice2: "32.7", sPrice3: "34.7",
  sPrice4: "32.7", sPrice5: "29.9", sPrice6: "16.3",
  UpOrDown_Html: '<div class="ups_and_downs same"><b class="sys">不調整</b><b class="rate"><i></i></b></div>',
};

async function execute(command) {
  let deferred, reply;
  await command.execute({
    deferReply: async (options) => { deferred = options.flags; },
    editReply: async (message) => { reply = JSON.parse(JSON.stringify(message)); },
  });
  assert.equal(deferred, MessageFlags.Ephemeral);
  return reply;
}

function checkOilLayout(message) {
  const { TextDisplay, Separator, ActionRow } = ComponentType;
  const items = message.components[0].components;
  assert.deepEqual(items.map(item => item.type), [
    TextDisplay, Separator, TextDisplay, Separator, TextDisplay, ActionRow,
  ]);
  assert.match(items[0].content, /<t:\d+>/);
  assert.deepEqual(items.at(-1).components.map(button => button.url), [
    "https://www.cpc.com.tw/", "https://www.cpc.com.tw/HistoryPrice/469",
  ]);
}

test("CPC query requests the current first-party feed and renders six prices and working links", async t => {
  const get = t.mock.method(axios, "get", async () => ({ data: prices }));
  const message = await execute(require("../src/commands/cpc/cpc_oilprice"));
  const [url, options] = get.mock.calls[0].arguments;
  assert.equal(url, "https://www-siteapi.cpc.com.tw/1/CommonOilPriceAPI?handler=TodayOilPriceString");
  assert.equal(options.maxRedirects, 0);
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(message.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(message.allowedMentions.parse, []);
  const body = JSON.stringify(message.components);
  for (const price of ["31.2", "32.7", "34.7", "29.9", "16.3"]) assert.ok(body.includes(price));
  assert.match(body, /本週汽油價格不調整/);
  checkOilLayout(message);
});

test("CPC does not invent unchanged prices for unrecognized adjustments", () => {
  for (const html of ["", '<b class="sys">未知</b>', '<b class="sys">調降</b>']) {
    assert.throws(() => parseCPCOilPrice({ ...prices, UpOrDown_Html: html }));
  }
  const rise = prices.UpOrDown_Html.replace("不調整", "調漲").replace("<i>", "<i>0.3");
  assert.equal(parseCPCOilPrice({ ...prices, UpOrDown_Html: rise }).rate, "0.3");
});

// Same six route labels and nesting as the operator's WebAbnormal page.
const routes = ["文湖線", "淡水信義線", "松山新店線", "中和新蘆線", "板南線", "環狀線"];
const row = name => '<div class="realstatusdetail__item"><p class="realstatusdetail__line">' +
  name + '</p><div class="realstatus__img"><img title="目前正常營運"></div></div>';
const page = routes.map(row).join("");

test("Taipei Metro renders each status independently and keeps the operator notice", async t => {
  const sample = page.replace("目前正常營運", "系統異常") +
    '<div class="realstatus__desc"><p class="realstatus__text">營運公告</p></div>' +
    '<div class="abnormalpic"><img src="/map.png"></div>';
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(sample));
  const reply = await execute(metro);
  assert.equal(fetch.mock.calls[0].arguments[0], "https://web.metro.taipei/pages2026/WebAbnormal");
  assert.equal(fetch.mock.calls[0].arguments[1].redirect, "error");
  const [embed] = reply.embeds;
  assert.match(embed.description, /BR.*文湖線.*🟠 系統異常/);
  assert.equal(embed.description.match(/🟢/g).length, 5);
  assert.match(embed.description, /營運公告/);
  assert.equal(embed.image.url, "https://web.metro.taipei/map.png");
  assert.equal(metro.parseStatus(sample.replace("/map.png", "https://example.invalid/")).image, undefined);
  assert.match(metro.parseStatus(page.replace("目前正常營運", "暫停行駛")).description, /🟡 暫停行駛/);
});

test("Metro rejects partial, ambiguous and incomplete current route data", () => {
  for (const html of [row("板南線"), page.replace("板南線", "文湖線"), page.replace("title", "alt"),
    page.replace("板南線", "未知"), page.replace("目前正常營運", "")]) {
    assert.throws(() => metro.parseStatus(html));
  }
});

test("weekly CPC retries an unconfirmed destination after restart without resending successes", async t => {
  const model = require("../src/Model/cpcChannel");
  const event = require("../src/events/guild/new_cpcPrice");
  const { ChannelType } = require("discord.js");
  const rows = ["a", "b"].map(id => ({ _id: id, Guild: id, Channel: id }));
  const sent = [];
  t.mock.method(model, "find", () => ({
    maxTimeMS: () => ({ lean: async () => structuredClone(rows) }),
  }));
  t.mock.method(model, "exists", async filter => rows.some(row => row._id === filter._id));
  t.mock.method(model, "updateOne", async (filter, { $set }) => {
    Object.assign(rows.find(row => row._id === filter._id), $set);
    return { matchedCount: 1 };
  });
  let data = "<html>";
  t.mock.method(axios, "get", async () => ({ data }));
  function start(failing) {
    const cache = new Map();
    for (const { Guild: id } of rows) {
      const channel = {
        id, guildId: id, type: ChannelType.GuildText,
        async send(message) {
          if (id === failing) throw new Error("test only");
          sent.push([id, JSON.parse(JSON.stringify(message))]);
        },
      };
      cache.set(id, { id, channels: { cache: new Map([[id, channel]]) } });
    }
    const job = event.execute({ guilds: { cache } });
    t.after(() => job.stop());
    return job;
  }
  const first = start("b");
  await first.tick();
  assert.deepEqual(sent, []);
  data = prices;
  await Promise.all([first.tick(), first.tick()]);
  await first.stop();
  assert.deepEqual(rows.map(r => r.priceUpdateDate), ["12月14日", undefined]);
  const restart = start();
  await restart.tick();
  await restart.tick();
  assert.deepEqual(sent.map(([id]) => id), ["a", "b"]);
  assert.deepEqual(rows.map(r => r.priceUpdateDate), ["12月14日", "12月14日"]);
  for (const [, message] of sent) {
    checkOilLayout(message);
    assert.match(JSON.stringify(message.components), /31\.2/);
    assert.deepEqual(message.allowedMentions.parse, []);
  }
});
