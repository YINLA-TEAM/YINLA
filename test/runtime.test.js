const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { GatewayIntentBits, MessageFlags, PermissionFlagsBits: P } = require("discord.js");
const { createBot, start, stop } = require("../src/runtime");
const { execute } = require("../src/events/client/interactionCreate");
const { assignable } = require("../src/utils/setup");

test("all and only tracked commands, events and components are registered offline", async () => {
  const registry = require("../src/registry.json");
  for (const [group, files] of Object.entries(registry)) {
    const root = "src/" + group + "/";
    const tracked = execFileSync("git", ["ls-files", "-z", "--", root + "*.js"], { encoding: "utf8" });
    assert.deepEqual(files, tracked.split("\0").filter(Boolean).map((s) => s.slice(root.length)).sort());
  }
  const bot = createBot();
  try {
    assert.equal(bot.commandArray.length, 30);
    assert.equal(bot.commands.size, 30);
    assert.equal(bot.options.intents.bitfield, GatewayIntentBits.Guilds | GatewayIntentBits.GuildMembers);
    assert.deepEqual(bot.options.allowedMentions.parse, []);
    assert.equal(bot.selectMenus.size, 9);
    assert.equal(bot.modals.size, 1);
    assert.equal(bot.listenerCount("clientReady"), 7);
    const names = new Set();
    for (const cmd of bot.commandArray) {
      assert.ok(cmd.name.length <= 32);
      const zh = cmd.name_localizations?.["zh-TW"];
      assert.ok(zh && zh.length <= 32 && !names.has(zh), cmd.name);
      names.add(zh);
      if (cmd.name.startsWith("setup-")) assert.equal(cmd.default_member_permissions, String(P.Administrator));
      for (const option of cmd.options ?? []) {
        assert.ok((option.choices?.length ?? 0) <= 25);
        if (option.autocomplete) assert.equal(typeof bot.commands.get(cmd.name).autocomplete, "function");
      }
    }
  } finally {
    await stop(bot);
  }
});

const config = { token: "fixture", databaseToken: "mongodb://example.invalid/db", botId: "1".repeat(18) };

test("validate before connecting, await database, registration and login in order", async () => {
  const calls = [];
  const db = { set: () => {}, connect: async () => calls.push("connect") };
  const client = { login: async () => calls.push("login"), registerCommands: async () => calls.push("register") };
  await assert.rejects(start(client, {}, db), /configuration/);
  assert.deepEqual(calls, []);
  await start(client, config, db);
  assert.deepEqual(calls, ["connect", "register", "login"]);
  await assert.rejects(start(client, config, { ...db, connect: async () => { throw new Error(); } }));
  assert.equal(calls.length, 3);
  await assert.rejects(start({ ...client, registerCommands: async () => { throw new Error(); } }, config, db));
  assert.equal(calls.at(-1), "connect");
});

test("shutdown drains once and interrupts startup before Discord writes", async () => {
  const calls = [];
  const client = {
    jobs: new Set([{ stop: async () => calls.push("jobs") }]),
    destroy: async () => calls.push("destroy"),
  };
  const db = { set() {}, connect: () => stop(client, db), disconnect: async () => calls.push("disconnect") };
  await start(client, config, db);
  await Promise.all([stop(client, db), stop(client, db)]);
  assert.deepEqual(calls, ["jobs", "destroy", "disconnect"]);
});

test("welcome role must remain assignable at join time", () => {
  const guild = { id: "A", members: { me: {
    permissions: { has: (flag) => flag === P.ManageRoles }, roles: { highest: { comparePositionTo: () => 1 } },
  } } };
  const role = { id: "R", guild, permissions: { has: () => false } };
  assert.equal(assignable(guild, role), true);
  for (const invalid of [{ managed: true }, { id: "A" }, { guild: { id: "B" } }, { permissions: { has: () => true } }]) {
    assert.equal(assignable(guild, { ...role, ...invalid }), false);
  }
  guild.members.me.roles.highest.comparePositionTo = () => 0;
  assert.equal(assignable(guild, role), false);
});

