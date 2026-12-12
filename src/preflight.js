const { buildVersion } = require("./utils/buildVersion");
const { createBot, stop } = require("./runtime");

async function check() {
  const bot = createBot();
  console.log(`YINLA ${buildVersion()}: ${bot.commands.size} commands loaded offline`);
  await stop(bot);
}
check().catch(() => {
  console.error("[YINLA] Offline registration failed");
  process.exitCode = 1;
});
