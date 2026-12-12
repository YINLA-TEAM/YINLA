require("dotenv").config();
const { createBot, start, stop } = require("./runtime");

async function main() {
  const client = createBot();
  let closing = false;
  async function shutdown(code) {
    if (closing) return;
    closing = true;
    const limit = setTimeout(() => process.exit(1), 15000);
    try {
      await stop(client);
      process.exitCode = code;
    } catch {
      console.error("[YINLA] Shutdown failed");
      process.exitCode = 1;
    }
    limit.unref();
  }
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => shutdown(0));
  const timer = setTimeout(() => {
    console.error("[YINLA] Startup timed out");
    void shutdown(1);
  }, 45000);
  try {
    await start(client, process.env);
  } catch {
    console.error("[YINLA] Startup failed. Check configuration, database and Discord access.");
    await shutdown(1);
  } finally {
    clearTimeout(timer);
  }
}

main().catch(() => {
  console.error("[YINLA] Initialization failed");
  process.exitCode = 1;
});
