const { EventEmitter } = require("node:events");
const { resolve } = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const { ChannelType, DiscordAPIError, PermissionFlagsBits } = require("discord.js");
const setup = require("../src/functions/handlers/handleErrors");
const command = require("../src/events/logs/command");
const router = require("../src/events/client/interactionCreate");
const { scheduleNotification } = require("../src/services/notificationJob");

function fixture(t) {
  const prior = process.env;
  process.env = { logs_channel: "commands", error_channel: "errors", YINLA_REVISION: "a".repeat(40) };
  t.after(() => { process.env = prior; });
  const logs = [], errors = [], local = [];
  t.mock.method(console, "error", (...args) => local.push(args));
  const client = new EventEmitter();
  client.commands = new Map([["cpc_oil", {}], ["translator", {}]]);
  const channel = out => ({
    type: ChannelType.GuildText, guild: { roles: { everyone: {} } },
    permissionsFor: () => ({ has: flag => flag !== PermissionFlagsBits.ViewChannel }),
    send: async payload => out.push(JSON.parse(JSON.stringify(payload))),
  });
  client.channels = { cache: new Map([["commands", channel(logs)], ["errors", channel(errors)]]) };
  setup(client);
  const item = {
    isCommand: () => true, isChatInputCommand: () => true, isAutocomplete: () => false,
    user: { id: "1".repeat(18) }, guild: { name: "測試@everyone", id: "2".repeat(18) },
    channelId: "3".repeat(18), commandName: "cpc_oil", commandId: "4".repeat(18),
    id: "5".repeat(18), client, options: { value: "secret" }, targetMessage: { content: "secret" },
    customId: "secret", token: "secret",
  };
  return { client, item, logs, errors, local };
}

test("private operational embeds share IDs, revision and timestamp but exclude arbitrary data", async t => {
  const { client, item, logs, errors, local } = fixture(t);
  const error = Object.assign(new TypeError("secret"), {
    code: "ECONNRESET", response: { status: 503, data: "secret" },
    stack: "TypeError: secret\n    at secret (" + resolve("src/services/cpcPrice.js") + ":35:8)\n" +
      "    at secret (https://example.invalid/secret:1:2)\n    at /home/secret/src/secret.js:1:2",
  });
  await command.execute(item, client);
  await client.sendErrorLog(error, item);
  assert.equal(logs.length, 1);
  assert.equal(errors.length, 1);
  for (const payload of [...logs, ...errors]) {
    assert.deepEqual(payload.allowedMentions.parse, []);
    const [embed] = payload.embeds;
    assert.ok(Date.parse(embed.timestamp));
    assert.match(embed.footer.text, /v\d+\.\d+\.\d+ \(a{12}\)/);
    const text = JSON.stringify(embed.fields);
    for (const value of ["<@" + item.user.id + ">", "<#" + item.channelId + ">", "測試",
      item.guild.id, item.commandId, item.commandName, item.id]) assert.ok(text.includes(value));
  }
  assert.equal(logs[0].embeds[0].title, "📜 | Command Logs");
  assert.equal(errors[0].embeds[0].title, "⚠️ | Error Logs");
  const diagnostics = JSON.stringify(errors);
  for (const value of ["TypeError", "503", "ECONNRESET", "services/cpcPrice.js:35:8"]) {
    assert.ok(diagnostics.includes(value));
  }
  assert.doesNotMatch(JSON.stringify([logs, errors, local]), /@everyone|secret|https:|\/Users|\/home/);
  assert.doesNotMatch(JSON.stringify(local), /1111111|2222222|3333333|測試/);
});

