const assert = require("node:assert/strict");
const test = require("node:test");
const { MessageFlags } = require("discord.js");
const { gameTime, playerLink, fixed } = require("../src/utils/cpblDisplay");
const stats = require("../src/types/cpblStats");
const cache = require("../src/types/cpblFetch");

function sampleGame() {
  return {
    GameSno: 1, GameId: "2026-A-1", KindCode: "A", GameStatus: "LIVE",
    PreExeDate: "2026-12-12T12:30:00",
    Visiting: { Team: { Name: "中信兄弟", Code: "A" }, Score: "10", HittingCnt: 5, ErrorCnt: 0 },
    Home: { Team: { Name: "味全龍", Code: "B" }, Score: "2", HittingCnt: 1, ErrorCnt: 0 },
    LiveLog: [{ InningSeq: "1", VisitingHomeType: "1", Content: "fixture", IsScoreCnt: 1 }],
  };
}

async function invoke(command, view) {
  const replies = [];
  let flags;
  await command.execute({
    options: {
      getInteger: (key) => key === "game_year" ? 2026 : 1,
      getString: (key) => key === "game_type" ? "A" : view,
    },
    deferReply: (options) => { flags = options.flags; },
    editReply: (message) => replies.push(message),
    followUp: (message) => replies.push(message),
  });
  assert.equal(flags, MessageFlags.Ephemeral);
  assert.ok(replies.length > 0);
  return replies;
}

test("CPBL time and numeric strings are normalized and player links stay on the league origin", () => {
  assert.equal(gameTime("2026-12-12T12:30:00"), gameTime("2026-12-12T04:30:00Z"));
  assert.equal(gameTime("unavailable"), "未提供");
  assert.equal(fixed("0.276", 3), "0.276");
  assert.equal(fixed("unavailable", 2), "—");
  assert.equal(playerLink("測試", "A-123"), "[測試](https://stats.cpbl.com.tw/players/A-123)");
  assert.equal(playerLink("測試", "../bad)"), "測試");
});

test("all CPBL game views work without officials and with mixed string and numeric data", async (t) => {
  const game = sampleGame();
  game.Home.Hitters = [{ HitterName: "測試", Avg: "0.276" }];
  game.Home.Pitchers = [{ PitcherName: "測試", Era: "1.20" }];
  t.mock.method(stats, "fetchGameDetail", async () => game);
  t.mock.method(cache, "cpblCached", (key, duration, get) => get());
  const command = require("../src/commands/cpbl/game");
  const [general] = await invoke(command, "general");
  assert.equal(general.flags, MessageFlags.IsComponentsV2);
  assert.deepEqual(general.allowedMentions, { parse: [] });
  assert.match(JSON.stringify(general), /裁判資料未提供/);
  for (const [view, expected] of [
    ["batting", ".276"], ["pitching", "1.20"], ["scoring", "fixture"], ["playbyplay", "fixture"],
  ]) {
    const [message] = await invoke(command, view);
    assert.ok(message.embeds[0].toJSON().description.includes(expected), view);
  }
});

test("large live score sets respect Discord's combined embed limit on private replies", async (t) => {
  const games = Array.from({ length: 10 }, (_, i) => {
    const game = sampleGame();
    game.GameId = `2026-A-${i + 1}`;
    game.GameSno = i + 1;
    game.LiveLog[0].HitterName = game.LiveLog[0].PitcherName = "甲".repeat(100);
    game.LiveLog[0].HitterAcnt = game.LiveLog[0].PitcherAcnt = "a".repeat(80);
    return game;
  });
  t.mock.method(stats, "fetchTodayGames", async () => ({ games }));
  t.mock.method(stats, "fetchGameDetail", async (id) => games.find((game) => game.GameId === id));
  t.mock.method(stats, "fetchStandings", async () => ({ fullYear: [] }));
  t.mock.method(cache, "cpblCached", (key, duration, get) => get());
  const replies = await invoke(require("../src/commands/cpbl/score"));
  assert.ok(replies.length > 1);
  assert.equal(replies.flatMap((reply) => reply.embeds).length, 10);
  for (const [index, reply] of replies.entries()) {
    if (index) assert.equal(reply.flags, MessageFlags.Ephemeral);
    assert.ok(reply.embeds.reduce((sum, embed) => sum + embed.length, 0) <= 6000);
    for (const embed of reply.embeds) assert.ok(embed.toJSON().description);
  }
});

test("CPBL standings render decimal strings without throwing", async (t) => {
  t.mock.method(stats, "fetchStandings", async () => ({
    firstHalf: [{
      Ranking: 1, Team: { Name: "中信兄弟" }, GameCnt: 2,
      GameResultWCnt: 1, GameResultLCnt: 1, GameResultTCnt: 0,
      Pct: "0.500", Strk: 1,
    }],
  }));
  const [message] = await invoke(require("../src/commands/cpbl/standing"), "上半季");
  assert.match(message.embeds[0].toJSON().description, /\.500/);
});
