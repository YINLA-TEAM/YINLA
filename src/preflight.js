const { createBot, stop } = require("./runtime");

async function check() {
  const bot = createBot();
  console.log(`YINLA ${require("../package.json").version}: ${bot.commands.size} commands loaded offline`);
  await stop(bot);
}
check().catch(() => {
  console.error("[YINLA] Offline registration failed");
  process.exitCode = 1;
});
