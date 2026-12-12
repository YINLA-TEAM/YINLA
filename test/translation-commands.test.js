const assert = require("node:assert/strict");
const test = require("node:test");
const { MessageFlags } = require("discord.js");
const { normalizeTarget, TranslationError } = require("../src/services/translation");
const slash = require("../src/commands/translator/translator");
const commands = [
  [require("../src/commands/translator/MessageTranslator_ZH-TW"), "Chinese", "中文", "zh-TW"],
  [require("../src/commands/translator/MessageTranslator_EN"), "English", "英文", "en"],
  [require("../src/commands/translator/MessageTranslator_JA"), "Japanese", "日文", "ja"],
  [require("../src/commands/translator/MessageTranslator_KO"), "Korean", "韓文", "ko"],
];

function interaction(text, lan = "en", locale = "zh-TW") {
  return {
    options: { getString: (key) => ({ text, lan })[key] },
    targetMessage: { content: text },
    locale,
    replies: [],
    async deferReply(payload) { this.replies.push(payload); },
    async editReply(payload) { this.replies.push(payload); },
  };
}

function resultOf(event) {
  assert.equal(event.replies.length, 2);
  assert.deepEqual(event.replies[0], { flags: MessageFlags.Ephemeral });
  const payload = event.replies[1];
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  return payload;
}

function displaysOf(event) {
  const result = resultOf(event);
  assert.equal(result.flags, MessageFlags.IsComponentsV2);
  assert.equal(result.content, undefined);
  const container = result.components[0].toJSON();
  const parts = container.components.filter((part) => part.content).map((part) => part.content);
  assert.ok(parts.join("").length <= 4000);
  return parts;
}

test("all 25 existing slash choices normalize to supported v3 identifiers", () => {
  const data = slash.data.toJSON();
  assert.equal(data.name, "translator");
  assert.equal(data.name_localizations["zh-TW"], "翻譯");
  const codes = data.options[0].choices.map(({ value }) => normalizeTarget(value));
  assert.deepEqual(codes, "ar zh-CN zh-TW da nl en tl fr de el iw id it ja ko la ms my pl pt ru es sv th vi".split(" "));
});

for (const [command, language, localized, code] of commands) {
  test("message translation to " + language + " is localized and ephemeral", async () => {
    const data = command.data.toJSON();
    assert.equal(data.name, "Translate into " + language);
    assert.equal(data.name_localizations["zh-TW"], "將訊息翻譯成" + localized);
    assert.equal(data.name_localizations["zh-CN"], "将讯息翻译成" + localized.replace("韓", "韩"));
    const event = interaction("example");
    const calls = [];
    await command.execute(event, {
      translate: async (text, target) => {
        calls.push([text, normalizeTarget(target), event.replies.length]);
        return "result";
      },
    });
    assert.deepEqual(calls, [["example", code, 1]]);
    const parts = displaysOf(event);
    assert.equal(parts.length, 3);
    assert.match(parts[1], /example/);
    assert.match(parts[2], /result/);
  });
}

test("slash reply displays only translated text and keeps the menu language", async () => {
  const event = interaction("fixture", "iw");
  await slash.execute(event, { translate: async (_text, lang) => lang });
  const parts = displaysOf(event);
  assert.equal(parts.length, 2);
  assert.match(parts[1], /iw/);
  assert.doesNotMatch(parts.join(""), /fixture/);
});

test("bound V2 content and neutralize mentions and nested code fences", async () => {
  const event = interaction("```@everyone".padEnd(500, "`"));
  await commands[0][0].execute(event, {
    translate: async () => "```<@123> @here" + "😀".repeat(3000),
  });
  const parts = displaysOf(event);
  for (const part of parts.slice(1)) {
    assert.doesNotMatch(part, /@everyone|@here|<@123>/);
    assert.equal(part.split("```").length, 3);
    assert.ok(part.isWellFormed());
  }
  assert.match(parts[2], /…/);
});

test("fallback translations and validation errors remain private", async () => {
  for (const [command, event, expected] of [
    [slash, interaction("  "), /提供/],
    [slash, interaction("x".repeat(501)), /500/],
    [commands[2][0], interaction(null), /提供/],
    [slash, interaction("fixture", "bad", "en-US"), /supported/],
    [slash, interaction("fixture", "bad", "zh-CN"), /选择/],
  ]) {
    await command.execute(event);
    assert.match(resultOf(event).content, expected);
  }
});

test("provider errors cannot leak the request path, response, or original text", async (t) => {
  const logs = [];
  t.mock.method(console, "warn", (...args) => logs.push(args));
  for (const [error, expected] of [
    [new Error("fixture-private"), /暫時/],
    [new TranslationError("timeout"), /逾時/],
    [new TranslationError("limited"), /流量/],
  ]) {
    const event = interaction("fixture-private");
    await slash.execute(event, { translate: async () => { throw error; } });
    assert.match(resultOf(event).content, expected);
    assert.doesNotMatch(JSON.stringify(event.replies), /fixture-private/);
  }
  assert.deepEqual(logs, [["translation", "unavailable"], ["translation", "timeout"], ["translation", "limited"]]);
});

test("Discord payload errors are redacted before reaching the shared handler", async () => {
  const event = interaction("fixture-private");
  event.editReply = async () => { throw new Error("fixture-private"); };
  await assert.rejects(slash.execute(event, { translate: async () => "translated" }), {
    message: "Translation reply failed",
  });
});

test("a failed acknowledgement prevents dispatch and redacts interaction tokens", async () => {
  const event = interaction("fixture-private");
  event.deferReply = async () => { throw new Error("fixture-private"); };
  let called = false;
  await assert.rejects(slash.execute(event, { translate: async () => { called = true; } }), {
    message: "Translation acknowledgement failed",
  });
  assert.equal(called, false);
});