test("Discord REST errors retain their class without copying their dynamic name or request", async t => {
  const { client, item, errors, local } = fixture(t);
  const error = new DiscordAPIError({ message: "secret" }, 50013, 403, "POST",
    "https://example.invalid/secret", { body: { content: "secret" } });
  await client.sendErrorLog(error, item);
  const fields = Object.fromEntries(errors[0].embeds[0].fields.map(({ name, value }) => [name, value]));
  assert.equal(fields.Error, "DiscordAPIError");
  assert.equal(fields.Code, "50013");
  assert.equal(fields.HTTP, "403");
  assert.doesNotMatch(JSON.stringify([errors, local]), /secret|example\.invalid|DiscordAPIError\[/);
});

test("the cooldown groups repeats only, ignores unsafe diagnostics, and recovers after a failed send", async t => {
  const { client, item, errors, local } = fixture(t);
  let now = 100;
  t.mock.method(Date, "now", () => now);
  const error = Object.assign(new Error("secret"), { name: "secret", code: "SECRET_KEY", status: 502 });
  const send = () => client.sendErrorLog(error, item);
  await send();
  await send();
  error.status = 504;
  await send();
  item.commandName = "translator";
  await send();
  now += 30001;
  await send();
  assert.equal(errors.length, 4);
  const destination = client.channels.cache.get("errors");
  const original = destination.send;
  destination.send = async () => { throw new Error("secret"); };
  error.status = 500;
  await send();
  destination.send = original;
  await send();
  assert.equal(errors.length, 5);
  assert.doesNotMatch(JSON.stringify([errors, local]), /secret/i);
});

test("DMs, missing and public destinations and a failed log send are isolated", async t => {
  const { client, item, logs, errors } = fixture(t);
  delete item.guild;
  await command.execute(item, client);
  assert.match(JSON.stringify(logs), /DM/);
  const destination = client.channels.cache.get("commands");
  destination.permissionsFor = () => ({ has: () => true });
  await command.execute(item, client);
  destination.permissionsFor = () => null;
  await command.execute(item, client);
  delete process.env.error_channel;
  await client.sendErrorLog(new Error(), item);
  assert.equal(logs.length, 1);
  assert.equal(errors.length, 0);
  destination.permissionsFor = () => ({ has: () => false });
  destination.send = () => { throw new Error("secret"); };
  await command.execute(item, client);
});

test("handled provider errors and scheduled poll failures reach the error destination", async t => {
  const { client, item, errors } = fixture(t);
  t.mock.method(require("axios"), "get", async () => { throw Object.assign(new Error("secret"), { status: 404 }); });
  client.commands.set("cpc_oil", require("../src/commands/cpc/cpc_oilprice"));
  let reply;
  item.deferReply = async () => {};
  item.editReply = async value => { reply = value; };
  await router.execute(item, client);
  assert.match(reply.content, /發生錯誤/);
  const job = scheduleNotification(client, {
    name: "CPC_P", cronTime: "0 10 12 * * 0", run: async () => { throw new SyntaxError("secret"); },
  });
  try { await job.tick(); } finally { await job.stop(); }
  assert.equal(errors.length, 2);
  assert.match(JSON.stringify(errors[0]), /404/);
  assert.match(JSON.stringify(errors[1]), /CPC_P/);
  assert.doesNotMatch(JSON.stringify(errors), /secret/);
});

test("a stalled error destination does not hold a failed command open", { timeout: 1500 }, async t => {
  const { client, item } = fixture(t);
  const stalled = Promise.withResolvers();
  t.after(() => stalled.resolve());
  client.channels.cache.get("errors").send = () => stalled.promise;
  client.commands.set("cpc_oil", { execute: async () => { throw new TypeError(); } });
  let replies = 0;
  item.reply = async () => { replies++; };
  await router.execute(item, client);
  assert.equal(replies, 1);
});

test("restricted command logs receive errors when the error destination is unset or shared", async t => {
  const { client, item, logs, errors, local } = fixture(t);
  delete process.env.error_channel;
  await client.sendErrorLog(new Error("secret"), item);
  assert.equal(logs.length, 1);
  process.env.error_channel = process.env.logs_channel;
  await command.execute(item, client);
  await client.sendErrorLog(new SyntaxError("secret"), item);
  assert.deepEqual(logs.map(p => p.embeds[0].title), ["⚠️ | Error Logs", "📜 | Command Logs", "⚠️ | Error Logs"]);
  assert.ok(logs.every(p => !p.allowedMentions.parse.length && JSON.stringify(p).includes(item.id)));
  assert.doesNotMatch(JSON.stringify([logs, errors, local]), /secret/);
  assert.equal(errors.length, 0);
});

test("unsafe destinations warn locally without rerouting and can recover immediately", async t => {
  const { client, item, logs, errors, local } = fixture(t);
  const report = () => client.sendErrorLog(new Error("secret"), item);
  const channel = client.channels.cache.get("errors");
  channel.permissionsFor = () => ({ has: () => true });
  await report();
  assert.equal(errors.length, 0);
  assert.equal(logs.length, 0);
  process.env.error_channel = process.env.logs_channel;
  const shared = client.channels.cache.get("commands");
  const restricted = shared.permissionsFor;
  shared.permissionsFor = () => null;
  await command.execute(item, client);
  await report();
  assert.equal(local.filter(args => args[0].includes("unavailable or unrestricted")).length, 3);
  assert.equal(logs.length, 0);
  shared.permissionsFor = restricted;
  await report();
  assert.equal(logs.length, 1);
  assert.doesNotMatch(JSON.stringify(local), /secret/);
});

test("subscriber failures identify distinct destinations without message content", async t => {
  const { client, errors } = fixture(t);
  const { deliverLatest } = require("../src/services/notificationJob");
  const rows = ["7", "8"].map(number => ({ Guild: number.repeat(18), Channel: number.repeat(19) }));
  client.guilds = { cache: new Map(rows.map(({ Guild, Channel }) => [Guild, {
    id: Guild, name: "測試", channels: { cache: new Map([[Channel, {
      id: Channel, guildId: Guild, type: ChannelType.GuildText,
      send: async () => { throw Object.assign(new Error("secret"), { code: 50013 }); },
    }]]) },
  }])) };
  const model = { find: () => ({ maxTimeMS: () => ({ lean: () => rows }) }), exists: async () => true };
  await deliverLatest(client, model, new AbortController().signal, "priceUpdateDate", "secret", {});
  assert.equal(errors.length, 2);
  const text = JSON.stringify(errors);
  assert.ok(rows.every(row => text.includes(row.Guild) && text.includes(row.Channel)));
  assert.match(text, /50013/);
  assert.doesNotMatch(text, /secret/);
});

test("two earthquake feeds failing at the same destination remain distinct", async t => {
  const { client, errors } = fixture(t);
  const { deliverLatest } = require("../src/services/notificationJob");
  const row = { Guild: "2".repeat(18), Channel: "3".repeat(18) };
  const channel = { id: row.Channel, guildId: row.Guild, type: ChannelType.GuildText,
    send: async () => { throw Object.assign(new Error("secret"), { code: 50013 }); } };
  const guild = { id: row.Guild, channels: { cache: new Map([[row.Channel, channel]]) } };
  client.guilds = { cache: new Map([[row.Guild, guild]]) };
  const model = { find: () => ({ maxTimeMS: () => ({ lean: () => [row] }) }), exists: async () => true };
  for (const key of ["E_LastReportContent", "S_LastReportContent", "S_LastReportContent"]) {
    await deliverLatest(client, model, new AbortController().signal, key, "secret", {});
  }
  assert.equal(errors.length, 2);
  assert.match(JSON.stringify(errors[0]), /E-A0015-001/);
  assert.match(JSON.stringify(errors[1]), /E-A0016-001/);
});
