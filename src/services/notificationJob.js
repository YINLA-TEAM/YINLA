const { CronJob } = require("cron");
const { ChannelType } = require("discord.js");

// A tick includes Discord sends and the associated database writes.
function scheduleNotification(client, { name, cronTime, run }) {
  const jobs = (client.jobs ??= new Set());
  const existing = [...jobs].find((job) => job.name === name);
  if (existing) return existing;

  const controller = new AbortController();
  let pending;
  function tick() {
    if (controller.signal.aborted || pending) return pending;
    pending = Promise.resolve()
      .then(() => run(controller.signal))
      .catch((error) => {
        if (controller.signal.aborted) return;
        console.error(`[${name}] Poll failed`);
        void client.sendErrorLog?.(error, null, name);
      })
      .finally(() => { pending = undefined; });
    return pending;
  }

  const timer = new CronJob(cronTime, tick, null, false, "Asia/Taipei");
  const job = {
    name,
    tick,
    async stop() {
      controller.abort();
      timer.stop();
      await pending;
      jobs.delete(job);
    },
  };
  timer.start();
  jobs.add(job);
  return job;
}

// Use the guild-scoped cache. Never resolve an arbitrary channel globally.
async function forEachSubscription(client, model, signal, visit, guardFields = [], source = "delivery") {
  const rows = await model.find({}).maxTimeMS(5000).lean();
  const seen = new Set();
  const queue = rows.values();
  async function work() {
    for (const row of queue) {
      if (signal.aborted) return;
      const guild = client.guilds.cache.get(row.Guild);
      const channel = guild?.channels.cache.get(row.Channel);
      if (!guild || !channel || channel.type !== ChannelType.GuildText ||
          guild.id !== row.Guild || channel.guildId !== row.Guild ||
          channel.id !== row.Channel || seen.has(row.Guild)) continue;

      seen.add(row.Guild);
      const filter = { _id: row._id, Guild: row.Guild, Channel: row.Channel };
      // MongoDB equality to null also matches fields absent from legacy rows.
      for (const field of guardFields) filter[field] = row[field] ?? null;
      try {
        await visit(row, {
          async send(message) {
            // The configuration may have changed during provider/AI calls.
            if (!(await model.exists(filter))) throw new Error("Subscription changed");
            signal.throwIfAborted();
            await channel.send({ ...message, allowedMentions: { parse: [] } });
          },
          async save(fields) {
            const result = await model.updateOne(filter, { $set: fields });
            if (!result.matchedCount) throw new Error("Subscription changed");
          },
        });
      } catch (error) {
        if (signal.aborted) return;
        console.warn("[notifications] Delivery or checkpoint failed");
        void client.sendErrorLog?.(error, { guild, channelId: channel.id }, source);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(rows.length, 4) }, work));
}

const feeds = new Map([
  ["priceUpdateDate", "CPC_P"],
  ["E_LastReportContent", "E-A0015-001"],
  ["S_LastReportContent", "E-A0016-001"],
]);

async function deliverLatest(client, model, signal, field, value, message) {
  await forEachSubscription(client, model, signal, async (row, target) => {
    if (row[field] === value) return;
    await target.send(message);
    await target.save({ [field]: value });
  }, [], feeds.get(field));
}

module.exports = { scheduleNotification, forEachSubscription, deliverLatest };
