const { Client, Collection, GatewayIntentBits, ActivityType } = require("discord.js");
const database = require("mongoose");

function createBot() {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers],
    allowedMentions: { parse: [], repliedUser: false },
  });
  client.jobs = new Set();
  for (const name of ["commands", "buttons", "selectMenus", "modals"]) {
    client[name] = new Collection();
  }
  client.commandArray = [];
  require("./functions/handlers/handleErrors")(client);
  require("./functions/handlers/handleCommands")(client);
  client.loadCommands();
  require("./functions/handlers/handleComponents")(client);
  require("./functions/handlers/handleEvents")(client);
  return client;
}

async function start(client, env, db = database) {
  if (!env.token?.trim() || !/^\d{17,20}$/.test(env.botId) ||
      !/^mongodb(?:\+srv)?:\/\//.test(env.databaseToken ?? "")) {
    throw new Error("Invalid required configuration");
  }
  db.set("sanitizeFilter", true);
  await db.connect(env.databaseToken, {
    serverSelectionTimeoutMS: 10000, socketTimeoutMS: 15000, maxPoolSize: 10,
  });
  if (client.stopping) return;
  await client.registerCommands(env);
  if (client.stopping) return;
  await client.login(env.token);
  if (!client.stopping && env.bot_status) {
    client.user.setActivity(env.bot_status, { type: ActivityType.Watching });
  }
}

function stop(client, db = database) {
  if (!client.stopping) {
    client.stopping = Promise.resolve().then(async () => {
      const results = await Promise.allSettled([...client.jobs].map((job) => job.stop()));
      const cleanup = await Promise.allSettled([client.destroy(), db.disconnect()]);
      if ([...results, ...cleanup].some((r) => r.status === "rejected")) {
        throw new Error("Incomplete shutdown");
      }
    });
  }
  return client.stopping;
}
module.exports = { createBot, start, stop };