for (const [state, method] of [["new", "reply"], ["deferred", "editReply"],
  ["replied", "followUp"], ["autocomplete", "respond"]]) {
  test("interaction failure is acknowledged once for " + state, async () => {
    const fail = async () => { throw new Error("private fixture"); };
    const calls = [];
    const client = {
      commands: new Map([["example", { execute: fail, autocomplete: fail }]]),
      sendErrorLog: async () => calls.push("log"),
    };
    await execute({
      commandName: "example", [state]: true,
      isAutocomplete: () => state === "autocomplete",
      isChatInputCommand: () => state !== "autocomplete", isContextMenuCommand: () => false,
      [method]: async (value) => calls.push(value),
    }, client);
    assert.equal(calls.length, 2);
    assert.equal(calls[1], "log");
    assert.doesNotMatch(JSON.stringify(calls), /private fixture/);
    if (method === "respond") assert.deepEqual(calls[0], []);
    else if (method !== "editReply") assert.equal(calls[0].flags, MessageFlags.Ephemeral);
  });
}

test("error logging discards the entire payload and bounds Discord reports", async (t) => {
  const { EventEmitter } = require("node:events");
  const client = new EventEmitter();
  const logs = [];
  const reports = [];
  const prior = process.env.error_channel;
  process.env.error_channel = "fixture";
  t.after(() => {
    if (prior === undefined) delete process.env.error_channel;
    else process.env.error_channel = prior;
  });
  t.mock.method(console, "error", (value) => logs.push(value));
  client.channels = { cache: new Map([["fixture", {
    type: require("discord.js").ChannelType.GuildText, guild: { roles: { everyone: {} } },
    permissionsFor: () => ({ has: () => false }), send: async (value) => reports.push(value),
  }]]) };
  require("../src/functions/handlers/handleErrors")(client);
  for (let i = 0; i < 2; i++) await client.sendErrorLog(new Error("private"), { text: "private" }, "private");
  assert.equal(reports.length, 1);
  assert.equal(logs.length, 2);
  assert.doesNotMatch(JSON.stringify([logs, reports]), /private/);
});

test("invite uses the current bot and requests only view, send and embeds", async () => {
  const user = { id: "123456789012345678", displayAvatarURL: () => "https://example.invalid/avatar" };
  let result;
  await require("../src/commands/info/invite").execute({
    reply: (value) => { result = value; },
  }, { user });
  const url = new URL(result.components[0].toJSON().components[0].url);
  assert.equal(url.searchParams.get("client_id"), user.id);
  assert.equal(url.searchParams.get("permissions"), String(P.ViewChannel | P.SendMessages | P.EmbedLinks));
});

test("legacy oversized welcome content cannot break role assignment or ping other members", async (t) => {
  const model = require("../src/Model/welcome");
  let active = true;
  const queries = [];
  t.mock.method(model, "exists", async query => { queries.push(query); return active; });
  t.mock.method(model, "findOne", async () => ({ _id: "old", Channel: "C", Msg: "@everyone" + "a".repeat(4096), Role: "R" }));
  const sent = [];
  const roles = [];
  const guild = {
    id: "A", memberCount: 1,
    members: { me: { permissions: { has: () => true }, roles: { highest: { comparePositionTo: () => 1 } } } },
    channels: { cache: new Map([["C", { send: (message) => sent.push(message) }]]) },
    roles: { cache: new Map() },
  };
  guild.roles.cache.set("R", { id: "R", guild, permissions: { has: () => false } });
  const user = { id: "1", createdTimestamp: Date.now(), displayAvatarURL: () => "https://example.invalid/a" };
  const member = { guild, user, joinedTimestamp: Date.now(), roles: { add: (role) => roles.push(role.id) } };
  await require("../src/events/client/guildMemberAdd").execute(member, { user });
  guild.channels.cache.get("C").send = async () => { active = false; };
  await require("../src/events/client/guildMemberAdd").execute(member, { user });
  assert.deepEqual(roles, ["R"]);
  assert.equal(queries.length, 2);
  assert.deepEqual(queries[1], { _id: "old", Guild: "A", Channel: "C", Role: "R" });
  assert.equal(sent[0].embeds[0].toJSON().description.length, 4096);
  assert.deepEqual(sent[0].allowedMentions, { users: ["1"], parse: [] });
});
