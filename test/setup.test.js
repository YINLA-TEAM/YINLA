const test = require("node:test");
const assert = require("node:assert/strict");
const { PermissionFlagsBits: P, ChannelType, MessageFlags } = require("discord.js");

const commands = ["cpc", "eq", "weather-alert", "welcome"];
const models = ["cpcChannel", "eqChannel", "weatherAlertChannel", "welcome"];

function fixture(admin = true, target = "guild", action = "建立") {
  const replies = [];
  const channel = {
    id: "channel", guildId: target, type: ChannelType.GuildText,
    permissionsFor: () => ({ has: (bits) => !bits.includes(P.Administrator) }),
  };
  return {
    guild: { id: "guild", members: { me: { permissions: { has: () => true } } } },
    memberPermissions: { has: (bit) => admin && bit === P.Administrator },
    options: {
      getChannel: () => channel,
      getString: (key) => key === "action" ? "upsert" : key === "setup-remove" ? action : null,
      getBoolean: () => null, getRole: () => null,
    },
    replies, reply: async (payload) => replies.push(payload),
    deferReply: async () => {}, editReply: async (payload) => replies.push(payload),
  };
}

for (const [index, name] of commands.entries()) {
  const model = require("../src/Model/" + models[index]);
  const command = require("../src/commands/tools/setup-" + name);
  test(name + " denies non-admin, foreign channel and DM before database access", async (t) => {
    const calls = [];
    for (const op of ["findOne", "deleteMany", "create", "findOneAndUpdate"]) {
      t.mock.method(model, op, async () => { calls.push(op); });
    }
    for (const item of [fixture(false), fixture(true, "other"), { ...fixture(), guild: null }]) {
      await command.execute(item);
      assert.deepEqual(calls, []);
      assert.equal(item.replies[0].flags, MessageFlags.Ephemeral);
    }
  });
  test(name + " writes only the invoking guild without bot administrator", async (t) => {
    const writes = [];
    t.mock.method(model, "findOne", async () => null);
    t.mock.method(model, "create", async (doc) => writes.push(doc));
    t.mock.method(model, "findOneAndUpdate", async (query, doc) => writes.push({ ...query, ...doc }));
    const input = fixture();
    input.guild.members.me.permissions.has = () => false;
    await command.execute(input);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].Guild, "guild");
    assert.equal(writes[0].Channel, "channel");
    assert.equal(input.replies.length, 1);
    if (name === "weather-alert") {
      await command.execute(input);
      assert.deepEqual(writes[1].LastAlertSignatures, []);
      assert.deepEqual(writes[1].AlertSegments, []);
      assert.ok(writes[0].DeliveryVersion);
      assert.notEqual(writes[0].DeliveryVersion, writes[1].DeliveryVersion);
    }
  });
}

test("overlapping settings writes in one guild do not race, and removal clears duplicate rows", async (t) => {
  const model = require("../src/Model/cpcChannel");
  const command = require("../src/commands/tools/setup-cpc");
  t.mock.method(model, "findOne", async () => null);
  const create = t.mock.method(model, "create", async () => {});
  const remove = t.mock.method(model, "deleteMany", async () => ({ deletedCount: 2 }));
  const second = fixture();
  await Promise.all([command.execute(fixture()), command.execute(second)]);
  assert.equal(create.mock.callCount(), 1);
  assert.match(second.replies[0].content, /設定更新中/);
  await command.execute(fixture(true, "guild", "移除"));
  assert.deepEqual(remove.mock.calls[0].arguments, [{ Guild: "guild" }]);
});

test("guild admin can remove an inaccessible destination but cannot create there", async (t) => {
  const item = fixture();
  item.options.getChannel = () => null;
  const command = require("../src/commands/tools/setup-weather-alert");
  const model = require("../src/Model/weatherAlertChannel");
  const remove = t.mock.method(model, "deleteMany", async () => {});
  await command.execute(item);
  assert.equal(item.replies[0].flags, MessageFlags.Ephemeral);
  item.options.getString = () => "remove";
  await command.execute(item);
  assert.deepEqual(remove.mock.calls[0].arguments, [{ Guild: "guild" }]);
});
