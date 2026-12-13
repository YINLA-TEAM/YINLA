const assert = require("node:assert/strict");
const test = require("node:test");
const { MessageFlags } = require("discord.js");
const help = require("../src/commands/tools/help");
const report = require("../src/commands/tools/report");
const modal = require("../src/components/modals/report");
const menus = [
  require("../src/components/selectMenus/selectallhelp"),
  require("../src/components/selectMenus/application_commands"),
  require("../src/components/selectMenus/c_command"),
  require("../src/components/selectMenus/cpbl＿command"),
  require("../src/components/selectMenus/cpc_command"),
  require("../src/components/selectMenus/cwa_command"),
  require("../src/components/selectMenus/news_command"),
  require("../src/components/selectMenus/opendata_command"),
  require("../src/components/selectMenus/transport_command"),
];
const byId = new Map(menus.map((menu) => [menu.data.name, menu]));
const client = { user: { displayAvatarURL: () => "https://example.invalid/icon.png" } };

async function select(handler, value) {
  const responses = [];
  await handler.execute({
    commandId: "123456789123456789",
    values: [value],
    reply: (msg) => responses.push(JSON.parse(JSON.stringify(msg))),
  }, client);
  assert.equal(responses.length, 1);
  assert.equal(responses[0].flags, MessageFlags.Ephemeral);
  return responses[0];
}

test("all help categories and child menus serialize and return one private reply", async () => {
  const root = await select(help);
  assert.match(root.embeds[0].description, /123456789123456789/);
  const top = root.components[0].components[0];
  assert.equal(top.options.length, 8);
  const routes = new Set();
  for (const { value } of top.options) {
    const category = await select(byId.get(top.custom_id), value);
    const menu = category.components[0].components[0];
    for (const option of menu.options) {
      const message = await select(byId.get(menu.custom_id), option.value);
      assert.ok(message.embeds[0].description);
      if (option.value.startsWith("translator")) {
        assert.match(message.embeds[0].description, /外部翻譯服務/);
        assert.match(message.embeds[0].description, /只有你看得到/);
      }
      routes.add(menu.custom_id + ":" + option.value);
    }
  }
  assert.equal(routes.size, 25);
  assert.ok(routes.has("news:news_weather"));
});

test("CPC help omits the unrelated campaign thumbnail", async () => {
  const message = await select(byId.get("cpc"), "oilPrice");
  assert.equal(message.embeds[0].thumbnail, undefined);
});

test("expired or missing help menu values are acknowledged instead of timing out", async () => {
  assert.equal(byId.size, 9);
  for (const menu of menus) {
    assert.match((await select(menu, "expired")).content, /help/);
  }
});

test("report form identifies recipients and cautions against submitting sensitive data", async () => {
  let form;
  await report.execute({ showModal: (builder) => { form = builder.toJSON(); } });
  assert.equal(form.custom_id, modal.data.name);
  assert.match(form.title, /機器人維護者/);
  assert.match(form.components[1].components[0].placeholder, /密碼/);
});

async function submit(t, value, { rejected = false, configured = true } = {}) {
  const previous = process.env;
  process.env = configured ? { logs_channel: "configured" } : {};
  t.after(() => { process.env = previous; });
  const events = [];
  const channel = {
    guildId: "destination",
    isTextBased: () => true,
    send: async (message) => {
      events.push({ send: JSON.parse(JSON.stringify(message)) });
      if (rejected) throw new Error("sensitive-diagnostic");
    },
  };
  await modal.execute({
    fields: { getTextInputValue: (id) => id === "report-title" ? "測試" : value },
    user: { id: "private-user-id", tag: "private-name" },
    guild: { id: "private-guild-id", name: "private-guild-name" },
    deferReply: (message) => events.push({ defer: message.flags }),
    editReply: (message) => events.push({ reply: message }),
  }, { channels: { cache: new Map([["configured", channel]]) } });
  assert.deepEqual(events[0], { defer: MessageFlags.Ephemeral });
  return events;
}

test("legacy report destination receives safe fenced content without user or guild metadata", async (t) => {
  const events = await submit(t, "``` @everyone [test](https://example.invalid)");
  assert.equal(events.length, 3);
  const message = events[1].send;
  assert.deepEqual(message.allowedMentions, { parse: [] });
  assert.doesNotMatch(JSON.stringify(message), /private-/);
  assert.equal(message.embeds[0].fields[1].value.match(/```/g).length, 2);
  assert.match(events[2].reply.embeds[0].data.title, /成功/);
});

test("invalid reports and delivery errors return a private, sanitized failure", async (t) => {
  for (const value of [" ", "a".repeat(1001)]) {
    const events = await submit(t, value);
    assert.equal(events.length, 2);
    assert.match(events[1].reply, /標題/);
  }
  const missing = await submit(t, "test", { configured: false });
  assert.match(missing[1].reply.embeds[0].data.title, /尚未設定/);
  const failed = await submit(t, "test", { rejected: true });
  assert.match(failed[2].reply, /失敗/);
  assert.doesNotMatch(failed[2].reply, /sensitive-diagnostic/);
});
